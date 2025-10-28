/**
 * Standard Socket Response Utilities
 * 
 * Provides consistent response formatting for all Socket.IO events.
 * All socket responses follow the same structure as REST API responses.
 */

import { Socket } from 'socket.io';
import {
  SocketSuccessResponse,
  SocketErrorResponse,
  SocketErrorCode,
} from '../types/socket';

// ============================================================================
// Success Response Helpers
// ============================================================================

/**
 * Send successful socket response
 */
export function socketSuccess<T>(
  socket: Socket,
  event: string,
  data: T,
  room?: string
): void {
  const response: SocketSuccessResponse<T> = {
    success: true,
    event,
    data,
    timestamp: new Date().toISOString(),
  };

  if (room) {
    socket.to(room).emit(event, response);
  } else {
    socket.emit(event, response);
  }
}

/**
 * Broadcast successful response to all clients
 */
export function socketBroadcast<T>(
  io: any,
  event: string,
  data: T,
  room?: string
): void {
  const response: SocketSuccessResponse<T> = {
    success: true,
    event,
    data,
    timestamp: new Date().toISOString(),
  };

  if (room) {
    io.to(room).emit(event, response);
  } else {
    io.emit(event, response);
  }
}

// ============================================================================
// Error Response Helpers
// ============================================================================

/**
 * Send error response to socket
 */
export function socketError(
  socket: Socket,
  event: string,
  code: SocketErrorCode | string,
  message: string,
  details?: any
): void {
  const response: SocketErrorResponse = {
    success: false,
    event,
    error: {
      code,
      message,
      details,
    },
    timestamp: new Date().toISOString(),
  };

  socket.emit('error', response);
}

/**
 * Send authentication error
 */
export function socketAuthError(socket: Socket, message?: string): void {
  socketError(
    socket,
    'AUTHENTICATION',
    SocketErrorCode.AUTHENTICATION_REQUIRED,
    message || 'Authentication required'
  );
}

/**
 * Send game not found error
 */
export function socketGameNotFound(socket: Socket, gameId?: string): void {
  socketError(
    socket,
    'GAME_NOT_FOUND',
    SocketErrorCode.GAME_NOT_FOUND,
    gameId ? `Game ${gameId} not found` : 'Game not found'
  );
}

/**
 * Send insufficient balance error
 */
export function socketInsufficientBalance(
  socket: Socket,
  currentBalance: number,
  requiredAmount: number
): void {
  socketError(
    socket,
    'INSUFFICIENT_BALANCE',
    SocketErrorCode.INSUFFICIENT_BALANCE,
    'Insufficient balance',
    { currentBalance, requiredAmount }
  );
}

/**
 * Send invalid bet error
 */
export function socketInvalidBet(
  socket: Socket,
  reason: string,
  details?: any
): void {
  socketError(
    socket,
    'INVALID_BET',
    SocketErrorCode.INVALID_BET,
    reason,
    details
  );
}

/**
 * Send betting closed error
 */
export function socketBettingClosed(socket: Socket): void {
  socketError(
    socket,
    'BETTING_CLOSED',
    SocketErrorCode.BETTING_CLOSED,
    'Betting is closed for this game'
  );
}

/**
 * Send invalid game state error
 */
export function socketInvalidGameState(
  socket: Socket,
  currentState: string,
  requiredState: string
): void {
  socketError(
    socket,
    'INVALID_GAME_STATE',
    SocketErrorCode.INVALID_GAME_STATE,
    `Game is in ${currentState} state, must be in ${requiredState}`,
    { currentState, requiredState }
  );
}

// ============================================================================
// Event Wrapper
// ============================================================================

/**
 * Wrap socket handler with error handling
 */
export function wrapSocketHandler(
  handler: (socket: Socket, ...args: any[]) => Promise<void>
) {
  return async (socket: Socket, ...args: any[]) => {
    try {
      await handler(socket, ...args);
    } catch (error: any) {
      socketError(
        socket,
        'SERVER_ERROR',
        SocketErrorCode.SERVER_ERROR,
        error.message || 'An unexpected error occurred',
        process.env.NODE_ENV === 'development' ? error.stack : undefined
      );
    }
  };
}

// ============================================================================
// Socket Middleware
// ============================================================================

/**
 * Authenticate socket connection
 * Add this as middleware in your socket initialization
 */
export function authenticateSocket(socket: Socket, next: Function) {
  // Extract session from handshake
  const sessionId = socket.handshake.auth?.sessionId;

  if (!sessionId) {
    socketAuthError(socket);
    next(new Error('Authentication required'));
    return;
  }

  // Attach session to socket
  socket.data.sessionId = sessionId;

  // TODO: Validate session with Redis or database
  // For now, just proceed
  next();
}

/**
 * Extract session from socket
 */
export function getSocketSession(socket: Socket): string | null {
  return socket.data.sessionId || null;
}

/**
 * Extract user ID from socket
 */
export function getSocketUserId(socket: Socket): string | null {
  return socket.data.userId || null;
}

