# Socket.IO Event Documentation

All Socket.IO events follow the same standard format as REST API responses.

## Standard Socket Response Format

### Success Response

```typescript
{
  "success": true,
  "event": "event_name",
  "data": { ... },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

### Error Response

```typescript
{
  "success": false,
  "event": "error",
  "error": {
    "code": "ERROR_CODE",
    "message": "Error description",
    "details": { ... }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

## Client → Server Events

### `connect`

**No action needed** - Automatically handled by server on connection.

**Server Response:**
```json
{
  "success": true,
  "event": "connected",
  "data": {
    "clientId": "550e8400-e29b-41d4-a716-446655440000",
    "serverTime": "2024-10-10T12:00:00.000Z",
    "sessionId": "session_123",
    "userId": "user_123"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `join_game`

Join a game room.

**Client Request:**
```json
{
  "gameId": "game_123"
}
```

**Server Response:**
```json
{
  "success": true,
  "event": "joined_game",
  "data": {
    "gameId": "game_123",
    "joinedAt": "2024-10-10T12:00:00.000Z"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

**Error Response:**
```json
{
  "success": false,
  "event": "error",
  "error": {
    "code": "GAME_NOT_FOUND",
    "message": "Game not found"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `leave_game`

Leave a game room.

**Client Request:**
```json
{
  "gameId": "game_123"
}
```

**Server Response:**
```json
{
  "success": true,
  "event": "left_game",
  "data": {
    "gameId": "game_123"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `place_bet`

Place a bet on a seat.

**Client Request:**
```json
{
  "gameId": "game_123",
  "seat": "A",
  "amount": 100
}
```

**Server Success Response:**
```json
{
  "success": true,
  "event": "bet_placed",
  "data": {
    "betId": "bet_123",
    "gameId": "game_123",
    "seat": "A",
    "amount": 100,
    "newBalance": 9900,
    "potTotals": {
      "seatA": 1000,
      "seatB": 500,
      "seatC": 300
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

**Server Error Response:**
```json
{
  "success": false,
  "event": "error",
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "message": "Insufficient balance",
    "details": {
      "currentBalance": 50,
      "requiredAmount": 100
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `get_balance`

Get current user balance.

**Client Request:**
```json
{}
```

**Server Response:**
```json
{
  "success": true,
  "event": "balance_update",
  "data": {
    "balance": 10000,
    "change": 0,
    "reason": "Current balance"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

## Server → Client Events

### `connected`

Sent when client connects.

```json
{
  "success": true,
  "event": "connected",
  "data": {
    "clientId": "socket_id",
    "serverTime": "2024-10-10T12:00:00.000Z",
    "sessionId": "session_123",
    "userId": "user_123"
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `game_state`

Sent when joining a game, contains full game state.

```json
{
  "success": true,
  "event": "game_state",
  "data": {
    "gameId": "game_123",
    "status": "betting",
    "startTime": "2024-10-10T12:00:00.000Z",
    "phaseEndTime": "2024-10-10T12:00:30.000Z",
    "winningSeat": null,
    "cards": {
      "seatA": [],
      "seatB": [],
      "seatC": []
    },
    "bets": {
      "seatA": 1000,
      "seatB": 500,
      "seatC": 300
    },
    "connectedUsers": 42
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `bet_placed_broadcast`

Broadcast to all players when someone places a bet.

```json
{
  "success": true,
  "event": "bet_placed_broadcast",
  "data": {
    "gameId": "game_123",
    "seat": "A",
    "totalAmount": 1000
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `player_joined`

Broadcast when a player joins the game.

```json
{
  "success": true,
  "event": "player_joined",
  "data": {
    "gameId": "game_123",
    "connectedUsers": 43
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `betting_phase_started`

Sent when betting phase begins.

```json
{
  "success": true,
  "event": "betting_phase_started",
  "data": {
    "gameId": "game_123",
    "timeRemaining": 30,
    "potTotals": {
      "seatA": 0,
      "seatB": 0,
      "seatC": 0
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

---

### `dealing_phase_started`

Sent when cards are being dealt.

```json
{
  "success": true,
  "event": "dealing_phase_started",
  "data": {
    "gameId": "game_123",
    "status": "dealing"
  },
  "timestamp": "2024-10-10T12:00:30.000Z"
}
```

---

### `result`

Sent when game result is available.

```json
{
  "success": true,
  "event": "result",
  "data": {
    "gameId": "game_123",
    "status": "result",
    "winningSeat": "A",
    "cards": {
      "seatA": [
        { "suit": "hearts", "rank": "A", "value": 14 }
      ],
      "seatB": [...],
      "seatC": [...]
    },
    "payouts": {
      "seatA": 3000,
      "seatB": 0,
      "seatC": 0
    },
    "yourPayout": 300
  },
  "timestamp": "2024-10-10T12:01:00.000Z"
}
```

---

### `balance_update`

Sent when balance changes.

```json
{
  "success": true,
  "event": "balance_update",
  "data": {
    "balance": 10200,
    "change": 200,
    "reason": "Bet won"
  },
  "timestamp": "2024-10-10T12:01:00.000Z"
}
```

---

### `error`

Sent when an error occurs.

```json
{
  "success": false,
  "event": "error",
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "message": "Insufficient balance",
    "details": {
      "currentBalance": 50,
      "requiredAmount": 100
    }
  },
  "timestamp": "2024-10-10T12:00:00.000Z"
}
```

## Socket Error Codes

### Authentication Errors
- `AUTHENTICATION_REQUIRED`
- `SESSION_EXPIRED`
- `INVALID_SESSION`

### Game Errors
- `GAME_NOT_FOUND`
- `GAME_NOT_ACTIVE`
- `INVALID_GAME_STATE`
- `BETTING_CLOSED`

### Bet Errors
- `INVALID_BET`
- `INSUFFICIENT_BALANCE`
- `BET_TOO_LOW`
- `BET_TOO_HIGH`
- `INVALID_SEAT`

### Connection Errors
- `CONNECTION_LIMIT`
- `ROOM_FULL`
- `NOT_IN_ROOM`

## Client Implementation Example

```typescript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', {
  auth: {
    sessionId: 'your-session-id',
  },
});

// Listen for events
socket.on('connected', (response) => {
  if (response.success) {
    console.log('Connected:', response.data.clientId);
  }
});

socket.on('error', (response) => {
  if (!response.success) {
    console.error('Error:', response.error.code, response.error.message);
  }
});

socket.on('balance_update', (response) => {
  if (response.success) {
    console.log('Balance:', response.data.balance);
  }
});

// Send events
socket.emit('join_game', { gameId: 'game_123' });

socket.emit('place_bet', {
  gameId: 'game_123',
  seat: 'A',
  amount: 100,
});

socket.emit('get_balance');
```

## Best Practices

1. **Always check `response.success`** before accessing `data`
2. **Handle errors gracefully** using the `error` event
3. **Authenticate on connect** by passing `sessionId` in auth
4. **Join rooms** before sending game-specific events
5. **Listen for disconnections** to handle reconnection

## Summary

✅ **All socket responses** follow REST API format  
✅ **Consistent structure** with `success`, `event`, `data/error`, `timestamp`  
✅ **Standard error codes** for easy handling  
✅ **Type-safe** with TypeScript interfaces  
✅ **Proper room management** for multi-game support

