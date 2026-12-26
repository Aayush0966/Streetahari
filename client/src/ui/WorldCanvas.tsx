import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Fixes } from '../world/fixes';
import type { LabelLang } from '../world/names';
import type { Pin } from '../world/pins';
import type { Quality } from '../world/quality';
import type { World, WorldCallbacks } from '../world/World';
import { keepForNextTime } from './keep';

interface Props extends WorldCallbacks {
  lang: LabelLang;
  quality: Quality;
  /** Whether the visitor chose it: then it stays. */
  chosen: boolean;
  tags: boolean;
  muted: boolean;
  pins: Pin[];
  /** The visitor's own corrections to buildings. */
  fixes: Fixes;
  /** Filled with the live World so the UI can call flyTo() etc. */
  worldRef: RefObject<World | null>;
}

export function WorldCanvas({
  lang,
  quality,
  chosen,
  tags,
  muted,
  pins,
  fixes,
  worldRef,
  ...callbacks
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ lang, quality, chosen, tags, muted, pins, fixes, callbacks });
  useLayoutEffect(() => {
    latest.current = { lang, quality, chosen, tags, muted, pins, fixes, callbacks };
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
          onStatus: (s) => {
            on().onStatus?.(s);
            if (s.state === 'ready') keepForNextTime();
          },
          onPointerLock: (l) => on().onPointerLock?.(l),
          onZone: (z) => on().onZone?.(z),
          onFps: (fps) => on().onFps?.(fps),
          onQuality: (q) => on().onQuality?.(q),
          onClock: (c) => on().onClock?.(c),
          onMode: (m) => on().onMode?.(m),
          onPick: (p) => on().onPick?.(p),
          onTour: (t) => on().onTour?.(t),
          onFilm: (f) => on().onFilm?.(f),
          onYears: (y) => on().onYears?.(y),
          onPin: (id) => on().onPin?.(id),
          onTakeover: () => on().onTakeover?.(),
          onArrival: (step) => on().onArrival?.(step),
        });
        worldRef.current = world;
        world.setLanguage(latest.current.lang);
        world.setQuality(latest.current.quality, latest.current.chosen);
        world.setLabels(latest.current.tags);
        world.setMuted(latest.current.muted);
        world.setPins(latest.current.pins);
        world.setFixes(latest.current.fixes);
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
    worldRef.current?.setQuality(quality, chosen);
  }, [quality, chosen, worldRef]);
  useEffect(() => {
    worldRef.current?.setLabels(tags);
  }, [tags, worldRef]);

  useEffect(() => {
    worldRef.current?.setMuted(muted);
  }, [muted, worldRef]);
  useEffect(() => {
    worldRef.current?.setPins(pins);
  }, [pins, worldRef]);
  useEffect(() => {
    // Rebuilding the houses takes a moment: wait until a slider or colour picker rests.
    const id = window.setTimeout(() => worldRef.current?.setFixes(fixes), 160);
    return () => window.clearTimeout(id);
  }, [fixes, worldRef]);

  return <div ref={ref} className="world" />;
}
