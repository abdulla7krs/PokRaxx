// The owner's Cloudflare account: its tunnels, and the names of his domain that lead to them. By itself PokRaxx only deletes what it has made (those tunnels are
// all called pokraxx-…). Anything else goes only when he has seen it by name and pressed the button.
// His approval is for one domain. It stays in the memory of this app until it is closed: never in a file, never in the log, not on the phone.
import https from 'node:https';
import type { Held, Tunnel } from '../shared';
import type { Engine } from './engine';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, TO = '.cfargotunnel.com';
const OURS = (name: unknown) => String(name).startsWith('pokraxx-'), stateOf = (t: any): Tunnel['state'] => (t?.status === 'healthy' || t?.status === 'degraded' ? 'on' : t?.status === 'inactive' ? 'never' : 'off');
interface Key { zone: string; acc: string; token: string; pem: string }
export class Account {
  private key: Key | null = null; private halt: (() => void) | null = null; private asking = false;
  constructor(private e: Engine) {}
  get open() { return !!this.key; }
  get pem() { return this.key?.pem || ''; }
  get locks() { return `https://dash.cloudflare.com/${this.key ? `${this.key.acc}/one/access-controls/apps` : ''}`; }

  // his browser opens; he signs in, picks the domain, and presses Authorize. false: he did not
  async approve(): Promise<boolean> {
    if (this.key) return true; const e = this.e; await e.ensure(); let opened = false, raw = ''; this.asking = true;
    try { await e.part('link-login', (w, x) => { if (w === 'url' && !opened && x.startsWith('https://dash.cloudflare.com/argotunnel?')) { opened = true; e.log('cloudflare: the browser opens'); e.o.open(x); } if (w === 'cert') raw = x; }, undefined, f => { this.halt = f; }); }
    catch (x) { e.log(`cloudflare: ${(x as Error).message}`); return false; } finally { this.asking = false; this.halt = null; }
    try { const t = /TOKEN-----([\s\S]*?)-----END/.exec(Buffer.from(raw, 'base64').toString('utf8'))?.[1] || '', j = JSON.parse(Buffer.from(t.replace(/\s/g, ''), 'base64').toString('utf8')); if (!j.zoneID || !j.accountID || !j.apiToken) throw new Error(); this.key = { zone: j.zoneID, acc: j.accountID, token: j.apiToken, pem: raw }; e.log('cloudflare: approved'); return true; } catch { e.log('cloudflare: the approval cannot be read'); return false; }
  }
  cancel() { if (this.asking) this.halt?.(); }
  forget() { this.key = null; }

  private api(method: string, path: string): Promise<any> {
    const k = this.key; if (!k) return Promise.reject(new Error('not approved')); return new Promise((ok, no) => { const r = https.request({ host: 'api.cloudflare.com', path: `/client/v4${path}`, method, headers: { Authorization: `Bearer ${k.token}`, Accept: 'application/json' }, timeout: 20000 }, x => { let b = ''; x.setEncoding('utf8'); x.on('data', d => { b += d; }); x.on('end', () => { let j: any = null; try { j = JSON.parse(b); } catch { /* not an answer of the service */ } if (j?.success) ok(j.result); else { const why = (j?.errors || []).map((q: any) => `${q.code} ${q.message}`).join(', ') || String(x.statusCode); this.e.log(`! cloudflare ${method} ${path.replace(/[0-9a-f]{32}/g, '…').split('?')[0]}: ${why}`); no(new Error(x.statusCode === 403 || x.statusCode === 401 ? 'no right' : 'cloudflare')); } }); }); r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', () => no(new Error('no internet'))); r.end(); });
  }
  private async records(id?: string): Promise<{ id: string; name: string; to: string }[]> { const all = (await this.api('GET', `/zones/${this.key!.zone}/dns_records?type=CNAME&per_page=500${id ? `&content=${id}${TO}` : ''}`)) as any[]; return all.filter(r => r.type === 'CNAME' && String(r.content).endsWith(TO)).map(r => ({ id: r.id, name: r.name, to: String(r.content).slice(0, -TO.length) })); }
  private async tunnel(id: string): Promise<any> { const t = await this.api('GET', `/accounts/${this.key!.acc}/cfd_tunnel/${id}`).catch(x => { if ((x as Error).message === 'cloudflare') return null; throw x; }); return t && !t.deleted_at ? t : null; }
  private async away(r: { id: string; name: string }) { await this.api('DELETE', `/zones/${this.key!.zone}/dns_records/${r.id}`); this.e.log(`deleted ${r.name}`); }

  async tunnels(): Promise<Tunnel[]> {
    const [t, r] = [(await this.api('GET', `/accounts/${this.key!.acc}/cfd_tunnel?is_deleted=false&per_page=500`)) as any[], await this.records()], now = this.e.s.look?.here?.tunnel || this.e.tunnel;
    return t.filter(x => !x.deleted_at).map(x => ({ id: x.id, name: String(x.name).slice(0, 80), hosts: r.filter(q => q.to === x.id).map(q => ({ id: q.id, host: q.name })).sort((a, b) => a.host.localeCompare(b.host)), state: stateOf(x), since: Date.parse(x.conns_inactive_at || '') || 0, ours: OURS(x.name), now: x.id === now }))
      .sort((a, b) => Number(b.now) - Number(a.now) || Number(b.hosts.length > 0) - Number(a.hosts.length > 0) || a.name.localeCompare(b.name));
  }
  // the names that lead to one tunnel, then the tunnel. Without the name he has seen on the screen, only one that PokRaxx made
  async drop(id: string, seen = '') {
    if (!ID.test(id)) throw new Error('bad tunnel'); const acc = this.key!.acc, t = await this.tunnel(id); if (t && (seen ? String(t.name).slice(0, 80) !== seen : !OURS(t.name))) throw new Error(seen ? 'changed' : 'not made by PokRaxx');
    for (const r of await this.records(id)) if (r.to === id) await this.away(r);
    if (t) { await this.api('DELETE', `/accounts/${acc}/cfd_tunnel/${id}/connections`).catch(() => undefined); await this.api('DELETE', `/accounts/${acc}/cfd_tunnel/${id}`); this.e.log(`deleted tunnel ${t.name}`); }
  }
  // one name; its tunnel stays
  async dropHost(id: string, host: string) { if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('bad name'); const r = await this.api('GET', `/zones/${this.key!.zone}/dns_records/${id}`); if (r.name !== host || !String(r.content).endsWith(TO)) throw new Error('changed'); await this.away(r); }

  // ---- a name that is in use ----
  private async holder(label: string) {
    const l = ((await this.api('GET', `/zones/${this.key!.zone}/dns_records?per_page=500&name.startswith=${label}.`)) as any[]).filter(x => ['A', 'AAAA', 'CNAME'].includes(x.type) && String(x.name).startsWith(`${label}.`)).sort((a, b) => a.name.length - b.name.length), r = l[0]; if (!r) return null;
    const id = r.type === 'CNAME' && String(r.content).endsWith(TO) ? String(r.content).slice(0, -TO.length) : ''; if (!id) return { r, id, t: null, others: [] as string[] }; return { r, id, t: await this.tunnel(id), others: (await this.records(id)).filter(q => q.to === id && q.id !== r.id).map(q => q.name) };
  }
  async who(label: string): Promise<Held | null> { const h = await this.holder(label); return h && { host: h.r.name, way: !h.id ? 'site' : h.t ? 'tunnel' : 'gone', tunnel: h.t ? String(h.t.name).slice(0, 80) : '', ours: !h.t || OURS(h.t.name), state: stateOf(h.t), others: h.others, what: h.id ? '' : `${h.r.type} ${h.r.content}`.slice(0, 80) }; }
  // makes the name free. The tunnel goes along only if PokRaxx made it and nothing else leads to it; what is not a tunnel is never touched
  async free(label: string) { const h = await this.holder(label); if (!h) return; if (!h.id) throw new Error('taken'); if (h.t && OURS(h.t.name) && !h.others.length) await this.drop(h.id); else await this.away(h.r); }
}
