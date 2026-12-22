import { dueDateMove, firstDueDateOf, movedDate } from './due-date-move.js';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('moving a due date', () => {
  it('keeps the first date, counts the move and restarts follow-up', () => {
    expect(
      dueDateMove(
        { dueDate: day('2026-12-10'), firstDueDate: null },
        day('2026-12-20'),
        { followUp: true },
      ),
    ).toEqual({
      firstDueDate: day('2026-12-10'),
      dueDateMoves: { increment: 1 },
      escalationLevel: 0,
      escalatedAt: null,
    });
    // A second move keeps the very first date.
    expect(
      dueDateMove(
        { dueDate: day('2026-12-20'), firstDueDate: day('2026-12-10') },
        day('2027-01-05'),
        { followUp: false },
      ),
    ).toEqual({
      firstDueDate: day('2026-12-10'),
      dueDateMoves: { increment: 1 },
    });
  });

  it('does not count setting a first date, clearing it, or the same date', () => {
    const none = { dueDate: null, firstDueDate: null };
    expect(dueDateMove(none, day('2026-12-10'), { followUp: false })).toEqual(
      {},
    );
    const dated = { dueDate: day('2026-12-10'), firstDueDate: null };
    expect(dueDateMove(dated, day('2026-12-10'), { followUp: true })).toEqual(
      {},
    );
    expect(dueDateMove(dated, undefined, { followUp: true })).toEqual({});
    expect(dueDateMove(dated, null, { followUp: true })).toEqual({
      escalationLevel: 0,
      escalatedAt: null,
    });
    expect(movedDate(day('2026-12-10'), { dueDate: '2026-12-11' })).toBe(true);
    expect(movedDate(day('2026-12-10'), { dueDate: '2026-12-10' })).toBe(
      false,
    );
    expect(movedDate(null, { dueDate: '2026-12-10' })).toBe(false);
  });

  it('shows the first date only once it has moved', () => {
    expect(
      firstDueDateOf({ firstDueDate: day('2026-12-10'), dueDateMoves: 1 }),
    ).toEqual(day('2026-12-10'));
    expect(
      firstDueDateOf({ firstDueDate: day('2026-12-10'), dueDateMoves: 0 }),
    ).toBeNull();
  });
});
