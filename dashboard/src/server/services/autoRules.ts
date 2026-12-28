// @group AutoRules : every project gets a "stopped" and a "keeps crashing" alert without anybody setting it up.
// Rules are added once per project (a rule the owner deletes stays deleted) and removed together with the project.
import fs from 'fs';
import path from 'path';
import { configPath } from '../utils/config-dir';
import { listProcesses } from '../utils/processList';
import { registerTrace } from '../utils/projectEvents';
import { forgetAlerts } from '../routes/phoneHealth';
import type { MonitoringService } from './MonitoringService';
import type { AlertRule } from './monitoring-types';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
// parts of the server itself that must always be up, when they exist
const CORE: Record<string, string> = { cloudflared: 'نفق المواقع والداشبورد (cloudflared)' };
const rule = (r: Partial<AlertRule> & Pick<AlertRule, 'id' | 'name' | 'source' | 'processName'>): AlertRule => ({
  enabled: true, connectionId: 'local', healthCheckId: '', threshold: 0, durationSeconds: 0, windowSeconds: 600, cooldownSeconds: 900, webhookUrl: '', ...r });
export const rulesFor = (name: string): AlertRule[] => {
  const label = CORE[name] || `المشروع ${name}`;
  return [
    rule({ id: `auto-offline-${name}`, name: `${label} متوقف`, source: 'offline', processName: name, durationSeconds: 180 }),
    rule({ id: `auto-restarts-${name}`, name: `${label} يطيح ويرجع بشكل متكرر`, source: 'restarts', processName: name, threshold: 5 }),
  ];
};

export function startAutoRules(monitoring: MonitoringService, options: { everyMs?: number; list?: () => Promise<any[]>; file?: string } = {}) {
  const file = options.file || configPath('monitoring-auto.json'), list = options.list || listProcesses;
  let seen: string[] = []; try { seen = JSON.parse(fs.readFileSync(file, 'utf8')).seen || []; } catch { /* first run */ }
  const save = () => { fs.writeFileSync(file + '.tmp', JSON.stringify({ seen }), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); };
  const change = (edit: (rules: AlertRule[]) => AlertRule[]) => {
    const { config } = monitoring.getSnapshot(); const rules = edit(config.rules);
    if (JSON.stringify(rules) !== JSON.stringify(config.rules)) monitoring.updateConfig({ ...config, rules });
  };
  const forget = (name: string) => { const ids = monitoring.forgetProcess(name); forgetAlerts(name, ids); if (seen.includes(name)) { seen = seen.filter(n => n !== name); save(); } };
  const sync = async () => {
    try {
      const running = (await list()).map(p => String(p?.name || '')), folder = (n: string) => fs.existsSync(path.join(APPS, n)), wanted = running.filter(n => n in CORE || (NAME_RE.test(n) && folder(n)));
      for (const n of seen.filter(n => !(n in CORE) && !running.includes(n) && !folder(n))) forget(n); // no program and no folder left: its alerts go too
      const added = [...new Set(wanted)].filter(n => !seen.includes(n)); if (!added.length) return;
      change(rules => { const add = added.flatMap(rulesFor).filter(r => !rules.some(x => x.id === r.id)); return rules.length + add.length > 100 ? rules : [...rules, ...add]; });
      seen.push(...added); save();
    } catch (e) { console.error('Automatic alert rules could not be updated:', (e as Error).message); }
  };
  registerTrace({
    key: 'rules', label: 'التنبيهات الخاصة فيه وسجلها',
    count: name => monitoring.countProcess(name) + forgetAlerts(name, [], true) + (seen.includes(name) ? 1 : 0),
    names: () => seen,
    remove: forget,
  });
  const first = setTimeout(sync, 8000), timer = setInterval(sync, options.everyMs ?? 60000); first.unref(); timer.unref();
  return Object.assign(() => { clearTimeout(first); clearInterval(timer); }, { sync });
}
