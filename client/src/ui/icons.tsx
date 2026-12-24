import type { ReactNode } from 'react';

/** Line icons on a 24 px grid, drawn in the current text colour. */
const PATHS = {
  fly: (
    <>
      <path d="M12 4v5M12 9 4.5 13.5v2L12 13.4l7.5 2.1v-2L12 9Z" />
      <path d="M12 13.4V18m-2.5 2 2.5-2 2.5 2" />
    </>
  ),
  walk: (
    <>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="m9 21 2.2-6L9 12.5l1.3-5 3.2.8 1.5 3 3 1M13.3 14.5 15 17l1 4M7 11.5l3.3-4" />
    </>
  ),
  bike: (
    <>
      <circle cx="5.5" cy="16.5" r="3" />
      <circle cx="18.5" cy="16.5" r="3" />
      <path d="M5.5 16.5 9 11.5h5.5l2 2M9 11.5H5.5M11.5 16.5H8.4M14.5 11.5 13.3 8M18.5 16.5 15.6 7h-2.8" />
      <path d="M11.5 16.5c1.2-1.9 2.6-3 5-3" />
    </>
  ),
  horn: <path d="M4 10v4h3l8 4V6l-8 4Zm14.5-1.5a5 5 0 0 1 0 7" />,
  seat: (
    <>
      <path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  ride: (
    <>
      <path d="M3 15.5V12h11V7H5.5A2.5 2.5 0 0 0 3 9.5V12m11-5h1.5l4 5.5v3H18m-5 0H9.5" />
      <circle cx="7.2" cy="16.5" r="2" />
      <circle cx="15.8" cy="16.5" r="2" />
    </>
  ),
  tour: (
    <>
      <path d="M6 20V4m0 1h11l-2.5 3.5L17 12H6" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  moon: <path d="M19.5 14A8 8 0 0 1 10 4.5a8 8 0 1 0 9.5 9.5Z" />,
  photo: (
    <>
      <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4Z" />
      <circle cx="12" cy="13" r="3.3" />
    </>
  ),
  share: (
    <>
      <path d="M12 15V4m0 0L8 8m4-4 4 4" />
      <path d="M5 12v8h14v-8" />
    </>
  ),
  more: (
    <>
      <path d="M4 7h9m4 0h3M4 12h3m4 0h9M4 17h9m4 0h3" />
      <circle cx="15" cy="7" r="1.8" />
      <circle cx="9" cy="12" r="1.8" />
      <circle cx="15" cy="17" r="1.8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  home: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v5m0 9v5M2.5 12h5m9 0h5" />
    </>
  ),
  land: (
    <>
      <path d="M12 3v11m0 0-4-4m4 4 4-4" />
      <path d="M5 16.5c1.5 2.3 4 3.5 7 3.5s5.5-1.2 7-3.5" />
    </>
  ),
  previous: <path d="M15 5 8 12l7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  play: <path d="M8 5.5v13l10-6.5Z" />,
  pause: <path d="M8.5 5.5v13m7-13v13" />,
  jump: <path d="m6 13 6-6 6 6M6 18.5l6-6 6 6" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  film: (
    <>
      <path d="M3.5 6h17v12h-17Z" />
      <path d="M3.5 9.5h17m-17 5h17" />
    </>
  ),
  years: (
    <>
      <path d="M4 20V13h4v7m0-10h4v10m0-14h4v14m0-4h4v4" />
      <path d="M2.5 20h19" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" />
      <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  mute: (
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" />
      <path d="m16 9.5 5 5m0-5-5 5" />
    </>
  ),
  rain: (
    <>
      <path d="M7 14a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17.2 7.2 3.5 3.5 0 0 1 17 14Z" />
      <path d="m8.5 17-1 3m5-3-1 3m5-3-1 3" />
    </>
  ),
  fog: <path d="M5 8h10m3 0h1M4 12h3m3 0h10M6 16h9m3 0h1" />,
  story: (
    <>
      <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5Z" />
      <path d="M12 6.5v13" />
    </>
  ),
  brush: (
    <>
      <path d="M4 5h13v5H4Z" />
      <path d="M17 7h3v6h-8v3" />
      <path d="M10.5 16h3v5h-3Z" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
