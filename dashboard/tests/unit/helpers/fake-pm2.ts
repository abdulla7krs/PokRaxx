// A PM2 that only exists in memory, for tests that must not touch a real one. Load it before anything that imports pm2.
import fs from 'fs';
import os from 'os';
import path from 'path';

export interface FakePm2 { calls: string[]; list: any[]; fail: string[]; onStop?: (p: any) => void; onRestart?: (p: any) => void; onStart?: (p: any, options: any) => void } // fail: calls PM2 answers with an error, e.g. 'stop 7'
export const program = (pm_id: number, name: string, env: object = {}, pid = 0) => ({ pm_id, name, pid, monit: { cpu: 0, memory: 0 }, pm2_env: { name, status: 'online', restart_time: 0, pm_uptime: Date.now() - 600e3, ...env } });
export function fakePm2(list: any[] = []): FakePm2 {
  const state: FakePm2 = { calls: [], list, fail: [] }, home = () => process.env.PM2_HOME as string, one = (id: number, cb: (e: Error | null, r?: any) => void, fn: (p: any) => void) => { const p = state.list.find(x => x.pm_id === id); if (state.fail.includes(state.calls[state.calls.length - 1])) return cb(new Error('PM2 says no')); if (!p) return cb(new Error('process or namespace not found')); fn(p); cb(null, [p]); };
  const api = {
    connect: (...a: any[]) => a[a.length - 1](null), disconnect: () => { /* nothing to close */ }, list: (cb: any) => cb(null, state.list),
    stop: (id: number, cb: any) => { state.calls.push(`stop ${id}`); one(id, cb, p => { p.pm2_env.status = 'stopped'; p.pid = 0; state.onStop?.(p); }); },
    restart: (id: number, cb: any) => { state.calls.push(`restart ${id}`); one(id, cb, p => { p.pm2_env.status = 'online'; p.pm2_env.pm_uptime = Date.now(); state.onRestart?.(p); }); },
    delete: (id: number, cb: any) => { state.calls.push(`delete ${id}`); one(id, cb, p => { state.list.splice(state.list.indexOf(p), 1); }); },
    start: (o: any, cb: any) => { state.calls.push(`start ${o.name}`); if (state.fail.includes(`start ${o.name}`)) return cb(new Error('PM2 says no')); const p = program(Math.max(-1, ...state.list.map(x => x.pm_id)) + 1, o.name, { ...o }); state.list.push(p); state.onStart?.(p, o); cb(null, [p]); },
    dump: (_force: boolean, cb: any) => {
      state.calls.push('save'); const f = path.join(home(), 'dump.pm2'); if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak');
      fs.writeFileSync(f, JSON.stringify(state.list.filter(p => !p.pm2_env.pmx_module).map(p => ({ ...p.pm2_env, name: p.name })))); cb(null, {});
    },
  };
  const id = require.resolve('pm2'); require.cache[id] = { id, filename: id, loaded: true, exports: api } as any;
  // the dashboard first asks whether PM2 is installed at all
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2bin-')); fs.writeFileSync(path.join(bin, 'pm2'), '#!/bin/sh\necho 6.0.0\n', { mode: 0o755 }); process.env.PATH = `${bin}:${process.env.PATH}`; process.on('exit', () => fs.rmSync(bin, { recursive: true, force: true }));
  return state;
}
// a disposable phone: apps, homes, PM2's folder and the dashboard's settings
export function fakePhone(): { root: string; apps: string; homes: string; pm2: string; config: string; tmp: string; write: (file: string, text?: string) => string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'phone-'))), at = (d: string) => { const p = path.join(root, d); fs.mkdirSync(p, { recursive: true }); return p; };
  const dirs = { root, apps: at('apps'), homes: at('.project-homes'), pm2: at('.pm2'), config: at('config'), tmp: at('tmp') }; at('.pm2/logs'); at('.pm2/pids'); at('apps/.backups');
  Object.assign(process.env, { HOME: root, PM2_HOME: dirs.pm2, EZPM2GUI_CONFIG_DIR: dirs.config, EZPM2GUI_APPS_DIR: dirs.apps, TMPDIR: dirs.tmp, PD_PREFIX: path.join(root, 'termux'), WA_BOT_ENV: path.join(dirs.apps, 'wa-demo', '.env') });
  process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
  return { ...dirs, write: (file, text = 'x') => { const f = path.isAbsolute(file) ? file : path.join(root, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; } };
}
