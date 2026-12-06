import { DEFAULT_CONFIG } from "../config.js";
import {
  cosineSimilarity,
  dot,
  formulateProfileVectors,
  haversineDistanceKm,
  normalize,
} from "../embeddings/formulation.js";
import {
  calculateExposurePenalty,
  calculateRecencyScore,
  directionalCoverage,
  extractReasons,
  harmonicMutualScore,
  type KeywordDatasetView,
} from "../scoring/keyword-scoring.js";
import { mmrRerank } from "../scoring/mmr.js";
import type {
  Config,
  Id,
  InteractionKind,
  KeywordField,
  KeywordRole,
  Match,
  Reason,
} from "../types.js";

export interface MockPerson {
  id: Id;
  displayName: string;
  birthdate: string;
  ageVerified: boolean;
  gender: string;
  seekingGenders: string[];
  ageMin: number;
  ageMax: number;
  maxKm: number;
  intent: string;
  okIntents: string[];
  lat: number;
  lon: number;
  isActive: boolean;
  lastActiveAt: Date;
  selfVec?: Float32Array | null;
  queryVec?: Float32Array | null;
}

export interface MockKeyword {
  id: Id;
  term: string;
  field: KeywordField;
  embedding: Float32Array;
  embedModel: string;
  personCount: number;
}

export interface MockPersonKeyword {
  personId: Id;
  keywordId: Id;
  role: KeywordRole;
  weight: number;
}

export interface MockInteraction {
  fromId: Id;
  toId: Id;
  kind: InteractionKind;
  createdAt: Date;
}

export class InMemoryMatchingEngine {
  people = new Map<Id, MockPerson>();
  keywords = new Map<Id, MockKeyword>();
  personKeywords: MockPersonKeyword[] = [];
  interactions: MockInteraction[] = [];

  clear(): void {
    this.people.clear();
    this.keywords.clear();
    this.personKeywords = [];
    this.interactions = [];
  }

  addPerson(p: MockPerson): void {
    this.people.set(p.id, p);
  }

  addKeyword(k: MockKeyword): void {
    this.keywords.set(k.id, k);
  }

  linkKeyword(personId: Id, keywordId: Id, role: KeywordRole, weight = 1.0): void {
    this.personKeywords.push({ personId, keywordId, role, weight });
  }

  recordInteraction(fromId: Id, toId: Id, kind: InteractionKind): void {
    this.interactions.push({ fromId, toId, kind, createdAt: new Date() });
  }

  /**
   * Fast in-memory semantic vector search over keywords using cosine similarity.
   */
  async searchKeywordsSemantically(
    queryText: string,
    provider: { embedText(t: string): Promise<Float32Array> },
    field?: KeywordField,
    limit = 5,
  ): Promise<Array<{ id: Id; term: string; field: KeywordField; similarity: number }>> {
    const rawVec = await provider.embedText(queryText);
    const queryVec = normalize(rawVec);
    const results: Array<{ id: Id; term: string; field: KeywordField; similarity: number }> = [];

    for (const kw of this.keywords.values()) {
      if (field && kw.field !== field) continue;
      const sim = cosineSimilarity(queryVec, kw.embedding);
      results.push({
        id: kw.id,
        term: kw.term,
        field: kw.field,
        similarity: Math.round(sim * 1000) / 1000,
      });
    }

    results.sort((a, b) => b.similarity - a.similarity);
    return results.slice(0, limit);
  }

  refreshKeywordCounts(): void {
    const counts = new Map<Id, Set<Id>>();
    for (const pk of this.personKeywords) {
      if (!counts.has(pk.keywordId)) counts.set(pk.keywordId, new Set());
      counts.get(pk.keywordId)!.add(pk.personId);
    }
    for (const [kwId, kw] of this.keywords.entries()) {
      kw.personCount = counts.get(kwId)?.size ?? 0;
    }
  }

  refreshProfileVectors(personId: Id): void {
    const person = this.people.get(personId);
    if (!person) return;

    const totalProfiles = this.people.size;
    const links = this.personKeywords.filter((pk) => pk.personId === personId);

    const keywordEntries = links
      .map((pk) => {
        const kw = this.keywords.get(pk.keywordId);
        if (!kw) return null;
        const idf = Math.log((totalProfiles + 1) / (kw.personCount + 1)) + 1;
        return {
          term: kw.term,
          field: kw.field,
          role: pk.role,
          weight: pk.weight,
          embedding: kw.embedding,
          idf,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    const { selfVec, queryVec } = formulateProfileVectors(keywordEntries);
    person.selfVec = selfVec;
    person.queryVec = queryVec;
  }

  getAge(birthdateStr: string): number {
    const b = new Date(birthdateStr);
    const now = new Date();
    let age = now.getFullYear() - b.getFullYear();
    const m = now.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
    return age;
  }

  getMatches(personId: Id, limit = 20, cfg: Config = DEFAULT_CONFIG): Match[] {
    const me = this.people.get(personId);
    if (!me || !me.isActive || !me.ageVerified) return [];

    const myAge = this.getAge(me.birthdate);
    const now = Date.now();

    // Stage 1: Candidate filtering & vector pre-ranking
    const candidates: Array<{
      person: MockPerson;
      age: number;
      distanceKm: number;
      daysInactive: number;
      likedYou: boolean;
      pendingLikes: number;
      vectorDistance: number;
    }> = [];

    for (const [id, c] of this.people.entries()) {
      if (id === personId) continue;
      if (!c.isActive || !c.ageVerified) continue;

      const cAge = this.getAge(c.birthdate);
      if (cAge < 18) continue;

      // Reciprocal dealbreakers:
      // Gender & orientation
      if (!me.seekingGenders.includes(c.gender) || !c.seekingGenders.includes(me.gender)) continue;

      // Age range
      if (cAge < me.ageMin || cAge > me.ageMax) continue;
      if (myAge < c.ageMin || myAge > c.ageMax) continue;

      // Relationship intent
      if (!me.okIntents.includes(c.intent) || !c.okIntents.includes(me.intent)) continue;

      // Distance
      const dist = haversineDistanceKm(me.lat, me.lon, c.lat, c.lon);
      if (dist > Math.min(me.maxKm, c.maxKm)) continue;

      // Active recently
      const daysInactive = Math.max(0, (now - c.lastActiveAt.getTime()) / 86_400_000);
      if (daysInactive > cfg.activeWithinDays) continue;

      // Safety exclusions: did I interact, or did they pass/block/report/unmatch?
      const actedByMe = this.interactions.some((i) => i.fromId === personId && i.toId === id);
      if (actedByMe) continue;

      const negativeByThem = this.interactions.some(
        (i) => i.fromId === id && i.toId === personId && ["pass", "block", "report", "unmatch"].includes(i.kind),
      );
      if (negativeByThem) continue;

      const likedYou = this.interactions.some(
        (i) => i.fromId === id && i.toId === personId && i.kind === "like",
      );

      // Pending likes for exposure penalty
      const pendingLikes = this.interactions.filter(
        (i) =>
          i.toId === id &&
          i.kind === "like" &&
          !this.interactions.some((r) => r.fromId === id && r.toId === i.fromId),
      ).length;

      // Vector distance
      let distAB = 1.0;
      let distBA = 1.0;
      if (me.queryVec && c.selfVec) {
        distAB = 1.0 - cosineSimilarity(c.selfVec, me.queryVec);
      }
      if (c.queryVec && me.selfVec) {
        distBA = 1.0 - cosineSimilarity(me.selfVec, c.queryVec);
      }
      const vectorDistance = distAB + distBA;

      candidates.push({
        person: c,
        age: cAge,
        distanceKm: Math.max(1, Math.round(dist)),
        daysInactive,
        likedYou,
        pendingLikes,
        vectorDistance,
      });
    }

    // Sort by initial vector distance and trim to candidate pool
    candidates.sort((a, b) => a.vectorDistance - b.vectorDistance);
    const pool = candidates.slice(0, cfg.candidatePool);
    if (pool.length === 0) return [];

    // Stage 2: Build Keyword Dataset View
    const totalProfiles = this.people.size;
    const allPersonIds = new Set([personId, ...pool.map((p) => p.person.id)]);
    const relevantLinks = this.personKeywords.filter((pk) => allPersonIds.has(pk.personId));
    const relevantKwIds = [...new Set(relevantLinks.map((pk) => pk.keywordId))];

    const terms: string[] = [];
    const idf: number[] = [];
    const E: Float32Array[] = [];
    const kwIdToIndex = new Map<Id, number>();

    for (const kwId of relevantKwIds) {
      const kw = this.keywords.get(kwId);
      if (!kw) continue;
      kwIdToIndex.set(kwId, terms.length);
      terms.push(kw.term);
      idf.push(Math.log((totalProfiles + 1) / (kw.personCount + 1)) + 1);
      E.push(normalize(kw.embedding));
    }

    const sets = new Map<string, { idx: number[]; weights: number[] }>();
    for (const link of relevantLinks) {
      const kw = this.keywords.get(link.keywordId);
      const idx = kwIdToIndex.get(link.keywordId);
      if (!kw || idx === undefined) continue;

      const key = `${link.personId}|${link.role}|${kw.field}`;
      const s = sets.get(key) ?? { idx: [], weights: [] };
      s.idx.push(idx);
      s.weights.push(link.weight);
      sets.set(key, s);
    }

    const kwData: KeywordDatasetView = {
      terms,
      idf,
      getSimilarity(i: number, j: number) {
        if (i === j) return 1.0;
        return dot(E[i], E[j]);
      },
      getKeywords(pId: Id, role: string, field: string) {
        return sets.get(`${pId}|${role}|${field}`);
      },
    };

    // Stage 3: Scoring & adjustments
    const matches: Match[] = [];
    const scores: number[] = [];
    const vecs: Float32Array[] = [];
    const dim = E[0]?.length ?? 1024;

    for (const c of pool) {
      const ab = directionalCoverage(personId, c.person.id, kwData, cfg);
      const ba = directionalCoverage(c.person.id, personId, kwData, cfg);

      const mutualScore = harmonicMutualScore(ab.score, ba.score);
      const exposure = calculateExposurePenalty(c.pendingLikes, cfg.exposureAlpha);
      const recency = calculateRecencyScore(c.daysInactive, cfg.recencyHalfLifeDays);

      const finalScore = mutualScore * exposure * recency + (c.likedYou ? cfg.likedYouBoost : 0);

      matches.push({
        personId: c.person.id,
        displayName: c.person.displayName,
        age: c.age,
        distanceKm: c.distanceKm,
        score: Math.round(finalScore * 10000) / 10000,
        likedYou: c.likedYou,
        reasons: extractReasons(ab.pairs, terms, cfg),
      });

      scores.push(finalScore);
      vecs.push(c.person.selfVec ?? new Float32Array(dim));
    }

    // Stage 4: MMR Diversification
    const rerankedIndices = mmrRerank(scores, vecs, limit, cfg.mmrLambda);
    return rerankedIndices.map((i) => matches[i]);
  }
}

