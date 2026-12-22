import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useI18n } from '../i18n';
import { FIRST, shortName } from '../world/names';
import type { CityMap, World } from '../world/World';
import { Icon } from './icons';
import { drawMap, drawSheet, MAP_BOUNDS, toWorld, type MapFrame } from './mapDrawing';

const SMALL_SCALE = 0.4; // px per metre
const FRAME_MS = 50;

function useMapCanvas(worldRef: RefObject<World | null>, sheet: HTMLCanvasElement, whole: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<MapFrame | null>(null);
  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    let raf = 0;
    let last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < FRAME_MS) return;
      last = now;
      const world = worldRef.current;
      const { clientWidth: w, clientHeight: h } = el;
      if (!world || !w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio);
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
      }
      const view = world.view();
      const { x0, x1, z0, z1 } = MAP_BOUNDS;
      frame.current = whole
        ? {
            w,
            h,
            ratio,
            cx: (x0 + x1) / 2,
            cz: (z0 + z1) / 2,
            scale: Math.min(w / (x1 - x0), h / (z1 - z0)),
          }
        : { w, h, ratio, cx: view.x, cz: view.z, scale: SMALL_SCALE };
      drawMap(g, sheet, frame.current, view, world.vehicles());
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [worldRef, sheet, whole]);
  return { canvas, frame };
}

/**
 * Names on the big map go beside their dots, on whichever side they cover neither a dot
 * nor another name. The rest show on hover and focus.
 */
function placeNames(sheet: HTMLElement) {
  const { width, height } = sheet.getBoundingClientRect();
  const rank = (id: string) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length);
  const marks = [...sheet.querySelectorAll<HTMLElement>('.map-place')]
    .map((el) => ({ el, name: el.querySelector('span')! }))
    .map(({ el, name }) => ({
      el,
      name,
      x: (parseFloat(el.style.left) / 100) * width,
      y: (parseFloat(el.style.top) / 100) * height,
      w: name.offsetWidth,
    }))
    .sort((a, b) => rank(a.el.dataset.place!) - rank(b.el.dataset.place!));
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h }); // from its middle
  const taken = marks.map((m) => box(m.x, m.y, 15, 14));
  marks.forEach((m, i) => {
    const beside = 11 + m.w / 2;
    const corner = m.w / 2 - 6;
    const spots: [number, number][] = [
      [beside, 0],
      [-beside, 0],
      [0, -22],
      [0, 22],
      [corner, 22],
      [-corner, 22],
      [corner, -22],
      [-corner, -22],
    ];
    const free = spots
      .map(([dx, dy]) => box(m.x + dx, m.y + dy, m.w, 22))
      .find(
        (s) =>
          s.x - s.w / 2 > 0 &&
          s.x + s.w / 2 < width &&
          s.y > 11 &&
          s.y < height - 11 &&
          !taken.some(
            (t, j) =>
              j !== i &&
              Math.abs(t.x - s.x) < (t.w + s.w) / 2 &&
              Math.abs(t.y - s.y) < (t.h + s.h) / 2,
          ),
      );
    const at = free ?? box(m.x + (m.x > width * 0.7 ? -beside : beside), m.y, m.w, 22);
    m.el.dataset.named = String(!!free);
    m.name.style.translate = `calc(${at.x - m.x}px - 50%) calc(${at.y - m.y}px - 50%)`;
    if (free) taken.push(free);
  });
}

function BigMap({
  map,
  sheet,
  worldRef,
  onClose,
}: {
  map: CityMap;
  sheet: HTMLCanvasElement;
  worldRef: RefObject<World | null>;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const { canvas, frame } = useMapCanvas(worldRef, sheet, true);
  const { x0, x1, z0, z1 } = MAP_BOUNDS;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const marks = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = marks.current!;
    const watch = new ResizeObserver(() => placeNames(el));
    watch.observe(el);
    return () => watch.disconnect();
  }, [lang]);
  return (
    <dialog
      ref={dialog}
      className="panel map-big"
      aria-label={t('map.title')}
      onCancel={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <header>
        <h2>{t('map.title')}</h2>
        <p>{t('map.help')}</p>
        <button type="button" className="tool" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div ref={marks} className="map-sheet">
        <canvas
          ref={canvas}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            if (!frame.current) return;
            const at = toWorld(frame.current, e.clientX - box.left, e.clientY - box.top);
            worldRef.current?.travel(at.x, at.z);
            onClose();
          }}
        />
        {map.landmarks.map((lm) => (
          <button
            key={lm.id}
            type="button"
            data-place={lm.id}
            className={`map-place lm-${lm.kind}`}
            style={{
              left: `${((lm.x - x0) / (x1 - x0)) * 100}%`,
              top: `${((lm.z - z0) / (z1 - z0)) * 100}%`,
            }}
            onClick={() => {
              worldRef.current?.flyTo(lm.id);
              onClose();
            }}
          >
            <span>{shortName(lm, lang)}</span>
          </button>
        ))}
      </div>
    </dialog>
  );
}

/** A small map that follows the visitor; press it for the whole town and travel by pointing. */
export function MiniMap({
  map,
  worldRef,
  open,
  onOpen,
}: {
  map: CityMap;
  worldRef: RefObject<World | null>;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const sheet = useMemo(() => drawSheet(map), [map]);
  const { canvas } = useMapCanvas(worldRef, sheet, false);
  return (
    <>
      <button
        type="button"
        className="map-small"
        aria-label={t('map.open')}
        title={t('map.open')}
        onClick={() => onOpen(true)}
      >
        <canvas ref={canvas} />
      </button>
      {open && <BigMap map={map} sheet={sheet} worldRef={worldRef} onClose={() => onOpen(false)} />}
    </>
  );
}
