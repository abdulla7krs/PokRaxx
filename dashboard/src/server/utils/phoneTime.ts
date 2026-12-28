// @group PhoneTime : the phone's own clock. Ubuntu inside Termux runs on UTC, so "4 in the morning" there is noon in Kuala Lumpur.
import { execFile } from 'child_process';
let zone = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', asked = false;
const usable = (z: string) => { try { Intl.DateTimeFormat('en', { timeZone: z }); return !!z; } catch { return false; } };
export function phoneZone(): string {
  if (!asked) { asked = true; execFile('/system/bin/getprop', ['persist.sys.timezone'], { timeout: 5000 }, (e, out) => { const z = String(out || '').trim(); if (!e && usable(z)) zone = z; }); }
  return zone;
}
phoneZone();
// { day: '2026-12-23', minutes: 260 } = 4:20 in the morning
export function phoneNow(t = Date.now()): { day: string; minutes: number } {
  const p = Object.fromEntries(Intl.DateTimeFormat('en-GB', { timeZone: phoneZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}
// the next time the phone's clock shows hh:mm
export function nextAt(minutes: number, from = Date.now()): number { const n = phoneNow(from), wait = (minutes - n.minutes + 1440) % 1440 || 1440; return Math.floor(from / 60000) * 60000 + wait * 60000; }
