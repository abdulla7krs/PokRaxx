import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

const get = jest.fn<Promise<any>, [url: string, config?: any]>();
jest.doMock('axios', () => ({ __esModule: true, default: { get } }));
const { default: WaDownload, counted, mega, nameFromHeader, periodQuery } = require('./WaDownload') as typeof import('./WaDownload');
const INFO = { messages: 764, voice: 24, withoutFile: 70, bytes: 1900000 };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement, root: Root;
const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const show = async (target: object) => { act(() => root.render(<WaDownload target={target} onClose={() => {}} />)); await wait(320); };
const button = (text: string, exact = false) => Array.from(box.querySelectorAll('button')).find(b => (exact ? b.textContent === text : b.textContent?.includes(text))) as HTMLButtonElement;
beforeEach(() => { get.mockReset(); box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); (URL as any).createObjectURL = () => 'blob:x'; (URL as any).revokeObjectURL = () => {}; });
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('small helpers', () => {
  expect([counted(1, 'رسايل', 'رسالة'), counted(5, 'رسايل', 'رسالة'), counted(1764, 'رسايل', 'رسالة')]).toEqual(['1 رسالة', '5 رسايل', '1,764 رسالة']);
  expect([mega(300), mega(204800), mega(1900000)]).toEqual(['1 كيلو', '200 كيلو', '1.8 ميجا']);
  expect(nameFromHeader(`attachment; filename="x"; filename*=UTF-8''${encodeURIComponent('أرشيف واتساب.zip')}`, 'f')).toBe('أرشيف واتساب.zip');
  expect(nameFromHeader(undefined, 'f')).toBe('f');
  const now = new Date('2026-12-23T10:00:00Z');
  expect(periodQuery('all', '', '', now)).toEqual({});
  expect(periodQuery('7', '', '', now)).toEqual({ from: '2026-12-16T10:00:00.000Z' });
  const day = periodQuery('dates', '2026-12-20', '2026-12-18'); // chosen the wrong way round
  expect([new Date(day.from).getDate(), new Date(day.to).getDate(), +new Date(day.to) - +new Date(day.from)]).toEqual([18, 20, 3 * 864e5 - 1]);
});

test('shows the size first, then saves the file under the name from the server', async () => {
  let saved = ''; const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved = this.download; });
  get.mockImplementation(async u => (u.includes('/info') ? { data: INFO } : { data: new Blob(['x']), headers: { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent('واتساب - سالم.html')}` } }));
  await show({ phone: '9689', name: 'سالم' });
  expect(box.textContent).toContain('764 رسالة، 24 صوتية، تقريباً 1.8 ميجا'); expect(box.textContent).toContain('الصور والفيديوهات والملفات (70)');
  await act(async () => { button('نزّل', true).click(); }); await wait(20);
  expect(saved).toBe('واتساب - سالم.html'); expect(box.querySelector('[role=status]')?.textContent).toContain('واتساب - سالم.html');
  const url = get.mock.calls[get.mock.calls.length - 1][0]; expect(url).toMatch(/voice=1/); expect(url).toMatch(/phone=9689/); expect(url).not.toMatch(/token/);
  click.mockRestore();
});

test('nothing to download, and a failed download', async () => {
  get.mockImplementation(async () => ({ data: { ...INFO, messages: 0 } })); await show({});
  expect(box.textContent).toContain('ما فيه رسايل في هالفترة.'); expect(button('نزّل', true).disabled).toBe(true);
  act(() => root.unmount()); root = createRoot(box);
  get.mockImplementation(async u => { if (u.includes('/info')) return { data: INFO }; throw new Error('Network Error'); }); await show({});
  await act(async () => { button('نزّل', true).click(); }); await wait(20);
  expect(box.querySelector('[role=alert]')?.textContent).toContain('ما كمل التنزيل'); expect(button('نزّل', true).disabled).toBe(false);
});
