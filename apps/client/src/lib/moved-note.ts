import { formatDate, plural } from '@/lib/format';

/**
 * "moved from 10 Dec 2026, 2 moves": shown after a due date once it has
 * moved (slice 48c), so reviews see slipped work.
 */
export function movedNote(task: {
  firstDueDate: string | null;
  dueDateMoves: number;
}): string | null {
  if (task.dueDateMoves === 0 || !task.firstDueDate) return null;
  return task.dueDateMoves === 1
    ? `moved from ${formatDate(task.firstDueDate)}`
    : `moved from ${formatDate(task.firstDueDate)}, ${plural(task.dueDateMoves, 'move')}`;
}
