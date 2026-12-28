import { expect, test } from '@jest/globals';
import { deed } from './activity';

const R = { logs: 'مشاهدة السجلات', control: 'تشغيل وإيقاف', deploy: 'رفع نسخة' }, say = (action: string, detail?: string) => { const x = deed({ t: 1, action, detail }, R); return [x.text, x.about].filter(Boolean).join(': '); };
test('nothing of the inside is shown: every line is a sentence', () => {
  expect(say('denied', 'GET /p/site-demo/file')).toBe('انرفض له: فتح ملف'); expect(say('denied', 'DELETE /p/site-demo')).toBe('انرفض له: حذف المشروع'); expect(say('denied', 'PUT /p/a/isolation')).toBe('انرفض له: العزل'); expect(say('denied', 'deploy needs sandbox')).toBe('انرفض له: رفع نسخة (المشروع مو معزول)'); expect(say('denied', 'create project')).toBe('انرفض له: إضافة مشروع');
  expect(say('POST /action', 'restart')).toBe('تحكّم في التشغيل: إعادة تشغيل'); expect(say('PUT /file', 'index.js')).toBe('عدّل ملف: index.js'); expect(say('GET /files', 'src')).toBe('تصفح الملفات: src'); expect(say('POST /deploy/try-bot')).toBe('رفع نسخة جديدة');
  expect(say('admin:creator-update', '{"max":5,"suspended":true}')).toBe('عدّلت رفع المشاريع له: الحد 5 مشاريع، موقوفة مؤقتاً'); expect(say('admin:creator-update', '{"max":2,"suspended":false}')).toBe('عدّلت رفع المشاريع له: الحد مشروعين');
  expect(say('admin:update', '{"suspended":false}')).toBe('عدّلت صلاحيته: رجعت فعّالة'); expect(say('admin:update', '{"perms":["logs"],"expiresAt":null}')).toBe('عدّلت صلاحيته: مشاهدة السجلات، بدون نهاية'); expect(say('admin:create', 'logs,control')).toBe('أعطيته صلاحية: مشاهدة السجلات، تشغيل وإيقاف'); expect(say('admin:creator-add', 'max 3')).toBe('سمحت له يرفع مشاريعه: لين 3 مشاريع');
  expect(say('login', 'a,b')).toBe('دخل: a، b'); expect(say('login:wrong-account', 'expected x@y.z')).toBe('حاول يدخل بحساب ثاني: الدعوة كانت لـ x@y.z');
});
