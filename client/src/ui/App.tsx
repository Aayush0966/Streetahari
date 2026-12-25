import { useCallback, useEffect, useRef, useState } from 'react';
import { orbitParent, trackVisit, waitForOrbit } from '../orbit';
import { useI18n, type Key } from '../i18n';
import { QUALITIES, type Quality } from '../world/quality';
import type { HouseFix } from '../kit/housePlan';
import { cleanFixes, FIXES_KEY, fixesFile, type Fixes } from '../world/fixes';
import { FESTIVAL_NAMES, WEATHER_NAMES, type FestivalName, type WeatherName } from '../world/moods';
import type { TourState } from '../world/tour';
import type {
  CameraMode,
  FilmState,
  PickedSpot,
  World,
  WorldStatus,
  YearsState,
} from '../world/World';
import { Dock, type DockChoice } from './Dock';
import { FilmScreen } from './FilmScreen';
import { HelpSheet } from './HelpSheet';
import { HouseCard } from './HouseCard';
import { Icon } from './icons';
import { BikePanel } from './BikePanel';
import { Joystick } from './Joystick';
import { MiniMap } from './MiniMap';
import { MoreMenu } from './MoreMenu';
import { readPhoto } from './photos';
import { PickCard } from './PickCard';
import { PlacesPanel } from './PlacesPanel';
import { Splash } from './Splash';
import { recall, remember } from './storage';
import { SkyPanel, type Clock } from './SkyPanel';
import { PhotoCard, PhotoSheet, StoryCard, type Draft } from './StoryCard';
import { useStories } from './stories';
import { TourCard } from './TourCard';
import { useWorldView } from './useWorldView';
import { Welcome } from './Welcome';
import { WorldCanvas } from './WorldCanvas';
import { YearsPanel } from './YearsPanel';

const arrival = orbitParent(window.parent !== window, location.search, document.referrer);
if (!arrival) trackVisit();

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

const SOUND = 'itahari.sound';
const savedFixes = (): Fixes => {
  try {
    return cleanFixes(JSON.parse(recall(FIXES_KEY) ?? '{}'));
  } catch {
    return {};
  }
};
/** A shared link can carry its weather and festival. */
const asked = new URLSearchParams(location.search);

/** Only one of these is open at a time. */
type Panel = 'places' | 'sky' | 'more' | 'map' | 'help' | null;
/** What the card beside the view is about. */
type Card = { kind: 'story' | 'photo' | 'house'; id: string } | null;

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
  const [film, setFilm] = useState<FilmState | null>(null);
  const [years, setYears] = useState<YearsState | null>(null);
  const [muted, setMuted] = useState(() => !!arrival || recall(SOUND) === 'off');
  const [arriving, setArriving] = useState(!!arrival);
  const [weather, setWeather] = useState<WeatherName>(
    () => WEATHER_NAMES.find((w) => w === asked.get('weather')) ?? 'clear',
  );
  const [festival, setFestival] = useState<FestivalName | null>(
    () => FESTIVAL_NAMES.find((f) => f === asked.get('festival')) ?? null,
  );
  const [card, setCard] = useState<Card>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fixes, setFixes] = useState<Fixes>(savedFixes);
  const [house, setHouse] = useState<Parameters<typeof HouseCard>[0]['start'] | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const photoAt = useRef({ x: 0, z: 0 });
  const worldRef = useRef<World | null>(null);

  const ready = status.state === 'ready';
  const welcoming = ready && welcome && !arrival && !status.placed;
  useEffect(() => {
    const world = worldRef.current;
    if (!arrival) return;
    if (status.state === 'error' || status.state === 'missing') {
      window.parent.postMessage('itahari:error', arrival);
      return;
    }
    if (!world || !ready) return;
    world.parkForOrbit(true);
    let reveal: number | undefined;
    const detach = waitForOrbit(arrival, () => {
      world.parkForOrbit(false);
      world.goHome();
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      reveal = window.setTimeout(() => setArriving(false), reduced ? 0 : 2100);
    });
    return () => {
      window.clearTimeout(reveal);
      detach();
      world.parkForOrbit(false);
    };
  }, [ready, status.state]);
  const view = useWorldView(worldRef, ready);
  const landmarks = status.state === 'ready' ? status.landmarks : null;
  const { stories, photos, pins, add, remove } = useStories(landmarks, lang, t('photo.untitled'));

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
      setCard(null);
      if (c === 'tour') world.startTour();
      else if (c === 'film') world.startFilm();
      else if (c === 'years') world.startYears();
      else {
        world.endTour();
        world.endYears();
        world.setMode(c);
      }
    },
    [endWelcome],
  );

  const toggleSound = useCallback(
    () =>
      setMuted((m) => {
        remember(SOUND, m ? 'on' : 'off');
        return !m;
      }),
    [],
  );

  const openPin = useCallback((pin: string) => {
    const [kind, id] = pin.split(/:(.*)/s) as ['story' | 'photo', string];
    worldRef.current?.clearPick();
    worldRef.current?.endTour();
    setPanel(null);
    setCard({ kind, id });
  }, []);

  const saveFixes = (next: Fixes) => {
    setFixes(next);
    remember(FIXES_KEY, JSON.stringify(next));
  };
  const fixHouse = (id: string, fix: HouseFix | null) => {
    const next = { ...fixes };
    if (fix) next[id] = fix;
    else delete next[id];
    saveFixes(next);
  };

  const choosePhoto = (at: { x: number; z: number }) => {
    photoAt.current = { x: at.x, z: at.z };
    picker.current?.click();
  };
  const onPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setDraft({ ...photoAt.current, ...(await readPhoto(file)) });
    } catch {
      setToast(t('photo.unreadable'));
    }
  };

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
        Digit3: 'bike',
        Digit4: 'ride',
        Digit5: 'tour',
        Digit6: 'film',
        Digit7: 'years',
      };
      if (document.querySelector('.film')) return; // the film has its own keys
      if (modes[e.code]) choose(modes[e.code]!);
      else if (e.key === '/') {
        setClean(false);
        setPanel('places');
      } else if (e.key === '?') setPanel('help');
      else if (e.code === 'KeyM') setPanel('map');
      else if (e.code === 'KeyN') toggleSound();
      else if (e.code === 'KeyH') setClean((c) => !c);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ready, choose, toggleSound]);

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

  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const photo = async () => {
    const blob = await worldRef.current?.snapshot();
    if (!blob) {
      setToast(t('photo.failed'));
      return;
    }
    download(blob, `itahari-${(clock?.label ?? '').replace(':', '')}.png`);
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
      : mode === 'bike'
        ? touch
          ? 'hint.bike.touch'
          : 'hint.bike'
        : mode === 'ride'
          ? 'hint.ride'
          : touch
            ? 'hint.walk.touch'
            : locked
              ? 'hint.walk.locked'
              : 'hint.walk';

  const story = card?.kind === 'story' ? stories.find((s) => s.id === card.id) : undefined;
  const pinned = card?.kind === 'photo' ? photos.find((p) => p.id === card.id) : undefined;
  const active: DockChoice = tour ? 'tour' : years ? 'years' : mode;

  return (
    <div
      className="app"
      data-clean={clean}
      data-mode={mode}
      data-welcome={welcoming}
      data-film={!!film}
      data-years={!!years}
      data-card={!!card || !!tour}
    >
      <WorldCanvas
        lang={lang}
        quality={quality}
        tags={tags && !arriving && !clean && !welcoming && !film}
        muted={muted}
        pins={pins}
        fixes={fixes}
        worldRef={worldRef}
        onStatus={setStatus}
        onPointerLock={setLocked}
        onZone={setZone}
        onFps={import.meta.env.DEV ? setFps : undefined}
        onClock={setClock}
        onMode={setMode}
        onPick={(s) => {
          setSpot(s);
          if (s) {
            setPanel(null);
            setCard(null);
          }
        }}
        onTour={setTour}
        onFilm={setFilm}
        onYears={setYears}
        onPin={openPin}
        onTakeover={endWelcome}
      />

      {film && <FilmScreen film={film} worldRef={worldRef} />}
      {ready && !arriving && !film && (
        <>
          <header className="top">
            <PlacesPanel
              landmarks={status.landmarks}
              view={view}
              open={panel === 'places'}
              onOpen={show('places')}
              onPick={(id) => {
                endWelcome();
                setCard(null);
                worldRef.current?.flyTo(id);
              }}
              pins={pins}
              onPin={(id) => {
                endWelcome();
                const at = pins.find((p) => p.id === id);
                if (at) worldRef.current?.travel(at.x, at.z);
                openPin(id);
              }}
            />
            <div className="tools" data-keep-out>
              {clock && (
                <SkyPanel
                  clock={clock}
                  open={panel === 'sky'}
                  onOpen={show('sky')}
                  weather={weather}
                  onWeather={(w) => {
                    setWeather(w);
                    worldRef.current?.setWeather(w);
                  }}
                  festival={festival}
                  onFestival={(f) => {
                    setFestival(f);
                    worldRef.current?.setFestival(f);
                  }}
                  worldRef={worldRef}
                />
              )}
              <button
                type="button"
                className="tool"
                aria-label={t(muted ? 'sound.on' : 'sound.off')}
                title={t(muted ? 'sound.on' : 'sound.off')}
                onClick={toggleSound}
              >
                <Icon name={muted ? 'mute' : 'sound'} />
              </button>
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
                <span className="lang-long">{t('lang.switch')}</span>
                <span className="lang-short" aria-hidden="true">
                  {lang === 'ne' ? 'EN' : 'ने'}
                </span>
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
            {mode === 'bike' && <BikePanel worldRef={worldRef} touch={touch} />}
            {years && <YearsPanel years={years} worldRef={worldRef} />}
            {spot && !tour && !years && card?.kind !== 'house' && (
              <PickCard
                spot={spot}
                landmarks={status.landmarks}
                worldRef={worldRef}
                onPhoto={() => choosePhoto(spot)}
                onHouse={() => {
                  const id = spot.building!;
                  const now = worldRef.current?.describe(id);
                  if (!now) return;
                  setHouse(now);
                  setCard({ kind: 'house', id });
                }}
              />
            )}
            {!spot && !tour && !years && !card && !welcoming && (
              <p className="hint" key={hint} aria-live="polite">
                {t(hint)}
              </p>
            )}
            <Dock active={active} onChoose={choose} />
          </div>

          {tour && <TourCard tour={tour} landmarks={status.landmarks} worldRef={worldRef} />}
          {story && (
            <StoryCard
              key={story.id}
              story={story}
              landmarks={status.landmarks}
              onClose={() => setCard(null)}
              onPhoto={choosePhoto}
            />
          )}
          {pinned && (
            <PhotoCard
              key={pinned.id}
              photo={pinned}
              onClose={() => setCard(null)}
              onDelete={() => {
                void remove(pinned.id);
                setCard(null);
              }}
            />
          )}
          {card?.kind === 'house' && house && (
            <HouseCard
              key={card.id}
              start={house}
              fix={fixes[card.id]}
              total={Object.keys(fixes).length}
              onChange={(fix) => fixHouse(card.id, fix)}
              onUndo={() => fixHouse(card.id, null)}
              onDownload={() =>
                download(
                  new Blob([fixesFile(fixes)], { type: 'application/json' }),
                  'itahari-buildings.json',
                )
              }
              onClose={() => {
                setCard(null);
                worldRef.current?.clearPick();
              }}
            />
          )}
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
          {draft && (
            <PhotoSheet
              draft={draft}
              onClose={() => setDraft(null)}
              onKeep={(caption) => {
                void add({ ...draft, caption, id: crypto.randomUUID() });
                setDraft(null);
                worldRef.current?.clearPick();
                setToast(t('photo.pinned'));
              }}
            />
          )}
        </>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void onPhotoFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
      {import.meta.env.DEV && fps !== null && (
        <div className="fps">{t('performance.fps', { fps })}</div>
      )}
      {!arrival && <Splash status={status} />}
    </div>
  );
}
