// @group MemoryLimit : the "restart when RAM goes over X" setting of a project.
// PM2's own max-memory-restart only looks at the one process it started: the small ssh client of a sandboxed project, or npm instead of
// the program behind it. Here the memory of everything that belongs to the project counts.
import path from 'path';
import { restartClean } from '../utils/oneCopy';
import { pm2List } from '../utils/pm2Control';
import { readOwn } from '../utils/nofollow';
import { recordHealthEvent } from '../routes/phoneHealth';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const over = new Map<string, number>();
export function parseLimit(v: unknown): number { const m = String(v || '').match(/^(\d+)([MG])$/i); return m ? +m[1] * (m[2].toUpperCase() === 'G' ? 1024 : 1) * 1048576 : 0; }
const limitOf = (name: string) => { try { return parseLimit(JSON.parse(readOwn(path.join(APPS, name, '.ezpanel.json'))).maxMemory); } catch { return 0; } };
export async function enforceMemoryLimits(list: any[], restart = async (name: string) => { for (const p of (await pm2List()).filter(x => x.name === name)) await restartClean(p); }) {
  for (const p of list) {
    const name = String(p?.name || ''); if (p?.pm2_env?.status !== 'online' || !name || p.pm2_env.pmx_module) { over.delete(name); continue; }
    const limit = limitOf(name), used = p.monit?.memory || 0;
    if (!limit || used <= limit) { over.delete(name); continue; }
    const n = (over.get(name) || 0) + 1; over.set(name, n); if (n < 3) continue; // a short peak is fine
    over.delete(name);
    try { recordHealthEvent('mem-limit', 'warn', `${name} استخدم ${Math.round(used / 1048576)} ميجا وحدّه ${Math.round(limit / 1048576)}، فأعدت تشغيله`); await restart(name); } catch { /* it stopped meanwhile */ }
  }
}
