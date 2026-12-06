import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DIMENSIONS,
  combineConversationEvidence,
  createDefaultPersona,
  createDefaultPreferences,
  planNextConversation,
  reviewAndPitch,
  runWeeklyAllocation,
  scorePair,
  updatePersonaKalman,
  updatePreferenceImportanceWeights,
  updateRevealedTargets,
  type UserContext,
} from "../src/wave/index.js";

describe("Wave 37 Dimensions Model", () => {
  test("all 37 dimensions are defined with correct metadata", () => {
    assert.equal(Object.keys(DIMENSIONS).length, 37);
    assert.equal(DIMENSIONS["age"].required, true);
    assert.equal(DIMENSIONS["location_mobility"].required, true);
    assert.equal(DIMENSIONS["relationship_intent"].required, true);
    assert.equal(DIMENSIONS["wants_children"].required, true);
    assert.equal(DIMENSIONS["smoking"].required, true);
    assert.equal(DIMENSIONS["recreational_drugs"].required, true);

    // Sensitive dimensions
    assert.equal(DIMENSIONS["cultural_background"].sensitive, true);
    assert.equal(DIMENSIONS["political_orientation"].sensitive, true);
    assert.equal(DIMENSIONS["religiosity"].sensitive, true);
    assert.equal(DIMENSIONS["sexual_desire"].sensitive, true);

    // Observed dimensions
    assert.equal(DIMENSIONS["responsiveness"].observed, true);
    assert.equal(DIMENSIONS["respectfulness"].observed, true);
    assert.equal(DIMENSIONS["humor_production"].observed, true);
    assert.equal(DIMENSIONS["humor_appreciation"].observed, true);
  });
});

describe("Wave Persona Kalman Filter (Section 5)", () => {
  test("combining multiple evidence items from one conversation", () => {
    const items = [
      { score: 0.7, noiseR: 0.06 },
      { score: 0.8, noiseR: 0.05 },
    ];
    const { combinedScore, combinedR } = combineConversationEvidence(items);
    assert.ok(combinedScore > 0.7 && combinedScore < 0.8);
    // Cannot halve noise below 0.5 * min(R)
    assert.ok(combinedR >= 0.5 * 0.05);
  });

  test("Kalman update shifts belief and increases confidence", () => {
    const defaultPersona = createDefaultPersona();
    const entry = defaultPersona["emotional_stability"];
    assert.equal(entry.value, 0.5);
    assert.equal(entry.confidence, 0);

    const updated = updatePersonaKalman(
      entry,
      0.9, // Level 5 observation
      0.06, // behavioral_anecdote noise
      "core",
      1.0,
      new Date(),
    );

    assert.ok(typeof updated.value === "number");
    assert.ok(updated.value > 0.5, "Value should increase toward 0.9");
    assert.ok(updated.confidence > 0, "Confidence should increase above 0");
    assert.ok(updated.variance < entry.variance, "Variance should decrease");
  });

  test("outlier damping scales noise when z > 2", () => {
    const confidentEntry = {
      value: 0.2,
      variance: 0.005, // high confidence
      confidence: 0.72,
      source: "evidence" as const,
      updatedAt: new Date(),
    };

    // Extreme opposing observation
    const updated = updatePersonaKalman(
      confidentEntry,
      0.9,
      0.05,
      "core",
    );

    // Because |z| > 2, noise R was discounted, so movement should be measured rather than swinging wildly
    assert.ok(typeof updated.value === "number");
    assert.ok(updated.value < 0.5, "Outlier damping prevents belief swing");
  });
});

describe("Wave Preference Updates (Section 6)", () => {
  test("revealed target and tolerance update on match accept", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);

    const bPersona = createDefaultPersona();
    bPersona["intellectual_openness"] = {
      value: 0.9,
      variance: 0.01,
      confidence: 0.8,
      source: "evidence",
      updatedAt: new Date(),
    };

    const initialTarget = prefs["pref_intellectual_openness"].target!;
    updateRevealedTargets(prefs, bPersona, 0.1);

    assert.ok(prefs["pref_intellectual_openness"].target! > initialTarget);
    assert.equal(prefs["pref_intellectual_openness"].source, "learned");
  });

  test("online logistic regression shifts importance weights", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);
    const initialImp = prefs["pref_ambition"].importance;

    // Decision: accept (y = 1) with strong fit on ambition
    const fits = { ambition: 0.95 };
    updatePreferenceImportanceWeights(prefs, fits, 1);

    assert.ok(prefs["pref_ambition"].importance >= initialImp);
  });
});

describe("Wave Score Pair & Pair Rules (Section 7)", () => {
  function createUser(id: string, gender: string, seeks: string[]): UserContext {
    const persona = createDefaultPersona();
    // Fill required dimensions to satisfy eligibility
    persona["age"] = { value: 28, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
    persona["location_mobility"] = { value: 0.8, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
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

  test("hard dealbreakers correctly exclude mismatched candidates", () => {
    const userA = createUser("A", "woman", ["man"]);
    const userB = createUser("B", "man", ["woman"]);
    userB.persona["smoking"] = { value: "regularly", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };

    const result = scorePair(userA, userB, 10);
    assert.equal(result.eligible, false);
    assert.ok(result.ineligibilityReason?.includes("smoking"));
  });

  test("pair rules apply psychological adjustments", () => {
    const userA = createUser("A", "woman", ["man"]);
    const userB = createUser("B", "man", ["woman"]);

    // Anxious-avoidant trap setup
    userA.persona["attachment_security"] = { value: 0.2, variance: 0.01, confidence: 0.8, source: "evidence", updatedAt: new Date() };
    userB.persona["comfort_with_closeness"] = { value: 0.2, variance: 0.01, confidence: 0.8, source: "evidence", updatedAt: new Date() };

    const result = scorePair(userA, userB, 5);
    const ruleApplied = result.pairRulesApplied?.find((r) => r.rule === "Anxious-avoidant trap");
    assert.ok(ruleApplied !== undefined);
    assert.equal(ruleApplied?.adjustment, -0.10);
  });
});

describe("Wave Weekly Allocation (Section 8)", () => {
  test("runs capacity-constrained deferred acceptance matching", () => {
    const users = new Map([
      ["A1", { id: "A1", maxWeeklyIntroductions: 1, hasUnansweredIntroduction: false, weeksWaiting: 0 }],
      ["A2", { id: "A2", maxWeeklyIntroductions: 1, hasUnansweredIntroduction: false, weeksWaiting: 2 }],
      ["B1", { id: "B1", maxWeeklyIntroductions: 1, hasUnansweredIntroduction: false, weeksWaiting: 0 }],
      ["B2", { id: "B2", maxWeeklyIntroductions: 1, hasUnansweredIntroduction: false, weeksWaiting: 0 }],
    ]);

    const pairs = [
      { userA: "A1", userB: "B1", mutualScore: 0.85, eligible: true, weeksWaitingA: 0, weeksWaitingB: 0 },
      { userA: "A1", userB: "B2", mutualScore: 0.70, eligible: true, weeksWaitingA: 0, weeksWaitingB: 0 },
      { userA: "A2", userB: "B1", mutualScore: 0.80, eligible: true, weeksWaitingA: 2, weeksWaitingB: 0 },
      { userA: "A2", userB: "B2", mutualScore: 0.75, eligible: true, weeksWaitingA: 2, weeksWaitingB: 0 },
    ];

    const allocations = runWeeklyAllocation(pairs, users, true);
    assert.equal(allocations.length, 2);

    // Each user receives at most their quota
    const a1Matches = allocations.filter((m) => m.userA === "A1" || m.userB === "A1");
    assert.equal(a1Matches.length, 1);
  });
});

describe("Wave Review & Pitch & Planner (Sections 9 & 11)", () => {
  test("review vetoes when safety concerns exist", () => {
    const userA = {
      id: "A",
      displayName: "Alice",
      approvedShareableFacts: { job: "architect" },
      memories: [],
      hasSafetyConcern: true,
      hasHostileLanguage: false,
    };
    const userB = {
      id: "B",
      displayName: "Bob",
      approvedShareableFacts: { hobby: "trail runner" },
      memories: [],
      hasSafetyConcern: false,
      hasHostileLanguage: false,
    };

    const out = reviewAndPitch(userA, userB, {
      pair: ["A", "B"],
      eligible: true,
      mutual: 0.8,
      coverage: { A_to_B: 0.9, B_to_A: 0.9 },
    });

    assert.equal(out.veto, true);
    assert.ok(out.veto_reason?.includes("safety"));
  });

  test("planner prioritizes unknown required dimensions", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);

    const plan = planNextConversation(persona, prefs);
    assert.equal(plan.targets.length, 3);

    // R-flagged dimensions (e.g. relationship_intent, wants_children, smoking, recreational_drugs) should top the list
    const topDim = plan.targets[0].dimension;
    assert.ok(DIMENSIONS[topDim].required, `Top dimension ${topDim} should be required`);
    assert.ok(plan.targets[0].opener.length > 0);
  });
});

