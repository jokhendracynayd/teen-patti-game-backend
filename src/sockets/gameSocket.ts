/**
 * Game Socket Handlers
 * 
 * Socket.IO event handlers for Teen Patti game events.
 * All events follow standard response format.
 */

import { Socket } from 'socket.io';
import {
  socketSuccess,
  socketAuthError,
  socketError,
  wrapSocketHandler,
  getSocketSession,
} from '../utils/socketResponse';
import { SocketErrorCode } from '../types/socket';
import {
  PlaceBetRequest,
  JoinGameRequest,
  ConnectedResponse,
  GameStateResponse,
  BalanceUpdateResponse,
} from '../types/socket';
import { gameLoop } from '../services/game-loop.service';
import { queueService } from '../services/queue.service';
import { randomUUID } from 'crypto';
import { JobPriority } from '../types/queue';
import { logger, LogTag } from '../utils/logger';
import { socketConnections, socketEvents } from '../utils/metrics';

// ============================================================================
// Connection Handlers
// ============================================================================

/**
 * Handle client connection
 */
export async function handleConnection(socket: Socket): Promise<void> {
  socketConnections.inc();
  logger.info(LogTag.SOCKET, { socketId: socket.id, uid: socket.data.uid }, 'User connected');

  // Set default UID to test-user-001 if not authenticated
  if (!socket.data.uid) {
    socket.data.uid = 'test-user-001';
    socket.data.authenticated = false;
    logger.debug(LogTag.SOCKET, { socketId: socket.id }, 'Using test-user-001');
  }

  // Get user balance
  const { walletService } = await import('../services/wallet.service');
  let userBalance = 0;
  try {
    const balanceResult = await walletService.getBalance(socket.data.uid);
    userBalance = balanceResult.balance;
    logger.info(LogTag.WALLET, { uid: socket.data.uid, balance: userBalance }, 'User balance fetched');
  } catch (error) {
    logger.error(LogTag.ERROR, { uid: socket.data.uid, error: error instanceof Error ? error.message : 'Unknown' }, 'Error getting balance');
  }

  // Initialize RTP tracking for user (if not exists)
  const { rtpService } = await import('../services/rtp.service');
  try {
    await rtpService.initializeUserRTP(socket.data.uid);
  } catch (error) {
    console.error(`Error initializing RTP for ${socket.data.uid}:`, error);
  }

  // Get or create game
  const gameState = await gameLoop.getOrCreateGame();
  
  // Add balance to game state
  const gameStateWithBalance = {
    ...gameState,
    balance: userBalance
  };
  
  // Join the FIXED room (same for all games)
  socket.join('main');
  
  console.log(`📱 User ${socket.id} joined room: main`);
  
  // Send current game state with balance
  socketSuccess(socket, 'game:current', gameStateWithBalance);
}

/**
 * Handle client disconnection
 */
export async function handleDisconnect(socket: Socket, reason: string): Promise<void> {
  console.log(`📱 Socket disconnected: ${socket.id} - ${reason}`);
}

// ============================================================================
// Game Event Handlers
// ============================================================================

/**
 * Handle join game request
 * Client → Server: { event: 'join_game', data: { gameId: '...' } }
 * Server → Client: { event: 'joined_game', success: true, data: { ... } }
 */
export async function handleJoinGame(socket: Socket, data: JoinGameRequest): Promise<void> {
  const { gameId } = data;

  // TODO: Validate game exists
  // TODO: Check if game is joinable

  // Join the game room
  socket.join(`game:${gameId}`);

  console.log(`📱 Socket ${socket.id} joined game ${gameId}`);

  // Send confirmation
  socketSuccess(socket, 'joined_game', {
    gameId,
    joinedAt: new Date().toISOString(),
  });

  // Broadcast to room that a user joined
  socket.to(`game:${gameId}`).emit('player_joined', {
    success: true,
    event: 'player_joined',
    data: {
      gameId,
      connectedUsers: 1, // TODO: Get from room
    },
    timestamp: new Date().toISOString(),
  });
}

/**
 * Handle leave game request
 */
export async function handleLeaveGame(socket: Socket, data: JoinGameRequest): Promise<void> {
  const { gameId } = data;

  socket.leave(`game:${gameId}`);

  console.log(`📱 Socket ${socket.id} left game ${gameId}`);

  socketSuccess(socket, 'left_game', {
    gameId,
  });
}

/**
 * Handle place bet request
 * Client → Server: { event: 'place_bet', data: { gameId, seat, amount } }
 * Server → Client: { event: 'bet_placed', success: true, data: { ... } }
 */
export async function handlePlaceBet(socket: Socket, data: PlaceBetRequest, callback: any): Promise<void> {
  const { gameId, seat, amount } = data;
  
  // Use test-user-001 as default for now
  let uid = socket.data.uid;
  
  if (!uid) {
    // Fallback to test user
    uid = 'test-user-001';
    socket.data.uid = uid;
    console.log(`Using test-user-001 for socket ${socket.id}`);
  }

  try {
    // Get current game state
    const gameState = await gameLoop.getCurrentGame();

    if (!gameState || gameState.gameId !== gameId) {
      callback(socketError(socket, SocketErrorCode.GAME_NOT_FOUND, 'GAME_NOT_FOUND', 'Game not found or ended'));
      return;
    }

    if (gameState.phase !== 'betting') {
      callback(socketError(socket, SocketErrorCode.BETTING_CLOSED, 'BETTING_CLOSED', 'Betting is closed. Wait for next game.'));
      return;
    }

    // PRE-FLIGHT VALIDATION: Check balance BEFORE queuing
    const { walletService } = await import('../services/wallet.service');
    
    try {
      const balanceResult = await walletService.getBalance(uid);
      
      // Check if user has sufficient balance
      // Note: This uses cached balance (may be up to 60s old)
      // Final authoritative check happens in deductBalance with DB lock
      if (balanceResult.balance < amount) {
        logger.info(LogTag.WALLET, { uid, balance: balanceResult.balance, required: amount }, 'Insufficient balance');
        callback({
          success: false,
          event: 'bet_failed',
          error: {
            code: 'INSUFFICIENT_BALANCE',
            message: `Insufficient balance. Required: ${amount}, Available: ${balanceResult.balance}`
          },
          data: {
            balance: balanceResult.balance,
            required: amount
          },
          timestamp: new Date().toISOString()
        });
        return;
      }
      
      logger.debug(LogTag.WALLET, { uid, balance: balanceResult.balance, amount }, 'Balance check passed');
      
    } catch (error) {
      logger.error(LogTag.ERROR, { uid, error: error instanceof Error ? error.message : 'Unknown' }, 'Error checking balance');
      callback(socketError(socket, SocketErrorCode.SERVER_ERROR, 'SERVER_ERROR', 'Failed to verify balance'));
      return;
    }

    // Balance is sufficient, proceed to queue bet
    const betId = randomUUID();
    const result = await queueService.addBet({
      betId,
      uid,
      gameId,
      seat,
      amount,
      timestamp: Date.now(),
      priority: JobPriority.NORMAL
    });

    // DON'T send balance here - it hasn't been deducted yet
    // Balance will be updated after bet is actually processed via balance_update event
    
    // Send success response (without balance)
    socketEvents.inc({ event: 'place_bet' });
    logger.info(LogTag.BET, { betId, uid, amount, seat }, 'Bet queued successfully');
    callback({
      success: true,
      event: 'bet_queued',
      data: {
        jobId: result.jobId,
        message: 'Bet queued for processing'
        // balance removed - will be updated after actual deduction
      },
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    callback(socketError(socket, SocketErrorCode.SERVER_ERROR, 'SERVER_ERROR', error instanceof Error ? error.message : 'Unknown error'));
  }
}

/**
 * Get current game state
 */
export async function handleGetCurrentGame(socket: Socket, data: any, callback: any): Promise<void> {
  const gameState = await gameLoop.getCurrentGame();

  if (!gameState) {
    socketError(socket, SocketErrorCode.GAME_NOT_FOUND, 'GAME_NOT_FOUND', 'No active game');
    return;
  }

  callback(socketSuccess(socket, 'game:current', gameState));
}

/**
 * Handle get balance request
 * Client → Server: { event: 'get_balance' }
 * Server → Client: { event: 'balance_update', success: true, data: { ... } }
 */
export async function handleGetBalance(socket: Socket): Promise<void> {
  const sessionId = getSocketSession(socket);
  if (!sessionId) {
    socketAuthError(socket, 'Session required to get balance');
    return;
  }

  // TODO: Get balance from Redis or database
  const balance = 10000; // TODO: Fetch from database

  socketSuccess<BalanceUpdateResponse>(socket, 'balance_update', {
    balance,
    change: 0,
    reason: 'Current balance',
  });
}

// ============================================================================
// Helper function to register all handlers
// ============================================================================

/**
 * Register all game socket handlers
 */
export function registerGameHandlers(socket: Socket): void {
  // Connection events
  socket.on('disconnect', (reason) =>
    wrapSocketHandler(handleDisconnect)(socket, reason)
  );

  // Game events
  socket.on('join_game', (data) =>
    wrapSocketHandler(handleJoinGame)(socket, data)
  );

  socket.on('leave_game', (data) =>
    wrapSocketHandler(handleLeaveGame)(socket, data)
  );

  socket.on('place_bet', (data, callback) =>
    wrapSocketHandler(handlePlaceBet)(socket, data, callback)
  );

  socket.on('game:current', (data, callback) =>
    wrapSocketHandler(handleGetCurrentGame)(socket, data, callback)
  );

  socket.on('get_balance', () =>
    wrapSocketHandler(handleGetBalance)(socket)
  );
}

