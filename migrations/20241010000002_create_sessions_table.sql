-- Create sessions table for user authentication

CREATE TABLE IF NOT EXISTS sessions (
    session_id VARCHAR(255) PRIMARY KEY,
    uid VARCHAR(255) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT NOW(),
    expires_at TIMESTAMP NOT NULL
);

-- Add index for faster queries
CREATE INDEX idx_sessions_uid ON sessions(uid);
CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);

