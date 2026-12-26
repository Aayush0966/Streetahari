import { statSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { I18nProvider } from '../i18n';
import type { WorldStatus } from '../world/World';
import { Splash } from './Splash';

it('shows a loading picture light enough not to hold up the city itself', () => {
  const picture = new URL('../../public/loading/city.webp', import.meta.url);
  expect(statSync(picture).size).toBeLessThan(320_000);
});

const splash = (status: WorldStatus) =>
  renderToStaticMarkup(
    createElement(I18nProvider, { children: createElement(Splash, { status }) }),
  );

it('shows the current step and gives the same percentage to screen readers', () => {
  const html = splash({ state: 'loading', stage: 'light', progress: 0.927 });
  expect(html).toContain('aria-valuenow="93"');
  expect(html).toContain('aria-valuetext="Lighting the city · 93%"');
  expect(html).toContain('>93%</span>');
});

it('offers a retry instead of reporting completion when a load fails', () => {
  for (const status of [{ state: 'missing' }, { state: 'error', message: 'test' }] as const) {
    const html = splash(status);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Try again');
    expect(html).not.toContain('role="progressbar"');
  }
});
