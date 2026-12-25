import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useI18n, type Key } from '../i18n';
import type { Gpu } from '../world/gpu';
import { FESTIVAL_NAMES, WEATHER_NAMES, type FestivalName, type WeatherName } from '../world/moods';
import { QUALITIES, type Quality } from '../world/quality';
import type { World } from '../world/World';
import type { DockChoice } from './Dock';
import { Icon, type IconName } from './icons';
import { useDismiss } from './useDismiss';
import { SkyDial, type Clock, type SunTimes } from './SkyDial';

/** What is shown to you instead of steered by you. */
const WATCH: { id: DockChoice; icon: IconName; label: Key }[] = [
  { id: 'film', icon: 'film', label: 'dock.film' },
  { id: 'tour', icon: 'tour', label: 'dock.tour' },
  { id: 'ride', icon: 'ride', label: 'dock.ride' },
  { id: 'years', icon: 'years', label: 'dock.years' },
];

interface Props {
  open: boolean;
  onOpen: (open: boolean) => void;
  worldRef: RefObject<World | null>;
  clock: Clock | null;
  weather: WeatherName;
  onWeather: (w: WeatherName) => void;
  festival: FestivalName | null;
  onFestival: (f: FestivalName | null) => void;
  onChoose: (c: DockChoice) => void;
  onPhoto: () => void;
  onShare: () => void;
  muted: boolean;
  onSound: () => void;
  names: boolean;
  onNames: (on: boolean) => void;
  quality: Quality;
  onQuality: (q: Quality) => void;
  onHelp: () => void;
}

/** One of a few, in a row with its name. */
function Pick<T extends string>({
  name,
  label,
  options,
  value,
  onPick,
}: {
  name: string;
  label: Key;
  options: readonly { id: T; label: Key }[];
  value: T;
  onPick: (id: T) => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend>{t(label)}</legend>
      <div className="segments">
        {options.map((o) => (
          <label key={o.id}>
            <input
              type="radio"
              name={name}
              checked={value === o.id}
              onChange={() => onPick(o.id)}
            />
            <span>{t(o.label)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Tile({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="tile" onClick={onClick}>
      {children}
    </button>
  );
}

/** Everything that is not needed all the time, behind one button. */
export function Menu(p: Props) {
  const { t, lang, setLang } = useI18n();
  const { open, onOpen } = p;
  const [times, setTimes] = useState<SunTimes>({ sunrise: 360, sunset: 1080 });
  const [gpu, setGpu] = useState<Gpu | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => onOpen(false));
  // Also when a notice opens it.
  const { worldRef } = p;
  useEffect(() => {
    const world = worldRef.current;
    if (!open || !world) return;
    setTimes(world.sunTimes());
    setGpu(window.matchMedia('(pointer: coarse)').matches ? null : world.gpu);
  }, [open, worldRef]);
  const then = (fn: () => void) => () => {
    fn();
    onOpen(false);
  };
  return (
    <div ref={box} className="menu" data-keep-out>
      <button
        type="button"
        className="tool menu-button"
        aria-label={t('menu.button')}
        title={t('menu.button')}
        aria-expanded={open}
        onClick={() => {
          onOpen(!open);
        }}
      >
        <Icon name={open ? 'close' : 'settings'} />
      </button>
      {open && (
        <div className="panel menu-panel" role="group" aria-label={t('menu.button')}>
          {p.clock && <SkyDial clock={p.clock} times={times} worldRef={p.worldRef} />}
          <Pick
            name="weather"
            label="sky.weather"
            options={WEATHER_NAMES.map((id) => ({ id, label: `weather.${id}` as const }))}
            value={p.weather}
            onPick={p.onWeather}
          />
          <Pick
            name="festival"
            label="sky.festival"
            options={[
              { id: 'none', label: 'festival.none' },
              ...FESTIVAL_NAMES.map((id) => ({ id, label: `festival.${id}` as const })),
            ]}
            value={p.festival ?? 'none'}
            onPick={(f) => p.onFestival(f === 'none' ? null : f)}
          />
          <div className="tiles">
            {WATCH.map(({ id, icon, label }) => (
              <Tile key={id} onClick={() => p.onChoose(id)}>
                <Icon name={icon} />
                {t(label)}
              </Tile>
            ))}
            <Tile onClick={then(p.onPhoto)}>
              <Icon name="photo" />
              {t('menu.photo')}
            </Tile>
            <Tile onClick={then(p.onShare)}>
              <Icon name="share" />
              {t('menu.share')}
            </Tile>
            <Tile onClick={p.onSound}>
              <Icon name={p.muted ? 'mute' : 'sound'} />
              {t(p.muted ? 'menu.muted' : 'menu.sound')}
            </Tile>
            <Tile onClick={() => setLang(lang === 'ne' ? 'en' : 'ne')}>
              <Icon name="language" />
              <span lang={lang === 'ne' ? 'en' : 'ne'}>{t('lang.switch')}</span>
            </Tile>
          </div>
          <Pick
            name="names"
            label="menu.names"
            options={[
              { id: 'off', label: 'names.off' },
              { id: 'on', label: 'names.on' },
            ]}
            value={p.names ? 'on' : 'off'}
            onPick={(v) => p.onNames(v === 'on')}
          />
          <Pick
            name="quality"
            label="menu.quality"
            options={QUALITIES.map((id) => ({ id, label: `quality.${id}` as const }))}
            value={p.quality}
            onPick={p.onQuality}
          />
          {gpu && (
            <p className="fine menu-gpu">
              {t('gpu.name', { name: gpu.name })}{' '}
              {gpu.kind !== 'card' && t(gpu.kind === 'software' ? 'gpu.software' : 'gpu.builtin')}
            </p>
          )}
          <button type="button" className="link menu-help" onClick={p.onHelp}>
            {t('menu.help')}
          </button>
        </div>
      )}
    </div>
  );
}
