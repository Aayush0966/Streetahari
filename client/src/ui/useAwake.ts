import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the controls stay after they were last needed. */
const REST = 5000;
/** How near the top and bottom of the window the mouse calls them, in pixels. */
const EDGE = { top: 90, bottom: 110 };
const CONTROLS = '.top, .bottom, .touch-buttons';

/**
 * The city has the screen to itself. The controls come when they are wanted: with the mouse at
 * the top or bottom edge, after a tap, or with the Tab key. Then they leave again.
 */
export function useAwake(first: number) {
  const [awake, setAwake] = useState(true);
  const timer = useRef(0);

  const restAfter = useCallback((ms: number) => {
    window.clearTimeout(timer.current);
    const rest = () => {
      // Not from under the mouse or the keyboard.
      const used = [...document.querySelectorAll(CONTROLS)].some(
        (el) => el.matches(':hover') || el.querySelector(':focus-visible'),
      );
      if (used && window.matchMedia('(hover: hover)').matches)
        timer.current = window.setTimeout(rest, REST);
      else setAwake(false);
    };
    timer.current = window.setTimeout(rest, ms);
  }, []);

  const wake = useCallback(
    (ms = REST) => {
      setAwake(true);
      restAfter(ms);
    },
    [restAfter],
  );

  const sleep = useCallback(() => {
    window.clearTimeout(timer.current);
    setAwake(false);
  }, []);

  useEffect(() => {
    if (first) restAfter(first);
    return () => window.clearTimeout(timer.current);
  }, [first, restAfter]);

  useEffect(() => {
    let down: { x: number; y: number; t: number } | null = null;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons || document.pointerLockElement) return;
      if (e.clientY < EDGE.top || e.clientY > window.innerHeight - EDGE.bottom) wake();
    };
    const press = (e: PointerEvent) => {
      down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    };
    const lift = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || !down || !e.isPrimary) return;
      const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12;
      if (still && e.timeStamp - down.t < 500) wake();
    };
    const focus = (e: FocusEvent) => {
      const el = e.target as Element;
      if (el.closest?.(CONTROLS) && el.matches(':focus-visible')) wake();
    };
    // Before the city sees them: the 3D view keeps its presses to itself.
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', lift, true);
    window.addEventListener('focusin', focus);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', lift, true);
      window.removeEventListener('focusin', focus);
    };
  }, [wake]);

  return { awake, wake, sleep };
}
