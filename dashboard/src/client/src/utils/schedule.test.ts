import { describe, expect, it } from '@jest/globals';
import { fromCron, Plan, toCron } from './schedule';
import { cronText } from '../L';

describe('the time of a scheduled job', () => {
  const pairs: [Plan, string][] = [
    [{ kind: 'minutes', every: 1 }, '* * * * *'], [{ kind: 'minutes', every: 15 }, '*/15 * * * *'], [{ kind: 'hours', every: 1, minute: 0 }, '0 * * * *'], [{ kind: 'hours', every: 6, minute: 30 }, '30 */6 * * *'],
    [{ kind: 'day', time: '09:05' }, '5 9 * * *'], [{ kind: 'week', days: [0, 2, 4], time: '21:00' }, '0 21 * * 0,2,4'], [{ kind: 'month', day: 1, time: '00:00' }, '0 0 1 * *'], [{ kind: 'own', text: '0 9 * 1 *' }, '0 9 * 1 *'],
  ];
  it.each(pairs)('%j is saved as %s and read back the same', (plan, text) => { expect(toCron(plan)).toBe(text); expect(fromCron(text)).toEqual(plan); });
  it('reads what others wrote', () => {
    expect(fromCron('0 9 * * 1-5')).toEqual({ kind: 'week', days: [1, 2, 3, 4, 5], time: '09:00' }); expect(fromCron('0 9 * * 7')).toEqual({ kind: 'week', days: [0], time: '09:00' });
    for (const odd of ['', 'hello', '5-10 * * * *', '0 9 1 * 1', '0 9,12 * * *', '0 9 * * MON']) expect(fromCron(odd)).toEqual({ kind: 'own', text: odd });
  });
  it('says it in words', () => {
    expect(cronText('0 21 * * 0,2,4')).toBe('كل الأحد، الثلاثاء والخميس الساعة 21:00'); expect(cronText('5 9 * * *')).toBe('كل يوم الساعة 09:05'); expect(cronText('*/5 * * * *')).toBe('كل 5 دقائق'); expect(cronText('0 */2 * * *')).toBe('كل ساعتين'); expect(cronText('*/15 * * * *')).toBe('كل 15 دقيقة'); expect(cronText('0 0 1 * *')).toBe('يوم 1 من كل شهر الساعة 00:00');
    expect(cronText('0 9 * 1 *')).toBe('حسب الموعد المكتوب: 0 9 * 1 *');
  });
});
