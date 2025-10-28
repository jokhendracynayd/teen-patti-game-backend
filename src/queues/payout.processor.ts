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
import { logger, LogTag, PerfTimer } from '../utils/logger';
import { payoutsTotal, payoutsAmount, payoutDuration } from '../utils/metrics';

/**
 * Process payout with maximum safety
 * 
 * This is the MOST CRITICAL operation (money out)
 * Extra validation and logging
 */
export async function processPayout(job: Job<PayoutJobData>): Promise<void> {
  const { gameId, payouts, totalPayout } = job.data;
  const timer = new PerfTimer('payout_processing');
  
  // Step 1: Idempotency check
  const alreadyProcessed = await redis.get(`payout:processed:${gameId}`);
  if (alreadyProcessed) {
    logger.info(LogTag.PAYOUT, { gameId }, 'Payout already processed (idempotent)');
    return;
  }
  
  logger.info(LogTag.PAYOUT, { gameId, payoutCount: payouts.length, totalAmount: totalPayout }, 'Starting payout processing');
  
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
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
        const userTotal = userPays.reduce((s, p) => s + p.amount, 0);
        logger.info(LogTag.PAYOUT, { uid, payouts: userPays.length, totalAmount: userTotal }, `Processing ${userPays.length} payouts for ${uid}`);
        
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
          
          logger.info(LogTag.PAYOUT, { uid, payouts: userPays.length }, `Batched ${userPays.length} payouts`);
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
          
          logger.info(LogTag.PAYOUT, { uid, amount: payout.amount }, `Paid ${payout.amount}`);
        }
      } catch (error) {
        logger.error(LogTag.ERROR, { uid, error: error instanceof Error ? error.message : 'Unknown error' }, 'Failed to process payouts');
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
        
        logger.debug(LogTag.SOCKET, { uid, oldBalance, newBalance, bets: userPays.length }, `Balance update emitted`);
      } catch (error) {
        logger.warn(LogTag.ERROR, { uid, error: error instanceof Error ? error.message : 'Unknown error' }, `Failed to emit balance update`);
      }
    }
    
    // Metrics & Logging
    const duration = timer.end();
    payoutDuration.observe({ status: 'success' }, duration);
    payoutsTotal.inc({ status: 'success' });
    payoutsAmount.inc(totalPayout);
    
    logger.info(LogTag.PAYOUT, { gameId, payoutCount: payouts.length, totalAmount: totalPayout, duration }, `Payout completed successfully`);
    
  } catch (error: any) {
    await client.query('ROLLBACK');
    
    // Metrics & Logging
    const duration = timer.end();
    payoutDuration.observe({ status: 'failed' }, duration);
    payoutsTotal.inc({ status: 'failed' });
    
    logger.error(LogTag.ERROR, { gameId, error: error.message, duration }, 'Payout processing failed');
    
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
      logger.error(LogTag.ERROR, { gameId, attempts: job.attemptsMade }, 'CRITICAL: Payout failed after all retries');
    }
    
    throw error;
    
  } finally {
    client.release();
  }
}

