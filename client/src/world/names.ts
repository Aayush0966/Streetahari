import type { LandmarkRecord } from './phase0';

export type LabelLang = 'ne' | 'en';

export function landmarkName(lm: Pick<LandmarkRecord, 'en' | 'ne'>, lang: LabelLang): string {
  return lang === 'ne' && lm.ne ? lm.ne : lm.en;
}

/** What people call the places whose full names run too long for a tag. */
const SHORT: Record<string, Record<LabelLang, string>> = {
  city_office: { en: 'City Office', ne: 'उपमहानगरपालिका' },
  police: { en: 'Area Police Office', ne: 'इलाका प्रहरी कार्यालय' },
  radha_krishna_mandir: { en: 'Radha Krishna Mandir', ne: 'राधा कृष्ण मन्दिर' },
};

/** The name without its explanation in brackets or its second half: for tags and signs. */
export function shortName(lm: Pick<LandmarkRecord, 'id' | 'en' | 'ne'>, lang: LabelLang): string {
  const short = SHORT[lm.id];
  if (short) return short[lang];
  return landmarkName(lm, lang)
    .replace(/\s*[(/].*$/, '')
    .replace(/,\s*Itahari$/, '');
}

/** Places worth naming first when names compete for room. */
export const FIRST: readonly string[] = [
  'chowk',
  'central_plaza',
  'mechikali_pokhari',
  'radha_krishna_mandir',
  'itahari_mall',
];
