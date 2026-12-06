import assert from "node:assert/strict";
import { test, describe } from "node:test";
import {
  cosineSimilarity,
  dot,
  formulateProfileVectors,
  haversineDistanceKm,
  norm,
  normalize,
  snapLocation,
} from "../src/embeddings/formulation.js";
import { MockEmbeddingProvider } from "../src/embeddings/provider.js";
import {
  calculateExposurePenalty,
  calculateRecencyScore,
  directionalCoverage,
  harmonicMutualScore,
} from "../src/scoring/keyword-scoring.js";
import { mmrRerank } from "../src/scoring/mmr.js";
import { InMemoryMatchingEngine, type MockPerson } from "../src/testing/in-memory-engine.js";
import { DEFAULT_CONFIG } from "../src/config.js";

describe("Vector Math & Spatial Utilities", () => {
  test("unit normalization ensures norm is 1", () => {
    const raw = Float32Array.from([3, 4, 0]);
    assert.equal(norm(raw), 5);
    const normalized = normalize(raw);
    assert.ok(Math.abs(norm(normalized) - 1) < 1e-6);
    assert.ok(Math.abs(normalized[0] - 0.6) < 1e-6);
    assert.ok(Math.abs(normalized[1] - 0.8) < 1e-6);
  });

  test("cosine similarity of orthogonal and identical vectors", () => {
    const v1 = normalize(Float32Array.from([1, 0, 0]));
    const v2 = normalize(Float32Array.from([0, 1, 0]));
    const v3 = normalize(Float32Array.from([1, 0, 0]));

    assert.equal(Math.round(cosineSimilarity(v1, v2) * 100) / 100, 0);
    assert.equal(Math.round(cosineSimilarity(v1, v3) * 100) / 100, 1);
  });

  test("grid snapping defeats trilateration", () => {
    const [snappedLat, snappedLon] = snapLocation(51.507351, -0.127758, 0.01);
    assert.equal(snappedLat, 51.51);
    assert.equal(snappedLon, -0.13);
  });

  test("haversine distance calculates accurate km", () => {
    // London (51.5074, -0.1278) to Paris (48.8566, 2.3522) ~ 343 km
    const dist = haversineDistanceKm(51.5074, -0.1278, 48.8566, 2.3522);
    assert.ok(dist > 330 && dist < 360, `Distance was ${dist}`);
  });
});

describe("Embedding Formulation", () => {
  test("profile vectors separate self vs query based on field modes", () => {
    const dim = 4;
    const vMusic = normalize(Float32Array.from([1, 0, 0, 0]));
    const vOutgoing = normalize(Float32Array.from([0, 1, 0, 0]));

    const keywords = [
      {
        term: "indie-rock",
        field: "interest" as const, // similar mode
        role: "self" as const,
        weight: 1.0,
        embedding: vMusic,
        idf: 1.5,
      },
      {
        term: "extroverted",
        field: "trait" as const, // complementary mode
        role: "seeking" as const, // user seeks an extrovert
        weight: 1.0,
        embedding: vOutgoing,
        idf: 1.5,
      },
    ];

    const { selfVec, queryVec } = formulateProfileVectors(keywords, dim);

    assert.ok(selfVec !== null);
    assert.ok(queryVec !== null);

    // self_vec should reflect indie-rock (component 0)
    assert.ok(selfVec![0] > 0.99);
    assert.equal(selfVec![1], 0);

    // query_vec should include both similar self (indie-rock) and complementary seeking (extroverted)
    assert.ok(queryVec![0] > 0);
    assert.ok(queryVec![1] > 0);
  });
});

describe("Scoring & Diversity Adjustments", () => {
  test("harmonic mean heavily penalizes one-sided compatibility", () => {
    const balanced = harmonicMutualScore(0.8, 0.8);
    assert.ok(Math.abs(balanced - 0.8) < 1e-6);

    const oneSided = harmonicMutualScore(0.9, 0.1);
    // Harmonic mean of 0.9 and 0.1 = (2 * 0.9 * 0.1) / (1.0) = 0.18
    assert.equal(Math.round(oneSided * 100) / 100, 0.18);
  });

  test("exposure penalty dampens accounts with huge pending likes", () => {
    const pen0 = calculateExposurePenalty(0, 0.15);
    const pen100 = calculateExposurePenalty(100, 0.15);
    const pen1000 = calculateExposurePenalty(1000, 0.15);

    assert.equal(pen0, 1.0);
    assert.ok(pen100 < 0.6);
    assert.ok(pen1000 < pen100);
  });

  test("recency score decays for inactive profiles", () => {
    const active = calculateRecencyScore(0, 14);
    const inactive14d = calculateRecencyScore(14, 14);
    const inactive60d = calculateRecencyScore(60, 14);

    assert.equal(active, 1.0);
    assert.equal(Math.round(inactive14d * 100) / 100, 0.9);
    assert.ok(inactive60d < 0.85);
  });

  test("MMR re-ranks to prevent duplicate profile clusters", () => {
    const vecA = normalize(Float32Array.from([1, 0, 0]));
    const vecB = normalize(Float32Array.from([0.99, 0.01, 0])); // almost identical to A
    const vecC = normalize(Float32Array.from([0, 1, 0]));       // diverse from A

    const scores = [0.95, 0.94, 0.88];
    const vectors = [vecA, vecB, vecC];

    // With lambda = 0.5 (heavy diversity preference), C should beat B for 2nd spot
    const reranked = mmrRerank(scores, vectors, 3, 0.5);
    assert.equal(reranked[0], 0); // Candidate A is best score
    assert.equal(reranked[1], 2); // Candidate C chosen over B because B is redundant with A
    assert.equal(reranked[2], 1);
  });
});

describe("End-to-End Matching Engine Pipeline", async () => {
  const provider = new MockEmbeddingProvider(128);
  const engine = new InMemoryMatchingEngine();

  // Create keywords
  const kwHiking = { id: "1", term: "hiking", field: "interest" as const, embedding: await provider.embedText("hiking"), embedModel: "mock", personCount: 1 };
  const kwTrekking = { id: "2", term: "trekking", field: "interest" as const, embedding: await provider.embedText("hiking"), embedModel: "mock", personCount: 1 };
  const kwJazz = { id: "3", term: "jazz", field: "interest" as const, embedding: await provider.embedText("jazz"), embedModel: "mock", personCount: 1 };
  const kwCooking = { id: "4", term: "cooking", field: "interest" as const, embedding: await provider.embedText("cooking"), embedModel: "mock", personCount: 1 };

  engine.addKeyword(kwHiking);
  engine.addKeyword(kwTrekking);
  engine.addKeyword(kwJazz);
  engine.addKeyword(kwCooking);

  // Target user: Asha (Woman, seeks Men 25-35, long_term, location 0,0)
  const asha: MockPerson = {
    id: "asha",
    displayName: "Asha",
    birthdate: "1997-01-01", // ~29 years old
    ageVerified: true,
    gender: "woman",
    seekingGenders: ["man"],
    ageMin: 25,
    ageMax: 35,
    maxKm: 50,
    intent: "long_term",
    okIntents: ["long_term"],
    lat: 51.5,
    lon: -0.12,
    isActive: true,
    lastActiveAt: new Date(),
  };

  // Valid Match: Ben (Man, 31, long_term, 5km away, likes trekking & cooking)
  const ben: MockPerson = {
    id: "ben",
    displayName: "Ben",
    birthdate: "1995-01-01",
    ageVerified: true,
    gender: "man",
    seekingGenders: ["woman"],
    ageMin: 25,
    ageMax: 35,
    maxKm: 50,
    intent: "long_term",
    okIntents: ["long_term"],
    lat: 51.52,
    lon: -0.12,
    isActive: true,
    lastActiveAt: new Date(),
  };

  // Dealbreaker 1: Dev (Intent mismatch: casual)
  const dev: MockPerson = {
    ...ben,
    id: "dev",
    displayName: "Dev",
    intent: "casual",
    okIntents: ["casual"],
  };

  // Dealbreaker 2: Farid (Too far: 400km away)
  const farid: MockPerson = {
    ...ben,
    id: "farid",
    displayName: "Farid",
    lat: 54.5,
  };

  // Dealbreaker 3: Ivan (Blocked Asha)
  const ivan: MockPerson = {
    ...ben,
    id: "ivan",
    displayName: "Ivan",
  };

  // Candidate who liked Asha: Hari
  const hari: MockPerson = {
    ...ben,
    id: "hari",
    displayName: "Hari",
  };

  engine.addPerson(asha);
  engine.addPerson(ben);
  engine.addPerson(dev);
  engine.addPerson(farid);
  engine.addPerson(ivan);
  engine.addPerson(hari);

  engine.linkKeyword("asha", "1", "self"); // hiking
  engine.linkKeyword("asha", "3", "self"); // jazz
  engine.linkKeyword("asha", "4", "self"); // cooking

  engine.linkKeyword("ben", "2", "self");  // trekking
  engine.linkKeyword("ben", "4", "self");  // cooking

  engine.linkKeyword("hari", "1", "self"); // hiking
  engine.linkKeyword("hari", "4", "self"); // cooking

  // Interactions
  engine.recordInteraction("hari", "asha", "like"); // Hari liked Asha
  engine.recordInteraction("ivan", "asha", "block"); // Ivan blocked Asha

  engine.refreshKeywordCounts();
  engine.refreshProfileVectors("asha");
  engine.refreshProfileVectors("ben");
  engine.refreshProfileVectors("dev");
  engine.refreshProfileVectors("farid");
  engine.refreshProfileVectors("ivan");
  engine.refreshProfileVectors("hari");

  test("runs full matching pipeline and correctly enforces dealbreakers", () => {
    const matches = engine.getMatches("asha", 10);

    const matchIds = matches.map((m) => m.personId);

    // Ben and Hari should match
    assert.ok(matchIds.includes("ben"), "Ben should be matched");
    assert.ok(matchIds.includes("hari"), "Hari should be matched");

    // Dealbreakers should be excluded
    assert.ok(!matchIds.includes("dev"), "Dev should be excluded (intent dealbreaker)");
    assert.ok(!matchIds.includes("farid"), "Farid should be excluded (distance dealbreaker)");
    assert.ok(!matchIds.includes("ivan"), "Ivan should be excluded (block interaction)");

    // Hari liked Asha -> should have likedYou = true
    const hariMatch = matches.find((m) => m.personId === "hari");
    assert.ok(hariMatch?.likedYou);

    // Reasons should be populated
    assert.ok(matches[0].reasons.length > 0, "Top match should have explainability reasons");
  });

  test("performs semantic vector search over keywords", async () => {
    // Search for "hiking" -> should find "hiking" with ~1.0 similarity and "trekking" with high similarity
    const semanticResults = await engine.searchKeywordsSemantically("hiking", provider, "interest", 3);
    assert.ok(semanticResults.length > 0);
    assert.equal(semanticResults[0].term, "hiking");
    assert.ok(semanticResults[0].similarity >= 0.99);
  });
});
