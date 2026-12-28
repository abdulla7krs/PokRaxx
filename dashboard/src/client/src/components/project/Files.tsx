import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon, ArrowRightIcon, ArrowUpTrayIcon, ArrowUturnUpIcon, DocumentPlusIcon, DocumentTextIcon, EllipsisVerticalIcon, FolderIcon, FolderPlusIcon, LockClosedIcon, PencilSquareIcon, TrashIcon } from '@heroicons/react/24/outline';
import { ask, sure } from '../Ask';
import { bytes, CanCtx, errOf, PAPI, Said, bad, good, saveAs } from './shared';

// ---------- Files: only this project's own folder ----------
const Files: React.FC<{ name: string }> = ({ name }) => {
  const can = useContext(CanCtx), W = can('files.write'), api = `${PAPI}/${name}`, pick = useRef<HTMLInputElement>(null);
  const [dir, setDir] = useState(''), [items, setItems] = useState<any[] | null>(null), [menu, setMenu] = useState(''), [msg, setMsg] = useState<Said | null>(null), [busy, setBusy] = useState('');
  const [open, setOpen] = useState<any>(null), [text, setText] = useState(''), [dirty, setDirty] = useState(false);
  const load = useCallback((d: string) => axios.get(`${api}/files?path=${encodeURIComponent(d)}`).then(r => { setItems(r.data.items.filter((i: any) => !/^\.ezpanel-/.test(i.name))); /* the dashboard's own notes, like the start command */ setDir(r.data.path); setMenu(''); }).catch(e => setMsg(bad(errOf(e)))), [api]);
  useEffect(() => { void load(''); }, [load]);
  useEffect(() => { if (!dirty) return; const stop = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', stop); return () => window.removeEventListener('beforeunload', stop); }, [dirty]);
  const at = (n: string) => (dir ? `${dir}/` : '') + n, crumbs = dir ? dir.split('/') : [];
  const doing = async (what: string, f: () => Promise<any>, done?: string) => { setBusy(what); setMsg(null); try { await f(); if (done) setMsg(good(done)); } catch (e) { setMsg(bad(errOf(e))); } finally { setBusy(''); } };
  const leave = async () => !dirty || sure({ title: 'تترك التعديل؟', text: 'اللي كتبته في الملف ما انحفظ.', yes: 'اتركه', danger: true });
  const openFile = async (n: string) => { if (!(await leave())) return; await doing('', async () => { const r = await axios.get(`${api}/file?path=${encodeURIComponent(at(n))}`); setOpen({ path: at(n), name: n, ...r.data }); setText(r.data.content ?? ''); setDirty(false); }); };
  const close = async () => { if (await leave()) { setOpen(null); setDirty(false); } };
  const save = () => doing('أحفظ…', async () => { const r = await axios.put(`${api}/file?path=${encodeURIComponent(open.path)}`, { content: text, mtime: open.mtime }); setOpen({ ...open, mtime: r.data.mtime }); setDirty(false); }, 'انحفظ الملف.');
  const remove = async (it: any) => { if (!(await sure({ title: `تحذف ${it.name}؟`, text: it.type === 'dir' ? 'ينحذف المجلد وكل اللي فيه، وما يرجع.' : 'ينحذف الملف وما يرجع.', yes: 'احذف', danger: true }))) return; await doing('أحذف…', async () => { await axios.delete(`${api}/file?path=${encodeURIComponent(at(it.name))}`); if (open?.path === at(it.name)) { setOpen(null); setDirty(false); } await load(dir); }); };
  const rename = async (n: string) => { const to = await ask({ title: 'الاسم الجديد', value: n, ltr: true, yes: 'غيّر الاسم' }); if (!to || to === n) return; await doing('', async () => { await axios.post(`${api}/rename`, { from: at(n), to: at(to) }); await load(dir); }); };
  const make = async (kind: 'file' | 'dir') => { const n = await ask({ title: kind === 'dir' ? 'اسم المجلد' : 'اسم الملف', value: '', ltr: true, yes: 'أنشئه' }); if (!n) return; await doing('', async () => { if (kind === 'dir') await axios.post(`${api}/mkdir`, { path: at(n) }); else await axios.put(`${api}/file?path=${encodeURIComponent(at(n))}`, { content: '' }); await load(dir); }); };
  const upload = async (list: FileList | null) => { if (!list?.length) return; const files = Array.from(list); await doing('أرفع…', async () => { for (const f of files) await axios.post(`${api}/upload?path=${encodeURIComponent(dir)}&filename=${encodeURIComponent(f.name)}`, f, { headers: { 'Content-Type': 'application/octet-stream' } }); }, files.length === 1 ? `ارتفع ${files[0].name}.` : `ارتفعت ${files.length} ملفات.`); await load(dir); };
  const download = (n: string) => doing('أنزّل…', async () => { const r = await axios.get(`${api}/download?path=${encodeURIComponent(at(n))}`, { responseType: 'blob' }); saveAs(r.data, n); });

  const line = 'flex items-center gap-3 w-full min-h-[2.75rem] px-4 text-start text-sm hover:bg-raise/60 transition-colors';
  return (
    <div className="grid lg:grid-cols-[22rem_minmax(0,1fr)] gap-4">
      <section className={`card !p-0 overflow-hidden ${open ? 'hidden lg:block' : ''}`} aria-label="الملفات">
        <div className="px-4 pt-3 pb-2 border-b border-line">
          <nav aria-label="المكان" dir="ltr" className="flex flex-wrap items-center gap-x-1 font-code text-xs">
            <button type="button" className="keep py-1 text-accent hover:underline" onClick={() => load('')}>{name}</button>
            {crumbs.map((c, i) => <React.Fragment key={i}><span className="text-faint">/</span><button type="button" className="keep py-1 text-accent hover:underline" onClick={() => load(crumbs.slice(0, i + 1).join('/'))}>{c}</button></React.Fragment>)}
          </nav>
          {W && <div className="flex gap-2 mt-2">
            <button type="button" className="btn btn-sm flex-1" disabled={!!busy} onClick={() => pick.current?.click()}><ArrowUpTrayIcon />رفع</button>
            <button type="button" className="btn btn-sm flex-1" disabled={!!busy} onClick={() => make('file')}><DocumentPlusIcon />ملف</button>
            <button type="button" className="btn btn-sm flex-1" disabled={!!busy} onClick={() => make('dir')}><FolderPlusIcon />مجلد</button>
            <input ref={pick} type="file" multiple className="hidden" onChange={e => { void upload(e.target.files); e.target.value = ''; }} />
          </div>}
        </div>
        <ul className="rows list-none m-0 p-0 max-h-[62vh] overflow-auto">
          {dir && <li><button type="button" className={line} onClick={() => load(crumbs.slice(0, -1).join('/'))}><ArrowUturnUpIcon className="h-5 w-5 text-subtle" aria-hidden="true" />المجلد اللي فوقه</button></li>}
          {items === null ? <li className="px-4 py-3 text-sm text-subtle">أفتح المجلد…</li> : !items.length ? <li className="px-4 py-3 text-sm text-subtle">المجلد فاضي.</li> : items.map(it => {
            const Icon = it.type === 'dir' ? FolderIcon : it.secret ? LockClosedIcon : DocumentTextIcon;
            return (
              <li key={it.name} className={open?.path === at(it.name) ? 'bg-accent/10' : ''}>
                <div className="flex items-center">
                  <button type="button" className={`${line} min-w-0 flex-1 !pe-1`} onClick={() => (it.type === 'dir' ? load(at(it.name)) : openFile(it.name))}>
                    <Icon className={`h-5 w-5 shrink-0 ${it.type === 'dir' ? 'text-accent' : 'text-subtle'}`} aria-hidden="true" /><bdi className="flex-1 truncate text-end" dir="ltr">{it.name}</bdi>{it.type === 'file' && <span className="text-xs text-faint whitespace-nowrap">{bytes(it.size)}</span>}
                  </button>
                  {(it.type === 'file' || W) && <button type="button" className="btn-icon" aria-expanded={menu === it.name} aria-label={`خيارات ${it.name}`} onClick={() => setMenu(menu === it.name ? '' : it.name)}><EllipsisVerticalIcon /></button>}
                </div>
                {menu === it.name && <div className="flex gap-2 px-4 pb-3">
                  {it.type === 'file' && <button type="button" className="btn btn-sm flex-1" onClick={() => download(it.name)}><ArrowDownTrayIcon />تنزيل</button>}
                  {W && <><button type="button" className="btn btn-sm flex-1" onClick={() => rename(it.name)}><PencilSquareIcon />الاسم</button><button type="button" className="btn-danger btn-sm flex-1" onClick={() => remove(it)}><TrashIcon />حذف</button></>}
                </div>}
              </li>);
          })}
        </ul>
      </section>
      <section className={`card flex flex-col min-h-[60vh] ${open ? '' : 'hidden lg:flex'}`} aria-label="محتوى الملف">
        {!open ? <p className="m-auto text-sm text-subtle">اختر ملف عشان تشوفه وتعدّله.</p> : <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
            <button type="button" className="btn-icon lg:hidden -ms-2" onClick={close} aria-label="رجوع للملفات"><ArrowRightIcon /></button>
            <span className="path flex-1 min-w-0 !text-ink">{open.path}</span>
            {dirty && <span className="chip chip-warn">ما انحفظ</span>}
            {W && !open.binary && !open.tooLarge && <button type="button" className="btn-primary" disabled={!dirty || !!busy} onClick={save} title="Ctrl+S">حفظ</button>}
          </div>
          {open.binary || open.tooLarge ? <div className="m-auto text-center text-sm text-muted"><p>{open.binary ? 'هذا مو ملف نصي، فما ينفتح هنا.' : 'الملف أكبر من 1 ميجا، فما ينفتح للتعديل هنا.'}</p><button type="button" className="btn" onClick={() => download(open.name)}><ArrowDownTrayIcon />نزّله</button></div>
            : <textarea dir="ltr" spellCheck={false} aria-label={open.path} readOnly={!W} value={text} onChange={e => { setText(e.target.value); setDirty(true); }}
              onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (dirty) void save(); } if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const t = e.currentTarget, s = t.selectionStart; setText(text.slice(0, s) + '  ' + text.slice(t.selectionEnd)); setDirty(true); setTimeout(() => t.setSelectionRange(s + 2, s + 2)); } }}
              className="term !whitespace-pre flex-1 w-full min-h-[50vh] resize-none" />}
        </>}
      </section>
      {(msg || busy) && <p role="status" className={`note m-0 lg:col-span-2 ${msg?.tone ? `note-${msg.tone}` : ''}`}>{busy || msg?.text}</p>}
    </div>
  );
};
export default Files;
