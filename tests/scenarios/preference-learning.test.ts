import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createDefaultPersona,
  createDefaultPreferences,
  updatePreferenceImportanceWeights,
  updateRevealedTargets,
} from "../../src/wave/index.js";

describe("Scenario: Preference Learning & Logistic Adaptation", () => {
  test("revealed preferences track partner trait trends across 15 accepted introductions", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);

    // Initial preference for intellectual_openness: target = 0.5, tol = 0.25
    assert.equal(prefs["pref_intellectual_openness"].target, 0.5);

    // User accepts 15 matches who are all highly intellectually curious (0.9)
    for (let i = 0; i < 15; i++) {
      const matchPersona = createDefaultPersona();
      matchPersona["intellectual_openness"] = {
        value: 0.9,
        variance: 0.005,
        confidence: 0.85,
        source: "evidence",
        updatedAt: new Date(),
      };
      updateRevealedTargets(prefs, matchPersona, 0.1);
    }

    const finalTarget = prefs["pref_intellectual_openness"].target!;
    const finalTol = prefs["pref_intellectual_openness"].tolerance!;

    // Target should have moved substantially toward 0.9
    assert.ok(finalTarget > 0.8, `Expected target > 0.8, got ${finalTarget}`);
    // Tolerance must remain bounded within [0.05, 0.5]
    assert.ok(finalTol >= 0.05 && finalTol <= 0.5, `Tolerance ${finalTol} out of bounds`);
  });

  test("logistic regression boosts importance of traits with discriminative signal", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);
    const initialValuesImportance = prefs["pref_family_orientation"].importance;

    const state = { bias: 0 };

    // Simulate 10 decisions: accept when family_orientation fit is 1.0, decline when 0.0
    for (let i = 0; i < 10; i++) {
      // Accept high fit
      updatePreferenceImportanceWeights(prefs, { family_orientation: 1.0 }, 1, state);
      // Decline low fit
      updatePreferenceImportanceWeights(prefs, { family_orientation: 0.0 }, 0, state);
    }

    const updatedImp = prefs["pref_family_orientation"].importance;
    assert.ok(updatedImp > initialValuesImportance, "Discriminative trait importance should increase");
    assert.ok(updatedImp <= 1.0, "Weight must not exceed 1.0");
  });

  test("pull toward stated importance prevents a few atypical decisions from erasing stated priorities", () => {
    const persona = createDefaultPersona();
    const prefs = createDefaultPreferences(persona);
    prefs["pref_religiosity"].importance = 0.95;
    prefs["pref_religiosity"].importanceStated = 0.95;

    const state = { bias: 0 };

    // User accepts a rare match with low religiosity fit (fit = 0.1)
    updatePreferenceImportanceWeights(prefs, { religiosity: 0.1 }, 1, state, 0.05, 0.5);

    // Stated pull prevents weight from collapsing drastically
    assert.ok(prefs["pref_religiosity"].importance >= 0.85, "Weight should resist single anomaly due to stated pull");
  });
});

