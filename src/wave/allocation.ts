/**
 * Section 8: Weekly Allocation (Capacity-Constrained Deferred Acceptance Gale-Shapley)
 */

export interface CandidatePairScore {
  userA: string;
  userB: string;
  mutualScore: number;
  eligible: boolean;
  weeksWaitingA: number;
  weeksWaitingB: number;
}

export interface UserCapacity {
  id: string;
  maxWeeklyIntroductions: number; // default 2
  hasUnansweredIntroduction: boolean; // if true, receives 0 new introductions
  weeksWaiting: number;
}

export interface AllocationMatch {
  userA: string;
  userB: string;
  effectiveScore: number;
}

/**
 * Section 8.4: Applies fairness boost for candidates who have waited longer.
 * Adds 0.01 per week without an introduction (up to 0.05), but only if pair is eligible.
 */
export function calculateEffectiveScore(pair: CandidatePairScore): number {
  if (!pair.eligible || pair.mutualScore < 0.60) return 0;
  const waitingBonus = Math.min(0.05, Math.max(pair.weeksWaitingA, pair.weeksWaitingB) * 0.01);
  return pair.mutualScore + waitingBonus;
}

/**
 * Section 8.3: Capacity-constrained Deferred Acceptance matching.
 *
 * @param pairs All scored eligible candidate pairs
 * @param users Capacity and availability state for each user
 * @param groupAProposing True if group A proposes this week, false if group B proposes (alternating weekly)
 */
export function runWeeklyAllocation(
  pairs: CandidatePairScore[],
  users: Map<string, UserCapacity>,
  groupAProposing = true,
): AllocationMatch[] {
  // Filter eligible pairs and apply fairness boost
  const scoredPairs = pairs
    .filter((p) => p.eligible && p.mutualScore >= 0.60)
    .map((p) => ({
      ...p,
      effectiveScore: calculateEffectiveScore(p),
    }));

  // Build preference lists for all users
  const prefLists = new Map<string, Array<{ otherId: string; score: number }>>();

  for (const p of scoredPairs) {
    const uA = users.get(p.userA);
    const uB = users.get(p.userB);
    if (!uA || !uB) continue;
    if (uA.hasUnansweredIntroduction || uB.hasUnansweredIntroduction) continue;

    if (!prefLists.has(p.userA)) prefLists.set(p.userA, []);
    if (!prefLists.has(p.userB)) prefLists.set(p.userB, []);

    prefLists.get(p.userA)!.push({ otherId: p.userB, score: p.effectiveScore });
    prefLists.get(p.userB)!.push({ otherId: p.userA, score: p.effectiveScore });
  }

  // Sort each user's preference list descending by score
  for (const list of prefLists.values()) {
    list.sort((a, b) => b.score - a.score);
  }

  // Determine proposers and receivers
  const allProposerIds = new Set<string>();
  const allReceiverIds = new Set<string>();

  for (const p of scoredPairs) {
    if (groupAProposing) {
      allProposerIds.add(p.userA);
      allReceiverIds.add(p.userB);
    } else {
      allProposerIds.add(p.userB);
      allReceiverIds.add(p.userA);
    }
  }

  // Engagements for receivers: receiverId -> Map<proposerId, score>
  const receiverMatches = new Map<string, Map<string, number>>();
  for (const rId of allReceiverIds) {
    receiverMatches.set(rId, new Map());
  }

  // Proposer state
  const proposerIndex = new Map<string, number>();
  for (const pId of allProposerIds) {
    proposerIndex.set(pId, 0);
  }

  // Capacity tracker
  const getCapacity = (id: string): number => {
    const u = users.get(id);
    if (!u || u.hasUnansweredIntroduction) return 0;
    return u.maxWeeklyIntroductions ?? 2;
  };

  // Current engagements count for proposers
  const proposerMatches = new Map<string, Map<string, number>>();
  for (const pId of allProposerIds) {
    proposerMatches.set(pId, new Map());
  }

  let proposalsMade = true;

  while (proposalsMade) {
    proposalsMade = false;

    for (const pId of allProposerIds) {
      const pCap = getCapacity(pId);
      const currentPMatch = proposerMatches.get(pId)!;
      if (currentPMatch.size >= pCap) continue;

      const pList = prefLists.get(pId) ?? [];
      let idx = proposerIndex.get(pId) ?? 0;

      while (idx < pList.length && currentPMatch.size < pCap) {
        const candidate = pList[idx++];
        proposerIndex.set(pId, idx);
        proposalsMade = true;

        const rId = candidate.otherId;
        const rCap = getCapacity(rId);
        const rCurrentMatches = receiverMatches.get(rId)!;

        if (rCurrentMatches.size < rCap) {
          // Receiver has open capacity
          rCurrentMatches.set(pId, candidate.score);
          currentPMatch.set(rId, candidate.score);
        } else {
          // Find lowest score currently held by receiver
          let lowestScore = Infinity;
          let lowestProposerId: string | null = null;

          for (const [heldPId, heldScore] of rCurrentMatches.entries()) {
            if (heldScore < lowestScore) {
              lowestScore = heldScore;
              lowestProposerId = heldPId;
            }
          }

          // If current candidate's score is better than the lowest held
          if (lowestProposerId && candidate.score > lowestScore) {
            // Reject the lowest
            rCurrentMatches.delete(lowestProposerId);
            proposerMatches.get(lowestProposerId)?.delete(rId);

            // Accept new proposer
            rCurrentMatches.set(pId, candidate.score);
            currentPMatch.set(rId, candidate.score);
          }
        }
      }
    }
  }

  // Format final matches
  const finalized = new Set<string>();
  const results: AllocationMatch[] = [];

  for (const [rId, pMap] of receiverMatches.entries()) {
    for (const [pId, score] of pMap.entries()) {
      const pairKey = [pId, rId].sort().join("|");
      if (!finalized.has(pairKey)) {
        finalized.add(pairKey);
        results.push({
          userA: pId,
          userB: rId,
          effectiveScore: Math.round(score * 10000) / 10000,
        });
      }
    }
  }

  return results;
}

