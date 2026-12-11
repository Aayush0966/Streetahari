import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { CameraMode, World, WorldStatus } from '../world/World';
import { ClockPanel, type Clock } from './ClockPanel';
import { PlacesPanel } from './PlacesPanel';
import { WorldCanvas } from './WorldCanvas';

// Walk mode needs a mouse (pointer lock).
const canWalk = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;
const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;

const ZONES = [
  'zone.clothes',
  'zone.goods',
  'zone.salon',
  'zone.lobby',
  'zone.qfx',
  'zone.bazaar',
] as const;
const isZone = (z: string): z is (typeof ZONES)[number] => (ZONES as readonly string[]).includes(z);

export function App() {
  const { t, lang, setLang } = useI18n();
  const [status, setStatus] = useState<WorldStatus>({ state: 'loading' });
  const [mode, setMode] = useState<CameraMode>('orbit');
  const [locked, setLocked] = useState(false);
  const [fps, setFps] = useState<number | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const worldRef = useRef<World | null>(null);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  const ready = status.state === 'ready';
  const statusText =
    status.state === 'loading'
      ? t('status.loading')
      : status.state === 'missing' || status.state === 'error'
        ? t('status.error')
        : null;

  const share = async () => {
    const url = worldRef.current?.shareUrl();
    if (!url) return;
    try {
      if (navigator.share) await navigator.share({ title: t('app.title'), url });
      else {
        await navigator.clipboard.writeText(url);
        setToast(t('share.copied'));
      }
    } catch (err) {
      // Closing the share sheet is not an error.
      if ((err as DOMException)?.name !== 'AbortError') setToast(t('share.failed'));
    }
  };

  const photo = async () => {
    const blob = await worldRef.current?.snapshot();
    if (!blob) {
      setToast(t('photo.failed'));
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `itahari-${(clock?.label ?? '').replace(':', '')}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const toggleFullscreen = () => {
    const done = fullscreen
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    done.catch(() => setToast(t('fullscreen.failed')));
  };

  return (
    <>
      <WorldCanvas
        mode={mode}
        lang={lang}
        worldRef={worldRef}
        onStatus={setStatus}
        onPointerLock={setLocked}
        onZone={setZone}
        onFps={import.meta.env.DEV ? setFps : undefined}
        onClock={setClock}
      />
      <header className="hud hud-top">
        <div className="hud-title">
          <h1>{t('app.title')}</h1>
          {statusText && <p role="status">{statusText}</p>}
        </div>
        <div className="hud-actions">
          {ready && status.landmarks.length > 0 && (
            <PlacesPanel
              landmarks={status.landmarks}
              onPick={(id) => worldRef.current?.flyTo(id)}
            />
          )}
          {canWalk && ready && (
            <button
              type="button"
              aria-pressed={mode === 'walk'}
              onClick={() => setMode(mode === 'walk' ? 'orbit' : 'walk')}
            >
              {mode === 'walk' ? t('mode.orbit') : t('mode.walk')}
            </button>
          )}
          {ready && (
            <>
              <button type="button" onClick={() => void share()}>
                {t('share.button')}
              </button>
              <button type="button" onClick={() => void photo()}>
                {t('photo.button')}
              </button>
            </>
          )}
          {canFullscreen && (
            <button type="button" aria-pressed={fullscreen} onClick={toggleFullscreen}>
              {fullscreen ? t('fullscreen.exit') : t('fullscreen.enter')}
            </button>
          )}
          <button type="button" onClick={() => setLang(lang === 'ne' ? 'en' : 'ne')}>
            {t('lang.switch')}
          </button>
        </div>
      </header>
      {mode === 'walk' && (
        <div className="hud hud-hint" aria-live="polite">
          {locked ? t('walk.hint.locked') : t('walk.hint.click')}
        </div>
      )}
      {mode === 'walk' && locked && <div className="crosshair" aria-hidden="true" />}
      {mode === 'walk' && zone && isZone(zone) && (
        <div className="hud hud-zone" role="status">
          <strong>{t(zone)}</strong>
        </div>
      )}
      {toast && (
        <div className="hud hud-toast" role="status">
          {toast}
        </div>
      )}
      {clock && <ClockPanel clock={clock} worldRef={worldRef} />}
      {import.meta.env.DEV && fps !== null && (
        <div className="hud hud-fps">{t('performance.fps').replace('{fps}', String(fps))}</div>
      )}
      <footer className="hud hud-bottom">{t('attribution')}</footer>
    </>
  );
}
