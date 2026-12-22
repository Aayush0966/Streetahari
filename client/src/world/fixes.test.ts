import { describe, expect, it } from 'vitest';
import { cleanFix, cleanFixes, fixesFile, layerFixes } from './fixes';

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

  it('keeps what was measured under what people say', () => {
    const measured = { a: { wall: '#C1CACF', finish: 'paint' as const, roof: 'green' as const } };
    expect(layerFixes(measured, { a: { floors: 3 } }).a).toEqual({ ...measured.a, floors: 3 });
    expect(layerFixes(measured, { a: { finish: 'brick' } }).a).toEqual({
      finish: 'brick',
      roof: 'green',
    });
    expect(measured.a.wall).toBe('#C1CACF');
  });
});
