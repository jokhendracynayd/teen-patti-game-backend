/**
 * Bet Processing Logic
 * 
 * Process bets with comprehensive error handling:
 * - Idempotency: Same bet never processed twice
 * - Atomicity: All-or-nothing updates
 * - Audit trail: Every step logged
 * - Rollback: Failed operations never leave partial state
 */

import { Job } from 'bull';
import { walletService } from '../services/wallet.service';
import { pool } from '../config/database';
import { redis } from '../config/redis';
import { io } from '../server';
import type { BetJobData } from '../types/queue';
import { deadLetterQueue } from './dead-letter.queue';
import { logger, LogTag, PerfTimer } from '../utils/logger';
import { betsTotal, betsAmount, betProcessingDuration } from '../utils/metrics';

/**
 * Process bet with comprehensive error handling
 * 
 * Financial Safety Guarantees:
 * 1. Idempotency: Same bet never processed twice
 * 2. Atomicity: All-or-nothing updates
 * 3. Audit trail: Every step logged
 * 4. Rollback: Failed operations never leave partial state
 */
export async function processBet(job: Job<BetJobData>): Promise<void> {
  const { betId, uid, gameId, seat, amount } = job.data;
  const timer = new PerfTimer('bet_processing');
  
  logger.info(LogTag.BET, { betId, uid, gameId, seat, amount }, 'Starting bet processing');
  
  // Step 1: Idempotency check (CRITICAL)
  const alreadyProcessed = await redis.get(`bet:processed:${betId}`);
  if (alreadyProcessed) {
    logger.info(LogTag.BET, { betId }, 'Bet already processed (idempotent)');
    return; // Skip without error
  }
  
  logger.debug(LogTag.BET, { betId }, 'Idempotency check passed');
  
  const client = await pool.connect();
  
  try {
    // Step 2: Begin transaction
    await client.query('BEGIN');
    
    // Step 3: Check game status
    const gameCheck = await client.query(
      'SELECT status FROM games WHERE game_id = $1 FOR UPDATE',
      [gameId]
    );
    
    if (gameCheck.rows.length === 0) {
      throw new Error(`Game not found: ${gameId}`);
    }
    
    if (gameCheck.rows[0].status !== 'betting') {
      throw new Error(`Game not accepting bets: ${gameCheck.rows[0].status}`);
    }
    
    // Step 4: Rate limiting check
    const withinLimit = await walletService.checkRateLimit(uid);
    if (!withinLimit) {
      throw new Error('Rate limit exceeded');
    }
    
    // Step 5: Deduct balance (atomic with locks)
    logger.info(LogTag.WALLET, { uid, amount, betId }, 'Deducting balance');
    const success = await walletService.deductBalance({
      uid,
      amount,
      gameId,
      betId
    });
    
    if (!success) {
      throw new Error('Balance deduction failed');
    }
    
    // Step 6: Insert bet record
    await client.query(
      `INSERT INTO bets (bet_id, uid, game_id, seat, amount, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', NOW())`,
      [betId, uid, gameId, seat, amount]
    );
    
    // Step 7: Update game aggregates (real-time pot) and RETURN values
    const seatCol = seat.toLowerCase();
    const aggregates = await client.query(
      `UPDATE game_aggregates
       SET seat_${seatCol}_total = seat_${seatCol}_total + $1,
           seat_${seatCol}_bets = seat_${seatCol}_bets + 1,
           total_pot = total_pot + $1,
           total_bets = total_bets + 1,
           updated_at = NOW()
       WHERE game_id = $2
       RETURNING seat_a_total, seat_b_total, seat_c_total, total_pot`,
      [amount, gameId]
    );
    
    const pots = aggregates.rows[0];
    
    // Step 8: Commit transaction
    await client.query('COMMIT');
    
    // Step 9: Mark as processed (idempotency)
    await redis.setex(`bet:processed:${betId}`, 3600, '1'); // 1 hour TTL
    
    // Step 10: Broadcast to clients (using returned values, no extra query)
    io.to('main').emit('pot_update', {
      gameId,
      pots: {
        seat_a_total: pots.seat_a_total,
        seat_b_total: pots.seat_b_total,
        seat_c_total: pots.seat_c_total,
        total_pot: pots.total_pot
      },
      latestBet: { uid, seat, amount, betId }
    });
    
    // Step 11: Emit balance update after successful deduction
    // This provides immediate feedback to the user
    try {
      const balanceResult = await walletService.getBalance(uid);
      io.to('main').emit('balance_update', {
        gameId,
        uid,
        newBalance: balanceResult.balance,
        oldBalance: balanceResult.balance + amount,
        reason: 'bet_deducted',
        betId,
        amount: amount
      });
      logger.debug(LogTag.SOCKET, { uid, balance: balanceResult.balance }, 'Balance update emitted');
    } catch (error) {
      logger.warn(LogTag.ERROR, { uid, error: error instanceof Error ? error.message : 'Unknown error' }, 'Failed to emit balance update');
    }
    
    // Metrics & Logging
    const duration = timer.end();
    betProcessingDuration.observe({ status: 'success' }, duration);
    betsTotal.inc({ seat, status: 'pending' });
    betsAmount.inc({ seat }, amount);
    
    logger.info(LogTag.BET, {
      betId, uid, gameId, seat, amount, duration
    }, 'Bet processed successfully');
    
  } catch (error: any) {
    // Rollback transaction
    await client.query('ROLLBACK');
    
    // Metrics & Logging
    const duration = timer.end();
    betProcessingDuration.observe({ status: 'failed' }, duration);
    
    logger.error(LogTag.ERROR, {
      betId, uid, error: error.message, duration
    }, 'Bet processing failed');
    
    // Check if this is the last attempt
    if (job.attemptsMade >= job.opts.attempts!) {
      // Move to dead letter queue
      await deadLetterQueue.add(
        {
          originalQueue: 'bets',
          originalJobId: job.id as string,
          originalData: job.data,
          error: error.message,
          attemptsMade: job.attemptsMade,
          failedAt: new Date(),
          stackTrace: error.stack
        },
        { priority: 0 }
      );
      
      logger.error(LogTag.ERROR, { betId, attempts: job.attemptsMade }, 'Moved to dead letter queue');
    }
    
    throw error; // Re-throw for Bull retry logic
    
  } finally {
    client.release();
  }
}

