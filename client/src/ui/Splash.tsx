import { useI18n } from '../i18n';
import type { WorldStatus } from '../world/World';

/** The city's name fills with colour as the city loads. */
export function Splash({ status }: { status: WorldStatus }) {
  const { t, n } = useI18n();
  const failed = status.state === 'missing' || status.state === 'error';
  const progress = status.state === 'loading' ? status.progress : 1;
  const percent = Math.round(progress * 100);
  return (
    <div className="splash" data-done={status.state === 'ready'}>
      <div className="splash-name" lang="ne" aria-hidden="true">
        इटहरी
        <span style={{ clipPath: `inset(-20% ${failed ? 100 : 100 - percent}% -20% -5%)` }}>
          इटहरी
        </span>
      </div>
      {failed ? (
        <div className="splash-text" role="alert">
          <p>{t('status.error')}</p>
          <button type="button" className="action" onClick={() => location.reload()}>
            {t('status.retry')}
          </button>
        </div>
      ) : (
        <p className="splash-text" role="status">
          {t('status.loading')} <span className="splash-percent">{n(percent)}%</span>
        </p>
      )}
    </div>
  );
}
