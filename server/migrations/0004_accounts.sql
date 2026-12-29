CREATE TABLE accounts (
 username TEXT PRIMARY KEY,
 password_hash TEXT NOT NULL,
 owner_id TEXT NOT NULL UNIQUE,
 student_id TEXT NOT NULL UNIQUE REFERENCES students,
 created_at TEXT NOT NULL
);
CREATE TABLE auth_limits (bucket TEXT PRIMARY KEY, window_start REAL NOT NULL, attempts INTEGER NOT NULL);
