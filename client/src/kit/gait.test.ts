import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BONES, CLIP_NAMES, CLIP_ROW, CLIPS, CYCLE, Mover, moves, ROWS, step } from './gait';
import { KINDS, readPeople } from './people';

const file = readFileSync(resolve(__dirname, '../../public/people/people.bin'));
const people = readPeople(
  file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
);

describe('the people file', () => {
  it('has someone of every kind, light enough for a laptop', () => {
    expect(new Set(people.map((p) => p.kind))).toEqual(new Set(KINDS));
    for (const p of people) {
      const [near, mid, far] = p.levels.map((g) => g.index!.count / 3);
      expect(near).toBeLessThan(5600);
      expect(mid).toBeLessThan(2300);
      expect(far).toBeLessThan(950);
    }
  });

  it('describes bodies that stand on the ground, facing +x', () => {
    for (const p of people) {
      const g = p.levels[0]!;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(Math.abs(min.y)).toBeLessThan(0.03);
      expect(max.y).toBeGreaterThan(p.height - 0.03);
      expect(p.body.joints.handR.z).toBeGreaterThan(0.3);
      expect(p.body.joints.handL.z).toBeLessThan(-0.3);
      expect(p.body.front).toBeGreaterThan(0.06);
      const load = g.getAttribute('aLoad').array as Uint8Array;
      for (let i = 0; i < load.length; i += 4)
        expect(load[i]! + load[i + 1]! + load[i + 2]! + load[i + 3]!).toBe(255);
    }
  });
});

describe('walking', () => {
  it('leaves the foot where it is put down', () => {
    // On the ground the sole moves back exactly as fast as the body moves on.
    const [ankle, k] = [0.075, 1];
    const sole = (t: number, along: number) => {
      const f = step(t, ankle, k);
      const [c, s] = [Math.cos(f.pitch), Math.sin(f.pitch)];
      return [f.x + along * c + ankle * s + CYCLE * t, f.y + along * s - ankle * c] as const;
    };
    const [x0] = sole(0.12, 0.125);
    for (let t = 0.12; t < 0.6; t += 0.02) {
      const [x, y] = sole(t, 0.125);
      expect(Math.abs(x - x0)).toBeLessThan(0.004);
      expect(Math.abs(y)).toBeLessThan(0.004);
    }
    // And never goes through the road.
    for (let t = 0; t < 1; t += 0.01)
      for (const along of [0.125, -0.045]) expect(sole(t, along)[1]).toBeGreaterThan(-0.012);
  });

  it('is one unbroken movement', () => {
    const a = step(0.6199, 0.075, 1);
    const b = step(0.6201, 0.075, 1);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.002);
    const end = step(0.9999, 0.075, 1);
    const start = step(0, 0.075, 1);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(0.002);
  });
});

describe('every movement', () => {
  it('keeps the bones as long as they are, and in one piece', () => {
    for (const { body, name } of people) {
      const m = new Mover(body);
      for (const clip of CLIP_NAMES)
        for (let i = 0; i < 6; i++) {
          m.play(clip, i / 6);
          for (const [a, b] of [
            ['thighL', 'shinL'],
            ['shinL', 'footL'],
            ['thighR', 'shinR'],
            ['shinR', 'footR'],
            ['armL', 'foreL'],
            ['foreL', 'handL'],
            ['armR', 'foreR'],
            ['foreR', 'handR'],
            ['hips', 'thighL'],
            ['chest', 'neck'],
            ['neck', 'head'],
          ] as const) {
            const now = m.at[a].distanceTo(m.at[b]);
            const rest = body.joints[a].distanceTo(body.joints[b]);
            expect(Math.abs(now - rest), `${name} ${clip} ${a}`).toBeLessThan(0.012);
          }
        }
    }
  });

  it('keeps everyone on their feet, or on their seat', () => {
    for (const { body } of people) {
      const m = new Mover(body);
      for (const clip of ['walk', 'stand', 'talk', 'pray'] as const) {
        m.play(clip, 0.25);
        expect(m.at.head.y).toBeGreaterThan(body.joints.head.y * 0.9);
      }
      m.play('sit', 0.25);
      expect(m.at.head.y).toBeLessThan(body.joints.head.y * 0.75);
    }
  });

  it('fits the picture the graphics card reads', () => {
    const { data, width, height } = moves([people[0]!.body]);
    expect(data.length).toBe(width * height * 4);
    expect(width).toBe(BONES.length * 3);
    expect(height).toBe(ROWS);
    expect(data.every(Number.isFinite)).toBe(true);
    // Each clip ends as it begins.
    const row = width * 4;
    for (const clip of CLIP_NAMES) {
      const a = CLIP_ROW[clip] * row;
      const b = (CLIP_ROW[clip] + CLIPS[clip].frames) * row;
      expect(data.slice(b, b + row)).toEqual(data.slice(a, a + row));
    }
  });
});
