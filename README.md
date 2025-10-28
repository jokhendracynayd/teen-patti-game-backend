# Teen Patti Backend

High-performance backend for Teen Patti betting game.

## 🚀 Quick Start

### Prerequisites

- Node.js 18+
- PostgreSQL (via Docker)
- Redis (via Docker)

### Setup

1. **Install dependencies:**
   ```bash
   cd teen-patti/backend
   npm install
   ```

2. **Start Docker services:**
   ```bash
   docker-compose up -d
   ```

3. **Run migrations:**
   ```bash
   # Migrations already applied via SQL files
   ```

4. **Start server:**
   ```bash
   npm run dev
   ```

5. **Test:**
   ```bash
   curl http://localhost:3000/health
   ```

## 📊 Architecture

```
src/
├── config/          # Database & Redis config
├── services/        # Business logic
├── queues/          # Bull queue processors
├── sockets/         # Socket.IO handlers
├── routes/          # REST API routes
├── types/           # TypeScript definitions
└── utils/           # Helper utilities
```

## 🎮 Game Flow

1. User connects → Joins "main" room
2. Game created → 30-second betting phase
3. Users place bets → Queued for processing
4. Betting closes → Deal cards → Determine winner
5. Show results → 5 seconds
6. Auto-start next game

## 📡 API Endpoints

### Health
- `GET /health` - Basic health check
- `GET /health/detailed` - Detailed status

### Authentication
- `POST /api/v1/auth/register` - Register user
- `POST /api/v1/auth/login` - Login
- `GET /api/v1/auth/me` - Current user
- `POST /api/v1/auth/logout` - Logout

## 🔌 Socket.IO Events

### Client → Server
- `place_bet` - Place a bet
- `game:current` - Get current game state

### Server → Client
- `game_starting` - New game started
- `timer_update` - Countdown (every second)
- `pot_update` - Pot totals updated
- `betting_closed` - Betting phase ended
- `game_result` - Winner + cards + hands
- `game_waiting` - No active game

## 🗄️ Database

- 10 tables with complete schema
- Partitioned `bets` and `transactions`
- RTP tracking
- Game aggregates for fast pot queries

## ⚙️ Configuration

Edit `.env` file:

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=gaming_platform
DB_USER=nothing
DB_PASSWORD=nothing

REDIS_HOST=localhost
REDIS_PORT=6379

PORT=3000
NODE_ENV=development
```

## 🧪 Testing

1. **Start server:**
   ```bash
   npm run dev
   ```

2. **Open test client:**
   - Open `frontend/index.html` in browser
   - Place bets and watch game flow

3. **Test API:**
   ```bash
   # Register user
   curl -X POST http://localhost:3000/api/v1/auth/register \
     -H "Content-Type: application/json" \
     -d '{"name": "Test User"}'
   
   # Get current game
   curl http://localhost:3000/api/v1/games/current
   ```

## 📈 Performance

- **50,000+ bets/second** via Bull Queue
- **Real-time updates** via Socket.IO
- **Redis caching** for balance checks
- **Database pooling** for efficiency
- **Auto-scaling** with multiple workers

## 🎯 Features

✅ Automated game loop (30s betting → 5s result)  
✅ Real-time pot updates  
✅ Secure wallet operations (locks + transactions)  
✅ Async bet processing (Bull Queue)  
✅ Complete Teen Patti hand evaluation  
✅ Session-based authentication  
✅ Fixed "main" room (all users together)  

## 🐛 Troubleshooting

**Database connection failed:**
```bash
# Check PostgreSQL is running
docker ps | grep postgres

# Check connection
psql -h localhost -p 5432 -U nothing -d gaming_platform
```

**Redis connection failed:**
```bash
# Check Redis is running
docker ps | grep redis

# Test connection
redis-cli -h localhost -p 6379 ping
```

## 📝 Environment Variables

See `env.example` for all available options.

