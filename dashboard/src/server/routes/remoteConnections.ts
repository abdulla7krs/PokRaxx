// @group RemoteConnections : other servers with PM2, reached over SSH. Passwords and keys come encrypted from the page, are kept
// encrypted, and never leave this phone except to the server they belong to.
import express, { Request, Response, Router } from 'express';
import { RemoteConnection, remoteConnectionManager, RemoteConnectionConfig } from '../utils/remote-connection';
import { decryptTransitPayload, EncryptedPayload, getRSAPublicKey } from '../utils/encryption';
import { createClusterRouter, remoteClusterTarget } from './clusterManagement';
import { brief, whole } from '../utils/processList';
import { remoteMetrics } from '../utils/remote-metrics-db';

const router: Router = express.Router();
const no = (status: number, text: string) => Object.assign(new Error(text), { status });
const wrap = (f: (req: Request, res: Response) => Promise<unknown> | unknown) => async (req: Request, res: Response) => {
  try { const r = await f(req, res); if (r !== undefined && !res.headersSent) res.json(r); } catch (e: any) { if (!res.headersSent) res.status(e.status || 400).json({ success: false, error: e.message }); else res.destroy(); }
};
const find = (req: Request): RemoteConnection => { const c = remoteConnectionManager.getConnection(req.params.connectionId); if (!c) throw no(404, 'Connection not found'); return c; };
const online = (req: Request): RemoteConnection => { const c = find(req); if (!c.isConnected()) throw no(400, 'مو متصل بهذا السيرفر الحين'); return c; };

router.use('/:connectionId/cluster', createClusterRouter(id => { const c = remoteConnectionManager.getConnection(id); return c && remoteClusterTarget(c); }));

// ---------- the list ----------
router.get('/public-key', wrap(() => ({ publicKey: getRSAPublicKey() })));
router.get('/connections', wrap(() => [...remoteConnectionManager.getAllConnections()].map(([id, c]) => ({
  id, name: c.name || `${c.username}@${c.host}`, host: c.host, port: c.port, username: c.username, useSudo: !!c.getFullConfig().useSudo, connected: c.isConnected(), isPM2Installed: c.isPM2Installed,
}))));
const open = (v: string | EncryptedPayload | undefined): string | undefined => { if (!v) return undefined; if (typeof v === 'string') return v; try { return decryptTransitPayload(v); } catch { throw no(400, 'ما قدرت أقرأ كلمة السر. حدّث الصفحة وجرّب مرة ثانية.'); } };
const config = (b: any): RemoteConnectionConfig => {
  const name = String(b?.name || '').trim(), host = String(b?.host || '').trim(), username = String(b?.username || '').trim(), port = +(b?.port || 22);
  if (!name || !host || !username) throw no(400, 'الاسم والعنوان واسم المستخدم لازم ينكتبون'); if (!/^[\w.:-]+$/.test(host) || !/^[\w.@-]+$/.test(username)) throw no(400, 'العنوان أو اسم المستخدم مو مكتوب صح'); if (!Number.isInteger(port) || port < 1 || port > 65535) throw no(400, 'رقم المنفذ من 1 إلى 65535');
  return { name, host, username, port, password: open(b.password), privateKey: open(b.privateKey), passphrase: open(b.passphrase), useSudo: !!b.useSudo };
};
router.post('/connections', wrap((req, res) => { const c = config(req.body); if (!c.password && !c.privateKey) throw no(400, 'اكتب كلمة السر أو المفتاح'); res.status(201); return { success: true, connectionId: remoteConnectionManager.createConnection(c) }; }));
router.put('/connections/:connectionId', wrap(async req => { find(req); await remoteConnectionManager.updateConnection(req.params.connectionId, config(req.body)); return { success: true }; }));
router.delete('/connections/:connectionId', wrap(async req => { find(req); await remoteConnectionManager.closeConnection(req.params.connectionId); remoteConnectionManager.deleteConnection(req.params.connectionId); remoteMetrics.forget(req.params.connectionId); return { success: true }; }));
router.post('/:connectionId/connect', wrap(async req => { await find(req).connect(); return { success: true }; })); // PM2 is looked for when its programs are asked for
router.post('/:connectionId/disconnect', wrap(async req => { find(req); return { success: await remoteConnectionManager.closeConnection(req.params.connectionId) }; }));
router.post('/:connectionId/install-pm2', wrap(async req => { const r = await online(req).installPM2(); if (r.code !== 0) { const said = (r.stderr || r.stdout).split('\n').map(l => l.replace(/^npm (?:error|ERR!)\s*/, '').trim()).filter(l => l && !/^(?:code|errno|syscall|path|A complete log|Log files|You can rerun)/i.test(l)); throw no(400, `ما تثبت PM2: ${(said[0] || 'السيرفر ما قال ليش').slice(0, 300)}`); } return { success: true }; }));

// ---------- its programs ----------
router.get('/:connectionId/processes', wrap(async req => (await online(req).getPM2Processes()).map(brief)));
router.get('/:connectionId/processes/:id', wrap(async req => { const p = (await online(req).getPM2Processes()).find(x => String(x.pm_id) === req.params.id); if (!p) throw no(404, 'Process not found'); return whole(p); }));
router.get('/:connectionId/system-info', wrap(req => online(req).getSystemInfo()));
router.post('/pm2/action/:connectionId/:action', wrap(async req => {
  const c = online(req), id = String(req.body?.processId ?? ''), a = req.params.action; if (!/^\d+$/.test(id)) throw no(400, 'رقم البرنامج مو صحيح'); // it becomes part of a command
  const r = a === 'start' ? await c.startPM2Process(id) : a === 'stop' ? await c.stopPM2Process(id) : a === 'restart' ? await c.restartPM2Process(id) : a === 'delete' ? await c.deletePM2Process(id) : null;
  if (!r) throw no(400, `Unknown action: ${a}`); if (r.code !== 0) throw no(400, `PM2 could not ${a} the process on the selected server`); return { success: true };
}));

// ---------- its logs: read with tail, as the same user, or with sudo when that user may not read them ----------
type Kind = 'out' | 'err';
const kindOf = (t: string): Kind => (t === 'err' ? 'err' : 'out'), quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
async function logPath(c: RemoteConnection, id: string, kind: Kind): Promise<string> {
  const p = (await c.getPM2Processes()).find(x => String(x.pm_id) === id), f = p?.pm2_env?.[`pm_${kind}_log_path`]; if (!p) throw no(404, 'Process not found'); if (!f) throw no(404, 'Log path not found'); return f;
}
const run = async (c: RemoteConnection, command: string): Promise<string> => { const r = await c.executeCommand(command); if (r.code === 0) return r.stdout; const again = await c.executeCommand(`sudo -n ${command}`); if (again.code === 0) return again.stdout; throw no(400, (r.stderr || 'ما قدرت أقرأ الملف').trim().slice(0, 300)); };
const tail = async (c: RemoteConnection, file: string, lines: number) => { const f = quote(file), text = await run(c, file.endsWith('.gz') ? `sh -c ${quote(`zcat ${f} | tail -n ${lines}`)}` : `tail -n ${lines} ${f}`); return text.split('\n').filter(l => l.trim()); };
const count = (req: Request) => Math.min(Math.max(1, parseInt(String(req.query.lines || '500'), 10) || 500), 10000);
router.get('/:connectionId/logs/:processId/:type', wrap(async req => { const c = online(req), f = await logPath(c, req.params.processId, kindOf(req.params.type)); return { logs: await tail(c, f, count(req)).catch(e => { if (/No such file/i.test(e.message)) return []; throw e; }), logPath: f }; }));
router.get('/:connectionId/logs/:processId/:type/download', wrap(async (req, res) => { const c = online(req), f = await logPath(c, req.params.processId, kindOf(req.params.type)); await c.streamFileToResponse(f, res, f.split('/').pop() || 'log.txt'); }));
async function oldFiles(c: RemoteConnection, id: string) {
  const found: { name: string; type: Kind; size: number; modified: number; current: boolean; path: string }[] = [];
  for (const type of ['out', 'err'] as Kind[]) {
    const f = await logPath(c, id, type).catch(() => ''); if (!f) continue; const dir = f.slice(0, f.lastIndexOf('/')), own = f.slice(dir.length + 1), stem = own.replace(/\.log$/, '');
    for (const line of (await run(c, `ls -ln ${quote(dir)}`)).split('\n')) { // permissions links user group size month day time name
      const m = /^-\S*\s+\d+\s+\d+\s+\d+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+(.+)$/.exec(line.trim()); if (!m || !(m[2] === own || (m[2].startsWith(`${stem}__`) && /\.log(\.gz)?$/.test(m[2])))) continue;
      const day = /__(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)/.exec(m[2]); found.push({ name: m[2], type, size: +m[1], modified: day ? Date.parse(`${day[1]}T${day[2]}:${day[3]}:00`) : Date.now(), current: m[2] === own, path: `${dir}/${m[2]}` });
    }
  }
  return found;
}
const pick = async (c: RemoteConnection, req: Request) => { const f = (await oldFiles(c, req.params.processId)).find(x => x.name === req.params.name); if (!f) throw no(404, 'الملف مو موجود'); return f.path; };
router.get('/:connectionId/log-files/:processId', wrap(async req => ({ files: (await oldFiles(online(req), req.params.processId)).map(({ path: _p, ...f }) => f).sort((a, b) => b.modified - a.modified) })));
router.get('/:connectionId/log-files/:processId/:name', wrap(async req => { const c = online(req), f = await pick(c, req), lines = await tail(c, f, count(req)); return { text: lines.join('\n'), shown: lines.length, total: lines.length }; }));
router.get('/:connectionId/log-files/:processId/:name/download', wrap(async (req, res) => { const c = online(req), f = await pick(c, req), name = req.params.name.replace(/\.gz$/, ''); await (f.endsWith('.gz') ? c.streamGzFileToResponse(f, res, name) : c.streamFileToResponse(f, res, name)); }));
export default router;
