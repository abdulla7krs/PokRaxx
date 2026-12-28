import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
const get = jest.fn<Promise<any>, [url: string, config?: any]>();
jest.doMock('axios', () => ({ __esModule: true, default: { get } }));
jest.doMock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k.split('.').pop() }) }));
const { MemoryRouter } = require('react-router-dom');
const { default: MainDashboard } = require('./MainDashboard') as typeof import('./MainDashboard');

const p = (pm_id: number, name: string, status = 'online', more: any = {}): any => ({ pid: 10 + pm_id, pm_id, name, monit: { memory: 50 * 1048576, cpu: 2 }, pm2_env: { status, pm_uptime: Date.now() - 2 * 3600e3, restart_time: 0, exec_mode: 'fork_mode', ...more } });
const METRICS: any = { loadAvg: [0.1], appsCpu: 7, memory: { total: 8e9, used: 4e9, free: 4e9 }, uptime: 86400, cpus: 8 };
let box: HTMLDivElement, root: Root; const onAction = jest.fn<void, [number, string]>(), none = () => {};
const wait = (ms = 10) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const show = async (processes: any[], more: any = {}) => { act(() => root.render(<MemoryRouter><MainDashboard processes={processes} metrics={METRICS} searchTerm="" onSearchChange={none} onProcessAction={onAction} {...more} /></MemoryRouter>)); await wait(); };
const names = () => Array.from(box.querySelectorAll('li')).map(l => l.querySelector('bdi')!.textContent), by = (label: string) => box.querySelector(`[aria-label="${label}"]`) as HTMLElement;
beforeEach(() => {
  onAction.mockReset(); get.mockReset();
  get.mockImplementation(async (u: string) => ({ data: u.includes('phone-health') ? { now: { battPct: 100, battTemp: 31.4, plugged: 'PLUGGED_USB', charging: 'FULL' } } : { programs: [] } }));
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });

test('on a phone: a card per program with its buttons, no table', async () => {
  await show([p(1, 'bot-a'), p(2, 'bot-b', 'stopped')]); expect(box.querySelector('table')).toBeNull(); expect(names()).toEqual(['bot-a', 'bot-b']);
  act(() => by('restart bot-a').click()); act(() => by('stop bot-a').click()); act(() => by('start bot-b').click());
  expect(onAction.mock.calls).toEqual([[1, 'restart'], [1, 'stop'], [2, 'start']]); expect(by('restart bot-b')).toBeNull();
  expect(by('logs bot-a').getAttribute('href')).toBe('/logs/1'); expect(box.querySelector('a[href="/process/1"]')).not.toBeNull();
});

test('the title says at once whether everything runs', async () => {
  const title = () => box.querySelector('h1')!.textContent;
  await show([p(1, 'a'), p(2, 'b')]); expect(title()).toBe('All your programs are running');
  await show([p(1, 'a'), p(2, 'b', 'stopped')]); expect(title()).toBe('Stopped: b');
  await show([p(1, 'a'), p(2, 'b', 'stopped'), p(3, 'c', 'errored'), p(4, 'd', 'waiting restart')]); expect(title()).toBe('Crashed: c, d'); expect(names()).toEqual(['c', 'd', 'a', 'b']);
  await show([]); expect(title()).toBe('noProcessesTitle');
});

test('a program that restarts or was stopped stays where it is', async () => { await show([p(1, 'a'), p(2, 'b', 'launching'), p(3, 'c', 'stopped'), p(4, 'd')]); expect(names()).toEqual(['a', 'b', 'c', 'd']); });

test('memory, battery and temperature in one line; another server shows only what is known about it', async () => {
  await show([p(1, 'a')]); expect(by('Phone health').textContent).toBe('31°Temperature100%Battery50%RAM7%CPU'); expect(by('Phone health').getAttribute('href')).toBe('/phone-health');
  get.mockClear(); get.mockImplementation(async () => ({ data: { hostname: 'x', cpus: 2, cpu: 3, memory: { total: 100, used: 20, free: 80 }, uptime: 60 } })); act(() => root.unmount()); root = createRoot(box);
  await show([p(1, 'a')], { server: 'far' }); await wait(); expect(box.textContent).toContain('20%RAM3%CPU'); expect(by('Phone health')).toBeNull(); expect(box.textContent).not.toContain('Battery'); expect(get.mock.calls.filter(c => c[0].includes('phone-health'))).toEqual([]);
});

test('a search field only when there are many programs', async () => {
  await show([p(1, 'a')]); expect(box.querySelector('input')).toBeNull();
  await show(Array.from({ length: 9 }, (_, i) => p(i, `bot-${i}`))); expect(box.querySelector('input')).not.toBeNull();
  await show([p(1, 'a')], { searchTerm: 'a' }); expect(box.querySelector('input')).not.toBeNull(); // or nobody could clear it
});

test('several copies of one program say which of them they are, and are named once', async () => {
  await show([p(1, 'web'), p(2, 'web', 'errored'), p(3, 'solo')]); expect(box.querySelector('h1')!.textContent).toBe('Crashed: web'); expect(box.textContent).toContain('Copy 1 of 2'); expect(box.textContent).toContain('Copy 2 of 2'); expect(box.textContent!.split('Copy').length).toBe(3);
});
