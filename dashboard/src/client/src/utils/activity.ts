import { count } from '../L';

// @group Activity : what people did at the gate, in words. The server writes down the request itself; here it becomes a sentence.
export interface Deed { t: number; action: string; email?: string; project?: string; detail?: string; ip?: string; ok?: boolean }
const DID: Record<string, string> = {
  login: 'دخل', logout: 'خرج', denied: 'انرفض له', 'login:wrong-account': 'حاول يدخل بحساب ثاني', 'login:no-grant': 'حاول يدخل وما عنده صلاحية', 'login:inactive': 'حاول يدخل وصلاحيته مو فعّالة', 'login:error': 'ما ضبط دخوله بجوجل', 'link:invalid': 'أحد فتح رابط ما يشتغل', 'terminal:open': 'فتح الطرفية',
  'admin:create': 'أعطيته صلاحية', 'admin:update': 'عدّلت صلاحيته', 'admin:revoke': 'انلغت صلاحيته', 'admin:relink': 'سويت له رابط جديد', 'admin:logout': 'طلّعته من كل أجهزته', 'admin:config': 'غيّرت إعداد البوابة',
  'admin:creator-add': 'سمحت له يرفع مشاريعه', 'admin:creator-update': 'عدّلت رفع المشاريع له', 'admin:creator-remove': 'منعته يرفع مشاريع',
  'project:create': 'رفع مشروع جديد', 'project:deleted': 'حذف المشروع', 'project:cancelled': 'انلغى رفع مشروع', 'project:create-failed': 'ما اكتمل رفع مشروعه', 'project:not-running': 'ارتفع مشروعه بس ما اشتغل',
};
// a request inside a project: [done, asked for]
const PLACES: [RegExp, string, string][] = [
  [/^POST \/action/, 'تحكّم في التشغيل', 'التشغيل والإيقاف'], [/^PUT \/file/, 'عدّل ملف', 'تعديل ملف'], [/^DELETE \/file/, 'حذف ملف', 'حذف ملف'], [/^GET \/files/, 'تصفح الملفات', 'تصفح الملفات'], [/^GET \/file/, 'فتح ملف', 'فتح ملف'], [/^POST \/upload/, 'رفع ملف', 'رفع ملف'], [/^GET \/download/, 'نزّل ملف', 'تنزيل ملف'],
  [/^GET \/export/, 'نزّل المشروع كامل', 'تنزيل المشروع'], [/^POST \/mkdir/, 'سوّى مجلد', 'مجلد جديد'], [/^POST \/rename/, 'غيّر اسم ملف', 'تغيير اسم ملف'], [/^\w+ \/env/, 'فتح المفاتيح أو عدّلها', 'المفاتيح'], [/^\w+ \/deps/, 'ثبّت المكتبات', 'تثبيت المكتبات'], [/^\w+ \/logs/, 'مسح السجل', 'السجل'],
  [/^PUT \/command/, 'غيّر أمر التشغيل', 'أمر التشغيل'], [/^\w+ \/versions/, 'رجّع نسخة سابقة', 'النسخ السابقة'], [/^\w+ \/isolation/, 'غيّر العزل', 'العزل'], [/^\w+ \/deploy/, 'رفع نسخة جديدة', 'رفع نسخة جديدة'], [/^DELETE \/$/, 'حذف المشروع', 'حذف المشروع'],
];
const ACTIONS: Record<string, string> = { start: 'تشغيل', stop: 'إيقاف', restart: 'إعادة تشغيل' };

export function deed(e: Deed, rights: Record<string, string> = {}): { text: string; about: string } {
  const d = e.detail || '', place = (s: string) => { const at = s.replace(/^(\w+) \/p\/[^/]+$/, '$1 /').replace(/^(\w+) \/p\/[^/]+/, '$1 '); return PLACES.find(([re]) => re.test(at)); }, names = (list: string[]) => (list.length >= 12 ? 'كل الصلاحيات' : list.map(p => rights[p] || p).join('، ') || 'الحالة بس');
  let j: any = null; if (d.startsWith('{')) { try { j = JSON.parse(d); } catch { /* cut off */ } }
  if (e.action === 'denied') { const box = /^(\S+) needs sandbox$/.exec(d); return { text: DID.denied, about: d === 'create project' ? 'إضافة مشروع' : box ? `${rights[box[1]] || box[1]} (المشروع مو معزول)` : place(d)?.[2] || d }; }
  if (j) {
    const day = (t: number) => new Date(t).toLocaleDateString('ar-OM-u-nu-latn', { day: 'numeric', month: 'long' });
    const said = [j.max !== undefined && `الحد ${count(j.max, 'مشروع', 'مشروعين', 'مشاريع')}`, Array.isArray(j.perms) && names(j.perms), j.suspended === true && 'موقوفة مؤقتاً', j.suspended === false && j.max === undefined && 'رجعت فعّالة', j.startsAt && `تبدأ ${day(j.startsAt)}`, j.expiresAt ? `تنتهي ${day(j.expiresAt)}` : j.expiresAt === null && 'بدون نهاية', j.domain];
    return { text: DID[e.action] || e.action, about: said.filter(Boolean).join('، ') };
  }
  const max = /^max (\d+)$/.exec(d), wanted = /^expected (.+)$/.exec(d), here = place(e.action), known = DID[e.action];
  const about = max ? `لين ${count(+max[1], 'مشروع', 'مشروعين', 'مشاريع')}` : wanted ? `الدعوة كانت لـ ${wanted[1]}` : d === 'project deleted' ? 'لأن المشروع انحذف' : d === 'server restarted during upload' ? 'السيرفر أعاد التشغيل أثناء الرفع' : e.action === 'admin:create' ? names(d ? d.split(',') : []) : e.action === 'login' ? d.replace(/,/g, '، ') : ACTIONS[d] || d;
  return { text: known || here?.[1] || e.action, about };
}
