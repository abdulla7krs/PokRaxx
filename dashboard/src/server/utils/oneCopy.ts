// @group OneCopy : stop and restart so that a program never runs twice, not even for a moment.
// PM2 only knows the ssh client of a sandboxed project. "pm2 restart" ends that and starts the next one at once, while the old program
// goes on for some seconds. Two copies of a WhatsApp bot log each other out, and a website finds its port still taken, falls over and
// is gone for another ten seconds. So the old copy is seen gone before the new one starts.
import { pm2List, pm2Restart, pm2Stop } from './pm2Control';
import { allProcs, endProcs, insideOf, Proc, sandboxes, treeOf } from './procTree';
import { isIsolated } from './sandbox';

// the programs of the copy that is running now (an open terminal of the same project is not part of it)
async function currentCopy(p: any, isolated: boolean): Promise<Proc[]> {
  const procs = await allProcs(), seen = new Map<number, Proc>();
  if (isolated) for (const b of await sandboxes(procs, p.name)) if (b.mode !== 'term' && b.mode !== 'deps') for (const x of insideOf(procs, b.root)) seen.set(x.pid, x);
  if (p.pid > 0) for (const x of treeOf(procs, [p.pid])) seen.set(x.pid, x);
  return [...seen.values()];
}
export async function stopFully(p: any, isolated: boolean): Promise<void> {
  const copy = await currentCopy(p, isolated);
  await pm2Stop(p.pm_id);
  // the sandbox's own script ends it too, but only looks every 2 seconds; asking its programs directly saves that time
  const left = await endProcs(copy, 4000); if (left.length) throw new Error('النسخة القديمة ما رضت توقف');
  const late = await endProcs(await currentCopy({ ...p, pid: 0 }, isolated), 2000); if (late.length) throw new Error('النسخة القديمة ما رضت توقف');
}
// for the buttons: outside a sandbox PM2 itself waits until the old one has ended
export async function restartClean(p: any): Promise<void> { if (isIsolated(p.name)) await stopFully(p, true).catch(e => console.error(`${p.name}: ${e.message}`)); await pm2Restart(p.pm_id); }
export async function stopClean(p: any): Promise<void> { if (isIsolated(p.name)) await stopFully(p, true); else await pm2Stop(p.pm_id); }
// before a project is registered anew under the same name
export async function endCopies(name: string): Promise<void> { for (const p of (await pm2List()).filter(x => x.name === name)) await stopFully(p, true).catch(e => console.error(`${name}: ${e.message}`)); }
