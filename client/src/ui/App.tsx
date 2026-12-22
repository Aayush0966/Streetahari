import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n, type Key } from '../i18n';
import { QUALITIES, type Quality } from '../world/quality';
import type { TourState } from '../world/tour';
import type { CameraMode, PickedSpot, World, WorldStatus } from '../world/World';
import { ClockPanel, type Clock } from './ClockPanel';
import { Dock, type DockChoice } from './Dock';
import { HelpSheet } from './HelpSheet';
import { Icon } from './icons';
import { Joystick } from './Joystick';
import { MiniMap } from './MiniMap';
import { MoreMenu } from './MoreMenu';
import { PickCard } from './PickCard';
import { PlacesPanel } from './PlacesPanel';
import { Splash } from './Splash';
import { recall, remember } from './storage';
import { TourCard } from './TourCard';
import { useWorldView } from './useWorldView';
import { Welcome } from './Welcome';
import { WorldCanvas } from './WorldCanvas';

const touch = window.matchMedia('(pointer: coarse)').matches;

const ZONES = [
  'zone.clothes',
  'zone.goods',
  'zone.salon',
  'zone.lobby',
  'zone.qfx',
  'zone.bazaar',
] as const;
const isZone = (z: string): z is (typeof ZONES)[number] => (ZONES as readonly string[]).includes(z);

const WELCOMED = 'itahari.welcomed';
const QUALITY = 'itahari.quality';
const savedQuality = (): Quality => QUALITIES.find((q) => q === recall(QUALITY)) ?? 'auto';

/** Only one of these is open at a time. */
type Panel = 'places' | 'clock' | 'more' | 'map' | 'help' | null;

export function App() {
  const { t, lang, setLang } = useI18n();
  const [status, setStatus] = useState<WorldStatus>({ state: 'loading', progress: 0 });
  const [mode, setMode] = useState<CameraMode>('orbit');
  const [locked, setLocked] = useState(false);
  const [fps, setFps] = useState<number | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [spot, setSpot] = useState<PickedSpot | null>(null);
  const [tour, setTour] = useState<TourState | null>(null);
  const [welcome, setWelcome] = useState(() => recall(WELCOMED) === null);
  const [quality, setQuality] = useState<Quality>(savedQuality);
  const [tags, setTags] = useState(true);
  const [clean, setClean] = useState(false);
  const worldRef = useRef<World | null>(null);

  const ready = status.state === 'ready';
  const welcoming = ready && welcome && !status.placed;
  const view = useWorldView(worldRef, ready);

  const endWelcome = useCallback(() => {
    setWelcome(false);
    remember(WELCOMED, '1');
  }, []);
  const show = (p: Exclude<Panel, null>) => (open: boolean) => setPanel(open ? p : null);

  const choose = useCallback(
    (c: DockChoice) => {
      const world = worldRef.current;
      if (!world) return;
      endWelcome();
      setPanel(null);
      if (c === 'tour') world.startTour();
      else {
        world.endTour();
        world.setMode(c);
      }
    },
    [endWelcome],
  );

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

  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target instanceof HTMLElement && e.target.closest('input:not([type=radio])')) return;
      const modes: Record<string, DockChoice> = {
        Digit1: 'orbit',
        Digit2: 'walk',
        Digit3: 'ride',
        Digit4: 'tour',
      };
      if (modes[e.code]) choose(modes[e.code]!);
      else if (e.key === '/') {
        setClean(false);
        setPanel('places');
      } else if (e.key === '?') setPanel('help');
      else if (e.code === 'KeyM') setPanel('map');
      else if (e.code === 'KeyH') setClean((c) => !c);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, choose]);

  const share = async () => {
    const url = worldRef.current?.shareUrl();
    if (!url) return;
    try {
      if (touch && navigator.share) await navigator.share({ title: t('app.title'), url });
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
    setToast(t('photo.saved'));
  };

  const toggleFullscreen = () => {
    const done = fullscreen
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    done.catch(() => setToast(t('fullscreen.failed')));
  };

  const hint: Key =
    mode === 'orbit'
      ? touch
        ? 'hint.orbit.touch'
        : 'hint.orbit'
      : mode === 'ride'
        ? 'hint.ride'
        : touch
          ? 'hint.walk.touch'
          : locked
            ? 'hint.walk.locked'
            : 'hint.walk';

  return (
    <div className="app" data-clean={clean} data-mode={mode} data-welcome={welcoming}>
      <WorldCanvas
        lang={lang}
        quality={quality}
        tags={tags && !clean && !welcoming}
        worldRef={worldRef}
        onStatus={setStatus}
        onPointerLock={setLocked}
        onZone={setZone}
        onFps={import.meta.env.DEV ? setFps : undefined}
        onClock={setClock}
        onMode={setMode}
        onPick={(s) => {
          setSpot(s);
          if (s) setPanel(null);
        }}
        onTour={setTour}
        onTakeover={endWelcome}
      />

      {ready && (
        <>
          <header className="top">
            <PlacesPanel
              landmarks={status.landmarks}
              view={view}
              open={panel === 'places'}
              onOpen={show('places')}
              onPick={(id) => {
                endWelcome();
                worldRef.current?.flyTo(id);
              }}
            />
            <div className="tools" data-keep-out>
              {clock && (
                <ClockPanel
                  clock={clock}
                  open={panel === 'clock'}
                  onOpen={show('clock')}
                  worldRef={worldRef}
                />
              )}
              <button
                type="button"
                className="tool wide"
                aria-label={t('photo.button')}
                title={t('photo.button')}
                onClick={() => void photo()}
              >
                <Icon name="photo" />
              </button>
              <button
                type="button"
                className="tool wide"
                aria-label={t('share.button')}
                title={t('share.button')}
                onClick={() => void share()}
              >
                <Icon name="share" />
              </button>
              <button
                type="button"
                className="tool"
                lang={lang === 'ne' ? 'en' : 'ne'}
                onClick={() => setLang(lang === 'ne' ? 'en' : 'ne')}
              >
                {t('lang.switch')}
              </button>
              <MoreMenu
                open={panel === 'more'}
                onOpen={show('more')}
                quality={quality}
                onQuality={(q) => {
                  setQuality(q);
                  remember(QUALITY, q);
                }}
                tags={tags}
                onTags={setTags}
                fullscreen={fullscreen}
                onFullscreen={document.fullscreenEnabled ? toggleFullscreen : undefined}
                onPhoto={() => void photo()}
                onShare={() => void share()}
                onHide={() => setClean(true)}
                onHelp={() => setPanel('help')}
              />
            </div>
          </header>

          {welcoming && <Welcome onChoose={choose} />}

          <div className="corner" data-keep-out>
            <div className="view-buttons">
              <button
                type="button"
                className="tool compass"
                aria-label={t('view.north')}
                title={t('view.north')}
                disabled={mode !== 'orbit'}
                onClick={() => worldRef.current?.faceNorth()}
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  style={{ transform: `rotate(${-(view?.heading ?? 0)}deg)` }}
                >
                  <path d="M12 2.5 16 12H8Z" className="compass-north" />
                  <path d="M12 21.5 8 12h8Z" />
                </svg>
              </button>
              {mode === 'orbit' && (
                <>
                  <button
                    type="button"
                    className="tool"
                    aria-label={t('view.closer')}
                    title={t('view.closer')}
                    onClick={() => worldRef.current?.nudge(0, 0.62)}
                  >
                    <Icon name="plus" />
                  </button>
                  <button
                    type="button"
                    className="tool"
                    aria-label={t('view.further')}
                    title={t('view.further')}
                    onClick={() => worldRef.current?.nudge(0, 1.6)}
                  >
                    <Icon name="minus" />
                  </button>
                </>
              )}
              <button
                type="button"
                className="tool"
                aria-label={t('view.home')}
                title={t('view.home')}
                onClick={() => worldRef.current?.goHome()}
              >
                <Icon name="home" />
              </button>
            </div>
            <MiniMap
              map={status.map}
              worldRef={worldRef}
              open={panel === 'map'}
              onOpen={show('map')}
            />
          </div>

          <div className="bottom" data-keep-out>
            {mode === 'walk' && zone && isZone(zone) && (
              <p className="note" role="status">
                {t(zone)}
              </p>
            )}
            {spot && !tour && (
              <PickCard spot={spot} landmarks={status.landmarks} worldRef={worldRef} />
            )}
            {!spot && !tour && !welcoming && (
              <p className="hint" key={hint} aria-live="polite">
                {t(hint)}
              </p>
            )}
            <Dock active={tour ? 'tour' : mode} onChoose={choose} />
          </div>

          {tour && <TourCard tour={tour} landmarks={status.landmarks} worldRef={worldRef} />}
          {mode === 'walk' && touch && <Joystick worldRef={worldRef} />}
          {mode === 'walk' && locked && <div className="crosshair" aria-hidden="true" />}
          <p className="attribution corner-credit">{t('attribution')}</p>
          {clean && (
            <button
              type="button"
              className="tool unclean"
              aria-label={t('more.show')}
              title={t('more.show')}
              onClick={() => setClean(false)}
            >
              <Icon name="eye" />
            </button>
          )}
          {panel === 'help' && <HelpSheet onClose={() => setPanel(null)} />}
        </>
      )}

      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
      {import.meta.env.DEV && fps !== null && (
        <div className="fps">{t('performance.fps', { fps })}</div>
      )}
      <Splash status={status} />
    </div>
  );
}
