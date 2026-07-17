-- Initial schema (plan §13).
-- Buildings live in tiles; the DB holds overrides and community data.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE visitors (
  id            UUID PRIMARY KEY,
  display_name  TEXT,
  lang          TEXT DEFAULT 'ne',
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE building_overrides (
  building_id   TEXT PRIMARY KEY,
  paint         TEXT,
  floors        SMALLINT,
  ground        TEXT,          -- shutters | door | wall | gate
  sign_ne       TEXT,
  sign_en       TEXT,
  source        TEXT NOT NULL, -- survey | user_fix | manual
  updated_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE fixes (
  id            BIGSERIAL PRIMARY KEY,
  building_id   TEXT NOT NULL,
  visitor_id    UUID NOT NULL,
  field         TEXT NOT NULL,
  value         TEXT NOT NULL,
  photo_url     TEXT,
  status        TEXT DEFAULT 'pending', -- pending | approved | rejected
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE pins (
  id            BIGSERIAL PRIMARY KEY,
  visitor_id    UUID NOT NULL,
  geom          GEOGRAPHY(POINT) NOT NULL,
  building_id   TEXT,
  text          TEXT NOT NULL CHECK (char_length(text) <= 280),
  photo_url     TEXT,
  lang          TEXT,
  status        TEXT DEFAULT 'pending',
  created_at    TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX pins_geom_idx ON pins USING GIST (geom);

CREATE TABLE claims (
  building_id   TEXT PRIMARY KEY,
  visitor_id    UUID NOT NULL UNIQUE,  -- one claim per visitor
  display_name  TEXT,
  created_at    TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE residents (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  profile       JSONB,   -- personality, knowledge, schedule
  home_geom     GEOGRAPHY(POINT)
);

CREATE TABLE resident_memories (
  id            BIGSERIAL PRIMARY KEY,
  resident_id   TEXT REFERENCES residents(id),
  visitor_id    UUID,     -- null = shared city memory
  summary       TEXT NOT NULL,
  created_at    TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX resident_memories_lookup_idx ON resident_memories (resident_id, visitor_id, created_at DESC);
