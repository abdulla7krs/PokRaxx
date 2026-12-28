// The stage: one phone in a dark room. Every step of the journey is told with it. Things move like something with weight: slowly under way,
// slowly to rest, never past their place.
import { ACESFilmicToneMapping, AmbientLight, CanvasTexture, DirectionalLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { D, engraved, H, makeCable, makePhone, makeRing, makeRoom, NAME, OWNER, studio, TAU } from './make';
import { SH, SW } from './screens';

export type Place = 'dark' | 'hello' | 'warn' | 'plug' | 'guide' | 'ready' | 'work' | 'after' | 'done';
export type Painter = (c: CanvasRenderingContext2D, time: number) => boolean | void; // true: it moves, paint it again
interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; sway: number }
// x counts towards the side where the phone stands; the words are on the other side
const POSES: Record<Place, Pose> = {
  dark: { x: 8.6, y: -0.4, z: -3, yaw: 1.15, pitch: 0, roll: 0, sway: 1 }, hello: { x: 8.2, y: 0.1, z: 1.2, yaw: 0.5, pitch: 0.02, roll: 0, sway: 1 }, warn: { x: 8.6, y: -0.1, z: -1, yaw: 2.62, pitch: 0.05, roll: -0.05, sway: 0.7 },
  plug: { x: 8.2, y: 2.2, z: 0.4, yaw: 0.34, pitch: -0.2, roll: 0, sway: 0.8 }, guide: { x: 8.1, y: 0.1, z: 10.5, yaw: 0.1, pitch: 0, roll: 0, sway: 0.25 }, ready: { x: 8.4, y: 0.9, z: 1.4, yaw: 0.24, pitch: 0, roll: 0, sway: 0.7 },
  work: { x: 9, y: 0.45, z: -0.6, yaw: 0.1, pitch: 0, roll: 0, sway: 0.45 }, after: { x: 9, y: 0.45, z: -0.6, yaw: 0.22, pitch: 0, roll: 0, sway: 0.7 }, done: { x: 8.2, y: 0.5, z: 1.4, yaw: 0.3, pitch: 0.02, roll: 0, sway: 1 },
};
class Damp { v = 0; constructor(public at: number, public to = at, public time = 0.55) {} // critically damped: no bounce
  step(dt: number) { const w = 2 / this.time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), c = this.at - this.to, t = (this.v + w * c) * dt; this.v = (this.v - w * t) * e; this.at = this.to + (c + t) * e; return this.at; }
  jump(x: number) { this.at = this.to = x; this.v = 0; } }
const hand = (x: number) => { const s = x * x * x * (x * (x * 6 - 15) + 10); return s * 0.72 + (1 - (1 - x) ** 3) * x * x * 0.28 * (3 - 2 * x); };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export class Stage {
  private r: WebGLRenderer; private s = new Scene(); private cam = new PerspectiveCamera(26, 1, 5, 160); private phone = makePhone(); private cable = makeCable(this.s); private ringM = makeRing(); private room = makeRoom();
  private p = { x: new Damp(8.6, 8.6, 1.15), y: new Damp(0, 0, 1), z: new Damp(-3, -3, 1.1), yaw: new Damp(1.15, 1.15, 1.25), pitch: new Damp(0, 0, 0.9), roll: new Damp(0, 0, 0.9), sway: new Damp(1, 1, 1) };
  private side = new Damp(-1, -1, 0.9); private light = new Damp(0, 0, 1.5); private turnEnv = new Damp(-2.7, -2.7, 2.1); private wall = new Damp(0, 0, 1.4); private warm = new Damp(0, 0, 1.2); private plugD = new Damp(0, 0, 0.85); private flow = new Damp(0, 0, 0.8);
  private drawn = new Damp(0, 0, 1.3); private filled = new Damp(0, 0, 1.1); private full = new Damp(0, 0, 0.9); private bright = new Damp(0, 0, 0.16); private bump = new Damp(0, 0, 0.22); private mx = new Damp(0, 0, 0.7); private my = new Damp(0, 0, 0.7);
  private canvas = document.createElement('canvas'); private ctx = this.canvas.getContext('2d')!; private tex = new CanvasTexture(this.canvas); private painter: Painter | null = null; private next: { p: Painter | null } | null = null; private paintT = 0; private moves = false; private lit = 1;
  private spins: { t: number; long: number; by: number }[] = []; private spun = 0; private sweepT = -1; private clock = 0; private last = 0; private frame = 0; private gone = false; private slow = 0; private dpr = 1; private clicked = false; private place: Place = 'dark';
  private held: { x: number; id: number } | null = null; private drag = 0; private speed = 0; private free = 9; private still: boolean;
  onPlace: ((cx: number, cy: number, unit: number) => void) | null = null; onClick: (() => void) | null = null;

  constructor(private el: HTMLCanvasElement) {
    this.r = new WebGLRenderer({ canvas: el, antialias: true, powerPreference: 'high-performance' }); this.r.toneMapping = ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05; this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.s.environment = studio(this.r); this.s.add(this.room, this.phone.all, this.ringM, new AmbientLight('#ffffff', 0.2)); const key = new DirectionalLight('#fff6e6', 1.3); key.position.set(-9, 16, 20); this.s.add(key);
    this.canvas.width = SW; this.canvas.height = SH; this.tex.colorSpace = SRGBColorSpace; this.tex.anisotropy = 8; this.phone.screen.map = this.tex; this.wipe();
    const words = () => { this.phone.words.alphaMap = engraved(); this.phone.words.needsUpdate = true; this.repaint(); }; words(); void Promise.all([document.fonts.load('700 92px "Alexandria"', NAME), document.fonts.load('500 66px "Alexandria"', OWNER), document.fonts.load('500 30px "IBM Plex Sans Arabic"', 'سماح Allow')]).then(words);
    new ResizeObserver(() => this.size()).observe(el); this.size(); document.addEventListener('visibilitychange', () => this.wake());
    addEventListener('pointermove', e => { this.mx.to = (e.clientX / innerWidth) * 2 - 1; this.my.to = (e.clientY / innerHeight) * 2 - 1; if (this.held && this.held.id === e.pointerId) { const x = (e.clientX - this.held.x) * 0.011; this.drag += x; this.speed = x * 55; this.held.x = e.clientX; } });
    el.addEventListener('pointerdown', e => { this.held = { x: e.clientX, id: e.pointerId }; this.speed = 0; el.setPointerCapture(e.pointerId); }); const up = () => { this.held = null; this.free = 0; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); this.wake();
  }
  // ---- what the journey says to it ----
  go(place: Place) { this.place = place; const q = POSES[place]; for (const k of ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'sway'] as const) this.p[k].to = q[k]; const on = place !== 'dark'; this.light.to = on ? 1 : 0; this.wall.to = on ? 1 : 0; if (on) this.turnEnv.to = 0; }
  rtl(yes: boolean, now = false) { this.side.to = yes ? -1 : 1; if (now) this.side.jump(this.side.to); }
  plug(x: 0 | 0.5 | 1) { if (this.plugD.to === x) return; this.plugD.to = x; this.plugD.time = x === 1 ? 0.62 : 1.05; if (x !== 1) { this.flow.to = 0; this.warm.to = 0; this.clicked = false; } }
  show(p: Painter | null) { if (this.painter === p && !this.next) return; this.next = { p }; this.bright.to = 0; }
  repaint() { this.moves = true; }
  ring(on: boolean) { this.drawn.to = on ? 1.004 : 0; this.drawn.time = on ? 1.3 : 0.6; if (!on) { this.filled.to = 0; this.full.to = 0; } }
  progress(x: number) { this.filled.to = clamp(x); this.full.to = x >= 1 ? 1 : 0; }
  spin(by = TAU, long = 3.4) { if (!this.still) this.spins.push({ t: 0, long, by }); }
  stepDone() { this.sweepT = 0; this.nudge(); }
  nudge() { if (this.still) return; this.p.yaw.v += this.place === 'guide' ? 0.6 : 1.5; this.p.pitch.v -= 0.35; }
  get context() { return this.ctx; }
  end() { this.gone = true; cancelAnimationFrame(this.frame); this.r.dispose(); }

  private wipe() { this.ctx.fillStyle = '#030707'; this.ctx.fillRect(0, 0, SW, SH); this.tex.needsUpdate = true; }
  private size() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.dpr = Math.min(2, devicePixelRatio || 1); this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; const tall = Math.max(25.6, 37 / this.cam.aspect); this.cam.position.set(0, 0, tall / 2 / Math.tan((13 * Math.PI) / 180)); this.cam.updateProjectionMatrix(); this.wake(); }
  private wake() { if (!this.frame && !this.gone) { this.last = performance.now(); this.frame = requestAnimationFrame(this.run); } }
  private run = (now: number) => {
    const real = (now - this.last) / 1000; this.last = now; this.draw(clamp(real, 0, 0.05)); this.frame = document.hidden || this.gone ? 0 : requestAnimationFrame(this.run);
    if (real > 0.034 && real < 0.5) { if (++this.slow > 45 && this.dpr > 1) { this.slow = 0; this.dpr = Math.max(1, this.dpr - 0.35); this.r.setPixelRatio(this.dpr); this.r.setSize(this.el.clientWidth, this.el.clientHeight, false); } } else if (this.slow > 0) this.slow -= 0.5; // a slow computer gets fewer pixels, not fewer pictures
  };
  private port = new Vector3(); private down = new Vector3(); private exit = new Vector3(); private seen = new Vector3();
  private draw(dt: number) {
    const sm = this.still ? 0 : 1; this.clock += dt * sm; const t = this.clock; for (const d of Object.values(this.p)) d.step(dt); for (const d of [this.side, this.light, this.turnEnv, this.wall, this.warm, this.plugD, this.flow, this.drawn, this.filled, this.full, this.bright, this.bump, this.mx, this.my]) d.step(dt);
    if (!this.held) { this.free += dt; this.drag += this.speed * dt; this.speed *= Math.exp(-dt * 2.4); if (this.free > 1) this.drag += (Math.round(this.drag / TAU) * TAU - this.drag) * (1 - Math.exp(-dt * 2)); }
    let spin = this.spun; for (const s of [...this.spins]) { s.t += dt; const k = clamp(s.t / s.long); spin += s.by * hand(k); if (k >= 1) { this.spun += s.by; this.spins.splice(this.spins.indexOf(s), 1); } }
    const p = this.p, side = this.side.at, sw = p.sway.at * sm, mirror = side < 0 ? 1 : -1; // the phone always looks a little towards the words
    const yaw = (p.yaw.at + sw * 0.13 * Math.sin((t * TAU) / 9) + this.mx.at * 0.07 * sm) * mirror + spin + this.drag, pitch = p.pitch.at + sw * 0.03 * Math.sin((t * TAU) / 7.4 + 1) + this.my.at * 0.05 * sm, roll = (p.roll.at + sw * 0.012 * Math.sin((t * TAU) / 13)) * mirror;
    const f = this.phone.all; f.position.set(p.x.at * side, p.y.at + sw * 0.16 * Math.sin((t * TAU) / 8) + this.bump.at, p.z.at); f.rotation.set(pitch, yaw, roll, 'YXZ'); f.updateMatrixWorld();
    // the light of the room, and the shine on both glasses
    this.s.environmentIntensity = this.light.at; this.s.environmentRotation.y = this.turnEnv.at + 0.1 * Math.sin((t * TAU) / 19) * sm; const front = Math.atan2(Math.sin(yaw), Math.cos(yaw)), rear = Math.atan2(-Math.sin(yaw), -Math.cos(yaw)); this.phone.shineA.offset.set(0.02 + front * 0.62, 0.19 + pitch * 0.4); this.phone.shineB.offset.set(0.02 + rear * 0.62, 0.19 + pitch * 0.4);
    const u = this.room.material.uniforms; this.seen.copy(f.position).setZ(0).project(this.cam); u.at.value.set(this.seen.x / 2 + 0.5, this.seen.y / 2 + 0.56, this.cam.aspect); u.k.value = this.wall.at; u.warm.value = this.warm.at;
    // the screen: it goes dark for a moment between two pictures
    if (this.next && this.bright.at < 0.04) { this.painter = this.next.p; this.next = null; this.paintT = 0; this.moves = true; if (!this.painter) this.wipe(); this.bright.to = this.painter ? 1 : 0.0; }
    this.paintT += dt; if (this.painter && this.moves) { this.ctx.save(); const again = this.painter(this.ctx, this.paintT); this.ctx.restore(); this.moves = !!again; this.tex.needsUpdate = true; }
    const facing = Math.max(0, Math.cos(front)) ** 1.2; this.lit = this.bright.at * (0.32 + 0.68 * facing); this.phone.screen.color.setScalar(this.lit * Math.min(1, this.light.at + 0.15)); this.phone.screen.opacity = clamp(this.bright.at * 1.2);
    if (this.sweepT >= 0) { this.sweepT += dt; const k = this.sweepT / 1.5; this.phone.sweep.uniforms.at.value = -0.08 + 1.2 * hand(clamp(k)); this.phone.sweep.uniforms.k.value = k < 1 ? Math.min(1, k * 8) * Math.min(1, (1 - k) * 5) : 0; if (k >= 1) this.sweepT = -1; }
    // the cable
    const q = this.plugD.at, gap = q < 0.5 ? 3.5 + (0.5 - q) * 34 : 4.48 * (1 - (q - 0.5) * 2) ** 1.25 - 0.98, wait = q > 0.3 && q < 0.8 ? 1 - Math.abs(q - 0.5) / 0.3 : 0, breath = wait * (0.75 * (0.5 - 0.5 * Math.cos((t * TAU) / 3.4))) * sm; this.port.set(0, -H / 2, 0).applyMatrix4(f.matrixWorld); this.down.set(0, -1, 0).transformDirection(f.matrixWorld);
    const g = this.cable.plug; g.position.copy(this.port).addScaledVector(this.down, gap - breath); g.quaternion.copy(f.quaternion); g.visible = this.cable.cord.visible = q > 0.02 || this.plugD.to > 0; if (q > 0.985 && this.plugD.to === 1 && !this.clicked) { this.clicked = true; this.bump.v += 2.6; this.flow.to = 1; this.warm.to = 1; this.onClick?.(); }
    this.exit.set(p.x.at * side * 0.42, -this.cam.position.z * Math.tan((13 * Math.PI) / 180) - 1.6, 2.4); this.cable.lay(this.exit, 2.2 + 2.6 * q); this.cable.flow.offset.x = (t / 2.9) % 1; (this.cable.cord.material as any).emissiveIntensity = this.flow.at * 1.7;
    // the ring stands still around the phone's place
    const k = this.ringM, w = k.material.uniforms; k.position.set(p.x.at * side, POSES.work.y, -D); k.visible = this.drawn.at > 0.002; w.draw.value = this.drawn.at; w.fill.value = this.filled.at; w.full.value = this.full.at; w.time.value = t;
    this.r.render(this.s, this.cam);
    if (this.onPlace) { this.seen.copy(k.position).project(this.cam); const x = (this.seen.x / 2 + 0.5) * this.el.clientWidth, y = (0.5 - this.seen.y / 2) * this.el.clientHeight; this.onPlace(x, y, this.el.clientHeight / (2 * (this.cam.position.z + D) * Math.tan((13 * Math.PI) / 180))); }
  }
}
