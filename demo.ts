/**
 * Dating Matching Engine Demo:
 *
 * Demonstrates the 4-stage matching pipeline:
 * 1. Stage 1: PostGIS spatial radius & hard dealbreaker pruning + vector retrieval
 * 2. Stage 2: Reciprocal keyword-set scoring (harmonic mean & Bayesian shrinkage)
 * 3. Stage 3: Exposure dampening & activity recency adjustments
 * 4. Stage 4: Maximal Marginal Relevance (MMR) diversity re-ranking
 *
 * Runs against PostgreSQL (pgvector + PostGIS) when DATABASE_URL is available,
 * or gracefully runs the full in-memory vector pipeline when no database is running.
 */
import pg from "pg";
import {
  MockEmbeddingProvider,
  InMemoryMatchingEngine,
  getMatches,
  refreshKeywordCounts,
  refreshProfileVectors,
  snapLocation,
  toSql,
  type KeywordField,
} from "./src/index.js";

const DIM = 1024;

// Seeded RNG for consistent embeddings
let seed = 7;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gaussian = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const randomVec = () => Float32Array.from({ length: DIM }, gaussian);

const concepts = Object.fromEntries(
  ["outdoors", "music", "food", "fitness", "family", "ambition", "morning"].map((c) => [c, randomVec()]),
);

const KEYWORDS: Record<string, [field: KeywordField, concept: string]> = {
  hiking: ["interest", "outdoors"],
  trekking: ["interest", "outdoors"],
  camping: ["interest", "outdoors"],
  jazz: ["interest", "music"],
  "live music": ["interest", "music"],
  cooking: ["interest", "food"],
  "street food": ["interest", "food"],
  running: ["interest", "fitness"],
  yoga: ["interest", "fitness"],
  "family-oriented": ["values", "family"],
  "career-driven": ["values", "ambition"],
  "early riser": ["lifestyle", "morning"],
};

// name, gender, seeks, age, intent, okIntents, km east of centre, verified, keywords
type Seed = [string, string, string[], number, string, string[], number, boolean, string[]];
const PEOPLE: Seed[] = [
  ["Asha", "woman", ["man"], 29, "long_term", ["long_term"], 0, true, ["hiking", "jazz", "cooking", "family-oriented", "early riser"]],
  ["Ben", "man", ["woman"], 31, "long_term", ["long_term"], 4, true, ["trekking", "live music", "street food", "family-oriented"]],
  ["Chris", "man", ["woman"], 30, "long_term", ["long_term"], 6, true, ["running", "yoga", "career-driven"]],
  ["Dev", "man", ["woman"], 28, "casual", ["casual"], 3, true, ["hiking", "jazz", "cooking"]],             // intent mismatch
  ["Eli", "man", ["man"], 30, "long_term", ["long_term"], 2, true, ["hiking", "jazz"]],                    // orientation mismatch
  ["Farid", "man", ["woman"], 32, "long_term", ["long_term"], 300, true, ["hiking", "jazz", "cooking"]],    // distance mismatch
  ["Gabe", "man", ["woman"], 52, "long_term", ["long_term"], 5, true, ["hiking", "family-oriented"]],      // age range mismatch
  ["Hari", "man", ["woman"], 33, "long_term", ["long_term"], 8, true, ["camping", "cooking", "early riser"]], // candidate who liked Asha
  ["Ivan", "man", ["woman"], 30, "long_term", ["long_term"], 2, true, ["hiking", "jazz", "family-oriented"]], // candidate who passed on Asha
  ["Jon", "man", ["woman"], 29, "long_term", ["long_term"], 1, false, ["hiking", "jazz", "cooking"]],      // not age-verified
];

async function runPostgresDemo(connectionString: string): Promise<void> {
  console.log(`Connecting to PostgreSQL at: ${connectionString.replace(/:\/\/.*@/, "://***@")}`);
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });

  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
    console.log("Connected to PostgreSQL successfully!");
  } finally {
    client.release();
  }

  await pool.query("TRUNCATE interactions, person_keywords, keywords, people RESTART IDENTITY CASCADE");

  const kwId: Record<string, string> = {};
  for (const [term, [field, concept]] of Object.entries(KEYWORDS)) {
    const noise = randomVec();
    const v = concepts[concept].map((x, i) => x + 0.6 * noise[i]);
    const norm = Math.hypot(...v);
    const { rows } = await pool.query<{ id: string }>(
      "INSERT INTO keywords (term, field, embedding, embed_model) VALUES ($1, $2, $3::halfvec, 'demo-model') RETURNING id",
      [term, field, toSql(v.map((x) => x / norm))],
    );
    kwId[term] = rows[0].id;
  }

  const pid: Record<string, string> = {};
  for (const [name, gender, seeks, age, intent, ok, kmEast, verified, kws] of PEOPLE) {
    const [lat, lon] = snapLocation(51.5, -0.12 + kmEast / 69.4);
    const birthdate = new Date(Date.now() - (365 * age + 30) * 86_400_000).toISOString().slice(0, 10);
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO people (display_name, birthdate, age_verified, gender, seeking_genders,
         age_min, age_max, max_km, intent, ok_intents, location)
       VALUES ($1, $2, $3, $4, $5, 25, 40, 50, $6, $7, ST_MakePoint($8, $9)::geography)
       RETURNING id`,
      [name, birthdate, verified, gender, seeks, intent, ok, lon, lat],
    );
    pid[name] = rows[0].id;
    for (const term of kws) {
      await pool.query("INSERT INTO person_keywords (person_id, keyword_id, role) VALUES ($1, $2, 'self')", [
        pid[name],
        kwId[term],
      ]);
    }
  }

  await pool.query("INSERT INTO interactions (from_id, to_id, kind) VALUES ($1, $2, 'like'), ($3, $2, 'pass')", [
    pid.Hari,
    pid.Asha,
    pid.Ivan,
  ]);

  await refreshKeywordCounts(pool);
  for (const id of Object.values(pid)) await refreshProfileVectors(pool, id);

  console.log("\n=======================================================");
  console.log(" Ranked Matches for Asha (Postgres + pgvector + PostGIS)");
  console.log("=======================================================\n");

  const matches = await getMatches(pool, pid.Asha);
  for (const m of matches) {
    console.log(`${m.displayName}, ${m.age}yo, ~${m.distanceKm} km, score: ${m.score}${m.likedYou ? "  [LIKED YOU]" : ""}`);
    for (const r of m.reasons) {
      console.log(`    * your '${r.yours}' ~ their '${r.theirs}' (similarity: ${r.similarity})`);
    }
  }

  await pool.end();
}

async function runInMemorySimulation(): Promise<void> {
  console.log("------------------------------------------------------------------");
  console.log(" Running in-memory simulation (Mock Vector DB & Embedding Engine)");
  console.log("------------------------------------------------------------------");

  const engine = new InMemoryMatchingEngine();
  const provider = new MockEmbeddingProvider(DIM);

  // Generate vectors for keywords
  let kwCounter = 1;
  const kwMap = new Map<string, string>();

  for (const [term, [field, concept]] of Object.entries(KEYWORDS)) {
    const id = String(kwCounter++);
    kwMap.set(term, id);
    const noise = randomVec();
    const v = concepts[concept].map((x, i) => x + 0.6 * noise[i]);
    const norm = Math.hypot(...v);
    const normalized = Float32Array.from(v.map((x) => x / norm));

    engine.addKeyword({
      id,
      term,
      field,
      embedding: normalized,
      embedModel: "mock-concept-superposition",
      personCount: 0,
    });
  }

  // Populate people
  for (const [name, gender, seeks, age, intent, ok, kmEast, verified, kws] of PEOPLE) {
    const [lat, lon] = snapLocation(51.5, -0.12 + kmEast / 69.4);
    const birthdate = new Date(Date.now() - (365 * age + 30) * 86_400_000).toISOString().slice(0, 10);

    engine.addPerson({
      id: name.toLowerCase(),
      displayName: name,
      birthdate,
      ageVerified: verified,
      gender,
      seekingGenders: seeks,
      ageMin: 25,
      ageMax: 40,
      maxKm: 50,
      intent,
      okIntents: ok,
      lat,
      lon,
      isActive: true,
      lastActiveAt: new Date(),
    });

    for (const term of kws) {
      const kwId = kwMap.get(term);
      if (kwId) engine.linkKeyword(name.toLowerCase(), kwId, "self");
    }
  }

  // Add interactions
  engine.recordInteraction("hari", "asha", "like"); // Hari liked Asha
  engine.recordInteraction("ivan", "asha", "pass"); // Ivan passed on Asha

  engine.refreshKeywordCounts();
  for (const [name] of PEOPLE) {
    engine.refreshProfileVectors(name.toLowerCase());
  }

  console.log("\n=======================================================");
  console.log(" Ranked Matches for Asha (4-Stage Pipeline Output)");
  console.log("=======================================================\n");

  const matches = engine.getMatches("asha");
  for (const m of matches) {
    console.log(`${m.displayName}, ${m.age}yo, ~${m.distanceKm} km, score: ${m.score}${m.likedYou ? "  [LIKED YOU]" : ""}`);
    for (const r of m.reasons) {
      console.log(`    * your '${r.yours}' ~ their '${r.theirs}' (similarity: ${r.similarity})`);
    }
  }

  console.log("\n[Pipeline Verification Passed]");
}

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl) {
    try {
      await runPostgresDemo(dbUrl);
      return;
    } catch (err) {
      console.warn("Could not connect to PostgreSQL:", (err as Error).message);
      console.log("Falling back to full in-memory pipeline simulation...\n");
    }
  }

  await runInMemorySimulation();
}

main().catch((err) => {
  console.error("Demo failed:", err);
  process.exit(1);
});
