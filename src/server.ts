/**
 * Teen Patti Backend Server
 * 
 * High-performance Fastify server with Socket.IO for real-time gaming.
 * Features:
 * - REST API for health checks and status
 * - WebSocket server with Redis adapter for multi-server scaling
 * - PostgreSQL connection pooling
 * - Redis for caching and sessions
 * - Graceful shutdown handling
 */

import Fastify, { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { randomUUID } from 'crypto';

// Utilities
import {
  successResponse,
  errorResponse,
  internalServerErrorResponse,
  ErrorCode,
} from './utils/response';

// Configuration
import { testConnection as testDatabase, closePool as closeDatabase } from './config/database';
import { testRedisConnection, closeRedis, pubClient, subClient } from './config/redis';
import { startWorkers, stopWorkers } from './queues/workers';
import { registerAuthRoutes } from './routes/auth.routes';
import { optionalAuthenticate } from './utils/auth';
import { gameLoop } from './services/game-loop.service';
import { recoveryService } from './services/recovery.service';

// Logging & Monitoring
import { logger } from './utils/logger';
import { register as metricsRegister } from './utils/metrics';

// Types
import type { Server as HTTPServer } from 'http';

// Load environment variables
import 'dotenv/config';

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';

// Determine logger config based on environment
const isDev = process.env.NODE_ENV === 'development';
const loggerConfig = isDev
  ? {
      transport: {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname',
        },
      },
      level: process.env.LOG_LEVEL || 'debug'
    }
  : {
      level: process.env.LOG_LEVEL || 'info',
      timestamp: true
    };

// Create Fastify instance with centralized logger
const app: FastifyInstance = Fastify({
  logger: loggerConfig as any,
  trustProxy: true,
});

// Register cookie plugin
import cookie from '@fastify/cookie';
app.register(cookie, {
  secret: process.env.SESSION_SECRET || 'your-secret-key-here'
});

// Register static files
import staticFiles from '@fastify/static';
import path from 'path';
app.register(staticFiles, {
  root: path.join(__dirname, '../public'),
  prefix: '/',
});

// Set 404 handler
app.setNotFoundHandler(async (request, reply) => {
  return errorResponse(reply, ErrorCode.NOT_FOUND, 'Route not found', 404);
});

// Set error handler
app.setErrorHandler(async (error, request, reply) => {
  app.log.error({ error }, 'Unhandled error');
  return internalServerErrorResponse(reply, 'An unexpected error occurred');
});

// Socket.IO setup
let io: SocketIOServer;
let server: HTTPServer | undefined;

/**
 * Initialize Socket.IO with Redis adapter
 */
async function initializeSocketIO(serverInstance: HTTPServer) {
  io = new SocketIOServer(serverInstance, {
    transports: ['websocket', 'polling'],
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Use Redis adapter for multi-server scaling
  io.adapter(createAdapter(pubClient, subClient));

  // Register game socket handlers
  io.on('connection', async (socket) => {
    const clientId = randomUUID();
    app.log.info({ socketId: socket.id, clientId }, '📱 Client connected');

    // Attempt authentication (optional for guests)
    await optionalAuthenticate(socket);

    // Handle connection (with standard format)
    try {
      const { handleConnection, registerGameHandlers } = await import('./sockets/gameSocket');
      await handleConnection(socket);
      registerGameHandlers(socket);
    } catch (error) {
      app.log.error({ error, socketId: socket.id }, 'Error registering socket handlers');
    }
  });

  app.log.info('✅ Socket.IO initialized with Redis adapter');
}

/**
 * Root endpoint - serve index.html
 * GET /
 */
app.get('/', async (request, reply) => {
  return reply.sendFile('index.html');
});

/**
 * Health check endpoint
 * GET /health
 */
app.get('/health', async (request, reply) => {
  const health = {
    status: 'healthy',
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    version: '1.0.0',
  };

  return successResponse(reply, health, 'Service is healthy');
});

/**
 * Detailed health check with dependencies
 * GET /health/detailed
 */
app.get('/health/detailed', async (request, reply) => {
  const dbStatus = { connected: false, error: null as string | null };
  const redisStatus = { connected: false, error: null as string | null };

  // Test database
  try {
    await testDatabase();
    dbStatus.connected = true;
  } catch (error) {
    dbStatus.error = error instanceof Error ? error.message : 'Unknown error';
  }

  // Test Redis
  try {
    await testRedisConnection();
    redisStatus.connected = true;
  } catch (error) {
    redisStatus.error = error instanceof Error ? error.message : 'Unknown error';
  }

  const isHealthy = dbStatus.connected && redisStatus.connected;
  const statusCode = isHealthy ? 200 : 503;

  const health = {
    status: isHealthy ? 'healthy' : 'degraded',
    uptime: process.uptime(),
    dependencies: {
      database: dbStatus,
      redis: redisStatus,
    },
    memory: {
      used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + 'MB',
      total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024) + 'MB',
      rss: Math.round(process.memoryUsage().rss / 1024 / 1024) + 'MB',
    },
  };

  if (isHealthy) {
    return successResponse(reply, health, 'All services operational', statusCode);
  } else {
    return errorResponse(
      reply,
      ErrorCode.SERVICE_UNAVAILABLE,
      'One or more services are unavailable',
      statusCode,
      health
    );
  }
});

/**
 * Readiness probe for Kubernetes/Docker
 * GET /health/ready
 */
app.get('/health/ready', async (request, reply) => {
  try {
    await testDatabase();
    await testRedisConnection();
    return successResponse(reply, { ready: true }, 'Service is ready', 200);
  } catch (error) {
    return errorResponse(
      reply,
      ErrorCode.SERVICE_UNAVAILABLE,
      'Service is not ready',
      503
    );
  }
});

/**
 * Liveness probe for Kubernetes/Docker
 * GET /health/live
 */
app.get('/health/live', async (request, reply) => {
  return successResponse(reply, { alive: true }, 'Service is alive', 200);
});

/**
 * API status endpoint
 * GET /api/v1/status
 */
app.get('/api/v1/status', async (request, reply) => {
  const status = {
    service: 'teen-patti-backend',
    status: 'operational',
    version: '1.0.0',
    socketEnabled: true,
    socketClients: io?.engine?.clientsCount || 0,
  };

  return successResponse(reply, status, 'Service is operational');
});

/**
 * Prometheus metrics endpoint
 * GET /metrics
 */
app.get('/metrics', async (request, reply) => {
  try {
    const metrics = await metricsRegister.metrics();
    reply.type(metricsRegister.contentType).send(metrics);
  } catch (error) {
    reply.code(500).send({ error: 'Failed to collect metrics' });
  }
});

/**
 * Graceful shutdown handler
 */
async function gracefulShutdown(signal: string) {
  console.log(`\n${signal} received, starting graceful shutdown...`);

  try {
    // 1. Stop game timers
    app.log.info('🛑 Stopping game timers...');
    gameLoop.stopTimers();
    app.log.info('✅ Game timers stopped');
    
    // 2. Complete active games (with timeout)
    app.log.info('🛑 Completing active games...');
    const completionPromise = gameLoop.completeActiveGames();
    const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 10000));
    
    await Promise.race([completionPromise, timeoutPromise]);
    app.log.info('✅ Active games completed');

    // 3. Close HTTP server
    await app.close();
    app.log.info('✅ HTTP server closed');

    // 4. Close Socket.IO
    if (io) {
      io.close();
      app.log.info('✅ Socket.IO closed');
    }

    // 5. Stop queue workers
    await stopWorkers();
    app.log.info('✅ Queue workers stopped');

    // 6. Close database connections
    await closeDatabase();

    // 7. Close Redis connections
    await closeRedis();

    app.log.info('✅ Graceful shutdown complete');
    process.exit(0);
  } catch (error) {
    app.log.error({ error }, '❌ Error during shutdown');
    process.exit(1);
  }
}

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

/**
 * Start the server
 */
async function start() {
  try {
    // Register auth routes
    await registerAuthRoutes(app);
    
    // Test database connection
    await testDatabase();

    // Test Redis connection
    await testRedisConnection();

    // Start HTTP server
    const address = await app.listen({ port: PORT, host: HOST });
    
    // Get the HTTP server instance for Socket.IO
    await app.ready();
    server = app.server;

    console.log(`
    ╔════════════════════════════════════════════════════════════╗
    ║           🎴 Teen Patti Backend Server Started 🎴           ║
    ╠════════════════════════════════════════════════════════════╣
    ║  HTTP Server    │ http://${HOST}:${PORT}                          ║
    ║  Health Check   │ http://${HOST}:${PORT}/health                   ║
    ║  Environment    │ ${process.env.NODE_ENV || 'development'}${' '.repeat(35 - (process.env.NODE_ENV?.length || 0))}║
    ╚════════════════════════════════════════════════════════════╝
    `);

    // Initialize Socket.IO after HTTP server is listening
    if (server) {
      initializeSocketIO(server);
    }
    
    // Recover game state (after Socket.IO is initialized)
    await recoveryService.recoverGameState();
    
    // Start queue workers
    startWorkers();
  } catch (error) {
    app.log.error({ error }, '❌ Error starting server');
    process.exit(1);
  }
}

// Start the server
start();

// Export for testing
export { app, io };

