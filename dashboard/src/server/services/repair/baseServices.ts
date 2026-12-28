// @group BaseServices : restart what the server itself runs on, one thing after the other, without taking the public sites down.
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import { spawn, ChildProcess } from 'child_process';
import { findTunnel, tunnelRoutes, tunnelStatus } from '../tunnelRoutes';
import { cleanEnv } from '../../utils/clean-env';
import { pm2Find, pm2Restart } from '../../utils/pm2Control';
import { allProcs, treeOf, wait } from '../../utils/procTree';
import { systemLabel } from '../../utils/systemPrograms';

export interface ServiceOutcome { name: string; label: string; ok: boolean; downMs: number; note?: string }
const until = async (ok: () => Promise<boolean>, ms: number, step = 300): Promise<number | null> => { const end = Date.now() + ms; for (;;) { if (await ok()) return Date.now(); if (Date.now() > end) return null; await wait(step); } };
const stayedUp = async (id: number, ms: number) => { const a = await pm2Find(id); await wait(ms); const b = await pm2Find(id); return !!b && b.pm2_env?.status === 'online' && b.pid === a?.pid; };

// a helper without an address: up and still up a moment later
export async function restartHelper(p: any): Promise<ServiceOutcome> {
  const t = Date.now(), out = { name: p.name, label: systemLabel(p.name).label };
  await pm2Restart(p.pm_id); const downMs = Date.now() - t;
  return { ...out, ok: await stayedUp(p.pm_id, 2000), downMs };
}

// ---------- the tunnel ----------
const freePort = () => new Promise<number>((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
// the command line of the tunnel that runs now; a second one with the same command joins the same tunnel, and Cloudflare sends
// visitors to whichever is connected. (Any number of connections to one tunnel is allowed.)
async function tunnelCommand(p: any): Promise<string[] | null> {
  const all = treeOf(await allProcs(), [p.pid]);
  for (const x of all) {
    let argv: string[] = []; try { argv = fs.readFileSync(`/proc/${x.pid}/cmdline`, 'utf8').split('\0').slice(0, -1); } catch { continue; }
    const m = argv.indexOf('--metrics'); if (m > 0) argv.splice(m, 2); // its own status page cannot be used twice
    const at = argv.indexOf('tunnel'); if (at < 1 || !argv.includes('run')) continue;
    return [...argv.slice(0, at + 1), '--metrics', '127.0.0.1:0', ...argv.slice(at + 1)];
  }
  return null;
}
let second: ChildProcess | null = null; // the temporary tunnel, while there is one
export const secondTunnelRuns = () => !!second && second.exitCode === null && second.signalCode === null;
async function endSecond(): Promise<void> {
  const c = second; if (!c || !secondTunnelRuns()) { second = null; return; }
  c.kill('SIGTERM'); // it says goodbye to Cloudflare first and finishes what it is sending
  for (let i = 0; i < 400 && secondTunnelRuns(); i++) await wait(100);
  if (secondTunnelRuns()) c.kill('SIGKILL'); second = null;
}
export async function restartTunnel(p: any): Promise<ServiceOutcome> {
  const out = { name: p.name, label: systemLabel(p.name).label }, now = await findTunnel();
  const plain = async (t: number): Promise<ServiceOutcome> => {
    for (let i = 0; i < 2; i++) { await pm2Restart(p.pm_id); const back = await until(async () => ((await findTunnel())?.ready || 0) > 0, 60000, 500); if (back) return { ...out, ok: true, downMs: back - t }; }
    return { ...out, ok: false, downMs: Date.now() - t, note: 'ما قدر يتصل بـ Cloudflare' };
  };
  if (!now) return (await stayedUp(p.pm_id, 1000)) ? { ...out, ok: true, downMs: 0, note: 'شغّال، وما لمسته' } : plain(Date.now());
  if (!now.ready) return plain(Date.now()); // the sites are down already: nothing to protect
  const leave = (why: string): ServiceOutcome => ({ ...out, ok: true, downMs: 0, note: `سليم، وما أعدت تشغيله (${why})` });
  const argv = await tunnelCommand(p); if (!argv) return leave('ما قدرت أجهّز بديل مؤقت');
  const port = await freePort(); argv[argv.indexOf('127.0.0.1:0')] = `127.0.0.1:${port}`;
  try { second = spawn(argv[0], argv.slice(1), { env: cleanEnv(), stdio: 'ignore' }); second.on('error', () => { /* seen below: it never gets ready */ }); } catch { return leave('البديل المؤقت ما اشتغل'); }
  const need = Math.min(2, now.ready);
  if (!await until(async () => ((await tunnelStatus(port))?.ready || 0) >= need, 40000, 500)) { await endSecond(); return leave('البديل المؤقت ما اتصل'); }
  await wait(3000); // until all of Cloudflare knows it
  for (let i = 0; i < 2; i++) {
    await pm2Restart(p.pm_id);
    if (await until(async () => ((await findTunnel([port]))?.ready || 0) >= need, 60000, 500)) { await wait(3000); await endSecond(); return { ...out, ok: true, downMs: 0 }; }
  }
  return { ...out, ok: false, downMs: 0, note: 'ما رجع، والبديل المؤقت شايل المواقع الحين' };
}

// ---------- seen from outside: are the public sites really there the whole time? ----------
export interface SiteWatch { stop: () => { host: string; downMs: number; checks: number }[] }
const TEST = process.env.EZ_SITE_PROBE || ''; // "http://127.0.0.1:4700": a stand-in for the internet, for try-outs
const reach = (host: string) => new Promise<boolean>(resolve => {
  const o = { headers: { 'user-agent': 'phone-server-self-check', ...(TEST ? { 'x-site': host } : {}) }, timeout: 9000, agent: false as const }, at = `/?check=${Date.now()}`;
  const q = (TEST ? http.get(TEST + at, o, done) : https.get({ ...o, host, path: at }, done)); function done(r: http.IncomingMessage) { resolve(![502, 503, 504, 521, 522, 523, 530].includes(r.statusCode || 0)); r.destroy(); }
  q.on('timeout', () => q.destroy()); q.on('error', () => resolve(false));
});
export async function watchSites(only?: string[]): Promise<SiteWatch> {
  const hosts = (only || (await tunnelRoutes()).map(r => r.host)), rows = hosts.map(host => ({ host, downMs: 0, checks: 0, since: 0 })); let on = true;
  // a site that is down before anything was touched is not this restart's doing
  const fine = await Promise.all(rows.map(r => reach(r.host)));
  for (const [i, r] of rows.entries()) if (fine[i]) void (async () => {
    while (on) { const t = Date.now(), ok = await reach(r.host); if (!on) return; r.checks++; if (ok) r.since = 0; else { r.since ||= t; r.downMs = Math.max(r.downMs, Date.now() - r.since); } await wait(700); }
  })();
  return { stop: () => { on = false; return rows.filter((_, i) => fine[i]).map(({ host, downMs, checks }) => ({ host, downMs, checks })); } };
}
