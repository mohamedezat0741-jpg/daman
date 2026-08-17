// Static, presentation-only catalog for the Development Assistant workspace.
// UI metadata ONLY: surfaces which assistant capabilities exist, their availability,
// and their risk level. No runners, no execution, no IPC. The optional `probe` field is
// a hint used by the UI to overlay read-only runtime availability (Phase 2); it never runs
// anything by itself. Actual behavior lives in the existing dev-assistant services.

export type DevToolCapability =
  | 'git'
  | 'build'
  | 'checks'
  | 'tests'
  | 'context'
  | 'ai_proposal'
  | 'online'
  | 'forbidden';

export type DevToolAvailability = 'local' | 'online' | 'external' | 'unavailable';
export type DevToolRisk = 'read-only' | 'safe-write' | 'destructive' | 'network';

// Hint for how the UI resolves runtime availability against the backend overlay.
// 'static' keeps the catalog's declared availability (online stubs, forbidden tools).
export type DevToolProbe =
  | { kind: 'bin'; name: 'node' | 'npm' | 'git' }
  | { kind: 'npm-script'; script: string }
  | { kind: 'config'; key: 'openai' }
  | { kind: 'static' };

export type DevToolCatalogItem = {
  id: string;
  label: string;
  description: string;
  capability: DevToolCapability;
  risk: DevToolRisk;
  availability: DevToolAvailability;
  disabledReason?: string;
  probe?: DevToolProbe;
};

export type DevToolGroup = {
  capability: DevToolCapability;
  label: string;
  description: string;
  tools: DevToolCatalogItem[];
};

export const DEV_TOOL_GROUPS: DevToolGroup[] = [
  {
    capability: 'git',
    label: 'فحص Git',
    description: 'قراءة حالة المستودع فقط — لا commit ولا tag ولا تعديل.',
    tools: [
      { id: 'git.status', label: 'git status', description: 'عرض حالة الفرع والملفات المعدلة (قراءة فقط).', capability: 'git', risk: 'read-only', availability: 'local', probe: { kind: 'bin', name: 'git' } },
      { id: 'git.log', label: 'git log', description: 'استعراض آخر عمليات الحفظ (قراءة فقط).', capability: 'git', risk: 'read-only', availability: 'local', probe: { kind: 'bin', name: 'git' } }
    ]
  },
  {
    capability: 'build',
    label: 'البناء (تحقق)',
    description: 'تشغيل البناء للتحقق فقط عبر زر صريح — لا يكتب أي ملفات مصدر.',
    tools: [
      { id: 'build.server', label: 'build:server', description: 'بناء الخادم للتحقق من الأنواع.', capability: 'build', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'build:server' } },
      { id: 'build.ui', label: 'build:ui', description: 'بناء الواجهة للتحقق.', capability: 'build', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'build:ui' } },
      { id: 'build.electron', label: 'build:electron', description: 'بناء طبقة Electron للتحقق.', capability: 'build', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'build:electron' } }
    ]
  },
  {
    capability: 'checks',
    label: 'الفحوص الثابتة',
    description: 'فحوص عقود وتشغيل آمنة للقراءة فقط.',
    tools: [
      { id: 'check.runtime', label: 'check:runtime', description: 'فحص جاهزية بيئة التشغيل.', capability: 'checks', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'check:runtime' } },
      { id: 'check.api-contract', label: 'check:api-contract', description: 'تأكيد توافق عقد الـ IPC.', capability: 'checks', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'check:api-contract' } },
      { id: 'check.financial-enforcement', label: 'check:financial-enforcement', description: 'تأكيد عقد الحماية المالية.', capability: 'checks', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'check:financial-enforcement' } }
    ]
  },
  {
    capability: 'tests',
    label: 'الاختبارات والتحقق',
    description: 'اختبارات تعمل على قواعد بيانات مؤقتة معزولة — لا تمس بيانات التشغيل.',
    tools: [
      { id: 'test.pos-execution', label: 'test:pos-execution', description: 'اختبارات تنفيذ نقطة البيع.', capability: 'tests', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'test:pos-execution' } },
      { id: 'test.e2e', label: 'e2e:* (مجموعة)', description: 'تدفقات Phase29 على بيئات معزولة.', capability: 'tests', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'e2e:sales' } },
      { id: 'test.regression', label: 'regression', description: 'مسار الانحدار الشامل المعزول.', capability: 'tests', risk: 'read-only', availability: 'local', probe: { kind: 'npm-script', script: 'regression' } }
    ]
  },
  {
    capability: 'context',
    label: 'جمع السياق',
    description: 'قراءة محصورة في app/docs/scripts وملفات الجذر المسموح بها فقط.',
    tools: [
      { id: 'context.overview', label: 'ملخص المشروع', description: 'إحصاءات وبنية المشروع (قراءة فقط).', capability: 'context', risk: 'read-only', availability: 'local', probe: { kind: 'static' } },
      { id: 'context.discover', label: 'الاكتشاف الذكي', description: 'ترشيح الملفات المرتبطة بالمهمة.', capability: 'context', risk: 'read-only', availability: 'local', probe: { kind: 'static' } },
      { id: 'context.read', label: 'قراءة ملفات مختارة', description: 'قراءة محتوى الملفات المسموح بها بحد أحرف.', capability: 'context', risk: 'read-only', availability: 'local', probe: { kind: 'static' } }
    ]
  },
  {
    capability: 'ai_proposal',
    label: 'اقتراح بالذكاء الاصطناعي',
    description: 'يرجع اقتراحًا منظمًا فقط — لا يُنفّذ ولا يكتب ملفات تلقائيًا.',
    tools: [
      { id: 'ai.openai.propose', label: 'OpenAI (اقتراح فقط)', description: 'توليد تحليل/اقتراح منظم؛ النتيجة للمراجعة فقط.', capability: 'ai_proposal', risk: 'network', availability: 'online', probe: { kind: 'config', key: 'openai' } }
    ]
  },
  {
    capability: 'online',
    label: 'أدوات خارجية/أونلاين',
    description: 'غير مفعّلة في هذا الإصدار.',
    tools: [
      { id: 'web.research', label: 'بحث ويب', description: 'بحث/أبحاث عبر الإنترنت.', capability: 'online', risk: 'network', availability: 'unavailable', disabledReason: 'لا يوجد مهايئ أونلاين مفعّل بعد.', probe: { kind: 'static' } },
      { id: 'docs.lookup', label: 'بحث في التوثيق', description: 'استعلام مراجع/توثيق خارجي.', capability: 'online', risk: 'network', availability: 'unavailable', disabledReason: 'لا يوجد مهايئ توثيق مفعّل بعد.', probe: { kind: 'static' } },
      { id: 'package.security', label: 'فحص أمان الحزم', description: 'فحص ثغرات الحزم.', capability: 'online', risk: 'network', availability: 'unavailable', disabledReason: 'لا يوجد مهايئ فحص أمان مفعّل بعد.', probe: { kind: 'static' } }
    ]
  },
  {
    capability: 'forbidden',
    label: 'أدوات محظورة (معطّلة)',
    description: 'إجراءات خطرة ممنوعة من هذه الواجهة بشكل دائم.',
    tools: [
      { id: 'db.migrate', label: 'db:migrate', description: 'ترحيل قاعدة البيانات.', capability: 'forbidden', risk: 'destructive', availability: 'unavailable', disabledReason: 'الترحيلات ممنوعة من المساعد.', probe: { kind: 'static' } },
      { id: 'db.seed', label: 'db:seed', description: 'زرع بيانات قاعدة البيانات.', capability: 'forbidden', risk: 'destructive', availability: 'unavailable', disabledReason: 'زرع البيانات ممنوع من المساعد.', probe: { kind: 'static' } },
      { id: 'git.commit', label: 'git commit', description: 'حفظ تغييرات في المستودع.', capability: 'forbidden', risk: 'destructive', availability: 'unavailable', disabledReason: 'الـ commit يتم يدويًا فقط.', probe: { kind: 'static' } },
      { id: 'git.tag', label: 'git tag', description: 'إنشاء وسم إصدار.', capability: 'forbidden', risk: 'destructive', availability: 'unavailable', disabledReason: 'الـ tag يتم يدويًا فقط.', probe: { kind: 'static' } }
    ]
  }
];
