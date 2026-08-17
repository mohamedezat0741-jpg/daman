import { CopilotImportPreview } from './CopilotImportPreview';

// Phase 115E/115F: DAMAN Copilot upload zone. The explanatory sections + flow remain static. The live
// preview (CopilotImportPreview) calls ONLY the existing read-only analyze bridge — preview-only, no
// upload parsing here, no executor, no product creation, no media attach, no DB write.
const SHEET_BADGE = 'UI Stub';
const IMAGES_BADGE = 'Preview لاحقًا';
const VALIDATION_BADGE = 'تحقق قبل الموافقة';

const FLOW_STEPS = ['ملف المنتجات', 'تحليل', 'معاينة الأخطاء', 'ربط الصور', 'موافقة', 'تنفيذ عبر خدمات DAMAN'];

const VALIDATION_ITEMS = ['الحقول المطلوبة', 'تكرار الباركود / SKU', 'الأسعار والكميات', 'ربط الصور'];

function StubSection({ title, lines, badge, badgeTone }: { title: string; lines: string[]; badge: string; badgeTone: string }) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-slate-200">{title}</span>
        <span className={`rounded-full border px-1.5 py-0.5 text-[9px] ${badgeTone}`}>{badge}</span>
      </div>
      <ul className="space-y-0.5 text-[10px] text-slate-400">
        {lines.map((line) => <li key={line}>• {line}</li>)}
      </ul>
    </div>
  );
}

export function CopilotUploadPlaceholder() {
  return (
    <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/30 p-3" aria-disabled="true">
      <div className="text-[12px] font-bold text-slate-200">استيراد المنتجات والصور</div>
      <div className="mt-0.5 text-[10px] text-slate-500">قريبًا: ارفع ملف المنتجات والصور، وسيتم عرض المعاينة والتحذيرات قبل أي تنفيذ.</div>

      <div className="mt-2 grid grid-cols-1 gap-1.5">
        <StubSection title="ملف المنتجات" lines={['CSV / Excel', 'لم يتم تفعيل الرفع بعد']} badge={SHEET_BADGE} badgeTone="border-slate-600 text-slate-400" />
        <StubSection title="صور المنتجات" lines={['ربط بالباركود / SKU / الاسم']} badge={IMAGES_BADGE} badgeTone="border-cyan-700/40 text-cyan-200/80" />
        <StubSection title="معاينة التحقق" lines={VALIDATION_ITEMS} badge={VALIDATION_BADGE} badgeTone="border-amber-700/40 text-amber-200/80" />
      </div>

      <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/50 p-2">
        <div className="mb-1 text-[10px] font-bold text-slate-400">مسار الاستيراد</div>
        <div className="flex flex-wrap items-center gap-1 text-[9px] text-slate-400">
          {FLOW_STEPS.map((step, index) => (
            <span key={step} className="flex items-center gap-1">
              <span className="rounded border border-slate-700 bg-slate-900/60 px-1.5 py-0.5">{step}</span>
              {index < FLOW_STEPS.length - 1 ? <span aria-hidden="true">←</span> : null}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" disabled aria-disabled="true" className="cursor-not-allowed rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-400 opacity-60">اختيار ملف — قريبًا</button>
        <button type="button" disabled aria-disabled="true" className="cursor-not-allowed rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-400 opacity-60">اختيار صور — قريبًا</button>
        <button type="button" disabled aria-disabled="true" className="cursor-not-allowed rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-400 opacity-60">بدء المعاينة — قريبًا</button>
      </div>

      <div className="mt-2 text-[10px] text-amber-200/80">المعاينة تستخدم محلّل DAMAN الحالي فقط — بدون تنفيذ أو إنشاء منتجات.</div>

      <div className="mt-2">
        <CopilotImportPreview />
      </div>
    </div>
  );
}
