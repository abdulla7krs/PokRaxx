// The journey itself: which phone is there, what it needs, putting the server on it, and showing how far it is. The window only shows this.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { STEPS, type Answer, type Command, type FailCode, type Here, type Job, type Look, type PhoneInfo, type Plan, type State, type StepId } from '../shared';
import { Account } from './account';
import { Adb, CableError, type Device } from './adb';
import { Address } from './address';
import { brandOf, describe, isPhone, type UsbSeen } from './usb';

export const REMOTE = '/data/local/tmp/pokraxx', APPS = ['com.termux', 'com.termux.boot', 'com.termux.api'] as const;
const EST: Record<StepId, number> = { apps: 36, open: 15, send: 15, base: 60, ubuntu: 60, server: 2, start: 22, old: 12, wipe: 16, back: 4, away: 12 };
const PRINT = /^[A-Za-z0-9_-]{8,900}$/; // the number of a fingerprint
export class Stop extends Error { constructor(public code: FailCode, detail = '') { super(detail || code); } }
export interface Options { adb: string; payload: string; log: string; version: string; lang: 'ar' | 'en'; os: string; open: (url: string) => void; made?: Record<string, string[]>; keep?: (made: Record<string, string[]>) => void }
export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const fresh = (o: Options): State => ({ phone: { state: 'none', brand: 'other', name: '' }, look: null, job: null, link: { kind: null, stage: 'idle', url: '', why: '' }, finger: { stage: 'idle', url: '', until: 0, why: '' }, checks: [], checked: false, shelves: [], installed: false, keys: 0, account: { stage: 'closed', tunnels: [], why: '' }, prints: { stage: 'idle', list: [], why: '' }, dash: 'idle', lang: o.lang, version: o.version, os: o.os });

export class Engine extends EventEmitter {
  s: State; adb: Adb; address: Address; account: Account; tunnel = ''; private done = new Set<StepId>(); private plan: Plan | null = null; private kept = false; private skipped = false; private devs: Device[] = []; private usb: UsbSeen[] = []; private names = new Map<string, PhoneInfo>(); private settle: NodeJS.Timeout | null = null; private said: string[] = []; private halt: (() => void) | null = null; private halted = false; private spent: Partial<Record<StepId, number>> = {};
  password = ''; private video: { on: boolean; stop?: () => void } = { on: false }; port = 0; info = { arch: 'arm64', unpacked: 8e8, total: 3e8, dash: '' };
  constructor(public o: Options) { super(); this.s = fresh(o); this.adb = new Adb(o.adb); this.address = new Address(this); this.account = new Account(this); try { this.info = { ...this.info, ...JSON.parse(fs.readFileSync(path.join(o.payload, 'info.json'), 'utf8')) }; } catch { /* checked when it is needed */ } }
  begin() { fs.mkdirSync(path.dirname(this.o.log), { recursive: true }); this.log(`PokRaxx ${this.o.version}, ${this.o.os}`); }
  // only once the owner has accepted the warning: before that, no phone on this computer is asked anything
  private finding = false; private find() { if (this.finding) return; this.finding = true; this.adb.track(d => { this.devs = d; this.look4(); }); }
  end() { this.video.on = false; this.video.stop?.(); this.halt?.(); this.adb.end(); }
  set(p: Partial<State>) { this.s = { ...this.s, ...p }; this.emit('state', this.s); }
  log(t: string) { try { fs.appendFileSync(this.o.log, `${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${t}\n`); } catch { /* the log is not worth stopping for */ } }
  say(l: string) { const t = l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd(); if (!t) return; this.said.push(t); if (this.said.length > 200) this.said.splice(0, 60); this.log(t); this.emit('lines', this.said); }

  // ---- which phone ----
  seen(list: UsbSeen[]) { this.usb = list; this.look4(); }
  private look4() { // a phone that is being plugged in changes its mind a few times within a second
    const real = this.devs.filter(d => d.serial), ready = real.filter(d => d.state === 'device'); let p: PhoneInfo;
    if (real.length > 1) p = { state: 'many', brand: 'other', name: '' }; else if (ready.length) { const d = ready[0]; this.adb.serial = d.serial; const k = this.names.get(d.serial); if (!k) { void this.know(d); return; } p = k; }
    else if (real.length) p = { state: real[0].state === 'offline' ? 'offline' : 'asks', serial: real[0].serial, ...this.guess(real[0].model) }; else { const u = this.usb.find(isPhone); p = u ? { state: 'seen', ...describe(u) } : { state: 'none', brand: 'other', name: '' }; }
    if (this.settle) clearTimeout(this.settle); const was = this.s.phone; if (JSON.stringify(was) === JSON.stringify(p)) return; const wait = p.state === 'none' ? 900 : p.state === 'offline' ? 3500 : 250;
    this.settle = setTimeout(() => { this.log(`phone: ${p.state} ${p.name}`); this.set({ phone: p, ...(p.state === 'ready' && was.serial !== p.serial ? { look: null } : {}) }); }, wait);
  }
  private guess(model: string) { const u = this.usb.find(isPhone); return u ? describe(u) : { brand: 'other' as const, name: model || 'Android' }; }
  private async know(d: Device) {
    try {
      const t = await this.adb.text('for p in ro.product.manufacturer ro.product.brand ro.product.marketname ro.product.vendor.marketname ro.config.marketing_name ro.vendor.oplus.market.name ro.product.model ro.build.version.release ro.build.version.sdk ro.product.cpu.abi; do echo "$p=$(getprop $p)"; done'), g = (k: string) => (new RegExp(`^${k.replace(/\./g, '\\.')}=(.*)$`, 'm').exec(t)?.[1] || '').trim();
      const maker = g('ro.product.manufacturer'), sold = g('ro.product.marketname') || g('ro.product.vendor.marketname') || g('ro.config.marketing_name') || g('ro.vendor.oplus.market.name'), model = g('ro.product.model'), name = sold || (/samsung/i.test(maker) ? `Samsung ${model}` : model) || 'Android';
      this.names.set(d.serial, { state: 'ready', serial: d.serial, brand: brandOf(`${maker} ${g('ro.product.brand')}`), name, android: g('ro.build.version.release'), sdk: Number(g('ro.build.version.sdk')) || 0, abi: g('ro.product.cpu.abi') }); this.look4();
    } catch { setTimeout(() => this.look4(), 900); }
  }

  // ---- what the window asks for ----
  async act(c: Command): Promise<Answer> {
    try {
      switch (c.do) {
        case 'lang': this.set({ lang: c.lang }); this.emit('lang', c.lang); return { ok: true };
        case 'find': this.find(); return { ok: true };
        case 'look': await this.check(); return { ok: true };
        case 'install': if (this.s.job?.on) return { ok: false }; if (typeof c.password !== 'string' || c.password.length < 8 || c.password.length > 200) return { ok: false, why: 'password' }; this.password = c.password; this.plan = null; this.done.clear(); this.said = []; this.spent = {}; void this.install(); return { ok: true };
        case 'plan': { if (this.s.job?.on || !['renew', 'fresh', 'gone'].includes(c.plan)) return { ok: false }; if (c.plan === 'fresh' && (typeof c.password !== 'string' || c.password.length < 8 || c.password.length > 200)) return { ok: false, why: 'password' }; this.password = c.plan === 'fresh' ? c.password! : ''; this.plan = c.plan; this.done.clear(); this.skipped = false; this.said = []; this.spent = {}; this.set({ job: null, finger: { stage: 'idle', url: '', until: 0, why: '' }, checks: [], checked: false }); void this.install(); return { ok: true }; }
        case 'skip': this.skipped = true; this.account.cancel(); return { ok: true };
        case 'account': void this.accounts(); return { ok: true };
        case 'drop': if (typeof c.name !== 'string' || !c.name) return { ok: false }; void this.accounts(async () => { await this.account.drop(c.id, c.name); await this.forgot(c.id); }); return { ok: true };
        case 'drophost': void this.accounts(() => this.account.dropHost(String(c.id), String(c.host))); return { ok: true };
        case 'dropold': { const l = this.s.account.tunnels.filter(t => t.ours && !t.now && t.state !== 'on').map(t => t.id); void this.accounts(async () => { for (const id of l) { await this.account.drop(id); this.unmade(id); } }); return { ok: true }; }
        case 'take': void this.address.take(String(c.name)); return { ok: true };
        case 'prints': void this.fingers(); return { ok: true };
        case 'dropprint': if (!PRINT.test(c.id)) return { ok: false }; void this.fingers(`key-drop ${c.id}`); return { ok: true };
        case 'nameprint': { const n = String(c.name).replace(/\s+/g, ' ').trim().slice(0, 40); if (!PRINT.test(c.id) || !n) return { ok: false }; void this.fingers(`key-name ${c.id}`, `${n}\n`); return { ok: true }; }
        case 'dashup': if (this.s.dash !== 'busy' && !this.s.job?.on) void this.dashup(); return { ok: true };
        case 'newname': this.set({ link: { kind: null, stage: 'idle', url: '', why: '' }, finger: { stage: 'idle', url: '', until: 0, why: '' } }); return { ok: true };
        case 'pause': await this.part(c.on ? 'link-pause' : 'link-go', () => undefined); await this.check(); return { ok: true };
        case 'again': if (this.s.job?.on) return { ok: false }; void this.install(); return { ok: true };
        case 'stop': this.halted = true; this.halt?.(); return { ok: true };
        case 'video': this.watch(c.on); return { ok: true };
        case 'link': void this.address.link(c); return { ok: true };
        case 'unlink': this.address.cancel(); return { ok: true };
        case 'finger': void this.address.finger(); return { ok: true };
        case 'check': void this.address.checks(); return { ok: true };
        case 'open': return await this.show(c.what);
        default: return { ok: false };
      }
    } catch (e) { this.log(`! ${c.do}: ${(e as Error).message}`); return { ok: false, why: (e as Error).message }; }
  }
  private async show(what: string): Promise<Answer> {
    const urls: Record<string, string> = { youtube: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${this.s.phone.name || 'Android'} ${this.s.lang === 'ar' ? 'تفعيل تصحيح USB خيارات المطور' : 'enable USB debugging'}`)}`, ngrok: 'https://dashboard.ngrok.com/get-started/your-authtoken', cloudflare: 'https://dash.cloudflare.com/', address: this.s.link.url, site: 'https://abdullahkrs.com/', lock: this.account.locks };
    if (what === 'log' || what === 'licences') { this.emit(`show${what}`); return { ok: true }; } if (what === 'dashboard') { await this.reach(); this.o.open(`http://localhost:${this.port}/`); return { ok: true }; } if (!urls[what]) return { ok: false }; this.o.open(urls[what]); return { ok: true };
  }

  // the phone's half of this app, sent again when it is not there or older
  private sure = ''; private looked = ''; async ensure() { const k = `${this.adb.serial}/${this.o.version}`; if (this.sure === k) return; await this.adb.text(`mkdir -p ${REMOTE} && chmod 755 ${REMOTE}`); await this.adb.push(path.join(this.o.payload, 'setup.sh'), `${REMOTE}/setup.sh`, 0o644, () => undefined); this.sure = k; }
  // one part of the phone's half. Lines that begin with @ are for this app and never reach the log
  async part(what: string, on: (word: string, rest: string) => void, input?: string, stop?: (f: (() => void) | null) => void): Promise<void> { let why = ''; const r = await this.adb.run(this.setup(what), { input, stop, line: l => { if (l.startsWith('@fail ')) why = l.split(' ').slice(2).join(' '); else if (l.startsWith('@')) { const [w, ...x] = l.slice(1).split(' '); on(w, x.join(' ')); } else this.say(l); } }).finally(() => stop?.(null)); if (why || r.code !== 0) throw new Error(why || 'unknown'); }
  // which tunnels were made for which phone: the phone itself forgets it when it is wiped
  made(id: string, host: string) { const m = { ...(this.o.made || {}) }, k = this.adb.serial; m[k] = [...new Set([...(m[k] || []), id])]; this.o.made = m; this.o.keep?.(m); this.tunnel = id; this.log(`made ${host}`); }
  private unmade(id: string) { const m = { ...(this.o.made || {}) }, k = this.adb.serial; m[k] = (m[k] || []).filter(x => x !== id); this.o.made = m; this.o.keep?.(m); if (this.tunnel === id) this.tunnel = ''; }

  // ---- is this phone good enough ----
  setup(part: string, env = ''): string { return this.adb.inTermux(`files/usr/bin/bash -c ${Adb.quote(`PX_VERSION=${this.o.version}${env ? ' ' + env : ''} exec files/usr/bin/bash ${REMOTE}/setup.sh ${part}`)}`); }
  async check() {
    this.set({ look: null }); const p = this.s.phone, a = this.adb; if (p.state !== 'ready') throw new CableError('no phone'); const t = await a.text('df -k /data/local/tmp | tail -n 1; echo :px:; dumpsys battery | grep -E "level|powered: true"; echo :px:; ping -c 1 -W 3 1.1.1.1 >/dev/null 2>&1 && echo online; echo :px:; pm path com.termux; dumpsys package com.termux | grep -m1 -o DEBUGGABLE', 30000), [df = '', bat = '', net = '', app = ''] = t.split(':px:').map(x => x.trim());
    const free = Number(df.split(/\s+/)[3]) / 1048576 || 0, level = Number(/level: (\d+)/.exec(bat)?.[1] || 100), has = /^package:/m.test(app), ours = has && /DEBUGGABLE/.test(app); let used = '', server: Look['server'] = 'none', where: Here | null = null; this.kept = false; if (ours) this.kept = /kept-here/.test((await a.run(a.inTermux(`/system/bin/sh -c ${Adb.quote('[ -f files/px-keep/ok ] && echo kept-here')}`), { timeout: 8000 }).catch(() => ({ out: '' }))).out);
    if (ours) { // the script itself is not on the phone yet at the first look, so it is sent as text
      const script = fs.readFileSync(path.join(this.o.payload, 'setup.sh'), 'utf8'), r = await a.run(a.inTermux(`files/usr/bin/bash -s state`), { input: script, timeout: 20000 }).catch(() => ({ code: 1, out: '' })); const g = (k: string) => new RegExp(`^${k} (.*)$`, 'm').exec(r.out)?.[1].trim() || ''; used = g('used'); if (/^server pokraxx/m.test(r.out)) server = 'here'; else if (/^server other/m.test(r.out)) server = 'elsewhere'; const l = /^link (\S+)/m.exec(r.out)?.[1]; this.tunnel = g('tunnel'); if (server === 'here') { where = { projects: g('projects').split(' ').filter(Boolean), kind: l || '', host: g('host'), tunnel: g('tunnel'), paused: g('paused') === 'yes', newer: this.newer(g('dash')) }; if (l) this.address.known(l); }
    }
    const items: Look['items'] = [{ id: 'android', mark: (p.sdk || 0) >= 26 ? 'ok' : 'bad', value: p.android || '?' }, { id: 'cpu', mark: p.abi === (this.info.arch === 'arm64' ? 'arm64-v8a' : 'x86_64') ? 'ok' : 'bad', value: p.abi === 'arm64-v8a' || p.abi === 'x86_64' ? 'cpu64' : 'cpu32' }, { id: 'space', mark: free >= 5 ? 'ok' : free >= 3.5 ? 'warn' : 'bad', value: `${free >= 10 ? Math.round(free) : free.toFixed(1)} GB` }, { id: 'battery', mark: level >= 15 || /powered/.test(bat) ? 'ok' : 'warn', value: `${level}%` }, { id: 'net', mark: /online/.test(net) ? 'ok' : 'warn', value: /online/.test(net) ? 'yes' : 'no' }, { id: 'termux', mark: (has && !ours) || used || server === 'elsewhere' ? 'bad' : 'ok', value: has && !ours ? 'other' : used || server === 'elsewhere' ? 'used' : 'free' }];
    this.log(`look: ${items.map(i => `${i.id} ${i.mark} ${i.value}`).join(', ')}; server ${server}`); this.looked = a.serial; this.set({ look: { fine: items.every(i => i.mark !== 'bad'), items, server, here: where }, installed: server === 'here' });
  }

  // ---- the installation ----
  // whatever the window asks for: only the phone that was looked at, and never one with a server or a Termux that this app did not make
  private async guard(goesOn: boolean) { if (this.plan && !this.done.has('wipe')) { await this.check(); if (this.s.look?.server !== 'here') throw new Stop('used', 'no PokRaxx server on this phone'); return; } const l = this.s.look; if (!l || this.looked !== this.adb.serial || l.server !== 'none') await this.check(); const n = this.s.look; if (n?.server === 'here') throw new Stop('used', 'PokRaxx runs on it already'); const bad = (n?.items || []).filter(i => i.mark === 'bad' && !(goesOn && i.id === 'space')).map(i => i.id); if (!n || bad.length) throw new Stop(bad[0] === 'space' ? 'space' : 'used', bad.join(' ')); }
  private job(p: Partial<Job>) { this.set({ job: { ...(this.s.job as Job), ...p } }); }
  private async install() {
    this.halted = false; const a = this.adb, goesOn = !!this.s.job?.fail, t0 = Date.now() - (this.s.job?.fail ? this.s.job.spent * 1000 : 0); const plan = this.plan, steps: StepId[] = plan === 'gone' ? ['old', 'wipe', 'away'] : [...(plan ? (['old', 'wipe'] as StepId[]) : []), ...STEPS.flatMap(k => (k === 'server' && (plan === 'renew' || (!plan && this.kept)) ? (['back', k] as StepId[]) : [k]))]; this.set({ job: { on: true, plan, steps, step: steps[0], part: 0, all: 0, spent: 0, left: null, asks: null, line: '', fail: null }, installed: false }); let began = Date.now(), left = steps.reduce((x, k) => x + EST[k], 0), pace = 1;
    const total = () => steps.reduce((x, k) => x + EST[k], 0), idx = () => steps.indexOf(this.s.job!.step), real = () => { const now = (Date.now() - began) / 1000, k = this.s.job!.step, p = this.s.job!.part, guess = EST[k] * pace, mine = p > 0.06 ? (now / p) * (1 - p) * Math.min(1, p * 2) + Math.max(guess - now, guess * (1 - p)) * (1 - Math.min(1, p * 2)) : Math.max(guess * 0.12, guess - now); return mine + steps.slice(idx() + 1).reduce((x, s) => x + EST[s] * pace, 0); };
    const tick = setInterval(() => { left = Math.max(1, left - 0.5); left += (real() - left) * 0.05; const done = steps.slice(0, idx()).reduce((x, s) => x + EST[s], 0); this.job({ spent: (Date.now() - t0) / 1000, left, all: Math.min(0.995, Math.max(this.s.job!.all, (done + EST[this.s.job!.step] * this.s.job!.part) / total())) }); }, 500);
    const step = async (k: StepId, f: (part: (x: number) => void) => Promise<void>) => { if (this.done.has(k)) return; if (this.halted) throw new Stop('stopped'); began = Date.now(); this.job({ step: k, part: 0 }); this.log(`-- ${k}`); await f(x => { if (this.s.job && x > this.s.job.part) this.job({ part: Math.min(1, x) }); }); const took = (Date.now() - began) / 1000; this.spent[k] = took; if (took > 2 && EST[k] > 8) pace = Math.min(3.5, Math.max(0.3, pace * 0.35 + (took / EST[k]) * 0.65)); this.job({ part: 1 }); this.log(`-- ${k} took ${took.toFixed(1)} s`); };
    try {
      await this.guard(goesOn); if (!fs.existsSync(path.join(this.o.payload, 'ubuntu.tar.zst'))) throw new Stop('damaged', 'the server files are missing in the app');
      if (plan) { await step('old', p => this.old(p)); this.done.add('old'); await step('wipe', p => this.wipe(p)); this.done.add('wipe'); }
      if (plan === 'gone') { await step('away', p => this.away(p)); clearInterval(tick); this.job({ on: false, all: 1, left: 0 }); this.set({ look: null, installed: false }); this.log('everything is gone'); return; }
      await step('apps', p => this.apps(p)); await step('open', p => this.openTermux(p)); await step('send', p => this.send(p));
      await step('base', p => this.phone('base', p)); await step('ubuntu', p => this.phone('ubuntu', p)); if (steps.includes('back')) await step('back', p => this.phone('back', p)); await step('server', p => this.phone('server', p)); await step('start', p => this.wake(p)); clearInterval(tick);
      await a.text(`rm -rf ${REMOTE}/ubuntu.tar.zst ${REMOTE}/debs ${REMOTE}/apps`).catch(() => ''); this.job({ on: false, all: 1, left: 0, spent: (Date.now() - t0) / 1000 }); this.log(`installed in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(this.spent)}`); this.set({ installed: true }); void this.shelves(); if (plan === 'renew') void this.relink();
    } catch (e) {
      clearInterval(tick); const err = e as Error; let code: FailCode = this.halted ? 'stopped' : err instanceof Stop ? err.code : err instanceof CableError ? 'cable' : 'unknown'; if (code === 'unknown' && this.devs.length === 0) code = 'cable'; this.log(`! ${code}: ${err.message}`); this.job({ on: false, asks: null, fail: { code, detail: err.message }, left: null });
    } finally { void a.run('svc power stayon false').catch(() => undefined); }
  }
  // ---- a server that is there already ----
  private had: Here | null = null; private stays = false;
  private async old(part: (x: number) => void) { // the names and tunnels of this phone's server, in the owner's account
    this.had = this.s.look?.here || null; this.stays = this.had?.kind === 'ngrok'; const ids = [...new Set([this.had?.tunnel || '', ...(this.o.made?.[this.adb.serial] || [])])].filter(Boolean); if (!ids.length) return; await this.ensure();
    if (!this.account.open) { this.job({ asks: 'browser' }); const ok = !this.skipped && (await this.account.approve()); this.job({ asks: null }); if (this.halted) throw new Stop('stopped'); if (!ok) { this.stays = true; this.say('the old address stays in your account'); return; } }
    let i = 0; for (const id of ids) { this.say('deleting the old address'); try { await this.account.drop(id); this.unmade(id); } catch (x) { this.stays = true; this.log(`! ${(x as Error).message}`); this.say('an old address could not be deleted'); } part(++i / ids.length); }
  }
  private async wipe(part: (x: number) => void) { // only a Termux that carries this app's own mark
    const a = this.adb, ours = "[ -f files/home/.pokraxx/ours ]"; await this.ensure(); await this.phone('stop', () => undefined); part(0.3); if (this.plan === 'renew') await this.phone(this.stays ? 'keep address' : 'keep', () => undefined); part(0.45); await a.text('am force-stop com.termux.boot; am force-stop com.termux'); await sleep(800);
    const r = await a.run(a.inTermux(`/system/bin/sh -c ${Adb.quote(`${ours} || exit 9; ${this.plan === 'renew' ? '[ -f files/px-keep/ok ] || exit 8; ' : ''}/system/bin/chmod -R u+rwX files/usr/var/lib 2>/dev/null; /system/bin/rm -rf files/usr${this.plan === 'renew' ? '' : ' files/px-keep*'}; /system/bin/rm -rf files/home; [ ! -e files/usr ] && [ ! -e files/home ]`)}`), { timeout: 180000 }); if (r.code !== 0) { this.log(r.out.split('\n').slice(-3).join(' | ')); throw new Stop('unknown', `the old server could not be taken away (${r.code})`); } this.sure = ''; this.tunnel = ''; this.set({ installed: false, keys: 0, link: { kind: null, stage: 'idle', url: '', why: '' } });
  }
  private async away(part: (x: number) => void) { // the three apps, and what Android was told about them
    const a = this.adb; for (const c of ['settings delete global settings_enable_monitor_phantom_procs', 'device_config delete activity_manager max_phantom_processes', 'device_config set_sync_disabled_for_tests none', ...APPS.map(p => `dumpsys deviceidle whitelist -${p}`)]) await a.run(c, { timeout: 8000 }).catch(() => undefined); part(0.2); let i = 0;
    for (const app of [...APPS].reverse()) { const there = async () => /^package:/m.test(await a.text(`pm path ${app}`)); if (await there()) { await a.run(`pm uninstall ${app}`, { timeout: 30000 }).catch(() => undefined); for (let t = 0; await there(); t++) { if (this.halted) throw new Stop('stopped'); if (t > 150) throw new Stop('refused', app); if (t % 40 === 0) { this.job({ asks: 'remove', line: app === 'com.termux' ? 'Termux' : app === 'com.termux.boot' ? 'Termux:Boot' : 'Termux:API' }); await a.text(`am start -a android.intent.action.DELETE -d package:${app}`).catch(() => ''); } await sleep(1500); } } part(0.2 + (++i / 3) * 0.75); }
    this.job({ asks: null, line: '' }); await a.text(`rm -rf ${REMOTE} /sdcard/Download/PokRaxx`).catch(() => ''); this.sure = '';
  }
  // the same address as before, without another question
  private async relink() { const h = this.had; if (!h?.kind) return; await sleep(500); if (this.stays || h.kind === 'ngrok') { this.address.known(h.kind); return; } void this.address.link(h.kind === 'cloudflare' ? { do: 'link', kind: 'cloudflare', name: h.host.split('.')[0] || 'server' } : { do: 'link', kind: 'quick' }); }
  private async accounts(work?: () => Promise<void>) { const put = (p: Partial<State['account']>) => this.set({ account: { ...this.s.account, ...p } }); try { if (!this.account.open) { put({ stage: 'browser', why: '' }); if (!(await this.account.approve())) throw new Error('not approved'); } put({ stage: 'busy' }); if (work) { await work(); await sleep(700); } put({ stage: 'open', tunnels: await this.account.tunnels() }); } catch (x) { this.log(`! account: ${(x as Error).message}`); put({ stage: 'failed', why: (x as Error).message }); } }
  // the tunnel of this very server is gone: the phone lets go of it as well
  private async forgot(id: string) { if (id === this.tunnel) { await this.part('unlink', () => undefined); const l = this.s.look; this.set({ link: { kind: null, stage: 'idle', url: '', why: '' }, keys: 0, ...(l?.here ? { look: { ...l, here: { ...l.here, kind: '', host: '', tunnel: '', paused: false } } } : {}) }); } this.unmade(id); }
  // the fingerprints: read again after every change, so the page shows what the phone really has
  private async fingers(work?: string, input?: string) {
    const put = (p: Partial<State['prints']>) => this.set({ prints: { ...this.s.prints, ...p } }), list: State['prints']['list'] = []; put({ stage: 'busy', why: '' });
    try { await this.ensure(); if (work) { await this.part(work, () => undefined, input); this.log(`${work.split(' ')[0]} done`); } await this.part('keys', (w, x) => { if (w !== 'key') return; const [id, made, used, ...n] = x.split(' '); if (PRINT.test(id)) list.push({ id, made: Number(made) || 0, used: Number(used) || 0, name: n.join(' ').slice(0, 40) }); }); put({ stage: 'open', list: list.sort((p, q) => q.used - p.used) }); this.set({ keys: list.length }); }
    catch (x) { this.log(`! fingerprints: ${(x as Error).message}`); put({ stage: 'failed', why: (x as Error).message }); }
  }
  // the dashboard on the phone is older than the one that comes with this app
  private newer(has: string) { const n = (v: string) => Number(/-abdullah\.(\d+)$/.exec(v)?.[1] || 0); return n(has) > 0 && n(has) < n(this.info.dash); }
  private async dashup() {
    this.set({ dash: 'busy' }); try { await this.ensure(); const a = this.adb; await a.text(`mkdir -p ${REMOTE}/files && chmod 755 ${REMOTE}/files`); for (const f of ['SUMS', 'files/dashboard.tgz']) await a.push(path.join(this.o.payload, f), `${REMOTE}/${f}`, 0o644, () => undefined); await this.part('dash restart', () => undefined);
      this.port = 0; for (let i = 0; ; i++) { const s = await this.reach().then(() => this.ask('GET', '/api/auth/status')).catch(() => null); if (s?.code === 200) break; if (i > 60) throw new Error('the dashboard did not answer'); await sleep(1500); } this.set({ dash: 'idle' }); await this.check(); }
    catch (x) { this.log(`! dashboard: ${(x as Error).message}`); this.set({ dash: 'failed' }); }
  }

  private async apps(part: (x: number) => void) {
    const a = this.adb; await a.run('svc power stayon usb; input keyevent KEYCODE_WAKEUP').catch(() => undefined); await a.text(`mkdir -p ${REMOTE}/apps && chmod 755 ${REMOTE} ${REMOTE}/apps`); let i = 0; const refused: string[] = [];
    for (const app of APPS) {
      const f = path.join(this.o.payload, 'apps', `${app}.apk`), size = fs.statSync(f).size; if (/^package:/m.test(await a.text(`pm path ${app}`))) { this.say(`${app} is there already`); part(++i / 3); continue; }
      let moved = 0; await a.push(f, `${REMOTE}/apps/${app}.apk`, 0o644, n => { moved += n; part((i + (moved / size) * 0.5) / 3); }, () => this.halted); if (refused.length) { refused.push(app); continue; } this.say(`installing ${app}`); const r = await a.run(`pm install -r ${REMOTE}/apps/${app}.apk`, { timeout: 180000 }); if (/Success/.test(r.out)) { part(++i / 3); continue; }
      this.say(`the phone said: ${r.out.split('\n').pop()}`); if (/NO_MATCHING_ABIS|OLDER_SDK|INSUFFICIENT_STORAGE/.test(r.out)) throw new Stop(/STORAGE/.test(r.out) ? 'space' : 'refused', r.out); refused.push(app);
    }
    for (const app of refused) { // some makers only let the owner install, with his finger: the file is opened on the phone's own screen
      const name = `PokRaxx-${app === 'com.termux' ? '1-Termux' : app === 'com.termux.boot' ? '2-Boot' : '3-API'}.apk`; await a.text(`mkdir -p /sdcard/Download/PokRaxx && cp ${REMOTE}/apps/${app}.apk /sdcard/Download/PokRaxx/${name}`); this.job({ asks: 'tap', line: name }); let asked = 0;
      for (let t = 0; ; t++) { if (this.halted) throw new Stop('stopped'); if (/^package:/m.test(await a.text(`pm path ${app}`))) break; if (t * 2 > 600) throw new Stop('refused', app); if (t % 45 === 0 && asked++ < 6) await this.offer(name); await sleep(2000); } this.say(`${app} installed by hand`); part(++i / 3);
    }
    this.job({ asks: null, line: '' }); await a.text('rm -rf /sdcard/Download/PokRaxx').catch(() => '');
  }
  private async offer(name: string) { // through the phone's own list of files, the way its file manager does it
    const a = this.adb, f = `/sdcard/Download/PokRaxx/${name}`; await a.text(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://${f} >/dev/null 2>&1; content call --uri content://media --method scan_file --arg ${f} >/dev/null 2>&1`).catch(() => ''); const id = /_id=(\d+)/.exec(await a.text(`content query --uri content://media/external/file --projection _id --where "_data LIKE '%/PokRaxx/${name}'"`).catch(() => ''))?.[1];
    const r = await a.text(id ? `am start --grant-read-uri-permission -a android.intent.action.VIEW -t application/vnd.android.package-archive -d content://media/external/file/${id} 2>&1` : `am start -a android.intent.action.VIEW -t application/vnd.android.package-archive -d file://${f} 2>&1`).catch(() => ''); this.say(`waiting for the owner to accept ${name}`); this.log(r);
  }
  private async openTermux(part: (x: number) => void) {
    const a = this.adb; if (!/DEBUGGABLE/.test(await a.text('dumpsys package com.termux | grep -m1 -o DEBUGGABLE'))) throw new Stop('used', 'Termux is from another store'); let up = false;
    const ready = async () => /^ready/m.test((await a.run(a.inTermux(`files/usr/bin/bash -c '[ -x files/usr/bin/dpkg ] && [ -x files/usr/bin/apt-get ] && [ ! -e files/usr/etc/profile.d/01-termux-bootstrap-second-stage-fallback.sh ] && echo ready'`), { timeout: 8000 }).catch(() => ({ out: '' }))).out);
    if (await ready()) { part(0.9); up = true; } else { this.say('opening Termux, it unpacks itself the first time'); await a.text('am start -n com.termux/.app.TermuxActivity'); for (let i = 0; i < 90 && !up; i++) { if (this.halted) throw new Stop('stopped'); await sleep(1500); part(Math.min(0.9, i / 14)); up = await ready(); if (i === 25 || i === 50) await a.text('input keyevent KEYCODE_WAKEUP; am start -n com.termux/.app.TermuxActivity').catch(() => ''); } }
    if (!up) throw new Stop('termux'); await sleep(800);
  }
  private async send(part: (x: number) => void) {
    const a = this.adb, all = fs.readFileSync(path.join(this.o.payload, 'SUMS'), 'utf8').split('\n').filter(Boolean).map(l => l.slice(66)).filter(f => !f.startsWith('apps/')), size = (f: string) => fs.statSync(path.join(this.o.payload, f)).size, total = all.reduce((x, f) => x + size(f), 0); await a.text(`mkdir -p ${REMOTE}/debs ${REMOTE}/files/bin && chmod 755 ${REMOTE} ${REMOTE}/debs ${REMOTE}/files ${REMOTE}/files/bin`);
    const there = new Map((await a.text(`cd ${REMOTE} && find . -type f -exec stat -c '%s %n' {} +`).catch(() => '')).split('\n').map(l => { const i = l.indexOf(' '); return [l.slice(i + 1).replace(/^\.\//, ''), Number(l.slice(0, i))] as const; })); let moved = 0; this.say(`sending ${Math.round(total / 1e6)} MB over the cable`); await a.push(path.join(this.o.payload, 'SUMS'), `${REMOTE}/SUMS`, 0o644, () => undefined);
    for (const f of all) { const n = size(f); if (n > 1e5 && there.get(f) === n) { moved += n; part(moved / total); continue; } await a.push(path.join(this.o.payload, f), `${REMOTE}/${f}`, 0o644, x => { moved += x; part(moved / total); }, () => this.halted); }
    // the phone shows on its own screen what happens from now on
    await a.run(this.setup('view'), { timeout: 15000 }); await a.text('am force-stop com.termux; am start -n com.termux/.app.TermuxActivity').catch(() => '');
  }
  private async phone(name: string, part: (x: number) => void) {
    let fail: Stop | null = null; const r = await this.adb.run(this.setup(name), { stop: f => { this.halt = f; }, line: l => { if (l.startsWith('@part ')) part(Number(l.slice(6)) || 0); else if (l.startsWith('@fail ')) { const [, code, ...why] = l.split(' '); fail = new Stop(code as FailCode, why.join(' ')); } else this.say(l); } }).finally(() => { this.halt = null; });
    if (this.halted) { await this.adb.run(this.adb.inTermux(`files/usr/bin/pkill -f ${REMOTE}/setup.sh`), { timeout: 8000 }).catch(() => undefined); throw new Stop('stopped'); } if (fail) { if ((fail as Stop).code === 'damaged') await this.adb.text(`rm -rf ${REMOTE}/ubuntu.tar.zst ${REMOTE}/debs`).catch(() => ''); throw fail; } if (r.code !== 0) throw new Stop('unknown', `${name} ended with ${r.code}`);
  }
  private async wake(part: (x: number) => void) {
    const a = this.adb; this.say('letting Android keep the server running');
    for (const c of ['settings put global settings_enable_monitor_phantom_procs false', 'device_config set_sync_disabled_for_tests persistent', 'device_config put activity_manager max_phantom_processes 2147483647', ...APPS.flatMap(p => [`dumpsys deviceidle whitelist +${p}`, `cmd appops set ${p} RUN_ANY_IN_BACKGROUND allow`, ...(this.s.phone.brand === 'xiaomi' ? [10008, 10017, 10020, 10021].map(n => `cmd appops set ${p} ${n} allow`) : [])])]) await a.run(c, { timeout: 8000 }).catch(() => undefined);
    part(0.15); await a.text('am force-stop com.termux; am start -n com.termux.boot/.BootActivity').catch(() => ''); await sleep(1500); await a.text('am start -n com.termux/.app.TermuxActivity');
    this.port = 0; for (let i = 0; ; i++) { if (this.halted) throw new Stop('stopped'); if (i > 150) throw new Stop('unknown', 'the dashboard did not answer'); part(0.15 + Math.min(0.7, i / 40)); const s = await this.reach().then(() => this.ask('GET', '/api/auth/status')).catch(() => null); if (s?.code === 200) break; await sleep(1500); }
    const st = await this.ask('GET', '/api/auth/status'), set = JSON.parse(st.text).passwordSet === true; if (set && (this.plan === 'renew' || (!this.plan && this.kept))) { this.say('your projects are back, and your password is the same'); part(0.95); await a.run(this.setup('started'), { timeout: 15000 }); return; } if (!set && !this.password) throw new Stop('password', 'none'); if (!set) { const r = await this.ask('POST', '/api/auth/set', { password: this.password }); if (r.code !== 200) throw new Stop('password', `${r.code}`); } const v = await this.ask('POST', '/api/auth/verify', { password: this.password }); if (v.code !== 200) throw new Stop('password', `${v.code}`); this.say('the dashboard answers, and only with the password'); part(0.95); await a.run(this.setup('started'), { timeout: 15000 });
  }
  // the dashboard, through the cable
  get dash() { return 3101; }
  async reach(): Promise<number> { if (this.port && (await this.ask('GET', '/api/auth/status').catch(() => null))) return this.port; this.port = await this.adb.forward(this.dash, 0); return this.port; }
  ask(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ code: number; text: string; headers: http.IncomingHttpHeaders }> { return new Promise((ok, no) => { const b = body === undefined ? null : Buffer.from(JSON.stringify(body)), r = http.request({ host: '127.0.0.1', port: this.port, path: url, method, headers: { ...(b ? { 'Content-Type': 'application/json', 'Content-Length': b.length } : {}), ...headers }, timeout: 15000 }, x => { let t = ''; x.setEncoding('utf8'); x.on('data', d => { t += d; }); x.on('end', () => ok({ code: x.statusCode || 0, text: t, headers: x.headers })); }); r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', no); r.end(b || undefined); }); }
  async shelves() { const r = await this.adb.run(this.setup('programs'), { timeout: 20000 }).catch(() => null); if (r) this.set({ shelves: r.out.split('\n').filter(l => /^(ok|off|bad) /.test(l)).map(l => l.split(' ')[0] as 'ok' | 'off' | 'bad') }); }

  // ---- the phone's own screen, live ----
  private watch(on: boolean) { if (this.video.on === on) return; this.video.on = on; if (!on) { this.video.stop?.(); return; } void (async () => {
    let bad = 0; const size = /(\d+)x(\d+)/.exec(await this.adb.text('wm size | tail -n 1').catch(() => '')), w = Number(size?.[1] || 1080), h = Number(size?.[2] || 2400), k = Math.min(1, 1280 / Math.max(w, h)), dim = `${Math.round((w * k) / 8) * 8}x${Math.round((h * k) / 8) * 8}`;
    while (this.video.on && bad < 4) { const t = Date.now(); let n = 0; try { const s = await this.adb.raw(`screenrecord --output-format=h264 --size ${dim} --bit-rate 3000000 --time-limit 170 - 2>/dev/null`); this.video.stop = () => s.destroy(); await new Promise<void>(r => { s.on('data', (d: Buffer) => { n += d.length; this.emit('video', d); }); s.on('close', () => r()); s.on('error', () => r()); }); } catch { /* the phone may be away for a moment */ } this.emit('video', null); bad = n > 20000 || Date.now() - t > 30000 ? 0 : bad + 1; if (this.video.on) await sleep(500); } if (bad >= 4) this.log('the live picture is not available on this phone');
  })(); }
}
