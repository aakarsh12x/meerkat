import { DIMENSIONS, getCategoryBin } from "./dimensions.js";
import type { PersonaProfile } from "./persona.js";
import type { PreferenceProfile } from "./preferences.js";

export interface UserContext {
  id: string;
  gender: string;
  seekingGenders: string[];
  lat: number;
  lon: number;
  optInSensitive: Record<string, boolean>; // e.g. cultural_background, political_orientation, religiosity, sexual_desire
  priorIntroductions: string[];
  blockedUsers: string[];
  declinedUsers: string[];
  persona: PersonaProfile;
  preferences: PreferenceProfile;
}

export interface DimensionContribution {
  dimension: string;
  fit: number;
  weight: number;
}

export interface PairRuleAdjustment {
  rule: string;
  adjustment: number;
}

export interface ScorePairResult {
  pair: [string, string];
  eligible: boolean;
  ineligibilityReason?: string;
  oneWay?: {
    A_to_B: number;
    B_to_A: number;
  };
  coverage?: {
    A_to_B: number;
    B_to_A: number;
  };
  pairRulesApplied?: PairRuleAdjustment[];
  mutual?: number;
  topContributors?: DimensionContribution[];
  biggestGaps?: DimensionContribution[];
}

/**
 * Section 7.2: Fit calculation for a single dimension (how well B's persona fits A's preference).
 */
export function calculateDimensionFit(
  dimKey: string,
  personaValue: number | string,
  pref: {
    type: string;
    target?: number;
    tolerance?: number;
    min?: number;
    range?: [number, number];
    allowed?: string[];
  },
): number {
  if (pref.type === "target") {
    const x = typeof personaValue === "number" ? personaValue : 0.5;
    const target = pref.target ?? 0.5;
    const tol = Math.max(pref.tolerance ?? 0.25, 0.05);
    return Math.exp(-Math.pow(x - target, 2) / (2 * Math.pow(tol, 2)));
  }

  if (pref.type === "min") {
    const x = typeof personaValue === "number" ? personaValue : 0.5;
    const minVal = pref.min ?? 0.4;
    if (x >= minVal) return 1.0;
    return Math.max(0, 1.0 - (minVal - x) / 0.2);
  }

  if (pref.type === "range") {
    const x = typeof personaValue === "number" ? personaValue : 0.5;
    const [low, high] = pref.range ?? [0, 1];
    if (x >= low && x <= high) return 1.0;
    const dist = x < low ? low - x : x - high;
    return Math.exp(-Math.pow(dist / 0.15, 2) / 2);
  }

  if (pref.type === "allowed") {
    const bin = getCategoryBin(dimKey, personaValue);
    if (!pref.allowed || pref.allowed.length === 0) return 1.0;
    const normalizedAllowed = pref.allowed.map((s) => s.toLowerCase());
    return normalizedAllowed.includes(bin) ? 1.0 : 0.0;
  }

  return 0.5;
}

/**
 * Section 7.1: Eligibility and Hard Filters in both directions.
 */
export function checkPairEligibility(
  userA: UserContext,
  userB: UserContext,
  distanceKm: number,
): { eligible: boolean; reason?: string } {
  // 1. Gender & orientation
  if (!userA.seekingGenders.includes(userB.gender) || !userB.seekingGenders.includes(userA.gender)) {
    return { eligible: false, reason: "Gender/orientation settings do not match" };
  }

  // 2. Prior introductions, blocks, reports, declines
  if (
    userA.priorIntroductions.includes(userB.id) ||
    userB.priorIntroductions.includes(userA.id) ||
    userA.blockedUsers.includes(userB.id) ||
    userB.blockedUsers.includes(userA.id) ||
    userA.declinedUsers.includes(userB.id) ||
    userB.declinedUsers.includes(userA.id)
  ) {
    return { eligible: false, reason: "Prior interaction or block exists between users" };
  }

  // 3. Distance check against pref_distance
  const prefDistA = userA.preferences["pref_distance"]?.range?.[1] ?? 50;
  const prefDistB = userB.preferences["pref_distance"]?.range?.[1] ?? 50;
  if (distanceKm > Math.min(prefDistA, prefDistB)) {
    return { eligible: false, reason: `Distance ${distanceKm} km exceeds acceptable range` };
  }

  // 4. R-flagged dimensions required for both users
  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    if (!meta.required) continue;
    const pA = userA.persona[key];
    const pB = userB.persona[key];
    const okA = pA && (pA.source === "stated" || pA.source === "verified" || pA.confidence >= 0.8);
    const okB = pB && (pB.source === "stated" || pB.source === "verified" || pB.confidence >= 0.8);
    if (!okA || !okB) {
      return { eligible: false, reason: `Required dimension ${key} not sufficiently known` };
    }
  }

  // 5. Allowed categorical filters (both directions)
  const allowedCheckDims = ["relationship_intent", "wants_children", "smoking", "recreational_drugs", "diet"];
  for (const dim of allowedCheckDims) {
    const prefA = userA.preferences[`pref_${dim}`];
    const personaB = userB.persona[dim];
    if (prefA && prefA.allowed && prefA.allowed.length > 0 && personaB) {
      const binB = getCategoryBin(dim, personaB.value);
      if (!prefA.allowed.map((s) => s.toLowerCase()).includes(binB)) {
        return { eligible: false, reason: `${dim} dealbreaker in direction A -> B` };
      }
    }

    const prefB = userB.preferences[`pref_${dim}`];
    const personaA = userA.persona[dim];
    if (prefB && prefB.allowed && prefB.allowed.length > 0 && personaA) {
      const binA = getCategoryBin(dim, personaA.value);
      if (!prefB.allowed.map((s) => s.toLowerCase()).includes(binA)) {
        return { eligible: false, reason: `${dim} dealbreaker in direction B -> A` };
      }
    }
  }

  // Cultural background if opted in
  if (userA.optInSensitive["cultural_background"] && userA.preferences["pref_cultural_background"]?.allowed?.length) {
    const binB = getCategoryBin("cultural_background", userB.persona["cultural_background"]?.value ?? "unknown");
    if (!userA.preferences["pref_cultural_background"].allowed.includes(binB)) {
      return { eligible: false, reason: "Cultural background mismatch for User A" };
    }
  }
  if (userB.optInSensitive["cultural_background"] && userB.preferences["pref_cultural_background"]?.allowed?.length) {
    const binA = getCategoryBin("cultural_background", userA.persona["cultural_background"]?.value ?? "unknown");
    if (!userB.preferences["pref_cultural_background"].allowed.includes(binA)) {
      return { eligible: false, reason: "Cultural background mismatch for User B" };
    }
  }

  return { eligible: true };
}

/**
 * Section 7.3: Computes One-Way score and coverage from User A to User B.
 */
export function calculateOneWayScore(
  userA: UserContext,
  userB: UserContext,
): { oneWay: number; coverage: number; fits: Record<string, number>; weights: Record<string, number> } {
  let sumWeightFit = 0;
  let sumWeight = 0;
  let sumImportance = 0;

  const fits: Record<string, number> = {};
  const weights: Record<string, number> = {};

  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    if (meta.prefType === "allowed" && meta.required) continue; // Enforced in hard filters

    // Check sensitive dimensions opt-in
    if (meta.sensitive && !userA.optInSensitive[key]) continue;

    const prefKey = `pref_${key}`;
    const prefA = userA.preferences[prefKey];
    const personaB = userB.persona[key];
    if (!prefA || !personaB) continue;

    const fit = calculateDimensionFit(key, personaB.value, prefA);
    const confB = personaB.confidence;
    const importanceA = prefA.importance;
    const w = importanceA * confB;

    fits[key] = fit;
    weights[key] = w;

    // Soft Dealbreaker rule:
    // If importance_A,d >= 0.9, fit_d < 0.2, confidence_B,d >= 0.6,
    // and is either a min type or a target type with tolerance <= 0.1 => one_way = 0
    const isTargetTight = prefA.type === "target" && (prefA.tolerance ?? 0.25) <= 0.1;
    const isMinType = prefA.type === "min";
    if (importanceA >= 0.9 && fit < 0.2 && confB >= 0.6 && (isMinType || isTargetTight)) {
      return { oneWay: 0, coverage: 1.0, fits, weights };
    }

    sumWeightFit += w * fit;
    sumWeight += w;
    sumImportance += importanceA;
  }

  const coverage = sumImportance > 0 ? sumWeight / sumImportance : 0;
  const rawScore = sumWeight > 0 ? sumWeightFit / sumWeight : 0.5;
  const oneWay = coverage * rawScore + (1 - coverage) * 0.5;

  return {
    oneWay: Math.round(oneWay * 10000) / 10000,
    coverage: Math.round(coverage * 10000) / 10000,
    fits,
    weights,
  };
}

/**
 * Section 7.5: Evaluates psychological pair rules between User A and User B.
 */
export function evaluatePairRules(
  personaA: PersonaProfile,
  personaB: PersonaProfile,
): PairRuleAdjustment[] {
  const adjustments: PairRuleAdjustment[] = [];

  const getConf = (p: PersonaProfile, key: string) => p[key]?.confidence ?? 0;
  const getVal = (p: PersonaProfile, key: string) => (typeof p[key]?.value === "number" ? (p[key].value as number) : 0.5);

  // Anxious-avoidant trap: one person's attachment_security < 0.3 and other's comfort_with_closeness < 0.3
  const confAttachA = getConf(personaA, "attachment_security");
  const confCloseB = getConf(personaB, "comfort_with_closeness");
  const confAttachB = getConf(personaB, "attachment_security");
  const confCloseA = getConf(personaA, "comfort_with_closeness");

  if (
    (confAttachA >= 0.5 && confCloseB >= 0.5 && getVal(personaA, "attachment_security") < 0.3 && getVal(personaB, "comfort_with_closeness") < 0.3) ||
    (confAttachB >= 0.5 && confCloseA >= 0.5 && getVal(personaB, "attachment_security") < 0.3 && getVal(personaA, "comfort_with_closeness") < 0.3)
  ) {
    adjustments.push({ rule: "Anxious-avoidant trap", adjustment: -0.10 });
  }

  // Demand-withdraw risk: |conflict_engagement_A - conflict_engagement_B| > 0.5
  if (getConf(personaA, "conflict_engagement") >= 0.5 && getConf(personaB, "conflict_engagement") >= 0.5) {
    if (Math.abs(getVal(personaA, "conflict_engagement") - getVal(personaB, "conflict_engagement")) > 0.5) {
      adjustments.push({ rule: "Demand-withdraw risk", adjustment: -0.05 });
    }
  }

  // Dominance clash: both assertiveness > 0.8
  if (getConf(personaA, "assertiveness") >= 0.5 && getConf(personaB, "assertiveness") >= 0.5) {
    if (getVal(personaA, "assertiveness") > 0.8 && getVal(personaB, "assertiveness") > 0.8) {
      adjustments.push({ rule: "Dominance clash", adjustment: -0.05 });
    }
  }

  // Humor complement: one person's humor_production > 0.7 and other's humor_appreciation > 0.7
  const confProdA = getConf(personaA, "humor_production");
  const confAppB = getConf(personaB, "humor_appreciation");
  const confProdB = getConf(personaB, "humor_production");
  const confAppA = getConf(personaA, "humor_appreciation");

  if (
    (confProdA >= 0.5 && confAppB >= 0.5 && getVal(personaA, "humor_production") > 0.7 && getVal(personaB, "humor_appreciation") > 0.7) ||
    (confProdB >= 0.5 && confAppA >= 0.5 && getVal(personaB, "humor_production") > 0.7 && getVal(personaA, "humor_appreciation") > 0.7)
  ) {
    adjustments.push({ rule: "Humor complement", adjustment: 0.03 });
  }

  return adjustments;
}

/**
 * Section 7: SCORE_PAIR mode implementation.
 */
export function scorePair(
  userA: UserContext,
  userB: UserContext,
  distanceKm: number,
): ScorePairResult {
  const eligibility = checkPairEligibility(userA, userB, distanceKm);
  if (!eligibility.eligible) {
    return {
      pair: [userA.id, userB.id],
      eligible: false,
      ineligibilityReason: eligibility.reason,
    };
  }

  const dirAB = calculateOneWayScore(userA, userB);
  const dirBA = calculateOneWayScore(userB, userA);

  if (dirAB.coverage < 0.4 || dirBA.coverage < 0.4) {
    return {
      pair: [userA.id, userB.id],
      eligible: false,
      ineligibilityReason: "insufficient_profile",
      coverage: { A_to_B: dirAB.coverage, B_to_A: dirBA.coverage },
    };
  }

  // Mutual score is the minimum of both directions
  let mutual = Math.min(dirAB.oneWay, dirBA.oneWay);

  // Apply pair rules
  const pairRules = evaluatePairRules(userA.persona, userB.persona);
  for (const r of pairRules) {
    mutual += r.adjustment;
  }
  mutual = Math.min(1.0, Math.max(0.0, mutual));

  // Identify top contributors and biggest gaps
  const contributors: DimensionContribution[] = [];
  const gaps: DimensionContribution[] = [];

  for (const [key, fit] of Object.entries(dirAB.fits)) {
    const w = dirAB.weights[key] ?? 0;
    if (w > 0.2) {
      if (fit >= 0.75) {
        contributors.push({ dimension: key, fit: Math.round(fit * 100) / 100, weight: Math.round(w * 100) / 100 });
      } else if (fit <= 0.4) {
        gaps.push({ dimension: key, fit: Math.round(fit * 100) / 100, weight: Math.round(w * 100) / 100 });
      }
    }
  }

  contributors.sort((a, b) => b.weight * b.fit - a.weight * a.fit);
  gaps.sort((a, b) => b.weight * (1 - a.fit) - a.weight * (1 - b.fit));

  const eligible = mutual >= 0.60;

  return {
    pair: [userA.id, userB.id],
    eligible,
    oneWay: { A_to_B: dirAB.oneWay, B_to_A: dirBA.oneWay },
    coverage: { A_to_B: dirAB.coverage, B_to_A: dirBA.coverage },
    pairRulesApplied: pairRules,
    mutual: Math.round(mutual * 10000) / 10000,
    topContributors: contributors.slice(0, 5),
    biggestGaps: gaps.slice(0, 3),
  };
}

