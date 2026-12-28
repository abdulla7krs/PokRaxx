import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import {
  accentHex,
  getThemePreference,
  isDarkTheme,
  normalizeAccentColor,
  normalizeThemePreference,
} from '../../src/client/src/utils/theme';

// @group UnitTests : Stored theme preference normalization
assert.equal(normalizeThemePreference('light'), 'light');
assert.equal(normalizeThemePreference('dark'), 'dark');
assert.equal(normalizeThemePreference(null), 'dark');
assert.equal(normalizeThemePreference('unexpected'), 'dark');

// @group UnitTests : Theme boolean conversion
assert.equal(isDarkTheme('dark'), true);
assert.equal(isDarkTheme('light'), false);
assert.equal(getThemePreference(true), 'dark');
assert.equal(getThemePreference(false), 'light');

// @group UnitTests : Accent color preference normalization
assert.equal(normalizeAccentColor('blue'), 'blue');
assert.equal(normalizeAccentColor('purple'), 'purple');
assert.equal(normalizeAccentColor('green'), 'green');
assert.equal(normalizeAccentColor('orange'), 'orange');
assert.equal(normalizeAccentColor(null), 'blue');
assert.equal(normalizeAccentColor('unexpected'), 'blue');

// @group UnitTests : every colour of the style sheet can be read on every ground it stands on, in both looks
const css = fs.readFileSync(path.join(__dirname, '../../src/client/src/index.css'), 'utf8');
const colours = (from: number): Record<string, number[]> => Object.fromEntries([...css.slice(from, css.indexOf('}', from)).matchAll(/--([a-z-]+): (\d+ \d+ \d+)/g)].map(m => [m[1], m[2].split(' ').map(Number)]));
const looks = { dark: colours(css.indexOf(':root {')), light: colours(css.indexOf('html[data-theme="light"] {')) };
const luminance = (rgb: number[]): number => { const c = rgb.map(v => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722; };
const contrast = (a: number[], b: number[]) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (a: number[], b: number[], part: number) => a.map((v, i) => v * part + b[i] * (1 - part));
const wrong: string[] = [], check = (name: string, a: number[], b: number[], least: number) => { const c = contrast(a, b); if (c < least) wrong.push(`${name}: ${c.toFixed(2)} < ${least}`); };
for (const look of ['dark', 'light'] as const) {
  const c = looks[look], accents = (['blue', 'purple', 'green', 'orange'] as const).map(a => [a, accentHex(a, look).slice(1).match(/.{2}/g)!.map(x => parseInt(x, 16))] as const);
  assert.ok(Object.keys(c).length > 30, `${look}: colours not found`);
  for (const ground of ['c-page', 'c-side', 'c-surface', 'c-inset', 'c-raise']) {
    for (const text of ['c-ink', 'c-muted', 'c-subtle']) check(`${look} ${text} on ${ground}`, c[text], c[ground], 4.5);
    check(`${look} c-faint on ${ground}`, c['c-faint'], c[ground], 3);
    for (const text of ['c-ok', 'c-warn', 'c-bad', 'c-info', 'c-violet']) check(`${look} ${text} on ${ground}`, c[text], c[ground], 4.5);
    for (const [name, rgb] of accents) check(`${look} accent ${name} on ${ground}`, rgb, c[ground], 4.5);
  }
  for (const tone of ['c-ok', 'c-warn', 'c-bad', 'c-info']) check(`${look} chip ${tone}`, c[tone], over(c[tone], c['c-surface'], 0.15), 4.5);
  for (const [name, rgb] of accents) check(`${look} chosen page ${name}`, rgb, over(rgb, c['c-side'], 0.15), 4.5);
  check(`${look} main button`, c['c-act-ink'], c['c-act'], 7); check(`${look} main button, pointed at`, c['c-act-ink'], c['c-act-hover'], 7);
  for (const mood of ['ok', 'warn', 'bad']) { check(`${look} panel ${mood}`, c[`hero-${mood}-ink`], c[`hero-${mood}`], 7); check(`${look} panel ${mood}, small`, c[`hero-${mood}-sub`], c[`hero-${mood}`], 4.5); check(`${look} panel ${mood}, line`, c[`hero-${mood}-line`], c[`hero-${mood}`], 3); }
}
assert.deepEqual(wrong, []);
