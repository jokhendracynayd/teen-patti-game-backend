# Teen Patti Betting Game - Full Stack Implementation

## Tech Stack

### Backend

- **Node.js + Fastify** - High-performance framework (2.5x faster than Express), built-in schema validation
- **Socket.IO with Redis Adapter** - Real-time communication with multi-server support
- **Bull (Redis Queue)** - Batch processing for high-throughput betting (50K+ bets/sec)
- **PostgreSQL with Connection Pooling** - Reliable data persistence for game state, bets, wallets
- **Redis (Multi-purpose)** - Session store, Socket.IO adapter, balance caching, Bull queue backend
- **TypeScript** - Type safety across the stack with superior Fastify integration

### Frontend

- **React + Vite** - Fast development, modern tooling
- **Socket.IO Client** - Real-time updates
- **TailwindCSS** - Rapid UI development
- **Zustand** - Lightweight state management

### DevOps

- **Docker + Docker Compose** - Local development environment
- **Nginx** - Reverse proxy for production
- **Environment configs** - Development, testing, production separation

## Architecture Overview

### Database Schema

- **users** - User accounts (uid, name, balance, created_at, last_login)
- **sessions** - Active user sessions (session_id, uid, created_at, expires_at)
- **games** - Game rounds (game_id, status, start_time, winning_seat, seat_a_cards, seat_b_cards, seat_c_cards)
- **bets** - User bets (bet_id, uid, game_id, seat, amount, payout)
- **transactions** - Coin movements (tx_id, uid, type, amount, balance_before, balance_after, game_id, created_at)

### Backend Structure

```
backend/
├── src/
│   ├── controllers/     # Route handlers
│   ├── services/        # Business logic (game engine, wallet)
│   ├── models/          # Database models
│   ├── sockets/         # Socket.IO event handlers
│   ├── utils/           # Teen Patti card logic, hand evaluation
│   ├── middleware/      # Session validation
│   └── server.ts        # App entry point
├── Dockerfile
└── package.json
```

### Frontend Structure

```
frontend/
├── src/
│   ├── components/      # UI components (GameBoard, BettingPanel, SeatCard)
│   ├── hooks/           # useSocket, useGame custom hooks
│   ├── stores/          # Zustand stores (gameStore, userStore)
│   ├── services/        # API calls
│   └── App.tsx
├── Dockerfile
└── package.json
```

## Core Game Flow

1. **Session Creation**: User opens app → backend creates session → assigns 10,000 coins
2. **Join Game**: Frontend connects via Socket.IO → joins active game room
3. **Betting Phase** (30s): Users bet on seats A, B, C (multiple allowed)
4. **Card Dealing**: Server deals 3 cards to each seat, evaluates Teen Patti hands
5. **Result Phase** (10s): Winning seat announced, payouts processed (3x multiplier)
6. **New Round**: Automatically starts after result phase

## Teen Patti Hand Rankings (Highest to Lowest)

1. Trail (Three of a kind) - e.g., A-A-A
2. Pure Sequence - e.g., K-Q-J same suit
3. Sequence - e.g., K-Q-J mixed suits
4. Color (Flush) - Same suit
5. Pair - e.g., 8-8-K
6. High Card - Highest single card

## WebSocket Events

### Client → Server

- `place_bet` - {seat: 'A'|'B'|'C', amount: number}
- `get_balance` - Request current coin balance

### Server → Client

- `game_state` - Full game state on connection
- `betting_phase` - {game_id, time_remaining}
- `bet_placed` - {seat, total_bets} - Update pot display
- `dealing_phase` - Cards being dealt
- `result` - {winning_seat, cards, payouts}
- `balance_update` - {balance, change}
- `error` - Error messages

## Implementation Priorities

### Phase 1: Core Backend

- Database schema and migrations
- Session management (Redis)
- Wallet service (coins CRUD)
- Teen Patti hand evaluation logic
- Game engine (round timer, card dealing, winner calculation)

### Phase 2: Real-time Communication

- Socket.IO server setup
- Event handlers for betting, game state broadcast
- Room management for active games

### Phase 3: Frontend

- Game board UI (3 seats display)
- Betting panel with coin balance
- Real-time updates via Socket.IO
- Card display and animations
- Result display with payout breakdown

### Phase 4: Testing & Deployment

- Docker Compose for local development (postgres, redis, backend, frontend, nginx)
- Environment variable management
- Production Dockerfile optimizations
- Deployment documentation

## Key Files to Create

**Backend Core**:

- `backend/src/services/gameEngine.ts` - Round management, timer logic
- `backend/src/services/walletService.ts` - Coin operations with proper layering
- `backend/src/utils/teenpatti.ts` - Card deck, shuffling, hand evaluation
- `backend/src/sockets/gameSocket.ts` - Socket event handlers

**Frontend Core**:

- `frontend/src/components/GameBoard.tsx` - Main game display
- `frontend/src/components/BettingPanel.tsx` - Seat betting interface
- `frontend/src/hooks/useSocket.ts` - Socket connection management
- `frontend/src/stores/gameStore.ts` - Game state management

**Infrastructure**:

- `docker-compose.yml` - Local development stack
- `docker-compose.prod.yml` - Production configuration
- `.env.example` - Environment variables template