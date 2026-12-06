import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createDefaultPersona,
  createDefaultPreferences,
  scorePair,
  type UserContext,
} from "../../src/wave/index.js";

describe("Scenario: SCORE_PAIR Deep Edge Cases & Safety Constraints", () => {
  function createBaseUser(id: string, gender: string, seeks: string[]): UserContext {
    const persona = createDefaultPersona();
    // Populate baseline confidence across dimensions to achieve sufficient profile coverage (> 0.4)
    for (const [key, p] of Object.entries(persona)) {
      if (typeof p.value === "number") {
        p.confidence = 0.65;
        p.source = "evidence";
      }
    }

    persona["age"] = { value: 29, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["location_mobility"] = { value: 0.5, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["relationship_intent"] = { value: "serious", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["wants_children"] = { value: "yes", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["smoking"] = { value: "never", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["recreational_drugs"] = { value: "never", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };

    const preferences = createDefaultPreferences(persona);
    preferences["pref_relationship_intent"].allowed = ["serious", "marriage-oriented"];
    preferences["pref_wants_children"].allowed = ["yes"];
    preferences["pref_smoking"].allowed = ["never"];
    preferences["pref_recreational_drugs"].allowed = ["never"];
    preferences["pref_distance"] = {
      type: "range",
      range: [0, 50],
      hard: true,
      importance: 0.9,
      importanceStated: 0.9,
      confidence: 1.0,
      source: "stated",
    };

    return {
      id,
      gender,
      seekingGenders: seeks,
      lat: 51.5,
      lon: -0.12,
      optInSensitive: {},
      priorIntroductions: [],
      blockedUsers: [],
      declinedUsers: [],
      persona,
      preferences,
    };
  }

  test("asymmetric compatibility: mutual score strictly governed by the weaker direction", () => {
    const userA = createBaseUser("A", "woman", ["man"]);
    const userB = createBaseUser("B", "man", ["woman"]);

    // Populate user B's profile with traits that fit user A's desires perfectly
    for (const [key, p] of Object.entries(userB.persona)) {
      if (typeof p.value === "number") {
        p.value = 0.8;
        p.confidence = 0.85;
      }
    }

    // But user A's traits do NOT fit user B's desired targets
    for (const [key, p] of Object.entries(userA.persona)) {
      if (typeof p.value === "number") {
        p.value = 0.1;
        p.confidence = 0.85;
      }
    }

    const result = scorePair(userA, userB, 5);
    assert.ok(result.oneWay);
    assert.ok(result.mutual !== undefined);

    // One-way A->B should be high, while B->A is low
    assert.ok(result.oneWay.A_to_B > result.oneWay.B_to_A);
    // Mutual score must not exceed the weaker one-way score
    assert.ok(result.mutual <= result.oneWay.B_to_A + 0.05);
  });

  test("soft dealbreaker edge conditions: importance >= 0.9, fit < 0.2, confidence >= 0.6", () => {
    const userA = createBaseUser("A", "woman", ["man"]);
    const userB = createBaseUser("B", "man", ["woman"]);

    // Test 1: Full trigger -> honesty_humility (min type)
    userA.preferences["pref_honesty_humility"].importance = 0.9;
    userA.preferences["pref_honesty_humility"].min = 0.8;
    userB.persona["honesty_humility"] = {
      value: 0.1, // fit is 0
      variance: 0.005,
      confidence: 0.85, // >= 0.6
      source: "evidence",
      updatedAt: new Date(),
    };

    const resultTriggered = scorePair(userA, userB, 5);
    assert.equal(resultTriggered.oneWay?.A_to_B, 0, "Soft dealbreaker must zero out one_way score");
    assert.equal(resultTriggered.eligible, false);

    // Test 2: Low confidence (< 0.6) does NOT trigger soft dealbreaker
    userB.persona["honesty_humility"].confidence = 0.55;
    const resultLowConf = scorePair(userA, userB, 5);
    assert.ok(resultLowConf.oneWay!.A_to_B > 0, "Low confidence should not trigger complete zeroing");

    // Test 3: Lower importance (< 0.9) does NOT trigger soft dealbreaker
    userB.persona["honesty_humility"].confidence = 0.85;
    userA.preferences["pref_honesty_humility"].importance = 0.88;
    const resultLowImp = scorePair(userA, userB, 5);
    assert.ok(resultLowImp.oneWay!.A_to_B > 0, "Sub-0.9 importance should not trigger complete zeroing");
  });

  test("sparse profiles with coverage < 0.4 return insufficient_profile", () => {
    const userA = createBaseUser("A", "woman", ["man"]);
    const userB = createBaseUser("B", "man", ["woman"]);

    // Zero out confidence across all non-required dimensions in user B
    for (const [key, p] of Object.entries(userB.persona)) {
      if (!["age", "location_mobility", "relationship_intent", "wants_children", "smoking", "recreational_drugs"].includes(key)) {
        p.confidence = 0.0;
      }
    }

    const result = scorePair(userA, userB, 5);
    assert.equal(result.eligible, false);
    assert.equal(result.ineligibilityReason, "insufficient_profile");
  });

  test("concurrent activation of all 4 pair rules clamps correctly", () => {
    const userA = createBaseUser("A", "woman", ["man"]);
    const userB = createBaseUser("B", "man", ["woman"]);

    // Set confident dimensions to trigger all 4 rules
    const conf = { variance: 0.005, confidence: 0.8, source: "evidence" as const, updatedAt: new Date() };

    // 1. Anxious-avoidant trap (-0.10)
    userA.persona["attachment_security"] = { ...conf, value: 0.2 };
    userB.persona["comfort_with_closeness"] = { ...conf, value: 0.2 };

    // 2. Demand-withdraw risk (-0.05)
    userA.persona["conflict_engagement"] = { ...conf, value: 0.9 };
    userB.persona["conflict_engagement"] = { ...conf, value: 0.2 };

    // 3. Dominance clash (-0.05)
    userA.persona["assertiveness"] = { ...conf, value: 0.85 };
    userB.persona["assertiveness"] = { ...conf, value: 0.85 };

    // 4. Humor complement (+0.03)
    userA.persona["humor_production"] = { ...conf, value: 0.75 };
    userB.persona["humor_appreciation"] = { ...conf, value: 0.8 };

    const result = scorePair(userA, userB, 5);
    assert.equal(result.pairRulesApplied?.length, 4);

    const netAdjustment = result.pairRulesApplied!.reduce((acc, r) => acc + r.adjustment, 0);
    // Net: -0.10 - 0.05 - 0.05 + 0.03 = -0.17
    assert.equal(Math.round(netAdjustment * 100) / 100, -0.17);
    assert.ok(result.mutual! >= 0 && result.mutual! <= 1.0);
  });

  test("sensitive dimensions (e.g. political_orientation) excluded without explicit opt-in", () => {
    const userA = createBaseUser("A", "woman", ["man"]);
    const userB = createBaseUser("B", "man", ["woman"]);

    userA.persona["political_orientation"] = { value: 0.1, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    userB.persona["political_orientation"] = { value: 0.9, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };

    // Case 1: User A has NOT opted in to political_orientation
    userA.optInSensitive["political_orientation"] = false;
    const resNoOptIn = scorePair(userA, userB, 5);
    const hasPoliticalNoOptIn = resNoOptIn.biggestGaps?.some((g) => g.dimension === "political_orientation");
    assert.equal(hasPoliticalNoOptIn, false, "Sensitive dimension should be excluded when not opted in");

    // Case 2: User A opts in
    userA.optInSensitive["political_orientation"] = true;
    userA.preferences["pref_political_orientation"] = {
      type: "target",
      target: 0.1,
      tolerance: 0.1,
      importance: 0.9,
      importanceStated: 0.9,
      confidence: 1.0,
      source: "stated",
    };
    const resOptedIn = scorePair(userA, userB, 5);
    // Extreme difference (0.1 vs 0.9 with tolerance 0.1) triggers soft dealbreaker or massive gap
    assert.ok(resOptedIn.oneWay!.A_to_B < 0.2);
  });
});
