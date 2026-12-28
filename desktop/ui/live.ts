// The real screen of the phone: raw H.264 as it comes over the cable, decoded by the window itself and painted onto the drawn phone.
export class Live {
  private buf = new Uint8Array(0); private unit: Uint8Array[] = []; private head: Uint8Array[] = []; private dec: VideoDecoder | null = null; private ready = false; private n = 0; private timer = 0; frame: VideoFrame | null = null; at = 0;
  constructor(private fresh: () => void) {}
  reset() { this.buf = new Uint8Array(0); this.unit = []; this.head = []; this.ready = false; try { this.dec?.close(); } catch { /* closed already */ } this.dec = null; }
  stop() { this.reset(); this.frame?.close(); this.frame = null; this.at = 0; clearTimeout(this.timer); }
  push(chunk: Uint8Array | null) {
    if (!chunk) { this.reset(); return; } const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length); let from = -1, i = 0; const cut: Uint8Array[] = [];
    for (; i + 3 < b.length; i++) if (b[i] === 0 && b[i + 1] === 0 && (b[i + 2] === 1 || (b[i + 2] === 0 && b[i + 3] === 1))) { const s = b[i + 2] === 1 ? 3 : 4; if (from >= 0) cut.push(b.subarray(from, i)); from = i; i += s - 1; }
    this.buf = from >= 0 ? b.slice(from) : b; for (const c of cut) this.nal(c.slice()); clearTimeout(this.timer); this.timer = window.setTimeout(() => { if (this.buf.length > 5) { const c = this.buf; this.buf = new Uint8Array(0); this.nal(c); this.flush(); } }, 70);
  }
  private nal(n: Uint8Array) { const s = n[2] === 1 ? 3 : 4, type = n[s] & 31, first = (n[s + 1] & 128) !== 0; if (type === 7) { this.flush(); this.head = [n]; this.open(n.subarray(s)); } else if (type === 8) this.head.push(n); else if (type === 1 || type === 5) { if (first) this.flush(); this.unit.push(n); } }
  private open(sps: Uint8Array) { // the stream says itself which kind it is
    const codec = 'avc1.' + [sps[1], sps[2], sps[3]].map(x => x.toString(16).padStart(2, '0')).join(''); try { this.dec?.close(); } catch { /* fine */ } this.ready = false;
    this.dec = new VideoDecoder({ output: f => { this.frame?.close(); this.frame = f; this.at = performance.now(); this.fresh(); }, error: () => { this.ready = false; } }); this.dec.configure({ codec, optimizeForLatency: true });
  }
  private flush() {
    const u = this.unit; this.unit = []; if (!u.length || !this.dec || this.dec.state !== 'configured') return; const s = u[0][2] === 1 ? 3 : 4, key = (u[0][s] & 31) === 5; if (!this.ready && !key) return; const all = key ? [...this.head, ...u] : u, size = all.reduce((a, x) => a + x.length, 0), data = new Uint8Array(size); let at = 0; for (const x of all) { data.set(x, at); at += x.length; }
    if (this.dec.decodeQueueSize > 12 && !key) { this.ready = false; return; } this.ready = true; try { this.dec.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: this.n++ * 16667, data })); } catch { this.ready = false; }
  }
}
