import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n, type Key } from '../i18n';
import { landmarkName, shortName } from '../world/names';
import type { LandmarkRecord } from '../world/phase0';
import type { ViewState } from '../world/World';
import { Icon } from './icons';
import { useDismiss } from './useDismiss';
import type { Pin } from '../world/pins';

interface Props {
  landmarks: LandmarkRecord[];
  view: ViewState | null;
  open: boolean;
  onOpen: (open: boolean) => void;
  onPick: (id: string) => void;
  /** Stories and pinned photos. */
  pins: Pin[];
  onPin: (id: string) => void;
  onMap: () => void;
}

const GROUPS: { label: Key; kinds: string[] }[] = [
  { label: 'places.group.streets', kinds: ['junction', 'street'] },
  { label: 'places.group.sights', kinds: ['temple', 'water'] },
  { label: 'places.group.shops', kinds: ['commercial'] },
  { label: 'places.group.public', kinds: ['civic', 'school'] },
  { label: 'places.group.far', kinds: ['far'] },
];

/**
 * Where you are, on a plate like the ones on Nepal's vehicles, and the way to anywhere
 * else: press it to search the landmarks.
 */
export function PlacesPanel({ landmarks, view, open, onOpen, onPick, pins, onPin, onMap }: Props) {
  const { t, n, lang } = useI18n();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const plate = useRef<HTMLButtonElement>(null);
  const here = landmarks.find((lm) => lm.id === view?.near);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const close = () => {
    onOpen(false);
    setQuery('');
    plate.current?.focus({ preventScroll: true });
  };

  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, close);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Either language finds a place, whichever one the page is in.
    const hits = landmarks.filter(
      (lm) => !q || lm.en.toLowerCase().includes(q) || lm.ne?.includes(q),
    );
    return GROUPS.map((g) => ({
      ...g,
      places: hits.filter((lm) => g.kinds.includes(lm.kind)),
    })).filter((g) => g.places.length);
  }, [landmarks, query]);

  const told = pins.filter((p) => p.title.toLowerCase().includes(query.trim().toLowerCase()));

  const go = (id: string) => {
    onPick(id);
    close();
  };

  const away = (lm: LandmarkRecord) => {
    if (!view) return '';
    const m = Math.hypot(lm.x - view.x, lm.z - view.z);
    if (m >= 2000) return `${n(Math.round(m / 1000))} ${lang === 'ne' ? 'किमी' : 'km'}`;
    return `${n(Math.round(m / 10) * 10)} ${lang === 'ne' ? 'मि' : 'm'}`;
  };

  return (
    <div ref={box} className="places" data-keep-out>
      <button
        ref={plate}
        type="button"
        className="plate"
        aria-expanded={open}
        aria-label={`${here ? landmarkName(here, lang) : t('app.city')}. ${t('places.button')}`}
        onClick={() => (open ? close() : onOpen(true))}
      >
        <span className="plate-name" key={here?.id ?? ''}>
          {here ? shortName(here, lang) : t('app.city')}
        </span>
        <Icon name="search" />
      </button>
      {open && (
        <div className="panel places-panel">
          <div className="places-top">
            <input
              ref={input}
              type="search"
              className="places-search"
              placeholder={t('places.search')}
              aria-label={t('places.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const first = groups[0]?.places[0];
                if (e.key !== 'Enter' || !query || !first) return;
                e.preventDefault(); // or the same key press reopens the panel from its button
                go(first.id);
              }}
            />
            <button
              type="button"
              className="tool"
              aria-label={t('map.open')}
              title={t('map.open')}
              onClick={() => {
                setQuery('');
                onMap();
              }}
            >
              <Icon name="map" />
            </button>
          </div>
          <div className="places-scroll">
            {groups.map((g) => (
              <section key={g.label}>
                <h2>{t(g.label)}</h2>
                <ul>
                  {g.places.map((lm) => (
                    <li key={lm.id}>
                      <button type="button" className="place" onClick={() => go(lm.id)}>
                        <span className={`place-dot lm-${lm.kind}`} aria-hidden="true" />
                        <span className="place-name" lang={lang === 'ne' && lm.ne ? 'ne' : 'en'}>
                          {landmarkName(lm, lang)}
                        </span>
                        <span className="place-away">{away(lm)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {told.length > 0 && (
              <section>
                <h2>{t('places.group.stories')}</h2>
                <ul>
                  {told.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="place"
                        onClick={() => {
                          onPin(p.id);
                          close();
                        }}
                      >
                        {p.thumb ? (
                          <img className="place-thumb" src={p.thumb} alt="" />
                        ) : (
                          <Icon name="story" />
                        )}
                        <span className="place-name">{p.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!groups.length && !told.length && (
              <p className="places-none">{t('places.none', { query })}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
