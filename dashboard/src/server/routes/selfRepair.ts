// @group SelfRepair : the page «الإصلاح الذاتي» (services/selfRepair does the work)
import express from 'express';
import { repairView, setAuto, startRepair } from '../services/selfRepair';

const router: express.Router = express.Router();
router.get('/', async (_req, res) => { try { res.json(await repairView()); } catch (e: any) { res.status(500).json({ error: e.message }); } });
router.post('/run', async (_req, res) => { try { const r = await startRepair('full'); res.status(202).json({ id: r.id }); } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); } });
router.put('/auto', (req, res) => { if (typeof req.body?.on !== 'boolean') { res.status(400).json({ error: 'قيمة غير صالحة' }); return; } setAuto(req.body.on); res.json({ auto: req.body.on }); });
export default router;
