/**
 * Payout Processing Logic
 * 
 * Process payouts with maximum safety:
 * - This is the MOST CRITICAL operation (money out)
 * - Extra validation and logging
 * - Dead letter queue for failed payouts
 */

import { Job } from 'bull';
import { walletService } from '../services/wallet.service';
import { pool } from '../config/database';
import { redis } from '../config/redis';
import { io } from '../server';
import type { PayoutJobData } from '../types/queue';
import { deadLetterQueue } from './dead-letter.queue';

/**
 * Process payout with maximum safety
 * 
 * This is the MOST CRITICAL operation (money out)
 * Extra validation and logging
 */
export async function processPayout(job: Job<PayoutJobData>): Promise<void> {
  const { gameId, payouts, totalPayout } = job.data;
  
  // Step 1: Idempotency check
  const alreadyProcessed = await redis.get(`payout:processed:${gameId}`);
  if (alreadyProcessed) {
    job.log(`✅ Payout already processed (idempotent): ${gameId}`);
    return;
  }
  
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    job.log(`💰 Processing payout: ${payouts.length} winners`);
    
    // Step 2: Validate total payout matches sum
    const calculatedTotal = payouts.reduce((sum, p) => sum + p.amount, 0);
    if (calculatedTotal !== totalPayout) {
      throw new Error(
        `Payout mismatch: expected ${totalPayout}, calculated ${calculatedTotal}`
      );
    }
    
    // Step 3: Process each payout
    for (const payout of payouts) {
      job.log(`💸 Paying ${payout.amount} to ${payout.uid}`);
      
      // Add balance (atomic)
      await walletService.addBalance({
        uid: payout.uid,
        amount: payout.amount,
        betId: payout.betId,
        gameId
      });
      
      // Update bet status
      await client.query(
        `UPDATE bets 
         SET status = 'won', payout = $1 
         WHERE bet_id = $2`,
        [payout.amount, payout.betId]
      );
    }
    
    // Step 4: Update losing bets
    await client.query(
      `UPDATE bets 
       SET status = 'lost'
       WHERE game_id = $1 AND status = 'pending'`,
      [gameId]
    );
    
    // Step 5: Commit
    await client.query('COMMIT');
    
    // Step 6: Mark as processed
    await redis.setex(`payout:processed:${gameId}`, 86400, '1'); // 24 hours
    
    // Step 7: Notify winners
    for (const payout of payouts) {
      // Get balance AFTER payout (already incremented by addBalance)
      const balanceResult = await walletService.getBalance(payout.uid);
      const newBalance = balanceResult.balance;
      const oldBalance = newBalance - payout.amount;
      
      // Emit balance_update event for each winner (for hybrid UX)
      // Use socket.emit to specific user instead of room
      const userSockets = await io.in(`user:${payout.uid}`).fetchSockets();
      if (userSockets.length > 0) {
        userSockets[0].emit('balance_update', {
          gameId,
          amount: payout.amount,
          oldBalance: oldBalance,
          newBalance: newBalance,
          reason: 'payout',
          betId: payout.betId
        });
      }
      
      // Also broadcast to main room as fallback
      io.to('main').emit('balance_update', {
        gameId,
        amount: payout.amount,
        oldBalance: oldBalance,
        newBalance: newBalance,
        reason: 'payout',
        betId: payout.betId,
        uid: payout.uid
      });
      
      // Also emit legacy payout event for backwards compatibility
      io.to('main').emit('payout', {
        gameId,
        amount: payout.amount,
        balance: newBalance,
        betId: payout.betId,
        uid: payout.uid
      });
    }
    
    job.log(`✅ Payout completed: ${totalPayout} distributed`);
    
  } catch (error: any) {
    await client.query('ROLLBACK');
    
    job.log(`❌ Payout failed: ${error.message}`);
    
    // CRITICAL: Payout failures go to dead letter immediately
    if (job.attemptsMade >= job.opts.attempts!) {
      await deadLetterQueue.add(
        {
          originalQueue: 'payouts',
          originalJobId: job.id as string,
          originalData: job.data,
          error: error.message,
          attemptsMade: job.attemptsMade,
          failedAt: new Date(),
          stackTrace: error.stack
        },
        { priority: 0 }  // Highest priority for review
      );
      
      // Alert admin (payout failure is critical)
      job.log(`🚨 CRITICAL: Payout failed after all retries`);
    }
    
    throw error;
    
  } finally {
    client.release();
  }
}

