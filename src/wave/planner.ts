import { DIMENSIONS } from "./dimensions.js";
import type { PersonaProfile } from "./persona.js";
import type { PreferenceProfile } from "./preferences.js";

export interface ConversationTarget {
  dimension: string;
  priority: number;
  topic: string;
  opener: string;
}

export interface PlanNextConversationOutput {
  targets: ConversationTarget[];
}

/** Open-ended conversational topics and natural openers designed to draw out authentic traits without interrogation */
const OPENER_TEMPLATES: Record<string, { topic: string; opener: string }> = {
  relationship_intent: {
    topic: "What they are currently seeking and ready for in life",
    opener: "When you think about dating right now, what kind of presence are you hoping someone will bring into your world?",
  },
  wants_children: {
    topic: "Where they see their family and future in the coming years",
    opener: "When you picture life five or ten years from now, what does a peaceful Sunday look like in your home?",
  },
  location_mobility: {
    topic: "Attachment to place and openness to future relocation",
    opener: "What makes where you live right now feel like home, or do you ever feel a pull toward somewhere completely new?",
  },
  smoking: {
    topic: "Daily habits, unwinding routines, and lifestyle choices",
    opener: "What does your rhythm look like at the end of a long, hectic day when you finally get to decompress?",
  },
  recreational_drugs: {
    topic: "Social habits and lifestyle boundaries",
    opener: "When you're out with friends at a party or festival, what does having a good time usually look like for you?",
  },
  emotional_stability: {
    topic: "Navigating stress, uncertainty, and disruption",
    opener: "When life throws a curveball or work gets completely overwhelming, what is your default way of coping?",
  },
  agreeableness: {
    topic: "Collaboration and handling everyday interpersonal friction",
    opener: "When you're dealing with someone who has a completely different pace or style than you, how do you usually navigate that?",
  },
  conscientiousness: {
    topic: "Personal systems, commitments, and daily organization",
    opener: "Are you the kind of person with color-coded calendars and routines, or do you thrive more when you can improvise?",
  },
  intellectual_openness: {
    topic: "Deep curiosity and rabbit holes of interest",
    opener: "What's an idea, book, or weird subject you fell down a rabbit hole exploring recently?",
  },
  family_orientation: {
    topic: "The role of family and inner circle in big life decisions",
    opener: "When you're weighing a major life decision, whose voice or perspective matters most to you?",
  },
  desired_closeness: {
    topic: "Balance between autonomy and shared time in partnership",
    opener: "In your ideal relationship, how do you like to balance doing your own separate things versus being joined at the hip?",
  },
  assertiveness: {
    topic: "Speaking up for preferences vs accommodating others",
    opener: "If a group is trying to decide on dinner plans and you strongly dislike the consensus, what do you usually do?",
  },
  humor_production: {
    topic: "Playfulness, teasing, and everyday levity",
    opener: "What's something silly that happened recently that made you laugh out loud or shake your head?",
  },
};

/**
 * Section 11: MODE: PLAN_NEXT_CONVERSATION
 */
export function planNextConversation(
  persona: PersonaProfile,
  preferences: PreferenceProfile,
  optInSensitive: Record<string, boolean> = {},
): PlanNextConversationOutput {
  const candidates: Array<{ dimension: string; priority: number; isRequiredUnknown: boolean }> = [];

  for (const [key, meta] of Object.entries(DIMENSIONS)) {
    // 3. Skip sensitive dimensions user has not opted into
    if (meta.sensitive && !optInSensitive[key]) continue;

    const pEntry = persona[key];
    const prefEntry = preferences[`pref_${key}`];

    const conf = pEntry?.confidence ?? 0;
    // 4. Stop targeting any dimension once confidence reaches 0.7
    if (conf >= 0.7) continue;

    const isStatedOrVerified = pEntry?.source === "stated" || pEntry?.source === "verified";
    const isRequiredUnknown = meta.required && !isStatedOrVerified && conf < 0.8;

    const importance = prefEntry?.importance ?? meta.defaultImportance;
    // 1. priority = importance * (1 - confidence)
    let priority = importance * (1 - conf);

    // 2. R-flagged dimensions that are still unknown come first
    if (isRequiredUnknown) {
      priority += 10.0; // Boost to ensure they rank at the top
    }

    candidates.push({ dimension: key, priority, isRequiredUnknown });
  }

  // Sort descending by priority
  candidates.sort((a, b) => b.priority - a.priority);

  // 5. Pick top 3 and suggest natural, open-ended conversation topics
  const top3 = candidates.slice(0, 3);
  const targets: ConversationTarget[] = top3.map((c) => {
    const template = OPENER_TEMPLATES[c.dimension] ?? {
      topic: `Exploring perspectives around ${c.dimension.replace(/_/g, " ")}`,
      opener: `What comes to mind when you think about ${c.dimension.replace(/_/g, " ")} in the context of building a shared life?`,
    };

    return {
      dimension: c.dimension,
      priority: Math.round(c.priority * 100) / 100,
      topic: template.topic,
      opener: template.opener,
    };
  });

  return { targets };
}

