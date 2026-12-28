import React, { useCallback, useState } from 'react';
import axios from 'axios';
import { ArrowPathIcon, MinusIcon, PlusIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { sure } from './Ask';
import { useLook } from './Hero';
import { LOCAL_SERVER_ID } from '../utils/server-selection';
import { bad, errOf, good, Said } from './project/shared';

// @group ClusterManagement : one program in several copies that share the visitors. Only where that is possible; for the rest it says why not.
interface App { pm_id: number; name: string; instances: number; online: number; isCluster: boolean; why: 'isolated' | 'kind' | null }
const WHY = { isolated: 'معزول، ويشتغل بنسخة وحدة.', kind: 'عدة نسخ تنفع لبرامج Node بس.' };

const Card: React.FC<{ a: App; base: string; run: (f: () => Promise<unknown>, done: string) => Promise<void> }> = ({ a, base, run }) => {
  const [n, setN] = useState(a.instances), [busy, setBusy] = useState(false), url = `${base}/${a.pm_id}`, same = n === a.instances;
  const go = async (f: () => Promise<unknown>, done: string) => { setBusy(true); await run(f, done); setBusy(false); };
  const save = async () => {
    if (n > 1 && a.instances === 1 && !(await sure({ title: `تشغّل ${a.name} ${n === 2 ? 'بنسختين' : `بعدد ${n} نسخ`}؟`, text: 'مناسب لموقع عليه زوار كثير. إذا كان بوت، بيرد على كل رسالة أكثر من مرة، فلا تسويها.', yes: 'شغّلها' }))) return;
    await go(async () => { if (n > 1 && !a.isCluster) await axios.post(`${url}/exec-mode`, { mode: 'cluster' }); await axios.post(`${url}/scale`, { instances: n }); }, `${a.name} يشتغل الحين ${n === 1 ? 'بنسخة وحدة' : n === 2 ? 'بنسختين' : `بعدد ${n} نسخ`}.`);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
      <div className="flex-1 min-w-[12rem]"><bdi className="font-semibold text-sm">{a.name}</bdi><p className="m-0 text-xs text-subtle">{a.instances === 1 ? 'نسخة وحدة' : a.online === a.instances ? `${a.instances === 2 ? 'نسختين' : `${a.instances} نسخ`}، كلها شغّالة` : `${a.instances} نسخ، ${a.online} منها شغّالة`}</p></div>
      {a.instances > 1 && a.isCluster && <button type="button" className="btn" disabled={busy} onClick={() => go(() => axios.post(`${url}/reload`), `${a.name} أعاد التشغيل نسخة ورا نسخة.`)}><ArrowPathIcon />إعادة تشغيل بدون انقطاع</button>}
      <div className="flex items-center gap-1.5">
        <button type="button" className="btn-icon" aria-label="نسخة أقل" disabled={busy || n <= 1} onClick={() => setN(n - 1)}><MinusIcon /></button>
        <span className="fig text-lg w-8 text-center" aria-live="polite" aria-label="عدد النسخ">{n}</span>
        <button type="button" className="btn-icon" aria-label="نسخة أكثر" disabled={busy || n >= 8} onClick={() => setN(n + 1)}><PlusIcon /></button>
        <button type="button" className={same ? 'btn' : 'btn-primary'} disabled={busy || same} onClick={save}>{busy ? 'لحظة…' : 'طبّق'}</button>
      </div>
    </li>
  );
};
const ClusterManagement: React.FC<{ serverId: string; onRefresh: () => void }> = ({ serverId, onRefresh }) => {
  const base = serverId === LOCAL_SERVER_ID ? '/api/cluster' : `/api/remote/${encodeURIComponent(serverId)}/cluster`, [apps, setApps] = useState<App[] | null>(null), [msg, setMsg] = useState<Said | null>(null);
  const load = useCallback(async () => { setApps((await axios.get(base)).data.apps); }, [base]);
  useLook(async () => { try { await load(); } catch (e) { setMsg(bad(errOf(e))); } }, 8000);
  const run = async (f: () => Promise<unknown>, done: string) => { setMsg(null); try { await f(); setMsg(good(done)); } catch (e) { setMsg(bad(errOf(e))); } await load().catch(() => {}); onRefresh(); };
  const can = apps?.filter(a => !a.why) ?? [], not = apps?.filter(a => a.why) ?? [];
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="عدة نسخ" subtitle="برنامج واحد يشتغل كذا مرة في نفس الوقت، والزوار يتوزعون على النسخ." />
      {msg && <p role="status" className={`note mb-4 note-${msg.tone}`}>{msg.text}</p>}
      {!apps ? !msg && <p className="note">لحظة…</p> : <>
        {can.length > 0 && <ul className="card !py-1 rows list-none m-0 mb-4">{can.map(a => <Card key={`${a.name}-${a.instances}`} a={a} base={base} run={run} />)}</ul>}
        {not.length > 0 && <section className="card mb-4" aria-labelledby="h-not"><h2 id="h-not" className="card-title">{can.length ? 'هذي بنسخة وحدة' : 'كل برامجك تشتغل بنسخة وحدة'}</h2><p className="hint m-0 mt-1 mb-2">وهذا الأنسب للبوتات: بوت بنسختين يرد على كل رسالة مرتين.</p>
          <ul className="rows list-none m-0 p-0">{not.map(a => <li key={a.name} className="py-2.5 text-sm flex flex-wrap justify-between gap-x-4"><bdi className="font-medium">{a.name}</bdi><span className="text-subtle">{WHY[a.why!]}</span></li>)}</ul></section>}
        {!apps.length && <p className="note">ما في برامج شغّالة.</p>}
      </>}
      <details className="card"><summary className="cursor-pointer text-sm font-semibold">متى تحتاجها؟</summary><div className="text-sm text-muted space-y-2 mt-3">
        <p className="m-0">موقع Node عليه زوار كثير يستفيد: كل نسخة تشتغل على نواة من المعالج، وإذا طاحت وحدة الباقي يكمل.</p>
        <p className="m-0">كل نسخة تاخذ رامها، فنسختين يعني ضعف الرام. وبيانات محفوظة في الذاكرة ما تنشاف من النسخة الثانية.</p>
        <p className="m-0">«إعادة تشغيل بدون انقطاع» توقف نسخة وترجعها قبل ما تنتقل للي بعدها.</p>
      </div></details>
    </div>
  );
};
export default ClusterManagement;
