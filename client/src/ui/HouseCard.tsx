import { useState, type ReactNode } from 'react';
import { useI18n, type Key } from '../i18n';
import type { Finish, HouseFix } from '../kit/housePlan';
import { Icon } from './icons';

const COLOURS = [
  '#E9DFC8', '#F2C94C', '#E8A15B', '#D9705B', '#C97B9A', '#8E7CC3',
  '#6FA8DC', '#4FB3B0', '#7DBE8A', '#B9C7A0', '#C9C3B8', '#F4F1EA',
]; // prettier-ignore
const FINISHES: Finish[] = ['paint', 'plaster', 'brick', 'frame', 'concrete', 'tile'];
const KINDS = ['house', 'shop', 'modern', 'shed'] as const;
const ROOFS = ['flat', 'blue', 'red', 'green'] as const;

/** For people who know the building: put its colour, walls, floors and roof right. */
export function HouseCard({
  start,
  fix,
  total,
  onChange,
  onUndo,
  onDownload,
  onClose,
}: {
  /** How it is drawn now. */
  start: Required<Omit<HouseFix, 'kind'>> & { kind: string };
  fix: HouseFix | undefined;
  /** Buildings corrected so far on this device. */
  total: number;
  onChange: (fix: HouseFix) => void;
  onUndo: () => void;
  onDownload: () => void;
  onClose: () => void;
}) {
  const { t, n } = useI18n();
  const [first] = useState(start);
  const now = { ...first, ...fix };
  const set = (change: HouseFix) => onChange({ ...fix, ...change });
  // A wall with a colour is painted, unless they say it is tiled.
  const colour = (wall: string) => set({ wall, finish: now.finish === 'tile' ? 'tile' : 'paint' });
  const choice = <T extends string>(
    legend: Key,
    name: string,
    options: readonly T[],
    value: string,
    pick: (v: T) => void,
    label: (v: T) => Key,
  ): ReactNode => (
    <fieldset>
      <legend>{t(legend)}</legend>
      <div className="choices">
        {options.map((o) => (
          <label key={o}>
            <input type="radio" name={name} checked={value === o} onChange={() => pick(o)} />
            <span>{t(label(o))}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <section
      className="panel card side-card house-card"
      data-keep-out
      aria-label={t('house.title')}
    >
      <header>
        <h2>{t('house.title')}</h2>
        <button type="button" className="tool" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="side-scroll">
        <fieldset>
          <legend>{t('house.colour')}</legend>
          <div className="swatches">
            {COLOURS.map((c) => (
              <label key={c} style={{ background: c }}>
                <input
                  type="radio"
                  name="colour"
                  aria-label={c}
                  checked={now.wall.toUpperCase() === c}
                  onChange={() => colour(c)}
                />
              </label>
            ))}
            <label className="swatch-any" title={t('house.colour.other')}>
              <input
                type="color"
                aria-label={t('house.colour.other')}
                value={now.wall.toLowerCase()}
                onChange={(e) => colour(e.target.value)}
              />
            </label>
          </div>
        </fieldset>
        {choice(
          'house.finish',
          'finish',
          FINISHES,
          now.finish,
          (finish) => set({ finish }),
          (v) => `finish.${v}`,
        )}
        <div className="stepper" role="group" aria-label={t('house.floors')}>
          <span>{t('house.floors')}</span>
          <button
            type="button"
            className="tool"
            aria-label={t('house.fewer')}
            disabled={now.floors <= 1}
            onClick={() => set({ floors: now.floors - 1 })}
          >
            <Icon name="minus" />
          </button>
          <output>{n(now.floors)}</output>
          <button
            type="button"
            className="tool"
            aria-label={t('house.more')}
            disabled={now.floors >= 14}
            onClick={() => set({ floors: now.floors + 1 })}
          >
            <Icon name="plus" />
          </button>
        </div>
        {choice(
          'house.kind',
          'kind',
          KINDS,
          now.kind,
          (kind) => set({ kind }),
          (v) => `kind.${v}`,
        )}
        {choice(
          'house.roof',
          'roof',
          ROOFS,
          now.roof,
          (roof) => set({ roof }),
          (v) => `roof.${v}`,
        )}
      </div>
      <div className="card-actions">
        <button type="button" className="action" onClick={onClose}>
          {t('house.done')}
        </button>
        {fix && (
          <button type="button" className="action quiet" onClick={onUndo}>
            {t('house.undo')}
          </button>
        )}
      </div>
      {total > 0 && (
        <p className="fine">
          {t('house.kept')}{' '}
          <button type="button" className="link" onClick={onDownload}>
            {t('house.download', { count: total })}
          </button>
        </p>
      )}
    </section>
  );
}
