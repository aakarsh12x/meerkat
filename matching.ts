/**
 * Ranked dating matches for one person.
 *
 * Backwards-compatible facade routing to the modular engine in src/.
 */
import type pg from "pg";
import { DEFAULT_CONFIG, FIELDS } from "./src/config.js";
import { snapLocation, toSql } from "./src/embeddings/formulation.js";
import { MatchingService } from "./src/services/matching-service.js";
import type { Config, Id, Match, Reason } from "./src/types.js";

export type { Config, Id, Match, Reason };
export { DEFAULT_CONFIG, FIELDS, snapLocation, toSql };

type Db = pg.Pool | pg.PoolClient | pg.Client;

const service = new MatchingService();

/**
 * Stage 1-4 Ranked Matching Pipeline.
 */
export async function getMatches(
  db: Db,
  personId: Id,
  limit = 20,
  cfg: Config = DEFAULT_CONFIG,
): Promise<Match[]> {
  return service.getMatches(db, personId, limit, cfg);
}

/**
 * Recompute self_vec and query_vec after someone edits their keywords.
 */
export async function refreshProfileVectors(db: Db, personId: Id): Promise<void> {
  return service.refreshProfileVectors(db, personId);
}

/**
 * Recompute person_count for IDF weighting.
 */
export async function refreshKeywordCounts(db: Db): Promise<void> {
  await db.query(`
    UPDATE keywords k SET person_count = c.n
    FROM (SELECT k2.id, count(DISTINCT pk.person_id)::int AS n
          FROM keywords k2 LEFT JOIN person_keywords pk ON pk.keyword_id = k2.id
          GROUP BY k2.id) c
    WHERE c.id = k.id`);
}
