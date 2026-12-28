// What the drawn phone shows on its screen.
import { CREAM, FONT, NAME, TAU } from './make';
export const SW = 720, SH = 1630;
export type Two = { ar: string; en: string };
export interface GuideRow { t: Two; sub?: Two; toggle?: boolean }
export interface GuideStep { title: Two; rows: GuideRow[]; hit: number; taps?: number; say: Two }
export type Lang = 'ar' | 'en';
type C = CanvasRenderingContext2D;
const BODY = '"IBM Plex Sans Arabic", "Alexandria", sans-serif';
const clamp = (x: number) => Math.min(1, Math.max(0, x)), part = (t: number, from: number, long: number) => clamp((t - from) / long), ease = (x: number) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const box = (c: C, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const ground = (c: C, top = '#10312d', low = '#07110f') => { const g = c.createLinearGradient(0, 0, 0, SH); g.addColorStop(0, top); g.addColorStop(0.55, '#0a1d1a'); g.addColorStop(1, low); c.fillStyle = g; c.fillRect(0, 0, SW, SH); };
const bar = (c: C, lang: Lang) => { // the line at the top of every phone: clock, camera hole, battery
  c.fillStyle = '#000'; c.beginPath(); c.arc(SW / 2, 58, 17, 0, TAU); c.fill(); c.fillStyle = 'rgba(245,233,208,.82)'; c.font = `600 30px ${BODY}`; c.textBaseline = 'middle'; const rtl = lang === 'ar'; c.direction = 'ltr'; c.textAlign = rtl ? 'right' : 'left'; c.fillText('9:41', rtl ? SW - 58 : 58, 60);
  const x = rtl ? 58 : SW - 58 - 50; c.strokeStyle = 'rgba(245,233,208,.6)'; c.lineWidth = 3; c.beginPath(); c.roundRect(x, 48, 44, 24, 7); c.stroke(); box(c, x + 5, 53, 27, 14, 3, 'rgba(245,233,208,.82)');
};

export function logo(c: C, k: number, sub = '') { // the name comes up out of the dark
  ground(c, '#0f3a35'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'ltr'; const a = ease(k); c.globalAlpha = a; c.fillStyle = CREAM; c.font = `700 104px ${FONT}`; c.fillText(NAME, SW / 2, SH / 2 - 40 + (1 - a) * 26);
  c.globalAlpha = ease(k * 1.6 - 0.6); c.fillStyle = 'rgba(245,233,208,.62)'; c.direction = /[؀-ۿ]/.test(sub) ? 'rtl' : 'ltr'; c.font = `500 34px ${BODY}`; if (sub) c.fillText(sub, SW / 2, SH / 2 + 62); c.globalAlpha = 1;
}
export function found(c: C, k: number, name: string, line: string, lang: Lang) { // connected: the phone says its own name
  ground(c, '#134a42'); bar(c, lang); const a = ease(k); c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'ltr'; c.fillStyle = CREAM; let size = 76; c.font = `600 ${size}px ${FONT}`; const words = name.split(' '); let lines = [name];
  if (c.measureText(name).width > 600 && words.length > 1) { let best = 1, w = 1e9; for (let i = 1; i < words.length; i++) { const m = Math.max(c.measureText(words.slice(0, i).join(' ')).width, c.measureText(words.slice(i).join(' ')).width); if (m < w) { w = m; best = i; } } lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; }
  while (size > 40 && Math.max(...lines.map(l => c.measureText(l).width)) > 610) { size -= 4; c.font = `600 ${size}px ${FONT}`; }
  lines.forEach((l, i) => c.fillText(l, SW / 2, SH / 2 - 40 + (i - (lines.length - 1) / 2) * size * 1.25 + (1 - a) * 24)); c.direction = lang === 'ar' ? 'rtl' : 'ltr'; c.fillStyle = 'rgba(245,233,208,.66)'; c.font = `500 34px ${BODY}`; c.fillText(line, SW / 2, SH / 2 + 78 + (lines.length - 1) * 30); c.globalAlpha = 1;
}

const dot = (c: C, x: number, y: number, press: number, k: number) => { // the finger
  if (k <= 0) return; c.save(); c.globalAlpha = k; const r = 44 - press * 9; c.fillStyle = 'rgba(255,240,208,.3)'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.strokeStyle = 'rgba(255,240,208,.95)'; c.lineWidth = 5; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
  if (press > 0) { c.globalAlpha = k * (1 - press) * 0.8; c.beginPath(); c.arc(x, y, r + press * 54, 0, TAU); c.stroke(); } c.restore();
};
const flip = (c: C, x: number, y: number, on: number) => { const g = Math.round(58 + on * 20), track = `rgb(${Math.round(52 + on * 24)},${Math.round(g + on * 98)},${Math.round(62 + on * 78)})`; box(c, x, y - 25, 92, 50, 25, track); c.fillStyle = CREAM; c.beginPath(); c.arc(x + 25 + on * 42, y, 19, 0, TAU); c.fill(); };

export const GUIDE_LOOP = 4.6;
export function guide(c: C, s: GuideStep, time: number, lang: Lang, still = false) {
  const t = still ? 3.4 : time % GUIDE_LOOP, rtl = lang === 'ar', taps = s.taps || 1, row = 128, top = 292, side = 44; ground(c); bar(c, lang);
  const come = still ? 1 : ease(part(t, 0, 0.55)); c.save(); c.globalAlpha = come; c.translate((rtl ? -1 : 1) * (1 - come) * 70, 0); c.direction = rtl ? 'rtl' : 'ltr'; c.textAlign = rtl ? 'right' : 'left'; c.textBaseline = 'middle';
  const edge = rtl ? SW - side - 8 : side + 8; c.fillStyle = CREAM; let size = 54; c.font = `600 ${size}px ${FONT}`; while (size > 34 && c.measureText(s.title[lang]).width > SW - 2 * side - 16) { size -= 3; c.font = `600 ${size}px ${FONT}`; } c.fillText(s.title[lang], edge, 190);
  const first = 1.45, gap = taps > 1 ? 0.25 : 0, done = first + gap * (taps - 1) + 0.16, y0 = top + s.hit * (row + 14) + row / 2, target = s.rows[s.hit], isFlip = !!target.toggle, tx = isFlip ? (rtl ? side + 80 : SW - side - 80) : SW / 2 + (rtl ? 90 : -90);
  s.rows.forEach((r, i) => {
    const y = top + i * (row + 14), hit = i === s.hit, lit = hit ? ease(part(t, 0.75, 0.5)) : 0; box(c, side, y, SW - 2 * side, row, 30, `rgba(${Math.round(170 + lit * 75)},${Math.round(225 + lit * 8)},${Math.round(215 - lit * 7)},${(0.075 + lit * 0.09).toFixed(3)})`);
    if (lit) { c.strokeStyle = `rgba(245,226,184,${(lit * 0.75).toFixed(2)})`; c.lineWidth = 3; c.beginPath(); c.roundRect(side + 1.5, y + 1.5, SW - 2 * side - 3, row - 3, 29); c.stroke(); }
    const x = rtl ? SW - side - 34 : side + 34, room = SW - 2 * side - 68 - (r.toggle ? 116 : 34); c.fillStyle = `rgba(245,233,208,${hit ? 1 : 0.62})`; let f = 36; c.font = `500 ${f}px ${BODY}`; while (f > 24 && c.measureText(r.t[lang]).width > room) c.font = `500 ${--f}px ${BODY}`; c.fillText(r.t[lang], x, y + row / 2 - (r.sub ? 18 : 0));
    if (r.sub) { c.fillStyle = 'rgba(245,233,208,.45)'; let q = 27; c.font = `400 ${q}px ${BODY}`; while (q > 19 && c.measureText(r.sub[lang]).width > room) c.font = `400 ${--q}px ${BODY}`; c.fillText(r.sub[lang], x, y + row / 2 + 26); }
    if (r.toggle) flip(c, rtl ? side + 34 : SW - side - 126, y + row / 2, hit ? ease(part(t, done, 0.35)) : 0); else { c.strokeStyle = `rgba(245,233,208,${hit ? 0.7 : 0.3})`; c.lineWidth = 4; c.lineCap = 'round'; c.lineJoin = 'round'; const q = rtl ? side + 44 : SW - side - 44, w = rtl ? -9 : 9; c.beginPath(); c.moveTo(q - w / 2, y + row / 2 - 11); c.lineTo(q + w / 2, y + row / 2); c.lineTo(q - w / 2, y + row / 2 + 11); c.stroke(); }
  });
  c.restore(); const go = ease(part(t, 0.6, 0.7)), n = Math.max(0, Math.min(taps, Math.floor((t - first) / (gap || 9)) + 1)), since = t - first - Math.max(0, n - 1) * gap, press = t >= first ? clamp(since / (taps > 1 ? 0.22 : 0.5)) : 0, leave = 1 - part(t, done + 0.7, 0.4);
  if (!still) dot(c, SW / 2 + (tx - SW / 2) * go, 1330 + (y0 - 1330) * go, press < 1 ? press : 0, ease(part(t, 0.45, 0.35)) * leave);
  if (taps > 1 && (still || t >= first)) { // the phone counts along
    const left = still ? 0 : taps - n, a = still ? 1 : ease(part(t, first, 0.2)); c.globalAlpha = a; const word = left > 0 ? (rtl ? `باقي ${left}` : `${left} to go`) : (rtl ? 'صرت مطوّر' : 'You are now a developer'); c.font = `600 36px ${BODY}`; c.direction = rtl ? 'rtl' : 'ltr'; c.textAlign = 'center'; c.textBaseline = 'middle'; const w = c.measureText(word).width + 90; box(c, (SW - w) / 2, 1420, w, 84, 42, left > 0 ? 'rgba(245,233,208,.14)' : CREAM); c.fillStyle = left > 0 ? CREAM : '#0b2b27'; c.fillText(word, SW / 2, 1463); c.globalAlpha = 1;
  }
}

// the question the phone asks when a computer wants to talk to it for the first time
export function allow(c: C, time: number, lang: Lang, still = false) {
  const t = still ? 2.4 : time % 4.2, rtl = lang === 'ar'; ground(c, '#0c211e'); bar(c, lang); const a = still ? 1 : ease(part(t, 0.1, 0.5)); c.save(); c.globalAlpha = a; c.translate(0, (1 - a) * 60); c.direction = rtl ? 'rtl' : 'ltr'; c.textBaseline = 'middle'; c.textAlign = rtl ? 'right' : 'left';
  const x = 44, y = 560, w = SW - 88, h = 560; box(c, x, y, w, h, 46, '#1b3834'); const e = rtl ? x + w - 46 : x + 46; c.fillStyle = CREAM; c.font = `600 42px ${FONT}`; c.fillText(rtl ? 'السماح بتصحيح USB؟' : 'Allow USB debugging?', e, y + 82); c.fillStyle = 'rgba(245,233,208,.58)'; c.font = `400 30px ${BODY}`; c.fillText(rtl ? 'بصمة مفتاح هذا الكمبيوتر:' : "This computer's key fingerprint:", e, y + 158); c.direction = 'ltr'; c.textAlign = rtl ? 'right' : 'left'; c.font = '400 28px monospace'; c.fillText('C1:5E:44:9A:…:7F:02', e, y + 206); c.direction = rtl ? 'rtl' : 'ltr';
  const tick = ease(part(t, 1.35, 0.25)), bx = rtl ? x + w - 46 - 44 : x + 46, by = y + 274; c.lineWidth = 4; c.strokeStyle = 'rgba(245,233,208,.6)'; c.beginPath(); c.roundRect(bx, by, 44, 44, 11); c.stroke(); if (tick) { c.globalAlpha = a * tick; box(c, bx, by, 44, 44, 11, CREAM); c.strokeStyle = '#0b2b27'; c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(bx + 11, by + 23); c.lineTo(bx + 19, by + 31); c.lineTo(bx + 33, by + 14); c.stroke(); c.globalAlpha = a; }
  c.fillStyle = CREAM; c.font = `500 31px ${BODY}`; c.fillText(rtl ? 'السماح دائماً من هذا الكمبيوتر' : 'Always allow from this computer', rtl ? bx - 24 : bx + 68, by + 23);
  const ok = rtl ? x + 46 : x + w - 46 - 190, oy = y + h - 134, hot = ease(part(t, 2.35, 0.25)); box(c, ok, oy, 190, 86, 43, hot ? CREAM : 'rgba(245,233,208,.16)'); c.fillStyle = hot > 0.5 ? '#0b2b27' : CREAM; c.textAlign = 'center'; c.font = `600 36px ${BODY}`; c.fillText(rtl ? 'سماح' : 'Allow', ok + 95, oy + 45); c.fillStyle = 'rgba(245,233,208,.6)'; c.font = `500 34px ${BODY}`; c.fillText(rtl ? 'إلغاء' : 'Cancel', rtl ? ok + 290 : ok - 110, oy + 45); c.restore();
  if (still) return; const g1 = ease(part(t, 0.6, 0.6)), g2 = ease(part(t, 1.65, 0.55)), p1 = [bx + 22, by + 22], p2 = [ok + 95, oy + 43], X = (SW / 2 + (p1[0] - SW / 2) * g1) * (1 - g2) + p2[0] * g2, Y = (1330 + (p1[1] - 1330) * g1) * (1 - g2) + p2[1] * g2, q = t < 1.65 ? part(t, 1.3, 0.35) : part(t, 2.3, 0.5); dot(c, X, Y, q < 1 ? q : 0, ease(part(t, 0.5, 0.3)) * (1 - part(t, 3.1, 0.4)));
}

// what really runs on the phone right now, when its picture cannot be shown
export function words(c: C, lines: string[], title: string) {
  ground(c, '#0b2421'); c.fillStyle = '#000'; c.beginPath(); c.arc(SW / 2, 58, 17, 0, TAU); c.fill(); c.textBaseline = 'alphabetic'; c.direction = 'ltr'; c.textAlign = 'left'; c.fillStyle = CREAM; c.font = `700 58px ${FONT}`; c.fillText(NAME, 52, 190); c.fillStyle = 'rgba(245,233,208,.5)'; c.font = `400 30px ${BODY}`; c.direction = /[؀-ۿ]/.test(title) ? 'rtl' : 'ltr'; c.fillText(title, 52, 244); c.direction = 'ltr';
  c.font = '400 25px "JetBrains Mono", Consolas, monospace'; const max = Math.floor((SW - 104) / c.measureText('M').width), all: [string, boolean][] = []; for (const l of lines.slice(-60)) { const s = l.replace(/\t/g, '  '); for (let i = 0; i < Math.max(1, s.length); i += max) all.push([s.slice(i, i + max), i === 0]); }
  const rows = Math.floor((SH - 380) / 37), show = all.slice(-rows); show.forEach(([l], i) => { c.fillStyle = `rgba(214,240,232,${(0.32 + 0.6 * ((i + 1) / show.length)).toFixed(2)})`; c.fillText(l, 52, 318 + i * 37); });
}

export type Shelf = 'ok' | 'off' | 'bad';
// the finished server: a rack, one shelf for every program that really runs
export function rack(c: C, shelves: Shelf[], k: number, line: string, lang: Lang) {
  const light = { ok: '#5fe3a8', off: '#4d5f60', bad: '#ff7a70' }; ground(c, '#114841'); bar(c, lang); c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'ltr'; c.fillStyle = CREAM; c.font = `700 92px ${FONT}`; c.fillText(NAME, SW / 2, 270); c.direction = lang === 'ar' ? 'rtl' : 'ltr'; c.fillStyle = 'rgba(245,233,208,.62)'; c.font = `500 33px ${BODY}`; if (line) c.fillText(line, SW / 2, 362);
  const n = Math.max(shelves.length, 8), gap = 18, y0 = 440, each = Math.min(118, (SH - y0 - 90 - gap * (n - 1)) / n);
  for (let i = 0; i < n; i++) {
    const a = ease(part(k * (n + 3), i, 3)), y = y0 + i * (each + gap) + (1 - a) * 30, s = shelves[i], q = Math.min(1, each / 100); c.globalAlpha = a; box(c, 58, y, SW - 116, each, 22 * q, s ? 'rgba(170,225,215,.14)' : 'rgba(170,225,215,.045)'); if (!s) continue; c.strokeStyle = 'rgba(200,240,232,.16)'; c.lineWidth = 2; c.beginPath(); c.roundRect(59, y + 1, SW - 118, each - 2, 22 * q); c.stroke();
    c.save(); c.fillStyle = light[s]; if (s !== 'off') { c.shadowColor = light[s]; c.shadowBlur = 42 * q; } c.beginPath(); c.arc(106, y + each / 2, 13 * q, 0, TAU); c.fill(); c.fill(); c.restore(); c.fillStyle = 'rgba(200,240,232,.3)'; for (let j = 0; j < 9; j++) c.fillRect(SW - 234 + j * 16, y + each * 0.28, 7, each * 0.44); c.fillStyle = 'rgba(200,240,232,.2)'; c.fillRect(146, y + each / 2 - 4, 124, 8);
  }
  c.globalAlpha = 1;
}

// a fingerprint, line by line. on 0..1: how much of it is saved; while it waits, one line after the other wakes up and rests again
const WHORL: [number, number, number][] = []; // radius, from, to (in turns, 0 = down, clockwise)
[[0.16, 0.8], [0.05, 0.71], [0.24, 0.95], [0.03, 0.9], [0.13, 0.98], [0.06, 0.8], [0.2, 0.94], [0.09, 0.88], [0.23, 0.78]].forEach(([a, b], i) => WHORL.push([22 + i * 25, a, b]));
export function finger(c: C, time: number, on: number, lang: Lang) {
  ground(c, '#124740'); bar(c, lang); const x = SW / 2, y = 760; c.lineCap = 'round'; c.lineWidth = 13; WHORL.forEach(([r, a, b], i) => {
    const line = (from: number, to: number, alpha: number) => { if (to <= from) return; c.strokeStyle = `rgba(245,226,184,${alpha.toFixed(3)})`; c.beginPath(); const n = 56; for (let k = 0; k <= n; k++) { const t = from + ((to - from) * k) / n, g = t * TAU, s = Math.sin(g), o = Math.cos(g), tall = o > 0 ? 1.42 : 1.1; const px = x - s * r * (o > 0 ? 1 - 0.13 * o * o : 1) + 5 * Math.sin(i * 1.7), py = y + o * r * tall - 20; if (k) c.lineTo(px, py); else c.moveTo(px, py); } c.stroke(); };
    line(a, b, 0.15); if (on >= 1) { const k = ease(part(time % 1e6, i * 0.09, 0.8)); line(a, a + (b - a) * Math.max(k, 0.001), 1); } else { const q = (time * 0.32 + 1 - i / 9) % 1, k = Math.max(0, Math.sin(q * Math.PI)) ** 3; line(a, b, 0.62 * k); }
  });
}
