import { useCallback, useRef } from 'react';

/**
 * Saves made as people type are collected here, so a step can wait for
 * them before moving on (leaving a box saves it, and so does Continue).
 */
export function useSaveTracker() {
  const pending = useRef(new Set<Promise<unknown>>());
  const track = useCallback(<T>(promise: Promise<T>) => {
    pending.current.add(promise);
    void promise.finally(() => pending.current.delete(promise));
    return promise;
  }, []);
  const settle = useCallback(
    () => Promise.allSettled([...pending.current]),
    [],
  );
  return { track, settle };
}
export type SaveTracker = ReturnType<typeof useSaveTracker>;
