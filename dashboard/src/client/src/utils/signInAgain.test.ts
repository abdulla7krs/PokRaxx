/* eslint-disable */
// @ts-nocheck
// A page that stays open longer than the Google sign-in lasts must say what is wrong, and only then: not when the server is really away, and not over the cable.
import { checkSignIn, resetSignInCheck, signInRanOut } from './signInAgain';

const note = () => document.getElementById('ez-sign-in-again'), answer = (type: string) => jest.fn(async () => ({ type } as Response));
beforeEach(() => { jest.useFakeTimers(); resetSignInCheck(); }); afterEach(() => { resetSignInCheck(); jest.useRealTimers(); });

test('asks the server quietly, without following the way to the sign-in page', async () => {
  const get = answer('opaqueredirect'); expect(await signInRanOut(get)).toBe(true); expect(get).toHaveBeenCalledWith('/api/auth/status', { redirect: 'manual', cache: 'no-store', credentials: 'same-origin' });
  expect(await signInRanOut(answer('basic'))).toBe(false); expect(await signInRanOut(jest.fn(async () => { throw new TypeError('Failed to fetch'); }))).toBe(false);
});
test('says it once, with one button, and asks at most every ten seconds', async () => {
  const get = answer('opaqueredirect'); await checkSignIn(get, 1e6); await checkSignIn(get, 1e6 + 5e3); expect(get).toHaveBeenCalledTimes(1); await checkSignIn(get, 1e6 + 11e3); expect(get).toHaveBeenCalledTimes(2);
  expect(document.querySelectorAll('#ez-sign-in-again').length).toBe(1); expect(note()?.textContent).toContain('انتهى دخولك بجوجل'); expect(note()?.querySelectorAll('button').length).toBe(1); expect(note()?.getAttribute('role')).toBe('alert');
});
test('the server is really away, or everything is fine: no note', async () => {
  await checkSignIn(jest.fn(async () => { throw new TypeError('Failed to fetch'); }), 1e6); expect(note()).toBeNull(); await checkSignIn(answer('basic'), 2e6); expect(note()).toBeNull();
});
test('signed in again in another tab: the note goes away by itself', async () => {
  let type = 'opaqueredirect'; const get = jest.fn(async () => ({ type } as Response)); await checkSignIn(get, 1e6); expect(note()).not.toBeNull();
  type = 'basic'; jest.advanceTimersByTime(15001); for (let i = 0; i < 5; i++) await Promise.resolve(); expect(get).toHaveBeenCalledTimes(2); expect(note()).toBeNull();
});
