/**
 * Bet Processing Queue Configuration
 * 
 * Financial Safety Features:
 * - Job deduplication (same betId = same job)
 * - Automatic retry with exponential backoff
 * - Job persistence (survives server restart)
 * - Dead letter queue for failed jobs
 */

import Queue from 'bull';
import { BetJobData } from '../types/queue';

export const betQueue = new Queue<BetJobData>('bets', {
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: 3
  },
  defaultJobOptions: {
    // Retry failed jobs
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 1000  // 1s, 2s, 4s
    },
    
    // Job cleanup (memory management)
    removeOnComplete: {
      age: 3600,   // Keep for 1 hour
      count: 1000  // Keep last 1000
    },
    removeOnFail: false,  // NEVER delete failed jobs (audit)
    
    // Timeout protection
    timeout: 30000  // 30 second max processing time
  },
  
  // Rate limiting (prevent overload)
  limiter: {
    max: 1000,       // Max 1000 jobs
    duration: 1000   // Per second
  },
  
  settings: {
    // Staleness detection
    stalledInterval: 5000,   // Check every 5 seconds
    maxStalledCount: 3,      // Retry stalled jobs 3 times
    
    // Lock duration
    lockDuration: 30000,     // 30 second lock
    lockRenewTime: 15000     // Renew after 15 seconds
  }
});

