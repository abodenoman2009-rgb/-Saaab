-- Rafiq AI — Portable PostgreSQL Schema Migration (001_initial_schema.sql)
-- For self-hosted Railway / Render PostgreSQL deployments.
-- Note: The live AI Studio deployment persists actively in Firebase Firestore (see firebase-blueprint.json & firestore.rules).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_uid TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash TEXT,
  display_name VARCHAR(120) NOT NULL DEFAULT '',
  preferred_name VARCHAR(80) NOT NULL DEFAULT '',
  theme VARCHAR(16) NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  ui_language VARCHAR(8) NOT NULL DEFAULT 'ar' CHECK (ui_language IN ('ar', 'en')),
  role VARCHAR(24) NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  voice_id VARCHAR(80) NOT NULL DEFAULT 'Charon',
  voice_provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
  speech_rate NUMERIC(3, 2) NOT NULL DEFAULT 1.00 CHECK (speech_rate BETWEEN 0.70 AND 1.50),
  volume NUMERIC(3, 2) NOT NULL DEFAULT 0.92 CHECK (volume BETWEEN 0.00 AND 1.00),
  language_mode VARCHAR(8) NOT NULL DEFAULT 'auto' CHECK (language_mode IN ('auto', 'ar', 'en')),
  arabic_dialect VARCHAR(24) NOT NULL DEFAULT 'ar-MSA',
  tone_style VARCHAR(24) NOT NULL DEFAULT 'balanced',
  thinking_mode VARCHAR(16) NOT NULL DEFAULT 'fast',
  continuous_voice BOOLEAN NOT NULL DEFAULT TRUE,
  interruptible BOOLEAN NOT NULL DEFAULT TRUE,
  auto_speak_replies BOOLEAN NOT NULL DEFAULT FALSE,
  memory_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  noise_suppression BOOLEAN NOT NULL DEFAULT TRUE,
  save_audio_consent BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  last_message_preview VARCHAR(280) NOT NULL DEFAULT '',
  last_mode VARCHAR(12) NOT NULL DEFAULT 'text' CHECK (last_mode IN ('text', 'voice', 'mixed')),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conversations_user_updated ON conversations(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  mode VARCHAR(12) NOT NULL DEFAULT 'text' CHECK (mode IN ('text', 'voice')),
  language VARCHAR(24) NOT NULL DEFAULT 'ar',
  voice_id VARCHAR(80),
  token_count INTEGER NOT NULL DEFAULT 0 CHECK (token_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_created ON messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id);

CREATE TABLE IF NOT EXISTS voice_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  voice_id VARCHAR(80) NOT NULL,
  provider VARCHAR(32) NOT NULL DEFAULT 'gemini-live',
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  duration_sec INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  interruptions_count INTEGER NOT NULL DEFAULT 0 CHECK (interruptions_count >= 0),
  turn_count INTEGER NOT NULL DEFAULT 0 CHECK (turn_count >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_voice_sessions_user ON voice_sessions(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL CHECK (category IN ('identity', 'preference', 'goal', 'project', 'fact')),
  content VARCHAR(600) NOT NULL,
  source VARCHAR(24) NOT NULL DEFAULT 'manual',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_memories_user_updated ON memories(user_id, pinned DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS api_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('chat', 'tts', 'stt', 'live', 'memory')),
  model VARCHAR(80) NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  audio_seconds INTEGER NOT NULL DEFAULT 0,
  tts_chars INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_usage_user_created ON api_usage(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT,
  device_label VARCHAR(120) NOT NULL,
  platform VARCHAR(60) NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  plan VARCHAR(32) NOT NULL DEFAULT 'personal',
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  current_period_end TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
