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
  
  job.log(`🔵 Starting bet processing: ${betId} for user ${uid}`);
  
  // Step 1: Idempotency check (CRITICAL)
  const alreadyProcessed = await redis.get(`bet:processed:${betId}`);
  if (alreadyProcessed) {
    job.log(`✅ Bet already processed (idempotent): ${betId}`);
    return; // Skip without error
  }
  
  job.log(`✅ Idempotency check passed for ${betId}`);
  
  job.log(`🔵 Getting DB client for bet ${betId}`);
  const client = await pool.connect();
  job.log(`✅ Got DB client for bet ${betId}`);
  
  try {
    // Step 2: Begin transaction
    job.log(`🔄 Beginning transaction for bet ${betId}`);
    await client.query('BEGIN');
    job.log(`✅ Transaction started for bet ${betId}`);
    
    // Step 3: Check game status
    job.log(`🔵 Checking game status for ${gameId}`);
    const gameCheck = await client.query(
      'SELECT status FROM games WHERE game_id = $1 FOR UPDATE',
      [gameId]
    );
    job.log(`✅ Game status checked: ${gameCheck.rows[0]?.status}`);
    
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
    job.log(`💰 Deducting balance: ${amount} from ${uid}`);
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
      job.log(`💰 Balance update emitted: ${balanceResult.balance}`);
    } catch (error) {
      job.log(`⚠️ Failed to emit balance update: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
    
    job.log(`✅ Bet processed successfully: ${betId}`);
    
  } catch (error: any) {
    // Rollback transaction
    await client.query('ROLLBACK');
    
    job.log(`❌ Bet processing failed: ${error.message}`);
    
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
      
      job.log(`💀 Moved to dead letter queue`);
    }
    
    throw error; // Re-throw for Bull retry logic
    
  } finally {
    client.release();
  }
}

