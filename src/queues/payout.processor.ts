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
    
    // Step 3: Process payouts in batch (group by user)
    const userPayouts: Record<string, typeof payouts> = {};
    
    // Group payouts by user
    for (const payout of payouts) {
      if (!userPayouts[payout.uid]) {
        userPayouts[payout.uid] = [];
      }
      userPayouts[payout.uid].push(payout);
    }
    
    // Batch process each user
    for (const [uid, userPays] of Object.entries(userPayouts)) {
      try {
        job.log(`💸 Processing ${userPays.length} payouts for ${uid} totaling ${userPays.reduce((s, p) => s + p.amount, 0)}`);
        
        // Use batch balance for multiple wins by same user
        if (userPays.length > 1) {
          // Batch balance update
          await walletService.batchAddBalance({
            uid,
            amounts: userPays.map(p => ({
              amount: p.amount,
              betId: p.betId,
              gameId
            }))
          });
          
          // Update bet statuses
          for (const payout of userPays) {
            await client.query(
              `UPDATE bets 
               SET status = 'won', payout = $1 
               WHERE bet_id = $2`,
              [payout.amount, payout.betId]
            );
          }
          
          job.log(`✅ Batched ${userPays.length} payouts for ${uid}`);
        } else {
          // Single payout - use individual method
          const payout = userPays[0];
          await walletService.addBalance({
            uid,
            amount: payout.amount,
            betId: payout.betId,
            gameId
          });
          
          await client.query(
            `UPDATE bets 
             SET status = 'won', payout = $1 
             WHERE bet_id = $2`,
            [payout.amount, payout.betId]
          );
          
          job.log(`✅ Paid ${payout.amount} to ${uid}`);
        }
      } catch (error) {
        job.log(`❌ Failed to process payouts for ${uid}: ${error instanceof Error ? error.message : 'Unknown error'}`);
        throw error;
      }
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
    
    // Step 7: Notify winners (one event per user, not per bet)
    for (const [uid, userPays] of Object.entries(userPayouts)) {
      try {
        // Get balance AFTER payouts
        const balanceResult = await walletService.getBalance(uid);
        const newBalance = balanceResult.balance;
        
        // Calculate old balance from new balance and total amount
        const totalAmount = userPays.reduce((s, p) => s + p.amount, 0);
        const oldBalance = newBalance - totalAmount;
        
        // Emit ONE balance_update per user
        const userSockets = await io.in(`user:${uid}`).fetchSockets();
        if (userSockets.length > 0) {
          userSockets[0].emit('balance_update', {
            gameId,
            uid,
            totalAmount: totalAmount,
            oldBalance: oldBalance,
            newBalance: newBalance,
            reason: 'payout_batch',
            betCount: userPays.length
          });
        }
        
        // Also broadcast to main room
        io.to('main').emit('balance_update', {
          gameId,
          uid,
          totalAmount: totalAmount,
          oldBalance: oldBalance,
          newBalance: newBalance,
          reason: 'payout_batch',
          betCount: userPays.length
        });
        
        job.log(`📢 Balance update emitted for ${uid}: ${oldBalance} → ${newBalance} (${userPays.length} bets)`);
      } catch (error) {
        job.log(`⚠️ Failed to emit balance update for ${uid}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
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

