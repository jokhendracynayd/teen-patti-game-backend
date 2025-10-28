/**
 * Queue Job Data Types
 * 
 * Strongly-typed job data for queue operations
 * Ensures type safety across the application
 */

import { Card, Seat } from './database';

export enum JobPriority {
  LOW = 10,
  NORMAL = 5,
  HIGH = 1,
  CRITICAL = 0
}

export enum JobStatus {
  WAITING = 'waiting',
  ACTIVE = 'active',
  COMPLETED = 'completed',
  FAILED = 'failed',
  DELAYED = 'delayed',
  PAUSED = 'paused'
}

/**
 * Bet job data
 * Every field required for audit trail
 */
export interface BetJobData {
  // Identity
  betId: string;
  uid: string;
  gameId: string;
  
  // Bet details
  seat: Seat;
  amount: number;
  
  // Metadata
  timestamp: number;
  priority: JobPriority;
  clientIp?: string;
  userAgent?: string;
  
  // Idempotency
  idempotencyKey: string;
}

/**
 * Payout job data
 */
export interface PayoutJobData {
  // Game context
  gameId: string;
  winningSeat: Seat;
  
  // Payouts
  payouts: Array<{
    uid: string;
    betId: string;
    amount: number;
    multiplier: number;  // 3x for Teen Patti
  }>;
  
  // Metadata
  timestamp: number;
  totalPayout: number;
  
  // Idempotency
  idempotencyKey: string;
}

/**
 * Game result job data
 */
export interface GameResultJobData {
  gameId: string;
  winningSeat: Seat;
  cards: {
    A: Card[];
    B: Card[];
    C: Card[];
  };
  handRanks: {
    A: number;
    B: number;
    C: number;
  };
  potTotals: {
    A: number;
    B: number;
    C: number;
  };
  totalPayout: number;
  houseProfit: number;
  rtpPercentage: number;
  timestamp: number;
}

/**
 * Job result (returned to caller)
 */
export interface JobResult {
  success: boolean;
  jobId: string;
  betId?: string;
  message?: string;
  error?: string;
}

/**
 * Dead letter job data structure
 */
export interface DeadLetterJobData {
  originalQueue: string;
  originalJobId: string;
  originalData: any;
  error: string;
  attemptsMade: number;
  failedAt: Date;
  stackTrace?: string;
}

