import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell } from '../common/ModuleShell';
import { useAuth } from '@ui/auth/AuthContext';
import type { DevAssistantDiscoveryResult, DevAssistantOverview, DevAssistantResult, DeveloperAssistantConfig } from '@shared/types/ipc';

type SettingRow = { key: string; value: unknown; updatedAt: string };
type TaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration';

type DevConfig = DeveloperAssistantConfig;
type DevResult = DevAssistantResult;
type DiscoveryResult = DevAssistantDiscoveryResult;

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

const DEFAULT_CONFIG: DevConfig = {
  enabled: false,
  model: 'gpt-4o-mini',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1/chat/completions',
  projectRoot: '',
  maxFiles: 4,
  maxFileChars: 16000,
  requestTimeoutMs: 120000,
  safeMode: true,
  includeProjectTree: false,
  maxDiscoveryCandidates: 10
};

function mergeUniquePaths(...groups: string[][]) {
  return Array.from(new Set(groups.flat().map((item) => String(item || '').trim()).filter(Boolean)));
}

function clipToLimit(files: string[], limit: number) {
  return mergeUniquePaths(files).slice(0, Math.max(1, limit));
}


function formatStructuredItem(item: unknown) {
  if (typeof item === 'string') return item;
  if (typeof item === 'number' || typeof item === 'boolean') return String(item);
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;
    const parts = [record.title, record.summary, record.detail, record.description, record.message, record.reason]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    if (parts.length) return Array.from(new Set(parts)).join(' — ');
    try {
      return JSON.stringify(item, null, 2);
    } catch {
      return 'بيانات غير قابلة للعرض';
    }
  }
  return 'بيانات غير قابلة للعرض';
}

function renderList(title: string, items: unknown[], emptyText: string) {
  const normalized = (items || []).map((item) => formatStructuredItem(item)).filter(Boolean);
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <h4 className="mb-2 font-bold">{title}</h4>
      {normalized.length ? (
        <ul className="list-disc space-y-2 pr-5 text-sm text-slate-300">
          {normalized.map((item, index) => <li key={`${title}-${index}`}>{item}</li>)}
        </ul>
      ) : (
        <div className="text-sm text-slate-500">{emptyText}</div>
      )}
    </div>
  );
}

export function DevAssistantPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const isAdmin = Boolean(session?.user?.roleIds?.includes('role-admin'));
  const [taskType, setTaskType] = useState<TaskType>('audit');
  const [prompt, setPrompt] = useState('اعمل audit عملي للملفات المختارة فقط، واستخرج الفجوات المثبتة ثم اقترح phase واحدة وpatch محدود وآمن.');
  const [errorText, setErrorText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [status, setStatus] = useState<{ tone: 'success' | 'error' | 'warning' | 'neutral'; text: string } | null>(null);
  const [config, setConfig] = useState<DevConfig>(DEFAULT_CONFIG);

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: async () => ensureOk<SettingRow[]>(await window.daman.listSettings()),
    enabled: isAdmin
  });

  const overviewQuery = useQuery({
    queryKey: ['dev-assistant-overview'],
    queryFn: async () => ensureOk<DevAssistantOverview>(await window.daman.getDeveloperAssistantOverview()),
    enabled: isAdmin
  });

  const storedConfig = useMemo(() => {
    const rows = settingsQuery.data ?? [];
    const map = new Map(rows.map((row) => [row.key, row.value]));
    return { ...DEFAULT_CONFIG, ...(map.get('developer.assistant') as Partial<DevConfig> | undefined) } as DevConfig;
  }, [settingsQuery.data]);

  useEffect(() => {
    setConfig({
      ...DEFAULT_CONFIG,
      ...storedConfig,
      projectRoot: storedConfig.projectRoot || overviewQuery.data?.projectRoot || ''
    });
  }, [storedConfig, overviewQuery.data?.projectRoot]);

  const saveConfig = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({ key: 'developer.assistant', value: config, actorUserId: session?.user?.id })),
    onSuccess: async () => {
      setStatus({ tone: 'success', text: 'تم حفظ إعدادات مساعد التطوير.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-assistant-overview'] })
      ]);
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const pickFiles = useMutation({
    mutationFn: async () => ensureOk<{ canceled: boolean; files: string[] }>(await window.daman.pickDeveloperAssistantFiles(config.projectRoot)),
    onSuccess: (payload) => {
      if (payload.canceled) return;
      const incomingFiles = payload.files || [];
      setSelectedFiles((prev) => {
        const merged = clipToLimit([...prev, ...incomingFiles], config.maxFiles);
        if (prev.length + incomingFiles.length > config.maxFiles) {
          setStatus({ tone: 'warning', text: `تم الاحتفاظ بأول ${config.maxFiles} ملف فقط لأن هذا هو حد القراءة العميقة الحالي.` });
        } else {
          setStatus({ tone: 'success', text: `تمت إضافة ${incomingFiles.length} ملف. إجمالي ملفات السياق الآن ${merged.length}.` });
        }
        return merged;
      });
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const discoverFiles = useMutation({
    mutationFn: async () => ensureOk<DiscoveryResult>(await window.daman.discoverDeveloperAssistantFiles({
      taskType,
      prompt,
      selectedFiles,
      overrideConfig: config
    })),
    onSuccess: (payload) => {
      setStatus({ tone: 'success', text: payload.summary });
    },
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  const runTask = useMutation({
    mutationFn: async () => ensureOk<DevResult>(await window.daman.runDeveloperAssistantTask({
      taskType,
      prompt,
      errorText,
      selectedFiles,
      includeProjectTree: config.includeProjectTree,
      overrideConfig: config
    })),
    onSuccess: () => setStatus({ tone: 'success', text: 'تم تنفيذ المهمة وإرجاع اقتراح منظم.' }),
    onError: (error) => setStatus({ tone: 'error', text: (error as Error).message })
  });

  if (!isAdmin) {
    return (
      <ModuleShell title="Developer Assistant" subtitle="هذه الوحدة محجوزة للإدارة فقط لأنها تقرأ سورس النظام وتتصل بواجهة AI خارجية.">
        <AlertPanel tone="warning">حسابك ليس إداريًا. افتحها بحساب admin فقط.</AlertPanel>
      </ModuleShell>
    );
  }

  const result = runTask.data;
  const discovery = discoverFiles.data;

  const applyRecommendedSelection = () => {
    if (!discovery?.recommendedSelection?.length) {
      setStatus({ tone: 'warning', text: 'لا يوجد ترشيح جاهز للاعتماد. شغّل الاكتشاف الذكي أولًا.' });
      return;
    }
    setSelectedFiles(clipToLimit(discovery.recommendedSelection, config.maxFiles));
    setStatus({ tone: 'success', text: `تم اعتماد ${Math.min(discovery.recommendedSelection.length, config.maxFiles)} ملف/ملفات كأفضل سياق للتحليل.` });
  };

  const addCandidateToSelection = (filePath: string) => {
    setSelectedFiles((prev) => {
      const merged = clipToLimit([...prev, filePath], config.maxFiles);
      if (merged.length === prev.length) {
        setStatus({ tone: 'warning', text: `لا يمكن إضافة أكثر من ${config.maxFiles} ملفات للقراءة العميقة. اعتمد الترشيح أو احذف بعض الملفات أولًا.` });
        return prev;
      }
      setStatus({ tone: 'success', text: `تمت إضافة ${filePath} إلى ملفات السياق.` });
      return merged;
    });
  };

  const removeSelectedFile = (filePath: string) => {
    setSelectedFiles((prev) => prev.filter((item) => item !== filePath));
  };

  const clearSelectedFiles = () => {
    setSelectedFiles([]);
    discoverFiles.reset();
    runTask.reset();
    setStatus({ tone: 'neutral', text: 'تم مسح ملفات السياق والنتائج السابقة.' });
  };

  return (
    <ModuleShell title="مساعد التطوير" subtitle="مساعد تطوير محدود وآمن: يقرأ ملفات مختارة فقط، ويقترح patch منظم بالعربية، ولا يطبق أي تعديل تلقائيًا.">
      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-5 xl:grid-cols-[460px_1fr]">
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">إعدادات التشغيل</h3>
            <div className="grid gap-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.enabled} onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))} /> تفعيل الوحدة</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.safeMode} onChange={(e) => setConfig((prev) => ({ ...prev, safeMode: e.target.checked }))} /> تفعيل الوضع الآمن</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.includeProjectTree} onChange={(e) => setConfig((prev) => ({ ...prev, includeProjectTree: e.target.checked }))} /> تضمين شجرة المشروع (أبطأ)</label>
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.model} onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))} placeholder="اسم الموديل" />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.baseUrl} onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))} placeholder="رابط واجهة OpenAI" />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="password" value={config.apiKey} onChange={(e) => setConfig((prev) => ({ ...prev, apiKey: e.target.value }))} placeholder="OpenAI API Key" />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.projectRoot} onChange={(e) => setConfig((prev) => ({ ...prev, projectRoot: e.target.value }))} placeholder="مسار المشروع" />
              <div className="grid grid-cols-2 gap-2">
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={config.requestTimeoutMs} onChange={(e) => setConfig((prev) => ({ ...prev, requestTimeoutMs: Number(e.target.value || 10000) }))} placeholder="مهلة الطلب" />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={config.maxFileChars} onChange={(e) => setConfig((prev) => ({ ...prev, maxFileChars: Number(e.target.value || 2000) }))} placeholder="حد أحرف الملف" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={config.maxFiles} onChange={(e) => setConfig((prev) => ({ ...prev, maxFiles: Number(e.target.value || 1) }))} placeholder="حد القراءة العميقة" />
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={config.maxDiscoveryCandidates} onChange={(e) => setConfig((prev) => ({ ...prev, maxDiscoveryCandidates: Number(e.target.value || 4) }))} placeholder="حد الترشيحات" />
              </div>
              <button onClick={() => saveConfig.mutate()} disabled={saveConfig.isPending} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">حفظ الإعدادات</button>
            </div>
            <div className="mt-3 text-xs text-slate-400">
              دليل التنفيذ الداخلي موجود في <code>docs/DEVELOPER_ASSISTANT_AR.md</code>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">المهمة</h3>
            <div className="grid gap-3">
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={taskType} onChange={(e) => setTaskType(e.target.value as TaskType)}>
                <option value="audit">تدقيق تقني</option>
                <option value="bug_fix">تحليل خطأ / إصلاح عطل</option>
                <option value="patch_proposal">اقتراح Patch</option>
                <option value="migration">اقتراح Migration</option>
              </select>
              <textarea className="min-h-[140px] rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="اكتب المهمة باللغة العربية بشكل مباشر وواضح." />
              <textarea className="min-h-[90px] rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3" value={errorText} onChange={(e) => setErrorText(e.target.value)} placeholder="stack trace أو error log (اختياري)" />
              <div className="flex flex-wrap gap-2">
                <button onClick={() => pickFiles.mutate()} disabled={pickFiles.isPending} className="rounded-xl border border-slate-700 px-4 py-2 font-bold">اختيار ملفات يدويًا</button>
                <button onClick={() => discoverFiles.mutate()} disabled={discoverFiles.isPending || (!prompt.trim() && !selectedFiles.length)} className="rounded-xl border border-cyan-700 px-4 py-2 font-bold text-cyan-200 disabled:opacity-50">اقتراح ملفات مرتبطة</button>
                <button onClick={() => setSelectedFiles([])} className="rounded-xl border border-slate-700 px-4 py-2">تفريغ الملفات</button>
                <button onClick={() => runTask.mutate()} disabled={runTask.isPending || !selectedFiles.length} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">تشغيل المهمة</button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold">ملفات السياق الحالية</h3>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">{selectedFiles.length}/{config.maxFiles} ملف للقراءة العميقة</span>
                <button onClick={clearSelectedFiles} disabled={!selectedFiles.length && !result && !discovery} className="rounded-lg border border-slate-700 px-2 py-1 text-xs text-slate-200 disabled:opacity-50">مسح الكل</button>
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-dashed border-slate-700 p-3 text-sm text-slate-300">
              {selectedFiles.length ? selectedFiles.map((file) => (
                <div key={file} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
                  <span className="truncate">{file}</span>
                  <button onClick={() => removeSelectedFile(file)} className="rounded-lg border border-red-800 px-2 py-1 text-xs text-red-300">حذف</button>
                </div>
              )) : 'لم يتم اختيار ملفات بعد.'}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">حدود العمل</h3>
            <ul className="list-disc space-y-2 pr-5 text-sm text-slate-300">
              <li>القراءة العميقة محصورة في ملفات root المحددة وداخل app / docs / scripts فقط.</li>
              <li>الاكتشاف الذكي يفهرس الملفات ويقترح المرشحين، لكنه لا يقرأ كل المشروع دفعة واحدة.</li>
              <li>لا يوجد auto-apply على الملفات ولا تنفيذ migrations تلقائيًا.</li>
              <li>الوحدة مخصصة للإدارة فقط لأن مفتاح API وسورس النظام حساسان.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">ملخص المشروع الحالي</h3>
            {overviewQuery.isLoading ? <AlertPanel>جارٍ قراءة المشروع...</AlertPanel> : null}
            {overviewQuery.error ? <AlertPanel tone="error">{(overviewQuery.error as Error).message}</AlertPanel> : null}
            {overviewQuery.data ? (
              <div className="grid gap-3 text-sm text-slate-300 md:grid-cols-2">
                <div><span className="text-slate-500">الجذر:</span> {overviewQuery.data.projectRoot}</div>
                <div><span className="text-slate-500">الحزمة:</span> {overviewQuery.data.packageName}</div>
                <div className="md:col-span-2"><span className="text-slate-500">Scripts:</span> {(overviewQuery.data.scripts || []).join('، ')}</div>
                <div className="md:col-span-2"><span className="text-slate-500">Migrations:</span> {(overviewQuery.data.migrationFiles || []).join('، ')}</div>
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-bold">الاكتشاف الذكي للملفات</h3>
              <div className="flex gap-2">
                <button onClick={applyRecommendedSelection} disabled={!discovery?.recommendedSelection?.length} className="rounded-xl border border-emerald-700 px-4 py-2 text-sm font-bold text-emerald-200 disabled:opacity-50">اعتماد الترشيح</button>
              </div>
            </div>
            {!discovery ? <AlertPanel>اكتب المهمة، ثم اضغط «اقتراح ملفات مرتبطة» ليبحث النظام عن أفضل الملفات المرشحة.</AlertPanel> : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">
                  <div>{discovery.summary}</div>
                  <div className="mt-2 text-xs text-slate-400">الكلمات المفهومة: {(discovery.normalizedTerms || []).join('، ') || 'لا يوجد'}</div>
                  <div className="mt-1 text-xs text-slate-400">أفضل ترشيح تلقائي: {(discovery.recommendedSelection || []).join('، ') || 'لا يوجد'}</div>
                  <div className="mt-1 text-xs text-slate-500">الأنماط المستبعدة افتراضيًا: {(discovery.excludedPatterns || []).join('، ') || 'لا يوجد'}</div>
                </div>
                <div className="space-y-3">
                  {(discovery.candidates || []).map((candidate) => (
                    <div key={candidate.path} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-100">{candidate.path}</div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="rounded-full border border-cyan-800 px-2 py-1 text-cyan-200">score: {candidate.score}</span>
                          {candidate.alreadySelected ? <span className="rounded-full border border-emerald-800 px-2 py-1 text-emerald-200">محدد حاليًا</span> : null}
                          {!candidate.alreadySelected ? <button onClick={() => addCandidateToSelection(candidate.path)} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">إضافة</button> : null}
                        </div>
                      </div>
                      {candidate.preview ? <div className="mb-2 text-xs text-slate-400">{candidate.preview}</div> : null}
                      <div className="text-xs text-slate-300">الأسباب: {candidate.reasons.join('، ')}</div>
                      <div className="mt-1 text-xs text-slate-500">الكلمات المطابقة: {candidate.matchedTerms.join('، ') || 'لا يوجد'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {result ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h3 className="mb-2 text-lg font-bold">الملخص</h3>
                <p className="text-sm text-slate-300">{result.summary}</p>
                <div className="mt-3 text-xs text-slate-500">model: {result.meta.usedModel} | safeMode: {result.meta.usedSafeMode ? 'on' : 'off'} | files: {result.meta.selectedFiles.length}</div>
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                {renderList('الحالة الحالية', result.currentState, 'لا توجد نقاط حالة حالية.')}
                {renderList('الفجوات', result.gaps, 'لا توجد فجوات معروضة.')}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h4 className="mb-2 font-bold">المرحلة المختارة</h4>
                <div className="text-sm text-slate-300">{result.selectedPhase}</div>
                <div className="mt-3 text-sm text-slate-400">الملفات المتأثرة: {result.filesToUpdate.join('، ') || 'لا يوجد'}</div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h4 className="mb-3 font-bold">التنفيذ المقترح</h4>
                <div className="space-y-4">
                  {result.implementation.map((item, index) => (
                    <div key={`${item.path}-${index}`} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                      <div className="mb-2 text-sm text-emerald-300">{item.action.toUpperCase()} — {item.path || 'note'}</div>
                      <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap text-xs text-slate-200">{item.content}</pre>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                {renderList('التحقق', result.verificationSteps, 'لا توجد خطوات تحقق.')}
                {renderList('المخاطر', result.risks, 'لا توجد مخاطر مذكورة.')}
              </div>
            </div>
          ) : <AlertPanel>استخدم «اقتراح ملفات مرتبطة» أولًا، ثم اعتمد الترشيح أو اختر ملفات يدويًا، وبعدها شغّل المهمة.</AlertPanel>}
        </div>
      </div>
    </ModuleShell>
  );
}
