import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import ne from '../i18n/ne.json';
import type { Story } from './stories';

const read = <T>(path: string) =>
  JSON.parse(readFileSync(new URL(`../../public/${path}`, import.meta.url), 'utf8')) as T;
const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('texts', () => {
  it('exist in both languages with the same blanks to fill', () => {
    expect(Object.keys(ne).sort()).toEqual(Object.keys(en).sort());
    for (const [key, text] of Object.entries(en))
      expect(slots(ne[key as keyof typeof ne]), key).toEqual(slots(text));
  });
});

describe('stories', () => {
  const { stories } = read<{ stories: Story[] }>('stories/stories.json');
  const { landmarks } = read<{ landmarks: { id: string }[] }>('tiles/phase0.json');

  it('stand at a known public place, in both languages, with a source', () => {
    expect(new Set(stories.map((s) => s.id)).size).toBe(stories.length);
    for (const s of stories) {
      expect(landmarks.map((l) => l.id)).toContain(s.lm);
      expect(s.source.url).toMatch(/^https:\/\//);
      for (const words of [s.title, s.text]) {
        expect(words.en.length).toBeGreaterThan(3);
        expect(words.ne).toMatch(/[\u0900-\u097f]/);
      }
      for (const p of s.photos ?? []) expect(p.credit.length).toBeGreaterThan(1);
    }
  });
});
