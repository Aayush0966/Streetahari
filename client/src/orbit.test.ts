import { expect, it, vi } from 'vitest';
import { orbitParent, waitForOrbit } from './orbit';

const origin = 'https://apogee.lowkeybuilds.dev';

it('keeps ordinary links and untrusted frames out of the Orbit path', () => {
  expect(orbitParent(true, '?arrival=orbit', origin + '/explore')).toBe(origin);
  expect(orbitParent(false, '?arrival=orbit', origin)).toBeNull();
  expect(orbitParent(true, '', origin)).toBeNull();
  expect(orbitParent(true, '?arrival=orbit', origin + '.example.org')).toBeNull();
});

it('accepts the Apogee production Vercel domain as an Orbit parent', () => {
  const domain = 'https://apogee-theta-dusky.vercel.app';
  expect(orbitParent(true, '?arrival=orbit', domain + '/explore')).toBe(domain);
  expect(orbitParent(true, '?arrival=orbit', domain)).toBe(domain);
  expect(orbitParent(true, '?arrival=orbit', domain + '.example.org')).toBeNull();
  expect(
    orbitParent(true, '?arrival=orbit', 'https://evil-apogee-theta-dusky.vercel.app'),
  ).toBeNull();
});

it('holds the first frame until the embedding Orbit requests it, exactly once', () => {
  const parent = { postMessage: vi.fn() };
  const events = new EventTarget();
  vi.stubGlobal('window', Object.assign(events, { parent }));
  vi.stubGlobal('document', { createElement: () => ({ dataset: {} }), head: { append: vi.fn() } });
  const descend = vi.fn();
  const message = (site: string, source: object, data = 'orbit:enter') =>
    events.dispatchEvent(Object.assign(new Event('message'), { origin: site, source, data }));
  try {
    const detach = waitForOrbit(origin, descend);
    expect(parent.postMessage).toHaveBeenCalledWith('itahari:ready', origin);
    message('https://example.com', parent);
    message(origin, {});
    message(origin, parent, 'orbit:check');
    expect(descend).not.toHaveBeenCalled();
    message(origin, parent);
    message(origin, parent);
    expect(descend).toHaveBeenCalledTimes(1);
    expect(parent.postMessage).toHaveBeenLastCalledWith('itahari:entered', origin);
    detach();
    message(origin, parent);
    expect(parent.postMessage).toHaveBeenCalledTimes(4);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('parks and restarts the same city only on a trusted return', () => {
  const parent = { postMessage: vi.fn() };
  const events = new EventTarget();
  vi.stubGlobal('window', Object.assign(events, { parent }));
  const append = vi.fn();
  vi.stubGlobal('document', { createElement: () => ({ dataset: {} }), head: { append } });
  const enter = vi.fn(),
    park = vi.fn();
  const send = (data: string, site = origin) =>
    events.dispatchEvent(
      Object.assign(new Event('message'), { data, origin: site, source: parent }),
    );
  try {
    const detach = waitForOrbit(origin, enter, park);
    expect(parent.postMessage).toHaveBeenCalledWith('itahari:reusable', origin);
    send('orbit:enter');
    send('orbit:park', 'https://other.example');
    expect(park).not.toHaveBeenCalled();
    send('orbit:park');
    send('orbit:park');
    send('orbit:enter');
    expect(enter).toHaveBeenCalledTimes(2);
    expect(park).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledTimes(1);
    detach();
  } finally {
    vi.unstubAllGlobals();
  }
});
