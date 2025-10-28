-- ============================================================================
-- Add Non-Negative Balance Constraint
-- ============================================================================
-- 
-- This constraint ensures that user balance never goes negative
-- Works in conjunction with application-level checks for defense in depth
-- ============================================================================

-- Add constraint to prevent negative balances
ALTER TABLE users 
ADD CONSTRAINT balance_non_negative 
CHECK (balance >= 0);

-- Add constraint to prevent negative amounts in betting
ALTER TABLE bets 
ADD CONSTRAINT bet_amount_positive 
CHECK (amount > 0);

-- Add index on total_wagered for analytics
CREATE INDEX IF NOT EXISTS idx_users_total_wagered 
ON users(total_wagered DESC);

-- Add index on total_won for analytics
CREATE INDEX IF NOT EXISTS idx_users_total_won 
ON users(total_won DESC);

-- Add index on net_profit for analytics
CREATE INDEX IF NOT EXISTS idx_users_net_profit 
ON users(net_profit DESC);

COMMENT ON CONSTRAINT balance_non_negative ON users IS 'Ensures user balance never goes negative';
COMMENT ON CONSTRAINT bet_amount_positive ON bets IS 'Ensures bet amounts are always positive';

