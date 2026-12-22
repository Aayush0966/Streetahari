import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { LabelLang } from '../world/names';
import type { Quality } from '../world/quality';
import type { World, WorldCallbacks } from '../world/World';

interface Props extends WorldCallbacks {
  lang: LabelLang;
  quality: Quality;
  tags: boolean;
  /** Filled with the live World so the UI can call flyTo() etc. */
  worldRef: RefObject<World | null>;
}

export function WorldCanvas({ lang, quality, tags, worldRef, ...callbacks }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ lang, quality, tags, callbacks });
  useLayoutEffect(() => {
    latest.current = { lang, quality, tags, callbacks };
  });

  useEffect(() => {
    let gone = false;
    let world: World | null = null;
    const on = () => latest.current.callbacks;
    // The interface paints first; the 3D code (most of the download) follows.
    import('../world/World')
      .then(({ World }) => {
        if (gone) return;
        world = new World(ref.current!, {
          onStatus: (s) => on().onStatus?.(s),
          onPointerLock: (l) => on().onPointerLock?.(l),
          onZone: (z) => on().onZone?.(z),
          onFps: (fps) => on().onFps?.(fps),
          onClock: (c) => on().onClock?.(c),
          onMode: (m) => on().onMode?.(m),
          onPick: (p) => on().onPick?.(p),
          onTour: (t) => on().onTour?.(t),
          onTakeover: () => on().onTakeover?.(),
        });
        worldRef.current = world;
        world.setLanguage(latest.current.lang);
        world.setQuality(latest.current.quality);
        world.setLabels(latest.current.tags);
        // Handy for poking at the scene from the browser console during development.
        if (import.meta.env.DEV) (window as unknown as { world?: World }).world = world;
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!gone) on().onStatus?.({ state: 'error', message: String(err) });
      });
    return () => {
      gone = true;
      world?.dispose();
      worldRef.current = null;
    };
  }, [worldRef]);

  useEffect(() => {
    worldRef.current?.setLanguage(lang);
  }, [lang, worldRef]);
  useEffect(() => {
    worldRef.current?.setQuality(quality);
  }, [quality, worldRef]);
  useEffect(() => {
    worldRef.current?.setLabels(tags);
  }, [tags, worldRef]);

  return <div ref={ref} className="world" />;
}
