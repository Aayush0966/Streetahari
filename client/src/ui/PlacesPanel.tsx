import { useId, useState } from 'react';
import { useI18n } from '../i18n';
import { landmarkName } from '../world/labels';
import type { LandmarkRecord } from '../world/phase0';

interface Props {
  landmarks: LandmarkRecord[];
  onPick: (id: string) => void;
}

/** "Places" list: fast travel to the landmarks (plan §5, P1). */
export function PlacesPanel({ landmarks, onPick }: Props) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div className="places">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        {t('places.button')}
      </button>
      {open && (
        <ul id={listId} className="places-list">
          {landmarks.map((lm) => (
            <li key={lm.id}>
              <button
                type="button"
                lang={lang === 'ne' && lm.ne ? 'ne' : 'en'}
                onClick={() => {
                  onPick(lm.id);
                  setOpen(false);
                }}
              >
                <span className={`places-dot lm-${lm.kind}`} aria-hidden="true" />
                {landmarkName(lm, lang)}
                {lm.status === 'needs_check' && (
                  <span className="places-flag">{t('places.needsCheck')}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
