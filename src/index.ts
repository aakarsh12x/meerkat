// Configurations & Constants
export * from "./types.js";
export * from "./config.js";

// Embeddings & Math
export * from "./embeddings/formulation.js";
export * from "./embeddings/provider.js";

// Database & Retrieval Queries
export * from "./retrieval/hnsw-queries.js";

// Scoring & Diversity
export * from "./scoring/keyword-scoring.js";
export * from "./scoring/mmr.js";

// Services
export * from "./services/keyword-service.js";
export * from "./services/matching-service.js";

// In-Memory Testing & Simulation
export * from "./testing/in-memory-engine.js";

// Wave Matchmaking Engine Subsystem
export * as Wave from "./wave/index.js";
export * from "./wave/index.js";

// Global Convenience Instances
import { MatchingService } from "./services/matching-service.js";
import type { Db, Id, Config, Match } from "./types.js";
import { DEFAULT_CONFIG } from "./config.js";

const defaultMatchingService = new MatchingService();

export async function getMatches(
  db: Db,
  personId: Id,
  limit = 20,
  cfg: Config = DEFAULT_CONFIG,
): Promise<Match[]> {
  return defaultMatchingService.getMatches(db, personId, limit, cfg);
}

export async function refreshProfileVectors(db: Db, personId: Id): Promise<void> {
  return defaultMatchingService.refreshProfileVectors(db, personId);
}

export async function refreshKeywordCounts(db: Db): Promise<void> {
  await db.query(`
    UPDATE keywords k SET person_count = c.n
    FROM (
      SELECT k2.id, count(DISTINCT pk.person_id)::int AS n
      FROM keywords k2
      LEFT JOIN person_keywords pk ON pk.keyword_id = k2.id
      GROUP BY k2.id
    ) c
    WHERE c.id = k.id;
  `);
}
