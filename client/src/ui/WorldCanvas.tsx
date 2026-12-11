import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { LabelLang } from '../world/labels';
import { World, type CameraMode, type WorldCallbacks } from '../world/World';

interface Props extends WorldCallbacks {
  mode: CameraMode;
  lang: LabelLang;
  /** Filled with the live World so the UI can call flyTo() etc. */
  worldRef?: RefObject<World | null>;
}

export function WorldCanvas({
  mode,
  lang,
  worldRef,
  onStatus,
  onPointerLock,
  onZone,
  onFps,
  onClock,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const callbacks = useRef<WorldCallbacks>({});
  const view = useRef({ mode, lang });
  useLayoutEffect(() => {
    callbacks.current = { onStatus, onPointerLock, onZone, onFps, onClock };
    view.current = { mode, lang };
  });

  useEffect(() => {
    // Let the loading HUD paint and avoid initializing WebGL during Strict Mode's trial mount.
    const mount = requestAnimationFrame(() => {
      const w = new World(ref.current!, {
        onStatus: (s) => callbacks.current.onStatus?.(s),
        onPointerLock: (l) => callbacks.current.onPointerLock?.(l),
        onZone: (z) => callbacks.current.onZone?.(z),
        onFps: (fps) => callbacks.current.onFps?.(fps),
        onClock: (c) => callbacks.current.onClock?.(c),
      });
      world.current = w;
      if (worldRef) worldRef.current = w;
      w.setLanguage(view.current.lang);
      w.setMode(view.current.mode);
      // Handy for poking at the scene from the browser console during development.
      if (import.meta.env.DEV) (window as unknown as { world?: World }).world = w;
    });
    return () => {
      cancelAnimationFrame(mount);
      world.current?.dispose();
      world.current = null;
      if (worldRef) worldRef.current = null;
    };
  }, [worldRef]);

  useEffect(() => {
    world.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    world.current?.setLanguage(lang);
  }, [lang]);

  return <div ref={ref} className="world" />;
}
