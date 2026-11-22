import { useCallback, useRef, useState } from "react";

const LIMIT = 100;

/**
 * Undo/redo over whole canvas snapshots. `commit` is called whenever the canvas settles
 * (the same moment it saves), so a drag or a resize becomes one undo step.
 */
export function useHistory<T>(initial: T) {
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const current = useRef(initial);
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);

  const commit = useCallback((next: T) => {
    if (JSON.stringify(next) === JSON.stringify(current.current)) return;
    past.current = [...past.current, current.current].slice(-LIMIT);
    future.current = [];
    current.current = next;
    bump();
  }, []);

  const undo = useCallback((): T | null => {
    const prev = past.current.pop();
    if (prev === undefined) return null;
    future.current.push(current.current);
    current.current = prev;
    bump();
    return prev;
  }, []);

  const redo = useCallback((): T | null => {
    const next = future.current.pop();
    if (next === undefined) return null;
    past.current.push(current.current);
    current.current = next;
    bump();
    return next;
  }, []);

  return {
    commit,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
  };
}
