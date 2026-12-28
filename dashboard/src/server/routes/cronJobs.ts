// @group CronJobs : the scheduled jobs' addresses. What a job may do is looked at earlier, in utils/systemPrograms.
import express, { Request, Response, Router } from 'express';
import cron from '../services/CronJobService';
import { phoneZone } from '../utils/phoneTime';

const router: Router = express.Router();
const answer = (f: (req: Request) => unknown | Promise<unknown>) => async (req: Request, res: Response) => { try { res.json({ success: true, data: (await f(req)) ?? null }); } catch (e: any) { res.status(400).json({ success: false, error: e.message }); } };
const FIELDS = ['name', 'description', 'scriptType', 'scriptMode', 'scriptPath', 'inlineScript', 'cronExpression', 'args', 'env', 'cwd', 'enabled'] as const;
const fields = (b: any) => Object.fromEntries(FIELDS.filter(k => b?.[k] !== undefined).map(k => [k, b[k]])) as any;

router.get('/', answer(() => cron.getCronJobs()));
router.get('/status', async (_req, res) => { try { res.json({ success: true, data: await cron.getCronJobsStatus(), zone: phoneZone() }); } catch (e: any) { res.status(500).json({ success: false, error: e.message }); } });
router.post('/validate', (req, res) => { if (!req.body?.expression) { res.status(400).json({ success: false, error: 'اكتب الموعد' }); return; } res.json({ success: true, data: cron.validate(String(req.body.expression)) }); });
router.get('/:id/log', answer(req => cron.log(req.params.id)));
router.post('/', answer(req => cron.createCronJob({ enabled: true, scriptPath: '', scriptMode: 'inline', ...fields(req.body) })));
router.put('/:id', answer(req => cron.updateCronJob(req.params.id, fields(req.body))));
router.delete('/:id', answer(req => cron.deleteCronJob(req.params.id)));
router.post('/:id/toggle', answer(req => cron.toggleCronJob(req.params.id)));
router.post('/:id/start', answer(req => cron.startCronJob(req.params.id)));
router.post('/:id/stop', answer(req => cron.stopCronJob(req.params.id)));
export default router;
