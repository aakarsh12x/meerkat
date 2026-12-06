import { DIMENSIONS, EVIDENCE_NOISE_R } from "./dimensions.js";

export type EvidenceType =
  | "explicit_statement"
  | "observed_in_conversation"
  | "self_description"
  | "behavioral_anecdote"
  | "third_party_report"
  | "offhand_or_indirect";

export interface PersonaEvidenceItem {
  dimension: string;
  level: 1 | 2 | 3 | 4 | 5;
  score: number;
  evidence_type: EvidenceType;
  quotes: string[];
  reasoning: string;
}

export interface PreferenceEvidenceItem {
  dimension: string;
  type: "target" | "min" | "range" | "allowed";
  target?: number;
  tolerance?: number;
  min?: number;
  range?: [number, number];
  allowed?: string[];
  importance: number;
  strength_phrase: string;
  quotes: string[];
}

export interface FactEvidenceItem {
  dimension: string;
  value: string | number;
  quotes: string[];
}

export interface AnalyzeConversationOutput {
  conversation_id: string;
  persona_evidence: PersonaEvidenceItem[];
  preference_evidence: PreferenceEvidenceItem[];
  facts: FactEvidenceItem[];
  insufficient: string[];
  safety_flags: string[];
}

export const RUBRIC_LEVEL_SCORES: Record<number, number> = {
  1: 0.1,
  2: 0.3,
  3: 0.5,
  4: 0.7,
  5: 0.9,
};

export const STRENGTH_PHRASE_MAPPINGS: Array<{
  phraseRegex: RegExp;
  importance: number;
  tolerance: number;
}> = [
  { phraseRegex: /\b(dealbreaker|never|non-negotiable|must|strictly)\b/i, importance: 1.0, tolerance: 0.10 },
  { phraseRegex: /\b(really important|very important|matters a lot)\b/i, importance: 0.8, tolerance: 0.15 },
  { phraseRegex: /\b(prefer|ideally|i like|rather)\b/i, importance: 0.5, tolerance: 0.25 },
  { phraseRegex: /\b(would be nice|bonus|plus)\b/i, importance: 0.3, tolerance: 0.35 },
  { phraseRegex: /\b(doesn't matter|don't care|no preference)\b/i, importance: 0.1, tolerance: 0.50 },
];

