// @group ProgramLogs : what a program wrote. The current file is read live, bit by bit; the older ones (logrotate puts one aside every
// day or when it is big) are listed by name, and only names from that list can be opened.
import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import readline from 'readline';
import { listProcesses } from '../utils/processList';
import { tailFile } from '../utils/tailFile';

const router: express.Router = express.Router();
type Kind = 'out' | 'err';
const wrap = (f: (req: express.Request, res: express.Response) => Promise<unknown>) => async (req: express.Request, res: express.Response) => { try { await f(req, res); } catch (e: any) { if (!res.headersSent) res.status(e.status || 500).json({ error: e.message }); } };
const no = (status: number, text: string) => Object.assign(new Error(text), { status });
async function logOf(id: string, kind: Kind): Promise<string | undefined> {
  const p = (await listProcesses()).find(x => String(x.pm_id) === id); if (!p) throw no(404, 'البرنامج مو موجود');
  return p.pm2_env?.[`pm_${kind}_log_path`] || undefined;
}
const kindOf = (t: string): Kind => (t === 'err' ? 'err' : 'out');
const send = (res: express.Response, file: string, name: string) => {
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w.@-]/g, '_')}"`); res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  const from = fs.createReadStream(file), text = file.endsWith('.gz') ? from.pipe(zlib.createGunzip()) : from; for (const s of [from, text]) s.on('error', () => res.destroy()); text.pipe(res);
};
router.get('/logs/:id/:type/tail', wrap(async (req, res) => {
  const file = await logOf(req.params.id, kindOf(req.params.type)), from = req.query.from === undefined ? undefined : +String(req.query.from);
  res.setHeader('Cache-Control', 'no-store'); res.json({ ...tailFile(file, from), path: file });
}));
router.get('/logs/:id/:type/download', wrap(async (req, res) => { const f = await logOf(req.params.id, kindOf(req.params.type)); if (!f || !fs.existsSync(f)) throw no(404, 'ما انكتب شي في هذا السجل للحين'); send(res, f, path.basename(f)); }));

interface Old { name: string; type: Kind; size: number; modified: number; current: boolean }
async function filesOf(id: string): Promise<{ dir: string; files: Old[] }[]> {
  const found: { dir: string; files: Old[] }[] = [];
  for (const type of ['out', 'err'] as Kind[]) {
    const f = await logOf(id, type); if (!f) continue; const dir = path.dirname(f), own = path.basename(f), stem = own.replace(/\.log$/, '');
    // "bot-out.log" also has "bot-out__2026-12-20_00-00-00.log" and the same with .gz, but "bot-2-out.log" is another program's
    const mine = (n: string) => n === own || (n.startsWith(`${stem}__`) && /\.log(\.gz)?$/.test(n));
    let names: string[] = []; try { names = fs.readdirSync(dir).filter(mine); } catch { /* no folder yet */ }
    found.push({ dir, files: names.map(name => { const s = fs.statSync(path.join(dir, name)); return { name, type, size: s.size, modified: s.mtimeMs, current: name === own }; }).filter(x => x.size > 0 || x.current) });
  }
  return found;
}
const pick = async (id: string, name: string): Promise<string> => { const at = (await filesOf(id)).find(g => g.files.some(f => f.name === name)); if (!at) throw no(404, 'الملف مو موجود'); return path.join(at.dir, name); };
router.get('/log-files/:id', wrap(async (req, res) => { res.json({ files: (await filesOf(req.params.id)).flatMap(g => g.files).sort((a, b) => b.modified - a.modified) }); }));
router.get('/log-files/:id/:name/download', wrap(async (req, res) => { const f = await pick(req.params.id, req.params.name); send(res, f, path.basename(f).replace(/\.gz$/, '')); }));
router.get('/log-files/:id/:name', wrap(async (req, res) => {
  const f = await pick(req.params.id, req.params.name), max = Math.min(Math.max(1, +String(req.query.lines || 1000) || 1000), 5000), last: string[] = []; let total = 0;
  const raw = fs.createReadStream(f), text = f.endsWith('.gz') ? raw.pipe(zlib.createGunzip()) : raw; // the last lines, without holding the whole file
  await new Promise<void>((ok, bad) => { const r = readline.createInterface({ input: text, crlfDelay: Infinity }); for (const s of [raw, text]) s.on('error', bad); r.on('line', l => { total++; last.push(l); if (last.length > max) last.shift(); }); r.on('close', ok); });
  res.json({ text: last.join('\n'), shown: last.length, total });
}));
export default router;
