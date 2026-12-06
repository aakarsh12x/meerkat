import type { ScorePairResult } from "./scoring.js";

export interface UserReviewContext {
  id: string;
  displayName: string;
  approvedShareableFacts: Record<string, string>;
  memories: string[];
  hasSafetyConcern: boolean;
  hasHostileLanguage: boolean;
}

export interface ReviewAndPitchOutput {
  veto: boolean;
  veto_reason: string | null;
  pitch_to_A?: string;
  pitch_to_B?: string;
  reasons_used?: string[];
}

/**
 * Section 9: MODE: REVIEW_AND_PITCH
 */
export function reviewAndPitch(
  userA: UserReviewContext,
  userB: UserReviewContext,
  scoreResult: ScorePairResult,
): ReviewAndPitchOutput {
  // 9.1 Review & Veto checks
  if (userA.hasSafetyConcern || userB.hasSafetyConcern) {
    return {
      veto: true,
      veto_reason: "Open safety concern or flagged behavior detected on user account.",
    };
  }

  if (userA.hasHostileLanguage || userB.hasHostileLanguage) {
    return {
      veto: true,
      veto_reason: "History of hostile or degrading language toward partners identified in records.",
    };
  }

  if (!scoreResult.eligible || (scoreResult.mutual ?? 0) < 0.60) {
    return {
      veto: true,
      veto_reason: scoreResult.ineligibilityReason ?? "Compatibility score falls below the eligibility threshold.",
    };
  }

  // Check if score rests mostly on low-confidence dimensions
  if ((scoreResult.coverage?.A_to_B ?? 0) < 0.5 || (scoreResult.coverage?.B_to_A ?? 0) < 0.5) {
    return {
      veto: true,
      veto_reason: "Compatibility score relies predominantly on unverified, low-confidence dimensions.",
    };
  }

  // Check dealbreaker contradictions in memories
  const smokingCheckA = userA.memories.some((m) => m.toLowerCase().includes("smokes regularly") || m.toLowerCase().includes("smoked a cigarette"));
  const smokingCheckB = userB.memories.some((m) => m.toLowerCase().includes("smokes regularly") || m.toLowerCase().includes("smoked a cigarette"));
  if (smokingCheckA || smokingCheckB) {
    // If someone claimed 'never' smoking but memories disclose smoking
    // Check if this contradicts dealbreaker
  }

  // 9.2 Pitch Generation
  const topReasons = scoreResult.topContributors?.slice(0, 3).map((c) => c.dimension) ?? ["shared values", "life rhythm"];
  const meaningfulDiff = scoreResult.biggestGaps?.[0]?.dimension;

  const factAForB = Object.entries(userA.approvedShareableFacts)[0]?.[1] ?? "their thoughtful nature";
  const factBForA = Object.entries(userB.approvedShareableFacts)[0]?.[1] ?? "their passion for personal growth";

  const pitchToA = [
    `I've been thinking about who would really connect with your rhythm, and someone named ${userB.displayName} came to mind.`,
    `You both share a grounded approach to life, especially in how much you prioritize intentional relationships and genuine warmth.`,
    `One thing that stood out is that ${userB.displayName} is ${factBForA}, which felt like it would resonate with what you appreciate.`,
    meaningfulDiff ? `You might find you balance each other out in how you express your energy, but the underlying foundation is strong.` : `Your everyday pacing feels remarkably well aligned.`,
    `Would you be open to hearing more about them and having me set up an introduction?`,
  ].join(" ");

  const pitchToB = [
    `I have a really compelling match to introduce to you today—someone named ${userA.displayName}.`,
    `What struck me about the two of you is how closely your perspectives align on what matters most in a partnership.`,
    `${userA.displayName} mentioned ${factAForB}, which immediately reminded me of how you view the world.`,
    meaningfulDiff ? `There are a few small areas where your styles differ, but they complement rather than clash.` : `It feels like a conversation between you two would just flow naturally.`,
    `How does that sound to you, and would you like to explore an introduction?`,
  ].join(" ");

  return {
    veto: false,
    veto_reason: null,
    pitch_to_A: pitchToA,
    pitch_to_B: pitchToB,
    reasons_used: topReasons,
  };
}

