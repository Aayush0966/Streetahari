import { useEffect, useState, type RefObject } from 'react';
import { useI18n, type Key } from '../i18n';
import type { World, WorldCallbacks } from '../world/World';
import { Icon } from './icons';

export type Clock = Parameters<NonNullable<WorldCallbacks['onClock']>>[0];

const MOMENTS = ['sunrise', 'noon', 'sunset', 'night'] as const;

/**
 * Itahari time and the sky that goes with it: live by default (the sun and moon stand
 * where they do over Itahari right now), or held at any hour, or run forward as a
 * time-lapse.
 */
export function ClockPanel({
  clock,
  open,
  onOpen,
  worldRef,
}: {
  clock: Clock;
  open: boolean;
  onOpen: (open: boolean) => void;
  worldRef: RefObject<World | null>;
}) {
  const { t, n } = useI18n();
  const [playing, setPlaying] = useState(false);
  const label = n(clock.label);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onOpen]);

  const hold = (minutes: number | null, glide: boolean) => {
    setPlaying(false);
    worldRef.current?.setTimeOfDay(minutes, glide);
  };

  return (
    <div className="clock">
      <button
        type="button"
        className="tool clock-button"
        aria-expanded={open}
        aria-label={`${t('clock.label')}: ${label}`}
        onClick={() => onOpen(!open)}
      >
        <Icon name={clock.night > 0.5 ? 'moon' : 'sun'} />
        <span className="clock-time">{label}</span>
      </button>
      {open && (
        <div className="panel clock-panel" role="group" aria-label={t('clock.label')}>
          <p className="clock-big">
            {label}
            <span className="clock-state" data-live={clock.live}>
              {t(clock.live ? 'clock.live' : 'clock.held')}
            </span>
          </p>
          <input
            type="range"
            className="clock-slider"
            min={0}
            max={1439}
            step={5}
            value={clock.minutes}
            aria-label={t('clock.slider')}
            aria-valuetext={label}
            onChange={(e) => hold(Number(e.target.value), false)}
          />
          <div className="clock-moments">
            {MOMENTS.map((m) => (
              <button
                key={m}
                type="button"
                className="chip"
                onClick={() => hold(worldRef.current?.sunTimes()[m] ?? 720, true)}
              >
                {t(`clock.${m}` satisfies Key)}
              </button>
            ))}
          </div>
          <div className="clock-moments">
            <button
              type="button"
              className="chip"
              aria-pressed={playing}
              onClick={() => {
                worldRef.current?.setTimelapse(!playing);
                setPlaying(!playing);
              }}
            >
              {t(playing ? 'clock.pause' : 'clock.timelapse')}
            </button>
            <button
              type="button"
              className="chip"
              disabled={clock.live}
              onClick={() => hold(null, true)}
            >
              {t('clock.now')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
