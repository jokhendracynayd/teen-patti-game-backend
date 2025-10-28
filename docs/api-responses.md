# Standard API Response Format

All API endpoints follow a consistent response format for both success and error cases.

## Success Response Format

```typescript
{
  "success": true,
  "data": { ... },      // Response data (any type)
  "message": "Optional success message",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### Example Success Response

```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "uptime": 3600,
    "environment": "production"
  },
  "message": "Service is healthy",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

## Error Response Format

```typescript
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",        // Standard error code
    "message": "Error description",
    "details": { ... }            // Optional additional details
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### Example Error Response

```json
{
  "success": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "Invalid bet amount",
    "details": {
      "field": "amount",
      "reason": "Must be greater than 0"
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

## HTTP Status Codes

| Status Code | Meaning | Usage |
|-------------|---------|-------|
| **200** | OK | Successful GET, PUT, PATCH requests |
| **201** | Created | Successful POST request (resource created) |
| **204** | No Content | Successful DELETE request |
| **400** | Bad Request | Invalid input or malformed request |
| **401** | Unauthorized | Authentication required |
| **403** | Forbidden | Access denied |
| **404** | Not Found | Resource not found |
| **409** | Conflict | Resource conflict |
| **422** | Unprocessable Entity | Validation errors |
| **429** | Too Many Requests | Rate limit exceeded |
| **500** | Internal Server Error | Server error |
| **503** | Service Unavailable | Service degraded |

## Standard Error Codes

### Client Errors (4xx)

- `BAD_REQUEST` - Invalid request format
- `UNAUTHORIZED` - Authentication required
- `FORBIDDEN` - Access denied
- `NOT_FOUND` - Resource not found
- `METHOD_NOT_ALLOWED` - HTTP method not allowed
- `CONFLICT` - Resource conflict
- `UNPROCESSABLE_ENTITY` - Validation failed
- `TOO_MANY_REQUESTS` - Rate limit exceeded

### Server Errors (5xx)

- `INTERNAL_SERVER_ERROR` - Unexpected server error
- `SERVICE_UNAVAILABLE` - Service unavailable

### Custom Error Codes

- `INVALID_BET` - Invalid bet parameters
- `INSUFFICIENT_BALANCE` - User doesn't have enough balance
- `GAME_NOT_FOUND` - Game doesn't exist
- `INVALID_GAME_STATE` - Game is in wrong state
- `SESSION_EXPIRED` - Session has expired

## Usage in Code

### Success Response

```typescript
import { successResponse } from './utils/response';

// Simple success
app.get('/users/:id', async (request, reply) => {
  const user = await getUserById(request.params.id);
  return successResponse(reply, user, 'User retrieved successfully');
});

// Created response (201)
app.post('/users', async (request, reply) => {
  const user = await createUser(request.body);
  return createdResponse(reply, user, 'User created successfully');
});

// Paginated response
app.get('/games', async (request, reply) => {
  const { page = 1, limit = 10 } = request.query;
  const { games, total } = await getGames(page, limit);
  return paginatedResponse(reply, games, page, limit, total);
});
```

### Error Response

```typescript
import { 
  errorResponse, 
  notFoundResponse, 
  badRequestResponse,
  ErrorCode 
} from './utils/response';

// Bad request
app.post('/bets', async (request, reply) => {
  if (!isValidBet(request.body)) {
    return badRequestResponse(reply, 'Invalid bet parameters', {
      errors: validationErrors
    });
  }
});

// Not found
app.get('/games/:id', async (request, reply) => {
  const game = await getGameById(request.params.id);
  if (!game) {
    return notFoundResponse(reply, 'Game not found');
  }
});

// Custom error
app.post('/bets', async (request, reply) => {
  if (balance < betAmount) {
    return errorResponse(
      reply,
      ErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance',
      400,
      { currentBalance: balance, requiredAmount: betAmount }
    );
  }
});
```

## Response Examples

### GET /health

**Success:**
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "uptime": 3600,
    "environment": "production"
  },
  "message": "Service is healthy",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### GET /health/detailed

**Success (All Services Up):**
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "uptime": 3600,
    "dependencies": {
      "database": { "connected": true, "error": null },
      "redis": { "connected": true, "error": null }
    },
    "memory": {
      "used": "45MB",
      "total": "89MB",
      "rss": "128MB"
    }
  },
  "message": "All services operational",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

**Error (Service Degraded):**
```json
{
  "success": false,
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "One or more services are unavailable",
    "details": {
      "status": "degraded",
      "dependencies": {
        "database": { "connected": false, "error": "Connection timeout" },
        "redis": { "connected": true, "error": null }
      }
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### GET /api/v1/status

**Success:**
```json
{
  "success": true,
  "data": {
    "service": "teen-patti-backend",
    "status": "operational",
    "version": "1.0.0",
    "socketEnabled": true,
    "socketClients": 42
  },
  "message": "Service is operational",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### POST /api/v1/bets

**Success:**
```json
{
  "success": true,
  "data": {
    "betId": "550e8400-e29b-41d4-a716-446655440000",
    "gameId": "123e4567-e89b-12d3-a456-426614174000",
    "seat": "A",
    "amount": 100,
    "createdAt": "2024-10-10T12:00:00.000Z"
  },
  "message": "Bet placed successfully",
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

**Error:**
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "message": "You don't have enough balance to place this bet",
    "details": {
      "currentBalance": 50,
      "requiredAmount": 100
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

## Testing API Responses

### Using cURL

```bash
# Success response
curl http://localhost:3000/health

# Error response
curl -X POST http://localhost:3000/invalid-route
```

### Using JavaScript

```typescript
const response = await fetch('/api/v1/bets', {
  method: 'POST',
  body: JSON.stringify({ amount: 100, seat: 'A' }),
});

const data = await response.json();

if (data.success) {
  console.log('Success:', data.data);
} else {
  console.error('Error:', data.error.code, data.error.message);
}
```

## Frontend Integration

```typescript
// API Client Helper
class APIClient {
  async request(url: string, options: RequestInit = {}) {
    const response = await fetch(url, options);
    const data = await response.json();

    if (data.success) {
      return { success: true, data: data.data, message: data.message };
    } else {
      throw new Error(data.error.message);
    }
  }
}

// Usage
const api = new APIClient();

try {
  const result = await api.request('/api/v1/games');
  console.log(result.data); // Game data
} catch (error) {
  console.error(error.message); // Error message
}
```

## Summary

✅ **All success responses** include `success: true` and `data`  
✅ **All error responses** include `success: false` and `error` object  
✅ **Consistent structure** across all endpoints  
✅ **Type-safe** with TypeScript interfaces  
✅ **HTTP status codes** properly mapped  
✅ **Error codes** standardized for frontend handling

