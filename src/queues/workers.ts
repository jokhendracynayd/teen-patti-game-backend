/**
 * Queue Workers Management
 * 
 * Initialize and manage queue workers
 * - Bet processing (50 concurrent jobs)
 * - Payout processing (10 concurrent jobs)
 * - Dead letter queue (manual processing)
 * - Event listeners and graceful shutdown
 */

import { betQueue } from './bet.queue';
import { payoutQueue } from './payout.queue';
import { deadLetterQueue } from './dead-letter.queue';
import { processBet } from './bet.processor';
import { processPayout } from './payout.processor';
import { logger, LogTag } from '../utils/logger';

/**
 * Start all queue workers
 */
export function startWorkers(): void {
  
  // Bet processing (50 concurrent jobs)
  betQueue.process('process_bet', 50, processBet);
  
  // Payout processing (10 concurrent jobs - more careful)
  payoutQueue.process('process_payout', 10, processPayout);
  
  // Dead letter queue (manual processing)
  deadLetterQueue.process('manual_review', 1, async (job) => {
    // Admin manually triggers reprocessing
    logger.warn(LogTag.QUEUE, { queue: 'dead_letter', jobId: job.id }, 'Manual review required');
  });
  
  // Event listeners - Bet Queue
  betQueue.on('completed', (job) => {
    logger.info(LogTag.QUEUE, { queue: 'bets', jobId: job.id }, 'Bet job completed');
  });
  
  betQueue.on('failed', (job, err) => {
    logger.error(LogTag.ERROR, { queue: 'bets', jobId: job.id, error: err.message }, 'Bet job failed');
  });
  
  betQueue.on('stalled', (job) => {
    logger.warn(LogTag.QUEUE, { queue: 'bets', jobId: job.id }, 'Bet job stalled');
  });
  
  // Event listeners - Payout Queue
  payoutQueue.on('completed', (job) => {
    logger.info(LogTag.QUEUE, { queue: 'payouts', jobId: job.id }, 'Payout job completed');
  });
  
  payoutQueue.on('failed', (job, err) => {
    logger.error(LogTag.ERROR, { queue: 'payouts', jobId: job.id, error: err.message }, 'CRITICAL: Payout job failed');
    // TODO: Send alert to admin
  });
  
  // Error handlers
  betQueue.on('error', (error) => {
    logger.error(LogTag.ERROR, { queue: 'bets', error: error instanceof Error ? error.message : 'Unknown' }, 'Bet queue error');
  });
  
  payoutQueue.on('error', (error) => {
    logger.error(LogTag.ERROR, { queue: 'payouts', error: error instanceof Error ? error.message : 'Unknown' }, 'Payout queue error');
  });
  
  logger.info(LogTag.QUEUE, { betWorkers: 50, payoutWorkers: 10 }, 'Workers started successfully');
}

/**
 * Graceful shutdown
 */
export async function stopWorkers(): Promise<void> {
  logger.info(LogTag.QUEUE, {}, 'Stopping workers...');
  
  // Wait for active jobs to complete
  await betQueue.close();
  await payoutQueue.close();
  await deadLetterQueue.close();
  
  logger.info(LogTag.QUEUE, {}, 'Workers stopped gracefully');
}

// Handle process termination
process.on('SIGTERM', async () => {
  await stopWorkers();
  process.exit(0);
});

process.on('SIGINT', async () => {
  await stopWorkers();
  process.exit(0);
});

