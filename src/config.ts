import type { Config, FieldConfig, KeywordField } from "./types.js";

/**
 * Field comparison strategies:
 * - "similar": compares user self keywords vs candidate self keywords (shared interests, lifestyle, values).
 * - "complementary": compares user seeking keywords vs candidate self keywords (what I seek vs who you are).
 */
export const FIELDS: Record<KeywordField, FieldConfig> = {
  interest: { mode: "similar", weight: 1.0 },
  lifestyle: { mode: "similar", weight: 1.5 },
  values: { mode: "similar", weight: 2.0 },
  trait: { mode: "complementary", weight: 1.5 },
};

export const DEFAULT_CONFIG: Config = {
  candidatePool: 300,
  simFloor: 0.35,
  shrinkK: 3,
  shrinkPrior: 0.25,
  likedYouBoost: 0.05,
  exposureAlpha: 0.15,
  recencyHalfLifeDays: 14,
  mmrLambda: 0.8,
  activeWithinDays: 30,
  explainMinSim: 0.6,
  maxReasons: 3,
};

