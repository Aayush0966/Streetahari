import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import type { WorldStatus } from '../world/World';

/** The same view of the chowk that the page shows before the app starts. */
export function Splash({ status }: { status: WorldStatus }) {
  const { t, n, lang } = useI18n();
  const [gone, setGone] = useState(false);
  const failed = status.state === 'missing' || status.state === 'error';
  const done = status.state === 'ready';
  const percent = status.state === 'loading' ? Math.round(status.progress * 100) : 100;
  const caption = status.state === 'loading' ? t(`status.${status.stage}`) : t('status.ready');
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setGone(true), 1000);
    return () => window.clearTimeout(id);
  }, [done]);
  if (gone) return null;
  return (
    <div className="splash" data-done={done} lang={lang}>
      <div className="splash-words">
        <div>
          <p className="splash-region">
            <svg viewBox="0 0 52 18" width="52" height="18" aria-hidden="true">
              <path d="M1 16 9 10 12 12 21 3 28 10 32 7 37 12 40 10 51 16M15 9 19 8 21 10 24 6M25 13 28 10" />
            </svg>
            {t('app.region')}
          </p>
          <p className="splash-name">{t('app.city')}</p>
        </div>
        {failed ? (
          <div className="splash-text" role="alert">
            <p>{t('status.error')}</p>
            <button type="button" className="action" onClick={() => location.reload()}>
              {t('status.retry')}
            </button>
          </div>
        ) : (
          <div
            className="splash-progress"
            role="progressbar"
            aria-label={t('status.loading')}
            aria-valuenow={percent}
            aria-valuetext={`${caption} · ${n(percent)}%`}
          >
            <span>{caption}</span>
            <span className="splash-number">{n(percent)}%</span>
            <div className="splash-bar">
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
