import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
const get = jest.fn<Promise<any>, [url: string]>(), post = jest.fn<Promise<any>, [url: string, body?: any]>(), put = jest.fn<Promise<any>, [url: string, body?: any]>(), del = jest.fn<Promise<any>, [url: string]>(), onSwitch = jest.fn<void, [string]>();
jest.doMock('axios', () => ({ __esModule: true, default: { get, post, put, delete: del } })); jest.doMock('../utils/seal', () => ({ sealer: async () => async (v: string) => `sealed(${v.length})` })); jest.doMock('./Ask', () => ({ sure: async () => true }));
const { MemoryRouter } = require('react-router-dom'), { default: RemoteConnections } = require('./RemoteConnections') as typeof import('./RemoteConnections');
let box: HTMLDivElement, root: Root, list: any[], refuse = '';
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 15)); }), button = (text: string) => [...box.querySelectorAll('button')].find(b => b.textContent === text || b.getAttribute('aria-label') === text) as HTMLButtonElement, click = async (text: string) => { act(() => button(text).click()); await flush(); };
const type = (label: string, v: string) => act(() => { const i = [...box.querySelectorAll('label')].find(l => l.textContent === label)!.querySelector('input')!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); });
beforeEach(async () => {
  list = []; refuse = ''; for (const f of [get, post, put, del, onSwitch]) (f as any).mockReset();
  get.mockImplementation(async u => ({ data: u.endsWith('/connections') ? list.map(c => ({ ...c })) : u.endsWith('/processes') ? [{}, {}] : { hostname: 'x', cpus: 2, cpu: 5, memory: { total: 100, used: 40, free: 60 }, uptime: 7200 } }));
  post.mockImplementation(async u => { if (u.endsWith('/connections')) { list = [{ id: 's1', name: 'الشغل', host: '10.0.0.1', port: 22, username: 'me', connected: false }]; return { data: { success: true, connectionId: 's1' } }; } if (refuse) throw { response: { data: { error: refuse } } }; list[0].connected = u.endsWith('/connect'); return { data: { success: true } }; });
  box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); act(() => root.render(<MemoryRouter><RemoteConnections activeServerId="s1" onSwitch={onSwitch} /></MemoryRouter>)); await flush();
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const fill = async () => { await click('سيرفر جديد'); type('الاسم', 'الشغل'); type('اسم المستخدم', 'me'); type('العنوان', ' 10.0.0.1 '); type('كلمة السر', 'hunter22'); await click('أضفه واتصل'); await flush(); };

test('one button adds a server and goes in; the password never leaves readable', async () => {
  await fill(); expect(post.mock.calls.map(c => c[0])).toEqual(['/api/remote/connections', '/api/remote/s1/connect']); expect(post.mock.calls[0][1]).toMatchObject({ host: '10.0.0.1', port: 22, username: 'me', password: 'sealed(8)' }); expect(JSON.stringify(post.mock.calls)).not.toContain('hunter22');
  expect(box.textContent).toContain('انحفظ، ودخلته.'); expect(box.textContent).toContain('40%'); expect(box.textContent).toContain('5%');
});
test('a refusal is told in the server’s words, and the server stays in the list', async () => { refuse = 'كلمة السر أو اسم المستخدم غلط.'; await fill(); expect(box.querySelector('[role=status]')!.textContent).toBe('انحفظ، بس ما قدرت أدخله: كلمة السر أو اسم المستخدم غلط.'); expect(button('اتصال')).toBeTruthy(); });
test('leaving the server that is shown goes back to this one', async () => { await fill(); await click('قطع الاتصال'); expect(onSwitch.mock.calls).toEqual([['local']]); });
