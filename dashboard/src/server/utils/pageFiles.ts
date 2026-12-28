// @group PageFiles : how a browser gets the dashboard's own files, and what it may keep.
// The page itself is never kept. A kept page of an older version asks for scripts that are gone from the server, and then there is nothing to see but white:
// the files of a package all carry the same date (1985) and Cloudflare takes the ETag away from pages, so after an update "has it changed?" was answered with "no".
// What has its fingerprint in its name (static/) never changes and may be kept for a year.
import express from 'express';
import path from 'path';

// a page from before the update asks for its script: it gets a few words that open the page again, once, and with that the new one
const AGAIN = "(function(){try{var s=sessionStorage;if(+s.getItem('ez-old')>Date.now()-60000)return;s.setItem('ez-old',Date.now())}catch(e){return}location.reload()})();";

export const sendPage = (res: express.Response, build: string): void => {
  res.sendFile(path.join(build, 'index.html'), { etag: false, lastModified: false, cacheControl: false, headers: { 'Cache-Control': 'no-store' } }, err => { if (err && !res.headersSent) res.status(500).type('txt').send('ملفات الصفحة ناقصة'); });
};
export function pageFiles(app: express.Express, build: string, own: string[] | null = null): void {
  app.use('/static', express.static(path.join(build, 'static'), { index: false, immutable: true, maxAge: '365d', lastModified: false }), (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); if (/^\/js\/main\.[0-9a-f]+\.js$/.test(req.path)) res.type('js').send(AGAIN); else res.status(404).end();
  });
  // sw.js, look.js, the icons: asked for again every time, and only sent again when they changed
  const rest = express.static(build, { index: false, lastModified: false, cacheControl: false, setHeaders: r => { r.setHeader('Cache-Control', 'no-cache'); } });
  app.use((req, res, next) => (req.path === '/index.html' || (own && !own.includes(req.path)) ? next() : rest(req, res, next)));
}
