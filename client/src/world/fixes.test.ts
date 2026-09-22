import { describe, expect, it } from 'vitest';
import { cleanFix, cleanFixes, fixesFile } from './fixes';

describe('fixes', () => {
  it('keeps good values and drops the rest', () => {
    expect(cleanFix({ wall: '#D9A441', floors: 3, kind: 'castle', roof: 'red', extra: 1 })).toEqual(
      { wall: '#D9A441', floors: 3, roof: 'red' },
    );
    expect(cleanFix({ wall: 'url(x)', floors: 99 })).toBeNull();
    expect(cleanFix('nonsense')).toBeNull();
  });

  it('reads back the file it writes', () => {
    const fixes = { 'way-123': { finish: 'brick' as const, floors: 2 } };
    expect(cleanFixes(JSON.parse(fixesFile(fixes)))).toEqual(fixes);
    expect(cleanFixes({ buildings: { '../x': { floors: 2 } } })).toEqual({});
  });
});
