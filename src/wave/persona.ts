import { CLASS_DRIFT_Q, DIMENSIONS, type DimensionClass } from "./dimensions.js";

export type PersonaSource = "prior" | "evidence" | "stated" | "verified";

export interface PersonaEntry {
  value: number | string;
  variance: number;
  confidence: number;
  source: PersonaSource;
  updatedAt: Date;
}

export type PersonaProfile = Record<string, PersonaEntry>;

export interface RawEvidenceItem {
  dimension: string;
  score: number;
  noiseR: number;
  runAgreement?: number; // (0, 1] defaults to 1.0
}

/**
 * Initializes a default persona profile across all 37 dimensions.
 */
export function createDefaultPersona(): PersonaProfile {
  const profile: PersonaProfile = {};
  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    if (meta.prefType === "allowed" || meta.class === "fact") {
      profile[key] = {
        value: "unknown",
        variance: 0.0625,
        confidence: 0,
        source: "prior",
        updatedAt: new Date(),
      };
    } else {
      profile[key] = {
        value: 0.5,
        variance: 0.0625, // sigma0 = 0.25
        confidence: 0,
        source: "prior",
        updatedAt: new Date(),
      };
    }
  }
  return profile;
}

/**
 * Section 5.2: Combines multiple evidence items from a single conversation into one observation.
 */
export function combineConversationEvidence(items: Array<{ score: number; noiseR: number }>): {
  combinedScore: number;
  combinedR: number;
} {
  if (items.length === 0) {
    throw new Error("No evidence items to combine");
  }
  if (items.length === 1) {
    return { combinedScore: items[0].score, combinedR: items[0].noiseR };
  }

  let sumWeightedScores = 0;
  let sumInvR = 0;
  let minR = Infinity;

  for (const item of items) {
    const invR = 1 / item.noiseR;
    sumWeightedScores += item.score * invR;
    sumInvR += invR;
    if (item.noiseR < minR) minR = item.noiseR;
  }

  const combinedScore = sumWeightedScores / sumInvR;
  const combinedR = Math.max(0.5 * minR, 1 / sumInvR);

  return { combinedScore, combinedR };
}

/**
 * Section 5.4: One-dimensional Kalman filter update formula.
 */
export function updatePersonaKalman(
  current: PersonaEntry,
  observedScore: number,
  evidenceNoiseR: number,
  dimensionClass: DimensionClass,
  runAgreement = 1.0,
  now = new Date(),
): PersonaEntry {
  const mean = typeof current.value === "number" ? current.value : 0.5;
  const currentVar = current.variance > 0 ? current.variance : 0.0625;

  // 1. Predict step: uncertainty grows over time
  const msPassed = Math.max(0, now.getTime() - current.updatedAt.getTime());
  const weeks = msPassed / (7 * 86_400_000);
  const qClass = CLASS_DRIFT_Q[dimensionClass] ?? 0.001;
  const varMinus = currentVar + qClass * weeks;

  // 2. Adjust noise for run agreement
  const agreement = Math.min(1, Math.max(0.1, runAgreement));
  let R = evidenceNoiseR / agreement;

  // 3. Discount big surprises against a confident belief
  const z = (observedScore - mean) / Math.sqrt(varMinus + R);
  if (Math.abs(z) > 2) {
    R = R * Math.pow(z / 2, 2);
  }

  // 4. Kalman Gain
  const K = varMinus / (varMinus + R);

  // 5. Update mean and variance
  const newMean = Math.min(1, Math.max(0, mean + K * (observedScore - mean)));
  const newVar = (1 - K) * varMinus;

  // 6. Confidence tracking
  const confidence = Math.min(1, Math.max(0, 1 - Math.sqrt(newVar) / 0.25));

  return {
    value: Math.round(newMean * 10000) / 10000,
    variance: Math.round(newVar * 1000000) / 1000000,
    confidence: Math.round(confidence * 1000) / 1000,
    source: "evidence",
    updatedAt: now,
  };
}

