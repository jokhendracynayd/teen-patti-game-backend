/**
 * Prometheus Metrics
 * 
 * Exposes metrics at GET /metrics for Prometheus scraping
 */

import prom from 'prom-client';

export const register = new prom.Registry();

// Add default metrics (CPU, memory, event loop)
prom.collectDefaultMetrics({ register });

// ============================================================================
// GAME METRICS
// ============================================================================

export const gamesTotal = new prom.Counter({
  name: 'teenpatti_games_total',
  help: 'Total games completed',
  labelNames: ['winning_seat', 'status'],
  registers: [register]
});

export const gamesActive = new prom.Gauge({
  name: 'teenpatti_games_active',
  help: 'Currently active games',
  registers: [register]
});

export const gameDuration = new prom.Histogram({
  name: 'teenpatti_game_duration_seconds',
  help: 'Game duration from start to result',
  buckets: [5, 10, 15, 20, 25, 30, 40, 50, 60],
  registers: [register]
});

// ============================================================================
// BET METRICS
// ============================================================================

export const betsTotal = new prom.Counter({
  name: 'teenpatti_bets_total',
  help: 'Total bets placed',
  labelNames: ['seat', 'status'],
  registers: [register]
});

export const betsAmount = new prom.Counter({
  name: 'teenpatti_bets_amount_coins',
  help: 'Total coins bet',
  labelNames: ['seat'],
  registers: [register]
});

export const betProcessingDuration = new prom.Histogram({
  name: 'teenpatti_bet_processing_duration_ms',
  help: 'Bet processing time',
  labelNames: ['status'],
  buckets: [10, 50, 100, 200, 500, 1000, 2000, 5000],
  registers: [register]
});

// ============================================================================
// PAYOUT METRICS
// ============================================================================

export const payoutsTotal = new prom.Counter({
  name: 'teenpatti_payouts_total',
  help: 'Total payouts processed',
  labelNames: ['status'],
  registers: [register]
});

export const payoutsAmount = new prom.Counter({
  name: 'teenpatti_payouts_amount_coins',
  help: 'Total coins paid out',
  registers: [register]
});

export const payoutDuration = new prom.Histogram({
  name: 'teenpatti_payout_duration_ms',
  help: 'Payout processing time',
  labelNames: ['status'],
  buckets: [100, 200, 500, 1000, 2000, 5000],
  registers: [register]
});

// ============================================================================
// WALLET METRICS
// ============================================================================

export const walletOperations = new prom.Counter({
  name: 'teenpatti_wallet_operations_total',
  help: 'Wallet operations',
  labelNames: ['type', 'status'],
  registers: [register]
});

export const walletLockWaitTime = new prom.Histogram({
  name: 'teenpatti_wallet_lock_wait_ms',
  help: 'Time waiting for wallet lock',
  buckets: [10, 50, 100, 200, 500, 1000, 2000],
  registers: [register]
});

// ============================================================================
// QUEUE METRICS
// ============================================================================

export const queueJobsTotal = new prom.Counter({
  name: 'teenpatti_queue_jobs_total',
  help: 'Total jobs processed',
  labelNames: ['queue', 'status'],
  registers: [register]
});

export const queueJobDuration = new prom.Histogram({
  name: 'teenpatti_queue_job_duration_ms',
  help: 'Job processing time',
  labelNames: ['queue'],
  buckets: [100, 500, 1000, 2000, 5000, 10000],
  registers: [register]
});

export const queueSize = new prom.Gauge({
  name: 'teenpatti_queue_size',
  help: 'Jobs waiting in queue',
  labelNames: ['queue', 'state'],
  registers: [register]
});

// ============================================================================
// DATABASE METRICS
// ============================================================================

export const dbPoolConnections = new prom.Gauge({
  name: 'teenpatti_db_pool_connections',
  help: 'Database connection pool status',
  labelNames: ['state'],
  registers: [register]
});

export const dbQueryDuration = new prom.Histogram({
  name: 'teenpatti_db_query_duration_ms',
  help: 'Database query duration',
  labelNames: ['operation'],
  buckets: [10, 50, 100, 200, 500, 1000, 2000],
  registers: [register]
});

// ============================================================================
// SOCKET.IO METRICS
// ============================================================================

export const socketConnections = new prom.Gauge({
  name: 'teenpatti_socket_connections',
  help: 'Active WebSocket connections',
  registers: [register]
});

export const socketEvents = new prom.Counter({
  name: 'teenpatti_socket_events_total',
  help: 'Socket events emitted',
  labelNames: ['event'],
  registers: [register]
});

// ============================================================================
// RTP METRICS
// ============================================================================

export const rtpViolations = new prom.Counter({
  name: 'teenpatti_rtp_violations_total',
  help: 'RTP limit violations (users exceeding limits)',
  registers: [register]
});

export const rtpAverage = new prom.Gauge({
  name: 'teenpatti_rtp_average_percent',
  help: 'Average RTP across all users',
  registers: [register]
});

