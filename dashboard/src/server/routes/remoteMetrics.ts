import express, { Router } from 'express';
import { remoteMetrics } from '../utils/remote-metrics-db';

// GET /api/remote-metrics/:server/:program?from=&to= : one program of another server, at most the last week
const router: Router = express.Router(), WEEK = 7 * 864e5;
router.get('/:server/:program', (req, res) => {
  const now = Date.now(), num = (v: unknown, or: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : or), to = Math.min(num(req.query.to, now), now), from = Math.max(Math.min(num(req.query.from, to - 36e5), to), to - WEEK);
  try { res.json({ rows: remoteMetrics.of(req.params.server, req.params.program, from, to) }); } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
});
export default router;
