/**
 * RTP Control Service
 * 
 * Scalable RTP enforcement for millions of users:
 * - Batch updates (1 query per game)
 * - Redis caching (reduce DB load)
 * - Pre-check RTP before determining winner
 * - Prevents cascading RTP violations
 */

import { pool } from '../config/database';
import { redis } from '../config/redis';
import { randomUUID } from 'crypto';
import { logger, LogTag } from '../utils/logger';

interface RTPServiceConfig {
  targetRTP: number;
  maxUserNetProfit: number;
  maxSessionProfit: number;
  maxWinStreak: number;
  houseEdgeTrigger: number;
}

interface RTPCheckResult {
  shouldWin: boolean;
  reason: string;
  rtpDeviation: number;
  currentRTP: number;
}

export class RTPService {
  
  /**
   * Get RTP configuration
   */
  async getConfig(): Promise<RTPServiceConfig> {
    const cached = await redis.get('rtp:config');
    if (cached) {
      return JSON.parse(cached);
    }
    
    const result = await pool.query(
      'SELECT * FROM rtp_config ORDER BY updated_at DESC LIMIT 1'
    );
    
    const config = result.rows[0] || {
      target_rtp: 95.00,
      max_user_net_profit: 100000,
      max_session_profit: 10000,
      max_win_streak: 5,
      house_edge_trigger: 3.00
    };
    
    const rtpConfig: RTPServiceConfig = {
      targetRTP: parseFloat(config.target_rtp),
      maxUserNetProfit: parseInt(config.max_user_net_profit),
      maxSessionProfit: parseInt(config.max_session_profit),
      maxWinStreak: parseInt(config.max_win_streak),
      houseEdgeTrigger: parseFloat(config.house_edge_trigger)
    };
    
    // Cache for 60 seconds
    await redis.setex('rtp:config', 60, JSON.stringify(rtpConfig));
    
    return rtpConfig;
  }
  
  /**
   * Get user RTP with caching
   * Fast: Uses Redis cache
   */
  async getUserRTP(uid: string): Promise<number> {
    // Try cache first
    const cached = await redis.get(`rtp:${uid}`);
    if (cached !== null) {
      return parseFloat(cached);
    }
    
    // Cache miss → query database
    const result = await pool.query(
      `SELECT actual_rtp FROM user_rtp_tracking WHERE uid = $1`,
      [uid]
    );
    
    const rtp = result.rows.length > 0 
      ? parseFloat(result.rows[0].actual_rtp || '0')
      : 0;
    
    // Cache for 5 seconds
    await redis.setex(`rtp:${uid}`, 5, rtp.toString());
    
    return rtp;
  }
  
  /**
   * Initialize user RTP tracking
   */
  async initializeUserRTP(uid: string): Promise<void> {
    const exists = await pool.query(
      'SELECT 1 FROM user_rtp_tracking WHERE uid = $1',
      [uid]
    );
    
    if (exists.rows.length === 0) {
      await pool.query(
        `INSERT INTO user_rtp_tracking 
         (uid, lifetime_wagered, lifetime_won, actual_rtp, expected_rtp, rtp_deviation, should_apply_house_edge, last_calculated)
         VALUES ($1, 0, 0, 0.00, 95.00, 0.00, FALSE, NOW())`,
        [uid]
      );
      
      // Initialize cache
      await redis.setex(`rtp:${uid}`, 300, '0');
    }
  }
  
  /**
   * Pre-check: Would this user exceed RTP if they win?
   * 
   * IMPORTANT: Used BEFORE determining winner to prevent cascading RTP violations
   */
  async wouldExceedRTP(uid: string, wouldWin: number, wagered: number): Promise<{
    wouldExceed: boolean;
    currentRTP: number;
    newRTP: number;
    reason: string;
  }> {
    // Get current RTP
    const currentRTP = await this.getUserRTP(uid);
    
    // Get current tracking
    const result = await pool.query(
      `SELECT lifetime_wagered, lifetime_won FROM user_rtp_tracking WHERE uid = $1`,
      [uid]
    );
    
    if (result.rows.length === 0) {
      return {
        wouldExceed: false,
        currentRTP: 0,
        newRTP: 0,
        reason: 'New user'
      };
    }
    
    const { lifetime_wagered, lifetime_won } = result.rows[0];
    const newWagered = parseInt(lifetime_wagered) + wagered;
    const newWon = parseInt(lifetime_won) + wouldWin;
    
    const newRTP = newWagered > 0 ? (newWon / newWagered) * 100 : 0;
    
    // Get config
    const config = await this.getConfig();
    
    // Check if would exceed target RTP + trigger
    const wouldExceed = newRTP > (config.targetRTP + config.houseEdgeTrigger);
    
    return {
      wouldExceed,
      currentRTP,
      newRTP,
      reason: wouldExceed ? `Would reach ${newRTP.toFixed(2)}% RTP` : 'Within limits'
    };
  }
  
  /**
   * Pre-check winners: Ensure no one will exceed RTP after winning
   * 
   * This prevents the cascading RTP issue where:
   * - We force Jack to lose (105% RTP)
   * - John wins instead → John's RTP jumps to 150%
   */
  async shouldAllowWinner(seat: 'A' | 'B' | 'C', gameId: string): Promise<boolean> {
    // Get all bets on this seat
    const bets = await pool.query(
      `SELECT uid, amount FROM bets WHERE game_id = $1 AND seat = $2 AND status = 'pending'`,
      [gameId, seat]
    );
    
    // Check each user's RTP before allowing win
    for (const bet of bets.rows) {
      const wouldWin = bet.amount * 3;
      const check = await this.wouldExceedRTP(bet.uid, wouldWin, bet.amount);
      
      // If ANY user would exceed RTP, don't allow this seat to win
      if (check.wouldExceed && check.newRTP > 98) {
        logger.warn(LogTag.RTP, { seat, uid: bet.uid, rtp: check.newRTP.toFixed(2) }, `Blocking ${seat} win: would reach ${check.newRTP.toFixed(2)}% RTP`);
        return false;
      }
    }
    
    return true;
  }
  
  /**
   * Force specific outcome for RTP control
   */
  async forceOutcome(gameId: string, uid: string, losingSeat: 'A' | 'B' | 'C'): Promise<void> {
    await pool.query(
      `INSERT INTO game_outcome_overrides (override_id, game_id, uid, reason, forced_outcome, applied)
       VALUES ($1, $2, $3, $4, $5, FALSE)
       ON CONFLICT (game_id, uid) 
       DO UPDATE SET forced_outcome = EXCLUDED.forced_outcome, reason = EXCLUDED.reason`,
      [randomUUID(), gameId, uid, 'RTP control - force loss', losingSeat]
    );
  }
  
  /**
   * Batch update RTP for all users in game
   * 
   * SCALABILITY: Single SQL query updates ALL users at once
   * IDEMPOTENCY: Check if already updated to prevent duplicates
   */
  async batchUpdateGameRTP(gameId: string): Promise<void> {
    const idempotencyKey = `rtp_update:${gameId}`;
    
    // Check if already updated (idempotency)
    const exists = await redis.get(idempotencyKey);
    if (exists) {
      logger.debug(LogTag.RTP, { gameId }, 'Skipping duplicate RTP update');
      return;
    }
    
    // Single query updates ALL users in this game
    await pool.query(
      `UPDATE user_rtp_tracking urt
       SET lifetime_wagered = lifetime_wagered + COALESCE(
         (SELECT SUM(amount) FROM bets WHERE uid = urt.uid AND game_id = $1 AND status = 'pending'),
         0
       ),
       lifetime_won = lifetime_won + COALESCE(
         (SELECT SUM(CASE WHEN b.seat = g.winning_seat THEN b.amount * 3 ELSE 0 END)
          FROM bets b
          JOIN games g ON b.game_id = g.game_id
          WHERE b.uid = urt.uid 
          AND b.game_id = $1 
          AND b.status IN ('won', 'pending')),
         0
       ),
       actual_rtp = CASE
         WHEN lifetime_wagered + COALESCE(
           (SELECT SUM(amount) FROM bets WHERE uid = urt.uid AND game_id = $1 AND status = 'pending'),
           0
         ) > 0
         THEN (lifetime_won + COALESCE(
           (SELECT SUM(CASE WHEN b.seat = g.winning_seat THEN b.amount * 3 ELSE 0 END)
            FROM bets b
            JOIN games g ON b.game_id = g.game_id
            WHERE b.uid = urt.uid AND b.game_id = $1 AND b.status IN ('won', 'pending')),
           0
         ))::DECIMAL / (lifetime_wagered + COALESCE(
           (SELECT SUM(amount) FROM bets WHERE uid = urt.uid AND game_id = $1 AND status = 'pending'),
           0
         ))::DECIMAL * 100
         ELSE 0
       END,
       rtp_deviation = actual_rtp - expected_rtp,
       should_apply_house_edge = CASE
         WHEN ABS(actual_rtp - expected_rtp) > (SELECT house_edge_trigger FROM rtp_config ORDER BY updated_at DESC LIMIT 1)
         THEN TRUE
         ELSE FALSE
       END,
       last_calculated = NOW()
       WHERE EXISTS (
         SELECT 1 FROM bets WHERE uid = urt.uid AND game_id = $1
       )`,
      [gameId]
    );
    
    // Invalidate cache for users in this game
    const users = await pool.query(
      'SELECT DISTINCT uid FROM bets WHERE game_id = $1',
      [gameId]
    );
    
    for (const user of users.rows) {
      await redis.del(`rtp:${user.uid}`);
    }
    
    // Mark as updated (5 min TTL)
    await redis.setex(idempotencyKey, 300, '1');
    logger.info(LogTag.RTP, { gameId }, 'RTP batch update complete');
  }
  
  /**
   * Enforce RTP limits (sampled approach)
   * 
   * Only check top 100 worst offenders per game (scalable)
   */
  async enforceRTPLimits(gameId: string): Promise<{
    forcedUsers: string[];
    exemptUsers: string[];
  }> {
    const config = await this.getConfig();
    
    // Get top 100 worst offenders (users with highest RTP)
    const highRTPUsers = await pool.query(
      `SELECT uid FROM user_rtp_tracking 
       WHERE actual_rtp > $1 
       ORDER BY actual_rtp DESC 
       LIMIT 100`,
      [config.targetRTP]
    );
    
    const forcedUsers: string[] = [];
    const exemptUsers: string[] = [];
    
    // Check each high-RTP user
    for (const user of highRTPUsers.rows) {
      const rtp = await this.getUserRTP(user.uid);
      
      // If RTP is too high, pre-mark them for forced loss
      // (The actual seat will be determined later by shouldAllowWinner)
      if (rtp > config.targetRTP + config.houseEdgeTrigger) {
        // Mark user for forced outcome (seat will be determined when winner is found)
        await this.forceOutcome(gameId, user.uid, 'A' as 'A' | 'B' | 'C'); // Temporary, will be overridden
        forcedUsers.push(user.uid);
      } else {
        exemptUsers.push(user.uid);
      }
    }
    
    return { forcedUsers, exemptUsers };
  }
  
  /**
   * Check if user is in forced outcome list
   */
  async hasForcedOutcome(gameId: string, uid: string): Promise<'A' | 'B' | 'C' | null> {
    const result = await pool.query(
      `SELECT forced_outcome FROM game_outcome_overrides 
       WHERE game_id = $1 AND uid = $2 AND applied = FALSE`,
      [gameId, uid]
    );
    
    if (result.rows.length > 0) {
      return result.rows[0].forced_outcome;
    }
    
    return null;
  }
  
  /**
   * Mark override as applied
   */
  async markOverrideApplied(gameId: string, uid: string): Promise<void> {
    await pool.query(
      `UPDATE game_outcome_overrides SET applied = TRUE 
       WHERE game_id = $1 AND uid = $2`,
      [gameId, uid]
    );
  }
  
  /**
   * Get users with suspiciously high RTP
   */
  async getHighRTPUsers(limit: number = 100): Promise<Array<{
    uid: string;
    actual_rtp: number;
    lifetime_wagered: number;
    lifetime_won: number;
    rtp_deviation: number;
  }>> {
    const result = await pool.query(
      `SELECT uid, actual_rtp, lifetime_wagered, lifetime_won, rtp_deviation
       FROM user_rtp_tracking
       WHERE actual_rtp > 95
       ORDER BY actual_rtp DESC
       LIMIT $1`,
      [limit]
    );
    
    return result.rows.map(row => ({
      uid: row.uid,
      actual_rtp: parseFloat(row.actual_rtp),
      lifetime_wagered: parseInt(row.lifetime_wagered),
      lifetime_won: parseInt(row.lifetime_won),
      rtp_deviation: parseFloat(row.rtp_deviation)
    }));
  }
}

export const rtpService = new RTPService();

