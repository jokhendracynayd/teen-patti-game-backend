/**
 * Redis Configuration
 * 
 * Redis connection setup for:
 * - Session storage
 * - Socket.IO adapter (multi-server support)
 * - Balance caching
 * - Bull queue backend
 */

import Redis from 'ioredis';
import 'dotenv/config';

const redisConfig = {
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  lazyConnect: false,
  retryStrategy: (times: number) => {
    // Reconnect after exponential backoff
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
};

/**
 * Redis client for general operations (sessions, caching, etc.)
 */
export const redis = new Redis(redisConfig);

/**
 * Redis client for Socket.IO adapter
 */
export const pubClient = new Redis(redisConfig);
export const subClient = new Redis(redisConfig);

// Handle connection events
redis.on('connect', () => {
  console.log('🔄 Redis client connecting...');
});

redis.on('ready', () => {
  console.log('✅ Redis client ready');
});

redis.on('error', (err) => {
  console.error('❌ Redis client error:', err);
});

redis.on('close', () => {
  console.log('🔴 Redis connection closed');
});

redis.on('reconnecting', () => {
  console.log('🔄 Redis reconnecting...');
});

/**
 * Test Redis connection
 */
export async function testRedisConnection(): Promise<void> {
  try {
    const result = await redis.ping();
    if (result === 'PONG') {
      console.log('✅ Redis connection successful');
    }
  } catch (error) {
    console.error('❌ Redis connection failed:', error);
    throw error;
  }
}

/**
 * Graceful shutdown
 */
export async function closeRedis(): Promise<void> {
  try {
    await redis.quit();
    await pubClient.quit();
    await subClient.quit();
    console.log('✅ Redis connections closed');
  } catch (error) {
    console.error('❌ Error closing Redis connections:', error);
    throw error;
  }
}

export default redis;

