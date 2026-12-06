import type { PersonaProfile } from "./persona.js";
import {
  type PreferenceProfile,
  updatePreferenceImportanceWeights,
  updateRevealedTargets,
} from "./preferences.js";

export type OutcomeLevel = 1 | 2 | 3 | 4 | 5;

export interface FeedbackEvent {
  user: string;
  match: string;
  outcome_level: OutcomeLevel;
  y: 0 | 1; // 1 = accepted / positive, 0 = declined / negative
  decline_reason?: string;
  matchPersona?: PersonaProfile;
  dimensionFits?: Record<string, number>;
}

export interface ProcessFeedbackOutput {
  user: string;
  match: string;
  outcome_level: OutcomeLevel;
  y: 0 | 1;
  decline_reason_evidence?: Array<{ dimension: string; quote: string }>;
  importance_updates: Record<string, { from: number; to: number }>;
  target_updates: Record<string, { from: number; to: number }>;
}

/**
 * Section 10: MODE: PROCESS_FEEDBACK
 */
export function processFeedback(
  event: FeedbackEvent,
  userPreferences: PreferenceProfile,
): ProcessFeedbackOutput {
  const importanceUpdates: Record<string, { from: number; to: number }> = {};
  const targetUpdates: Record<string, { from: number; to: number }> = {};

  // Track previous values
  const prevImportance: Record<string, number> = {};
  const prevTargets: Record<string, number> = {};

  for (const [key, pref] of Object.entries(userPreferences)) {
    prevImportance[key] = pref.importance;
    if (pref.target !== undefined) prevTargets[key] = pref.target;
  }

  // Level 1 & 2: Update personal preferences
  if (event.outcome_level <= 2) {
    // If accepted and candidate persona is provided, update revealed targets
    if (event.y === 1 && event.matchPersona) {
      updateRevealedTargets(userPreferences, event.matchPersona, 0.1);
    }

    // Update importance weights via online logistic regression if dimension fits are provided
    if (event.dimensionFits) {
      updatePreferenceImportanceWeights(userPreferences, event.dimensionFits, event.y);
    }
  }

  // Calculate changes
  for (const [key, pref] of Object.entries(userPreferences)) {
    if (Math.abs(pref.importance - prevImportance[key]) > 0.001) {
      importanceUpdates[key] = {
        from: Math.round(prevImportance[key] * 100) / 100,
        to: Math.round(pref.importance * 100) / 100,
      };
    }
    if (pref.target !== undefined && prevTargets[key] !== undefined) {
      if (Math.abs(pref.target - prevTargets[key]) > 0.001) {
        targetUpdates[key] = {
          from: Math.round(prevTargets[key] * 100) / 100,
          to: Math.round(pref.target * 100) / 100,
        };
      }
    }
  }

  const declineEvidence = event.decline_reason
    ? [{ dimension: "general_feedback", quote: event.decline_reason }]
    : undefined;

  return {
    user: event.user,
    match: event.match,
    outcome_level: event.outcome_level,
    y: event.y,
    decline_reason_evidence: declineEvidence,
    importance_updates: importanceUpdates,
    target_updates: targetUpdates,
  };
}

