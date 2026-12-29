import type { PackContent, PackInitiativeRow } from '@sims/contracts';
import { renderPackHtml } from './pack-html.js';

const row = (n: number): PackInitiativeRow => ({
  code: `DIG-${String(n).padStart(3, '0')}`,
  title: n === 1 ? '<script>alert(1)</script> Platform' : `Initiative ${n}`,
  pillar: 'Digital',
  owner: 'Head, Digital',
  health: 'RED',
  verifiedProgress: 40,
  plannedProgress: 60,
  gapPp: -20,
  impactScore: null,
  impactSummary: null,
  updateUnfinished: n === 2,
});

const PACK: PackContent = {
  title: 'Q3 2026 Board pack & "notes"',
  template: 'QUARTERLY_BOARD',
  audience: 'BOARD',
  period: 'September 2026',
  lockedAt: '2026-10-08T11:00:00.000Z',
  organisation: 'Meridian',
  pageCount: 4,
  sensitiveSummarised: 2,
  sections: [
    // 10 rows at 8 a page: two pages.
    {
      key: 'exceptions',
      title: 'Delayed & at-risk initiatives',
      pages: 2,
      initiatives: Array.from({ length: 10 }, (_, i) => row(i + 1)),
    },
    {
      key: 'decisions',
      title: 'Decisions required from the Board',
      pages: 1,
      decisions: [],
    },
  ],
};

describe('renderPackHtml', () => {
  const html = renderPackHtml(PACK);

  it('prints one page per estimated page, numbered', () => {
    expect(html.match(/<section class="page">/g)).toHaveLength(PACK.pageCount);
    expect(html).toContain('Page 4 of 4');
    expect(html).toContain('(2 of 2)');
  });

  it('marks an initiative whose update was not finished at lock (slice 56g)', () => {
    expect(html).toContain(
      'Initiative 2 <span class="neg">· update not finished</span>',
    );
    expect(html.match(/update not finished/g)).toHaveLength(
      html.match(/Initiative 2 /g)!.length,
    );
  });

  it('escapes everything people typed', () => {
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Platform');
    expect(html).toContain('Q3 2026 Board pack &amp; &quot;notes&quot;');
  });

  it('says when sensitive initiatives are summarised, and when nothing is waiting', () => {
    expect(html).toContain(
      'Sensitive initiatives (2) are summarised at pillar level for this audience.',
    );
    expect(html).toContain('No decisions are waiting.');
  });

  it('is self-contained: no scripts and no external resources', () => {
    expect(html).not.toMatch(/<script|<link|src="http|url\(http/i);
  });
});

describe('renderPackHtml: group of companies (slice 56d2)', () => {
  const company = (name: string, holding: boolean) => ({
    name,
    holding,
    reported: holding
      ? { period: 'September 2026', lockedAt: '2026-10-08T11:00:00.000Z' }
      : null,
    initiatives: 3,
    onTrack: 2,
    atRisk: 1,
    delayed: 0,
    unknown: 0,
    verifiedProgress: 54.5,
    plannedProgress: 60,
  });
  const group = (withLinks: boolean): PackContent => ({
    ...PACK,
    pageCount: withLinks ? 3 : 2,
    sections: [
      {
        key: 'group_companies',
        title: 'Group of companies',
        pages: withLinks ? 2 : 1,
        companies: [
          company('Meridian', true),
          company('Meridian <MFB>', false),
        ],
        contributions: withLinks
          ? [
              {
                groupCode: 'O1.1',
                groupTitle: 'Grow non-interest income',
                company: 'Meridian <MFB>',
                code: 'O1.2',
                title: 'Grow fee income',
                health: 'AMBER',
                executionScore: 58,
                impactScore: 41,
              },
            ]
          : [],
      },
    ],
  });

  it('prints the companies, then the group objectives on their own page', () => {
    const html = renderPackHtml(group(true));
    expect(html.match(/<section class="page">/g)).toHaveLength(3);
    expect(html).toContain('<strong>Meridian (holding company)</strong>');
    expect(html).toContain('September 2026, locked 8 Oct 2026');
    expect(html).toContain('Not yet reported');
    expect(html).toContain('Meridian &lt;MFB&gt;');
    expect(html).toContain('Group objectives across the companies');
    expect(html).toContain('<span class="badge amber">At risk</span>');
  });

  it('says on the same page when no company has linked its objectives', () => {
    const html = renderPackHtml(group(false));
    expect(html.match(/<section class="page">/g)).toHaveLength(2);
    expect(html).toContain(
      'No company has linked its objectives to the group’s yet.',
    );
  });
});

describe('renderPackHtml: quarterly review decisions (slice 51h)', () => {
  const review = (changes: number, reviews = 1): PackContent => ({
    ...PACK,
    pageCount: 1 + Math.max(1, Math.ceil(changes / 10)),
    sections: [
      {
        key: 'quarterly_review',
        title: 'Quarterly review decisions',
        pages: Math.max(1, Math.ceil(changes / 10)),
        reviews: Array.from({ length: reviews }, (_, i) => ({
          title: `Q${3 + i} 2026 review`,
          closedOn: '2026-10-02',
          closedBy: 'Amara Bello',
          summary: i === 0 ? 'Pause <OPS> to fund digital.' : null,
          counts: { continue: 20, speedUp: 1, pause: 1, stop: 0 },
        })),
        changes: Array.from({ length: changes }, (_, i) => ({
          review: 'Q3 2026 review',
          code: `DIG-${String(i + 1).padStart(3, '0')}`,
          title: `Initiative ${i + 1}`,
          decision: i === 0 ? 'SPEED_UP' : 'PAUSE',
          priorityBefore: 2,
          priority: i === 0 ? 1 : 2,
          reason: 'Funding moved',
        })),
        sensitiveLeftOut: 1,
      },
    ],
  });

  it('opens with each review and its counts, then the decisions, paged', () => {
    const html = renderPackHtml(review(12));
    expect(html.match(/<section class="page">/g)).toHaveLength(3);
    expect(html).toContain(
      'Q3 2026 review, closed 2 Oct 2026 by Amara Bello: 20 continue, 1 speed up, 1 pause, 0 stop.',
    );
    // The opening lines are on the first page only.
    expect(html.match(/20 continue/g)).toHaveLength(1);
    expect(html).toContain('Pause &lt;OPS&gt; to fund digital.');
    expect(html).toContain('<td>Speed up</td><td>2 → 1</td>');
    expect(html).toContain(
      '1 decision on sensitive initiatives is not named for this audience.',
    );
    expect(html).not.toContain('<th>Review</th>');
  });

  it('adds a review column for several reviews, and says when none closed or nothing changed', () => {
    expect(renderPackHtml(review(1, 2))).toContain('<th>Review</th>');
    expect(renderPackHtml(review(0))).toContain(
      'Every initiative continues at the same priority.',
    );
    const none = review(0, 0);
    expect(renderPackHtml(none)).toContain(
      'No quarterly review was closed in this period.',
    );
  });
});
