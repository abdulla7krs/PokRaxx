import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { NAME, ORIGIN, OWNER, SITE, YEAR } from '../brand';
import { Have, useHave } from '../have';

// @group Help : the questions one really has, answered in a few lines, with the way there
const To: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => <Link to={to} className="keep text-accent underline underline-offset-4">{children}</Link>;
type Answer = [question: string, answer: React.ReactNode];
const questions = (d: Have): { title: string; items: Answer[] }[] => [
  { title: 'لما يصير شي', items: [
    ['بوت أو موقع وقف، وش أسوي؟', <><p>من <To to="/">الرئيسية</To> تلاقيه فوق بإطار أحمر. اضغط «تشغيل».</p><p>إذا رجع وطاح، افتحه وشوف «السجل» ثم «الأخطاء». السبب مكتوب في آخر السطور.</p><p>إذا كذا برنامج مع بعض، <To to="/self-repair">الإصلاح الذاتي</To> يفحص كل شي ويعيد تشغيلها وحدة ورا وحدة.</p></>],
    ['الجوال انطفى أو أعاد التشغيل', <><p>ارسم النقش مرة وحدة على شاشته. قبلها ما يشتغل شي، لأن أندرويد يقفل الملفات.</p><p>بعدها كل البرامج والداشبورد ترجع لحالها خلال دقيقة أو دقيقتين.</p></>],
    ['وصلني تنبيه حرارة أو بطارية', <><p><To to="/phone-health">صحة الجوال</To> توريك القراءة الحين وكيف كانت قبل. لو حار: شيل الغطاء، وأبعده عن الشمس، وشوف في <To to="/metrics">القياسات</To> أي برنامج ياخذ المعالج.</p><p>تغيّر من أي رقم ينبهك من <To to="/monitoring?tab=limits">حدود الجوال</To>.</p></>],
    ['التخزين قرب يمتلي', <p><To to="/self-repair">الإصلاح الذاتي</To> ينظّف المخلفات والسجلات القديمة. وإذا مشروع ما تحتاجه، احذفه من صفحته، من «الإعدادات».</p>],
  ] },
  { title: 'المشاريع', items: [
    ['أضيف مشروع جديد', <><p>اضغط مجلد المشروع في ملف zip، وارفعه من <To to="/upload-deploy">رفع مشروع</To>. يعرف لحاله Node وPython والمواقع الثابتة.</p><p>المفاتيح (‎.env) تحطها بعدها من صفحة المشروع، من «المفاتيح».</p></>],
    ['أحدّث مشروع موجود', <><p>ارفع ملف zip الجديد بنفس الاسم. مفاتيحه وبياناته تبقى، ونسخته القديمة تنحفظ.</p><p>لو ما اشتغل التحديث، ترجع النسخة القديمة لحالها. وتقدر ترجع لأي نسخة من صفحته، من «النسخ».</p></>],
    ['أعدّل ملف صغير بدون رفع', <p>من صفحة المشروع، افتح «الملفات»، واضغط على الملف. بعد الحفظ أعد تشغيل المشروع عشان يمشي عليه التعديل.</p>],
    ['أحذف مشروع', <p>من صفحته، «الإعدادات»، وآخر الصفحة. يوريك كل اللي بينحذف وحجمه، ويطلب تكتب اسمه. بعد الحذف ما يرجع.</p>],
  ] },
  { title: 'الدخول', items: [
    ['أفتح الداشبورد من أي مكان', d.internet ? <p>من <bdi className="font-code">{d.internet}</bdi>: {d.key ? 'بصمة هاتفك اللي سجلتها، ثم كلمة السر. وتضيف بصمة أو تحذفها من تطبيق PokRaxx في الكمبيوتر.' : 'حسابك في جوجل، ثم البصمة، ثم كلمة السر. ما يدخل إلا إيميلك.'}</p> : <p>بابه من الإنترنت مقفول الحين.</p>],
    ...(d.key ? [['النت مقطوع عن الجوال', <p>وصّل الجوال بالكمبيوتر بالسلك، وافتح تطبيق PokRaxx، واضغط «افتح اللوحة».</p>]] as Answer[] : [['النت مقطوع عن الجوال', <p>وصّل الجوال باللابتوب بالسلك، وشغّل <bdi className="font-code">dashboard-cable.bat</bdi> من مجلد phone-server. يفتح على <bdi className="font-code">localhost:{d.cable}</bdi>.</p>]] as Answer[]),
    ['نسيت كلمة سر الداشبورد', <p>ما تنعرف ولا تنقرأ من هنا، وهذا المقصود. وصّل الجوال بالسلك واطلب من اللي يساعدك يشيل ملف <bdi className="font-code">auth.json</bdi> من إعدادات الداشبورد، وبعدها حط كلمة جديدة على طول من <To to="/settings?section=security">الإعدادات</To>.</p>],
    ...(d.guests ? [['أعطي شخص يدخل مشروع', <><p>من <To to="/guests">الصلاحيات</To>: اكتب إيميله في جوجل، واختر المشروع ووش يقدر يسوي ولين متى.</p>{d.guests && <p>يدخل من <bdi className="font-code">{d.guests}</bdi> بحسابه، وما يشوف إلا اللي أعطيته.</p>}</>]] as Answer[] : []),
  ] },
  { title: 'الأدوات', items: [
    ['سكربت يشتغل لحاله كل يوم', <p>من <To to="/cron-jobs">مهام مجدولة</To>. الأوقات على ساعة الجوال، ويكتب لك كل مرة ضبطت أو لا.</p>],
    ['ينبهني إذا موقع ما يفتح', <p>من <To to="/monitoring?tab=watch">اللي ينراقب</To>: أضف عنوان الموقع، ويفحصه كل كم دقيقة. مشاريعك كلها تنراقب لحالها بدون ما تسوي شي.</p>],
    ...(d.wa ? [['أدوّر على رسالة قديمة في الواتساب', <p>من <To to="/wa-archive">أرشيف واتساب</To>: اكتب رقم أو كلمة أو وقت، مثل «فلوس أمس العصر».</p>]] as Answer[] : []),
    ['أوصل لأي صفحة بسرعة', <p>في اللابتوب اضغط Ctrl وK، واكتب أول حروف الصفحة أو البرنامج. وفي الجوال من علامة البحث فوق.</p>],
  ] },
];
const Help: React.FC = () => {
  const d = useHave();
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="المساعدة" subtitle="أسئلة تجيك وأنت تستخدم الداشبورد." />
      <div className="space-y-6">{questions(d).map(g => <section key={g.title} aria-label={g.title}><h2 className="text-base m-0 mb-2">{g.title}</h2>
        <div className="card !py-0 rows">{g.items.map(([q, a]) => <details key={q} className="group"><summary className="flex items-center gap-3 min-h-[3.25rem] cursor-pointer text-sm font-semibold list-none [&::-webkit-details-marker]:hidden"><span className="flex-1">{q}</span><ChevronDownIcon className="h-4 w-4 text-subtle transition-transform group-open:rotate-180" aria-hidden="true" /></summary><div className="pb-4 text-sm text-muted space-y-2 [&_p]:m-0">{a}</div></details>)}</div></section>)}</div>
      <p className="mt-8 mb-0 text-sm text-subtle"><bdi>{NAME}</bdi> © {YEAR} {OWNER}، <a href={SITE.url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4"><bdi dir="ltr">{SITE.name}</bdi></a>. مبني على <bdi>{ORIGIN.name}</bdi> من <bdi>{ORIGIN.author}</bdi>. <To to="/rights">الحقوق والرخصة والكود</To></p>
    </div>
  );
};
export default Help;
