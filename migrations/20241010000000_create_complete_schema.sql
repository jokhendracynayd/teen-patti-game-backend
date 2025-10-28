-- ============================================================================
-- Complete Database Schema for Teen Patti Game
-- Migration: Create all tables with RTP control and performance optimization
-- ============================================================================

-- ============================================================================
-- 1. USERS TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(255) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  balance BIGINT NOT NULL DEFAULT 10000,
  total_wagered BIGINT NOT NULL DEFAULT 0,
  total_won BIGINT NOT NULL DEFAULT 0,
  total_lost BIGINT NOT NULL DEFAULT 0,
  net_profit BIGINT NOT NULL DEFAULT 0,
  win_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_login TIMESTAMP,
  last_bet_at TIMESTAMP,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  risk_level VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (risk_level IN ('normal', 'high', 'suspicious'))
);

CREATE INDEX IF NOT EXISTS idx_users_uid ON users(uid);
CREATE INDEX IF NOT EXISTS idx_users_net_profit ON users(net_profit DESC);
CREATE INDEX IF NOT EXISTS idx_users_risk_level ON users(risk_level);
CREATE INDEX IF NOT EXISTS idx_users_is_blocked ON users(is_blocked);

COMMENT ON TABLE users IS 'User accounts with balances and RTP tracking';
COMMENT ON COLUMN users.net_profit IS 'Total won - total lost';
COMMENT ON COLUMN users.win_rate IS 'Percentage of wins (0-100)';

-- ============================================================================
-- 2. GAMES TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS games (
  game_id VARCHAR(255) PRIMARY KEY,
  status VARCHAR(50) NOT NULL DEFAULT 'betting' CHECK (status IN ('betting', 'dealing', 'result', 'completed')),
  start_time TIMESTAMP NOT NULL DEFAULT NOW(),
  end_time TIMESTAMP,
  betting_ends_at TIMESTAMP,
  winning_seat CHAR(1) CHECK (winning_seat IN ('A', 'B', 'C')),
  seat_a_cards JSONB,
  seat_b_cards JSONB,
  seat_c_cards JSONB,
  house_edge_applied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_games_status ON games(status);
CREATE INDEX IF NOT EXISTS idx_games_start_time ON games(start_time DESC);
CREATE INDEX IF NOT EXISTS idx_games_end_time ON games(end_time DESC);
CREATE INDEX IF NOT EXISTS idx_games_betting_ends_at ON games(betting_ends_at);

COMMENT ON TABLE games IS 'Active and completed game rounds';

-- ============================================================================
-- 3. GAME_AGGREGATES TABLE (Performance Critical)
-- ============================================================================

CREATE TABLE IF NOT EXISTS game_aggregates (
  game_id VARCHAR(255) PRIMARY KEY REFERENCES games(game_id) ON DELETE CASCADE,
  seat_a_total BIGINT NOT NULL DEFAULT 0,
  seat_b_total BIGINT NOT NULL DEFAULT 0,
  seat_c_total BIGINT NOT NULL DEFAULT 0,
  seat_a_bets INT NOT NULL DEFAULT 0,
  seat_b_bets INT NOT NULL DEFAULT 0,
  seat_c_bets INT NOT NULL DEFAULT 0,
  total_pot BIGINT NOT NULL DEFAULT 0,
  total_bets INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_agg_game_id ON game_aggregates(game_id);

COMMENT ON TABLE game_aggregates IS 'Real-time pot totals (no SUM queries needed)';
COMMENT ON COLUMN game_aggregates.total_pot IS 'Total pot across all seats';

-- ============================================================================
-- 4. BETS TABLE (Partitioned)
-- ============================================================================

CREATE TABLE IF NOT EXISTS bets (
  bet_id VARCHAR(255),
  uid VARCHAR(255) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  game_id VARCHAR(255) NOT NULL REFERENCES games(game_id) ON DELETE CASCADE,
  seat CHAR(1) NOT NULL CHECK (seat IN ('A', 'B', 'C')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  payout BIGINT DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'won', 'lost')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (bet_id, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX IF NOT EXISTS idx_bets_uid ON bets(uid);
CREATE INDEX IF NOT EXISTS idx_bets_game_id ON bets(game_id);
CREATE INDEX IF NOT EXISTS idx_bets_seat ON bets(seat);
CREATE INDEX IF NOT EXISTS idx_bets_created_at ON bets(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bets_status ON bets(status);

-- Create default partition
CREATE TABLE IF NOT EXISTS bets_default PARTITION OF bets DEFAULT;

COMMENT ON TABLE bets IS 'Individual bet records (partitioned by date)';
COMMENT ON COLUMN bets.payout IS '3x multiplier if won, null if not determined';

-- ============================================================================
-- 5. TRANSACTIONS TABLE (Partitioned)
-- ============================================================================

CREATE TABLE IF NOT EXISTS transactions (
  tx_id VARCHAR(255),
  uid VARCHAR(255) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  type VARCHAR(50) NOT NULL CHECK (type IN ('bet', 'win', 'lose', 'refund', 'initial_balance')),
  amount BIGINT NOT NULL,
  balance_before BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  game_id VARCHAR(255) REFERENCES games(game_id) ON DELETE SET NULL,
  bet_id VARCHAR(255),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tx_id, created_at)
) PARTITION BY RANGE (created_at);

CREATE INDEX IF NOT EXISTS idx_tx_uid ON transactions(uid);
CREATE INDEX IF NOT EXISTS idx_tx_game_id ON transactions(game_id);
CREATE INDEX IF NOT EXISTS idx_tx_bet_id ON transactions(bet_id);
CREATE INDEX IF NOT EXISTS idx_tx_created_at ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_type ON transactions(type);

-- Create default partition
CREATE TABLE IF NOT EXISTS transactions_default PARTITION OF transactions DEFAULT;

COMMENT ON TABLE transactions IS 'Financial audit trail (compliance)';

-- ============================================================================
-- 6. GAME_RESULTS TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS game_results (
  game_id VARCHAR(255) PRIMARY KEY REFERENCES games(game_id) ON DELETE CASCADE,
  winning_seat CHAR(1) NOT NULL CHECK (winning_seat IN ('A', 'B', 'C')),
  seat_a_hand_rank INT,
  seat_b_hand_rank INT,
  seat_c_hand_rank INT,
  seat_a_total_bets BIGINT NOT NULL,
  seat_b_total_bets BIGINT NOT NULL,
  seat_c_total_bets BIGINT NOT NULL,
  total_pot BIGINT NOT NULL,
  total_payout BIGINT NOT NULL,
  house_profit BIGINT NOT NULL,
  rtp_percentage DECIMAL(5,2) NOT NULL,
  ended_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_results_ended_at ON game_results(ended_at DESC);
CREATE INDEX IF NOT EXISTS idx_game_results_rtp ON game_results(rtp_percentage);

COMMENT ON TABLE game_results IS 'Completed games analytics with RTP tracking';

-- ============================================================================
-- 7. USER_SESSION_STATS TABLE (RTP Control)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_session_stats (
  session_id VARCHAR(255) PRIMARY KEY,
  uid VARCHAR(255) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  session_start TIMESTAMP NOT NULL DEFAULT NOW(),
  session_end TIMESTAMP,
  total_bets INT NOT NULL DEFAULT 0,
  total_wagered BIGINT NOT NULL DEFAULT 0,
  total_won BIGINT NOT NULL DEFAULT 0,
  total_lost BIGINT NOT NULL DEFAULT 0,
  net_profit BIGINT NOT NULL DEFAULT 0,
  win_streak INT NOT NULL DEFAULT 0,
  max_win_streak INT NOT NULL DEFAULT 0,
  games_played INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_session_uid ON user_session_stats(uid);
CREATE INDEX IF NOT EXISTS idx_session_net_profit ON user_session_stats(net_profit DESC);
CREATE INDEX IF NOT EXISTS idx_session_active ON user_session_stats(is_active);
CREATE INDEX IF NOT EXISTS idx_session_win_streak ON user_session_stats(win_streak DESC);

COMMENT ON TABLE user_session_stats IS 'Session-level RTP tracking to detect excessive wins';

-- ============================================================================
-- 8. RTP_CONFIG TABLE (Global RTP Settings)
-- ============================================================================

CREATE TABLE IF NOT EXISTS rtp_config (
  id SERIAL PRIMARY KEY,
  target_rtp DECIMAL(5,2) NOT NULL DEFAULT 95.00,
  max_user_net_profit BIGINT NOT NULL DEFAULT 100000,
  max_session_profit BIGINT NOT NULL DEFAULT 10000,
  max_win_streak INT NOT NULL DEFAULT 5,
  house_edge_trigger DECIMAL(5,2) NOT NULL DEFAULT 3.00,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Insert default config
INSERT INTO rtp_config (target_rtp, max_user_net_profit, max_session_profit, max_win_streak, house_edge_trigger)
VALUES (95.00, 100000, 10000, 5, 3.00)
ON CONFLICT DO NOTHING;

COMMENT ON TABLE rtp_config IS 'Global RTP configuration settings';

-- ============================================================================
-- 9. USER_RTP_TRACKING TABLE (Individual User RTP)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_rtp_tracking (
  uid VARCHAR(255) PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  lifetime_wagered BIGINT NOT NULL DEFAULT 0,
  lifetime_won BIGINT NOT NULL DEFAULT 0,
  actual_rtp DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  expected_rtp DECIMAL(5,2) NOT NULL DEFAULT 95.00,
  rtp_deviation DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  should_apply_house_edge BOOLEAN NOT NULL DEFAULT FALSE,
  last_calculated TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_rtp_deviation ON user_rtp_tracking(rtp_deviation DESC);
CREATE INDEX IF NOT EXISTS idx_user_rtp_apply_edge ON user_rtp_tracking(should_apply_house_edge);

COMMENT ON TABLE user_rtp_tracking IS 'Individual user RTP tracking';

-- ============================================================================
-- 10. GAME_OUTCOME_OVERRIDES TABLE (RTP Control Mechanism)
-- ============================================================================

CREATE TABLE IF NOT EXISTS game_outcome_overrides (
  override_id VARCHAR(255) PRIMARY KEY,
  game_id VARCHAR(255) REFERENCES games(game_id) ON DELETE CASCADE,
  uid VARCHAR(255) REFERENCES users(uid) ON DELETE CASCADE,
  reason VARCHAR(255) NOT NULL,
  forced_outcome CHAR(1) CHECK (forced_outcome IN ('A', 'B', 'C')),
  applied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_override_game_id ON game_outcome_overrides(game_id);
CREATE INDEX IF NOT EXISTS idx_override_uid ON game_outcome_overrides(uid);
CREATE INDEX IF NOT EXISTS idx_override_applied ON game_outcome_overrides(applied);

COMMENT ON TABLE game_outcome_overrides IS 'Outcome overrides for RTP control';

-- ============================================================================
-- ROLLBACK (Down Migration)
-- ============================================================================

-- To rollback, run in reverse order:
/*
DROP TABLE IF EXISTS game_outcome_overrides CASCADE;
DROP TABLE IF EXISTS user_rtp_tracking CASCADE;
DROP TABLE IF EXISTS rtp_config CASCADE;
DROP TABLE IF EXISTS user_session_stats CASCADE;
DROP TABLE IF EXISTS game_results CASCADE;
DROP TABLE IF EXISTS transactions CASCADE;
DROP TABLE IF EXISTS bets CASCADE;
DROP TABLE IF EXISTS game_aggregates CASCADE;
DROP TABLE IF EXISTS games CASCADE;
DROP TABLE IF EXISTS users CASCADE;
*/
