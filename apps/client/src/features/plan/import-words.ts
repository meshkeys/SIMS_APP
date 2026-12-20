import type { ImportSheet } from '@sims/contracts';

const SHEET_WORDS: Record<ImportSheet, [string, string]> = {
  Pillars: ['pillar', 'pillars'],
  Objectives: ['objective', 'objectives'],
  Initiatives: ['initiative', 'initiatives'],
  Tasks: ['task', 'tasks'],
};
/** "1 pillar, 2 objectives and 3 tasks"; empty when all are 0. */
export function countWords(counts: Record<ImportSheet, number>): string {
  const parts = (Object.keys(SHEET_WORDS) as ImportSheet[])
    .filter((sheet) => counts[sheet] > 0)
    .map((sheet) => {
      const [one, many] = SHEET_WORDS[sheet];
      return `${counts[sheet]} ${counts[sheet] === 1 ? one : many}`;
    });
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
    : (parts[0] ?? '');
}
