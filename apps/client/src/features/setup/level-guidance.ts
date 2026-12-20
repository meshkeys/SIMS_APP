import type { FrameworkTemplate } from '@sims/contracts';

/** What to type at a strategy level: a one-line explanation and examples. */
export interface LevelGuidance {
  what: string;
  examples: string[];
}

const PILLARS: LevelGuidance = {
  what: 'The areas the organisation is built around, as the Board set them: usually 3 to 6, for the whole plan. Nobody owns a pillar; everyone drives them. Short names, not sentences.',
  examples: [
    'Customer growth',
    'Operational excellence',
    'People and culture',
    'Digital transformation',
    'Financial sustainability',
  ],
};

const OBJECTIVES: LevelGuidance = {
  what: 'What you want to achieve under each one, ideally something you can measure. Two to four each is plenty.',
  examples: [
    'Grow digital sales by 20%',
    'Halve customer complaints',
    'Cut cost-to-serve by 10%',
    'Raise staff engagement to 80%',
  ],
};

/** By framework, top level first. */
const BY_TEMPLATE: Record<FrameworkTemplate, LevelGuidance[]> = {
  STRATEGIC_PILLARS: [PILLARS, OBJECTIVES],
  BALANCED_SCORECARD: [
    {
      what: 'The four views of performance. They are added for you: rename or add to them if you need.',
      examples: [
        'Financial',
        'Customer',
        'Internal process',
        'Learning and growth',
      ],
    },
    {
      ...OBJECTIVES,
      examples: [
        'Increase revenue from new products',
        'Improve customer satisfaction',
        'Shorten order-to-delivery time',
        'Build digital skills',
      ],
    },
  ],
  OKR: [
    {
      what: 'Ambitious goals for the period, in words. Their key results are added as KPIs further down.',
      examples: [
        'Delight our first 1,000 customers',
        'Become the fastest to market',
        'Build a world-class team',
      ],
    },
  ],
  PUBLIC_SECTOR_RESULTS: [
    {
      what: 'The long-term goals your work serves, e.g. from the national development plan.',
      examples: [
        'Universal access to healthcare',
        'Inclusive economic growth',
        'Quality education for all',
      ],
    },
    {
      what: 'The change you want to see in the sector under each goal, ideally measurable.',
      examples: [
        'Reduce maternal deaths by 30%',
        'Raise primary school completion to 95%',
        'Increase SME access to credit',
      ],
    },
    {
      what: 'The programmes that deliver each outcome.',
      examples: [
        'Community health worker programme',
        'School feeding programme',
        'SME credit guarantee scheme',
      ],
    },
  ],
  CUSTOM: [
    {
      what: 'The biggest areas or goals the organisation works towards.',
      examples: PILLARS.examples,
    },
  ],
};

/**
 * Guidance for the level at `index` (0 = top) of a framework with `count`
 * levels. Levels added beyond the template's read as "what you want to
 * achieve" (the deepest) or as a breakdown of the level above.
 */
export function guidanceFor(
  template: FrameworkTemplate,
  index: number,
  count: number,
): LevelGuidance {
  const known = BY_TEMPLATE[template][index];
  if (known) return known;
  if (index === 0) return PILLARS;
  if (index === count - 1) return OBJECTIVES;
  return {
    what: 'A finer breakdown of the level above.',
    examples: [],
  };
}
