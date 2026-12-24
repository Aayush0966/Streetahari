import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { RideNote } from '../sim/bikeRules';
import type { World } from '../world/World';
import { Icon } from './icons';

const REACH = 44; // px from the middle of the stick to its edge

/** Hold to hoot, by mouse, thumb or key. */
function Horn({ worldRef }: { worldRef: RefObject<World | null> }) {
  const { t } = useI18n();
  const hoot = (on: boolean) => worldRef.current?.horn(on);
  return (
    <button
      type="button"
      className="tool"
      aria-label={t('bike.horn')}
      title={`${t('bike.horn')} (B)`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        hoot(true);
      }}
      onPointerUp={() => hoot(false)}
      onPointerCancel={() => hoot(false)}
      onKeyDown={(e) => e.key === 'Enter' && hoot(true)}
      onKeyUp={() => hoot(false)}
      onBlur={() => hoot(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon name="horn" />
    </button>
  );
}

function ViewButton({ worldRef }: { worldRef: RefObject<World | null> }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="tool"
      aria-label={t('bike.view')}
      title={`${t('bike.view')} (C)`}
      onClick={() => worldRef.current?.changeBikeView()}
    >
      <Icon name="seat" />
    </button>
  );
}

function Stick({ worldRef }: { worldRef: RefObject<World | null> }) {
  const { t } = useI18n();
  const knob = useRef<HTMLSpanElement>(null);
  const finger = useRef<number | null>(null);
  const put = (x: number, y: number) => {
    knob.current!.style.transform = `translate(${x}px, ${y}px)`;
    worldRef.current?.stick(-y / REACH, x / REACH, false);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (finger.current !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    const k = Math.min(1, REACH / (Math.hypot(x, y) || 1));
    put(x * k, y * k);
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    if (finger.current !== e.pointerId) return;
    finger.current = null;
    put(0, 0);
  };
  return (
    <div
      className="stick"
      role="application"
      aria-label={t('bike.stick')}
      onPointerDown={(e) => {
        finger.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <span ref={knob} className="stick-knob" />
    </div>
  );
}

/** Speed, gear and revs, a word when a rule is broken, and the thumb controls. */
export function BikePanel({
  worldRef,
  touch,
}: {
  worldRef: RefObject<World | null>;
  touch: boolean;
}) {
  const { t } = useI18n();
  const speed = useRef<HTMLElement>(null);
  const gear = useRef<HTMLElement>(null);
  const revs = useRef<HTMLElement>(null);
  const [note, setNote] = useState<RideNote | null>(null);
  useEffect(() => {
    // Straight to the page: these change on every frame.
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const s = worldRef.current?.rideState();
      if (!s) return;
      const kmh = String(Math.round(s.kmh));
      if (speed.current!.textContent !== kmh) speed.current!.textContent = kmh;
      const g = String(s.gear);
      if (gear.current!.textContent !== g) gear.current!.textContent = g;
      revs.current!.style.scale = `${Math.min(1, s.revs).toFixed(3)} 1`;
      revs.current!.dataset.high = String(s.revs > 0.88);
      setNote(s.note);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [worldRef]);

  return (
    <>
      <p className="note" role="status" hidden={!note}>
        {note && t(`bike.${note}`)}
      </p>
      <div className="clocks">
        {!touch && <Horn worldRef={worldRef} />}
        <div className="clocks-dial">
          <p>
            <b ref={speed}>0</b> <span>{t('bike.speed')}</span>
          </p>
          <p>
            <span>{t('bike.gear')}</span> <b ref={gear}>1</b>
          </p>
          <i ref={revs} aria-hidden="true" />
        </div>
        {!touch && <ViewButton worldRef={worldRef} />}
      </div>
      {touch && (
        <div className="touch-walk">
          <Stick worldRef={worldRef} />
          <div className="touch-buttons">
            <ViewButton worldRef={worldRef} />
            <Horn worldRef={worldRef} />
          </div>
        </div>
      )}
    </>
  );
}
