/**
 * Authentication Service
 * 
 * Handles user authentication, session management, and JWT token generation.
 * Provides both REST and Socket.IO authentication.
 */

import { randomUUID } from 'crypto';
import { pool } from '../config/database';
import { redis } from '../config/redis';
import { User } from '../types/database';
import { logger, LogTag } from '../utils/logger';

export class AuthService {
  
  /**
   * Register a new user
   */
  async register(name: string, email?: string): Promise<{ uid: string, balance: number }> {
    const uid = randomUUID();
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Insert user
      await client.query(
        `INSERT INTO users (uid, name, balance, created_at)
         VALUES ($1, $2, $3, NOW())`,
        [uid, name, 10000] // Default balance: 10000
      );
      
      await client.query('COMMIT');
      
      logger.info(LogTag.AUTH, { uid }, 'User registered');
      
      return { uid, balance: 10000 };
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  
  /**
   * Create a session for authenticated user
   */
  async createSession(uid: string): Promise<string> {
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 86400000); // 24 hours
    
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      
      // Insert session
      await client.query(
        `INSERT INTO sessions (session_id, uid, created_at, expires_at)
         VALUES ($1, $2, NOW(), $3)`,
        [sessionId, uid, expiresAt]
      );
      
      // Update user's last login
      await client.query(
        `UPDATE users SET last_login = NOW() WHERE uid = $1`,
        [uid]
      );
      
      await client.query('COMMIT');
      
      // Cache session in Redis
      await redis.setex(`session:${sessionId}`, 86400, uid); // 24 hours
      
      return sessionId;
      
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  
  /**
   * Validate session and get user ID
   */
  async validateSession(sessionId: string): Promise<string | null> {
    // Check Redis cache first
    const cachedUid = await redis.get(`session:${sessionId}`);
    if (cachedUid) {
      return cachedUid;
    }
    
    // Check database
    const result = await pool.query(
      `SELECT uid FROM sessions 
       WHERE session_id = $1 AND expires_at > NOW()`,
      [sessionId]
    );
    
    if (result.rows.length === 0) {
      return null;
    }
    
    const uid = result.rows[0].uid;
    
    // Cache for faster access
    await redis.setex(`session:${sessionId}`, 86400, uid);
    
    return uid;
  }
  
  /**
   * Get user by session ID
   */
  async getUserBySession(sessionId: string): Promise<User | null> {
    const uid = await this.validateSession(sessionId);
    
    if (!uid) {
      return null;
    }
    
    // Get user from database
    const result = await pool.query(
      'SELECT * FROM users WHERE uid = $1',
      [uid]
    );
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return result.rows[0];
  }
  
  /**
   * Get user by UID
   */
  async getUserByUid(uid: string): Promise<User | null> {
    // Try cache first
    const cached = await redis.get(`user:${uid}`);
    if (cached) {
      return JSON.parse(cached);
    }
    
    // Query database
    const result = await pool.query(
      'SELECT * FROM users WHERE uid = $1',
      [uid]
    );
    
    if (result.rows.length === 0) {
      return null;
    }
    
    const user = result.rows[0];
    
    // Cache for 5 minutes
    await redis.setex(`user:${uid}`, 300, JSON.stringify(user));
    
    return user;
  }
  
  /**
   * Logout (invalidate session)
   */
  async logout(sessionId: string): Promise<void> {
    // Delete from Redis
    await redis.del(`session:${sessionId}`);
    
    // Delete from database
    await pool.query(
      'DELETE FROM sessions WHERE session_id = $1',
      [sessionId]
    );
  }
  
  /**
   * Extend session expiration
   */
  async extendSession(sessionId: string): Promise<void> {
    await redis.expire(`session:${sessionId}`, 86400); // 24 hours
  }
}

export const authService = new AuthService();

