import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TextDecoder, TextEncoder } from 'util';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';

Object.assign(globalThis, { TextEncoder, TextDecoder, IS_REACT_ACT_ENVIRONMENT: true });
jest.doMock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k.split('.').pop() }) }));
const { MemoryRouter, useLocation } = require('react-router-dom');
const { default: CommandPalette } = require('./CommandPalette') as typeof import('./CommandPalette');
const Where = () => <output>{useLocation().pathname}</output>, p = (pm_id: number, name: string, status = 'online', more: any = {}): any => ({ pm_id, name, pid: 1, pm2_env: { status }, ...more });
let box: HTMLDivElement, root: Root; const onAction = jest.fn<void, [number, string]>();
const show = (processes: any[], more: any = {}) => act(() => root.render(<MemoryRouter><CommandPalette processes={processes} onProcessAction={onAction as any} {...more} /><Where /></MemoryRouter>));
const field = () => document.querySelector('[role=combobox]') as HTMLInputElement, options = () => [...document.querySelectorAll('[role=option]')] as HTMLButtonElement[], where = () => box.querySelector('output')!.textContent;
const key = (k: string, more: any = {}, on: EventTarget = field() ?? document.body) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }); act(() => { on.dispatchEvent(e); }); return e; };
const type = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), v); field().dispatchEvent(new Event('input', { bubbles: true })); });
beforeEach(() => { onAction.mockReset(); box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); }); afterEach(() => { act(() => root.unmount()); box.remove(); });

test.each([['Ctrl+K', { ctrlKey: true }], ['Cmd+K', { metaKey: true }], ['the K key of an Arabic keyboard', { ctrlKey: true, code: 'KeyK' }]])('%s opens it instead of the browser’s own search, and closes it again', (name, more) => {
  show([]); expect(field()).toBeNull(); expect(key(name.includes('Arabic') ? 'ن' : 'k', more).defaultPrevented).toBe(true); expect(field()).not.toBeNull(); key('k', { ...more, repeat: true }); expect(field()).not.toBeNull(); key('k', more); expect(field()).toBeNull();
});
test('a page: type, Enter, there', () => { show([]); key('k', { ctrlKey: true }); type('metrics'); expect(options()).toHaveLength(1); key('Enter'); expect(where()).toBe('/metrics'); expect(field()).toBeNull(); });
test('nothing found: Enter goes nowhere', () => { show([p(0, 'a')]); key('k', { ctrlKey: true }); type('zzzz'); expect(options()).toHaveLength(0); key('Enter'); expect(where()).toBe('/'); expect(document.body.textContent).toContain('noResults'); });
test('a program: found by name or number, then what can be done with it', () => {
  show([p(0, 'api'), p(3, 'bot', 'stopped')]); key('k', { ctrlKey: true }); type('#0'); expect(options().map(o => o.querySelector('bdi')!.textContent)).toEqual(['api']); key('Enter'); expect(options().map(o => o.textContent)).toEqual(['openPage', 'viewLogs', 'restart', 'stop']);
  key('ArrowUp'); expect(options()[3].getAttribute('aria-selected')).toBe('true'); key('Enter'); expect(onAction.mock.calls).toEqual([[0, 'stop']]);
  key('k', { ctrlKey: true }); type('bot'); key('Enter'); expect(options().map(o => o.textContent)).toEqual(['openPage', 'viewLogs', 'start']); act(() => options()[0].click()); expect(where()).toBe('/process/3');
});
test('a project opens its own page', () => { show([p(1, 'shop', 'online', { project: 'shop' })]); key('k', { ctrlKey: true }); type('shop'); key('Enter'); key('Enter'); expect(where()).toBe('/projects/shop'); });
test('a program that went away, or another one with its number, does not get its orders', () => {
  show([p(1, 'old')]); key('k', { ctrlKey: true }); type('old'); key('Enter'); expect(options()).toHaveLength(4); show([p(1, 'new')]); expect(document.body.textContent).toContain('processUnavailable'); key('Enter'); expect(onAction).not.toHaveBeenCalled();
  show([p(1, 'new')], { serverId: 'far' }); expect(field()).toBeNull();
});
