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

export class GameLoopService {
  
  private currentGameId: string | null = null;
  private gameTimer: NodeJS.Timeout | null = null;
  private resultTimer: NodeJS.Timeout | null = null;
  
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
      
      // Store timer state in Redis (survive restarts)
      await redis.setex(`game:${gameId}:state`, 60, 'betting');
      await redis.set(`game:${gameId}:betting_ends_at`, bettingEndsAt.toISOString());
      
      // Start betting timer
      this.startBettingTimer(gameId, 30);
      
      // Broadcast to FIXED room (all users always in 'main' room)
      io.to('main').emit('game_starting', {
        gameId,
        phase: GamePhase.BETTING,
        timeRemaining: 30,
        bettingEndsAt
      });
      
      console.log(`🎮 New game started: ${gameId}`);
      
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
   * Start betting countdown timer (uses database time for accuracy)
   */
  private startBettingTimer(gameId: string, seconds: number): void {
    this.gameTimer = setInterval(async () => {
      try {
        // Calculate remaining time from database (authoritative source)
        const result = await pool.query(
          'SELECT betting_ends_at FROM games WHERE game_id = $1',
          [gameId]
        );
        
        if (result.rows.length === 0) {
          clearInterval(this.gameTimer!);
          return;
        }
        
        const bettingEndsAt = result.rows[0].betting_ends_at;
        const now = new Date();
        
        // Convert to UTC timestamps to avoid timezone issues
        const bettingEndsAtMs = new Date(bettingEndsAt).getTime();
        const nowMs = now.getTime();
        const remaining = Math.max(0, Math.floor((bettingEndsAtMs - nowMs) / 1000));
        
        // Broadcast timer update every second for smooth countdown
        io.to('main').emit('timer_update', {
          gameId,
          phase: GamePhase.BETTING,
          timeRemaining: remaining
        });
        
        if (remaining <= 0) {
          clearInterval(this.gameTimer!);
          // Only close betting once (check if already closed)
          const gameCheck = await pool.query(
            'SELECT status FROM games WHERE game_id = $1',
            [gameId]
          );
          
          // Only close if still in betting phase
          if (gameCheck.rows.length > 0 && gameCheck.rows[0].status === 'betting') {
            await this.closeBetting(gameId);
          }
        }
      } catch (error) {
        console.error('Timer error:', error);
        clearInterval(this.gameTimer!);
      }
    }, 1000);
  }
  
  /**
   * Close betting and determine winner
   */
  async closeBetting(gameId: string): Promise<void> {
    console.log(`⏰ Betting closed for game: ${gameId}`);
    
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');
      
      // Update status
      await client.query(
        `UPDATE games SET status = 'dealing' WHERE game_id = $1`,
        [gameId]
      );
      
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
        console.log(`⚠️ RTP Control: Blocking winner ${winner} to prevent cascading RTP violation`);
        
        // Find alternative winner (prefer lowest RTP users)
        const candidates: Seat[] = [];
        if (winner !== 'A') candidates.push('A');
        if (winner !== 'B') candidates.push('B');
        if (winner !== 'C') candidates.push('C');
        
        for (const seat of candidates) {
          const allowed = await rtpService.shouldAllowWinner(seat, gameId);
          if (allowed) {
            console.log(`✅ RTP Control: Changed winner from ${winner} to ${seat}`);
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
      
      // Record game result
      await client.query(
        `INSERT INTO game_results 
         (game_id, winning_seat, seat_a_hand_rank, seat_b_hand_rank, seat_c_hand_rank,
          seat_a_total_bets, seat_b_total_bets, seat_c_total_bets,
          total_pot, total_payout, house_profit, rtp_percentage, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())`,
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
      
      console.log(`🏆 Winner determined: Seat ${winner}`);
      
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
   * Start result display timer (5 seconds) - uses database time for accuracy
   */
  private startResultTimer(gameId: string, gameResult?: any, winningBetsList: any[] = [], totalPayout: number = 0): void {
    this.resultTimer = setInterval(async () => {
      try {
        // Calculate remaining time from result_end_time stored in database
        const result = await pool.query(
          'SELECT end_time FROM games WHERE game_id = $1',
          [gameId]
        );
        
        if (result.rows.length === 0) {
          clearInterval(this.resultTimer!);
          return;
        }
        
        const endTime = result.rows[0].end_time;
        if (!endTime) {
          clearInterval(this.resultTimer!);
          return;
        }
        
        // Calculate remaining (5 seconds after end_time)
        const resultEndTime = new Date(endTime.getTime() + 5000);
        const now = new Date();
        const remaining = Math.max(0, Math.floor((resultEndTime.getTime() - now.getTime()) / 1000));
        
        // Broadcast timer update every second for smooth countdown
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
          console.log(`⏳ Waiting 5 seconds to show result before starting next game`);
          setTimeout(async () => {
            await this.completeGame(gameId);
          }, 5000); // 5 second delay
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
    console.log(`✅ Game completed: ${gameId}`);
    
    // Mark game as completed
    await pool.query(
      `UPDATE games SET status = 'completed' WHERE game_id = $1`,
      [gameId]
    );
    
    // Check if users still connected
    const userCount = await this.getConnectedUserCount();
    
    if (userCount > 0) {
      // Auto-start next game
      console.log(`👥 ${userCount} users connected, starting next game...`);
      await this.createGame();
    } else {
      // No users, go idle
      console.log(`💤 No users connected, entering idle state`);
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
    console.log(`▶️ Resuming betting timer for game: ${gameId}`);
    
    // Start timer with database time
    this.startBettingTimer(gameId, 0); // Will calculate from DB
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
    
    console.log(`Found ${activeGames.rows.length} active games to complete`);
    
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

