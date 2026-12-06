import { dot } from "../embeddings/formulation.js";

/**
 * Maximal Marginal Relevance (MMR) Diversification.
 * Balances relevance (match score) against diversity (redundancy with already selected candidates).
 *
 * @param scores Array of candidate match scores
 * @param vectors Array of candidate profile vectors (unit normalized)
 * @param k Number of candidates to select
 * @param lambda Tradeoff parameter: 1.0 = pure score, 0.0 = pure diversity (default 0.8)
 * @returns Array of indices of selected candidates in rank order
 */
export function mmrRerank(
  scores: number[],
  vectors: Float32Array[],
  k: number,
  lambda = 0.8,
): number[] {
  const n = scores.length;
  if (n === 0) return [];
  const limit = Math.min(k, n);

  const selected: number[] = [];
  const redundancy = new Array<number>(n).fill(0);
  const available = new Array<boolean>(n).fill(true);

  for (let step = 0; step < limit; step++) {
    let bestIdx = -1;
    let bestValue = -Infinity;

    for (let i = 0; i < n; i++) {
      if (!available[i]) continue;
      // MMR objective
      const value = lambda * scores[i] - (1 - lambda) * redundancy[i];
      if (value > bestValue) {
        bestValue = value;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) break;

    selected.push(bestIdx);
    available[bestIdx] = false;

    // Update redundancy for remaining candidates against newly selected item
    const selectedVec = vectors[bestIdx];
    for (let i = 0; i < n; i++) {
      if (available[i]) {
        const similarity = Math.max(0, dot(vectors[i], selectedVec));
        redundancy[i] = Math.max(redundancy[i], similarity);
      }
    }
  }

  return selected;
}

