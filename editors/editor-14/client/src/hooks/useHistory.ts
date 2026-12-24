import { useCallback, useRef, useState } from 'react';

const MAX_HISTORY = 100;

export function useHistory<T>(initial: T | null) {
  const [present, setPresent] = useState<T | null>(initial);
  const pastRef = useRef<T[]>([]);
  const futureRef = useRef<T[]>([]);
  const [, bump] = useState(0);

  const reset = useCallback((value: T) => {
    pastRef.current = [];
    futureRef.current = [];
    setPresent(value);
    bump((n) => n + 1);
  }, []);

  const push = useCallback((updater: (prev: T) => T, recordHistory = true) => {
    setPresent((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      if (next === prev) return prev;
      if (recordHistory) {
        pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
        futureRef.current = [];
        bump((n) => n + 1);
      }
      return next;
    });
  }, []);

  const replacePresent = useCallback((updater: (prev: T) => T) => {
    setPresent((prev) => (prev ? updater(prev) : prev));
  }, []);

  const undo = useCallback(() => {
    setPresent((prev) => {
      if (!prev || pastRef.current.length === 0) return prev;
      const previous = pastRef.current[pastRef.current.length - 1];
      pastRef.current = pastRef.current.slice(0, -1);
      futureRef.current = [prev, ...futureRef.current.slice(0, MAX_HISTORY - 1)];
      bump((n) => n + 1);
      return previous;
    });
  }, []);

  const redo = useCallback(() => {
    setPresent((prev) => {
      if (!prev || futureRef.current.length === 0) return prev;
      const next = futureRef.current[0];
      futureRef.current = futureRef.current.slice(1);
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
      bump((n) => n + 1);
      return next;
    });
  }, []);

  return {
    present,
    reset,
    push,
    replacePresent,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
