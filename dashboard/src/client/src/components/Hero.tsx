import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { SystemMetricsData } from '../types/pm2';
import { SystemInfo } from '../types/remote';
import { L, duration, size } from '../L';
import { clock } from './Chart';

// @group Hero : the answer to "is everything all right?", readable from across the room. The whole panel takes the colour of the answer.
// Under it the phone's own line of the last 24 hours, measured, not decoration.
export type Mood = 'ok' | 'warn' | 'bad';
interface Day { points: [number, number][]; top: { t: number; v: number } | null; of: 'battery' | 'cpu' }

// asks again and again, but only while somebody looks at the page
export function useLook(what: () => Promise<void>, every: number, on = true) {
  useEffect(() => {
    if (!on) return; let off = false, timer: any;
    const look = async () => { clearTimeout(timer); if (!document.hidden) try { await what(); } catch { /* the top bar says when the server is away */ } if (!off) timer = setTimeout(look, every); };
    const back = () => { if (!document.hidden) void look(); };
    void look(); document.addEventListener('visibilitychange', back);
    return () => { off = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, [every, on]); // eslint-disable-line react-hooks/exhaustive-deps
}

const Line: React.FC<{ day: Day; mood: Mood }> = ({ day, mood }) => {
  const v = day.points; if (v.length < 4) return null;
  const W = 1000, H = 100, x0 = v[0][0], x1 = v[v.length - 1][0], ys = v.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(hi - lo, 4);
  const X = (x: number) => W * (x - x0) / ((x1 - x0) || 1), Y = (y: number) => 88 - 70 * (y - lo) / span;
  const d = v.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" className="block w-full h-14 sm:h-20" style={{ direction: 'ltr' }}>
      <path d={`${d}L${W} ${H}L0 ${H}Z`} fill={`rgb(var(--hero-${mood}-line) / 0.16)`} />
      <path d={d} fill="none" stroke={`rgb(var(--hero-${mood}-line))`} strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

const Hero: React.FC<{ mood: Mood; title: string; metrics: SystemMetricsData; server?: string; cut?: string }> = ({ mood, title, metrics: mine, server, cut }) => {
  const phone = !server, [now, setNow] = useState<any>(null), [day, setDay] = useState<Day | null>(null), [other, setOther] = useState<{ of: string; info: SystemInfo } | null>(null);
  // another server: its own numbers, never the phone's
  useLook(async () => { const of = server!; setOther({ of, info: (await axios.get(`/api/remote/${encodeURIComponent(of)}/system-info`, { timeout: 20000 })).data }); }, 5000, !!server);
  const info = server && other?.of === server ? other.info : null, metrics: Partial<SystemMetricsData> = server ? info ?? {} : mine;
  useLook(async () => { setNow((await axios.get('/api/phone-health/live', { timeout: 8000 })).data?.now ?? null); }, 5000, phone);
  useLook(async () => { const d = (await axios.get('/api/phone-health/day', { timeout: 15000 })).data; if (Array.isArray(d?.points)) setDay(d); }, 5 * 60000, phone);
  const mem = metrics.memory?.total ? Math.round(100 * metrics.memory.used / metrics.memory.total) : null, cpu = server ? info?.cpu ?? null : (metrics as any).appsCpu ?? (metrics.loadAvg?.[0] ?? 0) * 100;
  const n = phone ? now : null, unplugged = n && (n.plugged === 'UNPLUGGED' || n.charging === 'DISCHARGING'), temp = n?.battTemp ?? n?.cpuTemp;
  const figures: { label: string; value: string; note?: string; loud?: boolean }[] = [
    ...(temp != null ? [{ label: L('Temperature'), value: `${Math.round(temp)}°`, loud: n.battTemp != null && temp >= 45 }] : []),
    ...(n?.battPct != null ? [{ label: unplugged ? L('Battery, unplugged') : L('Battery'), value: `${n.battPct}%`, loud: unplugged }] : []),
    { label: L('RAM'), value: mem == null ? '—' : `${mem}%`, loud: mem != null && mem >= 90 },
    { label: L('CPU'), value: cpu == null ? '—' : `${Math.round(cpu)}%` },
    ...(n?.disk ? [{ label: L('Free storage'), value: size(n.disk.free, 0) }] : []),
  ];
  const body = (
    <dl className="grid grid-cols-4 lg:flex lg:gap-9 gap-y-3 m-0">
      {figures.slice(0, 5).map((f, i) => (
        <div key={f.label} className={i === 4 ? 'hidden lg:block' : ''}>
          <dd className={`m-0 font-head font-bold text-[1.375rem] sm:text-[1.75rem] leading-tight tabular-nums ${f.loud ? 'underline decoration-[3px] underline-offset-4' : ''}`}><bdi>{f.value}</bdi></dd>
          <dt className="text-xs sm:text-sm mt-0.5" style={{ color: `rgb(var(--hero-${mood}-sub))` }}>{f.label}</dt>
        </div>
      ))}
    </dl>
  );
  return (
    <section className="rounded-xl overflow-hidden" style={{ background: `rgb(var(--hero-${mood}))`, color: `rgb(var(--hero-${mood}-ink))` }}>
      <div className="px-4 sm:px-7 pt-5 sm:pt-7 pb-3 flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.75rem] sm:text-[2.25rem] leading-[1.35] text-inherit m-0 [text-wrap:balance]">{title}</h1>
          <p className="m-0 mt-1 text-sm sm:text-base" style={{ color: `rgb(var(--hero-${mood}-sub))` }}>{cut || (metrics.uptime ? L('The server has been up for {0}', duration(metrics.uptime)) : L('One moment…'))}</p>
        </div>
        {cut ? null : phone ? <Link to="/phone-health" aria-label={L('Phone health')} className="block no-underline text-inherit rounded focus-visible:outline-current">{body}</Link> : body}
      </div>
      {phone && !cut && day && day.points.length > 3 && <>
        <p className="m-0 px-4 sm:px-7 text-xs flex flex-wrap justify-between gap-x-4" style={{ color: `rgb(var(--hero-${mood}-sub))` }}>
          <span>{day.of === 'battery' ? L('Battery temperature, last 24 hours') : L('Processor temperature, last 24 hours')}</span>
          {day.top && <span>{L('Hottest {0}° at {1}', Math.round(day.top.v), clock(day.top.t))}</span>}
        </p>
        <Line day={day} mood={mood} />
      </>}
    </section>
  );
};
export default Hero;
