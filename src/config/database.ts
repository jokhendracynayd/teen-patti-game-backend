/**
 * Database Configuration
 * 
 * PostgreSQL connection pool setup with connection pooling for high performance.
 * Uses environment variables for configuration.
 */

import { Pool, PoolConfig } from 'pg';
import 'dotenv/config';
import { logger, LogTag } from '../utils/logger';

/**
 * PostgreSQL connection pool configuration
 */
const dbConfig: PoolConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || 'gaming_platform',
  user: process.env.DB_USER || 'nothing',
  password: process.env.DB_PASSWORD || 'nothing',
  
  // Connection pool settings
  max: 20,                        // Maximum number of clients in the pool
  min: 5,                         // Minimum number of clients to keep alive
  idleTimeoutMillis: 30000,       // Close idle clients after 30 seconds
  connectionTimeoutMillis: 2000,  // Return an error after 2 seconds if connection cannot be established
};

/**
 * PostgreSQL connection pool instance
 * 
 * This pool is shared across the application to efficiently manage database connections.
 * The pool automatically handles connection retries and connection lifecycle.
 */
export const pool = new Pool(dbConfig);

/**
 * Test database connection
 * 
 * Call this on application startup to ensure the database is reachable.
 */
export async function testConnection(): Promise<void> {
  try {
    const result = await pool.query('SELECT NOW()');
    logger.info(LogTag.DB, {}, 'Database connection successful');
    return Promise.resolve();
  } catch (error) {
    logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Database connection failed');
    throw error;
  }
}

/**
 * Get database connection info
 */
export function getConnectionInfo() {
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  };
}

/**
 * Graceful shutdown
 * 
 * Call this before closing the application to properly close database connections.
 */
export async function closePool(): Promise<void> {
  try {
    await pool.end();
    logger.info(LogTag.DB, {}, 'Database pool closed');
  } catch (error) {
    logger.error(LogTag.ERROR, { error: error instanceof Error ? error.message : 'Unknown' }, 'Error closing database pool');
    throw error;
  }
}

// Handle pool errors
pool.on('error', (err) => {
  logger.error(LogTag.ERROR, { error: err.message || 'Unknown' }, 'Unexpected error on idle client');
});

// Export pool for direct access if needed
export default pool;

