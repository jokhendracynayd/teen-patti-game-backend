/**
 * Socket.IO Event Types
 * 
 * Standard event types for Teen Patti real-time gaming.
 * All socket events follow a consistent structure.
 */

import { Card, Seat, GameStatus } from './database';

// ============================================================================
// Socket Event Payloads
// ============================================================================

/**
 * Successful socket response
 */
export interface SocketSuccessResponse<T = any> {
  success: true;
  event: string;
  data: T;
  timestamp: string;
}

/**
 * Error socket response
 */
export interface SocketErrorResponse {
  success: false;
  event: string;
  error: {
    code: string;
    message: string;
    details?: any;
  };
  timestamp: string;
}

// ============================================================================
// Client → Server Events (Request)
// ============================================================================

/**
 * Place a bet on a seat
 */
export interface PlaceBetRequest {
  gameId: string;
  seat: Seat;
  amount: number;
}

/**
 * Get current balance
 */
export interface GetBalanceRequest {
  // No params needed, uses session
}

/**
 * Join game room
 */
export interface JoinGameRequest {
  gameId: string;
}

/**
 * Leave game room
 */
export interface LeaveGameRequest {
  gameId: string;
}

// ============================================================================
// Server → Client Events (Response)
// ============================================================================

/**
 * Connection acknowledgment
 */
export interface ConnectedResponse {
  clientId: string;
  serverTime: string;
  sessionId: string;
  userId: string;
}

/**
 * Full game state on connection
 */
export interface GameStateResponse {
  gameId: string;
  status: GameStatus;
  startTime: string;
  phaseEndTime: string;
  winningSeat: Seat | null;
  cards: {
    seatA: Card[];
    seatB: Card[];
    seatC: Card[];
  };
  bets: {
    seatA: number;
    seatB: number;
    seatC: number;
  };
  connectedUsers: number;
}

/**
 * Betting phase started
 */
export interface BettingPhaseResponse {
  gameId: string;
  timeRemaining: number; // seconds
  potTotals: {
    seatA: number;
    seatB: number;
    seatC: number;
  };
}

/**
 * Bet placed successfully
 */
export interface BetPlacedResponse {
  betId: string;
  gameId: string;
  seat: Seat;
  amount: number;
  newBalance: number;
  potTotals: {
    seatA: number;
    seatB: number;
    seatC: number;
  };
}

/**
 * Cards being dealt
 */
export interface DealingPhaseResponse {
  gameId: string;
  status: 'dealing';
}

/**
 * Game result with payouts
 */
export interface ResultResponse {
  gameId: string;
  status: 'result';
  winningSeat: Seat;
  cards: {
    seatA: Card[];
    seatB: Card[];
    seatC: Card[];
  };
  payouts: {
    seatA: number;
    seatB: number;
    seatC: number;
  };
  yourPayout: number;
}

/**
 * Balance update
 */
export interface BalanceUpdateResponse {
  balance: number;
  change: number;
  reason: string;
}

/**
 * Error event
 */
export interface SocketErrorEvent {
  event: string;
  code: string;
  message: string;
  details?: any;
}

// ============================================================================
// Socket Error Codes
// ============================================================================

export enum SocketErrorCode {
  // Authentication
  AUTHENTICATION_REQUIRED = 'AUTHENTICATION_REQUIRED',
  SESSION_EXPIRED = 'SESSION_EXPIRED',
  INVALID_SESSION = 'INVALID_SESSION',

  // Game Errors
  GAME_NOT_FOUND = 'GAME_NOT_FOUND',
  GAME_NOT_ACTIVE = 'GAME_NOT_ACTIVE',
  INVALID_GAME_STATE = 'INVALID_GAME_STATE',
  BETTING_CLOSED = 'BETTING_CLOSED',

  // Bet Errors
  INVALID_BET = 'INVALID_BET',
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  BET_TOO_LOW = 'BET_TOO_LOW',
  BET_TOO_HIGH = 'BET_TOO_HIGH',
  INVALID_SEAT = 'INVALID_SEAT',

  // Connection Errors
  CONNECTION_LIMIT = 'CONNECTION_LIMIT',
  ROOM_FULL = 'ROOM_FULL',
  NOT_IN_ROOM = 'NOT_IN_ROOM',

  // Server Errors
  SERVER_ERROR = 'SERVER_ERROR',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
}

