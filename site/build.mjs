// node build.mjs : makes ../docs, the page that GitHub Pages shows. release.json tells the version, the size and the SHA-256 of the newest setup
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { words, REPO, HOME, FILE } from './words.mjs';
const here = import.meta.dirname, out = path.join(here, '../docs'), put = path.join(out, 'assets'), fonts = path.join(here, '../desktop/ui/fonts'), rel = JSON.parse(fs.readFileSync(path.join(here, 'release.json'), 'utf8'));
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(put, { recursive: true });
await build({ entryPoints: [path.join(here, 'page.ts')], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: path.join(put, 'page.js'), legalComments: 'none', banner: { js: '/* PokRaxx, (c) 2027 Abdullah Al-Kharusi, AGPL-3.0-or-later. Contains three.js, MIT, (c) three.js authors */' }, nodePaths: [path.join(here, 'node_modules'), ...(process.env.MODULES ? [process.env.MODULES] : [])] });
const faces = fs.readFileSync(path.join(here, '../desktop/ui/app.css'), 'utf8').split('\n').filter(l => l.startsWith('@font-face')).map(l => l.replace('./fonts/', '').replace("format('woff2');", "format('woff2'); font-display: swap;")).join('\n');
fs.writeFileSync(path.join(put, 'page.css'), faces + '\n' + fs.readFileSync(path.join(here, 'page.css'), 'utf8'));
for (const f of fs.readdirSync(fonts)) fs.copyFileSync(path.join(fonts, f), path.join(put, f)); for (const f of fs.readdirSync(path.join(here, 'pictures'))) fs.copyFileSync(path.join(here, 'pictures', f), path.join(put, f));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const page = lang => {
  const w = words[lang], up = lang === 'ar' ? '' : '../', at = up + 'assets/', url = lang === 'ar' ? HOME : HOME + 'en/', bi = s => esc(s).replace(/(SHA-256|AGPL-3\.0|Node\.js|EZ PM2 GUI|Chandan Bhagat)/g, '<bdi>$1</bdi>');
  const get = `<div class="do"><a class="get" href="${FILE}">${w.get}</a><a class="link" href="${REPO}">${w.code}</a><p class="size">${w.small(rel.size)}</p><p class="told" role="status"></p></div>`;
  const step = (id, more = '') => `<section class="step" data-step="${id}"><div><${id === 'hello' ? 'h1' : 'h2'}>${bi(w[id][0])}</${id === 'hello' ? 'h1' : 'h2'}><p class="lead">${bi(w[id][1])}</p>${more}</div></section>`;
  return `<!doctype html>
<html lang="${lang}" dir="${w.dir}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#05100e">
<title>${w.title}</title><meta name="description" content="${esc(w.about)}"><link rel="canonical" href="${url}"><link rel="alternate" hreflang="ar" href="${HOME}"><link rel="alternate" hreflang="en" href="${HOME}en/">
<meta property="og:type" content="website"><meta property="og:site_name" content="PokRaxx"><meta property="og:title" content="${esc(w.title)}"><meta property="og:description" content="${esc(w.about)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${HOME}assets/share-${lang}.png"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="640"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${at}icon.png" type="image/png"><link rel="apple-touch-icon" href="${at}icon.png">
<link rel="preload" href="${at}alexandria-${lang === 'ar' ? 'arabic' : 'latin'}-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${at}page.css">${lang === 'ar' ? `
<script>try{var l=localStorage.getItem('lang');if(l?l==='en':!(navigator.languages||[navigator.language]).some(function(x){return/^ar/i.test(x)}))location.replace('en/')}catch(e){}</script>` : ''}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'PokRaxx', operatingSystem: 'Windows 10, Windows 11', applicationCategory: 'DeveloperApplication', description: w.about, url, downloadUrl: FILE, softwareVersion: rel.version, license: 'https://www.gnu.org/licenses/agpl-3.0.html', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, author: { '@type': 'Person', name: lang === 'ar' ? 'عبدالله الخروصي' : 'Abdullah Al-Kharusi', url: 'https://abdullahkrs.com' } })}</script>
</head>
<body>
<header class="top"><strong>PokRaxx</strong><a class="link" href="${REPO}">GitHub</a><a class="link lang" lang="${lang === 'ar' ? 'en' : 'ar'}" href="${lang === 'ar' ? 'en/' : '../'}">${w.other}</a></header>
<main>
<div class="journey"><div class="stage" aria-hidden="true"><canvas></canvas></div>
${step('hello', get)}
${step('plug')}
${step('work')}
${step('done')}
</div>
<section class="part walk"><h2>${w.walk[0]}</h2><p class="lead">${w.walk[1]}</p><ol class="shots" tabindex="0" aria-label="${esc(w.walk[0])}">${w.shots.map(([f, t]) => `<li><figure><img src="${at}app-${f}-${lang}.webp" width="1240" height="800" loading="lazy" alt="${esc(t)}"><figcaption>${t}</figcaption></figure></li>`).join('')}</ol></section>
<section class="part deep"><h2>${w.board[0]}</h2><p class="lead">${w.board[1]}</p>
<div class="board"><img class="wide" src="${at}dashboard.webp" width="2160" height="1350" loading="lazy" alt="${esc(w.boardAlt)}"><img class="slim" src="${at}dashboard-phone.webp" width="824" height="1784" loading="lazy" alt="${esc(w.boardAlt2)}"></div>
<div class="can">${w.can.map(([h, p]) => `<div><h3>${h}</h3><p>${p}</p></div>`).join('')}</div></section>
<section class="part"><h2>${w.runs[0]}</h2><ul class="runs">${w.runs[1].map(x => `<li>${x}</li>`).join('')}</ul><p class="lead">${bi(w.runsP)}</p></section>
<section class="part deep"><div class="two"><h2><span>${w.safe[0]}</span><span>${w.safe[1]}</span></h2><ul class="safe">${w.safeP.map(x => `<li>${x}</li>`).join('')}</ul></div></section>
<section class="part"><div class="two"><h2>${w.need}</h2><dl class="need">${w.needs.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div></section>
<section class="part deep"><div class="two"><h2>${w.warn}</h2><div class="warn">${w.warnP.map(x => `<p>${bi(x)}</p>`).join('')}<div class="print"><small><span>${bi(w.sha)}</span><span>${w.version} <bdi>${rel.version}</bdi></span><button class="copy" data-text="${rel.sha256}">${w.copy}</button></small><code>${rel.sha256}</code></div><div class="print"><small><span>${bi(w.how)}</span></small><code>Get-FileHash PokRaxx-Setup.exe</code></div></div></div></section>
<section class="part"><h2>${w.ask}</h2><div class="asks">${w.asks.map(([q, a]) => `<details><summary>${q}</summary><p>${bi(a)}</p></details>`).join('')}</div></section>
<section class="part last"><h2>${w.hello[0]}</h2>${get}</section>
</main>
<footer><p><strong>${w.open}.</strong> ${w.openP}</p><nav><a class="link" href="${REPO}">${w.star}</a><a class="link" href="${REPO}/issues">${w.bug}</a><a class="link" href="${REPO}/blob/main/SOURCES.md">${w.sources}</a><a class="link" href="https://abdullahkrs.com">${w.made}</a></nav><p>${bi(w.based)}</p><p>${bi(w.rights)}</p></footer>
<script type="application/json" id="say">${JSON.stringify({ phone: w.phone, linked: w.linked, running: w.running, sending: w.sending, send: w.send, sendSmall: w.sendSmall, copied: w.copied, got: w.got, copiedSha: w.copiedSha }).replace(/</g, '\\u003c')}</script>
<script type="module" src="${at}page.js"></script>
</body>
</html>
`; };
fs.writeFileSync(path.join(out, 'index.html'), page('ar')); fs.mkdirSync(path.join(out, 'en')); fs.writeFileSync(path.join(out, 'en/index.html'), page('en')); fs.writeFileSync(path.join(out, '.nojekyll'), ''); fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');
console.log('docs:', fs.readdirSync(put).map(f => `${f} ${Math.round(fs.statSync(path.join(put, f)).size / 1024)}K`).join(', '));
