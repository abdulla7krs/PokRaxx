// @group Handover : runs inside a website's own program, for one planned restart only (see frontDoor.ts). While the website is away the
// dashboard answers on its port and keeps the visitors waiting. Two programs cannot have the same port, so at the moment this program
// wants to open it, this small piece asks the dashboard to let go. ezrun.sh loads it with NODE_OPTIONS=--require. It does nothing when
// no restart is going on, and whatever goes wrong here must never keep the program from starting. No other file may be needed here.
import fs from 'fs';
import net from 'net';

try {
  const MARK = process.env.EZ_DOOR || '/tmp/.ez-door', ASK = `${MARK}.ask`, port = Number(fs.readFileSync(MARK, 'utf8').trim());
  const server = net.Server.prototype as any, listen = server.listen;
  if (port > 0) server.listen = function (...a: any[]) {
    const first = a[0], wanted = Number(first && typeof first === 'object' ? first.port : first);
    if (wanted === port) {
      server.listen = listen; // only the first time
      try {
        if (fs.existsSync(MARK)) {
          fs.writeFileSync(ASK, ''); // the dashboard lets go of the port, then takes this file away
          const nap = new Int32Array(new SharedArrayBuffer(4)), end = Date.now() + 3000;
          while (fs.existsSync(ASK) && Date.now() < end) Atomics.wait(nap, 0, 0, 10);
        }
      } catch { /* then it finds out by itself whether the port is free */ }
      for (const f of [ASK, MARK]) try { fs.unlinkSync(f); } catch { /* gone already */ }
    }
    return listen.apply(this, a);
  };
} catch { /* no restart is going on */ }
