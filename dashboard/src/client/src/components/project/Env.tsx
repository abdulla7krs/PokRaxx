import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { DocumentArrowUpIcon, EyeIcon, EyeSlashIcon, PencilSquareIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { sure } from '../Ask';
import { CanCtx, errOf, PAPI, Said, bad, good } from './shared';
import { parseEnvText } from '../../utils/envText';

// one line, unless the value itself has several (a certificate): then the field grows, instead of silently dropping the line ends
const Value: React.FC<{ value: string; onChange: (v: string) => void; label: string; id?: string; focus?: boolean; field?: React.Ref<any>; className?: string }> = ({ value, onChange, label, id, focus, field, className = '' }) => {
  const rest = { id, ref: field, autoFocus: focus, dir: 'ltr' as const, 'aria-label': label, value, autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false, onChange: (e: any) => onChange(e.target.value), className: `font-code ${className}` };
  if (value.includes('\n')) return <textarea rows={Math.min(8, value.split('\n').length + 1)} {...rest} />;
  return <input placeholder="value" autoComplete="off" {...rest} onPaste={e => { const t = e.clipboardData.getData('text').replace(/\r\n?/g, '\n').replace(/\n+$/, ''); if (!t.includes('\n')) return; e.preventDefault(); const f = e.currentTarget; onChange(value.slice(0, f.selectionStart ?? 0) + t + value.slice(f.selectionEnd ?? value.length)); }} />;
};
interface Import { file: string; vars: { key: string; value: string; on: boolean }[]; bad: string[] }

// ---------- Keys (.env) ----------
const Env: React.FC<{ name: string }> = ({ name }) => {
  const can = useContext(CanCtx), W = can('env.write'), api = `${PAPI}/${name}/env`, pick = useRef<HTMLInputElement>(null), nextField = useRef<HTMLElement>(null);
  const [vars, setVars] = useState<any[] | null>(null), [used, setUsed] = useState<any[]>([]), [shown, setShown] = useState<Record<string, string>>({}), [edit, setEdit] = useState<{ key: string; value: string } | null>(null);
  const [nk, setNk] = useState(''), [nv, setNv] = useState(''), [msg, setMsg] = useState<Said | null>(null), [restart, setRestart] = useState(true), [busy, setBusy] = useState(false);
  const [imp, setImp] = useState<Import | null>(null), [drag, setDrag] = useState(false);
  const load = useCallback(() => axios.get(api).then(r => { setVars(r.data.vars); setUsed(r.data.used || []); }).catch(e => setMsg(bad(errOf(e)))), [api]);
  useEffect(() => { void load(); }, [load]);
  const value = async (k: string) => (await axios.get(`${api}/${k}`)).data.value as string;
  const reveal = async (k: string) => { if (shown[k] !== undefined) { const s = { ...shown }; delete s[k]; setShown(s); return; } try { const v = await value(k); setShown(s => ({ ...s, [k]: v })); } catch (e) { setMsg(bad(errOf(e))); } };
  const save = async (set: Record<string, string>, remove: string[] = [], done?: string) => {
    setBusy(true); setMsg(null);
    try { const r = await axios.put(api, { set, remove, restart }); setMsg(good(`${done ?? 'انحفظ المفتاح'}${r.data.restarted ? '، وأعيد تشغيل المشروع' : ''}.`)); setEdit(null); setShown({}); await load(); return true; }
    catch (e) { setMsg(bad(errOf(e))); return false; } finally { setBusy(false); }
  };
  const read = async (f?: File | null) => {
    if (!f) return; if (f.size > 200 * 1024) { setMsg(bad('الملف كبير. ملف المفاتيح يكون نص صغير.')); return; }
    const r = parseEnvText(await f.text());
    if (!r.vars.length) { setMsg(bad('ما لقيت مفاتيح في الملف. كل سطر لازم يكون بهذي الصيغة: KEY=value')); return; }
    setImp({ file: f.name, vars: r.vars.map(x => ({ ...x, on: true })), bad: r.bad }); setMsg(null);
  };
  const take = async () => { if (!imp) return; const set = Object.fromEntries(imp.vars.filter(x => x.on).map(x => [x.key, x.value])); if (await save(set, [], `انحفظت ${Object.keys(set).length} مفاتيح`)) setImp(null); };
  const have = new Set((vars ?? []).map(v => v.key)), asked = new Set(used.map(u => u.key));
  const needed = used.filter(u => !u.hasDefault && !have.has(u.key)), optional = used.filter(u => u.hasDefault && !have.has(u.key));
  const choose = (k: string) => { setNk(k); nextField.current?.focus(); };
  const dots = (n: number) => '•'.repeat(Math.max(3, Math.min(n, 16)));

  return (
    <div className={`space-y-4 rounded-lg ${drag ? 'ring-2 ring-accent' : ''}`} onDragOver={e => { if (W) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)} onDrop={e => { if (!W) return; e.preventDefault(); setDrag(false); void read(e.dataTransfer.files?.[0]); }}>
      {needed.length > 0 && <section className="note note-bad"><p className="m-0 mb-2 font-semibold">الكود يحتاج هذي المفاتيح وما لها قيمة، والمشروع غالباً ما يشتغل بدونها:</p>
        <div className="flex flex-wrap gap-2" dir="ltr">{needed.map(u => <button key={u.key} type="button" disabled={!W} className="btn-danger btn-sm font-code" onClick={() => choose(u.key)}>{u.key}</button>)}</div></section>}

      <section className="card" aria-labelledby="h-keys">
        <div className="card-head"><h2 id="h-keys" className="card-title flex-1">المفاتيح</h2>
          {W && <><button type="button" className="btn" onClick={() => pick.current?.click()}><DocumentArrowUpIcon />من ملف</button><input ref={pick} type="file" accept=".env,.txt,text/plain,*" className="hidden" onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }} /></>}</div>
        {vars === null ? <p className="m-0 text-sm text-subtle">أجيب المفاتيح…</p> : !vars.length && !imp ? <p className="m-0 text-sm text-subtle">ما في مفاتيح بعد. اختر ملف ‎.env أو أضفها وحدة وحدة تحت.</p> : (
          <ul className="rows list-none m-0 p-0">{vars.map(v => (
            <li key={v.key} className="py-2.5">
              {edit?.key === v.key ? <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void save({ [v.key]: edit!.value }); }}>
                <label className="w-full font-code text-sm" dir="ltr" htmlFor="env-edit">{v.key}</label>
                <Value id="env-edit" focus label={`قيمة ${v.key}`} value={edit!.value} onChange={value => setEdit({ key: v.key, value })} className="flex-1 min-w-[12rem]" />
                <button type="submit" className="btn-primary" disabled={busy}>حفظ</button><button type="button" className="btn" onClick={() => setEdit(null)}>إلغاء</button></form>
              : <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 sm:flex sm:items-baseline sm:gap-4"><div className="font-code text-sm break-all sm:w-64 sm:shrink-0 text-end sm:text-start" dir="ltr">{v.key}</div><div className="font-code text-xs text-subtle break-all whitespace-pre-wrap text-end" dir="ltr">{shown[v.key] !== undefined ? shown[v.key] || '(فاضي)' : v.empty ? '(فاضي)' : dots(v.length)}</div></div>
                {W && <div className="flex shrink-0 -me-2">
                  <button type="button" className="btn-icon" aria-pressed={shown[v.key] !== undefined} aria-label={`${shown[v.key] !== undefined ? 'إخفاء' : 'إظهار'} ${v.key}`} onClick={() => reveal(v.key)}>{shown[v.key] !== undefined ? <EyeSlashIcon /> : <EyeIcon />}</button>
                  <button type="button" className="btn-icon" aria-label={`تعديل ${v.key}`} onClick={async () => { try { setEdit({ key: v.key, value: await value(v.key) }); } catch (e) { setMsg(bad(errOf(e))); } }}><PencilSquareIcon /></button>
                  <button type="button" className="btn-icon hover:!text-bad" aria-label={`حذف ${v.key}`} onClick={async () => { if (await sure({ title: `تحذف ${v.key}؟`, text: 'القيمة ما ترجع بعد الحذف.', yes: 'احذف', danger: true })) await save({}, [v.key], 'انحذف المفتاح'); }}><TrashIcon /></button>
                </div>}
              </div>}
            </li>))}</ul>)}

        {W && <form className="grid sm:grid-cols-[14rem_minmax(0,1fr)_auto] gap-2 mt-4 pt-4 border-t border-line" onSubmit={async e => { e.preventDefault(); if (await save({ [nk]: nv })) { setNk(''); setNv(''); } }}>
          <input dir="ltr" placeholder="KEY" aria-label="اسم المفتاح" value={nk} onChange={e => setNk(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} className="font-code" />
          <Value field={nextField} label="قيمة المفتاح" value={nv} onChange={setNv} />
          <button type="submit" className="btn-primary" disabled={!nk || busy}><PlusIcon />إضافة</button>
        </form>}
        {W && <label className="flex items-center gap-2 mt-4 text-sm text-muted"><input type="checkbox" checked={restart} onChange={e => setRestart(e.target.checked)} />يعيد تشغيل المشروع بعد كل حفظ، عشان ياخذ القيم الجديدة</label>}
        {W && <p className="hint m-0 mt-2">تنحفظ في ملف ‎.env داخل المشروع، والكود يقراها منه.</p>}
        {msg && <p role="status" className={`note m-0 mt-3 note-${msg.tone}`}>{msg.text}</p>}
      </section>

      {imp && <section className="card" aria-labelledby="h-imp">
        <h2 id="h-imp" className="card-title">لقيت {imp.vars.length} مفاتيح في <bdi>{imp.file}</bdi></h2><p className="hint m-0 mt-1 mb-2">اختر اللي تبي تحفظه. الباقي ما ينرسل للسيرفر.</p>
        <ul className="rows list-none m-0 p-0">{imp.vars.map((x, i) => <li key={x.key}><label className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"><input type="checkbox" checked={x.on} onChange={e => setImp({ ...imp, vars: imp.vars.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)) })} />
          <span className="font-code text-sm break-all" dir="ltr">{x.key}</span><span className="font-code text-xs text-faint" dir="ltr">{x.value ? dots(x.value.length) : '(فاضي)'}</span>
          <span className="ms-auto flex gap-1.5">{have.has(x.key) ? <span className="chip chip-warn">موجود وبيتبدل</span> : <span className="chip chip-ok">جديد</span>}{!asked.has(x.key) && used.length > 0 && <span className="chip">الكود ما يستخدمه</span>}</span></label></li>)}</ul>
        {imp.bad.length > 0 && <p className="hint m-0 mt-2">تجاهلت {imp.bad.length} سطر مو بصيغة KEY=value.</p>}
        <div className="flex gap-2 mt-4"><button type="button" className="btn-primary" disabled={busy || !imp.vars.some(x => x.on)} onClick={take}>حفظ {imp.vars.filter(x => x.on).length} مفاتيح</button><button type="button" className="btn" onClick={() => setImp(null)}>إلغاء</button></div>
      </section>}
      {optional.length > 0 && <details className="card"><summary className="cursor-pointer text-sm font-semibold">مفاتيح اختيارية ({optional.length})</summary><p className="hint m-0 mt-2 mb-2">لها قيمة جاهزة داخل الكود. أضفها بس إذا تبي تغيّرها.</p><div className="flex flex-wrap gap-2" dir="ltr">{optional.map(u => <button key={u.key} type="button" disabled={!W} className="btn btn-sm font-code" onClick={() => choose(u.key)}>{u.key}</button>)}</div></details>}
    </div>
  );
};
export default Env;
