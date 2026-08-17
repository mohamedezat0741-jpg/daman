import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ModuleShell } from '../../common/ModuleShell';
import { DeviceKnowledgePage } from '../workspace/DeviceKnowledgePage';
import { DetailsDrawer } from '../workspace/workspace-shared';
import { EMPTY_FLOW, type AcceptanceFlowState, type FlowPatch } from '../workspace/acceptance-flow';
import { INTAKE_MAX_BASE64, INTAKE_MAX_TEXT } from '../components/supplier-acceptance-view-types';
import {
  COCKPIT_SPACES, daman, ensureOk, fmtBytes, GhostButton, type CockpitSpace, type OpsData,
} from './cockpit-shared';
import { MobileKnowledgeCockpit } from './MobileKnowledgeCockpit';
import { MobileKnowledgeWorkQueue } from './MobileKnowledgeWorkQueue';
import { SupplierProcessingWorkspace } from './SupplierProcessingWorkspace';
import { SupplierPartnersSpace } from './SupplierPartnersSpace';
import { MobileKnowledgeQualityObservatory } from './MobileKnowledgeQualityObservatory';
import { SupplierDecisionInbox } from './SupplierDecisionInbox';
import { LocalAiPanel, AI_STATUS_AR, type AiHealth } from './LocalAiPanel';
import { ExtractionReviewWorkspace } from './ExtractionReviewWorkspace';
import { ClaimGovernanceWorkspace } from './ClaimGovernanceWorkspace';
import { DeviceKnowledge360Panel } from './DeviceKnowledge360Panel';

// MKI-15X: Operations Cockpit SHELL. Exactly FIVE operation spaces behind ONE light space switcher; one space is
// mounted at a time (hidden spaces are not in the DOM → zero IPC). «مركز التشغيل» is the default. The shared
// acceptance-flow state + the operations snapshot live here. The Command Bar carries the primary action, the
// Decision Inbox, the read-only policies drawer, and the device-knowledge reference tool (a reference surface,
// not a sixth workspace). No global router/sidebar change; all data loading stays click-gated inside mutations.

export function MobileKnowledgeCockpitShell() {
  const [space, setSpace] = useState<CockpitSpace>('cockpit');
  const [flow, setFlow] = useState<AcceptanceFlowState>(EMPTY_FLOW);
  const [step, setStep] = useState(1);                       // processing workspace step (persists across spaces)
  const [ops, setOps] = useState<OpsData | null>(null);
  const [opsError, setOpsError] = useState<string | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);     // reference tool, mounted alone when open
  const [device360Open, setDevice360Open] = useState(false); // MKI-16E read-only Device Knowledge 360, mounted alone
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());  // Decision Inbox: rejected locally
  const [deferred, setDeferred] = useState<Set<string>>(new Set());    // Decision Inbox: postponed locally
  // MKI-16B: local AI panel + session-scoped extraction model + extraction-review mode of the processing space
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiHealth, setAiHealth] = useState<AiHealth | null>(null);
  const [extractionModel, setExtractionModel] = useState('');
  const [extractionDocId, setExtractionDocId] = useState<string | null>(null);
  // MKI-16C: governance mode of the processing space (human review + conflicts + governed publishing)
  const [govMode, setGovMode] = useState(false);
  const openExtractionReview = (docId: string) => { setExtractionDocId(docId); setGovMode(false); navigate('processing'); };

  const patchFlow = (patch: FlowPatch) => setFlow((prev) => ({ ...prev, ...patch }));
  const navigate = (s: CockpitSpace) => { setDevicesOpen(false); setDevice360Open(false); setSpace(s); };
  const openProcessing = (atStep?: number) => { if (atStep) setStep(atStep); navigate('processing'); };

  // ONE click-gated operations snapshot for the whole cockpit (suppliers + templates + audit events).
  const refreshOps = useMutation({
    mutationFn: async (): Promise<OpsData> => {
      const [dash, tpls, audit, extraction] = await Promise.all([
        daman().mobileKnowledgeGetSupplierQualityDashboard({}),
        daman().mobileKnowledgeListSourceMappingTemplates({ includeInactive: true }),
        daman().mobileKnowledgeListSupplierAcceptanceAudit({ limit: 100 }),
        daman().mobileKnowledgeGetExtractionSummary({}),
      ]);
      return {
        suppliers: ensureOk<{ suppliers: OpsData['suppliers'] }>(dash).suppliers,
        templates: ensureOk<{ templates: OpsData['templates'] }>(tpls).templates,
        events: ensureOk<{ events: OpsData['events'] }>(audit).events,
        extraction: ensureOk<{ totals: NonNullable<OpsData['extraction']> }>(extraction).totals,
      };
    },
    onSuccess: (d) => { setOps(d); setOpsError(null); },
    onError: (e) => setOpsError((e as Error).message),
  });

  // Decision Inbox badge count (derived; details inside the inbox component).
  const pendingDecisions = useMemo(() => {
    let n = 0;
    if (flow.preview) {
      if (!dismissed.has('approve-current') && !deferred.has('approve-current')) n += 1;
      for (const h of flow.preview.classification.unmappedColumns) { const id = `map:${h}`; if (!dismissed.has(id) && !deferred.has(id)) n += 1; }
    }
    if (ops) for (const s of ops.suppliers) {
      if (!s.isActive) continue;
      if ((s.unknownColumns ?? 0) > 0 || s.conflictCount > 0 || s.recommendedAction === 'unsafe_rejected') {
        const id = `supplier:${s.supplierId}`; if (!dismissed.has(id) && !deferred.has(id)) n += 1;
      }
    }
    return n;
  }, [flow.preview, ops, dismissed, deferred]);

  return (
    <ModuleShell
      title="مركز تشغيل معرفة الموردين"
      subtitle="غرفة عمليات ملفات الموردين: ما يحتاج قرارك الآن، الملفات الجارية، ومساحة معالجة مركزة — بدون إنشاء منتجات أو تعديل مخزون أو أسعار."
    >
      <div className="space-y-4">
        {/* Command Bar — sticky, one line of real actions */}
        <div data-section="command-bar" className="sticky top-2 z-30 flex flex-wrap items-center gap-2 rounded-3xl bg-slate-950/90 px-4 py-3 ring-1 ring-slate-800 backdrop-blur">
          <button type="button" onClick={() => openProcessing(1)}
            className="rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white shadow-lg shadow-emerald-950/40 hover:bg-emerald-500">
            بدء معالجة ملف
          </button>
          <button type="button" onClick={() => setInboxOpen(true)}
            className="relative rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-800">
            صندوق القرارات
            {pendingDecisions > 0 ? <span className="absolute -end-1.5 -top-1.5 rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-black text-white">{pendingDecisions}</span> : null}
          </button>
          <button type="button" onClick={() => refreshOps.mutate()} disabled={refreshOps.isPending}
            className="rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-800 disabled:opacity-50">
            {refreshOps.isPending ? 'جارٍ التحديث…' : 'تحديث البيانات'}
          </button>
          <div className="ms-auto flex items-center gap-2">
            {/* MKI-16B: local AI status dot + panel opener */}
            <button type="button" data-section="ai-indicator" onClick={() => setAiPanelOpen(true)}
              className="flex items-center gap-2 rounded-2xl bg-slate-900/70 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-800">
              <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${aiHealth?.status === 'online' ? 'bg-emerald-400' : aiHealth?.status === 'offline' ? 'bg-rose-400' : aiHealth ? 'bg-amber-400' : 'bg-slate-500'}`} />
              الذكاء المحلي{aiHealth ? ` · ${AI_STATUS_AR[aiHealth.status].label}` : ''}
            </button>
            <GhostButton label="السياسات والحدود" onClick={() => setPoliciesOpen(true)} />
            <GhostButton label="معرفة الأجهزة" tone="cyan" onClick={() => { setDevice360Open(false); setDevicesOpen((v) => !v); }} />
            <GhostButton label="معرفة الجهاز 360" tone="cyan" onClick={() => { setDevicesOpen(false); setDevice360Open((v) => !v); }} />
          </div>
        </div>

        {/* ONE light space switcher — the only navigation (five spaces, nothing else) */}
        {!devicesOpen && !device360Open ? (
          <nav data-section="space-switcher" aria-label="مساحات التشغيل" className="flex flex-wrap gap-1.5">
            {COCKPIT_SPACES.map((s) => (
              <button key={s.key} type="button" onClick={() => navigate(s.key)} aria-current={space === s.key ? 'page' : undefined}
                className={`rounded-2xl px-5 py-2.5 text-sm font-black transition ${
                  space === s.key ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-cyan-700/70' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}>
                {s.label}
              </button>
            ))}
          </nav>
        ) : null}

        {/* exactly ONE surface mounted at a time */}
        <main data-section="active-space" className="min-w-0">
          {devicesOpen ? (
            <DeviceKnowledgePage />
          ) : device360Open ? (
            <DeviceKnowledge360Panel />
          ) : (
            <>
              {space === 'cockpit' ? <MobileKnowledgeCockpit ops={ops} opsError={opsError} opsBusy={refreshOps.isPending} onRefresh={() => refreshOps.mutate()} flow={flow} pendingDecisions={pendingDecisions} onOpenInbox={() => setInboxOpen(true)} onNavigate={navigate} onOpenProcessing={openProcessing} /> : null}
              {space === 'queue' ? <MobileKnowledgeWorkQueue ops={ops} opsBusy={refreshOps.isPending} onRefresh={() => refreshOps.mutate()} flow={flow} onOpenProcessing={openProcessing} onOpenInbox={() => setInboxOpen(true)} /> : null}
              {space === 'processing' ? (
                <div className="space-y-3">
                  {/* MKI-16B: light mode switch inside the processing space (supplier files / extraction review) */}
                  <div data-section="processing-mode-switch" className="inline-flex flex-wrap rounded-2xl bg-slate-950/70 p-1 ring-1 ring-slate-800">
                    <button type="button" onClick={() => { setExtractionDocId(null); setGovMode(false); }}
                      className={`rounded-xl px-5 py-2 text-sm font-black ${extractionDocId == null ? 'bg-emerald-950/80 text-emerald-100' : 'text-slate-400 hover:text-slate-200'}`}>معالجة ملف مورد</button>
                    <button type="button" disabled={extractionDocId == null} onClick={() => setGovMode(false)}
                      className={`rounded-xl px-5 py-2 text-sm font-black ${extractionDocId != null && !govMode ? 'bg-violet-950/80 text-violet-100' : 'cursor-default text-slate-600'}`}>مراجعة الاستخراج</button>
                    <button type="button" disabled={extractionDocId == null} onClick={() => setGovMode(true)}
                      className={`rounded-xl px-5 py-2 text-sm font-black ${extractionDocId != null && govMode ? 'bg-emerald-950/80 text-emerald-100' : 'cursor-default text-slate-600'}`}>حوكمة الادعاءات</button>
                  </div>
                  {extractionDocId != null && govMode ? (
                    <ClaimGovernanceWorkspace documentId={extractionDocId} onBack={() => setGovMode(false)} />
                  ) : extractionDocId != null ? (
                    <ExtractionReviewWorkspace documentId={extractionDocId} aiHealth={aiHealth} selectedModel={extractionModel}
                      onOpenAiPanel={() => setAiPanelOpen(true)} onBack={() => setExtractionDocId(null)} />
                  ) : (
                    <SupplierProcessingWorkspace flow={flow} patchFlow={patchFlow} step={step} setStep={setStep} onNavigate={navigate} />
                  )}
                </div>
              ) : null}
              {space === 'partners' ? <SupplierPartnersSpace ops={ops} opsBusy={refreshOps.isPending} onRefresh={() => refreshOps.mutate()} flow={flow} onOpenProcessing={openProcessing} onOpenExtraction={openExtractionReview} /> : null}
              {space === 'insight' ? <MobileKnowledgeQualityObservatory ops={ops} opsBusy={refreshOps.isPending} onRefresh={() => refreshOps.mutate()} flow={flow} /> : null}
            </>
          )}
        </main>
      </div>

      {/* Decision Inbox — a separate surface in a drawer, openable from anywhere */}
      <SupplierDecisionInbox
        open={inboxOpen}
        onClose={() => setInboxOpen(false)}
        flow={flow}
        ops={ops}
        dismissed={dismissed}
        deferred={deferred}
        onDismiss={(id) => setDismissed((s) => new Set(s).add(id))}
        onDefer={(id) => setDeferred((s) => new Set(s).add(id))}
        onOpenProcessing={(atStep) => { setInboxOpen(false); openProcessing(atStep); }}
        onNavigate={(s) => { setInboxOpen(false); navigate(s); }}
      />

      {/* MKI-16B: local AI health + model policy panel */}
      <LocalAiPanel open={aiPanelOpen} onClose={() => setAiPanelOpen(false)} health={aiHealth} onHealth={setAiHealth}
        selectedModel={extractionModel} onSelectModel={setExtractionModel} />

      {/* read-only policies drawer (previously a settings page) */}
      <DetailsDrawer open={policiesOpen} title="السياسات والحدود (عرض فقط)" onClose={() => setPoliciesOpen(false)}>
        <div className="space-y-3 text-sm leading-7 text-slate-200">
          {([
            ['حد الملفات النصية (CSV/JSON/TXT/HTML)', fmtBytes(INTAKE_MAX_TEXT)],
            ['حد ملفات XLSX بعد الترميز', fmtBytes(INTAKE_MAX_BASE64)],
            ['حد الصفوف / الأعمدة المحلّلة', '5000 صف · 100 عمود'],
            ['صلاحية المعاينة', '15 دقيقة — بعدها يلزم إنشاء معاينة جديدة'],
            ['احتفاظ مستندات المعرفة الخام', '30 يومًا قبل أهلية التعليم بقابلية التنظيف؛ لا حذف فعلي في هذه المرحلة، والمستند ذو التبعيات لا يُنظف أبدًا'],
            ['مصادر المعرفة الموثوقة', 'لا تُحذف أبدًا — إيقاف/تفعيل فقط، وهويتها المطبّعة تمنع التكرار'],
            ['السعر / التكلفة / الكمية / المخزون', 'تُستبعد دائمًا ولا تدخل قاعدة المعرفة'],
            ['كود المورد (SKU)', 'مرجع خارجي فقط — ليس معرّف منتج'],
            ['ادعاءات التوافق', 'استشارية فقط — الاعتماد النهائي في استوديو التوافق'],
            ['قواعد القبول', 'معاينة أولًا · معادلة مطابقة متوازنة · تأكيد بشري · هوية المعتمِد من الجلسة · الحفظ عبر مستورد MKI-9D فقط'],
          ] as const).map(([k, v]) => (
            <div key={k} className="border-b border-slate-800/70 pb-2.5 last:border-b-0">
              <div className="text-xs text-slate-500">{k}</div>
              <div className="mt-0.5 font-bold">{v}</div>
            </div>
          ))}
          <div className="text-xs text-slate-500">تعديل هذه القيم يتطلب مسار حوكمة في الخادم وغير متاح من الواجهة.</div>
        </div>
      </DetailsDrawer>
    </ModuleShell>
  );
}
