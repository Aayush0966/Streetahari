import { useEffect, useState, type RefObject } from 'react';
import type { ViewState, World } from '../world/World';

/** Where the visitor is and which way they face, a few times a second. */
export function useWorldView(worldRef: RefObject<World | null>, on: boolean): ViewState | null {
  const [view, setView] = useState<ViewState | null>(null);
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => {
      const v = worldRef.current?.view();
      if (!v) return;
      setView((old) =>
        old &&
        old.near === v.near &&
        Math.abs(old.x - v.x) < 1 &&
        Math.abs(old.z - v.z) < 1 &&
        Math.abs(old.heading - v.heading) < 1
          ? old
          : v,
      );
    }, 200);
    return () => window.clearInterval(id);
  }, [on, worldRef]);
  return view;
}
