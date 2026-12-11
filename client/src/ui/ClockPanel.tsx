import { useState, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { World, WorldCallbacks } from '../world/World';

export type Clock = Parameters<NonNullable<WorldCallbacks['onClock']>>[0];

const nepaliDigits = (s: string) => s.replace(/\d/g, (d) => '०१२३४५६७८९'[Number(d)]!);

/**
 * Itahari time and the sky that goes with it: live by default (the sun and moon stand
 * where they do over Itahari right now), or held at any hour with the slider, or run
 * forward as a time-lapse.
 */
export function ClockPanel({
  clock,
  worldRef,
}: {
  clock: Clock;
  worldRef: RefObject<World | null>;
}) {
  const { t, lang } = useI18n();
  const [playing, setPlaying] = useState(false);
  const label = lang === 'ne' ? nepaliDigits(clock.label) : clock.label;
  const icon = clock.night > 0.5 ? '☾' : '☀';
  return (
    <div className="hud hud-clock" role="group" aria-label={t('clock.label')}>
      <div className="clock-time">
        <span aria-hidden="true">{icon}</span> <strong>{label}</strong>{' '}
        <span className="clock-where">{t('clock.where')}</span>
        {clock.live && <span className="clock-live">{t('clock.live')}</span>}
      </div>
      <input
        type="range"
        min={0}
        max={1439}
        step={5}
        value={clock.minutes}
        aria-label={t('clock.slider')}
        aria-valuetext={label}
        onChange={(e) => {
          setPlaying(false);
          worldRef.current?.setTimelapse(false);
          worldRef.current?.setTimeOfDay(Number(e.target.value));
        }}
      />
      <div className="clock-buttons">
        <button
          type="button"
          aria-pressed={playing}
          onClick={() => {
            worldRef.current?.setTimelapse(!playing);
            setPlaying(!playing);
          }}
        >
          {playing ? t('clock.pause') : t('clock.timelapse')}
        </button>
        <button
          type="button"
          disabled={clock.live}
          onClick={() => {
            setPlaying(false);
            worldRef.current?.setTimeOfDay(null);
          }}
        >
          {t('clock.now')}
        </button>
      </div>
    </div>
  );
}
