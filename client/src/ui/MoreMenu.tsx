import { useEffect } from 'react';
import { useI18n, type Key } from '../i18n';
import { QUALITIES, type Quality } from '../world/quality';
import { Icon } from './icons';

interface Props {
  open: boolean;
  onOpen: (open: boolean) => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  tags: boolean;
  onTags: (on: boolean) => void;
  fullscreen: boolean;
  /** Undefined where the browser can't. */
  onFullscreen?: () => void;
  onPhoto: () => void;
  onShare: () => void;
  onHide: () => void;
  onHelp: () => void;
}

export function MoreMenu(p: Props) {
  const { t } = useI18n();
  const { open, onOpen } = p;
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onOpen]);
  const then = (fn: () => void) => () => {
    fn();
    onOpen(false);
  };
  return (
    <div className="more">
      <button
        type="button"
        className="tool"
        aria-label={t('more.button')}
        title={t('more.button')}
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="panel more-panel">
          <fieldset>
            <legend>{t('more.quality')}</legend>
            <div className="segments">
              {QUALITIES.map((q) => (
                <label key={q}>
                  <input
                    type="radio"
                    name="quality"
                    checked={p.quality === q}
                    onChange={() => p.onQuality(q)}
                  />
                  <span>{t(`quality.${q}` satisfies Key)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="row">
            {t('more.tags')}
            <input type="checkbox" checked={p.tags} onChange={(e) => p.onTags(e.target.checked)} />
          </label>
          {/* These two have their own buttons in the header where there is room. */}
          <button type="button" className="row narrow" onClick={then(p.onPhoto)}>
            {t('photo.button')}
          </button>
          <button type="button" className="row narrow" onClick={then(p.onShare)}>
            {t('share.button')}
          </button>
          <button type="button" className="row" onClick={then(p.onHide)}>
            {t('more.hide')}
          </button>
          {p.onFullscreen && (
            <button type="button" className="row" onClick={then(p.onFullscreen)}>
              {t(p.fullscreen ? 'fullscreen.exit' : 'fullscreen.enter')}
            </button>
          )}
          <button type="button" className="row" onClick={then(p.onHelp)}>
            {t('more.help')}
          </button>
        </div>
      )}
    </div>
  );
}
