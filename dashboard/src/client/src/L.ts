// @group Literals : translations for texts that are written directly in the code (everything else goes through t()).
// L("English text {0}", value) returns the Arabic text when the interface is Arabic, otherwise the English one.
import ar from './locales/ar/literals.json';

const TEST = process.env.NODE_ENV === 'test';
// the dashboard speaks Arabic. English is only what the tests read, and what stands in for a text that is still missing
export const LANG: string = TEST ? (() => { try { return localStorage.getItem('ezpm2gui-language') || 'en'; } catch { return 'en'; } })() : 'ar';
export const RTL = LANG === 'ar';
const dict: Record<string, string> = ar;
export function L(text: string, ...args: unknown[]): string {
  const s = RTL && Object.prototype.hasOwnProperty.call(dict, text) ? dict[text] : text;
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (args[+i] === undefined || args[+i] === null ? '' : String(args[+i]))) : s;
}
// messages that the server writes in English (health checks, alert rules, a few errors)
const PATTERNS: [RegExp, string][] = [
  [/^Failed to install module: (.*)$/, 'ما قدرت أثبت الإضافة: $1'],
  [/^Failed to uninstall module: (.*)$/, 'ما قدرت أحذف الإضافة: $1'],
  [/^Script file not found: (.*)$/, 'ما لقيت ملف السكربت: $1'],
  [/^(?:Failed to connect|Connection failed): (.*)$/, 'فشل الاتصال: $1'],
  [/^Failed to disconnect: (.*)$/, 'ما قدر يقطع الاتصال: $1'],
  [/^Failed to get (?:processes|process info|PM2 list): (.*)$/, 'ما قدرت أجيب البرامج: $1'],
  [/^Failed to get logs: (.*)$/, 'ما قدرت أجيب السجلات: $1'],
  [/^Failed to get system info: (.*)$/, 'ما قدرت أجيب معلومات الجهاز: $1'],
  [/^Failed to install PM2: (.*)$/, 'ما قدرت أثبت PM2: $1'],
  [/^Failed to \w+ process(?:: (.*))?$/, 'ما ضبط الأمر على البرنامج. $1'],
  [/^(?:Server error|Action failed): (.*)$/, 'خطأ في السيرفر: $1'],
  [/^HTTP (\d+); expected (\d+)$/, 'رد برقم $1 والمفروض $2'],
  [/^HTTP (\d+)$/, 'رد صحيح ($1)'],
  [/^([\d.]+)% CPU; threshold ([\d.]+)$/, 'المعالج $1%، والحد $2%'],
  [/^([\d.]+) MB memory; threshold ([\d.]+)$/, 'الذاكرة $1 ميجا، والحد $2'],
  [/^(stdout|stderr) log history is unavailable for this process\.$/, 'ما في سجل $1 لهذا البرنامج.'],
  [/^(stdout|stderr) log history could not be read\..*$/, 'ما قدرت أقرأ سجل $1. تأكد إن الملف موجود.'],
  [/^Install (.+?)(?: CLI)?(?: and sign in on the machine running ezpm2gui|, start Ollama at .*)\.$/, '$1 مو مثبت على السيرفر.'],
  [/^Update (.+) CLI to a version .*$/, 'نسخة $1 قديمة. حدّثها على السيرفر.'],
  [/^([\d.]+) restarts in the window; threshold ([\d.]+)$/, 'أعاد التشغيل $1 مرات، والحد $2'],
];
export function Lserver(text: string | null | undefined): string {
  if (!text) return ''; if (!RTL) return text;
  if (Object.prototype.hasOwnProperty.call(dict, text)) return dict[text];
  const wait = /^Too many attempts\. Try again in (\d+) minute\(s\)\.$/.exec(text); if (wait) return `محاولات كثيرة. جرّب بعد ${duration(+wait[1] * 60)}.`;
  for (const [re, to] of PATTERNS) if (re.test(text)) return text.replace(re, to);
  return text;
}
// 24-hour clock and ordinary digits everywhere
export const LOCALE = RTL ? 'ar-OM-u-nu-latn' : undefined;
// small pointer in front of section titles: it points the way the page is read
export const MARK = RTL ? '◂' : '▸';

// sizes and durations, in words when the interface is Arabic ("12.5 ميجا", "3 ساعات و5 دقائق")
const UNITS = RTL ? ['بايت', 'كيلو', 'ميجا', 'جيجا', 'تيرا'] : ['B', 'KB', 'MB', 'GB', 'TB'];
export const MBU = UNITS[2];
export function size(bytes: number, digits = 1): string {
  if (!bytes || bytes < 0) return `0 ${UNITS[0]}`;
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i ? digits : 0)} ${UNITS[i]}`;
}
export const count = (n: number, one: string, two: string, few: string) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${one}`);
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (!RTL) return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  const D = count(d, 'يوم', 'يومين', 'أيام'), H = count(h, 'ساعة', 'ساعتين', 'ساعات'), M = count(m, 'دقيقة', 'دقيقتين', 'دقائق');
  if (d > 0) return h ? `${D} و${H}` : D;
  if (h > 0) return m ? `${H} و${M}` : H;
  return m ? M : 'أقل من دقيقة';
}
// short lengths of time, down to the second: "3 ثواني", "30 ثانية", "دقيقتين"
export const secs = (s: number): string => { const n = Math.round(s); return n < 1 ? 'أقل من ثانية' : n < 60 ? count(n, 'ثانية', 'ثانيتين', 'ثواني') : duration(n); };
export const times = (n: number): string => (!n ? 'ولا مرة' : count(n, 'مرة', 'مرتين', 'مرات'));

const STATUS: Record<string, string> = { online: 'شغّال', stopped: 'موقوف', errored: 'متعطّل', stopping: 'يوقف', launching: 'يشتغل', 'waiting restart': 'ينتظر إعادة التشغيل', 'one-launch-status': 'مرة وحدة', unknown: 'غير معروف' };
export const statusLabel = (s?: string): string => (RTL ? STATUS[s || 'unknown'] || String(s) : s || 'unknown');
export const modeLabel = (m?: string): string => (RTL ? (/cluster/.test(m || '') ? 'عدة نسخ' : 'نسخة وحدة') : (m || 'fork').replace('_mode', ''));
export const groupLabel = (n?: string): string => (RTL && (!n || n === 'default') ? 'الافتراضية' : n || 'default');

// what a cron expression means, for the common shapes ('' = say it with the expression itself)
export const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export function cronText(e: string): string {
  const own = `حسب الموعد المكتوب: ${e}`, p = e.trim().split(/\s+/); if (p.length !== 5) return own;
  const [m, h, D, M, d] = p, num = (x: string) => /^\d+$/.test(x), two = (x: string) => x.padStart(2, '0'), every = (x: string) => +((x.match(/^\*\/(\d+)$/) || [])[1] || 0);
  const some = /^\d(,\d)*$/.test(d) ? d.split(',').map(x => +x % 7) : d === '1-5' ? [1, 2, 3, 4, 5] : null, list = (a: string[]) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join('، ')} و${a[a.length - 1]}`;
  if (M !== '*') return own;
  const day = d === '*' && D === '*' ? 'كل يوم' : D === '*' && some ? `كل ${list(some.map(x => DAYS[x]))}` : d === '*' && num(D) ? `يوم ${D} من كل شهر` : '';
  if (!day) return own;
  const when = day === 'كل يوم' ? '' : `، ${day}`;
  if (h === '*') return m === '*' ? `كل دقيقة${when}` : every(m) ? `كل ${count(every(m), 'دقيقة', 'دقيقتين', 'دقائق')}${when}` : num(m) ? (m === '0' ? `كل ساعة${when}` : `كل ساعة عند الدقيقة ${m}${when}`) : own;
  if (every(h) && num(m)) return `كل ${count(every(h), 'ساعة', 'ساعتين', 'ساعات')}${m === '0' ? '' : ` عند الدقيقة ${m}`}${when}`;
  if (num(h) && num(m)) return `${day} الساعة ${two(h)}:${two(m)}`;
  return own;
}
