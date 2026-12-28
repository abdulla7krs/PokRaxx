// @group System : the programs the server itself runs on, as a small read-only list: friendly name, state and health. No actions here.
import express from 'express';
import { listProcesses } from '../utils/processList';
import { isModule, isSystemProgram, systemLabel } from '../utils/systemPrograms';
import { findTunnel, tunnelRoutes } from '../services/tunnelRoutes';
import { doorSettings, ownerDoorState } from '../owner/ownerDoor';
import { guestConfig } from '../guest/guest';
import { keyDoor } from '../owner/keyDoor';
import { waEnv } from '../services/waStore';
import fs from 'fs';
import path from 'path';

export interface SystemRow { name: string; label: string; what: string; state: 'ok' | 'warn' | 'bad'; health: string; cpu: number; memory: number; upMs: number | null }

async function health(p: any): Promise<Pick<SystemRow, 'state' | 'health'>> {
  const e = p.pm2_env || {}, up = e.pm_uptime ? Date.now() - e.pm_uptime : 0;
  if (e.status !== 'online') return { state: 'bad', health: e.status === 'stopped' ? 'واقف' : 'فيه مشكلة، ويحاول يرجع' };
  if (p.name === 'dashboard' || String(p.pm_id) === process.env.pm_id) { // it answers, or nobody would see this; what counts is its door to the internet
    const door = ownerDoorState(); if (!door) return { state: 'ok', health: 'تفتح عادي' };
    if (door.why) return { state: 'warn', health: `شغّالة، بس بابها من الإنترنت ${door.why}` };
    const routes = await tunnelRoutes(); if (routes.length && !routes.some(r => r.host === door.host)) return { state: 'warn', health: `شغّالة، بس النفق ما يوصّل ${door.host}` };
    return { state: 'ok', health: `تفتح من ${door.host} بحسابك بس` };
  }
  if (p.name === 'cloudflared') {
    const t = await findTunnel(); if (!t) return { state: up < 60e3 ? 'warn' : 'ok', health: up < 60e3 ? 'توه اشتغل' : 'شغّال' };
    if (!t.ready) return { state: up < 60e3 ? 'warn' : 'bad', health: 'مو موصول بالإنترنت' };
    const hosts = (await tunnelRoutes()).map(r => r.host);
    return { state: 'ok', health: hosts.length ? `موصول، ويخدم ${hosts.join('، ')}` : 'موصول بالإنترنت' };
  }
  return { state: 'ok', health: 'شغّال' };
}
export async function systemRows(): Promise<SystemRow[]> {
  const list = (await listProcesses()).filter(isSystemProgram).sort((a, b) => Number(isModule(a)) - Number(isModule(b)) || a.pm_id - b.pm_id);
  return Promise.all(list.map(async p => ({
    name: p.name, ...systemLabel(p.name), ...(await health(p)), cpu: p.monit?.cpu || 0, memory: p.monit?.memory || 0,
    upMs: p.pm2_env?.status === 'online' && p.pm2_env.pm_uptime ? Date.now() - p.pm2_env.pm_uptime : null,
  })));
}
let last: { t: number; rows: Promise<SystemRow[]> } | null = null;
const router: express.Router = express.Router();
router.get('/', async (_req, res) => {
  try {
    if (!last || Date.now() - last.t > 8000) last = { t: Date.now(), rows: systemRows() }; // several open pages share one look
    const programs = await last.rows; res.json({ programs, ok: programs.every(p => p.state === 'ok') });
  } catch (e: any) { last = null; res.status(500).json({ error: e.message }); }
});
// the ways in, for the help page
router.get('/doors', async (_req, res) => {
  const keys = keyDoor(), internet = doorSettings()?.host || keys?.host || '', sites = (await tunnelRoutes().catch(() => [])).map(r => r.host).filter(h => h !== internet);
  res.json({ internet, cable: +(process.env.PORT || 3101), guests: process.env.EZ_GUEST_PORTAL === '0' ? '' : guestConfig().domain || '', key: process.env.EZ_KEY_DOOR === '1', wa: !!waEnv().SUPABASE_URL, sites });
});
// PokRaxx is a changed EZ PM2 GUI. Its licence (AGPL) gives everybody who uses it over a network the right to its source.
export const sendSource = (res: express.Response) => { const f = path.join(__dirname, '../../source.tgz'); if (!fs.existsSync(f)) { res.status(404).json({ error: 'الكود مو موجود مع هذي النسخة' }); return; } res.download(f, 'pokraxx-source.tgz'); };
router.get('/source', (_req, res) => sendSource(res));
export default router;
