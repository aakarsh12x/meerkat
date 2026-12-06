import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  dot,
  normalize,
} from "../../src/embeddings/formulation.js";
import {
  createDefaultPersona,
  createDefaultPreferences,
  scorePair,
  updatePersonaKalman,
  type UserContext,
} from "../../src/wave/index.js";

describe("Scenario: Performance & Micro-Benchmarks", () => {
  test("10,000 Kalman filter updates execute in under 100ms", () => {
    let entry = createDefaultPersona()["emotional_stability"];
    const baseDate = new Date();

    const t0 = performance.now();
    for (let i = 0; i < 10_000; i++) {
      entry = updatePersonaKalman(
        entry,
        0.5 + 0.3 * Math.sin(i),
        0.05,
        "core",
        1.0,
        baseDate,
      );
    }
    const elapsed = performance.now() - t0;

    assert.ok(elapsed < 100, `10,000 Kalman updates took ${elapsed.toFixed(2)}ms (expected < 100ms)`);
  });

  test("1,000 full SCORE_PAIR evaluations execute in under 250ms", () => {
    function makeUser(id: string): UserContext {
      const persona = createDefaultPersona();
      persona["age"] = { value: 30, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
      persona["location_mobility"] = { value: 0.5, variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
      persona["relationship_intent"] = { value: "serious", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
      persona["wants_children"] = { value: "yes", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
      persona["smoking"] = { value: "never", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };
      persona["recreational_drugs"] = { value: "never", variance: 0, confidence: 1.0, source: "stated", updatedAt: new Date() };

      const preferences = createDefaultPreferences(persona);
      preferences["pref_relationship_intent"].allowed = ["serious"];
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
        gender: "person",
        seekingGenders: ["person"],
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

    const u1 = makeUser("u1");
    const u2 = makeUser("u2");

    const t0 = performance.now();
    for (let i = 0; i < 1_000; i++) {
      scorePair(u1, u2, 10);
    }
    const elapsed = performance.now() - t0;

    assert.ok(elapsed < 250, `1,000 pair evaluations took ${elapsed.toFixed(2)}ms (expected < 250ms)`);
  });

  test("50,000 1024-dimensional vector dot-products execute in under 100ms", () => {
    const v1 = normalize(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i)));
    const v2 = normalize(Float32Array.from({ length: 1024 }, (_, i) => Math.cos(i)));

    const t0 = performance.now();
    let sum = 0;
    for (let i = 0; i < 50_000; i++) {
      sum += dot(v1, v2);
    }
    const elapsed = performance.now() - t0;

    assert.ok(!Number.isNaN(sum));
    assert.ok(elapsed < 100, `50,000 vector dot-products took ${elapsed.toFixed(2)}ms (expected < 100ms)`);
  });
});

