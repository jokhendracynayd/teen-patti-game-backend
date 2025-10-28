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
import { logger, LogTag } from '../utils/logger';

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
  logger.info(LogTag.REDIS, {}, 'Redis client connecting...');
});

redis.on('ready', () => {
  logger.info(LogTag.REDIS, {}, 'Redis client ready');
});

redis.on('error', (err) => {
  logger.error(LogTag.ERROR, { error: err.message || 'Unknown' }, 'Redis client error');
});

redis.on('close', () => {
  logger.warn(LogTag.REDIS, {}, 'Redis connection closed');
});

redis.on('reconnecting', () => {
  logger.info(LogTag.REDIS, {}, 'Redis reconnecting...');
});

/**
 * Test Redis connection
 */
export async function testRedisConnection(): Promise<void> {
  try {
    const result = await redis.ping();
    if (result === 'PONG') {
      logger.info(LogTag.REDIS, {}, 'Redis connection successful');
    }
  } catch (error) {
    logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Redis connection failed');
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
    logger.info(LogTag.REDIS, {}, 'Redis connections closed');
  } catch (error) {
    logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Error closing Redis connections');
    throw error;
  }
}

export default redis;

