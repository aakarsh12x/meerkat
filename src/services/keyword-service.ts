import type { Db, Id, KeywordField, KeywordRecord, KeywordRole } from "../types.js";
import type { EmbeddingProvider } from "../embeddings/provider.js";
import { normalize, toSql } from "../embeddings/formulation.js";
import {
  HNSW_KEYWORD_SIMILARITY_SQL,
  TRIGRAM_KEYWORD_SEARCH_SQL,
} from "../retrieval/hnsw-queries.js";

export interface KeywordMatch {
  id: Id;
  term: string;
  field: KeywordField;
  score: number;
}

export class KeywordService {
  constructor(private readonly provider: EmbeddingProvider) {}

  /**
   * Retrieves an existing keyword or generates and stores its embedding.
   */
  async ensureKeyword(
    db: Db,
    term: string,
    field: KeywordField,
  ): Promise<KeywordRecord> {
    const cleanTerm = term.trim().toLowerCase();

    // Check if keyword already exists
    const existing = await db.query<{
      id: Id;
      term: string;
      field: KeywordField;
      embedding: string;
      embed_model: string;
      person_count: number;
    }>(
      "SELECT id, term, field, embedding::text AS embedding, embed_model, person_count FROM keywords WHERE term = $1 AND field = $2",
      [cleanTerm, field],
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      return {
        id: row.id,
        term: row.term,
        field: row.field,
        embedding: Float32Array.from(JSON.parse(row.embedding) as number[]),
        embedModel: row.embed_model,
        personCount: row.person_count,
      };
    }

    // Generate new embedding using the configured provider
    const rawVec = await this.provider.embedText(cleanTerm);
    const normalized = normalize(rawVec);

    const inserted = await db.query<{ id: Id }>(
      `INSERT INTO keywords (term, field, embedding, embed_model, person_count)
       VALUES ($1, $2, $3::halfvec, $4, 0)
       ON CONFLICT (term, field) DO UPDATE SET term = EXCLUDED.term
       RETURNING id`,
      [cleanTerm, field, toSql(normalized), this.provider.modelName],
    );

    return {
      id: inserted.rows[0].id,
      term: cleanTerm,
      field,
      embedding: normalized,
      embedModel: this.provider.modelName,
      personCount: 0,
    };
  }

  /**
   * Fast HNSW semantic vector search to find conceptually related keywords.
   */
  async searchSemantic(
    db: Db,
    queryText: string,
    field?: KeywordField,
    limit = 5,
  ): Promise<KeywordMatch[]> {
    const queryVec = normalize(await this.provider.embedText(queryText));
    const result = await db.query<{ id: Id; term: string; field: KeywordField; similarity: number }>(
      HNSW_KEYWORD_SIMILARITY_SQL,
      [toSql(queryVec), field ?? null, limit],
    );

    return result.rows.map((r) => ({
      id: r.id,
      term: r.term,
      field: r.field,
      score: r.similarity,
    }));
  }

  /**
   * Trigram typo snapping: suggests exact or close typographic matches.
   */
  async searchTypo(
    db: Db,
    queryText: string,
    field?: KeywordField,
    limit = 5,
  ): Promise<KeywordMatch[]> {
    const clean = queryText.trim().toLowerCase();
    const result = await db.query<{ id: Id; term: string; field: KeywordField; sim: number }>(
      TRIGRAM_KEYWORD_SEARCH_SQL,
      [clean, field ?? null, limit],
    );

    return result.rows.map((r) => ({
      id: r.id,
      term: r.term,
      field: r.field,
      score: r.sim,
    }));
  }

  /**
   * Attaches a keyword to a person's profile with a role and weight.
   */
  async attachKeyword(
    db: Db,
    personId: Id,
    keywordId: Id,
    role: KeywordRole,
    weight = 1.0,
  ): Promise<void> {
    await db.query(
      `INSERT INTO person_keywords (person_id, keyword_id, role, weight)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (person_id, keyword_id, role) DO UPDATE SET weight = EXCLUDED.weight`,
      [personId, keywordId, role, weight],
    );
  }

  /**
   * Recomputes person_count for all keywords across the database.
   * Run during background maintenance (e.g., nightly).
   */
  async refreshKeywordCounts(db: Db): Promise<void> {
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
}

