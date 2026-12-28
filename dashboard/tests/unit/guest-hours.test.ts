// A guest who may come in "from 16 to 22" comes in by the phone's clock. Ubuntu's own clock runs on UTC, four hours behind Oman.
process.env.TZ = 'UTC';
import assert from 'assert/strict';
import cp from 'child_process';
import { fakePhone } from './helpers/fake-pm2';

async function main() {
  fakePhone(); const real = cp.execFile as any;
  (cp as any).execFile = (file: string, ...rest: any[]) => file === '/system/bin/getprop' ? rest[rest.length - 1](null, 'Asia/Muscat\n') : real(file, ...rest);
  const { grantState } = await import('../../src/server/guest/guest'), at = (utc: string) => Date.parse(`2026-12-27T${utc}:00Z`);
  const g: any = { suspended: false, startsAt: null, expiresAt: null, hours: { from: 16, to: 22 } }, night: any = { ...g, hours: { from: 22, to: 2 } };
  assert.equal(new Date(at('12:30')).getHours(), 12, 'this test runs on UTC, like the phone');
  assert.equal(grantState(g, at('11:59')).state, 'outside-hours'); assert.equal(grantState(g, at('12:00')).state, 'active', '16:00 in Oman');
  assert.equal(grantState(g, at('17:59')).state, 'active'); assert.equal(grantState(g, at('18:00')).state, 'outside-hours', '22:00 in Oman');
  assert.equal(grantState(night, at('18:30')).state, 'active', 'over midnight'); assert.equal(grantState(night, at('21:59')).state, 'active'); assert.equal(grantState(night, at('22:00')).state, 'outside-hours');
  console.log("guests' hours: ok");
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
