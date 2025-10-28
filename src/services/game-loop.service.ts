import { randomUUID } from 'crypto';
import { pool } from '../config/database';
import { redis } from '../config/redis';
import { io } from '../server';
import { cardService } from './card.service';
import { handEvaluator } from './hand-evaluator.service';
import { queueService } from './queue.service';
import { rtpService } from './rtp.service';
import { GamePhase, GameState } from '../types/game';
import { Seat } from '../types/database';
import { logger, LogTag } from '../utils/logger';
import { gamesTotal, gamesActive, gameDuration } from '../utils/metrics';

export class GameLoopService {
  
  private currentGameId: string | null = null;
  private gameTimer: NodeJS.Timeout | null = null;
  private resultTimer: NodeJS.Timeout | null = null;
  private activeTimers: Map<string, NodeJS.Timeout> = new Map(); // Track multiple game timers
  
  /**
   * Get or create active game
   */
  async getOrCreateGame(): Promise<GameState> {
    // Check for active game
    const activeGame = await this.getCurrentGame();
    if (activeGame) {
      return activeGame;
    }
    
    // No active game, create new one
    return await this.createGame();
  }
  
  /**
   * Get current active game
   */
  async getCurrentGame(): Promise<GameState | null> {
    if (!this.currentGameId) {
      return null;
    }
    
    const result = await pool.query(
      `SELECT g.*, ga.* FROM games g
       JOIN game_aggregates ga ON g.game_id = ga.game_id
       WHERE g.game_id = $1 AND g.status IN ('betting', 'result')`,
      [this.currentGameId]
    );
    
    if (result.rows.length === 0) {
      this.currentGameId = null;
      return null;
    }
    
    const game = result.rows[0];
    const phase = game.status === 'betting' ? GamePhase.BETTING : GamePhase.RESULT;
    const now = new Date();
    
    let timeRemaining = 0;
    if (phase === GamePhase.BETTING) {
      timeRemaining = Math.max(0, Math.floor((game.betting_ends_at.getTime() - now.getTime()) / 1000));
    } else if (phase === GamePhase.RESULT && game.end_time) {
      timeRemaining = Math.max(0, Math.floor(((game.end_time.getTime() + 5000) - now.getTime()) / 1000));
    }
    
    return {
      gameId: game.game_id,
      phase,
      timeRemaining,
      bettingEndsAt: game.betting_ends_at,
      resultEndsAt: game.end_time ? new Date(game.end_time.getTime() + 5000) : undefined,
      pots: {
        A: game.seat_a_total,
        B: game.seat_b_total,
        C: game.seat_c_total,
        total: game.total_pot
      },
      cards: game.seat_a_cards ? {
        A: game.seat_a_cards,
        B: game.seat_b_cards,
        C: game.seat_c_cards
      } : undefined,
      winner: game.winning_seat,
      connectedUsers: await this.getConnectedUserCount()
    };
  }
  
  /**
   * Create new game
   */
  async createGame(): Promise<GameState> {
    // CRITICAL: Complete any existing active game first
    if (this.currentGameId) {
      logger.info(LogTag.GAME, { gameId: this.currentGameId }, 'Completing previous game before starting new one');
      try {
        // Mark current game as completed
        await pool.query(
          `UPDATE games SET status = 'completed' 
           WHERE game_id = $1 AND status != 'completed'`,
          [this.currentGameId]
        );
      } catch (error) {
        console.error('Error completing previous game:', error);
      }
    }
    
    // Clear all existing timers before starting new game
    if (this.gameTimer) {
      clearInterval(this.gameTimer);
      this.gameTimer = null;
    }
    if (this.resultTimer) {
      clearInterval(this.resultTimer);
      this.resultTimer = null;
    }
    // Clear all active game timers
    for (const [gameId, timer] of this.activeTimers.entries()) {
      clearInterval(timer);
    }
    this.activeTimers.clear();
    
    const gameId = randomUUID();
    this.currentGameId = gameId;
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Get current time from database for accuracy
      const timeResult = await client.query('SELECT NOW() as current_time');
      const dbNow = new Date(timeResult.rows[0].current_time);
      // Use Date.now() to avoid timezone issues
      const bettingEndsAt = new Date(Date.now() + 30000); // 30 seconds from now
      
      // Insert game
      await client.query(
        `INSERT INTO games 
         (game_id, status, start_time, betting_ends_at, house_edge_applied, created_at)
         VALUES ($1, 'betting', $2, $3, FALSE, $2)`,
        [gameId, dbNow, bettingEndsAt]
      );
      
      // Initialize aggregates
      await client.query(
        `INSERT INTO game_aggregates 
         (game_id, seat_a_total, seat_b_total, seat_c_total,
          seat_a_bets, seat_b_bets, seat_c_bets, total_pot, total_bets)
         VALUES ($1, 0, 0, 0, 0, 0, 0, 0, 0)`,
        [gameId]
      );
      
      await client.query('COMMIT');
      
      // RTP CONTROL: Enforce limits (sample top 100 worst offenders)
      await rtpService.enforceRTPLimits(gameId);
      
      // Store timer state in Redis (survive restarts, enable multi-server sync)
      await redis.setex(`game:${gameId}:state`, 60, 'betting');
      await redis.set(`game:${gameId}:phase`, 'betting');
      await redis.set(`game:${gameId}:betting_ends_at`, bettingEndsAt.toISOString());
      await redis.setex(`game:${gameId}:active`, 60, Date.now().toString()); // Timestamp for sync
      
      // Start betting timer with Redis persistence
      this.startBettingTimer(gameId, 30);
      
      // Broadcast to FIXED room (all users always in 'main' room)
      io.to('main').emit('game_starting', {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: 30,
        bettingEndsAt
      });
      
      gamesActive.inc();
      logger.info(LogTag.GAME, { gameId }, 'New game started');
      
      return {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: 30,
        bettingEndsAt,
        pots: { A: 0, B: 0, C: 0, total: 0 },
        connectedUsers: await this.getConnectedUserCount()
      };
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  
  /**
   * Start betting countdown timer with Redis persistence
   * Ensures accuracy across server restarts and multi-server environments
   */
  private startBettingTimer(gameId: string, seconds: number): void {
    // Check if timer already exists for this game
    if (this.activeTimers.has(gameId)) {
      logger.warn(LogTag.TIMER, { gameId }, 'Timer already running, skipping');
      return;
    }
    
    let remaining = seconds; // Start with initial seconds
    
    const timer = setInterval(async () => {
      try {
        // Update timer in Redis every second for persistence and sync
        const redisTimeRemaining = await redis.get(`game:${gameId}:time_remaining`);
        
        // Use Redis value if it exists, otherwise use local value
        if (redisTimeRemaining) {
          remaining = parseInt(redisTimeRemaining, 10);
        } else {
          // Store in Redis if not exists
          await redis.setex(`game:${gameId}:time_remaining`, 60, remaining.toString());
        }
        
        // Broadcast timer update to all clients
        io.to('main').emit('timer_update', {
          gameId,
          phase: GamePhase.BETTING,
          timeRemaining: remaining
        });
        
        if (remaining <= 0) {
          clearInterval(timer);
          this.activeTimers.delete(gameId);
          await redis.del(`game:${gameId}:time_remaining`);
          
          // Idempotency check: Only process if still in betting phase
          const lockKey = `lock:game:${gameId}:close_betting`;
          const lockAcquired = await redis.set(lockKey, '1', 'EX', 30, 'NX');
          
          if (!lockAcquired) {
            logger.debug(LogTag.TIMER, { gameId }, 'Skipping close betting (already processing)');
            return;
          }
          
          try {
            const gameCheck = await pool.query(
              'SELECT status FROM games WHERE game_id = $1',
              [gameId]
            );
            
            // Only close if still in betting phase (idempotent)
            if (gameCheck.rows.length > 0 && gameCheck.rows[0].status === 'betting') {
              await this.closeBetting(gameId);
            }
          } catch (error) {
            console.error('Error closing betting:', error);
          } finally {
            // Release lock after 30 seconds
            setTimeout(() => redis.del(lockKey), 30000);
          }
        } else {
          remaining--; // Decrement every second
          await redis.setex(`game:${gameId}:time_remaining`, 60, remaining.toString());
        }
      } catch (error) {
        console.error('Timer error:', error);
        clearInterval(timer);
        this.activeTimers.delete(gameId);
      }
    }, 1000);
    
    // Store timer in map
    this.activeTimers.set(gameId, timer);
  }
  
  /**
   * Close betting and determine winner
   */
  async closeBetting(gameId: string): Promise<void> {
    logger.info(LogTag.TIMER, { gameId }, 'Betting closed');
    
    // Idempotency check: Has this game already been closed?
    const alreadyClosed = await redis.get(`game:${gameId}:closed`);
    if (alreadyClosed) {
      logger.warn(LogTag.TIMER, { gameId }, 'Game already closed, skipping');
      return;
    }
    
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update status with idempotency check
      const updateResult = await client.query(
        `UPDATE games SET status = 'dealing' 
         WHERE game_id = $1 AND status = 'betting'
         RETURNING game_id`,
        [gameId]
      );
      
      // If no rows updated, game was already in different state
      if (updateResult.rows.length === 0) {
        await client.query('ROLLBACK');
        logger.warn(LogTag.TIMER, { gameId }, 'Game not in betting state, skipping close');
        return;
      }
      
      // Mark as closed in Redis (idempotency)
      await redis.setex(`game:${gameId}:closed`, 60, '1');
      
      // Broadcast betting closed
      io.to('main').emit('betting_closed', { gameId });
      
      // Deal cards
      const cards = cardService.dealCards();
      
      await client.query(
        `UPDATE games 
         SET seat_a_cards = $1, seat_b_cards = $2, seat_c_cards = $3
         WHERE game_id = $4`,
        [
          JSON.stringify(cards.A),
          JSON.stringify(cards.B),
          JSON.stringify(cards.C),
          gameId
        ]
      );
      
      // Evaluate hands
      const handA = handEvaluator.evaluateHand(cards.A);
      const handB = handEvaluator.evaluateHand(cards.B);
      const handC = handEvaluator.evaluateHand(cards.C);
      
      // Determine initial winner based on cards
      let winner = handEvaluator.findWinner({ A: handA, B: handB, C: handC });
      
      // RTP CONTROL: Pre-check if this winner would create cascading RTP issues
      // This prevents: Jack has 105% RTP → forced lose → John wins → John's RTP jumps to 150%
      const shouldAllowCurrentWinner = await rtpService.shouldAllowWinner(winner, gameId);
      
      if (!shouldAllowCurrentWinner) {
        logger.info(LogTag.RTP, { gameId, blockedWinner: winner }, 'RTP Control: Blocking winner to prevent cascading violation');
        
        // Find alternative winner (prefer lowest RTP users)
        const candidates: Seat[] = [];
        if (winner !== 'A') candidates.push('A');
        if (winner !== 'B') candidates.push('B');
        if (winner !== 'C') candidates.push('C');
        
        for (const seat of candidates) {
          const allowed = await rtpService.shouldAllowWinner(seat, gameId);
          if (allowed) {
            logger.info(LogTag.RTP, { gameId, from: winner, to: seat }, 'RTP Control: Changed winner');
            winner = seat;
            break;
          }
        }
      }
      
      // Update game with winner
      await client.query(
        `UPDATE games 
         SET status = 'result', winning_seat = $1, end_time = NOW()
         WHERE game_id = $2`,
        [winner, gameId]
      );
      
      // Get pot totals
      const aggregates = await client.query(
        'SELECT * FROM game_aggregates WHERE game_id = $1',
        [gameId]
      );
      
      const pots = aggregates.rows[0];
      const winningPot = pots[`seat_${winner.toLowerCase()}_total`];
      const totalPayout = winningPot * 3;
      
      // Record game result (idempotent: ON CONFLICT DO NOTHING)
      await client.query(
        `INSERT INTO game_results 
         (game_id, winning_seat, seat_a_hand_rank, seat_b_hand_rank, seat_c_hand_rank,
          seat_a_total_bets, seat_b_total_bets, seat_c_total_bets,
          total_pot, total_payout, house_profit, rtp_percentage, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
         ON CONFLICT (game_id) DO NOTHING`,
        [
          gameId, winner,
          handA.rank, handB.rank, handC.rank,
          pots.seat_a_total, pots.seat_b_total, pots.seat_c_total,
          pots.total_pot, totalPayout,
          pots.total_pot - totalPayout,
          pots.total_pot > 0 ? (totalPayout / pots.total_pot) * 100 : 0
        ]
      );
      
      await client.query('COMMIT');
      
      logger.info(LogTag.GAME, { gameId, winner }, 'Winner determined');
      
      // RTP CONTROL: Batch update RTP for all users in this game
      // This is the scalable approach (1 query updates ALL users)
      await rtpService.batchUpdateGameRTP(gameId);
      
      // Store result for timer
      const gameResult = {
        gameId,
        winningSeat: winner,
        cards: { A: cards.A, B: cards.B, C: cards.C },
        hands: {
          A: { rank: handA.handName, score: handA.score },
          B: { rank: handB.handName, score: handB.score },
          C: { rank: handC.handName, score: handC.score }
        },
        pots: {
          A: pots.seat_a_total,
          B: pots.seat_b_total,
          C: pots.seat_c_total,
          total: pots.total_pot
        },
        winningMultiplier: 3
      };
      
      // Get winning bets (but DON'T queue payouts yet - wait for result to show)
      let winningBetsList: any[] = [];
      if (totalPayout > 0) {
        const winningBets = await client.query(
          `SELECT bet_id, uid, amount FROM bets 
           WHERE game_id = $1 AND seat = $2 AND status = 'pending'`,
          [gameId, winner]
        );
        winningBetsList = winningBets.rows;
      }
      
      // Start 5-second countdown timer (payouts will be processed AFTER result is shown)
      this.startResultTimer(gameId, gameResult, winningBetsList, totalPayout);
      
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Error closing betting:', error);
    } finally {
      client.release();
    }
  }
  
  /**
   * Start result display timer (5 seconds) - client-side, no DB queries
   */
  private startResultTimer(gameId: string, gameResult?: any, winningBetsList: any[] = [], totalPayout: number = 0): void {
    let remaining = 5; // 5 seconds countdown
    
    this.resultTimer = setInterval(async () => {
      try {
        // Broadcast timer update every second
        io.to('main').emit('timer_update', {
          gameId,
          phase: GamePhase.RESULT,
          timeRemaining: remaining
        });
        
        if (remaining <= 0) {
          clearInterval(this.resultTimer!);
          
          // Broadcast result AFTER countdown completes
          if (gameResult) {
            io.to('main').emit('game_result', gameResult);
          }
          
          // NOW process payouts (after result is shown on UI)
          if (totalPayout > 0 && winningBetsList.length > 0) {
            await queueService.addPayout({
              gameId,
              winningSeat: gameResult.winningSeat,
              payouts: winningBetsList.map(bet => ({
                uid: bet.uid,
                betId: bet.bet_id,
                amount: bet.amount * 3,
                multiplier: 3
              })),
              totalPayout,
              timestamp: Date.now()
            });
          }
          
          // Wait 5 seconds to let users see the result
          logger.debug(LogTag.GAME, { gameId }, 'Waiting 5 seconds to show result');
          setTimeout(async () => {
            await this.completeGame(gameId);
          }, 5000); // 5 second delay
        } else {
          remaining--;
        }
      } catch (error) {
        console.error('Result timer error:', error);
        clearInterval(this.resultTimer!);
      }
    }, 1000);
  }
  
  /**
   * Complete game and check if should start next
   */
  async completeGame(gameId: string): Promise<void> {
    gamesActive.dec();
    gamesTotal.inc({ winning_seat: 'unknown', status: 'completed' });
    logger.info(LogTag.GAME, { gameId }, 'Game completed');
    
    // CRITICAL: Check game status and handle pending bets
    try {
      const gameStatus = await pool.query(
        `SELECT status, winning_seat FROM games WHERE game_id = $1`,
        [gameId]
      );
      
      if (gameStatus.rows.length === 0) {
        console.error(`Game ${gameId} not found`);
        return;
      }
      
      const { status, winning_seat } = gameStatus.rows[0];
      
      const pendingBets = await pool.query(
        `SELECT bet_id, uid, seat, amount FROM bets 
         WHERE game_id = $1 AND status = 'pending'`,
        [gameId]
      );
      
      if (pendingBets.rows.length > 0) {
        logger.info(LogTag.WALLET, { gameId, pendingBets: pendingBets.rows.length }, 'Processing pending bets');
        
        const { walletService } = await import('./wallet.service');
        
        // Accumulate operations by user
        const userOperations: Record<string, {
          refunds: Array<{ amount: number; betId: string; gameId: string }>;
          wins: Array<{ amount: number; betId: string; gameId: string }>;
          losses: Array<{ betId: string }>;
        }> = {};
        
        for (const bet of pendingBets.rows) {
          if (!userOperations[bet.uid]) {
            userOperations[bet.uid] = { refunds: [], wins: [], losses: [] };
          }
          
          if (status === 'result' && winning_seat) {
            if (bet.seat === winning_seat) {
              // Winner
              const winAmount = bet.amount * 3;
              userOperations[bet.uid].wins.push({
                amount: winAmount,
                betId: bet.bet_id,
                gameId
              });
            } else {
              // Loser
              userOperations[bet.uid].losses.push({
                betId: bet.bet_id
              });
            }
          } else {
            // No winner: refund
            userOperations[bet.uid].refunds.push({
              amount: bet.amount,
              betId: bet.bet_id,
              gameId
            });
          }
        }
        
        // Batch process each user
        for (const [uid, ops] of Object.entries(userOperations)) {
          try {
            // Process wins (batch)
            if (ops.wins.length > 0) {
              await walletService.batchAddBalance({ uid, amounts: ops.wins });
              for (const win of ops.wins) {
                await pool.query(
                  `UPDATE bets SET status = 'won', payout = $1 WHERE bet_id = $2`,
                  [win.amount, win.betId]
                );
              }
              logger.info(LogTag.WALLET, { uid, wins: ops.wins.length }, `Batched ${ops.wins.length} wins`);
            }
            
            // Process refunds (batch)
            if (ops.refunds.length > 0) {
              await walletService.batchAddBalance({ uid, amounts: ops.refunds });
              for (const refund of ops.refunds) {
                await pool.query(
                  `UPDATE bets SET status = 'refunded' WHERE bet_id = $1`,
                  [refund.betId]
                );
              }
              logger.info(LogTag.WALLET, { uid, refunds: ops.refunds.length }, `Batched ${ops.refunds.length} refunds`);
            }
            
            // Process losses
            for (const loss of ops.losses) {
              await pool.query(
                `UPDATE bets SET status = 'lost' WHERE bet_id = $1`,
                [loss.betId]
              );
            }
            
          } catch (error) {
            console.error(`❌ Failed to process bets for ${uid}:`, error);
          }
        }
      }
    } catch (error) {
      console.error('Error processing bets:', error);
    }
    
    // Mark game as completed (idempotent: only update if not already completed)
    await pool.query(
      `UPDATE games SET status = 'completed' 
       WHERE game_id = $1 AND status != 'completed'`,
      [gameId]
    );
    
    // Clean up Redis keys
    await redis.del(`game:${gameId}:state`);
    await redis.del(`game:${gameId}:phase`);
    await redis.del(`game:${gameId}:betting_ends_at`);
    await redis.del(`game:${gameId}:active`);
    await redis.del(`game:${gameId}:closed`);
    await redis.del(`game:${gameId}:time_remaining`);
    
    // Check if users still connected
    const userCount = await this.getConnectedUserCount();
    
    if (userCount > 0) {
      // Auto-start next game
      logger.info(LogTag.GAME, { userCount }, `Starting next game for ${userCount} users`);
      await this.createGame();
    } else {
      // No users, go idle
      logger.info(LogTag.GAME, {}, 'No users connected, entering idle state');
      this.currentGameId = null;
      io.to('main').emit('game_waiting', { message: 'Waiting for players' });
    }
  }
  
  /**
   * Get connected user count
   */
  private async getConnectedUserCount(): Promise<number> {
    const sockets = await io.fetchSockets();
    return sockets.length;
  }
  
  /**
   * Resume betting timer for recovered game
   */
  async resumeBettingTimer(gameId: string): Promise<void> {
    logger.info(LogTag.TIMER, { gameId }, 'Resuming betting timer');
    
    try {
      // Calculate remaining time from database
      const result = await pool.query(
        'SELECT betting_ends_at, status FROM games WHERE game_id = $1',
        [gameId]
      );
      
      if (result.rows.length === 0) {
        console.error(`Game not found: ${gameId}`);
        return;
      }
      
      const { betting_ends_at, status } = result.rows[0];
      
      // If not in betting phase, skip
      if (status !== 'betting') {
        logger.warn(LogTag.TIMER, { gameId, status }, 'Game not in betting phase, skipping timer');
        return;
      }
      
      const bettingEndsAt = new Date(betting_ends_at);
      const now = new Date();
      const bettingEndsAtMs = bettingEndsAt.getTime();
      const nowMs = now.getTime();
      const remaining = Math.max(0, Math.floor((bettingEndsAtMs - nowMs) / 1000));
      
      logger.debug(LogTag.TIMER, { gameId, remaining }, 'Resuming timer');
      
      // If time has expired, just close betting
      if (remaining <= 0) {
        logger.info(LogTag.TIMER, { gameId }, 'Time expired, closing betting');
        await this.closeBetting(gameId);
      } else {
        // Start timer with calculated remaining time
        this.startBettingTimer(gameId, remaining);
      }
    } catch (error) {
      console.error(`Error resuming timer for game ${gameId}:`, error);
    }
  }
  
  /**
   * Complete active games (for graceful shutdown)
   */
  async completeActiveGames(): Promise<void> {
    console.log('🔄 Completing active games...');
    
    const activeGames = await pool.query(
      `SELECT game_id, status FROM games 
       WHERE status IN ('betting', 'result', 'dealing')
       ORDER BY created_at DESC`
    );
    
    logger.info(LogTag.RECOVERY, { count: activeGames.rows.length }, 'Found active games to complete');
    
    for (const game of activeGames.rows) {
      try {
        if (game.status === 'betting') {
          // Close betting and process game
          await this.closeBetting(game.game_id);
        } else if (game.status === 'result') {
          // Complete the game
          await this.completeGame(game.game_id);
        }
      } catch (error) {
        console.error(`Error completing game ${game.game_id}:`, error);
      }
    }
  }
  
  /**
   * Stop all timers (for shutdown)
   */
  stopTimers(): void {
    if (this.gameTimer) {
      clearInterval(this.gameTimer);
      this.gameTimer = null;
    }
    if (this.resultTimer) {
      clearInterval(this.resultTimer);
      this.resultTimer = null;
    }
    this.currentGameId = null;
  }
}

export const gameLoop = new GameLoopService();

