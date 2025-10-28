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
    console.log('Manual review required:', job.data);
  });
  
  // Event listeners - Bet Queue
  betQueue.on('completed', (job) => {
    console.log(`✅ Bet job completed: ${job.id}`);
  });
  
  betQueue.on('failed', (job, err) => {
    console.error(`❌ Bet job failed: ${job.id}`, err.message);
  });
  
  betQueue.on('stalled', (job) => {
    console.warn(`⚠️ Bet job stalled: ${job.id}`);
  });
  
  // Event listeners - Payout Queue
  payoutQueue.on('completed', (job) => {
    console.log(`✅ Payout job completed: ${job.id}`);
  });
  
  payoutQueue.on('failed', (job, err) => {
    console.error(`🚨 CRITICAL: Payout job failed: ${job.id}`, err.message);
    // TODO: Send alert to admin
  });
  
  // Error handlers
  betQueue.on('error', (error) => {
    console.error('Bet queue error:', error);
  });
  
  payoutQueue.on('error', (error) => {
    console.error('Payout queue error:', error);
  });
  
  console.log('🚀 Workers started successfully');
  console.log('  - Bet workers: 50 concurrent');
  console.log('  - Payout workers: 10 concurrent');
}

/**
 * Graceful shutdown
 */
export async function stopWorkers(): Promise<void> {
  console.log('🛑 Stopping workers...');
  
  // Wait for active jobs to complete
  await betQueue.close();
  await payoutQueue.close();
  await deadLetterQueue.close();
  
  console.log('✅ Workers stopped gracefully');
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

