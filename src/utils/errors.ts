/**
 * Wallet Service Error Classes
 * 
 * Custom error classes for wallet operations with proper typing
 * and context information for debugging and logging.
 */

/**
 * Base error class for all wallet-related errors
 */
export class WalletError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly context?: Record<string, any>
  ) {
    super(message);
    this.name = 'WalletError';
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Error thrown when user has insufficient balance for a transaction
 */
export class InsufficientBalanceError extends WalletError {
  constructor(required: number, available: number) {
    super(
      'INSUFFICIENT_BALANCE',
      `Insufficient balance. Required: ${required}, Available: ${available}`,
      { required, available }
    );
  }
}

/**
 * Error thrown when lock acquisition times out
 */
export class LockTimeoutError extends WalletError {
  constructor(resource: string) {
    super(
      'LOCK_TIMEOUT',
      `Failed to acquire lock for ${resource}`,
      { resource }
    );
  }
}

/**
 * Error thrown when trying to process an already processed transaction
 */
export class DuplicateTransactionError extends WalletError {
  constructor(txId: string) {
    super(
      'DUPLICATE_TRANSACTION',
      `Transaction already processed: ${txId}`,
      { txId }
    );
  }
}

/**
 * Error thrown when transaction amount is invalid (zero or negative)
 */
export class InvalidAmountError extends WalletError {
  constructor(amount: number) {
    super(
      'INVALID_AMOUNT',
      `Invalid amount: ${amount}`,
      { amount }
    );
  }
}

/**
 * Error thrown when user is not found in database
 */
export class UserNotFoundError extends WalletError {
  constructor(uid: string) {
    super(
      'USER_NOT_FOUND',
      `User not found: ${uid}`,
      { uid }
    );
  }
}

/**
 * Error thrown when wallet is frozen (is_blocked = true)
 */
export class WalletFrozenError extends WalletError {
  constructor(uid: string) {
    super(
      'WALLET_FROZEN',
      `Wallet is frozen for user: ${uid}`,
      { uid }
    );
  }
}

