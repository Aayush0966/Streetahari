import { useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { CameraMode, World, WorldStatus } from '../world/World';
import { PlacesPanel } from './PlacesPanel';
import { WorldCanvas } from './WorldCanvas';

// Walk mode needs a mouse (pointer lock); the touch joystick is a later P0 item.
const canWalk = typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches;

// Chromium ignores a `-u-nu-deva` tag on `ne-NP`, but honours the option.
const nepaliNumber = new Intl.NumberFormat('ne', { numberingSystem: 'deva' });
const englishNumber = new Intl.NumberFormat('en');

const ZONES = ['zone.clothes', 'zone.goods', 'zone.salon', 'zone.lobby', 'zone.qfx'] as const;
const isZone = (z: string): z is (typeof ZONES)[number] => (ZONES as readonly string[]).includes(z);

export function App() {
  const { t, lang, setLang } = useI18n();
  const [status, setStatus] = useState<WorldStatus>({ state: 'loading' });
  const [mode, setMode] = useState<CameraMode>('orbit');
  const [locked, setLocked] = useState(false);
  const [fps, setFps] = useState<number | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const worldRef = useRef<World | null>(null);
  const fmt = (n: number) => (lang === 'ne' ? nepaliNumber : englishNumber).format(n);

  let statusText: string;
  switch (status.state) {
    case 'loading':
      statusText = t('status.loading');
      break;
    case 'ready':
      statusText = t('status.ready')
        .replace('{buildings}', fmt(status.buildings))
        .replace('{measured}', fmt(status.measuredHeights));
      break;
    case 'missing':
      statusText = t('status.missing');
      break;
    case 'error':
      statusText = t('status.error');
      break;
  }

  return (
    <>
      <WorldCanvas
        mode={mode}
        lang={lang}
        worldRef={worldRef}
        onStatus={setStatus}
        onPointerLock={setLocked}
        onZone={setZone}
        onFps={setFps}
      />
      <header className="hud hud-top">
        <div className="hud-title">
          <h1>{t('app.title')}</h1>
          <p role="status">{statusText}</p>
        </div>
        <div className="hud-actions">
          {status.state === 'ready' && status.landmarks.length > 0 && (
            <PlacesPanel
              landmarks={status.landmarks}
              onPick={(id) => worldRef.current?.flyTo(id)}
            />
          )}
          {canWalk && status.state === 'ready' && (
            <button
              type="button"
              aria-pressed={mode === 'walk'}
              onClick={() => setMode(mode === 'walk' ? 'orbit' : 'walk')}
            >
              {mode === 'walk' ? t('mode.orbit') : t('mode.walk')}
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
          <strong>{t(zone)}</strong> · {t('zone.approx')}
        </div>
      )}
      {fps !== null && (
        <div className="hud hud-fps">{t('performance.fps').replace('{fps}', fmt(fps))}</div>
      )}
      <footer className="hud hud-bottom">{t('attribution')}</footer>
    </>
  );
}
