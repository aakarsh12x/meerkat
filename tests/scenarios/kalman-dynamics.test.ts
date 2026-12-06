import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  combineConversationEvidence,
  createDefaultPersona,
  updatePersonaKalman,
} from "../../src/wave/index.js";

describe("Scenario: Kalman Dynamics & Mathematical Invariants", () => {
  test("6-month longitudinal simulation (26 weeks) converges with monotonic variance reduction", () => {
    let persona = createDefaultPersona()["emotional_stability"];
    let prevVariance = persona.variance;

    const startDate = new Date("2026-01-01T00:00:00Z");

    for (let week = 1; week <= 26; week++) {
      const currentDate = new Date(startDate.getTime() + week * 7 * 86_400_000);
      // User consistently provides Level 4/5 evidence (score ~0.8) with behavioral anecdote noise R = 0.06
      persona = updatePersonaKalman(
        persona,
        0.8,
        0.06,
        "core",
        1.0,
        currentDate,
      );

      // Value must be bounded in [0, 1]
      assert.ok(typeof persona.value === "number");
      assert.ok(persona.value >= 0 && persona.value <= 1.0);

      // Variance should strictly reduce or stay very low
      assert.ok(persona.variance <= prevVariance + 0.0005); // slight drift allowed per week
      prevVariance = persona.variance;
    }

    // After 26 consistent weeks, estimate should be close to 0.8 and confidence > 0.7 (steady state for R = 0.06)
    assert.ok(Math.abs((persona.value as number) - 0.8) < 0.05, `Expected near 0.8, got ${persona.value}`);
    assert.ok(persona.confidence > 0.7, `Expected confidence > 0.7, got ${persona.confidence}`);
  });

  test("prolonged inactivity drift decays confidence proportionally to class Q", () => {
    const baseDate = new Date("2026-01-01T00:00:00Z");
    const initialEntry = {
      value: 0.8,
      variance: 0.005, // high confidence
      confidence: 0.72,
      source: "evidence" as const,
      updatedAt: baseDate,
    };

    // Fast drift class: situational (Q = 0.02 / week)
    // Slow drift class: core (Q = 0.0005 / week)
    const after20Weeks = new Date(baseDate.getTime() + 20 * 7 * 86_400_000);

    const situationalUpdated = updatePersonaKalman(
      initialEntry,
      0.8, // same observation
      0.05,
      "situational",
      1.0,
      after20Weeks,
    );

    const coreUpdated = updatePersonaKalman(
      initialEntry,
      0.8,
      0.05,
      "core",
      1.0,
      after20Weeks,
    );

    // Situational variance grew much more due to Q = 0.02 vs 0.0005
    assert.ok(situationalUpdated.variance > coreUpdated.variance);
    // Confidence in situational should be lower due to higher drift
    assert.ok(situationalUpdated.confidence < coreUpdated.confidence);
  });

  test("bimodal contradictory evidence maintains numerical stability without catastrophic collapse", () => {
    let persona = createDefaultPersona()["conscientiousness"];
    const baseDate = new Date("2026-01-01T00:00:00Z");

    for (let i = 1; i <= 30; i++) {
      const score = i % 2 === 0 ? 0.9 : 0.1; // wild swings
      persona = updatePersonaKalman(
        persona,
        score,
        0.05,
        "core",
        1.0,
        new Date(baseDate.getTime() + i * 86_400_000),
      );

      assert.ok(!Number.isNaN(persona.value as number));
      assert.ok(!Number.isNaN(persona.variance));
      assert.ok(!Number.isNaN(persona.confidence));
      assert.ok(persona.variance > 0, "Variance must remain strictly positive");
    }

    // Mean should remain in middle region (~0.5)
    const finalVal = persona.value as number;
    assert.ok(finalVal >= 0.35 && finalVal <= 0.65, `Expected neutral balance, got ${finalVal}`);
  });

  test("extreme boundary scores (0.0 and 1.0) stay strictly clamped", () => {
    let persona = createDefaultPersona()["agreeableness"];
    persona = updatePersonaKalman(persona, 0.0, 0.02, "core");
    assert.ok((persona.value as number) >= 0.0 && (persona.value as number) <= 1.0);

    persona = updatePersonaKalman(persona, 1.0, 0.02, "core");
    assert.ok((persona.value as number) >= 0.0 && (persona.value as number) <= 1.0);
  });

  test("combining 10 noisy evidence items respects 0.5 * min(R) ceiling", () => {
    const noisyItems = Array.from({ length: 10 }, (_, i) => ({
      score: 0.6 + 0.02 * i,
      noiseR: 0.04, // min R is 0.04
    }));

    const { combinedScore, combinedR } = combineConversationEvidence(noisyItems);
    assert.ok(combinedScore >= 0.6 && combinedScore <= 0.8);
    // Noise cannot be reduced below 0.5 * 0.04 = 0.02 regardless of number of observations
    assert.ok(combinedR >= 0.02);
  });
});
