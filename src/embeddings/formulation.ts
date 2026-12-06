import { FIELDS } from "../config.js";
import type { KeywordField, KeywordRole } from "../types.js";

// --------------------------------------------------------------------------- Vector Math

export function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export function norm(v: Float32Array): number {
  return Math.sqrt(dot(v, v));
}

export function normalize(v: Float32Array): Float32Array {
  const n = norm(v);
  if (n === 0) return new Float32Array(v.length);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) return 0;
  return dot(a, b) / (na * nb);
}

/** Formats Float32Array to pgvector text syntax: "[0.1,0.2,...]" */
export function toSql(v: Float32Array | null | undefined): string | null {
  if (!v || v.length === 0) return null;
  return `[${Array.from(v).join(",")}]`;
}

/** Parses pgvector text string "[0.1,0.2,...]" to Float32Array */
export function fromSql(s: string): Float32Array {
  const parsed = JSON.parse(s) as number[];
  return Float32Array.from(parsed);
}

// --------------------------------------------------------------------------- Spatial Utilities

/**
 * Snaps coordinates to a fixed grid cell (~1.1 km at 0.01 deg) before database insertion.
 * A fixed grid defeats trilateration attacks, preserving privacy.
 */
export function snapLocation(lat: number, lon: number, cellDeg = 0.01): [number, number] {
  const snap = (x: number) => Number((Math.round(x / cellDeg) * cellDeg).toFixed(6));
  return [snap(lat), snap(lon)];
}

/**
 * Calculates Great-Circle distance (Haversine formula) in kilometers between two lat/lon points.
 */
export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0; // Earth mean radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// --------------------------------------------------------------------------- Profile Vector Formulation

export interface KeywordEntry {
  term: string;
  field: KeywordField;
  role: KeywordRole;
  weight: number;
  embedding: Float32Array;
  idf: number;
}

export interface FormulatedProfileVectors {
  selfVec: Float32Array | null;
  queryVec: Float32Array | null;
}

/**
 * Computes self_vec and query_vec for a profile from its keyword set.
 *
 * - self_vec: Aggregate of all "self" keywords (who I am).
 * - query_vec: Aggregate of "self" keywords for similar fields (interests, values, lifestyle)
 *              AND "seeking" keywords for complementary fields (traits).
 */
export function formulateProfileVectors(keywords: KeywordEntry[], dimension?: number): FormulatedProfileVectors {
  if (keywords.length === 0) {
    return { selfVec: null, queryVec: null };
  }

  const dim = dimension ?? keywords[0].embedding.length;
  const selfAcc = new Float32Array(dim);
  const queryAcc = new Float32Array(dim);

  let selfHasContent = false;
  let queryHasContent = false;

  for (const kw of keywords) {
    const fieldConf = FIELDS[kw.field];
    if (!fieldConf) continue;

    const baseWeight = kw.weight * kw.idf * fieldConf.weight;
    const emb = kw.embedding;

    // self_vec contributions: always from 'self' role
    if (kw.role === "self") {
      for (let i = 0; i < dim; i++) {
        selfAcc[i] += baseWeight * emb[i];
      }
      selfHasContent = true;
    }

    // query_vec contributions:
    // - If field mode is "similar", what we match on comes from our 'self' keywords.
    // - If field mode is "complementary", what we match on comes from our 'seeking' keywords.
    const neededRole = fieldConf.mode === "similar" ? "self" : "seeking";
    if (kw.role === neededRole) {
      for (let i = 0; i < dim; i++) {
        queryAcc[i] += baseWeight * emb[i];
      }
      queryHasContent = true;
    }
  }

  return {
    selfVec: selfHasContent && norm(selfAcc) > 0 ? normalize(selfAcc) : null,
    queryVec: queryHasContent && norm(queryAcc) > 0 ? normalize(queryAcc) : null,
  };
}

/**
 * Calculates smoothed inverse document frequency (IDF):
 * IDF(k) = ln((N + 1) / (n_k + 1)) + 1
 */
export function calculateIdf(totalProfiles: number, keywordProfilesCount: number): number {
  return Math.log((totalProfiles + 1) / (keywordProfilesCount + 1)) + 1;
}

