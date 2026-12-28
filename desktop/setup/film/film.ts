// Films the scenes of the setup with the app's own stage. One long take: every scene ends where the next one begins
import { Stage } from '../../ui/stage/Stage';
import * as paint from '../../ui/stage/screens';
import '../../ui/app.css';
const st: any = new Stage(document.querySelector('canvas')!), F = 60, draw = st.r.render.bind(st.r); let seen = true; st.r.render = (a: any, b: any) => { if (seen) draw(a, b); };
const step = (see: boolean) => { seen = see; st.draw(1 / F); };
const unseen = (s: number) => { for (let i = 0; i < s * F; i++) step(false); };
const clock = (x: number) => { st.clock = x; };          // the movements come round every 8 seconds
const settle = () => { unseen(9); clock(0); };
const logo = (c: CanvasRenderingContext2D, time: number) => { paint.logo(c, Math.min(1, time / 1.3)); return time < 1.3; };
const off = (c: CanvasRenderingContext2D) => { c.fillStyle = '#020505'; c.fillRect(0, 0, paint.SW, paint.SH); };
// name: how long it is, and what happens before its first picture and in the course of it
const scenes: Record<string, { long: number; start: () => void; at?: Record<number, () => void> }> = {
  enter: { long: 5, start: () => { st.rtl(true, true); clock(3); st.show(logo); st.go('hello'); } },
  hello: { long: 8, start: settle },
  plug: { long: 5, start: () => { settle(); clock(3); st.go('work'); st.plug(1); } },
  work: { long: 8, start: settle },
  done: { long: 5, start: () => { settle(); clock(3); st.stepDone(); st.spin(Math.PI * 2, 3.4); } },
  off: { long: 5, start: () => { st.spins = []; st.spun = 0; settle(); clock(3); st.plug(0); }, at: { 24: () => st.show(off), 40: () => { st.go('dark'); st.light.to = 0.2; st.wall.to = 0.42; st.p.x.to = 9; st.p.y.to = 0.2; st.p.yaw.to = 2.7; } } },
};
let now = '', i = 0;
Object.assign(window, { film: { stage: st, scenes, begin: (n: string) => { now = n; i = 0; scenes[n].start(); return scenes[n].long * F; }, next: () => { scenes[now].at?.[i]?.(); i++; step(true); return (st.el as HTMLCanvasElement).toDataURL('image/png'); } }, ready: document.fonts.load('700 104px "Alexandria"', 'PokRaxx').then(() => { st.gone = true; cancelAnimationFrame(st.frame); st.dpr = 1.5; st.r.setPixelRatio(1.5); st.r.setSize(960, 600, false); return true; }) });
