import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { copy } from './LogView';
import { bad, errOf, good, Said, saveAs } from './project/shared';

// @group EcosystemGenerator : one file that starts all programs again on another server
const EcosystemGenerator: React.FC = () => {
  const [all, setAll] = useState(true), [text, setText] = useState<string | null>(null), [path, setPath] = useState(''), [msg, setMsg] = useState<Said | null>(null);
  useEffect(() => { let here = true; axios.get(`/api/deploy/generate-ecosystem-preview?all=${all ? 1 : 0}`).then(r => here && setText(r.data.content)).catch(e => here && setMsg(bad(errOf(e)))); return () => { here = false; }; }, [all]);
  const save = async (e: React.FormEvent) => { e.preventDefault(); try { const r = await axios.post('/api/deploy/generate-ecosystem', { path: path.trim() || undefined, includeAllProcesses: all }); setMsg(good(`انحفظ على السيرفر في ${r.data.path}`)); } catch (x) { setMsg(bad(errOf(x))); } };
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="ملف التشغيل" subtitle="ملف واحد فيه كل برامجك وكيف تشتغل. ينفعك لو بغيت تشغّلها على سيرفر ثاني."
        actions={<><button type="button" className="btn-primary" disabled={!text} onClick={() => saveAs(new Blob([text!], { type: 'text/javascript' }), 'ecosystem.config.js')}><ArrowDownTrayIcon />تنزيل</button><button type="button" className="btn" disabled={!text} onClick={async () => { if (await copy(text!)) setMsg(good('انتسخ.')); }}><ClipboardDocumentIcon />نسخ</button></>} />
      {msg && <p role="status" className={`note mb-4 note-${msg.tone}`}>{msg.text}</p>}
      <section className="card">
        <label className="flex items-center gap-2.5 text-sm mb-3"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />معها البرامج الموقوفة</label>
        <div className="term max-h-[26rem]">{text ?? '…'}</div>
        <p className="note note-warn m-0 mt-3">ممكن يكون فيه مفاتيح برامجك، فلا تشاركه مع أحد.</p>
      </section>
      <section className="card mt-4"><h2 className="card-title mb-2">كيف تستخدمه</h2>
        <ol className="m-0 ps-5 list-decimal text-sm text-muted space-y-1.5"><li>انقل مجلدات برامجك للسيرفر الثاني، في نفس المكان.</li><li>حط الملف هناك واكتب: <code dir="ltr" className="text-ink">pm2 start ecosystem.config.js</code></li><li>واكتب بعدها <code dir="ltr" className="text-ink">pm2 save</code> عشان ترجع تشتغل لحالها.</li></ol>
        <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold">احفظه على هذا السيرفر</summary><form className="flex flex-wrap items-end gap-3 mt-3" onSubmit={save}><label className="block flex-1 min-w-[14rem]"><span className="label">المكان</span><input dir="ltr" className="w-full" value={path} onChange={e => setPath(e.target.value)} placeholder="/root/ecosystem.config.js" /></label><button type="submit" className="btn">احفظه</button></form></details>
      </section>
    </div>
  );
};
export default EcosystemGenerator;
