// out/ = the app's own files. The big parts (what goes onto the phone, and adb) are added when it is packed.
import { build } from 'esbuild'; import { build as vite } from 'vite'; import fs from 'node:fs';
fs.rmSync('out', { recursive: true, force: true }); await vite({ logLevel: 'warn' });
const o = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
await build({ ...o, entryPoints: ['main/main.ts'], outfile: 'out/main.js' }); await build({ ...o, entryPoints: ['main/preload.ts'], outfile: 'out/preload.js' }); const dev = fs.readdirSync('out/ui/assets').filter(f => f.endsWith('.js')).some(f => fs.readFileSync(`out/ui/assets/${f}`, 'utf8').includes('__put')); if (dev) throw new Error('the stand-in is in the finished app'); console.log('built', fs.readdirSync('out').join(' '));
