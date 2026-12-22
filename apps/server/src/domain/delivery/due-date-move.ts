/**
 * Moving a due date (slice 48c): the first date set is kept, moves are
 * counted, and an overdue follow-up starts again from the new date. Setting
 * a date where there was none, or clearing one, is not a move.
 */
export interface DueDated {
  dueDate: Date | null;
  firstDueDate: Date | null;
}

const sameDay = (a: Date | null, b: Date | null) =>
  a === null || b === null ? a === b : a.getTime() === b.getTime();

export function dueDateMove(
  current: DueDated,
  next: Date | null | undefined,
  options: { followUp: boolean },
) {
  if (next === undefined || sameDay(current.dueDate, next)) return {};
  const restart = options.followUp
    ? { escalationLevel: 0, escalatedAt: null }
    : {};
  if (current.dueDate === null || next === null) return restart;
  return {
    firstDueDate: current.firstDueDate ?? current.dueDate,
    dueDateMoves: { increment: 1 },
    ...restart,
  };
}

/** The first date, shown only once the date has moved. */
export const firstDueDateOf = (task: {
  firstDueDate: Date | null;
  dueDateMoves: number;
}) => (task.dueDateMoves > 0 ? task.firstDueDate : null);

/** True when an update gives a dated task a different due date. */
export function movedDate(
  current: Date | null,
  input: { dueDate?: string | null },
): boolean {
  if (input.dueDate === undefined || current === null) return false;
  return input.dueDate !== current.toISOString().slice(0, 10);
}
