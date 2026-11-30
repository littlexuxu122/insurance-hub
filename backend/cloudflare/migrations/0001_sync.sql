-- Authentication is deliberately separate from ciphertext storage.
PRAGMA foreign_keys = ON;
CREATE TABLE accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, credential TEXT NOT NULL, salt TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE sessions (digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE auth_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TABLE snapshots (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES accounts(id), salt TEXT NOT NULL, iv TEXT NOT NULL, size INTEGER NOT NULL CHECK(size BETWEEN 24 AND 91000000), parts INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX snapshots_user ON snapshots(user_id);
CREATE TABLE chunks (snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE, part INTEGER NOT NULL, cipher TEXT NOT NULL, PRIMARY KEY(snapshot_id,part));
CREATE TABLE vaults (user_id TEXT PRIMARY KEY REFERENCES accounts(id), version INTEGER NOT NULL DEFAULT 0, current_id TEXT REFERENCES snapshots(id), previous_id TEXT REFERENCES snapshots(id));
