import type { RefObject } from 'react';
import { useI18n } from '../i18n';
import { shortName } from '../world/names';
import type { LandmarkRecord } from '../world/phase0';
import type { PickedSpot, World } from '../world/World';
import { Icon } from './icons';

/** What to do with a spot picked on the ground. */
export function PickCard({
  spot,
  landmarks,
  worldRef,
  onPhoto,
  onHouse,
}: {
  spot: PickedSpot;
  landmarks: LandmarkRecord[];
  worldRef: RefObject<World | null>;
  onPhoto: () => void;
  onHouse: () => void;
}) {
  const { t, lang } = useI18n();
  const near = landmarks.find((lm) => lm.id === spot.near);
  return (
    <section className="panel card pick-card" aria-live="polite">
      <h2>{near ? t('pick.near', { place: shortName(near, lang) }) : t('pick.spot')}</h2>
      {!spot.town && <p>{t('pick.view')}</p>}
      <div className="card-actions">
        {spot.town && (
          <button
            type="button"
            className="action"
            onClick={() => worldRef.current?.landAt(spot.x, spot.z)}
          >
            <Icon name="land" />
            {t('pick.land')}
          </button>
        )}
        <button
          type="button"
          className="tool"
          aria-label={t('photo.short')}
          title={t('photo.short')}
          onClick={onPhoto}
        >
          <Icon name="photo" />
        </button>
        {spot.building && (
          <button
            type="button"
            className="tool"
            aria-label={t('house.short')}
            title={t('house.short')}
            onClick={onHouse}
          >
            <Icon name="brush" />
          </button>
        )}
        <button
          type="button"
          className="tool"
          aria-label={t('close')}
          onClick={() => worldRef.current?.clearPick()}
        >
          <Icon name="close" />
        </button>
      </div>
    </section>
  );
}
