import { useI18n } from '../i18n';
import { Icon } from './icons';
import type { DockChoice } from './Dock';

/** First visit: what this is and three ways in, over the city as it swoops into view. */
export function Welcome({ onChoose }: { onChoose: (c: DockChoice) => void }) {
  const { t, lang } = useI18n();
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <h1 id="welcome-title">
        {t('app.city')}
        <span lang={lang === 'ne' ? 'en' : 'ne'}>{lang === 'ne' ? 'Itahari' : 'इटहरी'}</span>
      </h1>
      <p>{t('welcome.text')}</p>
      <div className="welcome-ways">
        <button type="button" className="action" onClick={() => onChoose('film')}>
          <Icon name="play" />
          {t('welcome.film')}
        </button>
        <button type="button" className="action quiet" onClick={() => onChoose('walk')}>
          <Icon name="walk" />
          {t('welcome.walk')}
        </button>
        <button type="button" className="action quiet" onClick={() => onChoose('orbit')}>
          <Icon name="fly" />
          {t('welcome.fly')}
        </button>
      </div>
    </section>
  );
}
