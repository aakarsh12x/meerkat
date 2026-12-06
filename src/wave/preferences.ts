import { DIMENSIONS, type PreferenceType } from "./dimensions.js";
import type { PersonaProfile } from "./persona.js";

export type PreferenceSource = "default" | "stated" | "inferred" | "learned";

export interface PreferenceEntry {
  type: PreferenceType;
  target?: number;
  tolerance?: number;
  min?: number;
  range?: [number, number];
  hard?: boolean;
  allowed?: string[];
  importance: number;
  importanceStated: number;
  confidence: number;
  source: PreferenceSource;
}

export type PreferenceProfile = Record<string, PreferenceEntry>;

/**
 * Section 6.1: Generates default preferences before anything is explicitly stated.
 */
export function createDefaultPreferences(persona: PersonaProfile): PreferenceProfile {
  const prefs: PreferenceProfile = {};

  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    const prefKey = `pref_${key}`;

    if (meta.prefType === "target") {
      const personaVal = typeof persona[key]?.value === "number" ? (persona[key].value as number) : 0.5;
      prefs[prefKey] = {
        type: "target",
        target: personaVal,
        tolerance: 0.25,
        importance: meta.defaultImportance,
        importanceStated: meta.defaultImportance,
        confidence: 0.2,
        source: "default",
      };
    } else if (meta.prefType === "min") {
      prefs[prefKey] = {
        type: "min",
        min: 0.4,
        importance: meta.defaultImportance,
        importanceStated: meta.defaultImportance,
        confidence: 0.2,
        source: "default",
      };
    } else if (meta.prefType === "range") {
      prefs[prefKey] = {
        type: "range",
        range: [18, 99],
        hard: meta.required,
        importance: meta.defaultImportance,
        importanceStated: meta.defaultImportance,
        confidence: 0.1,
        source: "default",
      };
    } else if (meta.prefType === "allowed") {
      prefs[prefKey] = {
        type: "allowed",
        allowed: [],
        importance: meta.defaultImportance,
        importanceStated: meta.defaultImportance,
        confidence: 0.1,
        source: "default",
      };
    }
  }

  return prefs;
}

/**
 * Section 6.3: Revealed preference target & tolerance adaptation when user A accepts user B.
 */
export function updateRevealedTargets(
  prefs: PreferenceProfile,
  bPersona: PersonaProfile,
  eta = 0.1,
): void {
  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    if (meta.prefType !== "target") continue;
    const prefKey = `pref_${key}`;
    const pref = prefs[prefKey];
    const bEntry = bPersona[key];

    if (!pref || !bEntry || bEntry.confidence < 0.5 || typeof bEntry.value !== "number") {
      continue;
    }

    const bVal = bEntry.value;
    const currentTarget = pref.target ?? 0.5;
    const currentTol = pref.tolerance ?? 0.25;

    pref.target = currentTarget + eta * (bVal - currentTarget);
    pref.tolerance = Math.min(0.5, Math.max(0.05, currentTol + eta * (Math.abs(bVal - currentTarget) - currentTol)));
    pref.source = "learned";
  }
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, z))));
}

export interface LogisticWeightsState {
  bias: number;
}

/**
 * Section 6.3: Online logistic regression updating preference importance weights upon match decision.
 *
 * @param y 1 if accepted, 0 if declined
 * @param fits Map of dimension fit scores [0, 1]
 */
export function updatePreferenceImportanceWeights(
  prefs: PreferenceProfile,
  fits: Record<string, number>,
  y: 0 | 1,
  state: LogisticWeightsState = { bias: 0 },
  etaW = 0.05,
  lambda = 0.5,
): void {
  let logit = state.bias;
  for (const [key, fit] of Object.entries(fits)) {
    const prefKey = `pref_${key}`;
    const pref = prefs[prefKey];
    if (!pref) continue;
    logit += pref.importance * fit;
  }

  const p = sigmoid(logit);
  const error = y - p;

  // Update bias
  state.bias += etaW * error;

  // Update dimension weights with pull toward importanceStated
  for (const [key, fit] of Object.entries(fits)) {
    const prefKey = `pref_${key}`;
    const pref = prefs[prefKey];
    if (!pref) continue;

    const pull = lambda * (pref.importance - pref.importanceStated);
    const grad = error * fit - pull;
    pref.importance = Math.min(1.0, Math.max(0.0, pref.importance + etaW * grad));
    pref.source = "learned";
  }
}

