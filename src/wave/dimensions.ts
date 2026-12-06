/**
 * Wave Matchmaking Engine — 37 Dimensions Specification
 */

export type DimensionClass = "fact" | "situational" | "life_goal" | "values" | "core" | "lifestyle";
export type PreferenceType = "target" | "min" | "range" | "allowed";

export interface DimensionMeta {
  index: number;
  key: string;
  anchor0: string;
  anchor1: string;
  prefType: PreferenceType;
  class: DimensionClass;
  defaultImportance: number;
  required: boolean;   // R flag
  sensitive: boolean;  // S flag (opt-in only)
  observed: boolean;   // O flag (score from conversation behavior)
  normalized: boolean; // N flag (percentile normalized)
}

export const DIMENSIONS: Record<string, DimensionMeta> = {
  age: {
    index: 1, key: "age", anchor0: "younger", anchor1: "older",
    prefType: "range", class: "fact", defaultImportance: 0.9,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  height: {
    index: 2, key: "height", anchor0: "shorter", anchor1: "taller",
    prefType: "range", class: "fact", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  location_mobility: {
    index: 3, key: "location_mobility", anchor0: "fixed in place", anchor1: "fully willing to relocate",
    prefType: "range", class: "situational", defaultImportance: 0.9,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  education_level: {
    index: 4, key: "education_level", anchor0: "no formal degree", anchor1: "doctorate",
    prefType: "target", class: "fact", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  cultural_background: {
    index: 5, key: "cultural_background", anchor0: "category", anchor1: "category",
    prefType: "allowed", class: "fact", defaultImportance: 0.5,
    required: false, sensitive: true, observed: false, normalized: false,
  },
  relationship_intent: {
    index: 6, key: "relationship_intent", anchor0: "casual", anchor1: "marriage-oriented",
    prefType: "allowed", class: "life_goal", defaultImportance: 1.0,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  wants_children: {
    index: 7, key: "wants_children", anchor0: "definitely not", anchor1: "definitely yes",
    prefType: "allowed", class: "life_goal", defaultImportance: 1.0,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  family_orientation: {
    index: 8, key: "family_orientation", anchor0: "independent of family", anchor1: "family-centered decisions",
    prefType: "target", class: "values", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  political_orientation: {
    index: 9, key: "political_orientation", anchor0: "progressive", anchor1: "conservative",
    prefType: "target", class: "values", defaultImportance: 0.9,
    required: false, sensitive: true, observed: false, normalized: false,
  },
  religiosity: {
    index: 10, key: "religiosity", anchor0: "secular", anchor1: "devout",
    prefType: "target", class: "values", defaultImportance: 0.9,
    required: false, sensitive: true, observed: false, normalized: false,
  },
  gender_role_attitudes: {
    index: 11, key: "gender_role_attitudes", anchor0: "egalitarian", anchor1: "traditional",
    prefType: "target", class: "values", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  intellectual_openness: {
    index: 12, key: "intellectual_openness", anchor0: "practical", anchor1: "deeply curious about ideas",
    prefType: "target", class: "core", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  ambition: {
    index: 13, key: "ambition", anchor0: "low career priority", anchor1: "career-first",
    prefType: "target", class: "life_goal", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  spending_style: {
    index: 14, key: "spending_style", anchor0: "tightwad", anchor1: "spendthrift",
    prefType: "target", class: "lifestyle", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  extraversion: {
    index: 15, key: "extraversion", anchor0: "introverted", anchor1: "extraverted",
    prefType: "target", class: "core", defaultImportance: 0.3,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  agreeableness: {
    index: 16, key: "agreeableness", anchor0: "antagonistic", anchor1: "warm and cooperative",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  conscientiousness: {
    index: 17, key: "conscientiousness", anchor0: "disorganized", anchor1: "reliable and organized",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  emotional_stability: {
    index: 18, key: "emotional_stability", anchor0: "reactive and anxious", anchor1: "calm and steady",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  honesty_humility: {
    index: 19, key: "honesty_humility", anchor0: "manipulative and entitled", anchor1: "sincere and modest",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  sensation_seeking: {
    index: 20, key: "sensation_seeking", anchor0: "prefers routine", anchor1: "seeks thrills and novelty",
    prefType: "target", class: "core", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  assertiveness: {
    index: 21, key: "assertiveness", anchor0: "accommodating", anchor1: "dominant",
    prefType: "target", class: "core", defaultImportance: 0.3,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  attachment_security: {
    index: 22, key: "attachment_security", anchor0: "anxious about abandonment", anchor1: "secure",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  comfort_with_closeness: {
    index: 23, key: "comfort_with_closeness", anchor0: "avoidant", anchor1: "comfortable with closeness",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  desired_closeness: {
    index: 24, key: "desired_closeness", anchor0: "wants high autonomy", anchor1: "wants high togetherness",
    prefType: "target", class: "values", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  physical_affection: {
    index: 25, key: "physical_affection", anchor0: "low desire for touch", anchor1: "high desire for touch",
    prefType: "target", class: "lifestyle", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  responsiveness: {
    index: 26, key: "responsiveness", anchor0: "self-focused", anchor1: "attentive and validating",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: true, normalized: true,
  },
  conflict_engagement: {
    index: 27, key: "conflict_engagement", anchor0: "avoids conflict", anchor1: "confronts directly",
    prefType: "target", class: "core", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: true,
  },
  respectfulness: {
    index: 28, key: "respectfulness", anchor0: "contemptuous", anchor1: "respectful",
    prefType: "min", class: "core", defaultImportance: 0.9,
    required: false, sensitive: false, observed: true, normalized: true,
  },
  humor_production: {
    index: 29, key: "humor_production", anchor0: "rarely jokes", anchor1: "frequently funny",
    prefType: "target", class: "core", defaultImportance: 0.6,
    required: false, sensitive: false, observed: true, normalized: true,
  },
  humor_appreciation: {
    index: 30, key: "humor_appreciation", anchor0: "rarely laughs", anchor1: "laughs easily",
    prefType: "target", class: "core", defaultImportance: 0.6,
    required: false, sensitive: false, observed: true, normalized: true,
  },
  alcohol_use: {
    index: 31, key: "alcohol_use", anchor0: "never drinks", anchor1: "drinks heavily",
    prefType: "range", class: "lifestyle", defaultImportance: 0.9,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  smoking: {
    index: 32, key: "smoking", anchor0: "never", anchor1: "daily",
    prefType: "allowed", class: "lifestyle", defaultImportance: 1.0,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  recreational_drugs: {
    index: 33, key: "recreational_drugs", anchor0: "never", anchor1: "regularly",
    prefType: "allowed", class: "lifestyle", defaultImportance: 1.0,
    required: true, sensitive: false, observed: false, normalized: false,
  },
  chronotype: {
    index: 34, key: "chronotype", anchor0: "morning person", anchor1: "night person",
    prefType: "target", class: "lifestyle", defaultImportance: 0.3,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  physical_activity: {
    index: 35, key: "physical_activity", anchor0: "sedentary", anchor1: "very active",
    prefType: "target", class: "lifestyle", defaultImportance: 0.6,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  diet: {
    index: 36, key: "diet", anchor0: "category", anchor1: "category",
    prefType: "allowed", class: "fact", defaultImportance: 0.5,
    required: false, sensitive: false, observed: false, normalized: false,
  },
  sexual_desire: {
    index: 37, key: "sexual_desire", anchor0: "low", anchor1: "high",
    prefType: "target", class: "lifestyle", defaultImportance: 0.6,
    required: false, sensitive: true, observed: false, normalized: false,
  },
};

/** Class drift rate Q per week */
export const CLASS_DRIFT_Q: Record<DimensionClass, number> = {
  core: 0.0005,
  values: 0.001,
  life_goal: 0.002,
  lifestyle: 0.005,
  situational: 0.02,
  fact: 0.0,
};

/** Noise level R by evidence type */
export const EVIDENCE_NOISE_R: Record<string, number> = {
  explicit_statement: 0.02,
  observed_in_conversation_O: 0.04,
  self_description: 0.05,
  behavioral_anecdote: 0.06,
  third_party_report: 0.08,
  observed_in_conversation_non_O: 0.08,
  offhand_or_indirect: 0.12,
};

/** Category bin mappers for allowed-type dimensions */
export function getCategoryBin(dimension: string, value: number | string): string {
  if (typeof value === "string") return value.toLowerCase();

  switch (dimension) {
    case "relationship_intent":
      if (value < 0.25) return "casual";
      if (value < 0.5) return "exploring";
      if (value < 0.75) return "serious";
      return "marriage-oriented";

    case "wants_children":
      if (value < 0.33) return "no";
      if (value < 0.67) return "unsure";
      return "yes";

    case "smoking":
    case "recreational_drugs":
      if (value === 0) return "never";
      if (value <= 0.5) return "occasionally";
      return "regularly";

    default:
      return String(value);
  }
}

