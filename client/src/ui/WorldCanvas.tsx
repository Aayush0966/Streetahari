import { useEffect, useLayoutEffect, useRef } from 'react';
import { World, type CameraMode, type WorldCallbacks } from '../world/World';

interface Props extends WorldCallbacks {
  mode: CameraMode;
}

export function WorldCanvas({ mode, onStatus, onPointerLock }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const callbacks = useRef<WorldCallbacks>({});
  useLayoutEffect(() => {
    callbacks.current = { onStatus, onPointerLock };
  });

  useEffect(() => {
    const w = new World(ref.current!, {
      onStatus: (s) => callbacks.current.onStatus?.(s),
      onPointerLock: (l) => callbacks.current.onPointerLock?.(l),
    });
    world.current = w;
    // Handy for poking at the scene from the browser console during development.
    if (import.meta.env.DEV) (window as unknown as { world?: World }).world = w;
    return () => {
      world.current = null;
      w.dispose();
    };
  }, []);

  useEffect(() => {
    world.current?.setMode(mode);
  }, [mode]);

  return <div ref={ref} className="world" />;
}
