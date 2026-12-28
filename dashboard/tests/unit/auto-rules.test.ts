// Alerts that nobody has to set up: they come with a project and go with it. A part of the server that was removed for good must not ring for ever.
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); phone.write('apps/bot/index.js'); phone.write('apps/late/index.js');
  const list = [program(1, 'bot'), program(2, 'cloudflared'), program(3, 'old-door'), program(4, 'helper')]; fakePm2(list);
  const { startAutoRules, rulesFor } = await import('../../src/server/services/autoRules'), { projectTraces } = await import('../../src/server/utils/projectEvents');
  let rules: any[] = [...rulesFor('old-door'), { ...rulesFor('x')[0], id: 'mine', name: 'my own', processName: 'bot' }], saved = 0; const forgotten: string[] = [];
  const monitoring: any = { getSnapshot: () => ({ config: { rules } }), updateConfig: (c: any) => { rules = c.rules; saved++; }, countProcess: () => 0, forgetProcess: (n: string) => { forgotten.push(n); const ids = rules.filter(r => r.processName === n).map(r => r.id); rules = rules.filter(r => r.processName !== n); return ids; } };
  const file = phone.write(path.join(phone.config, 'monitoring-auto.json'), JSON.stringify({ seen: ['old-door', 'late', 'cloudflared'] })), seen = () => JSON.parse(fs.readFileSync(file, 'utf8')).seen;
  const stop = startAutoRules(monitoring, { everyMs: 3600e3, list: async () => list, file });
  // still there (its program runs, or its folder is there): nothing is taken away; the new project gets its two alerts; a helper gets none
  await stop.sync(); assert.deepEqual(forgotten, []); assert.deepEqual(rules.map(r => r.id).sort(), ['auto-offline-bot', 'auto-offline-old-door', 'auto-restarts-bot', 'auto-restarts-old-door', 'mine']); assert.deepEqual(seen(), ['old-door', 'late', 'cloudflared', 'bot']);
  // the program is deleted for good: its alerts go, everything else stays; the tunnel's never go by themselves
  list.splice(2, 1); list.splice(1, 1); await stop.sync(); assert.deepEqual(forgotten, ['old-door']); assert.deepEqual(rules.map(r => r.id).sort(), ['auto-offline-bot', 'auto-restarts-bot', 'mine']); assert.deepEqual(seen(), ['late', 'cloudflared', 'bot']);
  const before = saved; await stop.sync(); await stop.sync(); assert.equal(saved, before, 'nothing to do, nothing written'); assert.deepEqual(forgotten, ['old-door']);
  // an alert the owner deleted stays deleted; a removed project takes everything along
  rules = rules.filter(r => r.id !== 'auto-restarts-bot'); await stop.sync(); assert.ok(!rules.some(r => r.id === 'auto-restarts-bot')); const t = projectTraces().find(x => x.key === 'rules') as any; await t.remove('bot'); assert.deepEqual(seen(), ['late', 'cloudflared']); assert.deepEqual(rules, []);
  stop(); console.log('automatic alerts: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
