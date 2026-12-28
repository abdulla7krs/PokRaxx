// @group StartCheck : imported first by the server, before any other part reads its files (see files.ts)
import { checkConfig, checkDatabase, Findings, merge, nothing } from './files';

export let atStart: Findings = nothing();
try { atStart = merge(checkConfig(), checkDatabase(true)); for (const l of [...atStart.found, ...atStart.fixed, ...atStart.left]) console.error('[start check]', l); }
catch (e) { console.error('[start check] failed:', (e as Error).message); }
