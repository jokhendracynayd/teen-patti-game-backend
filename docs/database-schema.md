# Database Schema Documentation

This document describes the complete database schema for the Teen Patti betting game backend.

## Overview

The database uses PostgreSQL and consists of 5 main tables:
- **users** - User accounts with wallet balances
- **sessions** - Active user sessions
- **games** - Game rounds (Teen Patti betting rounds)
- **bets** - User bets on game rounds
- **transactions** - Transaction history for coin movements

## TypeScript Usage

All database types are defined in `src/types/database.ts` and can be imported:

```typescript
import { User, Game, Bet, Transaction, Session } from '../types/database';
```

This provides:
- Auto-completion in IDE
- Type checking at compile time
- Clear documentation of database structure
- No need to open pgAdmin during development

---

## Tables

### 1. USERS Table

Stores user accounts with wallet balances.

**Columns:**
| Column       | Type          | Constraints | Default     | Description                              |
|--------------|---------------|-------------|-------------|------------------------------------------|
| `uid`        | VARCHAR(255)  | PRIMARY KEY | -           | Unique user identifier (UUID)            |
| `name`       | VARCHAR(255)  | NOT NULL    | -           | Display name                              |
| `balance`    | BIGINT        | NOT NULL    | 10000       | Coin balance (default: 10,000 coins)      |
| `created_at` | TIMESTAMP     | NOT NULL    | NOW()       | Account creation timestamp                |
| `last_login` | TIMESTAMP     | NULL        | NULL        | Last login timestamp (nullable)           |

**Indexes:**
- `idx_users_uid` on `uid`

**Example TypeScript Interface:**
```typescript
interface User {
  uid: string;
  name: string;
  balance: number;
  created_at: Date;
  last_login: Date | null;
}
```

---

### 2. SESSIONS Table

Stores active user sessions for authentication.

**Columns:**
| Column        | Type          | Constraints              | Default | Description                      |
|---------------|---------------|--------------------------|---------|----------------------------------|
| `session_id`  | VARCHAR(255)  | PRIMARY KEY              | -       | Unique session identifier (UUID) |
| `uid`         | VARCHAR(255)  | NOT NULL, FOREIGN KEY    | -       | User identifier                  |
| `created_at`  | TIMESTAMP     | NOT NULL                 | NOW()   | Session creation timestamp       |
| `expires_at`  | TIMESTAMP     | NOT NULL                 | -       | Session expiration timestamp     |

**Foreign Keys:**
- `uid` → `users.uid` (ON DELETE CASCADE)

**Indexes:**
- `idx_sessions_session_id` on `session_id`
- `idx_sessions_uid` on `uid`
- `idx_sessions_expires_at` on `expires_at`

**Example TypeScript Interface:**
```typescript
interface Session {
  session_id: string;
  uid: string;
  created_at: Date;
  expires_at: Date;
}
```

---

### 3. GAMES Table

Stores game rounds (Teen Patti betting rounds).

**Columns:**
| Column         | Type         | Constraints                  | Default   | Description                           |
|----------------|--------------|------------------------------|-----------|---------------------------------------|
| `game_id`      | VARCHAR(255) | PRIMARY KEY                  | -         | Unique game identifier (UUID)         |
| `status`       | VARCHAR(50)  | NOT NULL                     | 'betting' | Game status                           |
| `start_time`   | TIMESTAMP    | NOT NULL                     | NOW()     | Game start timestamp                  |
| `winning_seat` | CHAR(1)      | NULL                         | NULL      | Winning seat: 'A', 'B', 'C' or null   |
| `seat_a_cards` | JSONB        | NULL                         | NULL      | Cards dealt to seat A (3 cards)       |
| `seat_b_cards` | JSONB        | NULL                         | NULL      | Cards dealt to seat B (3 cards)       |
| `seat_c_cards` | JSONB        | NULL                         | NULL      | Cards dealt to seat C (3 cards)      |

**Game Status Values:**
- `betting` - Users can place bets
- `dealing` - Cards are being dealt
- `result` - Winner is being determined
- `completed` - Game finished, payouts processed

**Indexes:**
- `idx_games_status` on `status`
- `idx_games_start_time` on `start_time`

**Example TypeScript Interface:**
```typescript
interface Card {
  suit: 'hearts' | 'diamonds' | 'clubs' | 'spades';
  rank: string;  // 'A', '2', ..., 'K'
  value: number;
}

interface Game {
  game_id: string;
  status: 'betting' | 'dealing' | 'result' | 'completed';
  start_time: Date;
  winning_seat: 'A' | 'B' | 'C' | null;
  seat_a_cards: Card[];
  seat_b_cards: Card[];
  seat_c_cards: Card[];
}
```

---

### 4. BETS Table

Stores user bets on game rounds.

**Columns:**
| Column      | Type          | Constraints                  | Default | Description                                   |
|-------------|---------------|------------------------------|---------|-----------------------------------------------|
| `bet_id`    | VARCHAR(255)  | PRIMARY KEY                  | -       | Unique bet identifier (UUID)                  |
| `uid`       | VARCHAR(255)  | NOT NULL, FOREIGN KEY        | -       | User identifier                               |
| `game_id`   | VARCHAR(255)  | NOT NULL, FOREIGN KEY        | -       | Game identifier                               |
| `seat`      | CHAR(1)       | NOT NULL, CHECK IN (A,B,C)   | -       | Seat bet on: 'A', 'B', or 'C'                 |
| `amount`    | BIGINT        | NOT NULL, CHECK (amount > 0) | -       | Bet amount in coins                           |
| `payout`    | BIGINT        | NULL                         | NULL    | Payout amount (3x if won, null if not decided |
| `created_at`| TIMESTAMP     | NOT NULL                     | NOW()   | Bet creation timestamp                        |

**Foreign Keys:**
- `uid` → `users.uid` (ON DELETE CASCADE)
- `game_id` → `games.game_id` (ON DELETE CASCADE)

**Indexes:**
- `idx_bets_bet_id` on `bet_id`
- `idx_bets_uid` on `uid`
- `idx_bets_game_id` on `game_id`
- `idx_bets_seat` on `seat`

**Example TypeScript Interface:**
```typescript
interface Bet {
  bet_id: string;
  uid: string;
  game_id: string;
  seat: 'A' | 'B' | 'C';
  amount: number;
  payout: number | null;
  created_at: Date;
}
```

---

### 5. TRANSACTIONS Table

Stores transaction history for all coin movements (audit trail).

**Columns:**
| Column          | Type          | Constraints                              | Default | Description                                  |
|-----------------|---------------|------------------------------------------|---------|----------------------------------------------|
| `tx_id`         | VARCHAR(255)  | PRIMARY KEY                              | -       | Unique transaction identifier (UUID)         |
| `uid`           | VARCHAR(255)  | NOT NULL, FOREIGN KEY                    | -       | User identifier                               |
| `type`          | VARCHAR(50)   | NOT NULL, CHECK IN (bet,win,lose,...)    | -       | Transaction type                             |
| `amount`        | BIGINT        | NOT NULL                                 | -       | Transaction amount (positive for wins)       |
| `balance_before`| BIGINT       | NOT NULL                                 | -       | User balance before transaction              |
| `balance_after` | BIGINT        | NOT NULL                                 | -       | User balance after transaction                |
| `game_id`       | VARCHAR(255)  | NULL, FOREIGN KEY                        | NULL    | Game identifier (for game-related transactions|
| `created_at`    | TIMESTAMP     | NOT NULL                                 | NOW()   | Transaction creation timestamp                |

**Transaction Types:**
- `bet` - User placed a bet
- `win` - User won (positive amount)
- `lose` - User lost (negative amount deducted)
- `refund` - Bet refunded due to error
- `initial_balance` - Initial 10,000 coins granted

**Foreign Keys:**
- `uid` → `users.uid` (ON DELETE CASCADE)
- `game_id` → `games.game_id` (ON DELETE SET NULL)

**Indexes:**
- `idx_transactions_tx_id` on `tx_id`
- `idx_transactions_uid` on `uid`
- `idx_transactions_game_id` on `game_id`
- `idx_transactions_type` on `type`
- `idx_transactions_created_at` on `created_at`

**Example TypeScript Interface:**
```typescript
interface Transaction {
  tx_id: string;
  uid: string;
  type: 'bet' | 'win' | 'lose' | 'refund' | 'initial_balance';
  amount: number;
  balance_before: number;
  balance_after: number;
  game_id: string | null;
  created_at: Date;
}
```

---

## Common Queries

### Get User Balance
```typescript
const result = await pool.query(
  'SELECT balance FROM users WHERE uid = $1',
  [uid]
);
const balance = result.rows[0].balance;
```

### Create User
```typescript
const result = await pool.query(
  'INSERT INTO users (uid, name) VALUES ($1, $2) RETURNING *',
  [uid, name]
);
```

### Place Bet
```typescript
await pool.query(
  'INSERT INTO bets (bet_id, uid, game_id, seat, amount) VALUES ($1, $2, $3, $4, $5)',
  [betId, uid, gameId, seat, amount]
);
```

### Get Active Games
```typescript
const result = await pool.query(
  "SELECT * FROM games WHERE status = 'betting' ORDER BY start_time DESC"
);
```

---

## Migrations

Database migrations are managed using `node-pg-migrate`.

### Commands:
```bash
# Run all pending migrations
npm run db:migrate:up

# Rollback last migration
npm run db:migrate:down

# Create new migration
npm run db:migrate:create <migration-name>
```

### Migration Files Location:
```
backend/migrations/
├── 1699123456789_initial-schema.sql
└── database.json (config)
```

---

## Connection Pooling

The application uses PostgreSQL connection pooling for optimal performance:

```typescript
// src/config/database.ts
export const pool = new Pool({
  max: 20,                        // Max connections
  min: 5,                         // Min idle connections
  idleTimeoutMillis: 30000,      // Close idle after 30s
  connectionTimeoutMillis: 2000  // Timeout after 2s
});
```

---

## Visual Tools

For visual database inspection, use:
- **DBeaver** (Free, cross-platform) - https://dbeaver.io/
- **pgAdmin 4** (Official PostgreSQL GUI) - https://www.pgadmin.org/
- **TablePlus** (Modern, paid) - https://tableplus.com/

