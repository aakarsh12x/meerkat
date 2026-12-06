import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  calculateEffectiveScore,
  runWeeklyAllocation,
  type CandidatePairScore,
  type UserCapacity,
} from "../../src/wave/index.js";

describe("Scenario: Weekly Gale-Shapley Allocation at Scale & Game Theoretic Invariants", () => {
  test("fairness boost breaks near-ties (within 0.05) but never lifts ineligible candidates (< 0.60)", () => {
    // Near-tie case: 0.72 (0 weeks waiting) vs 0.70 (4 weeks waiting)
    const freshCandidate: CandidatePairScore = {
      userA: "A1",
      userB: "Fresh",
      mutualScore: 0.72,
      eligible: true,
      weeksWaitingA: 0,
      weeksWaitingB: 0,
    };

    const waitingCandidate: CandidatePairScore = {
      userA: "A1",
      userB: "Patient",
      mutualScore: 0.70,
      eligible: true,
      weeksWaitingA: 0,
      weeksWaitingB: 4, // +0.04 boost -> 0.74
    };

    const freshScore = calculateEffectiveScore(freshCandidate);
    const waitingScore = calculateEffectiveScore(waitingCandidate);

    assert.equal(freshScore, 0.72);
    assert.equal(Math.round(waitingScore * 100) / 100, 0.74);
    assert.ok(waitingScore > freshScore, "Waiting candidate should win near-tie");

    // Ineligible case: mutualScore 0.58 (< 0.60), waiting 10 weeks
    const ineligibleCandidate: CandidatePairScore = {
      userA: "A1",
      userB: "Ineligible",
      mutualScore: 0.58,
      eligible: false,
      weeksWaitingA: 0,
      weeksWaitingB: 10,
    };

    const boostedIneligible = calculateEffectiveScore(ineligibleCandidate);
    assert.equal(boostedIneligible, 0, "Fairness bonus must never lift an ineligible candidate");
  });

  test("unanswered introduction invariant: user receives strictly 0 introductions", () => {
    const users = new Map<string, UserCapacity>([
      ["A1", { id: "A1", maxWeeklyIntroductions: 2, hasUnansweredIntroduction: true, weeksWaiting: 3 }],
      ["B1", { id: "B1", maxWeeklyIntroductions: 2, hasUnansweredIntroduction: false, weeksWaiting: 0 }],
      ["B2", { id: "B2", maxWeeklyIntroductions: 2, hasUnansweredIntroduction: false, weeksWaiting: 0 }],
    ]);

    const pairs: CandidatePairScore[] = [
      { userA: "A1", userB: "B1", mutualScore: 0.88, eligible: true, weeksWaitingA: 3, weeksWaitingB: 0 },
      { userA: "A1", userB: "B2", mutualScore: 0.85, eligible: true, weeksWaitingA: 3, weeksWaitingB: 0 },
    ];

    const allocations = runWeeklyAllocation(pairs, users, true);
    assert.equal(allocations.length, 0, "User with unanswered introduction must receive 0 new intros");
  });

  test("100-user market clearing stress test (2,500 candidate pairs)", () => {
    const users = new Map<string, UserCapacity>();
    const groupASize = 50;
    const groupBSize = 50;

    for (let i = 0; i < groupASize; i++) {
      const id = `A_${i}`;
      users.set(id, {
        id,
        maxWeeklyIntroductions: 2,
        hasUnansweredIntroduction: i % 10 === 0, // 10% of users have unanswered intro
        weeksWaiting: i % 4,
      });
    }

    for (let j = 0; j < groupBSize; j++) {
      const id = `B_${j}`;
      users.set(id, {
        id,
        maxWeeklyIntroductions: 2,
        hasUnansweredIntroduction: false,
        weeksWaiting: j % 5,
      });
    }

    const pairs: CandidatePairScore[] = [];

    // Deterministic pseudo-random scores
    let seed = 42;
    const pseudoRand = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    for (let i = 0; i < groupASize; i++) {
      for (let j = 0; j < groupBSize; j++) {
        const uA = `A_${i}`;
        const uB = `B_${j}`;
        const r = pseudoRand();
        const mutualScore = 0.5 + 0.45 * r; // Range [0.5, 0.95]
        const eligible = mutualScore >= 0.60;

        pairs.push({
          userA: uA,
          userB: uB,
          mutualScore,
          eligible,
          weeksWaitingA: users.get(uA)!.weeksWaiting,
          weeksWaitingB: users.get(uB)!.weeksWaiting,
        });
      }
    }

    assert.equal(pairs.length, 2500);

    const t0 = performance.now();
    const allocations = runWeeklyAllocation(pairs, users, true);
    const durationMs = performance.now() - t0;

    // Verify performance
    assert.ok(durationMs < 50, `Market clearing took ${durationMs}ms, should be < 50ms`);

    // Verify invariants across all allocated matches
    const counts = new Map<string, number>();

    for (const match of allocations) {
      assert.ok(match.effectiveScore >= 0.60, "Allocated score must be >= 0.60");

      counts.set(match.userA, (counts.get(match.userA) ?? 0) + 1);
      counts.set(match.userB, (counts.get(match.userB) ?? 0) + 1);

      // Verify no unanswered introduction user received a match
      assert.equal(users.get(match.userA)!.hasUnansweredIntroduction, false);
      assert.equal(users.get(match.userB)!.hasUnansweredIntroduction, false);
    }

    // Capacity invariant: no user exceeds quota of 2
    for (const [userId, count] of counts.entries()) {
      const quota = users.get(userId)!.maxWeeklyIntroductions;
      assert.ok(count <= quota, `User ${userId} exceeded capacity: ${count} > ${quota}`);
    }
  });
});

