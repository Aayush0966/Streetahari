import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { asset } from '../kit/asset';
import type { WorldStatus } from '../world/World';

/** A picture of the city, taken in the city itself, while the real one is on its way. */
export function Splash({ status }: { status: WorldStatus }) {
  const { t, n, lang } = useI18n();
  const [gone, setGone] = useState(false);
  const failed = status.state === 'missing' || status.state === 'error';
  const done = status.state === 'ready';
  const progress = status.state === 'loading' ? status.progress : 1;
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setGone(true), 1200);
    return () => window.clearTimeout(id);
  }, [done]);
  if (gone) return null;
  return (
    <div className="splash" data-done={done}>
      <img src={asset('/loading/city.webp')} alt="" />
      <div className="splash-words">
        <p className="splash-name" lang={lang}>
          {t('app.city')}
        </p>
        {failed ? (
          <div className="splash-text" role="alert">
            <p>{t('status.error')}</p>
            <button type="button" className="action" onClick={() => location.reload()}>
              {t('status.retry')}
            </button>
          </div>
        ) : (
          <div
            className="splash-bar"
            role="progressbar"
            aria-label={t('status.loading')}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuetext={`${n(Math.round(progress * 100))}%`}
          >
            <span style={{ scale: `${progress} 1` }} />
          </div>
        )}
      </div>
    </div>
  );
}
