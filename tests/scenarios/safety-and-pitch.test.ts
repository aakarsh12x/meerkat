import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { reviewAndPitch, type UserReviewContext } from "../../src/wave/index.js";

describe("Scenario: Safety Enforcement & Pitch Linguistic Governance", () => {
  const baseUserA: UserReviewContext = {
    id: "userA",
    displayName: "Maya",
    approvedShareableFacts: { profession: "a documentary filmmaker who loves trail runs" },
    memories: ["talked about loving weekend camping trips in Snowdonia"],
    hasSafetyConcern: false,
    hasHostileLanguage: false,
  };

  const baseUserB: UserReviewContext = {
    id: "userB",
    displayName: "Julian",
    approvedShareableFacts: { profession: "a landscape architect building community gardens" },
    memories: ["shared how meaningful it is to volunteer at local food co-ops"],
    hasSafetyConcern: false,
    hasHostileLanguage: false,
  };

  const validScoreResult = {
    pair: ["userA", "userB"] as [string, string],
    eligible: true,
    mutual: 0.82,
    coverage: { A_to_B: 0.88, B_to_A: 0.84 },
    topContributors: [
      { dimension: "family_orientation", fit: 0.95, weight: 0.8 },
      { dimension: "intellectual_openness", fit: 0.90, weight: 0.75 },
    ],
    biggestGaps: [
      { dimension: "extraversion", fit: 0.40, weight: 0.3 },
    ],
  };

  test("veto triggered by open safety concern on either account", () => {
    const unsafeA = { ...baseUserA, hasSafetyConcern: true };
    const res = reviewAndPitch(unsafeA, baseUserB, validScoreResult);
    assert.equal(res.veto, true);
    assert.ok(res.veto_reason?.includes("safety"));
    assert.equal(res.pitch_to_A, undefined);
  });

  test("veto triggered by history of hostile or degrading language toward partners", () => {
    const hostileB = { ...baseUserB, hasHostileLanguage: true };
    const res = reviewAndPitch(baseUserA, hostileB, validScoreResult);
    assert.equal(res.veto, true);
    assert.ok(res.veto_reason?.includes("hostile"));
  });

  test("veto triggered when match rests on low-confidence data (coverage < 0.5)", () => {
    const lowConfResult = {
      ...validScoreResult,
      coverage: { A_to_B: 0.42, B_to_A: 0.88 },
    };
    const res = reviewAndPitch(baseUserA, baseUserB, lowConfResult);
    assert.equal(res.veto, true);
    assert.ok(res.veto_reason?.includes("low-confidence"));
  });

  test("approved pitches adhere strictly to spoken-style voice constraints", () => {
    const res = reviewAndPitch(baseUserA, baseUserB, validScoreResult);
    assert.equal(res.veto, false);
    assert.equal(res.veto_reason, null);

    assert.ok(res.pitch_to_A, "Pitch to A must be generated");
    assert.ok(res.pitch_to_B, "Pitch to B must be generated");

    for (const pitch of [res.pitch_to_A!, res.pitch_to_B!]) {
      // 1. Spoken sentences length (3 to 5 sentences)
      const sentences = pitch.split(/(?<=[.?!])\s+/).filter((s) => s.trim().length > 0);
      assert.ok(
        sentences.length >= 3 && sentences.length <= 5,
        `Expected 3 to 5 sentences, got ${sentences.length}: "${pitch}"`,
      );

      // 2. Strict clinical / statistical jargon prohibition
      const forbiddenJargon = [
        "dimension",
        "kalman",
        "variance",
        "algorithm",
        "anxiously attached",
        "low agreeableness",
        "neuroticism",
        "score",
        "soulmate",
        "perfect match",
      ];
      for (const word of forbiddenJargon) {
        assert.ok(
          !pitch.toLowerCase().includes(word),
          `Pitch contained forbidden clinical or hyperbolic term: "${word}" in "${pitch}"`,
        );
      }

      // 3. Must end by inviting questions or asking for yes/no
      const endsWithQuestion = pitch.trim().endsWith("?");
      assert.ok(endsWithQuestion, "Pitch must conclude by inviting a response or asking a question");
    }

    // Approved fact mentioned in pitch
    assert.ok(res.pitch_to_A!.includes("landscape architect"));
    assert.ok(res.pitch_to_B!.includes("documentary filmmaker"));
  });
});

