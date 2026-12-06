/**
 * SQL queries for HNSW-accelerated vector retrieval and PostGIS spatial filtering.
 */

/**
 * Stage 1: Primary Candidate Retrieval Query.
 * Combines hard dealbreakers (age, gender, intent, age verification, location radius, safety exclusions)
 * with bidirectional cosine distance between profile vectors.
 */
export const STAGE_1_CANDIDATES_SQL = `
WITH me AS (SELECT * FROM people WHERE id = $1),
cand AS (
  SELECT b.id,
         COALESCE(b.self_vec <=> me.query_vec, 1) + COALESCE(me.self_vec <=> b.query_vec, 1) AS d
  FROM me JOIN people b ON b.id <> me.id
  WHERE b.is_active AND b.age_verified
    AND age(b.birthdate) >= interval '18 years'
    AND b.last_active_at > now() - make_interval(days => $3::int)
    -- Dealbreakers checked reciprocally in both directions
    AND b.gender = ANY (me.seeking_genders) AND me.gender = ANY (b.seeking_genders)
    AND extract(year FROM age(b.birthdate)) BETWEEN me.age_min AND me.age_max
    AND extract(year FROM age(me.birthdate)) BETWEEN b.age_min AND b.age_max
    AND b.intent = ANY (me.ok_intents) AND me.intent = ANY (b.ok_intents)
    -- PostGIS geospatial radius
    AND ST_DWithin(me.location, b.location, LEAST(me.max_km, b.max_km) * 1000.0)
    -- Safety & history exclusions
    AND NOT EXISTS (SELECT 1 FROM interactions i WHERE i.from_id = me.id AND i.to_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM interactions i WHERE i.from_id = b.id AND i.to_id = me.id
                    AND i.kind IN ('pass', 'block', 'report', 'unmatch'))
  ORDER BY d
  LIMIT $2
)
SELECT b.id,
       b.display_name,
       extract(year FROM age(b.birthdate))::int AS age,
       ST_Distance(me.location, b.location)::float8 AS distance_m,
       (extract(epoch FROM now() - b.last_active_at) / 86400)::float8 AS days_inactive,
       b.self_vec::text AS self_vec,
       EXISTS (SELECT 1 FROM interactions i
               WHERE i.from_id = b.id AND i.to_id = me.id AND i.kind = 'like') AS liked_you,
       (SELECT count(*) FROM interactions i
        WHERE i.to_id = b.id AND i.kind = 'like'
          AND NOT EXISTS (SELECT 1 FROM interactions r
                          WHERE r.from_id = b.id AND r.to_id = i.from_id))::int AS pending_likes
FROM cand c
JOIN people b ON b.id = c.id
CROSS JOIN me
ORDER BY c.d;
`;

/**
 * HNSW Vector Index Candidate Retrieval for large datasets.
 * Leverages index scan on self_vec <=> me.query_vec with iterative filtering.
 */
export const HNSW_ANN_CANDIDATES_SQL = `
WITH me AS (SELECT * FROM people WHERE id = $1)
SELECT b.id,
       b.display_name,
       extract(year FROM age(b.birthdate))::int AS age,
       ST_Distance(me.location, b.location)::float8 AS distance_m,
       (extract(epoch FROM now() - b.last_active_at) / 86400)::float8 AS days_inactive,
       b.self_vec::text AS self_vec,
       (b.self_vec <=> me.query_vec)::float8 AS query_distance,
       EXISTS (SELECT 1 FROM interactions i
               WHERE i.from_id = b.id AND i.to_id = me.id AND i.kind = 'like') AS liked_you,
       (SELECT count(*) FROM interactions i
        WHERE i.to_id = b.id AND i.kind = 'like'
          AND NOT EXISTS (SELECT 1 FROM interactions r
                          WHERE r.from_id = b.id AND r.to_id = i.from_id))::int AS pending_likes
FROM me, people b
WHERE b.id <> me.id
  AND b.is_active AND b.age_verified
  AND b.gender = ANY (me.seeking_genders) AND me.gender = ANY (b.seeking_genders)
  AND extract(year FROM age(b.birthdate)) BETWEEN me.age_min AND me.age_max
  AND extract(year FROM age(me.birthdate)) BETWEEN b.age_min AND b.age_max
  AND b.intent = ANY (me.ok_intents) AND me.intent = ANY (b.ok_intents)
  AND ST_DWithin(me.location, b.location, LEAST(me.max_km, b.max_km) * 1000.0)
  AND NOT EXISTS (SELECT 1 FROM interactions i WHERE i.from_id = me.id AND i.to_id = b.id)
  AND NOT EXISTS (SELECT 1 FROM interactions i WHERE i.from_id = b.id AND i.to_id = me.id
                  AND i.kind IN ('pass', 'block', 'report', 'unmatch'))
ORDER BY b.self_vec <=> me.query_vec
LIMIT $2;
`;

/**
 * HNSW Nearest Keywords Query.
 * Finds semantically related keywords using cosine distance on keywords.embedding.
 */
export const HNSW_KEYWORD_SIMILARITY_SQL = `
SELECT id, term, field, 
       (1.0 - (embedding <=> $1::halfvec))::float8 AS similarity
FROM keywords
WHERE ($2::text IS NULL OR field = $2::text)
ORDER BY embedding <=> $1::halfvec
LIMIT $3;
`;

/**
 * Trigram Fuzzy Matching Query for Typo Snapping.
 */
export const TRIGRAM_KEYWORD_SEARCH_SQL = `
SELECT id, term, field,
       similarity(term, $1)::float8 AS sim
FROM keywords
WHERE ($2::text IS NULL OR field = $2::text)
  AND term % $1
ORDER BY sim DESC
LIMIT $3;
`;

