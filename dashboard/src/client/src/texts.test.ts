import fs from 'fs';
import path from 'path';
import { expect, test } from '@jest/globals';
import ar from './locales/ar/translation.json';
import palette from './locales/ar/command-palette.json';
import literals from './locales/ar/literals.json';

// Every text the code asks for has its Arabic. Without this, somebody reads "actions.stop" on a button.
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(dir, e.name)] : []));
const code = files(__dirname).filter(f => !f.endsWith('L.ts')).map(f => fs.readFileSync(f, 'utf8')).join('\n');
const flat = (d: any, p = ''): string[] => Object.entries(d).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${p}${k}.`) : [p + k]));
const have = new Set([...flat(ar), ...flat(palette, 'commandPalette.')]);
const families: Record<string, string[]> = { // keys that are put together while running
  actions: ['start', 'restart', 'stop'], 'logAnalysis.status': ['running', 'completed', 'failed', 'cancelled', 'interrupted'], 'logAnalysis.setup': ['ollama', 'claude', 'codex', 'cursor', 'copilot'],
};

test('every key has an Arabic text', () => {
  const asked = [...code.matchAll(/\bt\(\s*'([\w.-]+)'/g)].map(m => m[1]).concat(Object.entries(families).flatMap(([f, l]) => l.map(x => `${f}.${x}`)));
  expect(asked.length).toBeGreaterThan(60); expect(asked.filter(k => !have.has(k))).toEqual([]);
});
test('every sentence written directly in the code has an Arabic text', () => {
  const said = [...code.matchAll(/\bL\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)].map(m => (m[1] ?? m[2]).replace(/\\(.)/g, '$1'));
  expect(said.length).toBeGreaterThan(60); expect([...new Set(said)].filter(s => /[a-z]{2}/i.test(s) && !(s in literals))).toEqual([]);
});
