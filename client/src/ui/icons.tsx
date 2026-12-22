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
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
