import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon, ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { CHANGED_SINCE, edition, LICENCE, MEANING, NAME, ORIGIN, OWNER, OWNER_LATIN, SITE, YEAR } from '../brand';
import { count } from '../L';
import { later } from '../utils/later';
import { bad, errOf, Said, saveAs } from './project/shared';
import type { Shelf } from './PhoneStage';

// @group Rights : whose work this is, what it was made from, and under which licence. Everything here has to be true: the original author keeps his rights.
// the phone in 3D is a big part, and only this page has it
const PhoneStage = later(() => import('./PhoneStage'));
const say = (s: Shelf[]) => (s.length ? `جوال فيه ${count(s.length, 'رف', 'رفين', 'رفوف')}، رف لكل برنامج، و${s.filter(x => x === 'ok').length} منها شغّالة` : 'جوال فيه رفوف سيرفرات');
// the phone as a rack, drawn flat, for a browser that has no 3D: one shelf for every program on this server, and its light is the program's own
const Rack: React.FC<{ shelves: Shelf[] }> = ({ shelves }) => {
  return (
    <div role="img" aria-label={say(shelves)}
      className="w-36 h-64 shrink-0 rounded-[1.6rem] border-[3px] border-line-strong bg-inset p-2.5 flex flex-col">
      <span className="h-1 w-9 rounded-full bg-line-strong mx-auto mb-2.5" />
      <div className="flex-1 min-h-0 flex flex-col gap-1.5">{(shelves.length ? shelves : Array<Shelf>(8).fill('off')).map((s, i) => (
        <span key={i} className="flex-1 max-h-9 min-h-0 flex items-center gap-1.5 rounded-[0.3rem] bg-raise px-2">
          <span className={`dot !w-1.5 !h-1.5 ${s === 'ok' ? 'dot-ok' : s === 'bad' ? 'dot-bad' : ''}`} /><span className="flex-1" />
          <span className="h-1/3 max-h-2 w-7 border-y border-line-strong" />
        </span>))}</div>
    </div>
  );
};
const Line: React.FC<{ what: string; children: React.ReactNode }> = ({ what, children }) => <div className="flex flex-wrap items-center gap-x-6 gap-y-1 py-4"><dt className="w-32 shrink-0 text-sm text-subtle">{what}</dt><dd className="m-0 flex-1 basis-56 text-sm">{children}</dd></div>;
const Out: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => <a href={to} target="_blank" rel="noopener noreferrer" className="keep inline-flex items-center gap-1 text-accent underline underline-offset-4">{children}<ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" aria-hidden="true" /></a>;

const RightsPage: React.FC = () => {
  const [version, setVersion] = useState(''), [shelves, setShelves] = useState<Shelf[]>([]), [msg, setMsg] = useState<Said | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let here = true; axios.get('/api/update/current').then(r => { if (here) setVersion(edition(r.data?.data?.currentVersion || '')); }).catch(() => { /* the line is left out */ });
    axios.get('/api/processes').then(r => { if (here && Array.isArray(r.data)) setShelves(r.data.slice(0, 14).map((p: any) => (p.pm2_env?.status === 'online' ? 'ok' : p.pm2_env?.status === 'errored' ? 'bad' : 'off'))); }).catch(() => { /* an empty rack */ });
    return () => { here = false; };
  }, []);
  const code = async () => { setBusy(true); setMsg(null); try { saveAs((await axios.get('/api/system/source', { responseType: 'blob' })).data, 'pokraxx-source.tgz'); } catch (e) { setMsg(bad(errOf(e))); } setBusy(false); };
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <header className="rounded-2xl overflow-hidden text-[#f5e9d0] flex flex-col sm:flex-row items-center sm:gap-2 pb-8 sm:pb-0 text-center sm:text-start" style={{ background: 'radial-gradient(110% 85% at 62% 18%, #1c6257 0%, #0f3f39 42%, #08211e 100%)' }}>
        <div className="w-full sm:w-[27rem] shrink-0 flex justify-center"><PhoneStage shelves={shelves} label={say(shelves)} otherwise={<Rack shelves={shelves} />} /></div>
        <div className="px-5 sm:ps-2 sm:pe-8">
          <h1 className="text-[2.75rem] sm:text-6xl leading-tight m-0 text-inherit"><bdi>{NAME}</bdi></h1>
          <p className="m-0 mt-1 text-base opacity-80">{MEANING}</p>
          <p className="m-0 mt-6 text-lg font-semibold">© {YEAR} {OWNER}</p>
          <p className="m-0 text-sm opacity-70"><bdi>{OWNER_LATIN}</bdi>{version && `، نسخة ${version}`}</p>
        </div>
      </header>
      <section className="card !py-1 mt-4" aria-label="الحقوق">
        <dl className="rows m-0">
          <Line what="صاحب المشروع">{OWNER}</Line>
          <Line what="موقعه"><Out to={SITE.url}><bdi dir="ltr">{SITE.name}</bdi></Out></Line>
          <Line what="مبني على"><Out to={ORIGIN.url}><bdi>{ORIGIN.name}</bdi></Out> من <bdi>{ORIGIN.author}</bdi>. حقوق الأصل له، والتعديلات في {NAME} بدت في {CHANGED_SINCE}.</Line>
          <Line what="الرخصة"><Out to={LICENCE.url}><bdi>{LICENCE.name}</bdi></Out></Line>
          <Line what="الكود"><button type="button" className="btn" disabled={busy} onClick={() => { void code(); }}><ArrowDownTrayIcon />{busy ? 'لحظة…' : 'نزّل كود هذي النسخة'}</button>{msg && <p role="status" className={`note mt-3 mb-0 note-${msg.tone}`}>{msg.text}</p>}</Line>
          <Line what="خطوط وأدوات"><bdi>IBM Plex Sans Arabic</bdi>، <bdi>Alexandria</bdi>، <bdi>JetBrains Mono</bdi>، <bdi>Heroicons</bdi>، <bdi>three.js</bdi></Line>
        </dl>
      </section>
      <section className="mt-6" aria-labelledby="h-means">
        <h2 id="h-means" className="text-base m-0 mb-2">وش تعني هذي الرخصة؟</h2>
        <ul className="m-0 ps-5 space-y-1.5 text-sm text-muted list-disc">
          <li>أي شخص يقدر يستخدم {NAME} ويعدّل عليه، وحتى يبيعه.</li>
          <li>لازم يبقى اسم {OWNER} واسم صاحب الأصل فيه.</li>
          <li>اللي ينشره أو يشغّله للناس يعطيهم الكود كامل، بنفس الرخصة.</li>
        </ul>
      </section>
    </div>
  );
};
export default RightsPage;
