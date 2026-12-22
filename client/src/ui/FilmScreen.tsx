import { useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n, type Key } from '../i18n';
import en from '../i18n/en.json';
import ne from '../i18n/ne.json';
import type { FilmState, World } from '../world/World';
import { Icon } from './icons';

/** The film's frame: two black bars, a title in both languages, and controls that hide. */
export function FilmScreen({
  film,
  worldRef,
}: {
  film: FilmState;
  worldRef: RefObject<World | null>;
}) {
  const { t, lang } = useI18n();
  const [awake, setAwake] = useState(true);
  const timer = useRef(0);
  const wake = () => {
    setAwake(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAwake(false), 2600);
  };
  useEffect(() => {
    timer.current = window.setTimeout(() => setAwake(false), 2600);
    const onKey = (e: KeyboardEvent) => {
      const world = worldRef.current;
      if (e.key === 'Escape') world?.endFilm();
      else if (e.key === 'ArrowRight') world?.filmStep(1);
      else if (e.key === 'ArrowLeft') world?.filmStep(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('keydown', onKey);
    };
  }, [worldRef]);

  const title = `film.${film.id}` as Key;
  const other = lang === 'ne' ? 'en' : 'ne';
  return (
    <section
      className="film"
      data-awake={awake || !film.playing}
      onPointerMove={wake}
      onPointerDown={wake}
    >
      <div className="film-title" key={film.index}>
        <h2>{t(title)}</h2>
        <p lang={other}>{(other === 'en' ? en : ne)[title]}</p>
      </div>
      <div className="film-controls" onFocus={wake}>
        <button
          type="button"
          className="tool"
          aria-label={t('film.previous')}
          disabled={film.index === 0}
          onClick={() => worldRef.current?.filmStep(-1)}
        >
          <Icon name="previous" />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t(film.playing ? 'film.pause' : 'film.play')}
          onClick={() => worldRef.current?.filmPlay(!film.playing)}
        >
          <Icon name={film.playing ? 'pause' : 'play'} />
        </button>
        <button
          type="button"
          className="tool"
          aria-label={t('film.next')}
          onClick={() => worldRef.current?.filmStep(1)}
        >
          <Icon name="next" />
        </button>
        <div className="steps" aria-hidden="true">
          {Array.from({ length: film.total }, (_, i) => (
            <span
              key={i}
              data-state={i < film.index ? 'seen' : i === film.index ? 'here' : 'ahead'}
            />
          ))}
        </div>
        <button
          type="button"
          className="tool"
          aria-label={t('film.close')}
          title={t('film.close')}
          onClick={() => worldRef.current?.endFilm()}
        >
          <Icon name="close" />
        </button>
      </div>
    </section>
  );
}
