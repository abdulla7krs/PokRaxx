import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-')); process.env.EZPM2GUI_CONFIG_DIR = dir;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RemoteMetrics } = require('../../src/server/utils/remote-metrics-db') as typeof import('../../src/server/utils/remote-metrics-db');
type Note = import('../../src/server/utils/remote-metrics-db').Note;
const now = 1798380000000, S = 'one', note = (name: string, t: number, cpu: number, memory: number, pm_id = 0, server = S): Note => ({ server, name, pm_id, t, cpu, memory });
const store = () => new RemoteMetrics(path.join(dir, `${Math.random()}.db`));

{ // a week of several programs: every one of them has its own line, whatever their number
  const m = store(), names = ['a', 'b', 'c', 'd', 'e'], all: Note[] = []; for (let t = now - 7 * 864e5; t <= now; t += 300e3) names.forEach((n, i) => all.push(note(n, t, i + 1, 1000 * (i + 1)))); m.add(all, now);
  names.forEach((n, i) => { const r = m.of(S, n, now - 7 * 864e5, now, 400); assert.ok(r.length > 300 && r.length <= 401, `${n}: ${r.length}`); assert.deepEqual([...new Set(r.map(x => x[1]))], [i + 1]); assert.equal(r[r.length - 1][0], now); }); m.close();
}
{ // copies are added together, and the highest reading of a step is kept
  const m = store(); m.add([note('w', now - 60e3, 10, 100, 1), note('w', now - 60e3, 20, 100, 2), note('w', now, 90, 300, 1), note('w', now, 0, 100, 2)], now);
  assert.deepEqual(m.of(S, 'w', now - 36e5, now), [[now - 60e3, 30, 200, 30], [now, 90, 400, 90]]); m.close();
  const one = store(); one.add([note('w', now - 7200e3, 10, 100), note('w', now - 7100e3, 50, 300)], now); assert.deepEqual(one.of(S, 'w', now - 864e5, now, 24).map(x => x.slice(1)), [[30, 200, 50]]); one.close();
}
{ // older than eight days goes, a removed server goes, another one stays
  const m = store(); m.add([note('w', now - 9 * 864e5, 1, 1), note('w', now, 1, 1), note('w', now, 2, 2, 0, 'two')], now); assert.equal(m.of(S, 'w', now - 20 * 864e5, now).length, 1);
  m.forget(S); assert.deepEqual(m.of(S, 'w', 1, now), []); assert.equal(m.of('two', 'w', 1, now).length, 1); m.close();
}
fs.rmSync(dir, { recursive: true, force: true }); console.log('remote-metrics: ok');
