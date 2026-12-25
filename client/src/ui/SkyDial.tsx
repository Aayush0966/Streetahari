import { useMemo, type RefObject } from 'react';
import { useI18n } from '../i18n';
import type { World, WorldCallbacks } from '../world/World';

export type SunTimes = Pick<ReturnType<World['sunTimes']>, 'sunrise' | 'sunset'>;
export type Clock = Parameters<NonNullable<WorldCallbacks['onClock']>>[0];

const W = 312;
const HORIZON = 92;
const HIGH = 74;

/** Height of the sun over the day as a curve that crosses the horizon at rise and set. */
function sunCurve(sunrise: number, sunset: number) {
  const noon = (sunrise + sunset) / 2;
  const wave = (m: number) => Math.cos(((m - noon) / 1440) * Math.PI * 2);
  const zero = wave(sunrise);
  return (m: number) => HORIZON - ((wave(m) - zero) / (1 - zero)) * HIGH;
}

const clockOf = (m: number) =>
  `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, '0')}`;

/** The sky over Itahari as a dial: drag the sun along its path to change the hour. */
export function SkyDial({
  clock,
  times: { sunrise, sunset },
  worldRef,
}: {
  clock: Clock;
  times: SunTimes;
  worldRef: RefObject<World | null>;
}) {
  const { t, n } = useI18n();
  const label = n(clock.label);
  const sun = useMemo(() => {
    const y = sunCurve(sunrise, sunset);
    const path = Array.from({ length: 73 }, (_, i) => i * 20)
      .map((m, i) => `${i ? 'L' : 'M'}${((m / 1440) * W).toFixed(1)} ${y(m).toFixed(1)}`)
      .join('');
    return { y, path };
  }, [sunrise, sunset]);
  const x = (clock.minutes / 1440) * W;
  const y = sun.y(clock.minutes);
  const up = clock.minutes > sunrise && clock.minutes < sunset;

  return (
    <div className="sky-dial" data-up={up}>
      <svg viewBox={`0 0 ${W} 128`} aria-hidden="true">
        <defs>
          <clipPath id="sky-above">
            <rect width={W} height={HORIZON} />
          </clipPath>
          <clipPath id="sky-below">
            <rect y={HORIZON} width={W} height="40" />
          </clipPath>
        </defs>
        <path d={sun.path} className="sky-path" clipPath="url(#sky-above)" />
        <path d={sun.path} className="sky-path under" clipPath="url(#sky-below)" />
        <path d={`M0 ${HORIZON}H${W}`} className="sky-ground" />
        <text x={(sunrise / 1440) * W - 4} y={HORIZON - 7} textAnchor="end">
          {n(clockOf(sunrise))}
        </text>
        <text x={(sunset / 1440) * W + 4} y={HORIZON - 7}>
          {n(clockOf(sunset))}
        </text>
        <circle cx={x} cy={y} r="17" className="sky-glow" />
        <circle cx={x} cy={y} r="9" className="sky-sun" />
      </svg>
      <p className="sky-now">{label}</p>
      <input
        type="range"
        min={0}
        max={1439}
        step={5}
        value={clock.minutes}
        aria-label={t('clock.slider')}
        aria-valuetext={label}
        onChange={(e) => worldRef.current?.setTimeOfDay(Number(e.target.value), false)}
      />
      {clock.live ? (
        <p className="sky-live">{t('clock.live')}</p>
      ) : (
        <button
          type="button"
          className="link sky-live"
          onClick={() => worldRef.current?.setTimeOfDay(null, true)}
        >
          {t('clock.now')}
        </button>
      )}
    </div>
  );
}
