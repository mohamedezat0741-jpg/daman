import type { AssistantPlanResult, AssistantPlanner, PlannerInput } from './planner-types.js';
import { clampConfidence, NO_EXECUTION_SAFETY_NOTES, rows, tableExists } from './planner-utils.js';

type RuntimeEventRow = {
  eventType: string;
  sourceModule: string | null;
  severity: string;
  payloadJson: string | null;
  createdAt: string;
};

function parsePayload(value: unknown): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function inferFiles(events: RuntimeEventRow[]) {
  const files = new Set<string>();
  for (const event of events) {
    const payload = parsePayload(event.payloadJson);
    for (const key of ['file', 'filePath', 'path', 'modulePath']) {
      const value = payload[key];
      if (typeof value === 'string' && value.includes('.')) files.add(value);
    }
    const source = event.sourceModule ? String(event.sourceModule) : '';
    if (source === 'telegram') files.add('app/server/services/telegram/telegram-command-router.service.ts');
    if (source === 'assistant') files.add('app/server/services/assistant/assistant-router.service.ts');
    if (source === 'runtime') files.add('app/server/services/runtime/runtime-event.service.ts');
  }
  return Array.from(files).slice(0, 8);
}

export class DeveloperPlanner implements AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult {
    const events = tableExists('runtime_events')
      ? rows<RuntimeEventRow>(`
          SELECT event_type as eventType,
                 source_module as sourceModule,
                 severity,
                 payload_json as payloadJson,
                 created_at as createdAt
          FROM runtime_events
          WHERE severity IN ('error','warning','critical','failed','blocked')
             OR event_type LIKE '%failed%'
             OR event_type LIKE '%blocked%'
             OR event_type LIKE '%error%'
          ORDER BY created_at DESC
          LIMIT 10
        `)
      : [];
    const filesToInspect = inferFiles(events);
    const rootCause = events[0]
      ? `آخر مؤشر: ${events[0].eventType} من ${events[0].sourceModule ?? 'runtime'} بدرجة ${events[0].severity}.`
      : 'لا توجد أخطاء runtime حديثة كافية؛ ابدأ بتحليل المسار المرتبط بالطلب.';
    const fixPlan = [
      'راجع intent أو command routing المرتبط بالطلب.',
      'تحقق من حدود الصلاحيات قبل أي تعديل.',
      'اكتب اختبار أو تحقق runtime يثبت عدم تنفيذ أوامر أو تغييرات تشغيلية.'
    ];
    const validationPlan = [
      'تشغيل build المناسب بعد التعديل.',
      'تأكيد عدم وجود تغييرات business execution.',
      'تسجيل النتائج في تقرير مختصر.'
    ];
    const codexPrompt = [
      'حلل المشكلة التالية واكتب خطة إصلاح آمنة فقط:',
      input.text,
      '',
      'القيود:',
      '- لا تشغل shell commands من داخل المساعد.',
      '- لا تعدل ملفات قبل تحديد السبب.',
      '- لا تنفذ business actions.',
      '- ابدأ بقراءة الملفات والسجلات ذات الصلة ثم اقترح patch محدود.',
      '',
      'التحقق المطلوب:',
      validationPlan.map((item) => `- ${item}`).join('\n')
    ].join('\n');

    return {
      planId: input.planId,
      planType: input.planType,
      module: 'developer',
      title: 'خطة إصلاح آمنة لـ Codex',
      summary: 'تم إعداد خطة تحليل وإصلاح للمراجعة دون تشغيل أوامر أو تعديل ملفات.',
      findings: [
        rootCause,
        filesToInspect.length ? `ملفات مرشحة للفحص: ${filesToInspect.slice(0, 3).join(', ')}.` : 'لا توجد ملفات محددة من السجلات الحالية.',
        'لم يتم تشغيل أوامر ولم يتم تعديل ملفات.'
      ],
      recommendations: [
        'استخدم الخطة كمسودة Prompt لـ Codex فقط.',
        'ابدأ بقراءة الملفات المقترحة والسجلات قبل أي تعديل.',
        'نفذ التحقق بعد أي patch في سياق تطوير منفصل.'
      ],
      estimatedImpact: {
        rootCause,
        filesToInspect,
        recentEvents: events.map((event) => ({ eventType: event.eventType, sourceModule: event.sourceModule, severity: event.severity, createdAt: event.createdAt })),
        fixPlan,
        validationPlan
      },
      riskLevel: 'LEVEL_2_DRAFT',
      confidence: clampConfidence(events.length ? 0.74 : 0.55),
      requiresApproval: true,
      draftPayload: {
        topic: input.text,
        scope: 'codex_fix_plan_only',
        rootCause,
        filesToInspect,
        fixPlan,
        validationPlan,
        forbiddenActions: ['shell_execution', 'file_write_without_review', 'business_execution', 'delete_data', 'restore_backup'],
        generatedPrompt: codexPrompt,
        sourcePlanType: input.planType,
        originalText: input.text
      },
      safetyNotes: [
        ...NO_EXECUTION_SAFETY_NOTES,
        'خطة المطور لا تشغل أوامر ولا تطبق patch ولا تعدل ملفات.'
      ]
    };
  }
}
