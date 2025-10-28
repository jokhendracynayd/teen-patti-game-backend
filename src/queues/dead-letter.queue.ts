/**
 * Dead Letter Queue
 * 
 * Stores jobs that failed after all retry attempts
 * Enables manual review and reprocessing
 */

import Queue from 'bull';
import { redis } from '../config/redis';
import type { DeadLetterJobData } from '../types/queue';

/**
 * Dead Letter Queue
 */
export const deadLetterQueue = new Queue<DeadLetterJobData>('dead_letter', {
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined
  },
  defaultJobOptions: {
    removeOnComplete: false,  // Keep forever
    removeOnFail: false       // Keep forever
  }
});

// Export queue name for consistency
export const QUEUE_NAMES = {
  BET: 'bets',
  PAYOUT: 'payouts',
  GAME_RESULT: 'game_results',
  DEAD_LETTER: 'dead_letter'
} as const;

