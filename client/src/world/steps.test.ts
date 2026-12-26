import { describe, expect, it, vi } from 'vitest';
import { Work, run, type Steps } from './steps';

function* count(to: number, done: number[]): Steps<string> {
  for (let i = 0; i < to; i++) {
    done.push(i);
    yield;
  }
  return 'built';
}

describe('steps', () => {
  it('come to the same whether run at once or spread out', async () => {
    const [a, b]: [number[], number[]] = [[], []];
    expect(run(count(50, a))).toBe('built');
    const work = new Work(
      () => 0,
      () => false,
      new AbortController().signal,
    );
    await expect(work.spread(count(50, b))).resolves.toBe('built');
    expect(b).toEqual(a);
  });

  it('let the page have its turn when their time is up', async () => {
    let time = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
    const work = new Work(
      () => 5,
      () => false,
      new AbortController().signal,
    );
    let turns = 0;
    const rest = work.rest.bind(work);
    work.rest = () => (turns++, rest());
    await work.spread(
      (function* () {
        for (let i = 0; i < 20; i++) {
          time += 1;
          yield;
        }
        return 0;
      })(),
    );
    expect(turns).toBeGreaterThanOrEqual(4);
    clock.mockRestore();
  });

  it('stop for good when the visitor leaves', async () => {
    const stop = new AbortController();
    const work = new Work(
      () => 0,
      () => false,
      stop.signal,
    );
    const done: number[] = [];
    const going = work.spread(count(1e6, done));
    setTimeout(() => stop.abort());
    await expect(going).rejects.toThrow();
    expect(done.length).toBeLessThan(1e6);
  });

  it('wait for the flight to end on a machine that has shown to be slow', async () => {
    let time = 0;
    let flying = true;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 1));
    const work = new Work(
      () => 5,
      () => false,
      new AbortController().signal,
      () => flying,
    );
    // Quick so far: goes on, flight or not.
    await work.once(() => (time += 100));
    await work.once(() => (time += 300));
    const later = vi.fn();
    const going = work.once(later);
    await new Promise((next) => setTimeout(next, 20));
    expect(later).not.toHaveBeenCalled();
    flying = false;
    await going;
    expect(later).toHaveBeenCalledOnce();
    clock.mockRestore();
    vi.unstubAllGlobals();
  });
});
