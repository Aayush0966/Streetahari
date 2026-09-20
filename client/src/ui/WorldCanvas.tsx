import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { LabelLang } from '../world/labels';
import { World, type CameraMode, type WorldCallbacks } from '../world/World';

interface Props extends WorldCallbacks {
  mode: CameraMode;
  lang: LabelLang;
  /** Filled with the live World so the UI can call flyTo() etc. */
  worldRef?: RefObject<World | null>;
}

export function WorldCanvas({ mode, lang, worldRef, onStatus, onPointerLock, onZone }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const callbacks = useRef<WorldCallbacks>({});
  useLayoutEffect(() => {
    callbacks.current = { onStatus, onPointerLock, onZone };
  });

  useEffect(() => {
    const w = new World(ref.current!, {
      onStatus: (s) => callbacks.current.onStatus?.(s),
      onPointerLock: (l) => callbacks.current.onPointerLock?.(l),
      onZone: (z) => callbacks.current.onZone?.(z),
    });
    world.current = w;
    if (worldRef) worldRef.current = w;
    // Handy for poking at the scene from the browser console during development.
    if (import.meta.env.DEV) (window as unknown as { world?: World }).world = w;
    return () => {
      world.current = null;
      if (worldRef) worldRef.current = null;
      w.dispose();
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
