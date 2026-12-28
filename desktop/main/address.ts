// The way to the server from outside: the owner's own domain at Cloudflare, a free fixed address from ngrok, or a quick one to try it.
// Then his fingerprint, and at the end the checks: we knock at every door the way a stranger would.
import https from 'node:https';
import net from 'node:net';
import type { Check, CheckId, Command, LinkKind } from '../shared';
import { sleep, type Engine } from './engine';

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, LOCK = /^https:\/\/[\w-]+\.cloudflareaccess\.com\//;
interface Seen { code: number; text: string; headers: Record<string, string | string[] | undefined>; safe: boolean }
export class Address {
  private halt: (() => void) | null = null; private turn = 0; private ips = new Map<string, string>();
  constructor(private e: Engine) {}
  get host() { return this.e.s.link.url.replace(/^https:\/\//, ''); }
  private link_(p: Partial<Engine['s']['link']>) { this.e.set({ link: { ...this.e.s.link, ...p } }); }

  // a name that was made a moment ago: asked for at the source, so this computer does not remember "there is no such name"
  private async ip(host: string): Promise<string> {
    const had = this.ips.get(host); if (had) return had; const t = await new Promise<string>((ok, no) => { const r = https.get({ host: '1.1.1.1', path: `/dns-query?name=${host}&type=A`, headers: { accept: 'application/dns-json' }, timeout: 8000 }, x => { let b = ''; x.on('data', d => { b += d; }); x.on('end', () => ok(b)); }); r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', no); }).catch(() => '');
    try { const a = (JSON.parse(t).Answer || []).find((x: any) => x.type === 1)?.data; if (net.isIPv4(a)) { this.ips.set(host, a); return a; } } catch { /* the usual way then */ } return '';
  }
  async visit(host: string, path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Seen> {
    const ip = await this.ip(host); return new Promise((ok, no) => { const r = https.request({ host: ip || host, servername: host, path, method, headers: { Host: host, 'User-Agent': 'PokRaxx-Setup', 'ngrok-skip-browser-warning': '1', ...headers }, timeout: 12000 }, x => { let b = ''; const safe = (x.socket as any).authorized === true; x.setEncoding('utf8'); x.on('data', d => { if (b.length < 2e5) b += d; }); x.on('end', () => ok({ code: x.statusCode || 0, text: b, headers: x.headers, safe })); }); r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', no); r.end(); });
  }

  known(kind: string) { void this.door().then(d => { if (d.host) this.e.set({ keys: d.keys, link: { kind: kind as LinkKind, stage: 'ready', url: `https://${d.host}`, why: '' } }); }).catch(() => undefined); }
  private async door() { await this.e.ensure(); const t = (await this.e.adb.run(this.e.setup('door'), { timeout: 20000 })).out, g = (k: string) => new RegExp(`^${k} (.*)$`, 'm').exec(t)?.[1] || ''; const host = g('host'); return { host: HOST.test(host) ? host : '', keys: Number(g('keys')) || 0, ssh: Number(g('ssh')) || 0, listen: Number(g('listen')) }; }

  async link(c: Extract<Command, { do: 'link' }>) {
    const me = ++this.turn, e = this.e; e.set({ link: { kind: c.kind, stage: c.kind === 'cloudflare' ? 'browser' : 'making', url: '', why: '' }, finger: { stage: 'idle', url: '', until: 0, why: '' } }); const here = () => me === this.turn;
    const part = (what: string, on: (word: string, rest: string) => void, input?: string) => e.part(what, on, input, f => { this.halt = f; });
    try {
      await e.ensure(); let host = ''; const took = (w: string, x: string) => { if (w === 'host' && HOST.test(x)) host = x; if (w === 'made') { const [id, h] = x.split(' '); e.made(id, h); } };
      if (c.kind === 'cloudflare') {
        const name = String(c.name || 'pokraxx'); if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(name)) throw new Error('bad name'); const was = e.tunnel;
        await part(`link-have ${name}`, took); if (!here()) return;
        if (!host && !(await e.account.approve())) throw new Error('not approved'); if (!here()) return; this.link_({ stage: 'making' });
        if (!host) { await part(`link-make ${name}`, took, `${e.account.pem}\n`); if (was && was !== e.tunnel) await e.account.drop(was).catch(x => e.log(`! the old address: ${(x as Error).message}`)); }
      } else if (c.kind === 'ngrok') { if (!/^[A-Za-z0-9_]{30,90}$/.test(String(c.token))) throw new Error('bad key'); await part('link-ngrok', took, `${c.token}\n`); } else await part('link-quick', took);
      if (!here()) return; if (!host) throw new Error('unknown'); e.log(`address: ${host}`); this.ips.clear(); this.link_({ stage: 'waiting', url: `https://${host}` });
      let shut = 0; for (let i = 0; ; i++) { if (!here()) return; const r = await this.visit(host, '/_door/state').catch(() => null); if (r?.code === 200 && /"kind"/.test(r.text)) break; shut = LOCK.test(String(r?.headers.location)) ? shut + 1 : 0; if (shut > 4) throw new Error('locked'); if (i > 45) throw new Error('no answer'); if (i % 6 === 5) this.ips.clear(); await sleep(2500); } const keys = (await this.door().catch(() => null))?.keys || 0; if (!here()) return; e.set({ keys }); this.link_({ stage: 'ready' }); void e.shelves();
    } catch (x) { if (!here()) return; const why = (x as Error).message; e.log(`! address: ${why}`); const held = why === 'taken' && c.kind === 'cloudflare' ? await this.holds(String(c.name || 'pokraxx')) : null; if (!here()) return; this.link_({ stage: 'failed', why, held }); }
  }
  // who has the name. One with a lock before it is another server of his, however dead its tunnel looks: that server may only be away for a while
  private async holds(name: string) { const h = await this.e.account.who(name).catch(() => null); if (h && HOST.test(h.host)) { this.ips.delete(h.host); const r = await this.visit(h.host, '/').catch(() => null); if (LOCK.test(String(r?.headers.location))) h.way = 'lock'; } return h; }
  // the name belongs to an old tunnel: it is taken away there, and we go on with it
  async take(name: string) {
    if (!/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(name)) return; const me = ++this.turn; this.link_({ kind: 'cloudflare', stage: 'making', why: '', held: null });
    try { if (!(await this.e.account.approve())) throw new Error('not approved'); const h = await this.holds(name); if (h?.way === 'lock' || h?.way === 'site') { if (me === this.turn) this.link_({ stage: 'failed', why: 'taken', held: h }); return; } await this.e.account.free(name); await sleep(1500); } catch (x) { if (me === this.turn) this.link_({ stage: 'failed', why: (x as Error).message }); return; } if (me === this.turn) await this.link({ do: 'link', kind: 'cloudflare', name });
  }
  cancel() { this.turn++; this.e.account.cancel(); const made = this.e.s.link.stage !== 'failed' && this.e.s.link.stage !== 'browser' && this.e.s.link.stage !== 'idle' && this.e.s.link.stage !== 'ready'; this.halt?.(); this.e.set({ link: { kind: null, stage: 'idle', url: '', why: '' } }); if (made) void this.e.adb.run(this.e.setup('unlink'), { timeout: 30000 }).catch(() => undefined); }

  async finger() {
    const me = ++this.turn, e = this.e, put = (p: Partial<Engine['s']['finger']>) => e.set({ finger: { ...e.s.finger, ...p } });
    try {
      const before = await this.door(), m = /^@code (https:\/\/\S+) (\d+)$/m.exec((await e.adb.run(e.setup('code'), { timeout: 20000 })).out); if (!m) throw new Error('no code'); put({ stage: 'waiting', url: m[1], until: Number(m[2]), why: '' });
      while (me === this.turn && Date.now() < Number(m[2])) { await sleep(1800); const d = await this.door().catch(() => null); if (me !== this.turn) return; if (d && d.keys > before.keys) { e.log('fingerprint saved'); e.set({ keys: d.keys }); put({ stage: 'done', url: '' }); return; } }
    } catch (x) { if (me === this.turn) { e.log(`! fingerprint: ${(x as Error).message}`); put({ stage: 'failed', url: '', why: '' }); } }
  }

  // ---- the checks ----
  async checks() {
    const me = ++this.turn, e = this.e, out = e.s.link.stage === 'ready', quick = e.s.link.kind === 'quick', host = this.host, a = e.adb;
    const list: CheckId[] = ['home', 'keys', 'cable', 'password', ...(out ? (['https', 'door', 'names'] as CheckId[]) : []), ...(out && !quick ? (['finger'] as CheckId[]) : [])]; e.set({ checked: false, checks: list.map(id => ({ id, mark: 'wait', note: '' })) });
    const put = (id: CheckId, mark: Check['mark'], note = '') => { if (me === this.turn) e.set({ checks: e.s.checks.map(c => (c.id === id ? { ...c, mark, note } : c)) }); }; const PORTS = [3101, 3201, 3202, 3203, 8022, 4040, 20241, 8080, 80, 443];
    const open = (ip: string, port: number) => new Promise<boolean>(r => { const s = net.connect({ host: ip, port }); const end = (x: boolean) => { s.destroy(); r(x); }; s.setTimeout(1500, () => end(false)); s.once('connect', () => end(true)); s.once('error', () => end(false)); });
    const work: Record<CheckId, () => Promise<string>> = {
      home: async () => { // from this computer, and from the phone at its own address in the home network
        const ips = [...(await a.text('ip -o -4 addr show 2>/dev/null')).matchAll(/inet (\d+\.\d+\.\d+\.\d+)/g)].map(m => m[1]).filter(x => !x.startsWith('127.')); const bad = new Set<number>(); for (const ip of ips) { const r = await Promise.all(PORTS.map(p => open(ip, p))); r.forEach((x, i) => x && bad.add(PORTS[i])); const t = await a.text(`for p in ${PORTS.join(' ')}; do (toybox nc -w 1 ${ip} $p </dev/null >/dev/null 2>&1) && echo $p; done`, 30000).catch(() => ''); t.split('\n').map(Number).filter(Boolean).forEach(p => bad.add(p)); } return bad.size ? [...bad].join(', ') : '';
      },
      keys: async () => { const d = await this.door(); return d.ssh === 3 && d.listen === 0 ? '' : 'sshd'; },
      cable: async () => { await e.reach(); const r = await e.ask('GET', '/', undefined, { Host: 'evil.example' }).catch(() => null); return !r || r.code === 404 ? '' : String(r.code); },
      password: async () => { await e.reach(); const r = await e.ask('GET', '/api/processes'), s = JSON.parse((await e.ask('GET', '/api/auth/status')).text); return r.code === 401 && s.passwordSet === true ? '' : String(r.code); },
      https: async () => { const r = await this.visit(host, '/_door/state'); return r.safe && r.headers['strict-transport-security'] ? '' : 'TLS'; },
      door: async () => { const [p, q, s] = [await this.visit(host, '/', { Accept: 'text/html' }), await this.visit(host, '/api/processes'), await this.visit(host, '/api/key-door/code', { Origin: `https://${host}` }, 'POST')]; return p.code === 302 && String(p.headers.location).startsWith('/_door') && q.code === 401 && s.code === 401 ? '' : `${p.code} ${q.code} ${s.code}`; },
      names: async () => { const port = await a.forward(3203), keep = e.port; e.port = port; const r = await e.ask('GET', '/', undefined, { Host: 'evil.example' }).catch(() => null); e.port = keep; return !r || r.code === 404 ? '' : String(r.code); },
      finger: async () => { const s = JSON.parse((await this.visit(host, '/_door/state')).text); return s.ready === true && s.in === false ? '' : '-'; },
    };
    await e.ensure().catch(() => undefined); for (const id of list) { if (me !== this.turn) return; put(id, 'run'); const t = Date.now(); let note = ''; try { note = await work[id](); } catch (x) { note = (x as Error).message || '?'; } await sleep(Math.max(0, 650 - (Date.now() - t))); e.log(`check ${id}: ${note || 'ok'}`); put(id, note ? 'bad' : 'ok', note === '-' ? '' : note); } if (me === this.turn) e.set({ checked: true });
  }
}
