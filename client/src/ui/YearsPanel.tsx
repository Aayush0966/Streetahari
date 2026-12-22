import type { RefObject } from 'react';
import { useI18n } from '../i18n';
import { FIRST_YEAR, LAST_YEAR } from '../world/growthYears';
import type { World, YearsState } from '../world/World';
import { Icon } from './icons';

const YEARS = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);

/** Pull the city back and forth between 2016 and 2023. */
export function YearsPanel({
  years,
  worldRef,
}: {
  years: YearsState;
  worldRef: RefObject<World | null>;
}) {
  const { t, n } = useI18n();
  const shown = Math.floor(years.year + 1e-6);
  const done = ((years.year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR)) * 100;
  const play = () => {
    const from = years.year >= LAST_YEAR ? FIRST_YEAR : years.year;
    worldRef.current?.setYear(from, !years.playing);
  };
  return (
    <section className="panel years" data-keep-out aria-label={t('years.title')}>
      <div className="years-top">
        <p className="years-now">{n(shown)}</p>
        <dl className="years-counts">
          <div data-kind="built">
            <dt>{t('years.built')}</dt>
            <dd>{n(years.built)}</dd>
          </div>
          <div data-kind="raised">
            <dt>{t('years.raised')}</dt>
            <dd>{n(years.raised)}</dd>
          </div>
        </dl>
        <button
          type="button"
          className="tool"
          aria-label={t('years.close')}
          title={t('years.close')}
          onClick={() => worldRef.current?.endYears()}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="years-line">
        <button
          type="button"
          className="tool play"
          aria-label={t(years.playing ? 'film.pause' : 'film.play')}
          onClick={play}
        >
          <Icon name={years.playing ? 'pause' : 'play'} />
        </button>
        <div className="years-track">
          <input
            type="range"
            min={FIRST_YEAR}
            max={LAST_YEAR}
            step={0.02}
            value={years.year}
            style={{ '--done': `${done}%` } as React.CSSProperties}
            aria-label={t('years.slider')}
            aria-valuetext={n(shown)}
            onChange={(e) => worldRef.current?.setYear(Number(e.target.value))}
            onKeyDown={(e) => {
              const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
              if (!by) return;
              e.preventDefault();
              worldRef.current?.setYear(shown + by);
            }}
          />
          <div className="years-ticks">
            {YEARS.map((y) => (
              <button
                key={y}
                type="button"
                tabIndex={-1}
                aria-pressed={y === shown}
                onClick={() => worldRef.current?.setYear(y)}
              >
                {n(y)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="fine">{t('years.source')}</p>
    </section>
  );
}
