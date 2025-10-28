/**
 * Recovery Service
 * 
 * Handles game state recovery after server crashes or restarts
 */

import { pool } from '../config/database';
import { gameLoop } from './game-loop.service';
import { logger, LogTag } from '../utils/logger';

export class RecoveryService {
  
  /**
   * Process stuck 'result' games: pay winners, mark losers
   */
  private async processResultGame(gameId: string): Promise<number> {
    // Get winning seat
    const gameResult = await pool.query(
      `SELECT winning_seat FROM games WHERE game_id = $1`,
      [gameId]
    );
    
    if (gameResult.rows.length === 0) {
      logger.error(LogTag.ERROR, { gameId }, 'Game not found');
      return 0;
    }
    
    const winningSeat = gameResult.rows[0].winning_seat;
    
    // Get all pending bets for this game
    const pendingBets = await pool.query(
      `SELECT bet_id, uid, seat, amount FROM bets 
       WHERE game_id = $1 AND status = 'pending'`,
      [gameId]
    );
    
    let processedCount = 0;
    const { walletService } = await import('./wallet.service');
    
    for (const bet of pendingBets.rows) {
      try {
        if (bet.seat === winningSeat) {
          // WINNER: Pay bet * 3
          const winAmount = bet.amount * 3;
          
          await walletService.addBalance({
            uid: bet.uid,
            amount: winAmount,
            betId: bet.bet_id,
            gameId
          });
          
          // Mark as won
          await pool.query(
            `UPDATE bets SET status = 'won', payout = $1 WHERE bet_id = $2`,
            [winAmount, bet.bet_id]
          );
          
          logger.info(LogTag.WALLET, { uid: bet.uid, amount: winAmount }, 'Paid winner');
        } else {
          // LOSER: Mark as lost (no refund)
          await pool.query(
            `UPDATE bets SET status = 'lost' WHERE bet_id = $1`,
            [bet.bet_id]
          );
          
          logger.debug(LogTag.BET, { betId: bet.bet_id }, 'Marked as lost');
        }
        
        processedCount++;
      } catch (error) {
        logger.error(LogTag.ERROR, { betId: bet.bet_id, error: error instanceof Error ? error.message : 'Unknown' }, 'Failed to process bet');
      }
    }
    
    return processedCount;
  }
  
  /**
   * Recover game state on server startup
   * 
   * Finds games stuck in 'betting' or 'result' status and recovers them
   */
  async recoverGameState(): Promise<void> {
    logger.info(LogTag.RECOVERY, {}, 'Checking for stuck games');
    
    try {
      // Count all stuck games
      const stuckGamesResult = await pool.query(
        `SELECT COUNT(*) as count FROM games WHERE status IN ('betting', 'result', 'dealing')`
      );
      const stuckCount = parseInt(stuckGamesResult.rows[0].count);
      
      if (stuckCount > 0) {
        logger.warn(LogTag.RECOVERY, { count: stuckCount }, 'Found stuck games, processing refunds and payouts');
        
        // Get all stuck games with their status
        const stuckGames = await pool.query(
          `SELECT game_id, status FROM games 
           WHERE status IN ('betting', 'result', 'dealing')`
        );
        
        let totalRefunded = 0;
        let totalPaidWinners = 0;
        
        const { walletService } = await import('./wallet.service');
        
        // Accumulate refunds by user across all games
        const userRefunds: Record<string, Array<{ amount: number; betId: string; gameId: string }>> = {};
        
        for (const game of stuckGames.rows) {
          try {
            if (game.status === 'result') {
              // Result status: Winner declared, pay winners
              logger.info(LogTag.RECOVERY, { gameId: game.game_id }, 'Processing result game');
              const processed = await this.processResultGame(game.game_id);
              totalPaidWinners += processed;
            } else {
              // Betting/Dealing status: No winner, accumulate refunds
              logger.debug(LogTag.RECOVERY, { gameId: game.game_id, status: game.status }, 'Collecting refunds');
              
              const pendingBets = await pool.query(
                `SELECT bet_id, uid, amount FROM bets 
                 WHERE game_id = $1 AND status = 'pending'`,
                [game.game_id]
              );
              
              // Accumulate by user
              for (const bet of pendingBets.rows) {
                if (!userRefunds[bet.uid]) {
                  userRefunds[bet.uid] = [];
                }
                userRefunds[bet.uid].push({
                  amount: bet.amount,
                  betId: bet.bet_id,
                  gameId: game.game_id
                });
              }
            }
          } catch (error) {
            logger.error(LogTag.ERROR, { gameId: game.game_id, error: error instanceof Error ? error.message : 'Unknown' }, 'Error processing game');
          }
        }
        
        // Batch process refunds by user
        logger.info(LogTag.RECOVERY, { users: Object.keys(userRefunds).length }, 'Processing batched refunds');
        
        for (const [uid, operations] of Object.entries(userRefunds)) {
          try {
            const totalAmount = operations.reduce((sum, op) => sum + op.amount, 0);
            logger.info(LogTag.WALLET, { uid, bets: operations.length, totalAmount }, 'Refunding bets');
            
            await walletService.batchAddBalance({
              uid,
              amounts: operations
            });
            
            // Mark all bets as refunded
            for (const op of operations) {
              await pool.query(
                `UPDATE bets SET status = 'refunded' WHERE bet_id = $1`,
                [op.betId]
              );
            }
            
            totalRefunded += operations.length;
            logger.info(LogTag.WALLET, { uid, count: operations.length }, 'Batched refunds');
          } catch (error) {
            logger.error(LogTag.ERROR, { uid, error: error instanceof Error ? error.message : 'Unknown' }, 'Failed to batch refund');
          }
        }
        
        logger.info(LogTag.RECOVERY, { refunds: totalRefunded, winners: totalPaidWinners }, 'Processed refunds and payouts');
        
        // NOW mark all games as completed
        const completeResult = await pool.query(
          `UPDATE games SET status = 'completed' 
           WHERE status IN ('betting', 'result', 'dealing')`
        );
        
        logger.info(LogTag.RECOVERY, { count: completeResult.rowCount }, 'Marked stuck games as completed');
      } else {
        logger.info(LogTag.RECOVERY, {}, 'No stuck games found');
      }
      
      // Now find and recover only the most recent game if exists (within last minute)
      const recentGame = await pool.query(
        `SELECT game_id, status, betting_ends_at, end_time, created_at
         FROM games 
         WHERE status IN ('betting', 'result', 'dealing')
         AND created_at > NOW() - INTERVAL '1 minute'
         ORDER BY created_at DESC
         LIMIT 1`
      );
      
      if (recentGame.rows.length === 0) {
        logger.info(LogTag.RECOVERY, {}, 'No recent game to recover');
        return;
      }
      
      const game = recentGame.rows[0];
      logger.warn(LogTag.RECOVERY, { gameId: game.game_id, status: game.status }, 'Found recent game to recover');
      
      try {
        await this.recoverGame(game);
        logger.info(LogTag.RECOVERY, {}, 'Game recovery complete');
      } catch (error) {
        logger.error(LogTag.ERROR, { gameId: game.game_id, error: error instanceof Error ? error.message : 'Unknown' }, 'Failed to recover game');
      }
    } catch (error) {
      logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Error during game recovery');
    }
  }
  
  /**
   * Recover a single game
   */
  private async recoverGame(game: any): Promise<void> {
    const { game_id, status, betting_ends_at } = game;
    
    if (status === 'betting') {
      // Check if betting should be closed
      const now = new Date();
      const bettingEndsAt = new Date(betting_ends_at);
      
      if (now > bettingEndsAt) {
        // Timer expired, close betting
        logger.info(LogTag.RECOVERY, { gameId: game_id }, 'Closing expired game');
        await gameLoop.closeBetting(game_id);
      } else {
        // Resume timer
        logger.info(LogTag.RECOVERY, { gameId: game_id }, 'Resuming game');
        await gameLoop.resumeBettingTimer(game_id);
      }
    }
    
    if (status === 'result') {
      // Complete the result phase and start next game
      logger.info(LogTag.RECOVERY, { gameId: game_id }, 'Completing game');
      await gameLoop.completeGame(game_id);
    }
    
    if (status === 'dealing') {
      // Game was dealing cards, force completion
      logger.info(LogTag.RECOVERY, { gameId: game_id }, 'Force completing dealing game');
      
      // Try to complete it
      try {
        await gameLoop.closeBetting(game_id);
      } catch (error) {
        // If that fails, just mark as completed
        await pool.query(
          `UPDATE games SET status = 'completed' WHERE game_id = $1`,
          [game_id]
        );
      }
    }
  }
}

export const recoveryService = new RecoveryService();

