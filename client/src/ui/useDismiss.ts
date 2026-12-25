import { useEffect, useRef, type RefObject } from 'react';

/** Escape, or a press anywhere outside the element, closes what it opened. */
export function useDismiss(box: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) latest.current();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && latest.current();
    // Before the city sees it: the 3D view keeps its presses to itself.
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key);
    };
  }, [box, open]);
}
