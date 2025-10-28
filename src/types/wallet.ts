/**
 * Wallet Service Type Definitions
 * 
 * TypeScript interfaces and types for wallet operations
 * ensuring type safety across the application.
 */

import { TransactionType } from './database';

/**
 * Result of balance retrieval operation
 */
export interface BalanceResult {
  /** User identifier */
  uid: string;
  
  /** Current balance */
  balance: number;
  
  /** Whether balance was retrieved from cache */
  cached: boolean;
}

/**
 * Request to deduct balance for a bet
 */
export interface DeductionRequest {
  /** User identifier */
  uid: string;
  
  /** Amount to deduct */
  amount: number;
  
  /** Game identifier */
  gameId: string;
  
  /** Bet identifier (for idempotency) */
  betId: string;
}

/**
 * Request to add balance (payout or refund)
 */
export interface PayoutRequest {
  /** User identifier */
  uid: string;
  
  /** Amount to add */
  amount: number;
  
  /** Bet identifier (for idempotency) */
  betId: string;
  
  /** Game identifier (optional) */
  gameId?: string;
}

/**
 * Transaction record structure
 */
export interface TransactionRecord {
  txId: string;
  uid: string;
  type: TransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  gameId?: string;
  betId?: string;
  createdAt: Date;
}

/**
 * Batch payout entry for multiple winners
 */
export interface BatchPayout {
  /** User identifier */
  uid: string;
  
  /** Amount to pay */
  amount: number;
  
  /** Bet identifier (for idempotency) */
  betId: string;
}

/**
 * User wallet statistics
 */
export interface WalletStats {
  totalDeposits: number;
  totalWithdrawals: number;
  netBalance: number;
  transactionCount: number;
}

