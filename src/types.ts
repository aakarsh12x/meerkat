import type pg from "pg";

export type Id = string;
export type Db = pg.Pool | pg.PoolClient | pg.Client;

export type KeywordRole = "self" | "seeking";
export type KeywordField = "interest" | "lifestyle" | "values" | "trait";
export type InteractionKind = "like" | "pass" | "block" | "report" | "unmatch";

export interface FieldConfig {
  mode: "similar" | "complementary";
  weight: number;
}

export interface Config {
  candidatePool: number;        // Stage 1 size
  simFloor: number;             // Keyword similarity below this counts as zero
  shrinkK: number;              // Thin-profile shrinkage factor
  shrinkPrior: number;          // Baseline prior score for sparse profiles
  likedYouBoost: number;        // Added score if candidate already liked the user
  exposureAlpha: number;        // Strength of penalty for profiles with many pending likes
  recencyHalfLifeDays: number;  // Half-life in days for inactivity decay
  mmrLambda: number;            // 1 = pure score order, lower = more diversity
  activeWithinDays: number;     // Only include candidates active within N days
  explainMinSim: number;        // Minimum similarity threshold for match reasons
  maxReasons: number;           // Max explainability reasons returned per match
}

export interface Reason {
  yours: string;
  theirs: string;
  similarity: number;
}

export interface Match {
  personId: Id;
  displayName: string;
  age: number;
  distanceKm: number;
  score: number;
  likedYou: boolean;
  reasons: Reason[];
}

export interface PersonRecord {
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

export interface KeywordRecord {
  id: Id;
  term: string;
  field: KeywordField;
  embedding: Float32Array;
  embedModel: string;
  personCount: number;
}

export interface PersonKeywordRecord {
  personId: Id;
  keywordId: Id;
  role: KeywordRole;
  weight: number;
}

export interface InteractionRecord {
  fromId: Id;
  toId: Id;
  kind: InteractionKind;
  createdAt: Date;
}

