/**
 * Centralized Logging Utility
 * 
 * Features:
 * - Tagged logging for development filtering
 * - Structured logging for production
 * - Performance timing helpers
 * - Consistent log format
 * - Flexible: Use predefined tags OR custom strings
 */

import pino from 'pino';

// Predefined log tags (commonly used, but NOT required)
export const LogTag = {
  BET: '[BET]',
  PAYOUT: '[PAYOUT]',
  GAME: '[GAME]',
  WALLET: '[WALLET]',
  SOCKET: '[SOCKET]',
  QUEUE: '[QUEUE]',
  RTP: '[RTP]',
  AUTH: '[AUTH]',
  DB: '[DB]',
  REDIS: '[REDIS]',
  API: '[API]',
  ERROR: '[ERROR]',
  METRICS: '[METRICS]',
  RECOVERY: '[RECOVERY]',
  TIMER: '[TIMER]'
} as const;

/**
 * Create base Pino logger with file/stdout support
 */
function createPinoLogger() {
  const isDev = process.env.NODE_ENV === 'development';
  const enableFileLogging = process.env.ENABLE_FILE_LOGGING === 'true';
  const enableStdoutLogging = process.env.ENABLE_STDOUT_LOGGING !== 'false'; // Default true
  
  // File logging configuration (for production file storage)
  if (enableFileLogging && !isDev) {
    const pinoRoll = require('pino-roll');
    
    return pino({
      level: process.env.LOG_LEVEL || 'info',
      timestamp: pino.stdTimeFunctions.isoTime
    }, pinoRoll({
      file: './logs/app.log',        // Main log file
      frequency: 'daily',             // Rotate daily
      size: '100m',                   // Max 100MB per file
      limit: {
        count: 30                     // Keep 30 days of logs
      },
      mkdir: true,                    // Auto-create logs directory
      extension: '.gz'                // Compress old logs
    }));
  }
  
  // Development: pretty console output
  if (isDev && enableStdoutLogging) {
    return pino({
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname',
          messageFormat: '{tag} {msg}',
          customColors: 'tag:cyan'
        }
      },
      level: process.env.LOG_LEVEL || 'debug'
    });
  }
  
  // Production: JSON to stdout (for Loki)
  if (enableStdoutLogging) {
    return pino({
      level: process.env.LOG_LEVEL || 'info',
      formatters: {
        level: (label) => ({ level: label })
      },
      timestamp: pino.stdTimeFunctions.isoTime
    });
  }
  
  // Fallback: minimal logger
  return pino({ level: 'silent' });
}

/**
 * Create multi-stream logger with separate files
 * - app.log: All logs (info, warn, error)
 * - error.log: Only errors
 * - combined.log: Everything (backup)
 */
function createMultiStreamLogger() {
  const pino = require('pino');
  
  // For now, use simple file destinations
  // Rotation and compression will be handled by external cron job or system
  const streams: any[] = [];
  
  // All logs to app.log
  streams.push({
    level: 'info',
    stream: pino.destination({
      dest: './logs/app.log',
      sync: false,
      mkdir: true
    })
  });
  
  // Errors only to error.log
  streams.push({
    level: 'error',
    stream: pino.destination({
      dest: './logs/error.log',
      sync: false,
      mkdir: true
    })
  });
  
  // Everything to combined.log
  streams.push({
    level: 'trace',
    stream: pino.destination({
      dest: './logs/combined.log',
      sync: false,
      mkdir: true
    })
  });
  
  // Add stdout if enabled
  if (process.env.ENABLE_STDOUT_LOGGING !== 'false') {
    streams.push({
      level: process.env.LOG_LEVEL || 'info',
      stream: process.stdout
    });
  }
  
  return pino({
    level: process.env.LOG_LEVEL || 'info',
    timestamp: pino.stdTimeFunctions.isoTime
  }, pino.multistream(streams));
}

/**
 * Tagged Logger - Developer can pass ANY string as tag
 */
export class Logger {
  private pinoLogger: pino.Logger;
  
  constructor() {
    const enableFileLogging = process.env.ENABLE_FILE_LOGGING === 'true';
    const useMultiStream = process.env.USE_MULTI_STREAM_LOGS === 'true';
    
    if (enableFileLogging && useMultiStream) {
      this.pinoLogger = createMultiStreamLogger();
    } else {
      this.pinoLogger = createPinoLogger();
    }
  }
  
  /**
   * Info level with custom tag
   * @example logger.info(LogTag.BET, { betId, amount }, 'Bet processed')
   * @example logger.info('[CUSTOM]', { data }, 'Custom operation')
   */
  info(tag: string, context: Record<string, any>, message: string) {
    this.pinoLogger.info({ tag, ...context }, message);
  }
  
  /**
   * Error level with custom tag
   * @example logger.error(LogTag.ERROR, { betId, error }, 'Bet failed')
   * @example logger.error('[PAYMENT_ERROR]', { txId }, 'Payment failed')
   */
  error(tag: string, context: Record<string, any>, message: string) {
    this.pinoLogger.error({ tag, ...context }, message);
  }
  
  /**
   * Warn level with custom tag
   * @example logger.warn(LogTag.WALLET, { uid }, 'Low balance')
   * @example logger.warn('[RATE_LIMIT]', { ip }, 'Rate limit approaching')
   */
  warn(tag: string, context: Record<string, any>, message: string) {
    this.pinoLogger.warn({ tag, ...context }, message);
  }
  
  /**
   * Debug level with custom tag
   * @example logger.debug(LogTag.DB, { query }, 'Query executed')
   * @example logger.debug('[CACHE_HIT]', { key }, 'Cache hit')
   */
  debug(tag: string, context: Record<string, any>, message: string) {
    this.pinoLogger.debug({ tag, ...context }, message);
  }
  
  /**
   * Access underlying Pino logger if needed
   */
  get raw(): pino.Logger {
    return this.pinoLogger;
  }
}

/**
 * Performance timer helper
 */
export class PerfTimer {
  private startTime: number;
  private label: string;
  
  constructor(label: string) {
    this.label = label;
    this.startTime = Date.now();
  }
  
  end(): number {
    return Date.now() - this.startTime;
  }
  
  /**
   * Log timing with custom tag
   * @example timer.log(logger, LogTag.BET, { betId })
   * @example timer.log(logger, '[DB_QUERY]', { table: 'users' })
   */
  log(logger: Logger, tag: string, context?: Record<string, any>): number {
    const duration = this.end();
    logger.info(tag, {
      duration,
      operation: this.label,
      ...context
    }, `${this.label} completed in ${duration}ms`);
    return duration;
  }
}

// Export singleton logger
export const logger = new Logger();

