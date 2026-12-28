// @group Pm2Control : the few PM2 commands that self-repair and deletion need: always by number (a name can be misread by PM2),
// and never waiting forever.
import fs from 'fs';
import os from 'os';
import path from 'path';
import pm2 from 'pm2';
import { cleanEnv } from './clean-env';
import { executePM2Command } from './pm2-connection';

export const PM2_HOME = () => process.env.PM2_HOME || path.join(os.homedir(), '.pm2');
const within = <T>(p: Promise<T>, ms: number, what: string): Promise<T> => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`PM2 ما رد (${what})`)), ms);
  p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e instanceof Error ? e : new Error(String((e as any)?.message || e))); });
});
export const pm2List = (): Promise<any[]> => within(executePM2Command<any[]>(cb => pm2.list(cb)), 30000, 'list');
export const pm2Find = async (id: number): Promise<any | null> => (await pm2List()).find(p => p.pm_id === id) || null;
export const pm2Stop = (id: number) => within(executePM2Command<any>(cb => pm2.stop(id, cb)), 60000, 'stop');
// also starts a stopped one; PM2 keeps its number, settings and log files
export const pm2Restart = (id: number) => within(executePM2Command<any>(cb => pm2.restart(id, cb)), 60000, 'restart');
// PM2 copies the environment of whoever calls it into the new program, its own marks (pm_id, name, …) included, and then believes them.
// This dashboard runs under PM2 itself: starting something from here started a second dashboard under its number instead. So nothing is
// taken over by itself (an empty word is part of every name), and what a program needs is given to it.
export const pm2Start = (o: { name: string; script: string; env?: Record<string, string>; [k: string]: unknown }) =>
  within(executePM2Command<any>(cb => pm2.start({ ...o, filter_env: [''], env: cleanEnv(o.env) } as any, cb)), 60000, 'start');
export const pm2Delete = (id: number) => within(executePM2Command<any>(cb => (pm2 as any).delete(id, cb)), 60000, 'delete');

export const dumpFile = () => path.join(PM2_HOME(), 'dump.pm2');
// the list PM2 starts again after a reboot. With twice, the backup next to it is new as well (it still held a deleted project).
export async function saveList(twice = false): Promise<void> {
  const force = !(await pm2List()).some(p => !p.pm2_env?.pmx_module); // PM2 refuses to save an empty list unless told so
  for (let i = 0; i < (twice ? 2 : 1); i++) await within(executePM2Command<any>(cb => (pm2 as any).dump(force, cb)), 30000, 'save');
  for (const f of [dumpFile(), dumpFile() + '.bak']) try { fs.chmodSync(f, 0o600); } catch { /* not there */ }
}
export function savedList(file = dumpFile()): any[] | null { try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(l) ? l : null; } catch { return null; } }
