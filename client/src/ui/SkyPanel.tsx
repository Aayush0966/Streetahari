import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useI18n, type Key } from '../i18n';
import { FESTIVAL_NAMES, WEATHER_NAMES, type FestivalName, type WeatherName } from '../world/moods';
import type { World, WorldCallbacks } from '../world/World';
import { Icon } from './icons';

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

/**
 * The sky over Itahari as a dial: drag the sun along its path to change the hour. Live by
 * default. Below it, the weather and the festivals.
 */
export function SkyPanel({
  clock,
  open,
  onOpen,
  weather,
  onWeather,
  festival,
  onFestival,
  worldRef,
}: {
  clock: Clock;
  open: boolean;
  onOpen: (open: boolean) => void;
  weather: WeatherName;
  onWeather: (w: WeatherName) => void;
  festival: FestivalName | null;
  onFestival: (f: FestivalName | null) => void;
  worldRef: RefObject<World | null>;
}) {
  const { t, n } = useI18n();
  const [playing, setPlaying] = useState(false);
  const [day, setDay] = useState({ sunrise: 360, sunset: 1080 });
  const label = n(clock.label);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onOpen]);

  const sun = useMemo(() => {
    const { sunrise, sunset } = day;
    const y = sunCurve(sunrise, sunset);
    const path = Array.from({ length: 73 }, (_, i) => i * 20)
      .map((m, i) => `${i ? 'L' : 'M'}${((m / 1440) * W).toFixed(1)} ${y(m).toFixed(1)}`)
      .join('');
    return { sunrise, sunset, y, path };
  }, [day]);

  const hold = (minutes: number | null, glide: boolean) => {
    setPlaying(false);
    worldRef.current?.setTimeOfDay(minutes, glide);
  };
  const x = (clock.minutes / 1440) * W;
  const y = sun.y(clock.minutes);
  const up = clock.minutes > sun.sunrise && clock.minutes < sun.sunset;

  return (
    <div className="sky">
      <button
        type="button"
        className="tool sky-button"
        aria-expanded={open}
        aria-label={`${t('sky.button')}: ${label}`}
        title={t('sky.button')}
        onClick={() => {
          if (worldRef.current) setDay(worldRef.current.sunTimes());
          onOpen(!open);
        }}
      >
        <Icon name={weather !== 'clear' ? weather : clock.night > 0.5 ? 'moon' : 'sun'} />
        <span className="sky-time">{label}</span>
      </button>
      {open && (
        <div className="panel sky-panel" role="group" aria-label={t('sky.button')}>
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
              <text x={(sun.sunrise / 1440) * W - 4} y={HORIZON - 7} textAnchor="end">
                {n(clockOf(sun.sunrise))}
              </text>
              <text x={(sun.sunset / 1440) * W + 4} y={HORIZON - 7}>
                {n(clockOf(sun.sunset))}
              </text>
              <circle cx={x} cy={y} r="17" className="sky-glow" />
              <circle cx={x} cy={y} r="9" className="sky-sun" />
            </svg>
            <p className="sky-now">
              {label}
              {clock.live && <span>{t('clock.live')}</span>}
            </p>
            <input
              type="range"
              min={0}
              max={1439}
              step={5}
              value={clock.minutes}
              aria-label={t('clock.slider')}
              aria-valuetext={label}
              onChange={(e) => hold(Number(e.target.value), false)}
            />
          </div>
          <div className="sky-play">
            <button
              type="button"
              className="chip"
              aria-pressed={playing}
              onClick={() => {
                worldRef.current?.setTimelapse(!playing);
                setPlaying(!playing);
              }}
            >
              <Icon name={playing ? 'pause' : 'play'} />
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
          <fieldset>
            <legend>{t('sky.weather')}</legend>
            <div className="choices even">
              {WEATHER_NAMES.map((w) => (
                <label key={w}>
                  <input
                    type="radio"
                    name="weather"
                    checked={weather === w}
                    onChange={() => onWeather(w)}
                  />
                  <span>{t(`weather.${w}` satisfies Key)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t('sky.festival')}</legend>
            <div className="festivals">
              {FESTIVAL_NAMES.map((f) => (
                <button
                  key={f}
                  type="button"
                  className="festival"
                  data-festival={f}
                  aria-pressed={festival === f}
                  onClick={() => onFestival(festival === f ? null : f)}
                >
                  {t(`festival.${f}` satisfies Key)}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </div>
  );
}
