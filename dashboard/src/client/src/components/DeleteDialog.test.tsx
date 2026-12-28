import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

const get = jest.fn<Promise<any>, [url: string]>(), post = jest.fn<Promise<any>, [url: string]>(), del = jest.fn<Promise<any>, [url: string, config?: any]>();
jest.doMock('axios', () => ({ __esModule: true, default: { get, post, delete: del } }));
const { default: DeleteDialog } = require('./DeleteDialog') as typeof import('./DeleteDialog');
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const PLAN = {
  name: 'shop-bot', measured: true, total: 262144000, programs: ['shop-bot'], blocked: null, warnings: ['صفحة أرشيف واتساب بتوقف'], kept: ['قاعدة بياناته في Supabase'],
  items: [{ key: 'process', label: 'البرنامج نفسه', count: 1, size: null }, { key: 'folder', label: 'ملفات المشروع ومكتباته', count: 1, size: 209715200 }, { key: 'versions', label: 'نسخه السابقة', count: 2, size: 52428800 }, { key: 'people', label: 'صلاحيات الناس عليه', count: 3, size: null }],
};
const gone = jest.fn<void, []>(), closed = jest.fn<void, []>();
let box: HTMLDivElement, root: Root;
const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const show = async (props: object) => { act(() => root.render(<DeleteDialog target={{ project: 'shop-bot' }} onClose={closed} onGone={gone} {...props} />)); await wait(10); };
const button = (text: string) => Array.from(box.querySelectorAll('button')).find(b => b.textContent === text) as HTMLButtonElement;
const type = (value: string) => act(() => { const i = box.querySelector('input') as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(i, value); i.dispatchEvent(new Event('input', { bubbles: true })); });
beforeEach(() => { for (const f of [get, post, del, gone, closed]) (f as any).mockReset(); box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('shows everything that goes, its size and what stays, and waits for the exact name', async () => {
  get.mockImplementation(async () => ({ data: PLAN })); await show({});
  expect(get.mock.calls[0][0]).toBe('/api/projects/shop-bot/removal');
  for (const t of ['ملفات المشروع ومكتباته', '200 MB', 'نسخه السابقة (2)', 'صلاحيات الناس عليه (3)', '250 MB', 'قاعدة بياناته في Supabase', 'صفحة أرشيف واتساب بتوقف']) expect(box.textContent).toContain(t);
  const go = () => button('احذف كل شي'); expect(go().disabled).toBe(true);
  type('shop'); expect(go().disabled).toBe(true); type('shop-bot-2'); expect(go().disabled).toBe(true); expect(del).not.toHaveBeenCalled();
  type(' shop-bot '); expect(go().disabled).toBe(false);
});

test('follows the deletion to its end and only then says that it is gone', async () => {
  let look = 0; const job = { id: 'j1', name: 'shop-bot', steps: ['أوقف', 'أمسح', 'أتأكد'] };
  get.mockImplementation(async u => (u.endsWith('/removal') ? { data: PLAN } : { data: ++look < 2 ? { ...job, status: 'running', step: 1 } : { ...job, status: 'done', step: 2, result: { ok: true, removed: ['ملفات المشروع', 'سجلاته'], left: [], freed: 262144000 } } }));
  del.mockImplementation(async () => ({ data: { ...job, status: 'running', step: 0 } }));
  await show({}); type('shop-bot'); await act(async () => { button('احذف كل شي').click(); });
  expect(del.mock.calls[0]).toEqual(['/api/projects/shop-bot', { data: { confirm: 'shop-bot' } }]);
  expect(box.textContent).toContain('خلك في الصفحة'); expect(box.textContent).not.toContain('انحذف كل شي');
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }); expect(closed).not.toHaveBeenCalled(); // not in the middle of it
  await wait(1600);
  expect(box.querySelector('[role=status]')?.textContent).toContain('انحذف كل شي'); expect(box.textContent).toContain('250 MB'); expect(gone).not.toHaveBeenCalled();
  act(() => button('إغلاق').click()); expect(gone).toHaveBeenCalledTimes(1); expect(closed).toHaveBeenCalledTimes(1);
});

test('says what is left instead of saying that it worked', async () => {
  get.mockImplementation(async u => (u.endsWith('/removal') ? { data: PLAN } : { data: { id: 'j', steps: [], step: 4, status: 'failed', result: { ok: false, removed: ['سجلاته'], left: ['ملفات المشروع ومكتباته'], freed: 0 } } }));
  del.mockImplementation(async () => ({ data: { id: 'j', steps: [], step: 0, status: 'running' } }));
  await show({}); type('shop-bot'); await act(async () => { button('احذف كل شي').click(); }); await wait(800);
  expect(box.querySelector('[role=alert]')?.textContent).toContain('بقت أشياء'); expect(box.textContent).toContain('ملفات المشروع ومكتباته'); expect(box.textContent).not.toContain('انحذف كل شي');
});

test('a project cannot be deleted while something is going on with it', async () => {
  get.mockImplementation(async () => ({ data: { ...PLAN, blocked: 'الرفع شغّال الحين' } })); await show({});
  expect(box.querySelector('[role=alert]')?.textContent).toContain('الرفع شغّال الحين'); expect(box.querySelector('input')).toBeNull(); expect(button('احذف كل شي').disabled).toBe(true);
});

test('from the list of programs: a project gets the full deletion, another program says where its files stay', async () => {
  get.mockImplementation(async u => (u === '/api/process/7/removal' ? { data: { kind: 'project', project: 'shop-bot' } } : { data: PLAN }));
  await show({ target: { program: { id: 7, name: 'shop-bot' } } }); await wait(10);
  expect(get.mock.calls.map(c => c[0])).toEqual(['/api/process/7/removal', '/api/projects/shop-bot/removal']); expect(box.textContent).toContain('اكتب اسم المشروع');
  act(() => root.unmount()); root = createRoot(box); post.mockImplementation(async () => ({ data: { success: true } }));
  get.mockImplementation(async () => ({ data: { kind: 'program', name: 'tool', where: '/srv/tool', logs: [] } }));
  await show({ target: { program: { id: 9, name: 'tool' } } });
  expect(box.textContent).toContain('ملفاته ما تنحذف'); expect(box.textContent).toContain('/srv/tool'); expect(post).not.toHaveBeenCalled();
  await act(async () => { button('شيله من القائمة').click(); }); await wait(10);
  expect(post.mock.calls[0][0]).toBe('/api/process/9/delete'); expect(box.querySelector('[role=status]')?.textContent).toContain('انشال من القائمة');
});

test('in the portal: its own addresses, and losing the permission together with the project is a success', async () => {
  get.mockImplementation(async u => { if (u.endsWith('/removal')) return { data: PLAN }; throw { response: { status: 403 } }; });
  del.mockImplementation(async () => ({ data: { id: 'g1', steps: [], step: 0, status: 'running' } }));
  await show({ guest: true }); expect(get.mock.calls[0][0]).toBe('/api/guest/p/shop-bot/removal');
  type('shop-bot'); await act(async () => { button('احذف كل شي').click(); }); expect(del.mock.calls[0][0]).toBe('/api/guest/p/shop-bot'); await wait(800);
  expect(get.mock.calls[get.mock.calls.length - 1][0]).toBe('/api/guest/removals/g1'); expect(box.querySelector('[role=status]')?.textContent).toContain('انحذف كل شي');
});
