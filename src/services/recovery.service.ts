/**
 * Recovery Service
 * 
 * Handles game state recovery after server crashes or restarts
 */

import { pool } from '../config/database';
import { gameLoop } from './game-loop.service';

export class RecoveryService {
  
  /**
   * Recover game state on server startup
   * 
   * Finds games stuck in 'betting' or 'result' status and recovers them
   */
  async recoverGameState(): Promise<void> {
    console.log('🔄 Checking for games to recover...');
    
    try {
      // Find games stuck in betting or result status
      const stuckGames = await pool.query(
        `SELECT game_id, status, betting_ends_at, end_time, created_at
         FROM games 
         WHERE status IN ('betting', 'result', 'dealing')
         AND created_at > NOW() - INTERVAL '10 minutes'
         ORDER BY created_at DESC`
      );
      
      if (stuckGames.rows.length === 0) {
        console.log('✅ No games need recovery');
        return;
      }
      
      console.log(`⚠️ Found ${stuckGames.rows.length} games to recover`);
      
      for (const game of stuckGames.rows) {
        try {
          await this.recoverGame(game);
        } catch (error) {
          console.error(`❌ Failed to recover game ${game.game_id}:`, error);
        }
      }
      
      console.log('✅ Game recovery complete');
    } catch (error) {
      console.error('❌ Error during game recovery:', error);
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
        console.log(`⏰ Closing expired game: ${game_id}`);
        await gameLoop.closeBetting(game_id);
      } else {
        // Resume timer
        console.log(`▶️ Resuming game: ${game_id}`);
        await gameLoop.resumeBettingTimer(game_id);
      }
    }
    
    if (status === 'result') {
      // Complete the result phase and start next game
      console.log(`✅ Completing game: ${game_id}`);
      await gameLoop.completeGame(game_id);
    }
    
    if (status === 'dealing') {
      // Game was dealing cards, force completion
      console.log(`🔄 Force completing dealing game: ${game_id}`);
      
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

