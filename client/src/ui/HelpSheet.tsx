import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { Icon } from './icons';

const K = ({ children }: { children: ReactNode }) => <kbd>{children}</kbd>;

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const rows = (items: [ReactNode, string][]) => (
    <dl>
      {items.map(([keys, what]) => (
        <div key={what}>
          <dt>{keys}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
  const wasd = (
    <>
      <K>W</K> <K>A</K> <K>S</K> <K>D</K>
    </>
  );
  return (
    <dialog
      ref={dialog}
      className="panel help"
      aria-label={t('help.title')}
      onCancel={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <header>
        <h2>{t('help.title')}</h2>
        <button type="button" className="tool" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="help-columns">
        <section>
          <h3>{t('help.fly')}</h3>
          {rows([
            [t('help.double'), t('help.land')],
            [
              <>
                {t('help.drag')}, <K>Q</K> <K>E</K>
              </>,
              t('help.turn'),
            ],
            [
              <>
                {t('help.drag.right')}, {wasd}
              </>,
              t('help.pan'),
            ],
            [
              <>
                {t('help.scroll')}, <K>R</K> <K>F</K>
              </>,
              t('help.zoom'),
            ],
          ])}
        </section>
        <section>
          <h3>{t('help.walk')}</h3>
          {rows([
            [wasd, t('help.move')],
            [
              <>
                {t('help.drag')}, <K>Q</K> <K>E</K>
              </>,
              t('help.look'),
            ],
            [t('help.double'), t('help.go')],
            [t('help.click'), t('help.lock')],
            [
              <>
                <K>Shift</K>, <K>Space</K>
              </>,
              t('help.runjump'),
            ],
          ])}
        </section>
        <section>
          <h3>{t('help.bike')}</h3>
          {rows([
            [wasd, t('help.bike.move')],
            [<K key="k">Space</K>, t('help.bike.brake')],
            [<K key="k">C</K>, t('bike.view')],
            [<K key="k">B</K>, t('bike.horn')],
          ])}
        </section>
        <section>
          <h3>{t('help.any')}</h3>
          {rows([
            [
              <>
                <K>1</K> <K>2</K> <K>3</K> <K>4</K> <K>5</K> <K>6</K> <K>7</K>
              </>,
              t('help.modes'),
            ],
            [<K key="k">/</K>, t('help.find')],
            [<K key="k">M</K>, t('help.map')],
            [<K key="k">N</K>, t('help.sound')],
            [<K key="k">L</K>, t('help.names')],
            [<K key="k">H</K>, t('help.clean')],
            [<K key="k">?</K>, t('help.this')],
          ])}
        </section>
      </div>
      <p className="attribution">{t('attribution')}</p>
    </dialog>
  );
}
