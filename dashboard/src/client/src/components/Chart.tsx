import React, { useEffect, useMemo, useRef, useState } from 'react';
import { L, LOCALE } from '../L';

// @group Chart : one line over time, drawn at the real width, so the writing stays sharp. Touch it or point at it to read a moment.
// Time runs from left (earlier) to right (now), as on every chart, also in Arabic.
export interface Point { x: number; y: number | null }
export const clock = (t: number) => new Date(t).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0'); // never "9:32" on one line and "م" on the next
// over more than a day and a half the hour alone would not say which day is meant
export const moment = (t: number, span: number) => (span > 36 * 36e5 ? new Date(t).toLocaleDateString(LOCALE, { weekday: 'long' }) : clock(t));
// round numbers at the side, 0 10 20 30 and not 0 9 18 27; an end that was given stays where it is
export function levelsOf(lo: number, hi: number, keepLo = false, keepHi = false) {
  const raw = (hi - lo) / 3 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw * 0.999) as number;
  const a = keepLo ? lo : Math.floor(lo / step + 1e-9) * step, b = keepHi ? hi : Math.ceil(hi / step - 1e-9) * step, levels: number[] = [], digits = [0, 1, 2, 3].find(d => Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-9) ?? 3;
  for (let i = Math.ceil(a / step - 1e-9); i * step <= b + step * 1e-6; i++) levels.push(i * step + 0);
  return { lo: a, hi: b, levels, digits };
}
interface Props { points: Point[]; unit?: string; warn?: number; crit?: number; min?: number; max?: number; digits?: number; height?: number; label: string; gap?: number; empty?: string; title?: string }

const Chart: React.FC<Props> = ({ points, unit = '', warn, crit, min, max, digits = 0, height = 220, label, gap: hole, empty, title }) => {
  const box = useRef<HTMLDivElement>(null), [W, setW] = useState(600), [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current; if (!el) return; const measure = () => setW(Math.max(260, el.clientWidth)); measure();
    if (typeof ResizeObserver === 'undefined') return; const o = new ResizeObserver(measure); o.observe(el); return () => o.disconnect();
  }, []);
  const v = useMemo(() => points.filter((p): p is { x: number; y: number } => p.y != null && Number.isFinite(p.y)), [points]);
  if (v.length < 2 || v[v.length - 1].x <= v[0].x) return <div ref={box} className="min-w-0 w-full flex items-center justify-center text-center text-sm text-subtle" style={{ height }}>{empty ?? L('Not enough readings yet. One is added every minute.')}</div>;

  const H = height, left = 40, right = 10, top = 12, foot = 26, x0 = v[0].x, x1 = v[v.length - 1].x, ys = v.map(p => p.y);
  const low = min ?? Math.min(...ys), high = Math.max(max ?? Math.max(...ys), low + (max == null ? 1 : 0)), { lo, hi, levels, digits: d } = levelsOf(low, high, min != null, max != null);
  const X = (x: number) => left + (W - left - right) * (x - x0) / ((x1 - x0) || 1), Y = (y: number) => top + (H - top - foot) * (1 - (y - lo) / ((hi - lo) || 1));
  // a gap (half an hour, unless said otherwise) is a gap: it was off, and no line is drawn through it
  const span = x1 - x0, gap = hole ?? Math.max(30 * 60e3, 6 * span / v.length), line = v.map((p, i) => `${i && p.x - v[i - 1].x < gap ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('');
  const marks = Math.max(2, Math.min(6, Math.floor(W / 130))), times = Array.from({ length: marks }, (_, i) => x0 + (x1 - x0) * i / (marks - 1));
  const near = at == null ? null : v.reduce((b, p) => (Math.abs(X(p.x) - at) < Math.abs(X(b.x) - at) ? p : b)), shown = near ?? v[v.length - 1];
  const text = (n: number) => `${n.toFixed(digits)}${unit}`, tone = crit != null && shown.y >= crit ? 'text-bad' : warn != null && shown.y >= warn ? 'text-warn' : 'text-ink';
  const move = (e: React.PointerEvent<SVGSVGElement>) => setAt(e.clientX - e.currentTarget.getBoundingClientRect().left);
  const limit = (y: number | undefined, c: string) => (y != null && y > lo && y < hi ? <line x1={left} x2={W - right} y1={Y(y)} y2={Y(y)} className={c} strokeDasharray="5 5" strokeWidth={1.5} /> : null);
  return (
    <div ref={box} className="min-w-0 w-full overflow-hidden">
      <p className="flex items-baseline gap-2 mb-1">{title && <span className="text-sm font-semibold text-muted">{title}</span>}<bdi className={`fig text-2xl ${tone}`} dir={/[\u0600-\u06ff]/.test(unit) ? undefined : 'ltr'}>{text(shown.y)}</bdi><span className="text-xs text-subtle">{near ? (span > 36 * 36e5 ? `${moment(near.x, span)} ${clock(near.x)}` : clock(near.x)) : L('now')}</span></p>
      <svg width={W} height={H} role="img" aria-label={`${label}: ${text(v[v.length - 1].y)}`} className="block touch-pan-y select-none" style={{ direction: 'ltr' }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
        {levels.map(l => <g key={l}><line x1={left} x2={W - right} y1={Y(l)} y2={Y(l)} className="stroke-line" /><text x={left - 8} y={Y(l) + 4} textAnchor="end" className="fill-subtle text-[11px] tabular-nums">{l.toFixed(d)}</text></g>)}
        {times.map((t, i) => <text key={t} x={X(t)} y={H - 7} textAnchor={i === 0 ? 'start' : i === times.length - 1 ? 'end' : 'middle'} className="fill-subtle text-[11px]">{moment(t, span)}</text>)}
        {limit(warn, 'stroke-warn')}{limit(crit, 'stroke-bad')}
        <path d={line} fill="none" className="stroke-accent" strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
        {near && <><line x1={X(near.x)} x2={X(near.x)} y1={top} y2={H - foot} className="stroke-line-strong" /><circle cx={X(near.x)} cy={Y(near.y)} r={5} className="fill-accent stroke-surface" strokeWidth={2} /></>}
      </svg>
    </div>
  );
};
export default Chart;
