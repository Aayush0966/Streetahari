import { asset } from '../kit/asset';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Lang } from '../i18n';
import type { LandmarkRecord } from '../world/phase0';
import type { Pin } from '../world/pins';
import { dropPhoto, keepPhoto, listPhotos, type PinnedPhoto } from './photos';

/** A sourced story about a public place: `public/stories/stories.json`. */
export interface Story {
  id: string;
  /** Landmark it is told at. */
  lm: string;
  title: Record<Lang, string>;
  text: Record<Lang, string>;
  source: { name: string; url: string };
  /** Pictures given to the project, with who took them. */
  photos?: { src: string; caption: Record<Lang, string>; credit: string }[];
}

export function useStories(landmarks: LandmarkRecord[] | null, lang: Lang, untitled: string) {
  const [stories, setStories] = useState<Story[]>([]);
  const [photos, setPhotos] = useState<PinnedPhoto[]>([]);

  useEffect(() => {
    if (!landmarks) return;
    const stop = new AbortController();
    fetch(asset('/stories/stories.json'), { signal: stop.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ stories: Story[] }>) : { stories: [] }))
      .then((f) => setStories(f.stories.filter((s) => landmarks.some((lm) => lm.id === s.lm))))
      .catch(() => {}); // the city stands without its stories
    void listPhotos().then((p) => !stop.signal.aborted && setPhotos(p));
    return () => stop.abort();
  }, [landmarks]);

  const pins = useMemo<Pin[]>(
    () => [
      ...stories.map((s) => {
        const lm = landmarks!.find((l) => l.id === s.lm)!;
        return { id: `story:${s.id}`, x: lm.x + 7, z: lm.z + 7, kind: 'story' as const, title: s.title[lang] }; // prettier-ignore
      }),
      ...photos.map((p) => ({
        id: `photo:${p.id}`,
        x: p.x,
        z: p.z,
        kind: 'photo' as const,
        title: p.caption || untitled,
        thumb: p.thumb,
      })),
    ],
    [stories, photos, landmarks, lang, untitled],
  );

  const add = useCallback(async (p: PinnedPhoto) => {
    await keepPhoto(p).catch(() => {}); // still shown until the page closes
    setPhotos((all) => [...all, p]);
  }, []);
  const remove = useCallback(async (id: string) => {
    await dropPhoto(id).catch(() => {});
    setPhotos((all) => all.filter((p) => p.id !== id));
  }, []);
  return { stories, photos, pins, add, remove };
}
