import { useEffect, useRef, useState } from 'react';
import { useI18n, type Key } from '../i18n';
import { asset } from '../kit/asset';
import type { WorldStatus } from '../world/World';
import { SCENES } from './loadingFilm';

/** A film is only worth its download where the city itself will not have to wait for it. */
function mayPlay() {
  const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  if (net?.saveData || (net?.effectiveType && net.effectiveType !== '4g')) return false;
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function LoadingFilm({ onScene }: { onScene: (scene: Key) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [plays] = useState(mayPlay);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // Browsers only start a film by themselves when it is silent, and look at this, not at JSX.
    v.muted = true;
    v.play().catch(() => {}); // not allowed to: the still picture stays
    return () => {
      // Let go of the download and the decoder, both are wanted by the city.
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, []);
  return (
    <div className="splash-film" aria-hidden="true">
      <img src={asset('/loading/poster.jpg')} alt="" />
      {plays && (
        <video
          ref={video}
          data-playing={playing}
          src={asset('/loading/film.mp4')}
          loop
          muted
          playsInline
          disablePictureInPicture
          tabIndex={-1}
          onPlaying={() => setPlaying(true)}
          onTimeUpdate={(e) => {
            const at = e.currentTarget.currentTime;
            onScene(SCENES.findLast(([from]) => at >= from)![1]);
          }}
        />
      )}
    </div>
  );
}

/** Scenes of the city while it loads; its name fills with colour as it arrives. */
export function Splash({ status }: { status: WorldStatus }) {
  const { t, n, lang } = useI18n();
  const [scene, setScene] = useState<Key>(SCENES[0]![1]);
  const [gone, setGone] = useState(false);
  const failed = status.state === 'missing' || status.state === 'error';
  const done = status.state === 'ready';
  const progress = status.state === 'loading' ? status.progress : 1;
  const percent = Math.round(progress * 100);
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(() => setGone(true), 1200);
    return () => window.clearTimeout(id);
  }, [done]);
  if (gone) return null;
  const name = t('app.city');
  return (
    <div className="splash" data-done={done}>
      <LoadingFilm onScene={setScene} />
      <div className="splash-words">
        <div className="splash-name" lang={lang} aria-hidden="true">
          {name}
          <span style={{ clipPath: `inset(-20% ${failed ? 100 : 100 - percent}% -20% -5%)` }}>
            {name}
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
          <div className="splash-text">
            <p role="status">
              {t('status.loading')} <span className="splash-percent">{n(percent)}%</span>
            </p>
            <p className="splash-scene" key={scene} aria-hidden="true">
              {t(scene)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
