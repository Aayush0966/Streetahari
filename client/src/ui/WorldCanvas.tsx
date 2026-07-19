import { useEffect, useRef } from 'react';
import { World } from '../world/World';

export function WorldCanvas() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const world = new World(ref.current!);
    return () => world.dispose();
  }, []);

  return <div ref={ref} className="world" />;
}
