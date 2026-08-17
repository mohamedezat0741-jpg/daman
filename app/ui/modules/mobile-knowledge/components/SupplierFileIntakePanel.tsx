import { useRef, useState } from 'react';
import {
  INTAKE_ALLOWED_EXTENSIONS, INTAKE_MAX_BASE64, INTAKE_MAX_TEXT,
  type IntakeFile, type IntakeKind, type IntakeState, type PreviewResult,
} from './supplier-acceptance-view-types';

// Phase MKI-15 (Workstream A): real LOCAL file intake for supplier acceptance. Reads the picked file ONLY via the
// renderer FileReader (text for CSV/JSON/TXT/HTML, base64 for XLSX) and hands the content to the parent — it calls
// NO bridge itself, performs NO network request, never sends the file to any external server, does NO directory
// scanning, and never writes the file anywhere (no fs, no copy into fixtures/Git). Paste mode remains as a
// fallback. Enforces the SAME limits as the
// backend analyzer (INTAKE_MAX_TEXT / INTAKE_MAX_BASE64) before anything is sent to preview.

const STATE_AR: Record<IntakeState, { label: string; cls: string }> = {
  no_file: { label: 'لا يوجد ملف محدد', cls: 'border-slate-700 bg-slate-900/60 text-slate-300' },
  ready_for_preview: { label: 'الملف جاهز للمعاينة', cls: 'border-cyan-700 bg-cyan-950/30 text-cyan-200' },
  analyzing: { label: 'جارٍ التحليل…', cls: 'border-amber-700 bg-amber-950/20 text-amber-200' },
  preview_ok: { label: 'Preview ناجح', cls: 'border-emerald-700 bg-emerald-950/20 text-emerald-200' },
  preview_rejected: { label: 'Preview مرفوض', cls: 'border-rose-700 bg-rose-950/20 text-rose-200' },
  oversized: { label: 'الملف أكبر من الحد المسموح', cls: 'border-rose-700 bg-rose-950/20 text-rose-200' },
  unsupported: { label: 'نوع الملف غير مدعوم', cls: 'border-rose-700 bg-rose-950/20 text-rose-200' },
};

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
// ArrayBuffer -> base64 in chunks (local memory only; no object URLs, nothing saved to disk).
function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function SupplierFileIntakePanel({ intake, state, preview, disabled, onIntake, onStateProblem }: {
  intake: IntakeFile | null;
  state: IntakeState;
  preview: PreviewResult | null;
  disabled: boolean;
  onIntake: (file: IntakeFile | null) => void;                 // parent clears preview/approval on every change
  onStateProblem: (state: IntakeState, message: string) => void; // oversized / unsupported feedback
}) {
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [pasteName, setPasteName] = useState('supplier-file.csv');
  const [reading, setReading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const readPickedFile = (file: File) => {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    const kind: IntakeKind | undefined = INTAKE_ALLOWED_EXTENSIONS[ext];
    if (!kind) { onIntake(null); onStateProblem('unsupported', `الامتداد .${ext || '؟'} غير مدعوم. الصيغ المسموحة: CSV / JSON / TXT / HTML / XLSX.`); return; }
    setReading(true);
    const reader = new FileReader();
    reader.onerror = () => { setReading(false); onIntake(null); onStateProblem('unsupported', 'تعذّرت قراءة الملف محليًا.'); };
    if (kind === 'xlsx') {
      reader.onload = () => {
        setReading(false);
        const base64 = bufferToBase64(reader.result as ArrayBuffer);
        if (base64.length > INTAKE_MAX_BASE64) { onIntake(null); onStateProblem('oversized', `ملف XLSX أكبر من الحد (${fmtBytes(INTAKE_MAX_BASE64)} بعد الترميز).`); return; }
        onIntake({ mode: 'file', fileName: file.name, fileSize: file.size, extension: ext, detectedKind: kind, base64 });
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = () => {
        setReading(false);
        const text = String(reader.result ?? '');
        if (text.length > INTAKE_MAX_TEXT) { onIntake(null); onStateProblem('oversized', `الملف النصي أكبر من الحد (${fmtBytes(INTAKE_MAX_TEXT)}).`); return; }
        onIntake({ mode: 'file', fileName: file.name, fileSize: file.size, extension: ext, detectedKind: kind, rawText: text });
      };
      reader.readAsText(file);
    }
  };

  const applyPaste = () => {
    const text = pasteText;
    if (!text.trim()) { onIntake(null); return; }
    if (text.length > INTAKE_MAX_TEXT) { onStateProblem('oversized', `النص الملصوق أكبر من الحد (${fmtBytes(INTAKE_MAX_TEXT)}).`); return; }
    const ext = (pasteName.split('.').pop() ?? 'txt').toLowerCase();
    const kind: IntakeKind = INTAKE_ALLOWED_EXTENSIONS[ext] && INTAKE_ALLOWED_EXTENSIONS[ext] !== 'xlsx' ? INTAKE_ALLOWED_EXTENSIONS[ext] : 'txt';
    onIntake({ mode: 'paste', fileName: pasteName || 'pasted.txt', fileSize: text.length, extension: ext, detectedKind: kind, rawText: text });
  };

  const st = STATE_AR[reading ? 'analyzing' : state];

  return (
    <div data-section="supplier-file-intake" className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-black text-slate-100">استقبال ملف المورد (محلي فقط)</div>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
      </div>
      <div className="text-[10px] text-slate-500">يُقرأ الملف محليًا داخل الجهاز فقط — لا رفع لأي خادم خارجي، ولا مسح مجلدات، ولا حفظ نسخة من ملف المورد.</div>

      <div className="flex flex-wrap items-center gap-2 text-[10px]">
        <button type="button" onClick={() => setMode('file')} className={`rounded-md border px-2 py-1 ${mode === 'file' ? 'border-cyan-700 bg-cyan-900/40 text-cyan-100' : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'}`}>اختيار ملف</button>
        <button type="button" onClick={() => setMode('paste')} className={`rounded-md border px-2 py-1 ${mode === 'paste' ? 'border-cyan-700 bg-cyan-900/40 text-cyan-100' : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'}`}>لصق نصي (احتياطي)</button>
      </div>

      {mode === 'file' ? (
        <div className="space-y-2">
          {/* Local drag & drop: e.dataTransfer.files is read by the SAME local FileReader path — nothing leaves the device. */}
          <div
            data-section="file-dropzone"
            onDragOver={(e) => { e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f && !disabled && !reading) readPickedFile(f); }}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/50 px-6 py-8 text-center"
          >
            <div className="text-sm font-black text-slate-200">اسحب ملف المورد وأفلته هنا</div>
            <div className="text-xs text-slate-500">أو اختر الملف يدويًا · الصيغ المدعومة: CSV / JSON / TXT / HTML / XLSX</div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,.txt,.html,.htm,.xlsx"
              disabled={disabled || reading}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) readPickedFile(f); }}
              className="mt-1 text-xs text-slate-300 file:me-2 file:rounded-lg file:border file:border-slate-600 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-slate-100"
            />
          </div>
          {intake ? (
            <button type="button" onClick={() => { onIntake(null); if (fileInputRef.current) fileInputRef.current.value = ''; }} disabled={disabled}
              className="rounded-lg border border-rose-800 bg-rose-950/30 px-3 py-1.5 text-xs text-rose-200 hover:bg-rose-950/50 disabled:opacity-50">إزالة الملف</button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[10px] text-slate-400">اسم الملف
              <input value={pasteName} onChange={(e) => setPasteName(e.target.value)} className="ms-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-200" />
            </label>
            <button type="button" onClick={applyPaste} disabled={disabled || !pasteText.trim()} className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-[10px] text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">استخدام النص الملصوق</button>
          </div>
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={5} placeholder="الصق محتوى ملف المورد (CSV/JSON/TXT/HTML)…" className="w-full rounded-md border border-slate-700 bg-slate-950/60 p-2 font-mono text-[10px] text-slate-200" dir="ltr" />
        </div>
      )}

      {intake ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-2 text-[10px] text-slate-300 space-y-0.5">
          <div>الاسم: <span className="font-mono">{intake.fileName}</span> · الامتداد: <span className="font-mono">.{intake.extension}</span> · النوع المكتشف: <span className="font-mono">{intake.detectedKind}</span> · الحجم: {fmtBytes(intake.fileSize)} · الوضع: {intake.mode === 'file' ? 'ملف محلي' : 'لصق نصي'}</div>
          {preview ? (
            <>
              <div className="font-mono break-all" dir="ltr">SHA-256: {preview.provenance.fileSha256}</div>
              <div>
                عدد الصفوف: {preview.preview?.rowCount ?? 0} · وقت انتهاء المعاينة: {preview.expiresAt.slice(11, 19)} UTC
                {' '}· Template Version: <span className="font-mono">{preview.provenance.templateVersion.slice(0, 16)}…</span>
              </div>
              <div>Supplier: <span className="font-mono">{preview.provenance.supplierId ?? '(default)'}</span> · Acceptance Scope: <span className="font-mono">{preview.provenance.acceptanceScope}</span></div>
            </>
          ) : <div className="text-slate-500">لم تُنشأ معاينة بعد — SHA-256 وعدد الصفوف يظهران بعد Preview.</div>}
        </div>
      ) : null}
    </div>
  );
}
