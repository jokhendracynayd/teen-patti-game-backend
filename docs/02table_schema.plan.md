# Complete Database Schema for Scalable Teen Patti Game

## Design Goals

1. **Fast betting** - Queue-based batch processing (50K+ bets/sec)
2. **Real-time data** - Cached aggregates, minimal queries
3. **RTP control** - Track winnings, limit excessive wins
4. **Fair gameplay** - Prevent exploitation, ensure house edge
5. **Scalability** - Partitioning, indexing, caching
6. **Audit trail** - Complete transaction history

---

## Core Tables (7 required)

### 1. users

**Purpose:** User accounts with balances

```sql
CREATE TABLE users (
  uid VARCHAR(255) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  balance BIGINT NOT NULL DEFAULT 10000,
  total_wagered BIGINT DEFAULT 0,        -- Lifetime total bets
  total_won BIGINT DEFAULT 0,            -- Lifetime total winnings
  total_lost BIGINT DEFAULT 0,           -- Lifetime total losses
  net_profit BIGINT DEFAULT 0,           -- total_won - total_lost
  win_rate DECIMAL(5,2) DEFAULT 0.00,    -- Win percentage
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_login TIMESTAMP,
  last_bet_at TIMESTAMP,                 -- Last bet timestamp
  is_blocked BOOLEAN DEFAULT FALSE,      -- Block suspicious users
  risk_level VARCHAR(20) DEFAULT 'normal' -- 'normal', 'high', 'suspicious'
);

CREATE INDEX idx_users_uid ON users(uid);
CREATE INDEX idx_users_net_profit ON users(net_profit DESC);
CREATE INDEX idx_users_risk_level ON users(risk_level);
```

**Why:** Track user statistics for RTP control

---

### 2. games

**Purpose:** Active and completed game rounds

```sql
CREATE TABLE games (
  game_id VARCHAR(255) PRIMARY KEY,
  status VARCHAR(50) NOT NULL DEFAULT 'betting',
  start_time TIMESTAMP NOT NULL DEFAULT NOW(),
  end_time TIMESTAMP,
  betting_ends_at TIMESTAMP,             -- Betting phase deadline
  winning_seat CHAR(1),
  seat_a_cards JSONB,
  seat_b_cards JSONB,
  seat_c_cards JSONB,
  house_edge_applied BOOLEAN DEFAULT FALSE, -- RTP control flag
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_games_status ON games(status);
CREATE INDEX idx_games_start_time ON games(start_time DESC);
CREATE INDEX idx_games_end_time ON games(end_time DESC);
```

---

### 3. game_aggregates

**Purpose:** Real-time pot totals (no SUM queries)

```sql
CREATE TABLE game_aggregates (
  game_id VARCHAR(255) PRIMARY KEY REFERENCES games(game_id),
  seat_a_total BIGINT DEFAULT 0,
  seat_b_total BIGINT DEFAULT 0,
  seat_c_total BIGINT DEFAULT 0,
  seat_a_bets INT DEFAULT 0,             -- Bet count per seat
  seat_b_bets INT DEFAULT 0,
  seat_c_bets INT DEFAULT 0,
  total_pot BIGINT DEFAULT 0,            -- Total pot
  total_bets INT DEFAULT 0,              -- Total bet count
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_game_agg_game_id ON game_aggregates(game_id);
```

**Why:** Instant pot display without aggregating bets table

---

### 4. bets

**Purpose:** Individual bet records

```sql
CREATE TABLE bets (
  bet_id VARCHAR(255) PRIMARY KEY,
  uid VARCHAR(255) NOT NULL REFERENCES users(uid),
  game_id VARCHAR(255) NOT NULL REFERENCES games(game_id),
  seat CHAR(1) NOT NULL CHECK (seat IN ('A', 'B', 'C')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  payout BIGINT DEFAULT NULL,
  status VARCHAR(20) DEFAULT 'pending',  -- 'pending', 'won', 'lost'
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bets_uid ON bets(uid);
CREATE INDEX idx_bets_game_id ON bets(game_id);
CREATE INDEX idx_bets_seat ON bets(seat);
CREATE INDEX idx_bets_created_at ON bets(created_at DESC);
CREATE INDEX idx_bets_status ON bets(status);

-- Partition by date for performance
CREATE TABLE bets_2024_10 PARTITION OF bets
  FOR VALUES FROM ('2024-10-01') TO ('2024-11-01');
```

**Why:** Partitioning improves query speed for high-volume betting

---

### 5. transactions

**Purpose:** Financial audit trail (compliance)

```sql
CREATE TABLE transactions (
  tx_id VARCHAR(255) PRIMARY KEY,
  uid VARCHAR(255) NOT NULL REFERENCES users(uid),
  type VARCHAR(50) NOT NULL,
  amount BIGINT NOT NULL,
  balance_before BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  game_id VARCHAR(255) REFERENCES games(game_id),
  bet_id VARCHAR(255) REFERENCES bets(bet_id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tx_uid ON transactions(uid);
CREATE INDEX idx_tx_game_id ON transactions(game_id);
CREATE INDEX idx_tx_created_at ON transactions(created_at DESC);
CREATE INDEX idx_tx_type ON transactions(type);

-- Partition by date
CREATE TABLE transactions_2024_10 PARTITION OF transactions
  FOR VALUES FROM ('2024-10-01') TO ('2024-11-01');
```

---

### 6. game_results

**Purpose:** Completed games analytics

```sql
CREATE TABLE game_results (
  game_id VARCHAR(255) PRIMARY KEY REFERENCES games(game_id),
  winning_seat CHAR(1) NOT NULL,
  seat_a_hand_rank INT,
  seat_b_hand_rank INT,
  seat_c_hand_rank INT,
  seat_a_total_bets BIGINT,
  seat_b_total_bets BIGINT,
  seat_c_total_bets BIGINT,
  total_pot BIGINT,
  total_payout BIGINT,
  house_profit BIGINT,                   -- Pot - Payout (house edge)
  rtp_percentage DECIMAL(5,2),           -- Actual RTP for this game
  ended_at TIMESTAMP NOT NULL
);

CREATE INDEX idx_game_results_ended_at ON game_results(ended_at DESC);
CREATE INDEX idx_game_results_rtp ON game_results(rtp_percentage);
```

---

### 7. user_session_stats

**Purpose:** Track wins/losses per session (RTP control)

```sql
CREATE TABLE user_session_stats (
  session_id VARCHAR(255) PRIMARY KEY,
  uid VARCHAR(255) NOT NULL REFERENCES users(uid),
  session_start TIMESTAMP DEFAULT NOW(),
  session_end TIMESTAMP,
  total_bets INT DEFAULT 0,
  total_wagered BIGINT DEFAULT 0,
  total_won BIGINT DEFAULT 0,
  total_lost BIGINT DEFAULT 0,
  net_profit BIGINT DEFAULT 0,
  win_streak INT DEFAULT 0,              -- Current win streak
  max_win_streak INT DEFAULT 0,          -- Maximum win streak
  games_played INT DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE
);

CREATE INDEX idx_session_uid ON user_session_stats(uid);
CREATE INDEX idx_session_net_profit ON user_session_stats(net_profit DESC);
CREATE INDEX idx_session_active ON user_session_stats(is_active);
```

**Why:** Detect users winning too much in a single session

---

## RTP Control Tables (3 additional)

### 8. rtp_config

**Purpose:** Global RTP settings

```sql
CREATE TABLE rtp_config (
  id SERIAL PRIMARY KEY,
  target_rtp DECIMAL(5,2) DEFAULT 95.00, -- Target 95% RTP
  max_user_net_profit BIGINT DEFAULT 100000, -- Max profit per user
  max_session_profit BIGINT DEFAULT 10000,   -- Max profit per session
  max_win_streak INT DEFAULT 5,              -- Alert after 5 wins
  house_edge_trigger DECIMAL(5,2) DEFAULT 3.00, -- Apply edge if RTP > 98%
  updated_at TIMESTAMP DEFAULT NOW()
);
```

---

### 9. user_rtp_tracking

**Purpose:** Individual user RTP tracking

```sql
CREATE TABLE user_rtp_tracking (
  uid VARCHAR(255) PRIMARY KEY REFERENCES users(uid),
  lifetime_wagered BIGINT DEFAULT 0,
  lifetime_won BIGINT DEFAULT 0,
  actual_rtp DECIMAL(5,2) DEFAULT 0.00,  -- User's actual RTP
  expected_rtp DECIMAL(5,2) DEFAULT 95.00,
  rtp_deviation DECIMAL(5,2) DEFAULT 0.00, -- Difference
  should_apply_house_edge BOOLEAN DEFAULT FALSE,
  last_calculated TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_user_rtp_deviation ON user_rtp_tracking(rtp_deviation DESC);
CREATE INDEX idx_user_rtp_apply_edge ON user_rtp_tracking(should_apply_house_edge);
```

**Why:** Identify users winning too much, apply house edge

---

### 10. game_outcome_overrides

**Purpose:** Force specific outcomes for RTP control

```sql
CREATE TABLE game_outcome_overrides (
  override_id VARCHAR(255) PRIMARY KEY,
  game_id VARCHAR(255) REFERENCES games(game_id),
  uid VARCHAR(255) REFERENCES users(uid),
  reason VARCHAR(255),                   -- 'high_rtp', 'excessive_wins'
  forced_outcome CHAR(1),                -- Force this seat to win
  applied BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_override_game_id ON game_outcome_overrides(game_id);
CREATE INDEX idx_override_applied ON game_outcome_overrides(applied);
```

**Why:** Subtly adjust outcomes to maintain house edge

---

## Performance Optimization

### Redis Caching Strategy

```typescript
// Cache keys
redis.set(`balance:${uid}`, balance, 'EX', 60);
redis.set(`game:${gameId}:pots`, JSON.stringify(pots), 'EX', 30);
redis.set(`user:${uid}:session_profit`, profit, 'EX', 3600);
redis.set(`rtp:global`, rtp, 'EX', 300);
```

### Bull Queue for Bets

```typescript
// Queue structure
betQueue.add('process_bet', {
  betId, uid, gameId, seat, amount
}, {
  priority: 1,
  attempts: 3,
  backoff: { type: 'exponential', delay: 1000 }
});
```

---

## Data Flow

### 1. User Places Bet (Fast Path)

```
Client → Socket.IO → Redis (check balance)
       → Bull Queue (add bet)
       → Response (bet queued)
```

### 2. Process Bet (Background)

```
Bull Worker → Check RTP (should apply house edge?)
           → Deduct balance (PostgreSQL transaction)
           → Update game_aggregates (increment pot)
           → Record transaction
           → Update user stats
           → Broadcast pot update
```

### 3. Game Result

```
Game Engine → Evaluate hands
            → Check RTP overrides
            → Determine winner
            → Calculate payouts
            → Update user balances
            → Record game_results
            → Update user_rtp_tracking
```

---

## RTP Control Algorithm

```typescript
async function shouldApplyHouseEdge(uid: string): Promise<boolean> {
  const userRTP = await getUserRTP(uid);
  const sessionProfit = await getSessionProfit(uid);
  
  if (userRTP.actual_rtp > 98.0) return true;
  if (sessionProfit > 10000) return true;
  if (userRTP.win_streak > 5) return true;
  
  return false;
}
```

---

## Summary

**Total Tables:** 10

- Core: 7 (users, games, game_aggregates, bets, transactions, game_results, user_session_stats)
- RTP Control: 3 (rtp_config, user_rtp_tracking, game_outcome_overrides)

**Performance:**

- Partitioned tables (bets, transactions)
- Redis caching (balance, pots, RTP)
- Bull queue (async bet processing)
- Aggregated data (no expensive SUM queries)

**RTP Control:**

- Track lifetime and session profits
- Detect excessive wins
- Subtle outcome adjustments
- Maintain 95% target RTP

**Fast betting:**

- Queue-based (50K+ bets/sec)
- Async processing
- Instant responses

**Data extraction:**

- Cached aggregates
- Indexed queries
- Real-time updates