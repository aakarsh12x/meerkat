import { DEFAULT_CONFIG, FIELDS } from "../config.js";
import {
  dot,
  fromSql,
  normalize,
  toSql,
} from "../embeddings/formulation.js";
import { STAGE_1_CANDIDATES_SQL } from "../retrieval/hnsw-queries.js";
import {
  calculateExposurePenalty,
  calculateRecencyScore,
  directionalCoverage,
  extractReasons,
  harmonicMutualScore,
  type KeywordDatasetView,
} from "../scoring/keyword-scoring.js";
import { mmrRerank } from "../scoring/mmr.js";
import type { Config, Db, Id, Match } from "../types.js";

interface CandidateRow {
  id: Id;
  display_name: string;
  age: number;
  distance_m: number;
  days_inactive: number;
  self_vec: string | null;
  liked_you: boolean;
  pending_likes: number;
}

interface KeywordLink {
  person_id: Id;
  role: string;
  keyword_id: Id;
  weight: number;
}

interface KeywordEntity {
  id: Id;
  term: string;
  field: string;
  person_count: number;
  embedding: string;
}

export class KeywordDataContainer implements KeywordDatasetView {
  terms: string[] = [];
  idf: number[] = [];
  E: Float32Array[] = [];
  private sets = new Map<string, { idx: number[]; weights: number[] }>();
  private simCache = new Map<number, number>();

  static async load(db: Db, personIds: Id[]): Promise<KeywordDataContainer> {
    const kw = new KeywordDataContainer();

    const links = await db.query<KeywordLink>(
      "SELECT person_id, role, keyword_id, weight FROM person_keywords WHERE person_id = ANY($1::bigint[])",
      [personIds],
    );

    const kwIds = [...new Set(links.rows.map((r) => r.keyword_id))];
    if (kwIds.length === 0) return kw;

    const { rows: [{ n }] } = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM people WHERE is_active",
    );

    const keywords = await db.query<KeywordEntity>(
      "SELECT id, term, field, person_count, embedding::text AS embedding FROM keywords WHERE id = ANY($1::bigint[])",
      [kwIds],
    );

    const index = new Map<Id, number>();
    const fields: string[] = [];

    for (const k of keywords.rows) {
      index.set(k.id, kw.terms.length);
      kw.terms.push(k.term);
      fields.push(k.field);
      // Smoothed IDF
      kw.idf.push(Math.log((n + 1) / (k.person_count + 1)) + 1);
      kw.E.push(normalize(fromSql(k.embedding)));
    }

    for (const l of links.rows) {
      const i = index.get(l.keyword_id);
      if (i === undefined) continue;
      const key = `${l.person_id}|${l.role}|${fields[i]}`;
      const set = kw.sets.get(key) ?? { idx: [], weights: [] };
      set.idx.push(i);
      set.weights.push(l.weight);
      kw.sets.set(key, set);
    }

    return kw;
  }

  get dim(): number {
    return this.E[0]?.length ?? 0;
  }

  getKeywords(personId: Id, role: string, field: string) {
    return this.sets.get(`${personId}|${role}|${field}`);
  }

  getSimilarity(i: number, j: number): number {
    if (i === j) return 1.0;
    const key = i < j ? i * this.E.length + j : j * this.E.length + i;
    let s = this.simCache.get(key);
    if (s === undefined) {
      s = dot(this.E[i], this.E[j]);
      this.simCache.set(key, s);
    }
    return s;
  }
}

export class MatchingService {
  /**
   * Recomputes self_vec and query_vec for a profile based on its linked keywords.
   */
  async refreshProfileVectors(db: Db, personId: Id): Promise<void> {
    const kw = await KeywordDataContainer.load(db, [personId]);
    if (kw.dim === 0) return;

    const build = (roleFor: (mode: "similar" | "complementary") => string): Float32Array | null => {
      const total = new Float32Array(kw.dim);
      let count = 0;

      for (const [field, fc] of Object.entries(FIELDS)) {
        const s = kw.getKeywords(personId, roleFor(fc.mode), field);
        if (!s) continue;

        s.idx.forEach((i, k) => {
          const w = s.weights[k] * kw.idf[i] * fc.weight;
          for (let d = 0; d < kw.dim; d++) {
            total[d] += w * kw.E[i][d];
          }
          count++;
        });
      }

      return count > 0 && dot(total, total) > 0 ? normalize(total) : null;
    };

    const selfVec = build(() => "self");
    const queryVec = build((mode) => (mode === "similar" ? "self" : "seeking"));

    await db.query(
      "UPDATE people SET self_vec = $1::halfvec, query_vec = $2::halfvec WHERE id = $3",
      [toSql(selfVec), toSql(queryVec), personId],
    );
  }

  /**
   * Runs the 4-stage matching pipeline:
   * 1. Stage 1 (SQL): Dealbreakers, spatial filter, vector distance ranking
   * 2. Stage 2 (TS): Reciprocal keyword scoring & harmonic mean
   * 3. Stage 3 (TS): Market adjustments (exposure, recency, liked-you)
   * 4. Stage 4 (TS): Maximal Marginal Relevance (MMR) diversification
   */
  async getMatches(
    db: Db,
    personId: Id,
    limit = 20,
    cfg: Config = DEFAULT_CONFIG,
  ): Promise<Match[]> {
    // Check eligibility
    const me = await db.query<{ ok: boolean }>(
      "SELECT is_active AND age_verified AS ok FROM people WHERE id = $1",
      [personId],
    );
    if (!me.rows[0]?.ok) return [];

    // Stage 1: Candidate Pool Retrieval
    const { rows: cands } = await db.query<CandidateRow>(STAGE_1_CANDIDATES_SQL, [
      personId,
      cfg.candidatePool,
      cfg.activeWithinDays,
    ]);
    if (cands.length === 0) return [];

    // Load keyword datasets for user and candidate pool
    const kw = await KeywordDataContainer.load(db, [personId, ...cands.map((c) => c.id)]);

    const candVecs = cands.map((c) => (c.self_vec ? normalize(fromSql(c.self_vec)) : null));
    const dim = candVecs.find((v) => v)?.length ?? 1;

    const matches: Match[] = [];
    const scores: number[] = [];

    // Stage 2 & 3: Keyword scoring and adjustments
    for (const c of cands) {
      const ab = directionalCoverage(personId, c.id, kw, cfg); // How candidate covers user's preferences
      const ba = directionalCoverage(c.id, personId, kw, cfg); // How user covers candidate's preferences

      const mutualScore = harmonicMutualScore(ab.score, ba.score);
      const exposure = calculateExposurePenalty(c.pending_likes, cfg.exposureAlpha);
      const recency = calculateRecencyScore(c.days_inactive, cfg.recencyHalfLifeDays);

      const finalScore = mutualScore * exposure * recency + (c.liked_you ? cfg.likedYouBoost : 0);

      matches.push({
        personId: c.id,
        displayName: c.display_name,
        age: c.age,
        distanceKm: Math.max(1, Math.round(c.distance_m / 1000)),
        score: Math.round(finalScore * 10000) / 10000,
        likedYou: c.liked_you,
        reasons: extractReasons(ab.pairs, kw.terms, cfg),
      });

      scores.push(finalScore);
    }

    // Stage 4: MMR Diversification
    const fallbackVecs = candVecs.map((v) => v ?? new Float32Array(dim));
    const rerankedIndices = mmrRerank(scores, fallbackVecs, limit, cfg.mmrLambda);

    return rerankedIndices.map((i) => matches[i]);
  }
}

