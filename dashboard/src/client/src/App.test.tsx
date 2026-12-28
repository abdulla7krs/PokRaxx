import 'whatwg-fetch';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

// The whole app with its own frame, first page, settings, gate and questions; only the server is a stand-in, and pages that do not matter here are empty.
Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
const socket: any = { connected: false, heard: new Map<string, (...a: any[]) => void>() };
jest.doMock('socket.io-client', () => ({ io: () => socket }));
jest.doMock('react-i18next', () => { const t = (k: string) => k, i18n = { language: 'en' }; return { useTranslation: () => ({ t, i18n }) }; });
for (const c of ['ProcessDetailPage', 'DeployApplication', 'EcosystemGenerator', 'ClusterManagement', 'LogsPage', 'PhoneHealthPage', 'UploadDeployPage', 'WaArchivePage', 'HealthNotifier', 'ProjectDetailPage', 'GuestsPage', 'SelfRepairPage', 'CronJobsPage', 'MetricsPage', 'AlertsPage', 'WhatsNew', 'Help', 'SystemSection', 'SidebarMenu']) jest.doMock(`./components/${c}`, () => ({ __esModule: true, default: () => null }));
jest.doMock('./components/LogAnalysisContext', () => ({ LogAnalysisProvider: ({ children }: any) => children }));
jest.doMock('./components/LogAnalysisSidebar', () => ({ LogAnalysisContent: ({ children }: any) => children }));
const App = require('./App').default as React.FC, auth = require('./auth') as typeof import('./auth'), axios = require('axios') as any;

const FAR = 'far-1', program = (name: string, more: any = {}) => ({ pm_id: 0, name, pid: 9, monit: { cpu: 1, memory: 1048576 }, pm2_env: { status: 'online', pm_uptime: 1, restart_time: 0, ...more } });
let box: HTMLDivElement, root: Root, asked: string[], password: string, valid: string, far: () => Promise<any>, reach: () => Promise<any>, away: boolean;
const flush = async () => { for (let i = 0; i < 25; i++) await Promise.resolve(); };
const wait = (ms: number) => act(async () => { for (let left = ms; left > 0; left -= 500) { jest.advanceTimersByTime(Math.min(500, left)); await flush(); } });
const open = async (at = '/') => { window.history.replaceState(null, '', at); await act(async () => { root.render(<App />); await flush(); }); };
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text || b.getAttribute('aria-label') === text) as HTMLButtonElement;
const click = async (text: string) => { expect(button(text)).toBeTruthy(); await act(async () => { button(text).click(); await flush(); }); };
const type = async (label: string, value: string) => { const i = [...box.querySelectorAll('label')].find(l => l.textContent === label)!.querySelector('input')!; await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, value); i.dispatchEvent(new Event('input', { bubbles: true })); await flush(); }); };
const emit = async (event: string, ...a: any[]) => { if (event === 'connect') socket.connected = true; if (event === 'disconnect') socket.connected = false; await act(async () => { socket.heard.get(event)?.(...a); await flush(); }); };
const says = (text: string) => box.textContent!.split(text).length - 1, gate = () => !!button('Open') && !button('commandPalette.open');
const refuse = (status: number, data: any, config: any) => { throw Object.assign(new Error('refused'), { isAxiosError: true, config, response: { status, data } }); };

beforeEach(() => {
  jest.useFakeTimers(); localStorage.clear(); asked = []; password = ''; valid = ''; away = false; far = async () => [program('far-bot')]; reach = async () => ({ success: true });
  Object.assign(socket, { connected: false, on: jest.fn((e: string, f: any) => { socket.heard.set(e, f); }), off: jest.fn((e: string) => { socket.heard.delete(e); }), connect: jest.fn(() => { socket.connected = true; }), disconnect: jest.fn() }); socket.heard.clear();
  const answer = (status: number, body: any): any => ({ status, ok: status < 400, json: async () => body, clone: () => answer(status, body) });
  window.fetch = jest.fn(async (url: any, init: any) => {
    asked.push(url); const body = init?.body ? JSON.parse(init.body) : {}, token = new Headers(init?.headers).get('Authorization')?.slice(7);
    if (url === '/api/auth/status') return answer(200, { passwordSet: !!password, pinSet: false, autoLockMinutes: 0 });
    if (url === '/api/auth/set') { password = body.password; valid = 'first'; return answer(200, { success: true, token: valid }); }
    if (url === '/api/auth/verify') { if (body.password !== password) return answer(401, { error: 'Incorrect password' }); valid = 'second'; return answer(200, { success: true, token: valid }); }
    if (url === '/api/auth/lock') { if (token === valid) valid = 'none'; return answer(200, { success: true }); }
    return answer(200, { success: true, data: { currentVersion: '1.16.1-abdullah.23' } });
  }) as any;
  axios.defaults.adapter = async (config: any) => {
    const u = String(config.url); asked.push(`${config.method === 'post' ? 'POST ' : ''}${u}`); const ok = (data: any) => ({ data, status: 200, statusText: 'OK', headers: {}, config });
    if (password && config.headers.get('Authorization') !== `Bearer ${valid}`) refuse(401, { authRequired: true }, config);
    if (away) throw new Error('Network Error');
    if (u === '/api/processes') return ok([program('near-bot')]); if (u === '/api/metrics') return ok({ loadAvg: [0], memory: { total: 100, free: 50, used: 50 }, uptime: 60, cpus: 1 });
    if (u === '/api/remote/connections') return ok([{ id: FAR, name: 'Far', host: 'h', port: 22, username: 'u', connected: true }]);
    if (u === `/api/remote/${FAR}/processes`) return ok(await far()); if (u === `/api/remote/${FAR}/connect`) return ok(await reach());
    if (u === `/api/remote/${FAR}/system-info`) return ok({ hostname: 'x', cpus: 2, cpu: 7, memory: { total: 100, free: 80, used: 20 }, uptime: 60 });
    return ok(u.includes('alerts') ? { alerts: [] } : u === '/api/projects' ? { apps: [] } : {});
  };
  for (const k of ['error', 'warn', 'log'] as const) jest.spyOn(console, k).mockImplementation(() => { /* quiet */ });
  auth.installAuthInterceptors(); box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box);
});
afterEach(async () => { await act(async () => { root.unmount(); }); box.remove(); jest.restoreAllMocks(); jest.useRealTimers(); });

test('behind the gate nothing is asked for, and nobody listens in', async () => {
  password = 'long-enough'; await open(); expect(gate()).toBe(true); expect(asked.filter(u => u !== '/api/auth/status')).toEqual([]); await wait(15000); expect(asked.filter(u => u !== '/api/auth/status')).toEqual([]); expect(socket.connect).not.toHaveBeenCalled();
});
test('the first password keeps this device in; the lock ends its pass on the server and stops every question', async () => {
  await open('/settings?section=security'); await type('New password', 'long-enough'); await type('New password once more', 'long-enough'); socket.connect.mockClear(); await click('Switch the password on');
  expect(box.textContent).toContain('The dashboard now asks for the password.'); expect(auth.getToken()).toBe('first'); expect(socket.connect).toHaveBeenCalled(); expect(gate()).toBe(false);
  await click('Lock'); expect(gate()).toBe(true); expect(auth.getToken()).toBeNull(); expect(asked).toContain('/api/auth/lock'); expect(valid).toBe('none'); const n = asked.length; await wait(15000); expect(asked.length).toBe(n);
  await type('Password', 'wrong'); await click('Open'); expect(box.textContent).toContain('Incorrect password'); await type('Password', 'long-enough'); await click('Open'); expect(gate()).toBe(false); expect(auth.getToken()).toBe('second');
  valid = 'taken away'; await act(async () => { await axios.get('/api/processes').catch(() => { /* refused */ }); await flush(); }); expect(gate()).toBe(true); expect(auth.getToken()).toBeNull();
});
test('left alone it locks, also when the page was asleep; whoever comes in again stays in', async () => {
  password = 'long-enough'; valid = 'second'; localStorage.setItem('ezpm2_token', valid); localStorage.setItem('ezpm2_unlocked', '1');
  const status = window.fetch as any; window.fetch = jest.fn(async (u: any, i: any) => { const r = await status(u, i); return u === '/api/auth/status' ? { ...r, json: async () => ({ passwordSet: true, pinSet: false, autoLockMinutes: 5 }) } : r; }) as any;
  localStorage.setItem('ezpm2_active', String(Date.now() - 4 * 60e3)); await open(); expect(gate()).toBe(false); await wait(4 * 60e3); expect(gate()).toBe(false); await wait(70e3); expect(gate()).toBe(true);
  await type('Password', 'long-enough'); await click('Open'); expect(gate()).toBe(false); await wait(60e3); expect(gate()).toBe(false);
});
test('a cut line is told once, the page says that it is old, and both go when it is back', async () => {
  await open(); expect(says('near-bot')).toBeGreaterThan(0); await wait(6000); away = true; await emit('disconnect', 'transport close'); await wait(5000); expect(says('errors.connectionLost')).toBe(1);
  for (let i = 0; i < 4; i++) { await emit('connect_error'); await wait(3500); } expect(says('errors.connectionLost')).toBe(1); expect(box.textContent).toContain('No connection to the server');
  away = false; await emit('connect'); await wait(1000); expect(says('errors.connectionLost')).toBe(0); expect(box.textContent).not.toContain('No connection to the server');
});
test('another server: its programs and numbers; when the line is gone it is tried once more and then said', async () => {
  localStorage.setItem('ezpm2gui-active-server', FAR); await open(); await wait(3000); expect(says('far-bot')).toBeGreaterThan(0); expect(says('near-bot')).toBe(0); expect(box.textContent).toContain('20%');
  const gone = async () => refuse(400, { error: 'gone' }, {}); far = gone; reach = gone; asked = []; await wait(9000); expect(asked.filter(u => u === `POST /api/remote/${FAR}/connect`)).toHaveLength(1); expect(box.textContent).toContain('No line to Far'); expect(says('far-bot')).toBe(0);
  far = async () => [program('far-bot')]; reach = async () => ({ success: true }); await click('Connect again'); expect(says('far-bot')).toBeGreaterThan(0); expect(box.textContent).not.toContain('No line to');
});
test('a button acts on the server it was pressed for, whatever is chosen before the answer', async () => {
  localStorage.setItem('ezpm2gui-active-server', FAR); await open(); await wait(3000); await click('common.stop far-bot'); expect(document.body.textContent).toContain('Stop far-bot on Far?'); expect(asked.some(u => u.includes('/action/'))).toBe(false);
  await click('Far'); await act(async () => { [...box.querySelectorAll('header ul button')].find(b => b.textContent?.includes('serverSwitcher.local'))!.dispatchEvent(new MouseEvent('click', { bubbles: true })); await flush(); }); await act(async () => { document.querySelector<HTMLButtonElement>('dialog button[type=submit]')!.click(); await flush(); }); await wait(500);
  expect(asked.filter(u => u.startsWith('POST'))).toEqual([`POST /api/remote/pm2/action/${FAR}/stop`]);
});
