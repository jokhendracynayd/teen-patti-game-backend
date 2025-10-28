/**
 * Queue Service
 * 
 * High-level queue operations API
 * - Add bets to queue
 * - Add payouts to queue
 * - Get job status
 * - Get queue statistics
 * - Pause/resume queues
 */

import { betQueue } from '../queues/bet.queue';
import { payoutQueue } from '../queues/payout.queue';
import { BetJobData, PayoutJobData, JobPriority, JobResult } from '../types/queue';
import { randomUUID } from 'crypto';

export class QueueService {
  
  /**
   * Add bet to queue
   * Returns immediately (non-blocking)
   */
  async addBet(data: Omit<BetJobData, 'idempotencyKey'>): Promise<JobResult> {
    const idempotencyKey = randomUUID();
    
    const job = await betQueue.add('process_bet', {
      ...data,
      idempotencyKey
    }, {
      jobId: data.betId,  // Idempotency
      priority: data.priority,
      timeout: 30000
    });
    
    return {
      success: true,
      jobId: String(job.id!),
      betId: data.betId,
      message: 'Bet queued for processing'
    };
  }
  
  /**
   * Add payout to queue
   */
  async addPayout(data: Omit<PayoutJobData, 'idempotencyKey'>): Promise<JobResult> {
    const idempotencyKey = randomUUID();
    
    const job = await payoutQueue.add('process_payout', {
      ...data,
      idempotencyKey
    }, {
      jobId: `payout:${data.gameId}`,
      priority: JobPriority.HIGH,
      timeout: 60000
    });
    
    return {
      success: true,
      jobId: String(job.id!),
      message: 'Payout queued for processing'
    };
  }
  
  /**
   * Get job status
   */
  async getJobStatus(jobId: string): Promise<string> {
    const job = await betQueue.getJob(jobId) || await payoutQueue.getJob(jobId);
    if (!job) return 'unknown';
    
    return await job.getState();
  }
  
  /**
   * Get queue statistics
   */
  async getQueueStats() {
    const [betStats, payoutStats] = await Promise.all([
      this.getQueueMetrics(betQueue),
      this.getQueueMetrics(payoutQueue)
    ]);
    
    return { bets: betStats, payouts: payoutStats };
  }
  
  private async getQueueMetrics(queue: any) {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
      queue.getDelayedCount()
    ]);
    
    return { waiting, active, completed, failed, delayed };
  }
  
  /**
   * Emergency pause (stop accepting new jobs)
   */
  async pauseAllQueues(): Promise<void> {
    await Promise.all([
      betQueue.pause(),
      payoutQueue.pause()
    ]);
  }
  
  /**
   * Resume queues
   */
  async resumeAllQueues(): Promise<void> {
    await Promise.all([
      betQueue.resume(),
      payoutQueue.resume()
    ]);
  }
}

export const queueService = new QueueService();

