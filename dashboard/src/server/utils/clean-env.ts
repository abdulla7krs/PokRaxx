// @group CleanEnv : environment for the commands the dashboard starts for a project.
// The dashboard's own settings (its secret, HOST/PORT, PM2's per-process variables) must never leak into a project:
// PM2 stores the caller's environment in the app it starts, so a leaked PORT=3101 would also break the project itself.
const DROP = /^(EZPM2GUI_|EZ_|EZRUN_|EZTERM_|pm_|axm_|PM2_(USAGE|JSON_PROCESSING|INTERACTOR_PROCESSING|DISCRETE_MODE|PROGRAMMATIC)$)/;
const DROP_EXACT = new Set(['HOST', 'PORT', 'NODE_APP_INSTANCE', 'unique_id', 'name', 'namespace', 'args', 'exec_mode', 'exec_interpreter', 'status',
  'instances', 'instance_var', 'node_args', 'autorestart', 'autostart', 'watch', 'vizion', 'vizion_running', 'restart_time', 'unstable_restarts', 'created_at',
  'kill_retry_time', 'kill_timeout', 'merge_logs', 'treekill', 'windowsHide', 'username', 'automation', 'pmx', 'filter_env', 'env', 'version', 'node_version', 'restart_delay', 'max_memory_restart',
  'cwd', 'exit_code', 'km_link', 'prev_restart_delay', 'stop_exit_codes', 'NODE_CHANNEL_FD', 'NODE_CHANNEL_SERIALIZATION_MODE']);
export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!DROP.test(k) && !DROP_EXACT.has(k) && v !== '{}') out[k] = v; // '{}' = PM2's empty settings for a program, under its name
  return { ...out, ...extra };
}
// what a program was given for itself: without the dashboard's settings and without what everything on this server inherits anyway
const PLACE = /^(PATH|HOME|USER|LOGNAME|SHELL|SHLVL|PWD|OLDPWD|LANG|LC_\w+|TERM|TMPDIR|PM2_HOME|_|npm_\w+)$/; // says where it runs, not what it is
export function ownEnv(env: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(env).filter(([k, v]) =>
    !DROP.test(k) && !PLACE.test(k) && (!DROP_EXACT.has(k) || k === 'HOST' || k === 'PORT') && process.env[k] !== v && typeof v !== 'object' && v !== '{}'));
}
