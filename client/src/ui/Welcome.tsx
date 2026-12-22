import { useI18n } from '../i18n';
import { Icon } from './icons';
import type { DockChoice } from './Dock';

/** First visit: what this is and three ways in, over the city as it swoops into view. */
export function Welcome({ onChoose }: { onChoose: (c: DockChoice) => void }) {
  const { t } = useI18n();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <h1 id="welcome-title">{t('app.city')}</h1>
      <p>{t('welcome.text')}</p>
      <div className="welcome-ways">
        <button type="button" className="action" onClick={() => onChoose('orbit')}>
          <Icon name="fly" />
          {t('welcome.fly')}
        </button>
        <button type="button" className="action quiet" onClick={() => onChoose('walk')}>
          <Icon name="walk" />
          {t('welcome.walk')}
        </button>
        <button type="button" className="action quiet" onClick={() => onChoose('tour')}>
          <Icon name="tour" />
          {t('welcome.tour')}
        </button>
      </div>
    </section>
  );
}
