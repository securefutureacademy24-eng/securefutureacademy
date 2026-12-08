CREATE TABLE IF NOT EXISTS sfa_portal_users (
  username TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('teacher','helper')),
  teacher_id TEXT REFERENCES sfa_teachers(id),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL CHECK(active IN (0,1))
);
CREATE UNIQUE INDEX IF NOT EXISTS sfa_portal_one_login_per_teacher ON sfa_portal_users(teacher_id) WHERE teacher_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sfa_portal_sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  auth_stamp TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sfa_portal_attempts (
  bucket_key TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

