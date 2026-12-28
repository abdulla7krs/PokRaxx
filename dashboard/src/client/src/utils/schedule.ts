// @group Schedule : when a job runs, as the owner picks it <-> the five fields it is saved as
export type Plan =
  | { kind: 'minutes'; every: number } | { kind: 'hours'; every: number; minute: number } | { kind: 'day'; time: string }
  | { kind: 'week'; days: number[]; time: string } | { kind: 'month'; day: number; time: string } | { kind: 'own'; text: string };
const hm = (time: string) => { const [h, m] = time.split(':').map(Number); return `${m || 0} ${h || 0}`; }, clock = (h: string, m: string) => `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;

export function toCron(p: Plan): string {
  switch (p.kind) {
    case 'minutes': return p.every > 1 ? `*/${p.every} * * * *` : '* * * * *';
    case 'hours': return p.every > 1 ? `${p.minute} */${p.every} * * *` : `${p.minute} * * * *`;
    case 'day': return `${hm(p.time)} * * *`;
    case 'week': return `${hm(p.time)} * * ${[...p.days].sort().join(',') || '*'}`;
    case 'month': return `${hm(p.time)} ${p.day} * *`;
    default: return p.text.trim();
  }
}
export function fromCron(text: string): Plan {
  const own: Plan = { kind: 'own', text }, p = text.trim().split(/\s+/); if (p.length !== 5) return own;
  const [m, h, D, M, d] = p, num = (x: string) => /^\d+$/.test(x), every = (x: string) => (x === '*' ? 1 : +((x.match(/^\*\/(\d+)$/) || [])[1] || 0));
  if (M !== '*') return own;
  if (D === '*' && d === '*') {
    if (h === '*' && every(m)) return { kind: 'minutes', every: every(m) };
    if (num(m) && every(h)) return { kind: 'hours', every: every(h), minute: +m };
    if (num(m) && num(h)) return { kind: 'day', time: clock(h, m) };
  }
  if (!num(m) || !num(h)) return own;
  if (D === '*' && (d === '1-5' || /^\d(,\d)*$/.test(d))) return { kind: 'week', days: d === '1-5' ? [1, 2, 3, 4, 5] : [...new Set(d.split(',').map(x => +x % 7))].sort(), time: clock(h, m) };
  if (d === '*' && num(D)) return { kind: 'month', day: +D, time: clock(h, m) };
  return own;
}
