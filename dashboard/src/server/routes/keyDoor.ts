// @group KeyDoor : which fingerprints open this server's address, and the code that adds one more. Behind the dashboard's password like everything under /api.
import { Router, type Router as Kind } from 'express';
import { doorState, dropKey, newCode } from '../owner/keyDoor';
const router: Kind = Router();
router.get('/', (_q, res) => { res.json({ door: doorState() }); });
router.post('/code', (_q, res) => { const c = newCode(); if (!c) return void res.status(409).json({ error: 'no address yet' }); res.json(c); });
router.delete('/keys/:id', (q, res) => { res.status(dropKey(String(q.params.id)) ? 200 : 404).json({}); });
export default router;
