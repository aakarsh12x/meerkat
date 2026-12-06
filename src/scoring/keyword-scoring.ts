import { FIELDS } from "../config.js";
import type { Config, Id, Reason } from "../types.js";

export interface PairContribution {
  contrib: number;
  xi: number;
  yi: number;
  sim: number;
}

export interface KeywordDatasetView {
  terms: string[];
  idf: number[];
  getSimilarity(i: number, j: number): number;
  getKeywords(personId: Id, role: string, field: string): { idx: number[]; weights: number[] } | undefined;
}

/**
 * Evaluates how well candidate y's profile covers what user x is matching on.
 *
 * For each field:
 * - similar: compares x's self keywords against y's self keywords.
 * - complementary: compares x's seeking keywords against y's self keywords.
 */
export function directionalCoverage(
  xId: Id,
  yId: Id,
  kwData: KeywordDatasetView,
  cfg: Config,
): { score: number; pairs: PairContribution[] } {
  let num = 0;
  let den = 0;
  let n = 0;
  const pairs: PairContribution[] = [];

  for (const [field, fc] of Object.entries(FIELDS)) {
    const qRole = fc.mode === "similar" ? "self" : "seeking";
    const q = kwData.getKeywords(xId, qRole, field);
    if (!q || q.idx.length === 0) continue; // no constraints in this field

    const t = kwData.getKeywords(yId, "self", field);

    q.idx.forEach((qi, k) => {
      const w = q.weights[k] * kwData.idf[qi] * fc.weight;
      let bestSim = 0;
      let bestTargetIdx = -1;

      for (const tj of t?.idx ?? []) {
        const s = kwData.getSimilarity(qi, tj);
        if (bestTargetIdx < 0 || s > bestSim) {
          bestSim = s;
          bestTargetIdx = tj;
        }
      }

      // Linear ramp above similarity floor
      const contrib = Math.min(1, Math.max(0, (bestSim - cfg.simFloor) / (1 - cfg.simFloor)));
      num += w * contrib;
      den += w;
      n += 1;

      if (bestTargetIdx >= 0) {
        pairs.push({ contrib: w * contrib, xi: qi, yi: bestTargetIdx, sim: bestSim });
      }
    });
  }

  if (den === 0) {
    return { score: cfg.shrinkPrior, pairs };
  }

  // Bayesian shrinkage for sparse keyword profiles
  const trust = n / (n + cfg.shrinkK);
  const rawScore = num / den;
  const score = trust * rawScore + (1 - trust) * cfg.shrinkPrior;

  return { score, pairs };
}

/**
 * Combines directional scores A->B and B->A via harmonic mean.
 * Heavily penalizes one-sided matches.
 */
export function harmonicMutualScore(scoreAB: number, scoreBA: number): number {
  if (scoreAB <= 0 || scoreBA <= 0 || scoreAB + scoreBA === 0) return 0;
  return (2 * scoreAB * scoreBA) / (scoreAB + scoreBA);
}

/**
 * Exposure penalty: dampens score for accounts with high unreviewed inbound likes.
 */
export function calculateExposurePenalty(pendingLikes: number, alpha: number): number {
  return 1 / (1 + alpha * Math.log1p(Math.max(0, pendingLikes)));
}

/**
 * Recency factor: degrades slightly if candidate has been inactive.
 */
export function calculateRecencyScore(daysInactive: number, halfLifeDays: number): number {
  const days = Math.max(0, daysInactive);
  return 0.8 + 0.2 * Math.pow(0.5, days / halfLifeDays);
}

/**
 * Extracts top explainability reasons formatted for user visibility.
 */
export function extractReasons(
  pairs: PairContribution[],
  terms: string[],
  cfg: Config,
): Reason[] {
  const out: Reason[] = [];
  const seenTargets = new Set<number>();

  const sorted = [...pairs].sort((a, b) => b.contrib - a.contrib);
  for (const p of sorted) {
    if (p.sim < cfg.explainMinSim || seenTargets.has(p.yi)) continue;
    seenTargets.add(p.yi);
    out.push({
      yours: terms[p.xi],
      theirs: terms[p.yi],
      similarity: Math.round(p.sim * 100) / 100,
    });
    if (out.length >= cfg.maxReasons) break;
  }

  return out;
}

