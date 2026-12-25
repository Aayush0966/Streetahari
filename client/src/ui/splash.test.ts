import { statSync } from 'node:fs';
import { expect, it } from 'vitest';

it('shows a loading picture light enough not to hold up the city itself', () => {
  const picture = new URL('../../public/loading/city.webp', import.meta.url);
  expect(statSync(picture).size).toBeLessThan(320_000);
});
