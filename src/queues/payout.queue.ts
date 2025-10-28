/**
 * Payout Processing Queue Configuration
 * 
 * Separated from bet queue because:
 * - Payouts are critical (money OUT)
 * - Different retry strategy
 * - Higher priority processing
 * - Separate monitoring
 */

import Queue from 'bull';
import { PayoutJobData } from '../types/queue';

export const payoutQueue = new Queue<PayoutJobData>('payouts', {
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: 5  // More retries for payouts
  },
  defaultJobOptions: {
    attempts: 5,  // More retries than bets
    backoff: {
      type: 'exponential',
      delay: 2000  // 2s, 4s, 8s, 16s, 32s
    },
    removeOnComplete: {
      age: 86400,    // Keep for 24 hours
      count: 10000   // Keep more history
    },
    removeOnFail: false,  // NEVER delete
    timeout: 60000,       // 60 second timeout (batch operations)
    priority: 1           // Higher priority than bets
  },
  limiter: {
    max: 500,       // Lower rate (more careful)
    duration: 1000
  }
});

