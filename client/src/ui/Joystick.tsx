import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { World } from '../world/World';
import { Icon } from './icons';

const REACH = 44; // px from the middle to full speed

/** Walking on a touch screen: a stick for the left thumb, run and jump for the right. */
export function Joystick({ worldRef }: { worldRef: RefObject<World | null> }) {
  const { t } = useI18n();
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [run, setRun] = useState(false);
  const finger = useRef<number | null>(null);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (finger.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - box.left - box.width / 2;
    let y = e.clientY - box.top - box.height / 2;
    const d = Math.hypot(x, y);
    if (d > REACH) {
      x *= REACH / d;
      y *= REACH / d;
    }
    setKnob({ x, y });
    worldRef.current?.stick(-y / REACH, x / REACH, run);
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (finger.current !== e.pointerId) return;
    finger.current = null;
    setKnob({ x: 0, y: 0 });
    worldRef.current?.stick(0, 0, run);
  };

  return (
    <div className="touch-walk">
      <div
        className="stick"
        role="application"
        aria-label={t('walk.stick')}
        onPointerDown={(e) => {
          finger.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <span className="stick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
      <div className="touch-buttons">
        <button
          type="button"
          className="tool"
          aria-label={t('walk.jump')}
          onClick={() => worldRef.current?.jump()}
        >
          <Icon name="jump" />
        </button>
        <button
          type="button"
          className="tool touch-run"
          aria-pressed={run}
          onClick={() => setRun(!run)}
        >
          {t('walk.run')}
        </button>
      </div>
    </div>
  );
}
