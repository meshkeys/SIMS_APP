import { earlyWarnings, type EarlyWarningFacts } from './early-warning.js';

const base: EarlyWarningFacts = {
  today: '2026-12-23',
  status: 'ACTIVE',
  health: 'AMBER',
  amberMaxPpBehind: 15,
  history: [],
  baselineEnd: '2027-06-30',
  milestones: [],
  tasksMovedOften: 0,
};

describe('earlyWarnings', () => {
  it('says when a widening gap turns Red, and when progress has stalled', () => {
    const warnings = earlyWarnings({
      ...base,
      history: [
        // 60 days ago 4 pp behind; now 10 pp behind: 3 pp a month wider.
        { asOf: '2026-10-24', planned: 40, verified: 36 },
        { asOf: '2026-11-30', planned: 47, verified: 40 },
        { asOf: '2026-12-23', planned: 50, verified: 40 },
      ],
    });
    expect(warnings.map((w) => w.kind)).toEqual(['HEADING_FOR_RED', 'FINISHING_LATE']);
    // 5 pp left to the Red line at 0.1 pp a day: 50 days.
    expect(warnings[0]).toEqual({
      kind: 'HEADING_FOR_RED',
      detail:
        'Falling further behind plan by about 3 pp a month: at this pace it turns Red around 11 Feb 2027',
      date: '2027-02-11',
    });
    // 4 pp in 60 days: 60 pp left takes 900 days.
    expect(warnings[1]!.detail).toMatch(
      /^At the current pace it finishes around June 2029, \d+ months after its end date of 30 Jun 2027$/,
    );

    const stalled = earlyWarnings({
      ...base,
      health: 'GREEN',
      amberMaxPpBehind: 40,
      history: [
        { asOf: '2026-10-24', planned: 30, verified: 30 },
        { asOf: '2026-11-15', planned: 34, verified: 32 },
        { asOf: '2026-12-23', planned: 38, verified: 32 },
      ],
    });
    expect(stalled.find((w) => w.kind === 'STALLED')).toEqual({
      kind: 'STALLED',
      detail: 'No verified progress since 15 Nov 2026, though 4 pp more was planned',
      date: '2026-11-15',
    });
  });

  it('names the milestone slipping first, critical ones before others', () => {
    const [warning] = earlyWarnings({
      ...base,
      milestones: [
        { title: 'Pilot branches live', isCritical: false, baselineDate: '2027-01-05', forecastDate: null, verified: 20, complete: false },
        { title: 'Core banking cut-over', isCritical: true, baselineDate: '2027-03-31', forecastDate: '2027-05-15', verified: 10, complete: false },
        { title: 'Vendor chosen', isCritical: true, baselineDate: '2026-12-30', forecastDate: '2027-02-01', verified: 100, complete: true },
      ],
      tasksMovedOften: 3,
    });
    expect(warning).toEqual({
      kind: 'MILESTONE_SLIPPING',
      detail:
        'Critical milestone “Core banking cut-over” is forecast 6 weeks late (due 31 Mar 2027) (and 1 more milestone)',
      date: '2027-03-31',
    });
    const soon = earlyWarnings({
      ...base,
      milestones: [
        { title: 'Pilot branches live', isCritical: false, baselineDate: '2027-01-05', forecastDate: null, verified: 20, complete: false },
      ],
      tasksMovedOften: 1,
    });
    expect(soon.map((w) => w.detail)).toEqual([
      'Milestone “Pilot branches live” is due in 13 days and is 20% done',
      '1 open task has had its due date moved 2 or more times',
    ]);

    // Past its forecast and not done: overdue, whether or not it was re-forecast.
    const overdue = earlyWarnings({
      ...base,
      milestones: [
        { title: 'Build', isCritical: false, baselineDate: '2026-10-10', forecastDate: '2026-10-24', verified: 60, complete: false },
        { title: 'Training', isCritical: false, baselineDate: '2026-12-16', forecastDate: null, verified: 30, complete: false },
      ],
    });
    expect(overdue[0]!.detail).toBe(
      'Milestone “Build” is 2 months overdue and not done (forecast 24 Oct 2026, due 10 Oct 2026) (and 1 more milestone)',
    );
    const [late] = earlyWarnings({
      ...base,
      milestones: [
        { title: 'Training', isCritical: false, baselineDate: '2026-12-16', forecastDate: null, verified: 30, complete: false },
      ],
    });
    expect(late!.detail).toBe('Milestone “Training” is 7 days overdue and not done (due 16 Dec 2026)');
  });

  it('stays quiet for work that is Red, Unknown, not active, or on course', () => {
    const slipping: EarlyWarningFacts = {
      ...base,
      history: [
        { asOf: '2026-10-24', planned: 40, verified: 36 },
        { asOf: '2026-12-23', planned: 50, verified: 40 },
      ],
      tasksMovedOften: 2,
    };
    expect(earlyWarnings({ ...slipping, health: 'RED' })).toEqual([]);
    expect(earlyWarnings({ ...slipping, health: 'UNKNOWN' })).toEqual([]);
    expect(earlyWarnings({ ...slipping, status: 'ON_HOLD' })).toEqual([]);
    // Keeping pace, too little history to read a trend, nothing due soon.
    expect(
      earlyWarnings({
        ...base,
        history: [
          { asOf: '2026-10-24', planned: 40, verified: 40 },
          { asOf: '2026-12-23', planned: 50, verified: 50 },
        ],
        baselineEnd: '2027-12-31',
      }),
    ).toEqual([]);
    expect(
      earlyWarnings({
        ...base,
        history: [
          { asOf: '2026-12-10', planned: 40, verified: 30 },
          { asOf: '2026-12-23', planned: 50, verified: 30 },
        ],
      }),
    ).toEqual([]);
  });
});
