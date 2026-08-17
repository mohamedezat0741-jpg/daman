import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

// Phase MKI-10B_FULL: Source Acquisition Inbox. Collapsed by default; strictly click-gated (never runs a bridge on
// mount / in a useEffect). It ONLY calls mobileKnowledge* source-acquisition bridges. It creates no products,
// mutates no stock/price, runs no network/scrape, copies no remote images. Analyze is a read-only preview; approve is
// disabled until a session exists, a route is chosen, and an explicit confirmation is checked, and always sends
// approve:true. Compatibility candidates are never governed approvals.

const daman = () => (window as unknown as { daman: Record<string, (input: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>> }).daman;
function ensureOk<T>(result: { ok: boolean; data?: unknown; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

type RouteType = 'accessory_facts' | 'mobile_profile_facts' | 'compatibility_studio_review' | 'reject' | 'needs_review_only';
interface AccessoryReqCandidate { deviceLabel: string; accessoryType: string; requirementKey: string; requirementValue: string; knowledgeStatus: string; confidenceScore: number; mappingReason: string; mobileDeviceProfileId: string | null }
interface CompatCandidate { deviceLabel: string; factType: string; factValue: string; compatibilityScope: string; knowledgeStatus: string; mappingReason: string }
interface SimpleCandidate { deviceLabel: string; detail: string; knowledgeStatus: string; mappingReason: string }
interface Preview {
  detectedType: string; detectedColumns: string[]; rowCount: number;
  deviceProfileCandidates: SimpleCandidate[]; accessoryRequirementCandidates: AccessoryReqCandidate[];
  boxContentCandidates: SimpleCandidate[]; fitmentDimensionCandidates: SimpleCandidate[];
  compatibilityFactCandidates: CompatCandidate[]; unknownColumns: string[]; outOfScopeColumns: string[];
  conflicts: string[]; safetyWarnings: string[]; proposedRoutes: RouteType[];
}
interface AnalyzeResult { sessionId: string; expiresAt: string; preview: Preview }
interface ApproveResult { route: RouteType; persisted: boolean; message: string }

const TRUST_KINDS = ['imported_user_file', 'supplier_verified', 'official_verified', 'technician_verified', 'saved_html_extracted'];
type Tone = 'neutral' | 'error' | 'ok';

export function SourceAcquisitionInbox() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sourceKind, setSourceKind] = useState('imported_user_file');
  const [fileName, setFileName] = useState('paste.csv');
  const [session, setSession] = useState<AnalyzeResult | null>(null);
  const [route, setRoute] = useState<RouteType>('needs_review_only');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [status, setStatus] = useState<{ tone: Tone; message: string } | null>(null);

  const analyzeMutation = useMutation({
    mutationFn: async (): Promise<AnalyzeResult> => {
      if (!text.trim()) throw new Error('الصق محتوى المصدر أولاً (CSV / JSON / TXT / HTML).');
      return ensureOk<AnalyzeResult>(await daman().mobileKnowledgeAnalyzeSourceAcquisition({ sourceKind, fileName, rawText: text }));
    },
    onSuccess: (data) => { setSession(data); setConfirmChecked(false); setRoute(data.preview.proposedRoutes[0] ?? 'needs_review_only'); setStatus({ tone: 'neutral', message: `تحليل: ${data.preview.rowCount} صف، ${data.preview.accessoryRequirementCandidates.length} متطلب مرشح.` }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const approveMutation = useMutation({
    mutationFn: async (): Promise<ApproveResult> => {
      if (!session) throw new Error('لا توجد جلسة تحليل.');
      return ensureOk<ApproveResult>(await daman().mobileKnowledgeApproveSourceAcquisitionRoute({ sessionId: session.sessionId, route, approve: true }));
    },
    onSuccess: (data) => { setStatus({ tone: 'ok', message: `${data.message}${data.persisted ? '' : ' (لم تتم كتابة بيانات)'}` }); if (data.persisted) { setSession(null); setConfirmChecked(false); } },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const rejectMutation = useMutation({
    mutationFn: async (): Promise<{ rejected: boolean }> => {
      if (!session) throw new Error('لا توجد جلسة.');
      return ensureOk<{ rejected: boolean }>(await daman().mobileKnowledgeRejectSourceAcquisitionSession({ sessionId: session.sessionId }));
    },
    onSuccess: () => { setSession(null); setConfirmChecked(false); setStatus({ tone: 'neutral', message: 'تم رفض الجلسة؛ لم تتم كتابة أي بيانات.' }); },
    onError: (error) => setStatus({ tone: 'error', message: (error as Error).message }),
  });

  const preview = session?.preview ?? null;
  const approveDisabled = !session || !confirmChecked || approveMutation.isPending;
  const copyPreview = () => { if (session) void navigator.clipboard?.writeText(JSON.stringify(session.preview, null, 2)); };

  return (
    <section data-section="source-acquisition-inbox" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-start">
        <span className="text-sm font-black text-slate-100">Source Acquisition Inbox — استقبال مصادر الموردين</span>
        <span className="text-xs text-slate-400">{open ? '▲ إخفاء' : '▼ عرض'}</span>
      </button>

      {open ? (
        <div className="mt-4 space-y-3">
          <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">
            قراءة فقط للمعاينة. This does not create products. لا يعدّل مخزونًا أو سعرًا، ولا يرسل واتساب/حملات. مرشحات التوافق ليست اعتماد توافق نهائي — استوديو التوافق هو المرجع.
          </div>

          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="الصق CSV أو JSON أو TXT أو HTML محفوظ هنا…"
            className="w-full rounded-lg border border-slate-700 bg-slate-950/60 p-2 font-mono text-[11px] text-slate-200" />

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[10px] text-slate-400">نوع المصدر
              <select value={sourceKind} onChange={(e) => setSourceKind(e.target.value)} className="ms-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200">
                {TRUST_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <input value={fileName} onChange={(e) => setFileName(e.target.value)} placeholder="fileName.csv" className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200" />
            <button type="button" onClick={() => analyzeMutation.mutate()} disabled={analyzeMutation.isPending || !text.trim()}
              className="rounded-lg border border-cyan-700 bg-cyan-900/30 px-3 py-1 text-[11px] font-bold text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">
              {analyzeMutation.isPending ? '…' : 'Analyze / تحليل'}
            </button>
            {session ? (
              <>
                <button type="button" onClick={() => rejectMutation.mutate()} disabled={rejectMutation.isPending}
                  className="rounded-lg border border-rose-800 bg-rose-950/30 px-3 py-1 text-[11px] text-rose-200 hover:bg-rose-950/50 disabled:opacity-50">Reject session / رفض</button>
                <button type="button" onClick={copyPreview} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] text-slate-200 hover:bg-slate-800">Copy preview JSON</button>
              </>
            ) : null}
          </div>

          {status ? (
            <div className={`rounded-lg border p-2 text-[11px] ${status.tone === 'error' ? 'border-rose-800/60 bg-rose-950/20 text-rose-200' : status.tone === 'ok' ? 'border-emerald-800/60 bg-emerald-950/20 text-emerald-200' : 'border-slate-700 bg-slate-950/40 text-slate-300'}`}>{status.message}</div>
          ) : null}

          {preview ? (
            <div className="space-y-2 text-[11px] text-slate-300">
              <div className="flex flex-wrap gap-1">
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">النوع: {preview.detectedType}</span>
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">صفوف: {preview.rowCount}</span>
                <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">أعمدة: {preview.detectedColumns.length}</span>
              </div>

              {preview.outOfScopeColumns.length ? (
                <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">
                  أعمدة خارج النطاق (سعر/مخزون/فاتورة — لن تُحفظ): {preview.outOfScopeColumns.join('، ')}
                </div>
              ) : null}
              {preview.unknownColumns.length ? (
                <div className="text-[10px] text-slate-500">أعمدة غير معروفة: {preview.unknownColumns.join('، ')}</div>
              ) : null}

              {preview.accessoryRequirementCandidates.length ? (
                <div>
                  <div className="font-black text-slate-200">متطلبات إكسسوارات مرشحة · {preview.accessoryRequirementCandidates.length}</div>
                  <div className="mt-1 grid gap-1 md:grid-cols-2">
                    {preview.accessoryRequirementCandidates.map((c, i) => (
                      <div key={`ar-${i}`} className="rounded-lg border border-slate-800 bg-slate-950/40 p-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded-full border border-violet-700 bg-violet-900/40 px-2 py-0.5 text-[10px] text-violet-100">{c.accessoryType}</span>
                          <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px]">{c.requirementKey}={c.requirementValue}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] ${c.knowledgeStatus === 'verified' ? 'border-emerald-700 bg-emerald-900/40 text-emerald-100' : 'border-amber-700 bg-amber-900/40 text-amber-100'}`}>{c.knowledgeStatus === 'verified' ? 'موثّق' : 'يحتاج مراجعة'}</span>
                          {c.mobileDeviceProfileId ? null : <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px] text-slate-400">جهاز غير محلول</span>}
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400">{c.deviceLabel} — {c.mappingReason}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {preview.compatibilityFactCandidates.length ? (
                <div>
                  <div className="font-black text-slate-200">مرشحات توافق (ليست اعتمادًا) · {preview.compatibilityFactCandidates.length}</div>
                  <div className="mt-1 rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">مرشح يحتاج مراجعة عبر استوديو التوافق — ليست اعتماد توافق نهائي.</div>
                  {preview.compatibilityFactCandidates.map((c, i) => (
                    <div key={`cf-${i}`} className="mt-1 rounded-lg border border-slate-800 bg-slate-950/40 p-2 text-[10px] text-slate-300">{c.deviceLabel}: {c.factType} — {c.factValue} <span className="text-slate-500">({c.compatibilityScope})</span></div>
                  ))}
                </div>
              ) : null}

              {preview.deviceProfileCandidates.length ? (
                <div className="text-[10px] text-slate-500">أجهزة: {preview.deviceProfileCandidates.map((d) => `${d.deviceLabel} (${d.knowledgeStatus})`).join('، ')}</div>
              ) : null}

              {preview.conflicts.length ? (
                <div className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-2 text-[10px] text-rose-200">تعارضات: {preview.conflicts.join('، ')}</div>
              ) : null}

              <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                <div className="text-[11px] font-black text-slate-200">التوجيه والموافقة</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <label className="text-[10px] text-slate-400">المسار
                    <select value={route} onChange={(e) => { setRoute(e.target.value as RouteType); setConfirmChecked(false); }} className="ms-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200">
                      {preview.proposedRoutes.map((r) => <option key={r} value={r}>{r}</option>)}
                      <option value="needs_review_only">needs_review_only</option>
                      <option value="reject">reject</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-slate-300">
                    <input type="checkbox" checked={confirmChecked} onChange={(e) => setConfirmChecked(e.target.checked)} />
                    أؤكد التوجيه — الحفظ يمر عبر مستورد MKI-9D فقط
                  </label>
                  <button type="button" onClick={() => approveMutation.mutate()} disabled={approveDisabled}
                    className="rounded-lg border border-emerald-700 bg-emerald-900/30 px-3 py-1 text-[11px] font-bold text-emerald-100 hover:bg-emerald-900/50 disabled:opacity-50">
                    {approveMutation.isPending ? '…' : 'Approve route / اعتماد المسار'}
                  </button>
                </div>
                <div className="mt-1 text-[10px] text-slate-500">لا يوجد إنشاء منتجات، ولا مخزون/سعر، ولا اعتماد توافق تلقائي. مسار accessory_facts فقط يكتب عبر مستورد الحقائق المعتمد.</div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
