import { useI18n } from '../i18n';
import { WorldCanvas } from './WorldCanvas';

export function App() {
  const { t, lang, setLang } = useI18n();

  return (
    <>
      <WorldCanvas />
      <header className="hud hud-top">
        <div>
          <h1>{t('app.title')}</h1>
          <p>{t('app.status')}</p>
        </div>
        <button type="button" onClick={() => setLang(lang === 'ne' ? 'en' : 'ne')}>
          {t('lang.switch')}
        </button>
      </header>
      <footer className="hud hud-bottom">{t('attribution')}</footer>
    </>
  );
}
