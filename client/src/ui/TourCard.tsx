import type { RefObject } from 'react';
import { useI18n, type Key } from '../i18n';
import { landmarkName } from '../world/names';
import type { LandmarkRecord } from '../world/phase0';
import type { TourState } from '../world/tour';
import type { World } from '../world/World';
import { Icon } from './icons';

export function TourCard({
  tour,
  landmarks,
  worldRef,
}: {
  tour: TourState;
  landmarks: LandmarkRecord[];
  worldRef: RefObject<World | null>;
}) {
  const { t, lang } = useI18n();
  const place = landmarks.find((lm) => lm.id === tour.id);
  if (!place) return null;
  return (
    <section className="panel card side-card" data-keep-out aria-live="polite">
      <div className="steps" aria-hidden="true">
        {Array.from({ length: tour.total }, (_, i) => (
          <span
            key={i}
            data-state={i < tour.index ? 'seen' : i === tour.index ? 'here' : 'ahead'}
          />
        ))}
      </div>
      <header>
        <h2>{landmarkName(place, lang)}</h2>
        <button
          type="button"
          className="tool"
          aria-label={t('tour.end')}
          title={t('tour.end')}
          onClick={() => worldRef.current?.endTour()}
        >
          <Icon name="close" />
        </button>
      </header>
      <p className="side-text">{t(`tour.${tour.id}` satisfies Key)}</p>
      <div className="card-actions">
        <button
          type="button"
          className="tool"
          aria-label={t('tour.previous')}
          disabled={tour.index === 0}
          onClick={() => worldRef.current?.tourStep(-1)}
        >
          <Icon name="previous" />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t(tour.playing ? 'tour.pause' : 'tour.play')}
          onClick={() => worldRef.current?.tourPlay(!tour.playing)}
        >
          <Icon name={tour.playing ? 'pause' : 'play'} />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('tour.next')}
          onClick={() => worldRef.current?.tourStep(1)}
        >
          <Icon name="next" />
        </button>
        <span className="tour-count">
          {t('tour.stop', { n: tour.index + 1, total: tour.total })}
        </span>
        <button
          type="button"
          className="action"
          onClick={() => {
            worldRef.current?.endTour();
            worldRef.current?.setMode('walk');
          }}
        >
          <Icon name="land" />
          {t('tour.visit')}
        </button>
      </div>
    </section>
  );
}
