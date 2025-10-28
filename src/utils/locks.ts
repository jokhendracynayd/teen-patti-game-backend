/**
 * Redis Distributed Lock Utilities
 * 
 * Provides distributed locking mechanism to prevent race conditions
 * in concurrent wallet operations across multiple server instances.
 * 
 * Key Features:
 * - Lock expiration (auto-release after timeout)
 * - Token verification (only owner can release)
 * - Atomic operations (Lua scripts)
 * - Prevents concurrent balance modifications
 */

import { redis } from '../config/redis';
import { randomUUID } from 'crypto';

export interface Lock {
  key: string;
  token: string;
  acquired: boolean;
}

/**
 * Acquire a distributed lock with automatic expiration
 * Prevents race conditions for concurrent wallet operations
 * 
 * @param key - Lock key identifier (e.g., 'wallet:user123')
 * @param ttlMs - Time-to-live in milliseconds (default: 5000ms)
 * @returns Lock object with acquisition status
 * 
 * @example
 * const lock = await acquireLock('wallet:user123', 5000);
 * if (lock.acquired) {
 *   // Perform operation
 * }
 */
export async function acquireLock(
  key: string, 
  ttlMs: number = 5000
): Promise<Lock> {
  const token = randomUUID();
  const lockKey = `lock:${key}`;
  
  // SET if Not eXists with expiration
  const result = await redis.set(
    lockKey, 
    token, 
    'PX', ttlMs,  // Milliseconds
    'NX'          // Only set if not exists
  );
  
  return {
    key: lockKey,
    token,
    acquired: result === 'OK'
  };
}

/**
 * Release a lock (only if we own it)
 * Uses Lua script to ensure atomic check-and-delete operation
 * 
 * @param lock - Lock object to release
 * 
 * @example
 * await releaseLock(lock);
 */
export async function releaseLock(lock: Lock): Promise<void> {
  if (!lock.acquired) return;
  
  // Lua script ensures atomic check-and-delete
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  
  await redis.eval(script, 1, lock.key, lock.token);
}

/**
 * Execute function with automatic lock/unlock
 * Ensures lock is always released even if function throws error
 * 
 * @param key - Lock key identifier
 * @param fn - Function to execute while holding the lock
 * @param ttlMs - Lock timeout in milliseconds (default: 5000ms)
 * @returns Result of the function
 * @throws Error if lock acquisition fails
 * 
 * @example
 * const result = await withLock('wallet:user123', async () => {
 *   // Perform operation
 *   return await deductBalance(uid, amount);
 * });
 */
export async function withLock<T>(
  key: string,
  fn: () => Promise<T>,
  ttlMs: number = 5000
): Promise<T> {
  const lock = await acquireLock(key, ttlMs);
  
  if (!lock.acquired) {
    throw new Error(`Failed to acquire lock: ${key}`);
  }
  
  try {
    return await fn();
  } finally {
    await releaseLock(lock);
  }
}

