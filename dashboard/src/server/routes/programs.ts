// @group Programs : start, stop, restart and delete one PM2 program of the owner. System programs never get here (utils/systemPrograms).
import express from 'express';
import path from 'path';
import CronJobService from '../services/CronJobService';
import { projectOf } from '../services/projectRemoval';
import { restartClean, stopClean } from '../utils/oneCopy';
import { pm2Delete, pm2Find, pm2List, pm2Restart, saveList } from '../utils/pm2Control';
import { oneProgram } from '../utils/processList';
import { notWhileRepairing } from '../utils/serverBusy';
import { isSystemProgram, programsFor, REFUSED } from '../utils/systemPrograms';

const router: express.Router = express.Router();
type Kind = { kind: 'project'; project: string } | { kind: 'job'; id: string; name: string } | { kind: 'program'; name: string; where: string; logs: string[] };
// what does deleting this program mean? A project is removed completely; a scheduled job with its schedule; of anything else only
// the entry in the list goes, because the dashboard cannot know which of the files around it belong to it
export function removalKind(p: any): Kind {
  const project = projectOf(p); if (project) return { kind: 'project', project };
  const id = (String(p.name).match(/^cron-(.+)$/) || [])[1], job = id ? CronJobService.getCronJob(id) : undefined;
  if (job) return { kind: 'job', id: job.id, name: job.name };
  const e = p.pm2_env || {}, script = String(e.pm_exec_path || '');
  return { kind: 'program', name: p.name, where: e.pm_cwd && script.startsWith(e.pm_cwd + path.sep) ? e.pm_cwd : path.dirname(script), logs: [e.pm_out_log_path, e.pm_err_log_path].filter(Boolean) };
}
const mine = async (ref: string, res: express.Response): Promise<any[] | null> => {
  const hit = await programsFor(ref);
  if (!hit.length) { res.status(404).json({ error: 'البرنامج غير موجود' }); return null; }
  if (hit.some(isSystemProgram)) { res.status(403).json({ error: REFUSED, system: true }); return null; } // checked by the gate as well
  return hit;
};
router.get('/:id', async (req, res) => {
  try { const p = await oneProgram(Number(req.params.id)); if (p) res.json(p); else res.status(404).json({ error: 'هذا البرنامج مو موجود. يمكن انحذف أو تغيّر رقمه.' }); } catch (e: any) { res.status(500).json({ error: e.message }); }
});
router.get('/:id/removal', async (req, res) => {
  try { const hit = await mine(req.params.id, res); if (hit) res.json(removalKind(hit[0])); } catch (e: any) { res.status(500).json({ error: e.message }); }
});
router.post('/:id/:action', notWhileRepairing, async (req, res) => {
  const { id, action } = req.params;
  if (!['start', 'stop', 'restart', 'delete'].includes(action)) { res.status(400).json({ error: 'Invalid action' }); return; }
  try {
    const hit = await mine(id, res); if (!hit) return;
    if (action !== 'delete') {
      for (const p of hit) {
        if (action === 'stop') await stopClean(p);
        else if (action === 'restart') await restartClean(p);
        else if (p.pm2_env?.status !== 'online') await pm2Restart(p.pm_id);
      }
      res.json({ success: true, message: `Process ${id} ${action} request received` }); return;
    }
    const k = removalKind(hit[0]);
    if (k.kind === 'project') { res.status(409).json({ error: 'هذا مشروع كامل، ينحذف من نافذة حذف المشروع', project: k.project }); return; }
    if (k.kind === 'job') await CronJobService.deleteCronJob(k.id);
    for (const p of hit) if (await pm2Find(p.pm_id)) await pm2Delete(p.pm_id);
    await saveList(true);
    if ((await pm2List()).some(p => hit.some(h => h.pm_id === p.pm_id && h.name === p.name))) throw new Error('البرنامج لسه موجود في القائمة');
    res.json({ success: true, message: `Process ${id} ${action} request received`, ...k });
  } catch (e: any) { console.error(e); res.status(500).json({ error: action === 'delete' ? `ما انحذف: ${e.message}` : `Failed to ${action} process` }); }
});
export default router;
