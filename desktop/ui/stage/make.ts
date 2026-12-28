// The things that stand on the stage: the phone, its cable, the ring of light. Everything is drawn here, nothing is loaded.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, Shape, ShaderMaterial, ShapeGeometry, SRGBColorSpace, Texture, Vector3, WebGLRenderer, type Material,
} from 'three';

export const W = 7.5, H = 16.2, D = 0.86, R = 1.15, TAU = Math.PI * 2, RING = 9.7;
export const GOLD = '#dcc9a2', EMERALD = '#0b3f39', CREAM = '#f5e9d0', FONT = '"Alexandria", "IBM Plex Sans Arabic", sans-serif';
export const NAME = 'PokRaxx', OWNER = 'عبدالله الخروصي', YEAR = 2027, SITE = 'abdullahkrs.com';

const plate = (w: number, h: number, r: number) => {
  const s = new Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false); return s;
};
const slab = (w: number, h: number, d: number, r: number, b: number) => { const g = new ExtrudeGeometry(plate(w - 2 * b, h - 2 * b, Math.max(r - b, 0.01)), { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 8, curveSegments: 36 }); g.translate(0, 0, -d / 2 + b); return g; };
const pane = (w: number, h: number, r: number) => { const g = new ShapeGeometry(plate(w, h, r), 36), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5); return g; };
export const paint = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, colour = true) => { const e = document.createElement('canvas'); e.width = w; e.height = h; const c = e.getContext('2d'); if (c) draw(c); const t = new CanvasTexture(e); if (colour) t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };

// the words on the back, in the metal of the frame
export const engraved = () => paint(1024, 420, c => { c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 420); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = `700 196px ${FONT}`; c.fillText(NAME, 512, 178); c.fillStyle = '#c4c4c4'; c.direction = 'rtl'; c.font = `500 62px ${FONT}`; c.fillText(`© ${YEAR} ${OWNER}`, 512, 300); c.direction = 'ltr'; c.font = `500 58px ${FONT}`; c.fillText(SITE, 512, 392); }, false);
// the light that runs over the glass while it turns: one wide, quiet band with a clean edge
const sheen = () => paint(512, 512, c => { c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512); c.translate(256, 256); c.rotate(-0.5); const g = c.createLinearGradient(-256, 0, 256, 0); ([[0, 0], [0.24, 0], [0.4, 0.05], [0.52, 0.13], [0.585, 0.17], [0.59, 0.03], [0.72, 0], [1, 0]] as const).forEach(([at, k]) => g.addColorStop(at, `rgb(${Math.round(225 * k)},${Math.round(255 * k)},${Math.round(248 * k)})`)); c.fillStyle = g; c.fillRect(-400, -500, 800, 1000); });
const spark = () => { const t = paint(256, 4, c => { const g = c.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, '#000'); g.addColorStop(0.42, '#000'); g.addColorStop(0.72, '#7a5a2a'); g.addColorStop(0.9, '#ffe9bf'); g.addColorStop(0.95, '#000'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 256, 4); }); t.wrapS = RepeatWrapping; return t; };

// a photographer's studio: long soft lamps, so a bright line runs along the metal and the glass while the phone turns
export function studio(renderer: WebGLRenderer): Texture {
  const s = new Scene(); s.background = new Color('#142422'); const soft = (w: number, h: number, x: number, y: number, z: number, k: number, colour = '#ffffff') => { const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(k), side: DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  soft(8, 28, -17, 5, 10, 5.2); soft(3, 28, 19, 2, 7, 12, '#fff0d2'); soft(26, 7, 0, 19, 4, 7); soft(34, 12, 0, -17, 2, 0.7, '#3f8f84'); soft(12, 20, -9, 6, -20, 2.7, '#bff1ff'); soft(5, 24, 17, 4, -14, 8, '#ffe7bd'); soft(18, 8, 4, 12, 22, 0.7, '#ffeccb');
  const p = new PMREMGenerator(renderer), t = p.fromScene(s, 0.035).texture; p.dispose(); return t;
}

export interface Phone { all: Group; screen: MeshBasicMaterial; words: MeshPhysicalMaterial; shineA: Texture; shineB: Texture; sweep: ShaderMaterial }
export function makePhone(): Phone {
  const all = new Group(), metal = new MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.2, envMapIntensity: 1.15 }), dark = new MeshStandardMaterial({ color: '#050808', roughness: 0.5 }), glass = new MeshPhysicalMaterial({ color: '#020404', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
  const add = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => { const e = new Mesh(g, m); e.position.set(x, y, z); all.add(e); return e; };
  add(slab(W, H, D, R, 0.2), metal); add(pane(W - 0.3, H - 0.3, R - 0.15), glass, 0, 0, D / 2 + 0.012);
  const screen = new MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true }); const pic = add(pane(W - 0.62, H - 0.62, R - 0.31), screen, 0, 0, D / 2 + 0.02); pic.renderOrder = 2;
  const back = new MeshPhysicalMaterial({ color: EMERALD, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.2 }); add(pane(W - 0.34, H - 0.34, R - 0.17), back, 0, 0, -D / 2 - 0.012).rotation.y = Math.PI;
  const [shineA, shineB] = [sheen(), sheen()]; for (const [t, z, y] of [[shineA, D / 2 + 0.035, 0], [shineB, -D / 2 - 0.05, Math.PI]] as const) { t.repeat.set(0.62, 0.62); const m = add(pane(W - 0.34, H - 0.34, R - 0.17), new MeshBasicMaterial({ map: t, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), 0, 0, z); m.rotation.y = y; m.renderOrder = 3; }
  // a line of light that runs down the screen when a step is done
  const sweep = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { at: { value: -1 }, k: { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 v; uniform float at,k; void main(){ float d=(1.-v.y)-at; float tail=d<0.?exp(d*7.)*.34:0.; float line=exp(-abs(d)*260.)*1.1+exp(-abs(d)*46.)*.35; float edge=smoothstep(0.,.1,v.x)*smoothstep(1.,.9,v.x); gl_FragColor=vec4(vec3(1.,.93,.78)*(line+tail)*k*edge,1.); }' });
  const s = add(pane(W - 0.62, H - 0.62, R - 0.31), sweep, 0, 0, D / 2 + 0.04); s.renderOrder = 4;
  const words = new MeshPhysicalMaterial({ color: '#f3dfb2', metalness: 1, roughness: 0.22, transparent: true, envMapIntensity: 1.6, emissive: '#b89a5e', emissiveIntensity: 0.55 }); words.toneMapped = false; add(new PlaneGeometry(5.9, 2.42), words, 0, -3.3, -D / 2 - 0.03).rotation.y = Math.PI;
  for (const [x, y, r] of [[1.95, 5.75, 1.18], [1.95, 2.95, 1.18], [-0.85, 5.75, 1.18]]) { // three eyes
    const e = new Group(); e.position.set(x, y, -D / 2); e.rotation.x = -Math.PI / 2; all.add(e); const on = (g: BufferGeometry, m: Material, h: number) => { const k = new Mesh(g, m); k.position.y = h; e.add(k); };
    on(new CylinderGeometry(r, r + 0.05, 0.3, 72), metal, 0.13); on(new CylinderGeometry(r - 0.13, r - 0.13, 0.05, 72), glass, 0.28); on(new CylinderGeometry(0.52, 0.52, 0.03, 48), new MeshPhysicalMaterial({ color: '#0d3550', metalness: 0.9, roughness: 0.12, clearcoat: 1 }), 0.31); on(new CylinderGeometry(0.22, 0.22, 0.03, 32), dark, 0.325);
  }
  add(new CircleGeometry(0.34, 32), new MeshStandardMaterial({ color: '#fff3d6', emissive: '#fff3d6', emissiveIntensity: 0.25, roughness: 0.4 }), -0.85, 3.3, -D / 2 - 0.03).rotation.y = Math.PI;
  for (const [y, l] of [[3.6, 2.5], [0.7, 1.35]]) add(new CapsuleGeometry(0.15, l - 0.3, 6, 14), metal, W / 2 + 0.02, y, 0).scale.x = 0.75;
  add(new BoxGeometry(1.1, 0.06, 0.36), dark, 0, -H / 2 - 0.005, 0); for (let i = 0; i < 5; i++) for (const k of [-1, 1]) add(new CylinderGeometry(0.09, 0.09, 0.03, 14), dark, k * (1.35 + i * 0.32), -H / 2, 0);
  return { all, screen, words, shineA, shineB, sweep };
}

export interface Cable { plug: Group; cord: Mesh; flow: Texture; lay: (exit: Vector3, sag: number) => void }
export function makeCable(scene: Scene): Cable {
  const plug = new Group(), cream = new MeshPhysicalMaterial({ color: '#efe5cf', roughness: 0.42, clearcoat: 0.35 }), metal = new MeshPhysicalMaterial({ color: '#e9e2d2', metalness: 1, roughness: 0.22 }), dark = new MeshStandardMaterial({ color: '#0a0e0e', roughness: 0.6 }); scene.add(plug);
  const add = (g: BufferGeometry, m: Material, y: number) => { const e = new Mesh(g, m); e.position.y = y; plug.add(e); return e; };
  // its tip is the origin: at the tip's place in the port the plug is all the way in
  add(slab(0.86, 1.05, 0.3, 0.14, 0.04), metal, -0.52); add(slab(0.66, 0.05, 0.13, 0.02, 0.01), dark, 0.01); add(slab(1.34, 1.95, 0.64, 0.3, 0.13), cream, -2); add(new CylinderGeometry(0.24, 0.33, 0.85, 28), cream, -3.35);
  const N = 84, K = 14, pos = new Float32Array((N + 1) * (K + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array((N + 1) * (K + 1) * 2), idx: number[] = [], tube = new BufferGeometry();
  for (let i = 0; i <= N; i++) for (let k = 0; k <= K; k++) { const a = i * (K + 1) + k; uv[a * 2] = i / N; uv[a * 2 + 1] = k / K; if (i < N && k < K) idx.push(a, a + K + 1, a + 1, a + 1, a + K + 1, a + K + 2); }
  tube.setIndex(idx); tube.setAttribute('uv', new BufferAttribute(uv, 2)); for (const [n, v] of [['position', pos], ['normal', nor]] as const) tube.setAttribute(n, new BufferAttribute(v, 3).setUsage(DynamicDrawUsage));
  const flow = spark(), cord = new Mesh(tube, new MeshPhysicalMaterial({ color: '#efe5cf', roughness: 0.5, emissive: '#ffffff', emissiveMap: flow, emissiveIntensity: 0 })); cord.frustumCulled = false; scene.add(cord);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), at = new Vector3(), t = new Vector3(), n = new Vector3(), m = new Vector3(), z = new Vector3(0, 0, 1);
  const lay = (d: Vector3, sag: number) => {
    plug.updateMatrixWorld(); a.set(0, -3.7, 0).applyMatrix4(plug.matrixWorld); b.set(0, -3.7 - sag, 0).applyMatrix4(plug.matrixWorld); c.set(d.x * 0.35 + a.x * 0.65, d.y + 1.2, d.z);
    for (let i = 0; i <= N; i++) {
      const u = i / N, v = 1 - u; at.set(0, 0, 0).addScaledVector(a, v * v * v).addScaledVector(b, 3 * v * v * u).addScaledVector(c, 3 * v * u * u).addScaledVector(d, u * u * u);
      t.set(0, 0, 0).addScaledVector(a, -v * v).addScaledVector(b, v * v - 2 * v * u).addScaledVector(c, 2 * v * u - u * u).addScaledVector(d, u * u).normalize(); n.crossVectors(t, z).normalize(); m.crossVectors(t, n);
      for (let k = 0; k <= K; k++) { const g = (k / K) * TAU, s = Math.sin(g), o = Math.cos(g), e = (i * (K + 1) + k) * 3; for (const [j, f] of [[0, 'x'], [1, 'y'], [2, 'z']] as const) { const q = n[f] * o + m[f] * s; nor[e + j] = q; pos[e + j] = at[f] + q * 0.21; } }
    }
    tube.attributes.position.needsUpdate = true; tube.attributes.normal.needsUpdate = true;
  };
  return { plug, cord, flow, lay };
}

// The ring: a thin dark track, and the light that fills it. One polygon, everything else is worked out per pixel, so it stays sharp at every size.
export function makeRing(): Mesh<PlaneGeometry, ShaderMaterial> {
  const m = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { draw: { value: 0 }, fill: { value: 0 }, time: { value: 0 }, live: { value: 1 }, full: { value: 0 } },
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 p; uniform float draw,fill,time,live,full; const float R=${RING.toFixed(3)},T=6.2831853;
      void main(){
        float r=length(p),d=abs(r-R),px=fwidth(r); float a=atan(p.x,p.y); if(a<0.)a+=T; a/=T; // from the top, clockwise
        float shown=smoothstep(draw,draw-.004,a)*step(.0001,draw); float line=smoothstep(.03+px,.03,d);
        vec3 gold=vec3(1.,.9,.7), c=gold*line*.17*shown;
        float on=smoothstep(fill,fill-.0015,a)*step(.0005,fill); float back=fill-a; // how far behind the head
        float soft=mix(smoothstep(0.,.035,a),1.,full); float trail=.55+.45*exp(-back*5.); float body=smoothstep(.085+px,.085,d);
        c+=gold*body*on*mix(trail,1.,full); c+=gold*exp(-d*3.4)*on*soft*(.1+.22*exp(-back*9.))*mix(1.,.8,full);
        float ha=fill*T; vec2 h=vec2(sin(ha),cos(ha))*R; float hd=length(p-h); float beat=.86+.14*sin(time*2.4);
        c+=(vec3(1.,.96,.86)*smoothstep(.17+px,.15,hd)+gold*exp(-hd*1.5)*.5*beat)*step(.0005,fill)*live*(1.-full)*smoothstep(.93,1.,draw);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const g = new Mesh(new PlaneGeometry(RING * 2 + 6, RING * 2 + 6), m); g.renderOrder = -1; return g;
}

// the room: one lamp on a dark green wall. The grain keeps the wide, dark gradient free of stripes
export function makeRoom(): Mesh<PlaneGeometry, ShaderMaterial> {
  const m = new ShaderMaterial({
    depthWrite: false, depthTest: false, uniforms: { at: { value: new Vector3(0.3, 0.55, 1.5) }, k: { value: 0 }, warm: { value: 0 } }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy*2.,1.,1.); }',
    fragmentShader: `varying vec2 v; uniform vec3 at; uniform float k,warm; float n(vec2 q){ return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 q=(v-at.xy)*vec2(at.z,1.); float d=length(q*vec2(1.,.92)); vec3 far=vec3(.0195,.052,.047), mid=vec3(.040,.152,.136), hot=mix(vec3(.082,.300,.265),vec3(.104,.345,.297),warm);
        vec3 c=mix(hot,mid,smoothstep(0.,.52,d)); c=mix(c,far,smoothstep(.26,1.02,d)); c=mix(vec3(.010,.024,.022),c,k); c+=(n(gl_FragCoord.xy)-.5)/210.; gl_FragColor=vec4(c,1.); }`,
  });
  const g = new Mesh(new PlaneGeometry(1, 1), m); g.frustumCulled = false; g.renderOrder = -10; return g;
}
