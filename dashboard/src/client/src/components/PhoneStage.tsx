import React, { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Group, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, Shape, ShapeGeometry, SRGBColorSpace, Texture, Vector3, WebGLRenderer,
} from 'three';
import { NAME, OWNER, SITE, YEAR } from '../brand';

// @group PhoneStage : the phone of the rights page, turned over as if by a hand, on its cable to the computer. The shelves on its screen are the real programs of this server.
export type Shelf = 'ok' | 'off' | 'bad';
const W = 7.5, H = 16.2, D = 0.86, R = 1.15, FLOOR = -11.7, TAU = Math.PI * 2;
const LIGHT = { ok: '#5fe3a8', off: '#4d5f60', bad: '#ff7a70' }, GOLD = '#dcc9a2', EMERALD = '#0b3f39', FONT = '"Alexandria Variable", "IBM Plex Sans Arabic", sans-serif';

const plate = (w: number, h: number, r: number) => {
  const s = new Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return s;
};
const slab = (w: number, h: number, d: number, r: number, b: number) => { const g = new ExtrudeGeometry(plate(w - 2 * b, h - 2 * b, Math.max(r - b, 0.01)), { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 6, curveSegments: 28 }); g.translate(0, 0, -d / 2 + b); return g; };
const pane = (w: number, h: number, r: number) => { const g = new ShapeGeometry(plate(w, h, r), 28), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5); return g; };
const paint = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, colour = true) => { const e = document.createElement('canvas'); e.width = w; e.height = h; const c = e.getContext('2d'); if (c) draw(c); const t = new CanvasTexture(e); if (colour) t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };
const box = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const lamp = (c: CanvasRenderingContext2D, x: number, y: number, r: number, s: Shelf) => { c.save(); c.fillStyle = LIGHT[s]; if (s !== 'off') { c.shadowColor = LIGHT[s]; c.shadowBlur = r * 3.2; } c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.fill(); c.restore(); };
const pulse = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => { c.beginPath(); [[0, 0], [0.33, 0], [0.39, -0.42], [0.46, 0.62], [0.54, -1], [0.61, 0.4], [0.67, 0], [1, 0]].forEach(([a, b], i) => { if (i) c.lineTo(x + a * w, y + b * h); else c.moveTo(x, y); }); c.stroke(); };

// what the phone shows: a rack, one shelf for every program, its light is the program's own
const screenOf = (shelves: Shelf[]) => paint(720, 1555, c => {
  const g = c.createLinearGradient(0, 0, 0, 1555); g.addColorStop(0, '#0f3a35'); g.addColorStop(0.45, '#0a211f'); g.addColorStop(1, '#060f0f'); c.fillStyle = '#000'; c.fillRect(0, 0, 720, 1555); box(c, 22, 22, 676, 1511, 92, g);
  c.fillStyle = '#000'; c.beginPath(); c.arc(360, 76, 17, 0, TAU); c.fill(); c.textAlign = 'center'; c.fillStyle = '#f5e9d0'; c.font = `700 92px ${FONT}`; c.fillText(NAME, 360, 262);
  const n = Math.max(shelves.length, 8), gap = 18, each = Math.min(122, (1455 - 340 - gap * (n - 1)) / n);
  for (let i = 0; i < n; i++) {
    const y = 340 + i * (each + gap), s = shelves[i], q = Math.min(1, each / 100); box(c, 66, y, 588, each, 20 * q, s ? 'rgba(170,225,215,.13)' : 'rgba(170,225,215,.045)');
    if (!s) continue; c.strokeStyle = 'rgba(200,240,232,.16)'; c.lineWidth = 2; c.beginPath(); c.roundRect(67, y + 1, 586, each - 2, 20 * q); c.stroke(); lamp(c, 112, y + each / 2, 13 * q, s);
    c.fillStyle = 'rgba(200,240,232,.3)'; for (let k = 0; k < 9; k++) c.fillRect(474 + k * 16, y + each * 0.28, 7, each * 0.44); c.fillStyle = 'rgba(200,240,232,.2)'; c.fillRect(150, y + each / 2 - 4, 120, 8);
  }
});
const laptopScreen = (shelves: Shelf[]) => paint(1024, 640, c => {
  c.fillStyle = '#0c1516'; c.fillRect(0, 0, 1024, 640); c.fillStyle = '#121e20'; c.fillRect(0, 0, 1024, 84); c.fillStyle = '#eaf3f1'; c.font = `700 42px ${FONT}`; c.textAlign = 'right'; c.fillText(NAME, 976, 57);
  const g = c.createLinearGradient(0, 110, 0, 360); g.addColorStop(0, '#0f443d'); g.addColorStop(1, '#0c332e'); box(c, 48, 112, 928, 240, 26, g); c.strokeStyle = '#5fe3a8'; c.lineWidth = 8; c.lineJoin = 'round'; c.lineCap = 'round'; pulse(c, 110, 236, 804, 74);
  const list = shelves.length ? shelves : (['ok', 'ok', 'ok'] as Shelf[]); for (let i = 0; i < 3; i++) { box(c, 48, 380 + i * 82, 928, 66, 16, '#152326'); lamp(c, 936, 413 + i * 82, 9, list[i] || 'off'); box(c, 740, 405 + i * 82, 160, 16, 8, '#5d7072'); box(c, 84, 405 + i * 82, 90, 16, 8, '#33464a'); }
});
const keys = () => paint(1024, 640, c => { c.fillStyle = '#1b2527'; c.fillRect(0, 0, 1024, 640); for (let r = 0; r < 5; r++) for (let k = 0; k < 13; k++) box(c, 62 + k * 70, 46 + r * 66, 60, 56, 9, '#0c1314'); box(c, 330, 408, 364, 196, 18, '#253134'); });
// the words on the back, in the metal of the frame
const engraved = () => paint(1024, 420, c => { c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 420); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 196px ${FONT}`; c.fillText(NAME, 512, 178); c.fillStyle = '#c4c4c4'; c.direction = 'rtl'; c.font = `500 62px ${FONT}`; c.fillText(`© ${YEAR} ${OWNER}`, 512, 300); c.direction = 'ltr'; c.font = `500 58px ${FONT}`; c.fillText(SITE.name, 512, 392); }, false);
const spark = () => { const t = paint(256, 4, c => { const g = c.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, '#000'); g.addColorStop(0.55, '#000'); g.addColorStop(0.78, '#1aa598'); g.addColorStop(0.9, '#d6fff8'); g.addColorStop(0.94, '#000'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 256, 4); }); t.wrapS = RepeatWrapping; t.repeat.set(2, 1); return t; };
const shade = () => paint(256, 256, c => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.5, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); });

// the light that runs over the glass while it turns: one wide, quiet band with a clean edge
const sheen = () => paint(512, 512, c => { c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512); c.translate(256, 256); c.rotate(-0.5); const g = c.createLinearGradient(-256, 0, 256, 0); ([[0, 0], [0.24, 0], [0.4, 0.05], [0.52, 0.15], [0.585, 0.2], [0.59, 0.035], [0.72, 0], [1, 0]] as const).forEach(([at, k]) => g.addColorStop(at, `rgb(${Math.round(225 * k)},${Math.round(255 * k)},${Math.round(248 * k)})`)); c.fillStyle = g; c.fillRect(-400, -500, 800, 1000); });

// a photographer's studio: long soft lamps, so a bright line runs along the metal and the glass while the phone turns
function studio(renderer: WebGLRenderer): Texture {
  const s = new Scene(), wall = new Color('#1c302d'); s.background = wall; const soft = (w: number, h: number, x: number, y: number, z: number, k: number, colour = '#ffffff') => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(k), side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  soft(8, 28, -17, 5, 10, 5.2); soft(3, 28, 19, 2, 7, 12, '#fff0d2'); soft(26, 7, 0, 19, 4, 7); soft(34, 12, 0, -17, 2, 0.9, '#3f8f84'); soft(12, 20, -9, 6, -20, 4.5, '#bff1ff'); soft(5, 24, 17, 4, -14, 8, '#ffe7bd'); soft(18, 8, 4, 12, 22, 0.9, '#ffeccb');
  const p = new PMREMGenerator(renderer), t = p.fromScene(s, 0.035).texture; p.dispose(); return t;
}

function build(renderer: WebGLRenderer) {
  const scene = new Scene(); scene.environment = studio(renderer); scene.add(new AmbientLight('#ffffff', 0.25)); const key = new DirectionalLight('#fff6e6', 1.5); key.position.set(-9, 16, 20); scene.add(key);
  const metal = new MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.2, envMapIntensity: 1.15 }), dark = new MeshStandardMaterial({ color: '#050808', roughness: 0.5 }), glass = new MeshPhysicalMaterial({ color: '#020404', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
  const add = (to: Group, g: BufferGeometry, m: any, x = 0, y = 0, z = 0) => { const e = new Mesh(g, m); e.position.set(x, y, z); to.add(e); return e; };

  // the phone
  const phone = new Group(); scene.add(phone); add(phone, slab(W, H, D, R, 0.2), metal);
  const face = new MeshPhysicalMaterial({ color: '#010303', roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.02, emissive: '#ffffff', emissiveIntensity: 1 }); add(phone, pane(W - 0.34, H - 0.34, R - 0.17), face, 0, 0, D / 2 + 0.012);
  const back = new MeshPhysicalMaterial({ color: EMERALD, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.2 }); add(phone, pane(W - 0.34, H - 0.34, R - 0.17), back, 0, 0, -D / 2 - 0.012).rotation.y = Math.PI;
  const [shineA, shineB] = [sheen(), sheen()]; for (const [t, z, y] of [[shineA, D / 2 + 0.03, 0], [shineB, -D / 2 - 0.05, Math.PI]] as const) { t.repeat.set(0.62, 0.62); const m = add(phone, pane(W - 0.34, H - 0.34, R - 0.17), new MeshBasicMaterial({ map: t, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), 0, 0, z); m.rotation.y = y; m.renderOrder = 3; }
  const words = new MeshPhysicalMaterial({ color: '#f3dfb2', metalness: 1, roughness: 0.22, transparent: true, envMapIntensity: 1.6, emissive: '#b89a5e', emissiveIntensity: 0.75 }); words.toneMapped = false; add(phone, new PlaneGeometry(5.9, 2.42), words, 0, -3.3, -D / 2 - 0.03).rotation.y = Math.PI;
  for (const [x, y, r] of [[1.95, 5.75, 1.18], [1.95, 2.95, 1.18], [-0.85, 5.75, 1.18]]) { // three eyes, as on the phone this runs on
    const e = new Group(); e.position.set(x, y, -D / 2); e.rotation.x = -Math.PI / 2; phone.add(e); add(e, new CylinderGeometry(r, r + 0.05, 0.3, 64), metal, 0, 0.13, 0); add(e, new CylinderGeometry(r - 0.13, r - 0.13, 0.05, 64), glass, 0, 0.28, 0);
    add(e, new CylinderGeometry(0.52, 0.52, 0.03, 48), new MeshPhysicalMaterial({ color: '#0d3550', metalness: 0.9, roughness: 0.12, clearcoat: 1 }), 0, 0.31, 0); add(e, new CylinderGeometry(0.22, 0.22, 0.03, 32), dark, 0, 0.325, 0);
  }
  const flash = add(phone, new CircleGeometry(0.34, 32), new MeshStandardMaterial({ color: '#fff3d6', emissive: '#fff3d6', emissiveIntensity: 0.25, roughness: 0.4 }), -0.85, 3.3, -D / 2 - 0.03); flash.rotation.y = Math.PI;
  for (const [y, l] of [[3.6, 2.5], [0.7, 1.35]]) { const b = add(phone, new CapsuleGeometry(0.15, l - 0.3, 6, 14), metal, W / 2 + 0.02, y, 0); b.scale.x = 0.75; }
  add(phone, new BoxGeometry(1.1, 0.06, 0.36), dark, 0, -H / 2 - 0.005, 0); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { const o = add(phone, new CylinderGeometry(0.09, 0.09, 0.03, 14), dark, s * (1.35 + i * 0.32), -H / 2, 0); o.scale.y = 1; }
  const cream = new MeshPhysicalMaterial({ color: '#efe5cf', roughness: 0.45, clearcoat: 0.3 }); add(phone, new BoxGeometry(0.84, 0.5, 0.24), metal, 0, -H / 2 - 0.22, 0); const grip = add(phone, slab(1.34, 1.9, 0.62, 0.3, 0.12), cream, 0, -H / 2 - 1.35, 0); grip.renderOrder = 1; add(phone, new CylinderGeometry(0.24, 0.32, 0.8, 24), cream, 0, -H / 2 - 2.6, 0);

  // the computer
  const pc = new Group(); pc.position.set(6.9, FLOOR + 0.3, -4.4); pc.rotation.y = -0.42; scene.add(pc); const shell = new MeshPhysicalMaterial({ color: '#8d9a98', metalness: 1, roughness: 0.32 });
  add(pc, slab(12, 8, 0.5, 0.7, 0.12), shell).rotation.x = -Math.PI / 2; add(pc, pane(11, 6.9, 0.3), new MeshStandardMaterial({ map: keys(), roughness: 0.7 }), 0, 0.262, 0).rotation.x = -Math.PI / 2;
  const lid = new Group(); lid.position.set(0, 0.2, -3.9); lid.rotation.x = -0.3; pc.add(lid); add(lid, slab(12, 7.9, 0.26, 0.6, 0.08), shell, 0, 3.95, -0.1); add(lid, pane(11.75, 7.65, 0.5), glass, 0, 3.95, 0.04);
  const show = new MeshBasicMaterial({ toneMapped: false }); add(lid, pane(11.2, 7, 0.25), show, 0, 3.98, 0.055); add(pc, new CapsuleGeometry(0.2, 0.55, 6, 14), cream, -6.45, 0.02, 0.6).rotation.z = Math.PI / 2;
  for (const [x, z, w, h, k] of [[6.2, -3.6, 17, 12, 0.6], [-3.8, 1.2, 11, 6, 0.4]]) { const m = add(scene as unknown as Group, new PlaneGeometry(w, h), new MeshBasicMaterial({ map: shade(), transparent: true, opacity: k, depthWrite: false }), x, FLOOR, z); m.rotation.x = -Math.PI / 2; m.renderOrder = -1; }

  // the cable follows the phone: its points are worked out again for every picture
  const N = 72, K = 12, pos = new Float32Array((N + 1) * (K + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array((N + 1) * (K + 1) * 2), idx: number[] = [], tube = new BufferGeometry();
  for (let i = 0; i <= N; i++) for (let k = 0; k <= K; k++) { const a = i * (K + 1) + k; uv[a * 2] = i / N; uv[a * 2 + 1] = k / K; if (i < N && k < K) idx.push(a, a + K + 1, a + 1, a + 1, a + K + 1, a + K + 2); }
  tube.setIndex(idx); tube.setAttribute('uv', new BufferAttribute(uv, 2)); for (const [n, v] of [['position', pos], ['normal', nor]] as const) tube.setAttribute(n, new BufferAttribute(v, 3).setUsage(DynamicDrawUsage));
  const flow = spark(), cord = add(scene as unknown as Group, tube, new MeshPhysicalMaterial({ color: '#efe5cf', roughness: 0.5, emissive: '#ffffff', emissiveMap: flow, emissiveIntensity: 2.2 })); cord.frustumCulled = false;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), at = new Vector3(), t = new Vector3(), n = new Vector3(), m = new Vector3(), z = new Vector3(0, 0, 1); pc.updateMatrixWorld(); d.set(-6.9, 0.02, 0.6).applyMatrix4(pc.matrixWorld); c.set(-9.3, 0.1, 1.2).applyMatrix4(pc.matrixWorld);
  const lay = () => {
    phone.updateMatrixWorld(); a.set(0, -H / 2 - 2.9, 0).applyMatrix4(phone.matrixWorld); b.set(0, -H / 2 - 5.6, 0).applyMatrix4(phone.matrixWorld); b.y = Math.max(b.y, FLOOR + 0.1);
    for (let i = 0; i <= N; i++) {
      const u = i / N, v = 1 - u; at.set(0, 0, 0).addScaledVector(a, v * v * v).addScaledVector(b, 3 * v * v * u).addScaledVector(c, 3 * v * u * u).addScaledVector(d, u * u * u); at.y = Math.max(at.y, FLOOR + 0.2);
      t.set(0, 0, 0).addScaledVector(a, -v * v).addScaledVector(b, v * v - 2 * v * u).addScaledVector(c, 2 * v * u - u * u).addScaledVector(d, u * u).normalize(); n.crossVectors(t, z).normalize(); m.crossVectors(t, n);
      for (let k = 0; k <= K; k++) { const g = (k / K) * TAU, s = Math.sin(g), o = Math.cos(g), e = (i * (K + 1) + k) * 3; for (const [j, f] of [[0, 'x'], [1, 'y'], [2, 'z']] as const) { const q = n[f] * o + m[f] * s; nor[e + j] = q; pos[e + j] = at[f] + q * 0.2; } }
    }
    tube.attributes.position.needsUpdate = true; tube.attributes.normal.needsUpdate = true;
  };
  return { scene, phone, face, show, words, flow, lay, shineA, shineB };
}

// one round takes fourteen seconds: a look at the front, over to the back, a look at the back, and over again. x runs from 0 to 1 while a hand turns it:
// like something with weight, slowly under way and slowly to rest, and never past its place
const LOOP = 14, hand = (x: number) => { const s = x * x * x * (x * (x * 6 - 15) + 10); return s * 0.72 + (1 - (1 - x) ** 3) * x * x * 0.28 * (3 - 2 * x); };
const part = (t: number, from: number, long: number) => Math.min(1, Math.max(0, (t - from) / long));
export const pose = (time: number) => {
  const t = time % LOOP, p = part(t, 3, 3), q = part(t, 9.6, 3), up = Math.sin(Math.PI * hand(p)) ** 2 + Math.sin(Math.PI * hand(q)) ** 2;
  return { yaw: Math.floor(time / LOOP) * TAU + Math.PI * (hand(p) + hand(q)) + 0.42 + 0.14 * Math.sin((time * TAU) / 7), pitch: 0.035 * Math.sin((time * TAU) / 7 + 1) + 0.15 * up, roll: 0.012 * Math.sin((time * TAU) / 14) - 0.075 * up, lift: 0.14 * Math.sin((time * TAU) / 7) + 0.25 * up, near: 1 * up };
};

const PhoneStage: React.FC<{ shelves: Shelf[]; label: string; otherwise: React.ReactNode }> = ({ shelves, label, otherwise }) => {
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<ReturnType<typeof build> | null>(null), [no, setNo] = useState(false), rows = shelves.join();
  useEffect(() => {
    const el = canvas.current; if (!el) return undefined; let renderer: WebGLRenderer;
    try { renderer = new WebGLRenderer({ canvas: el, antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch { setNo(true); return undefined; } // no 3D in this browser: the drawn rack
    renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; const s = build(renderer), camera = new PerspectiveCamera(26, 1, 10, 120); stage.current = s;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; let frame = 0, last = 0, clock = still ? 0.9 : 0, pace = 1, seen = true, gone = false, turn = 0, tip = 0, speed = 0, held: { x: number; y: number; id: number } | null = null, free = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; free = held ? 0 : free + dt; pace += ((held || free < 1.2 ? 0 : 1) - pace) * Math.min(1, dt * 3); if (!still) clock += dt * pace;
      if (!held) { turn += speed * dt; speed *= Math.exp(-dt * 2.4); if (free > 1.2) { turn += (Math.round(turn / TAU) * TAU - turn) * (1 - Math.exp(-dt * 2.2)); tip -= tip * (1 - Math.exp(-dt * 2.2)); } }
      const p = pose(clock); s.phone.rotation.set(p.pitch + tip, p.yaw + turn, p.roll, 'YXZ'); s.phone.position.set(-3.9, 2.25 + p.lift, 1.4 + p.near);
      const y = p.yaw + turn, front = Math.atan2(Math.sin(y), Math.cos(y)), rear = Math.atan2(-Math.sin(y), -Math.cos(y)); s.shineA.offset.set(0.02 + front * 0.62, 0.19 + p.pitch * 0.4); s.shineB.offset.set(0.02 + rear * 0.62, 0.19 + p.pitch * 0.4); s.face.emissiveIntensity = 0.3 + 0.75 * Math.max(0, Math.cos(front)) ** 1.5; // the screen wakes as it turns to you
      s.flow.offset.x = still ? 0 : now / 2600; s.lay(); renderer.render(s.scene, camera);
    };
    const run = (now: number) => { draw(now); frame = seen && !document.hidden && (!still || held || Math.abs(speed) > 0.01 || free < 4) ? requestAnimationFrame(run) : 0; };
    const wake = () => { if (!frame && !gone) { last = performance.now(); frame = requestAnimationFrame(run); } };
    const size = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(w, h, false); camera.aspect = w / h; const tall = Math.max(25.4, 24 / camera.aspect); camera.position.set(1.75, 2.2, tall / 2 / Math.tan((13 * Math.PI) / 180)); camera.lookAt(1.75, -0.55, 0); camera.updateProjectionMatrix(); wake(); };
    const words = () => { const e = engraved(); s.words.alphaMap = e; s.words.needsUpdate = true; }; words(); size();
    const fit = new ResizeObserver(size), eye = new IntersectionObserver(l => { seen = l[0].isIntersecting; wake(); }); fit.observe(el); eye.observe(el); document.addEventListener('visibilitychange', wake);
    const down = (e: PointerEvent) => { held = { x: e.clientX, y: e.clientY, id: e.pointerId }; speed = 0; el.setPointerCapture(e.pointerId); wake(); }, up = (e: PointerEvent) => { if (held?.id === e.pointerId) held = null; };
    const move = (e: PointerEvent) => { if (!held || held.id !== e.pointerId) return; const x = (e.clientX - held.x) * 0.013; turn += x; speed = x * 55; tip = Math.max(-0.5, Math.min(0.5, tip + (e.clientY - held.y) * 0.005)); held = { x: e.clientX, y: e.clientY, id: e.pointerId }; };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { gone = true; cancelAnimationFrame(frame); fit.disconnect(); eye.disconnect(); document.removeEventListener('visibilitychange', wake); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); stage.current = null; renderer.dispose(); renderer.forceContextLoss(); };
  }, []);
  // the letters need their font, and the shelves come from the server a moment later
  useEffect(() => {
    let here = true; const put = () => { const s = stage.current; if (!here || !s) return; const list = rows ? (rows.split(',') as Shelf[]) : [], e = screenOf(list); s.face.emissiveMap = e; s.face.needsUpdate = true; s.show.map = laptopScreen(list); s.show.needsUpdate = true; s.words.alphaMap = engraved(); s.words.needsUpdate = true; };
    put(); void Promise.all([document.fonts?.load(`700 92px "Alexandria Variable"`, NAME), document.fonts?.load(`500 66px "Alexandria Variable"`, OWNER)]).then(put, () => { /* the letters of the system */ }); return () => { here = false; };
  }, [rows]);
  if (no) return <>{otherwise}</>;
  return <canvas ref={canvas} role="img" aria-label={label} className="block w-full max-w-[30rem] h-[23.5rem] sm:h-[29rem] cursor-grab active:cursor-grabbing" style={{ touchAction: 'pan-y' }} />;
};
export default PhoneStage;
