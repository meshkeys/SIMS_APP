import { describe, expect, it } from 'vitest';
import { addDays, dueRuns, localClock } from './schedule.js';

describe('localClock', () => {
  it('reads the date, weekday and hour in the organisation’s zone', () => {
    // 23:30 UTC on Sunday is 00:30 on Monday in Lagos.
    expect(
      localClock(new Date('2026-12-20T23:30:00Z'), 'Africa/Lagos'),
    ).toEqual({ date: '2026-12-21', weekday: 1, hour: 0 });
    expect(
      localClock(new Date('2026-12-21T07:00:00Z'), 'Africa/Nairobi'),
    ).toEqual({ date: '2026-12-21', weekday: 1, hour: 10 });
  });

  it('falls back to UTC for an unknown zone', () => {
    expect(
      localClock(new Date('2026-12-21T07:00:00Z'), 'Nowhere/Else'),
    ).toEqual({ date: '2026-12-21', weekday: 1, hour: 7 });
  });

  it('adds days across months', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-01-02', -3)).toBe('2026-12-30');
  });
});

describe('dueRuns', () => {
  const monday = (hour: number) => ({ date: '2026-12-21', weekday: 1, hour });
  const settings = { day: 1, hour: 8 };

  it('waits for the hour, then runs the day and the week once', () => {
    expect(
      dueRuns({ clock: monday(7), ...settings, dailyOn: null, weeklyOn: null }),
    ).toEqual({ daily: null, weekly: null });
    expect(
      dueRuns({ clock: monday(8), ...settings, dailyOn: null, weeklyOn: null }),
    ).toEqual({ daily: '2026-12-21', weekly: '2026-12-21' });
    expect(
      dueRuns({
        clock: monday(15),
        ...settings,
        dailyOn: '2026-12-21',
        weeklyOn: '2026-12-21',
      }),
    ).toEqual({ daily: null, weekly: null });
  });

  it('catches up a week missed while asleep, later that week', () => {
    const thursday = { date: '2026-12-24', weekday: 4, hour: 6 };
    expect(
      dueRuns({
        clock: thursday,
        ...settings,
        dailyOn: '2026-12-18',
        weeklyOn: '2026-12-14',
      }),
    ).toEqual({ daily: null, weekly: '2026-12-21' });
  });

  it('does not send last week’s email before this week’s day', () => {
    const sunday = { date: '2026-12-27', weekday: 7, hour: 9 };
    expect(
      dueRuns({
        clock: sunday,
        day: 1,
        hour: 8,
        dailyOn: null,
        weeklyOn: '2026-12-21',
      }),
    ).toEqual({ daily: '2026-12-27', weekly: null });
    // A Friday setting, read on the Tuesday after it.
    const tuesday = { date: '2026-12-22', weekday: 2, hour: 9 };
    expect(
      dueRuns({
        clock: tuesday,
        day: 5,
        hour: 8,
        dailyOn: null,
        weeklyOn: null,
      }).weekly,
    ).toBeNull();
  });
});
