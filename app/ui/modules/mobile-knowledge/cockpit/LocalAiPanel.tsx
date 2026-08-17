import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDateTime } from '../../common/ModuleShell';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { CockpitEmpty, daman, ensureOk, StatePill, type StateTone } from './cockpit-shared';

// MKI-16B «الذكاء المحلي»: health + model policy drawer. Read-only surfaces over the existing gateway: status,
// masked base host, the LOCAL model list, the active extraction model (session-scoped choice validated again on
// the server), last check time and last error. NO base-URL input, NO raw prompt input, NO model pull/download —
// and a full degraded story: with Ollama down everything manual keeps working.

export interface AiHealth {
  status: 'online' | 'offline' | 'degraded' | 'unknown'; enabled: boolean; baseUrlHost: string;
  defaultModel: string; models: string[]; lastCheckedAt: string | null; latencyMs: number | null; lastError: string | null;
}
export const AI_STATUS_AR: Record<string, { label: string; tone: StateTone }> = {
  online: { label: 'متاح', tone: 'emerald' },
  degraded: { label: 'متاح جزئيًا', tone: 'amber' },
  offline: { label: 'غير متاح', tone: 'rose' },
  unknown: { label: 'غير مفحوص', tone: 'slate' },
};
export const DEGRADED_MESSAGE_AR = 'محرك الذكاء المحلي غير متاح. يمكنك متابعة الالتقاط والمراجعة اليدوية.';

export function LocalAiPanel({ open, onClose, health, onHealth, selectedModel, onSelectModel }: {
  open: boolean; onClose: () => void;
  health: AiHealth | null; onHealth: (h: AiHealth) => void;
  selectedModel: string; onSelectModel: (m: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: async (): Promise<AiHealth> => ensureOk<AiHealth>(await daman().mobileKnowledgeGetOllamaExtractionHealth({})),
    onSuccess: (h) => { onHealth(h); setError(null); if (!selectedModel && h.models.includes(h.defaultModel)) onSelectModel(h.defaultModel); },
    onError: (e) => setError((e as Error).message),
  });
  const st = AI_STATUS_AR[health?.status ?? 'unknown'];

  return (
    <DetailsDrawer open={open} title="الذكاء المحلي (Ollama)" onClose={onClose}>
      <div data-section="local-ai-panel" className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <StatePill label={st.label} tone={st.tone} />
          {health ? <span className="font-mono text-xs text-slate-500" dir="ltr">{health.baseUrlHost}</span> : null}
          <button type="button" onClick={() => check.mutate()} disabled={check.isPending}
            className="ms-auto rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-slate-100 hover:bg-slate-800 disabled:opacity-50">
            {check.isPending ? 'جارٍ الفحص…' : 'فحص الحالة'}
          </button>
        </div>
        {error ? <div className="rounded-xl bg-rose-950/40 px-3 py-2.5 text-rose-100 ring-1 ring-rose-800/60">{error}</div> : null}

        {!health ? (
          <CockpitEmpty title="لم تُفحص الحالة بعد" hint="اضغط «فحص الحالة» — لا يتم أي فحص تلقائي." />
        ) : (
          <>
            {health.status !== 'online' ? (
              <div data-section="degraded-banner" className="rounded-xl bg-amber-950/40 px-4 py-3 text-sm leading-7 text-amber-100 ring-1 ring-amber-800/60">
                {DEGRADED_MESSAGE_AR}
              </div>
            ) : null}
            <div className="space-y-2 text-slate-300">
              <div>آخر فحص: {health.lastCheckedAt ? formatDateTime(health.lastCheckedAt) : '—'}{health.latencyMs != null ? <span className="text-slate-500"> · {health.latencyMs}ms</span> : null}</div>
              {health.lastError ? <div className="text-rose-300">آخر خطأ: <span className="font-mono text-xs" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{health.lastError}</span></div> : null}
            </div>
            <section>
              <h5 className="text-sm font-black text-slate-200">موديل الاستخراج</h5>
              <p className="mt-1 text-xs leading-6 text-slate-500">القائمة تأتي من المحرك المحلي فقط، والخادم يعيد التحقق من الاسم قبل أي تشغيل. لا تنزيل ولا سحب موديلات من هنا.</p>
              {health.models.length === 0 ? (
                <div className="mt-2 rounded-xl bg-slate-950/60 px-3 py-2.5 text-xs text-slate-400 ring-1 ring-slate-800">لا موديلات مثبتة محليًا — ثبّت موديلًا عبر Ollama خارج التطبيق ثم أعد الفحص.</div>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {health.models.map((m) => (
                    <li key={m}>
                      <button type="button" onClick={() => onSelectModel(m)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-start text-sm ${selectedModel === m ? 'bg-cyan-950/60 text-cyan-100 ring-1 ring-cyan-700/60' : 'bg-slate-950/60 text-slate-300 hover:bg-slate-900'}`}>
                        <span className="font-mono text-xs" dir="ltr">{m}</span>
                        <span className="flex items-center gap-2">
                          {m === health.defaultModel ? <StatePill label="الافتراضي" tone="slate" /> : null}
                          {selectedModel === m ? <StatePill label="نشط للاستخراج" tone="cyan" /> : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <p className="text-xs leading-6 text-slate-500">
              المحرك محلي حصريًا (localhost) — لا prompt حر من الواجهة، ولا يكتب المحرك أي حقيقة: مخرجاته ادعاءات مقيدة تنتظر المراجعة البشرية.
            </p>
          </>
        )}
      </div>
    </DetailsDrawer>
  );
}
