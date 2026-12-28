// @group ServerBusy : big jobs that must not overlap. Self-repair restarts projects and empties caches, so it never runs together
// with an upload, a library install or a deletion, and none of those (nor a stop or restart by hand) starts while it runs.
import type { NextFunction, Request, Response } from 'express';

type Probe = () => string | null; // what is going on, in words for the owner; null = nothing
const probes: Probe[] = [];
export const reportBusy = (p: Probe) => { probes.push(p); };
export function busyWith(): string | null { for (const p of probes) { const s = p(); if (s) return s; } return null; }

let repairing = false;
export const setRepairing = (on: boolean) => { repairing = on; };
export const isRepairing = () => repairing;
export const REPAIRING = 'الإصلاح الذاتي شغّال الحين. يخلص خلال دقائق، جرّب بعدها.';
// for the routes that start, stop, install or delete something
export const notWhileRepairing = (req: Request, res: Response, next: NextFunction) => {
  if (repairing && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) { res.status(409).json({ error: REPAIRING, repairing: true }); return; }
  next();
};
