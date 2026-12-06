-- Dating Match Schema: PostgreSQL 16+, pgvector 0.7+ (for halfvec), PostGIS 3, pg_trgm.
-- Change 1024 dimension to match your chosen embedding model (e.g., 768 for Gemini, 1536/3072 for OpenAI).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- -----------------------------------------------------------------------------
-- People Profiles Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS people (
  id              bigserial PRIMARY KEY,
  display_name    text NOT NULL,
  birthdate       date NOT NULL,
  age_verified    boolean NOT NULL DEFAULT false,   -- set only after ID / age check
  gender          text NOT NULL,
  seeking_genders text[] NOT NULL,
  age_min         int NOT NULL CHECK (age_min >= 18),
  age_max         int NOT NULL CHECK (age_max >= age_min),
  max_km          int NOT NULL DEFAULT 50,
  intent          text NOT NULL,                    -- e.g. 'long_term', 'casual'
  ok_intents      text[] NOT NULL,                  -- intents this person is open to
  location        geography(Point, 4326) NOT NULL,  -- stored snapped to a fixed grid
  is_active       boolean NOT NULL DEFAULT true,
  last_active_at  timestamptz NOT NULL DEFAULT now(),
  self_vec        halfvec(1024),                    -- who I am (aggregate of self keywords)
  query_vec       halfvec(1024)                     -- what I match on (similar self + complementary seeking)
);

-- Geospatial index
CREATE INDEX IF NOT EXISTS idx_people_location_gist ON people USING gist (location);

-- HNSW Vector indexes for fast Approximate Nearest Neighbor (ANN) search
CREATE INDEX IF NOT EXISTS idx_people_self_vec_hnsw 
  ON people USING hnsw (self_vec halfvec_cosine_ops) 
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_people_query_vec_hnsw 
  ON people USING hnsw (query_vec halfvec_cosine_ops) 
  WITH (m = 16, ef_construction = 64);

-- Auxiliary filter indexes
CREATE INDEX IF NOT EXISTS idx_people_active_verified 
  ON people (is_active, age_verified, last_active_at);

-- -----------------------------------------------------------------------------
-- Keywords Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS keywords (
  id           bigserial PRIMARY KEY,
  term         text NOT NULL,
  field        text NOT NULL,                       -- 'interest', 'lifestyle', 'values', 'trait'
  embedding    halfvec(1024) NOT NULL,              -- unit-normalized vector
  embed_model  text NOT NULL,                       -- embedding model identifier
  person_count int NOT NULL DEFAULT 0,              -- tracked for IDF calculation
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (term, field)
);

-- HNSW index for semantic keyword suggestion & deduplication
CREATE INDEX IF NOT EXISTS idx_keywords_embedding_hnsw 
  ON keywords USING hnsw (embedding halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Trigram GIN index for typo correction and autocomplete
CREATE INDEX IF NOT EXISTS idx_keywords_term_trgm 
  ON keywords USING gin (term gin_trgm_ops);

-- -----------------------------------------------------------------------------
-- Person Keywords Junction
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS person_keywords (
  person_id  bigint NOT NULL REFERENCES people ON DELETE CASCADE,
  keyword_id bigint NOT NULL REFERENCES keywords ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('self', 'seeking')),
  weight     real NOT NULL DEFAULT 1.0,             -- emphasis multiplier (e.g. 1.0 = normal, 2.0 = strong)
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, keyword_id, role)
);

CREATE INDEX IF NOT EXISTS idx_person_keywords_keyword_id ON person_keywords (keyword_id);
CREATE INDEX IF NOT EXISTS idx_person_keywords_person_role ON person_keywords (person_id, role);

-- -----------------------------------------------------------------------------
-- User Interactions Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS interactions (
  from_id    bigint NOT NULL REFERENCES people ON DELETE CASCADE,
  to_id      bigint NOT NULL REFERENCES people ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('like', 'pass', 'block', 'report', 'unmatch')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (from_id, to_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_interactions_to_kind ON interactions (to_id, kind);
CREATE INDEX IF NOT EXISTS idx_interactions_from_to ON interactions (from_id, to_id);

