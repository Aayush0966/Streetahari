import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { greetEarly, Link, type Guest } from './link';
import { arrive, CLOUD, fall, LAND, momentAt, now, REST, VEIL, type Clock } from './path';
import type { FromApogee, FromCity } from './protocol';
import { Trip } from './trip';

const clock = (over: Partial<Clock> = {}): Clock => ({
  at: now(),
  s: 1,
  rate: 1,
  wind: 0,
  flow: 0,
  drift: 0,
  fov: REST.fov,
  ...over,
});
const camera = () => new THREE.PerspectiveCamera(55, 1.6, 0.5, 6e4);

describe('the way down', () => {
  it('only ever falls, and ends at rest in the opening view', () => {
    for (let s = 0; s < LAND - 0.2; s += 0.05) expect(fall(s + 0.05).up).toBeLessThan(fall(s).up);
    const end = arrive(LAND);
    expect([end.x, end.y, end.z]).toEqual([
      expect.closeTo(REST.x),
      expect.closeTo(REST.y),
      expect.closeTo(REST.z),
    ]);
    expect(momentAt(fall(3.3).up)).toBeCloseTo(3.3);
    expect(fall(VEIL.from).up).toBeLessThan(CLOUD.top);
    expect(fall(VEIL.to).up).toBeGreaterThan(CLOUD.base);
  });
});

describe('Trip', () => {
  it('follows Apogee until the last word and lands by itself after it', () => {
    const trip = Trip.in(clock({ rate: 0 }), true);
    const [cam, target] = [camera(), new THREE.Vector3()];
    trip.step(1, cam, target);
    expect(cam.position.y).toBeCloseTo(fall(1).up, 0);
    trip.steer(clock({ s: 1.2, rate: 0.4 }), true, true);
    // Word that comes after the last one is an old one.
    trip.steer(clock({ s: 0.2 }), true, false);
    let before = 1.2;
    let steps = 0;
    while (!trip.landed && steps++ < 2000) {
      const c = trip.step(1 / 60, cam, target);
      expect(c.s - before).toBeLessThan(0.02);
      expect(c.s).toBeGreaterThanOrEqual(before);
      before = c.s;
    }
    // Handed over at a crawl it picks up speed again.
    expect(steps / 60).toBeLessThan(LAND);
    expect(cam.position.y).toBeCloseTo(REST.y, 0);
  });

  it('makes a slow picture a longer flight, not a jump', () => {
    const trip = Trip.in(clock(), true);
    trip.steer(clock(), true, true);
    const [cam, target] = [camera(), new THREE.Vector3()];
    const a = trip.step(0, cam, target).s;
    expect(trip.step(3, cam, target).s - a).toBeLessThan(0.11);
  });

  it('rises from wherever the visitor is, without a jump, and waits in the cloud', () => {
    const [eye, aim] = [new THREE.Vector3(400, 60, -250), new THREE.Vector3(300, 0, -300)];
    const trip = Trip.out(eye, aim, 55);
    const [cam, target] = [camera(), new THREE.Vector3()];
    trip.step(1e-4, cam, target);
    expect(cam.position.distanceTo(eye)).toBeLessThan(1);
    const last = cam.position.clone();
    let c = trip.step(0, cam, target);
    for (let i = 0; i < 60 * 8; i++) {
      c = trip.step(1 / 60, cam, target);
      expect(cam.position.distanceTo(last)).toBeLessThan(45);
      last.copy(cam.position);
    }
    expect(c.s).toBe(VEIL.from);
    expect(c.drift).toBeGreaterThan(0);
    expect(trip.landed).toBe(false);
  });
});

describe('Link', () => {
  const said: FromCity[] = [];
  const ORIGIN = 'https://apogee.example';
  const guest = () => ({
    gentle: vi.fn<Guest['gentle']>(),
    follow: vi.fn<Guest['follow']>(),
    leave: vi.fn<Guest['leave']>(),
    park: vi.fn<Guest['park']>(),
  });
  let hear: ((event: Partial<MessageEvent>) => void) | null = null;
  const parent = { postMessage: (m: FromCity) => said.push(m) };
  beforeEach(() => {
    said.length = 0;
    vi.stubGlobal('window', {
      parent,
      addEventListener: (_: string, f: typeof hear) => (hear = f),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const tell = (data: FromApogee | string, from: Partial<MessageEvent> = {}) =>
    hear!({ data, origin: ORIGIN, source: parent as unknown as Window, ...from });

  it('greets early, before the World chunk and its Link exist', () => {
    greetEarly(ORIGIN);
    expect(said).toEqual([{ city: 'hello', protocol: 1 }]);
    tell({ apogee: 'hello', protocol: 1 }, { origin: 'https://other.example' });
    expect(said).toHaveLength(1);
    tell({ apogee: 'hello', protocol: 1 });
    expect(said).toEqual([
      { city: 'hello', protocol: 1 },
      { city: 'hello', protocol: 1 },
    ]);
  });

  it('listens to the page around it and to nobody else', () => {
    const g = guest();
    new Link(ORIGIN, g);
    tell({ apogee: 'leave' }, { origin: 'https://other.example' });
    tell({ apogee: 'leave' }, { source: null });
    tell('orbit:enter');
    expect(g.leave).not.toHaveBeenCalled();
    tell({ apogee: 'leave' });
    tell({ apogee: 'gentle', on: true });
    tell({ apogee: 'park' });
    expect(g.leave).toHaveBeenCalledOnce();
    expect(g.gentle).toHaveBeenCalledWith(true);
    expect(said.at(-1)).toEqual({ city: 'parked' });
  });

  it('says each signal once, and all of them again to a late listener', () => {
    const link = new Link(ORIGIN, guest());
    link.signal('assets-ready');
    link.signal('assets-ready');
    link.signal('terrain-ready');
    expect(said.filter((m) => m.city === 'signal')).toHaveLength(2);
    said.length = 0;
    tell({ apogee: 'hello', protocol: 1 });
    expect(said.map((m) => (m.city === 'signal' ? m.name : m.city))).toEqual([
      'hello',
      'assets-ready',
      'terrain-ready',
    ]);
  });
});
