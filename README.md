# meerkat

A TypeScript dating and matchmaking engine featuring a **4-stage vector & geospatial ranking pipeline** (PostgreSQL + `pgvector` + PostGIS, with an in-memory simulation engine) and the **Wave** longitudinal matchmaking subsystem.

## Overview

`meerkat` (`matching-ts`) models two complementary layers of matchmaking:

1. **4-Stage Ranked Matching Pipeline** (`src/services/`, `src/retrieval/`, `src/scoring/`, `src/embeddings/`):
   - **Stage 1 — Candidate Retrieval & Hard Dealbreakers**: Filters active, age-verified profiles using mutual age, gender, intent, and interaction exclusions alongside PostGIS `ST_DWithin` spatial filtering (with grid-snapped coordinates to prevent trilateration) and `pgvector` `halfvec` HNSW cosine search (`self_vec` vs. `query_vec`).
   - **Stage 2 — Reciprocal Keyword-Set Scoring**: Computes directional IDF-weighted keyword similarity across `interest`, `lifestyle`, `values`, and `trait` fields (`similar` vs. `complementary` modes), combines directions with a harmonic mean, applies Bayesian shrinkage for sparse profiles, and extracts human-readable match reasons.
   - **Stage 3 — Exposure & Recency Adjustments**: Applies a `likedYouBoost`, dampens over-exposed accounts based on pending likes (`exposureAlpha`), and decays inactive profiles (`recencyHalfLifeDays`).
   - **Stage 4 — Diversity Re-ranking**: Re-ranks candidates using Maximal Marginal Relevance (`mmrLambda`) to prevent homogeneous clusters at the top of results.

2. **Wave Matchmaking Engine** (`src/wave/`):
   - **37-Dimension Compatibility Model** (`dimensions.ts`): Covers factual, situational, life-goal, values, core, and lifestyle dimensions, including required (`R`), opt-in sensitive (`S`), observed (`O`), and normalized (`N`) attributes.
   - **Kalman-Filtered Persona State** (`persona.ts`): Tracks per-dimension trait beliefs, variances, outlier damping, and time-based inactivity drift (`CLASS_DRIFT_Q`).
   - **Preference Learning** (`preferences.ts`): Updates revealed targets/tolerances and adapts dimension importance weights via online logistic regression regularized toward stated priorities.
   - **Pair Scoring & Psychological Rules** (`scoring.ts`): Enforces hard/soft dealbreakers, sensitive-dimension opt-ins, coverage thresholds, mutual harmonic scoring, and bounded pair-rule adjustments.
   - **Weekly Market Clearing** (`allocation.ts`): Runs capacity-constrained Deferred Acceptance (Gale-Shapley) allocation with waiting-time fairness boosts and unanswered-introduction guards.
   - **Safety Review, Pitching & Conversation Planning** (`review-pitch.ts`, `planner.ts`, `analyzer.ts`, `feedback.ts`): Enforces safety/hostility vetoes, generates spoken-style match pitches from approved facts, and prioritizes conversational topics for unknown required dimensions.

## Project Structure

```text
.
├── matching.ts                   # Backwards-compatible top-level facade
├── demo.ts                       # End-to-end 4-stage pipeline demo (Postgres or in-memory)
├── schema.sql                    # PostgreSQL + pgvector + PostGIS + pg_trgm schema
├── src/
│   ├── index.ts                  # Package entrypoint & public exports
│   ├── config.ts                 # Field weights/modes (FIELDS) & DEFAULT_CONFIG
│   ├── types.ts                  # Core domain & pipeline interfaces
│   ├── db/schema.sql             # Database DDL (people, keywords, person_keywords, interactions)
│   ├── embeddings/
│   │   ├── formulation.ts        # Vector math, unit normalization, grid snapping, SQL formatting
│   │   └── provider.ts           # Embedding provider abstraction & MockEmbeddingProvider
│   ├── retrieval/
│   │   └── hnsw-queries.ts       # Stage 1 SQL query with PostGIS + HNSW retrieval
│   ├── scoring/
│   │   ├── keyword-scoring.ts    # Directional coverage, harmonic mean, shrinkage, exposure, recency
│   │   └── mmr.ts                # Maximal Marginal Relevance re-ranking
│   ├── services/
│   │   ├── keyword-service.ts    # Keyword insertion, deduplication & trigram/semantic suggestions
│   │   └── matching-service.ts   # MatchingService orchestrating Stages 1–4
│   ├── testing/
│   │   └── in-memory-engine.ts   # InMemoryMatchingEngine for zero-DB testing & simulation
│   └── wave/                     # Wave 37-dimension matchmaking engine
└── tests/
    ├── matching.test.ts          # Vector math, scoring, MMR & pipeline tests
    ├── wave.test.ts              # Wave subsystem unit tests
    └── scenarios/                # Scale, Kalman dynamics, benchmarks, safety & edge-case tests
```

## Getting Started

### Prerequisites

- **Node.js** (ES2022+)
- **pnpm**
- **PostgreSQL 16+** with `vector` (`pgvector` 0.7+ for `halfvec`), `postgis`, and `pg_trgm` *(optional — tests and `demo.ts` run in-memory without a database)*

### Installation

```bash
pnpm install
```

### Database Setup (Optional)

Apply the schema to your PostgreSQL database:

```bash
psql "$DATABASE_URL" -f src/db/schema.sql
```

> Note: The schema defaults to 1024-dimensional `halfvec(1024)` embeddings. Adjust the dimension in `src/db/schema.sql` if using a different embedding model.

### Scripts

| Command | Description |
| --- | --- |
| `pnpm typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `pnpm build` | Compile TypeScript and declarations to `dist/` |
| `pnpm test` | Run all unit and scenario tests (`tsx --test tests/**/*.test.ts`) |
| `pnpm demo` | Run the 4-stage pipeline demo (uses `DATABASE_URL` if set, otherwise `InMemoryMatchingEngine`) |

## Testing

The test suite includes 45 tests across 16 suites covering vector math, HNSW/in-memory retrieval, MMR diversity, Kalman filter convergence and drift, online preference learning, Gale-Shapley allocation invariants, safety vetoes, and micro-benchmarks:

```bash
pnpm test
```

## License

ISC
