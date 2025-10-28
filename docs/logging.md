# Logging Guide

This project uses **Pino** (via Fastify) for structured logging, with `pino-pretty` for development readability.

## Configuration

### Development Mode
In development, logs are formatted with colors and timestamps using `pino-pretty`:

```javascript
// src/server.ts
const app = FastifyInstance = Fastify({
  logger: {
    transport: {
      target: 'pino-pretty',
      options: {
        translateTime: 'HH:MM:ss Z',
        ignore: 'pid,hostname',
      },
    },
  },
});
```

### Production Mode
In production, logs are in JSON format for better parsing:

```javascript
// Automatically uses JSON format in production
const app = FastifyInstance = Fastify({
  logger: true,
});
```

## Usage

### Basic Logging

```typescript
// Info level (general information)
app.log.info('Server started');

// Error level (errors)
app.log.error({ error }, 'Database connection failed');

// Warn level (warnings)
app.log.warn('Low memory usage');

// Debug level (debugging info)
app.log.debug({ data }, 'Processing bet');
```

### Structured Logging

Always include context objects for better querying:

```typescript
// Good: Structured with context
app.log.info({ userId: 'abc123', betAmount: 100 }, 'Bet placed');

// Bad: String interpolation
app.log.info(`User abc123 placed bet of 100`);
```

### Log Levels

| Level | Usage | Example |
|-------|-------|---------|
| `fatal` | Service cannot continue | Database completely unreachable |
| `error` | Errors that don't stop service | Failed to cache data in Redis |
| `warn` | Potentially problematic | Low memory, high latency |
| `info` | General information | Server started, user connected |
| `debug` | Debugging information | Query parameters, step-by-step flow |
| `trace` | Very detailed debugging | Inner loop iterations |

## Logging Best Practices

### 1. Use Context Objects

```typescript
// ✅ Good
app.log.info({ gameId, betAmount, userId }, 'Bet placed successfully');

// ❌ Bad
app.log.info(`Game ${gameId} bet ${betAmount} by user ${userId}`);
```

### 2. Include Error Objects

```typescript
// ✅ Good
try {
  await processBet();
} catch (error) {
  app.log.error({ error, userId, gameId }, 'Failed to process bet');
  throw error;
}

// ❌ Bad
catch (error) {
  app.log.error(`Failed to process bet: ${error.message}`);
}
```

### 3. Use Appropriate Levels

```typescript
// Info: Normal business events
app.log.info('User created session');

// Warn: Something unusual but recoverable
app.log.warn({ userId }, 'User exceeded rate limit');

// Error: Something went wrong
app.log.error({ error }, 'Failed to connect to database');

// Debug: Detailed debugging
app.log.debug({ query, params }, 'Executing database query');
```

### 4. Log Important Events

**Financial Transactions:**
```typescript
app.log.info({
  txId,
  userId,
  amount,
  type: 'bet',
}, 'Transaction recorded');
```

**Authentication:**
```typescript
app.log.info({ userId, ip }, 'User authenticated');
```

**Game Events:**
```typescript
app.log.info({
  gameId,
  phase: 'betting',
  connectedUsers: io.engine.clientsCount,
}, 'Game phase started');
```

## Log Output Examples

### Development Mode (pino-pretty)
```
[12:34:56] INFO: Server started on port 3000
[12:34:56] INFO: Database connection successful
[12:35:01] INFO (game_abc123): Bet placed by user_xyz789
[12:35:02] ERROR: Failed to process bet - Insufficient balance
```

### Production Mode (JSON)
```json
{"level":30,"time":1699123456789,"pid":12345,"msg":"Server started"}
{"level":30,"time":1699123456789,"pid":12345,"gameId":"abc123","msg":"Bet placed"}
{"level":50,"time":1699123456789,"pid":12345,"error":"Insufficient balance","msg":"Failed"}
```

## Monitoring and Search

With JSON logs in production, you can:

### Search with jq
```bash
# Find all errors
cat logs.json | jq 'select(.level >= 50)'

# Find bets over 1000
cat logs.json | jq 'select(.betAmount > 1000)'

# Count errors by type
cat logs.json | jq 'select(.level == 50) | .error' | sort | uniq -c
```

### Cloud Logging
- **AWS CloudWatch** - Logs to CloudWatch
- **Google Cloud Logging** - Compatible format
- **Datadog** - Automatic parsing
- **Elasticsearch** - Structured logging

## Performance Impact

Pino is extremely fast:

- **Asynchronous** - Doesn't block I/O
- **~70% faster** than Winston
- **~100x faster** than console.log
- **Low memory** footprint

## Adding Request Logging

Fastify automatically logs all HTTP requests:

```typescript
// Auto-logged: GET /health - 200 - 2ms
```

For custom request logging:

```typescript
app.addHook('onRequest', (request, reply, done) => {
  app.log.info({
    method: request.method,
    url: request.url,
    ip: request.ip,
  }, 'Incoming request');
  done();
});
```

## Logging in Different Modules

### In Services
```typescript
import { app } from '../server';

export async function placeBet(data: BetData) {
  app.log.debug({ data }, 'Placing bet');
  
  try {
    const result = await processBet(data);
    app.log.info({ betId: result.id }, 'Bet placed successfully');
    return result;
  } catch (error) {
    app.log.error({ error, data }, 'Failed to place bet');
    throw error;
  }
}
```

### In Socket Handlers
```typescript
socket.on('place_bet', async (data) => {
  app.log.info({
    socketId: socket.id,
    userId,
    seat: data.seat,
    amount: data.amount,
  }, 'Incoming bet request');
  
  // Process bet...
});
```

## Environment-Based Configuration

```typescript
const isDevelopment = process.env.NODE_ENV === 'development';

const app = Fastify({
  logger: isDevelopment ? {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'HH:MM:ss',
        ignore: 'pid,hostname',
      },
    },
  } : true, // JSON in production
});
```

## Summary

✅ **Use `app.log.info()` for general information**
✅ **Use `app.log.error()` for errors with context**
✅ **Use structured objects, not string interpolation**
✅ **Include relevant context (userId, gameId, etc.)**
✅ **Log important business events (bets, transactions)**
✅ **Use appropriate log levels**

The logging system is production-ready and will help you monitor, debug, and understand your application's behavior in both development and production environments.

