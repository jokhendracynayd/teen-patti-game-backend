/**
 * PM2 Ecosystem Configuration
 * 
 * This file configures PM2 to run your Teen Patti backend server
 * in production mode with clustering, auto-restart, and logging.
 * 
 * Usage:
 *   pm2 start ecosystem.config.js        - Start the server
 *   pm2 stop ecosystem.config.js         - Stop the server
 *   pm2 restart ecosystem.config.js     - Restart the server
 *   pm2 logs teen-patti-backend         - View logs
 *   pm2 monit                            - Monitor in real-time
 */

module.exports = {
  apps: [
    {
      // Application name
      name: 'teen-patti-backend',
      
      // Script to run
      script: './dist/server.js',
      
      // Number of instances to run (cluster mode)
      // Set to 0 to use all available CPUs
      instances: 1, // Start with 1, can increase based on server capacity
      
      // Enable exec_mode for cluster mode
      exec_mode: 'fork',
      
      // Watch for file changes (disable in production)
      watch: false,
      
      // Auto-restart on file changes (if watch is enabled)
      autorestart: true,
      
      // Maximum memory before restart (1GB)
      max_memory_restart: '1G',
      
      // Environment variables
      env: {
        // Development environment
        NODE_ENV: 'development',
        PORT: 3000,
        HOST: '0.0.0.0',
        
        // Database - Local
        DB_HOST: 'localhost',
        DB_PORT: 5432,
        DB_NAME: 'gaming_platform',
        DB_USER: 'nothing',
        DB_PASSWORD: 'nothing',
        
        // Database - Remote (Production)
        REMOTE_DB_HOST: '3.109.94.129',
        REMOTE_DB_PORT: 5432,
        REMOTE_DB_NAME: 'gaming_platform',
        REMOTE_DB_USER: 'allmart',
        REMOTE_DB_PASSWORD: 'allmart@2025',
        
        // Redis
        REDIS_HOST: 'localhost',
        REDIS_PORT: 6379,
        REDIS_PASSWORD: '',
        
        // Logging
        LOG_LEVEL: 'info',
        ENABLE_FILE_LOGGING: true,
        ENABLE_STDOUT_LOGGING: true,
        USE_MULTI_STREAM_LOGS: true,
        
        // CORS
        CORS_ORIGIN: '*',
        
        // Session
        SESSION_SECRET: 'your-secret-key-here-change-in-production',
        
        // Socket.IO
        SOCKET_ENABLED: true,
      },
      
      env_production: {
        // Production environment
        NODE_ENV: 'production',
        PORT: 3000,
        HOST: '0.0.0.0',
        
        // Database - Use remote database in production
        DB_HOST: '3.109.94.129',
        DB_PORT: 5432,
        DB_NAME: 'gaming_platform',
        DB_USER: 'allmart',
        DB_PASSWORD: 'allmart@2025',
        
        // Redis - Configure based on your setup
        REDIS_HOST: 'localhost', // Change to remote if using remote Redis
        REDIS_PORT: 6379,
        REDIS_PASSWORD: '',
        
        // Logging
        LOG_LEVEL: 'warn', // Less verbose in production
        ENABLE_FILE_LOGGING: true,
        ENABLE_STDOUT_LOGGING: true,
        USE_MULTI_STREAM_LOGS: true,
        LOG_RETENTION_DAYS: 30,
        
        // CORS - Restrict to your domain
        CORS_ORIGIN: 'https://yourdomain.com',
        
        // Session
        SESSION_SECRET: 'CHANGE-THIS-TO-A-SECURE-RANDOM-STRING-IN-PRODUCTION',
        SESSION_DURATION_MS: 86400000, // 24 hours
        
        // Socket.IO
        SOCKET_ENABLED: true,
        
        // Performance
        UV_THREADPOOL_SIZE: 8,
      },
      
      // Error log file
      error_file: './logs/pm2-error.log',
      
      // Output log file
      out_file: './logs/pm2-out.log',
      
      // Log file paths for both
      log_file: './logs/pm2-combined.log',
      
      // Merge logs from all instances
      merge_logs: true,
      
      // Time format in logs
      time: true,
      
      // Maximum number of log files to keep
      max_log_files: 10,
      
      // Minimum uptime before considered as "online"
      min_uptime: '10s',
      
      // Max restart attempts within restart_delay
      max_restarts: 10,
      
      // Restart delay in ms
      restart_delay: 4000,
      
      // Grace period to listen for SIGINT before force kill
      kill_timeout: 5000,
      
      // Listen on port 3000 by default
      PORT: 3000,
    }
  ]
};

