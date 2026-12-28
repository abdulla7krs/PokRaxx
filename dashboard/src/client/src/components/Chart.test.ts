import { expect, test } from '@jest/globals';
import { levelsOf } from './Chart';

test('the numbers at the side are round, and the line always lies between them', () => {
  expect(levelsOf(0, 3.5, true).levels).toEqual([0, 2, 4]); expect(levelsOf(0, 1, true).levels).toEqual([0, 0.5, 1]); expect(levelsOf(0, 1, true).digits).toBe(1); expect(levelsOf(0, 100, true, true).levels).toEqual([0, 50, 100]);
  expect(levelsOf(31.2, 36.9).levels).toEqual([30, 32, 34, 36, 38]); expect(levelsOf(0, 56, true).levels).toEqual([0, 20, 40, 60]); expect(levelsOf(20, 20.4).digits).toBe(1);
  for (const [a, b] of [[0, 0.7], [3, 1700], [-4, 9], [98, 99]]) { const r = levelsOf(a, b); expect(r.lo).toBeLessThanOrEqual(a); expect(r.hi).toBeGreaterThanOrEqual(b); expect(r.levels.length).toBeGreaterThan(1); expect(r.levels.length).toBeLessThan(7); }
});
