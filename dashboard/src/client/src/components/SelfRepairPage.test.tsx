import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
const get = jest.fn<Promise<any>, [url: string, config?: any]>(), post = jest.fn<Promise<any>, [url: string]>(), put = jest.fn<Promise<any>, [url: string, body?: any]>();
jest.doMock('axios', () => ({ __esModule: true, default: { get, post, put } }));
const { MemoryRouter } = require('react-router-dom');
const { default: SelfRepairPage, RepairReport } = require('./SelfRepairPage') as typeof import('./SelfRepairPage');
const { default: SystemSection } = require('./SystemSection') as typeof import('./SystemSection');

const arabic = () => { let m: any; localStorage.setItem('ezpm2gui-language', 'ar'); jest.isolateModules(() => { m = require('./SelfRepairPage'); }); localStorage.clear(); return m as typeof import('./SelfRepairPage'); }; // as it is on the server
const REPORT: any = {
  id: 'r1', kind: 'full', started: Date.UTC(2026, 11, 23, 12), ended: Date.UTC(2026, 11, 23, 12, 1), ok: true, steps: [], found: ['قراءة بطارية معلّقة'], fixed: ['وقّفت قراءة بطارية معلّقة'], left: [], notes: [],
  cleaned: [{ label: 'سجلات قديمة', bytes: 60 * 1048576 }, { label: 'ملفات مؤقتة', bytes: 2048 }], freed: 60 * 1048576, checked: 20,
  projects: [{ name: 'wa-demo', ok: true, downMs: 6400, tries: 1 }, { name: 'dc-demo', ok: true, downMs: 3100, tries: 2 }, { name: 'off-demo', ok: true, downMs: 0, tries: 0, skipped: 'كان موقّف من قبل، خليته' }],
  services: [{ name: 'pm2-logrotate', label: 'منظّف السجلات', ok: true, downMs: 500 }], sites: [{ host: 'site.example.com', downMs: 0 }], dashboardMs: 4000, memBefore: 80, memAfter: 61,
};
const VIEW: any = { auto: true, run: null, last: null, lastAuto: null, busy: null, next: Date.UTC(2026, 11, 23, 20, 20), zone: 'Asia/Kuala_Lumpur', projects: ['wa-demo', 'dc-demo'] };
let box: HTMLDivElement, root: Root, view: any;
const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const show = async (el: React.ReactNode) => { act(() => root.render(<MemoryRouter>{el}</MemoryRouter>)); await wait(10); };
const button = (text: string) => Array.from(box.querySelectorAll('button')).find(b => b.textContent?.includes(text)) as HTMLButtonElement;
beforeEach(() => { for (const f of [get, post, put]) (f as any).mockReset(); view = { ...VIEW }; get.mockImplementation(async () => ({ data: view })); box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('durations in plain words', () => { const { secs } = arabic(); expect([300, 1000, 2100, 6400, 30000, 130000, 660000].map(secs)).toEqual(['أقل من ثانية', 'ثانية', 'ثانيتين', '6 ثواني', '30 ثانية', 'دقيقتين', '11 دقيقة']); });

test('one tap asks first and names what will be restarted; the second one starts it', async () => {
  post.mockImplementation(async () => { view = { ...VIEW, run: { ...REPORT, ended: undefined, steps: [{ key: 'files', label: 'أفحص الملفات', state: 'ok' }, { key: 'p:7:wa-demo', label: 'أعيد تشغيل wa-demo', state: 'run' }, { key: 'dashboard', label: 'أعيد تشغيل اللوحة', state: 'wait' }] } }; return { data: { id: 'r1' } }; });
  await show(<SelfRepairPage />);
  act(() => button('صلّح الحين').click()); expect(post).not.toHaveBeenCalled(); expect(box.textContent).toContain('wa-demo، dc-demo'); expect(box.textContent).toContain('وفي الآخر هذي اللوحة نفسها');
  await act(async () => { button('ابدأ').click(); }); await wait(10);
  expect(post.mock.calls[0][0]).toBe('/api/self-repair/run'); expect(box.textContent).toContain('جالس أصلّح'); expect(box.textContent).toContain('1 من 3'); expect(button('صلّح الحين')).toBeUndefined();
});

test('stays while the dashboard restarts itself, then shows the finished report', async () => {
  view = { ...VIEW, run: { ...REPORT, ended: undefined, steps: [{ key: 'dashboard', label: 'أعيد تشغيل اللوحة', state: 'run' }] } };
  await show(<SelfRepairPage />); expect(box.textContent).toContain('الصفحة ترجع لحالها');
  get.mockImplementation(async () => { throw new Error('Network Error'); }); await wait(1100); expect(box.textContent).toContain('الصفحة ترجع لحالها');
  view = { ...VIEW, last: REPORT }; get.mockImplementation(async () => ({ data: view })); await wait(1100);
  expect(box.textContent).toContain('النتيجة'); expect(box.textContent).toContain('خلص، لقيت مشاكل وصلّحتها');
});

test('says why it cannot start now', async () => {
  view = { ...VIEW, busy: 'في مشروع ينرفع الحين' }; await show(<SelfRepairPage />);
  expect(button('صلّح الحين')).toBeUndefined(); expect(box.querySelector('[role=status]')?.textContent).toContain('في مشروع ينرفع الحين');
});

test('the nightly check is one switch', async () => {
  put.mockImplementation(async (_u, body) => { view = { ...VIEW, auto: body.on, next: null }; return { data: {} }; });
  await show(<SelfRepairPage />); const sw = () => box.querySelector('[role=switch]') as HTMLButtonElement;
  expect(sw().getAttribute('aria-checked')).toBe('true'); expect(box.textContent).toMatch(/الفحص الجاي: .*4:20/); // the phone's clock, whatever the browser's is
  await act(async () => { sw().click(); }); await wait(10);
  expect(put.mock.calls[0]).toEqual(['/api/self-repair/auto', { on: false }]); expect(sw().getAttribute('aria-checked')).toBe('false'); expect(box.textContent).toContain('الفحص التلقائي موقّف');
});

test('the report: longest gap, what was cleaned, what needs the owner', async () => {
  await show(<RepairReport r={REPORT} />); const t = () => box.textContent || '';
  expect(t()).toContain('أطول غياب 6 ثواني'); expect(t()).toContain('غاب 3 ثواني ورجع من ثاني محاولة'); expect(t()).toContain('كان موقّف من قبل'); expect(t()).toContain('سجلات قديمة 60 MB'); expect(t()).not.toContain('ملفات مؤقتة'); expect(t()).toContain('ما انقطعت'); expect(t()).toContain('80%');
  await show(<RepairReport r={{ ...REPORT, ok: false, left: ['bad-demo ما رجع بعد محاولتين'], projects: [{ name: 'bad-demo', ok: false, downMs: 9000, tries: 2, why: 'اشتغل وطاح على طول' }], sites: [{ host: 'site.example.com', downMs: 4000 }] }} />);
  expect(t()).toContain('في شي يحتاجك'); expect(t()).toContain('ما رجع: اشتغل وطاح على طول'); expect(t()).toContain('site.example.com انقطع 4 ثواني'); expect(t()).not.toContain('كل شي رجع');
});

test('the report: a website whose visitors waited, and a bot that did not say it is connected', async () => {
  await show(<RepairReport r={{ ...REPORT, ok: false, left: ['quiet-demo اشتغل، بس ما قال في سجله إنه اتصل'], projects: [{ name: 'site-demo', ok: true, downMs: 7000, tries: 1, held: true }, { name: 'next-demo', ok: true, downMs: 5000, tries: 1 }, { name: 'quiet-demo', ok: true, downMs: 50000, tries: 1, unsure: true }] }} />); const t = box.textContent || '';
  expect(t).toContain('غاب 7 ثواني ورجع، وزوار موقعه انتظروا بدون خطأ'); expect(t).toContain('غاب 5 ثواني ورجع'); expect(t).toContain('اشتغل، بس ما قال إنه اتصل'); expect(t).toContain('أطول غياب 7 ثواني'); expect(t).toContain('في شي يحتاجك');
});

test('system section: friendly names and health, not one button that does something to them', async () => {
  const rows = [{ name: 'dashboard', label: 'لوحة التحكم', what: 'هذي الصفحات', state: 'ok', health: 'تفتح من server.example.com بحسابك بس', memory: 48 * 1048576, upMs: 3600e3 }, { name: 'cloudflared', label: 'نفق المواقع', what: 'يوصّل مواقعك', state: 'ok', health: 'موصول', memory: 40 * 1048576, upMs: 3600e3 }];
  get.mockImplementation(async () => ({ data: { programs: rows } })); await show(<SystemSection />);
  expect(box.textContent).toContain('كله تمام'); expect(box.textContent).not.toContain('لوحة التحكم');
  act(() => (box.querySelector('button') as HTMLButtonElement).click());
  expect(box.textContent).toContain('لوحة التحكم'); expect(box.textContent).toContain('نفق المواقع'); expect(box.querySelectorAll('button, a, input').length).toBe(1); // only the one that opens the list
  act(() => root.unmount()); root = createRoot(box);
  get.mockImplementation(async () => ({ data: { programs: [{ ...rows[0], state: 'warn', health: 'شغّالة، بس بابها من الإنترنت مقفّل' }, rows[1]] } })); await show(<SystemSection />);
  expect(box.textContent).toContain('لوحة التحكم: شغّالة، بس بابها من الإنترنت مقفّل'); expect(box.textContent).toContain('للعرض بس'); // opens by itself when something is wrong
});
