import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell } from '../common/ModuleShell';
import { useAuth } from '@ui/auth/AuthContext';
import type { DevAssistantBuildTarget, DevAssistantDiscoveryDomain, DevAssistantDiscoveryResult, DevAssistantOverview, DevAssistantResult, DevAssistantRootStatus, DevAssistantToolAvailability, DevAssistantValidationStatus, DeveloperAssistantConfig } from '@shared/types/ipc';
import { SystemStatus } from './components/SystemStatus';
import { ExecutionModeBadge } from './components/ExecutionModeBadge';
import { ToolAvailability } from './components/ToolAvailability';
import { ContextSummary } from './components/ContextSummary';
import { AuditSummary } from './components/AuditSummary';
import { ResultHistory } from './components/ResultHistory';
import { SmokeChecklist } from './components/SmokeChecklist';
import { WorkspaceReports } from './components/WorkspaceReports';
import { ReadinessDashboard } from './components/ReadinessDashboard';
import { UsageGuide } from './components/UsageGuide';
import { GroupLabel } from './components/Section';
import { DEV_TOOL_GROUPS } from './dev-tools.catalog';
import type { DevHistoryItem } from './dev-history.types';

type SettingRow = { key: string; value: unknown; updatedAt: string };
type TaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration' | 'refactor' | 'validation';
type DevAssistantUiMode = 'auto' | 'audit' | 'proposal' | 'implementation';

type DevConfig = DeveloperAssistantConfig;
type DevResult = DevAssistantResult;
type DiscoveryResult = DevAssistantDiscoveryResult;
type RootStatus = DevAssistantRootStatus;
type ValidationStatus = DevAssistantValidationStatus;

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
  maxDiscoveryCandidates: 10,
  forceExactFilesOnly: false
};

function mergeUniquePaths(...groups: string[][]) {
  return Array.from(new Set(groups.flat().map((item) => String(item || '').trim()).filter(Boolean)));
}

function clipToLimit(files: string[], limit: number) {
  return mergeUniquePaths(files).slice(0, Math.max(1, limit));
}

function inferUiMode(taskType: TaskType, prompt: string): Exclude<DevAssistantUiMode, 'auto'> {
  const text = `${taskType} ${prompt}`.toLowerCase();
  if (text.includes('audit') || text.includes('فحص فقط') || text.includes('فحص') || text.includes('تدقيق') || text.includes('report only') || text.includes('no patch') || text.includes('no changes')) return 'audit';
  if (text.includes('implementation') || text.includes('implement') || text.includes('apply') || text.includes('نفذ') || text.includes('نفّذ') || text.includes('عدل') || text.includes('عدّل') || text.includes('اكتب الكود')) return 'implementation';
  if (text.includes('proposal') || text.includes('patch proposal') || text.includes('اقترح') || text.includes('اقتراح') || text.includes('patch')) return 'proposal';
  if (taskType === 'audit') return 'audit';
  if (taskType === 'validation') return 'audit';
  if (taskType === 'refactor') return 'proposal';
  if (taskType === 'migration') return 'audit';
  if (taskType === 'bug_fix') return 'implementation';
  return 'proposal';
}

function modeLabel(mode: DevAssistantUiMode, taskType: TaskType, prompt: string) {
  const resolved = mode === 'auto' ? inferUiMode(taskType, prompt) : mode;
  return resolved === 'audit' ? 'تدقيق فقط' : resolved === 'proposal' ? 'اقتراح تعديل' : 'تنفيذ مقترح';
}

function scopeLabel(scope?: string) {
  if (scope === 'exact_files') return 'ملفات محددة فقط';
  if (scope === 'mixed') return 'نطاق مختلط';
  return 'اكتشاف ذكي';
}

function modeValueLabel(mode?: string) {
  if (mode === 'audit') return 'تدقيق فقط';
  if (mode === 'proposal') return 'اقتراح تعديل';
  if (mode === 'implementation') return 'تنفيذ مقترح';
  return 'تلقائي';
}

function buildTargetLabel(target: DevAssistantBuildTarget) {
  if (target === 'server') return 'الخادم';
  if (target === 'ui') return 'الواجهة';
  return 'Electron';
}

function buildStateLabel(state: string) {
  if (state === 'passed') return 'ناجح';
  if (state === 'failed') return 'فشل';
  return 'لم يعمل بعد';
}

function gitStateLabel(state?: string) {
  if (state === 'clean') return 'نظيف';
  if (state === 'dirty') return 'به تغييرات';
  if (state === 'staged') return 'به تغييرات staged';
  if (state === 'error') return 'تعذر الفحص';
  return 'لم يتم الفحص';
}

function discoveryDomainLabel(domain?: DevAssistantDiscoveryDomain | string) {
  if (domain === 'ui') return 'واجهة المستخدم';
  if (domain === 'server') return 'الخادم والخدمات';
  if (domain === 'electron') return 'Electron';
  if (domain === 'shared') return 'أنواع مشتركة';
  if (domain === 'scripts') return 'سكريبتات';
  if (domain === 'db') return 'قاعدة البيانات';
  if (domain === 'docs') return 'توثيق';
  if (domain === 'root') return 'ملفات الجذر';
  return 'أخرى';
}

function selectionSourceLabel(source?: string) {
  if (source === 'manual_pin') return 'تثبيت يدوي';
  if (source === 'exact_path') return 'مسار مذكور صراحة';
  if (source === 'filename_exact') return 'اسم ملف مطابق';
  if (source === 'smart_discovery') return 'اكتشاف ذكي';
  if (source === 'dependency_clue') return 'إشارة اعتماد';
  if (source === 'keyword_match') return 'تطابق كلمات';
  return source || 'غير محدد';
}

function implementationActionLabel(action?: string) {
  if (action === 'create') return 'إنشاء';
  if (action === 'update') return 'تحديث';
  if (action === 'delete') return 'حذف';
  return 'ملاحظة';
}

function taskCategoryLabel(category?: string) {
  if (category === 'audit') return 'تدقيق';
  if (category === 'bug_fix') return 'تحليل خطأ';
  if (category === 'implementation') return 'تنفيذ مقترح';
  if (category === 'refactor') return 'إعادة هيكلة';
  if (category === 'validation') return 'تحقق';
  if (category === 'dangerous_blocked') return 'محظور أمنيًا';
  return 'غير مصنف';
}

function formatDateTime(value?: string) {
  if (!value) return 'لم يعمل بعد';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ar-EG');
}

function formatStructuredItem(item: unknown) {
  if (typeof item === 'string') return item;
  if (typeof item === 'number' || typeof item === 'boolean') return String(item);
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;
    const parts = [record.title, record.path, record.summary, record.detail, record.description, record.message, record.reason, record.source, record.priority]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    if (parts.length) return Array.from(new Set(parts)).join(' - ');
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
  const { session, hasPermission } = useAuth();
  const isAdmin = Boolean(hasPermission('dev_assistant', 'manage'));
  const [taskType, setTaskType] = useState<TaskType>('audit');
  const [assistantMode, setAssistantMode] = useState<DevAssistantUiMode>('auto');
  const [prompt, setPrompt] = useState('اعمل تدقيقًا عمليًا للملفات المختارة فقط، واستخرج الفجوات المثبتة ثم اقترح مرحلة واحدة وتعديلًا محدودًا وآمنًا.');
  const [errorText, setErrorText] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [status, setStatus] = useState<{ tone: 'success' | 'error' | 'warning' | 'neutral'; text: string } | null>(null);
  const [config, setConfig] = useState<DevConfig>(DEFAULT_CONFIG);
  const [validationStatus, setValidationStatus] = useState<ValidationStatus | null>(null);
  // Phase 3.2: session-local history, populated from existing action callbacks.
  const [history, setHistory] = useState<DevHistoryItem[]>([]);
  const historyIdRef = useRef(0);
  // Stamps id/timestamp and the fixed read-only safety fields, then prepends (bounded to 50).
  // Pure session-local state update — no IPC, no writes, no behavior change to any action.
  const appendHistory = (entry: Omit<DevHistoryItem, 'id' | 'timestamp' | 'riskLevel' | 'approvalRequired' | 'filesChanged'>) => {
    historyIdRef.current += 1;
    const item: DevHistoryItem = {
      id: `h${historyIdRef.current}`,
      timestamp: new Date().toISOString(),
      riskLevel: 'read-only',
      approvalRequired: false,
      filesChanged: false,
      ...entry
    };
    setHistory((prev) => {
      // Drop immediate duplicate noise: identical action/result repeated within 1.5s.
      const last = prev[0];
      if (last && last.kind === item.kind && last.label === item.label && last.summary === item.summary
        && Date.parse(item.timestamp) - Date.parse(last.timestamp) < 1500) {
        return prev;
      }
      return [item, ...prev].slice(0, 50);
    });
  };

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

  const toolAvailabilityQuery = useQuery({
    queryKey: ['dev-assistant-tool-availability'],
    queryFn: async () => ensureOk<DevAssistantToolAvailability>(await window.daman.getDeveloperAssistantToolAvailability({})),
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
      appendHistory({ kind: 'save_config', label: 'حفظ الإعدادات', status: 'info', summary: 'تم حفظ إعدادات مساعد التطوير.' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-assistant-overview'] })
      ]);
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'save_config', label: 'حفظ الإعدادات', status: 'fail', summary: (error as Error).message });
    }
  });

  const redetectRoot = useMutation({
    mutationFn: async () => ensureOk<RootStatus>(await window.daman.redetectDeveloperAssistantRoot(config.projectRoot)),
    onSuccess: (rootStatus) => {
      const nextRoot = String(rootStatus.effectiveRoot || '');
      if (nextRoot) {
        setConfig((prev) => ({ ...prev, projectRoot: nextRoot }));
      }
      setStatus({ tone: 'success', text: `تم اكتشاف جذر المشروع الحالي: ${nextRoot || 'غير متاح'}. احفظ الإعدادات لاعتماده.` });
      setValidationStatus(null);
      appendHistory({ kind: 'root_detect', label: 'إعادة اكتشاف جذر المشروع', status: nextRoot ? 'pass' : 'warning', summary: rootStatus.message || nextRoot || 'تعذر اكتشاف جذر صالح.', output: nextRoot || undefined });
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'root_detect', label: 'إعادة اكتشاف جذر المشروع', status: 'fail', summary: (error as Error).message });
    }
  });

  const refreshGitStatus = useMutation({
    mutationFn: async () => ensureOk<ValidationStatus>(await window.daman.getDeveloperAssistantValidationStatus({ projectRoot: config.projectRoot, includeGitStatus: true })),
    onSuccess: (payload) => {
      setValidationStatus((prev) => ({
        ...payload,
        builds: prev?.builds ?? payload.builds
      }));
      setStatus({ tone: payload.git.state === 'error' ? 'warning' : 'success', text: payload.git.summary });
      appendHistory({ kind: 'git_status', label: 'فحص حالة Git', status: payload.git.state === 'error' ? 'warning' : 'info', command: 'git status', summary: payload.git.summary, output: payload.git.summary });
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'git_status', label: 'فحص حالة Git', status: 'fail', command: 'git status', summary: (error as Error).message });
    }
  });

  const runBuildCheck = useMutation({
    mutationFn: async (target: DevAssistantBuildTarget) => ensureOk<ValidationStatus>(await window.daman.runDeveloperAssistantBuildCheck({ target, projectRoot: config.projectRoot })),
    onSuccess: (payload, target) => {
      setValidationStatus((prev) => ({
        ...payload,
        builds: {
          ...payload.builds,
          ...(prev?.builds || {}),
          ...Object.fromEntries(Object.entries(payload.builds).filter(([, item]) => item.state !== 'not_run'))
        },
        git: prev?.git ?? payload.git
      }));
      const ranBuild = Object.values(payload.builds).find((item) => item.state !== 'not_run');
      setStatus({ tone: ranBuild?.state === 'passed' ? 'success' : 'error', text: ranBuild?.summary || 'تم تشغيل فحص البناء.' });
      const safeTarget = target ?? 'unknown';
      const build = (target ? payload.builds[target] : undefined) ?? ranBuild;
      appendHistory({ kind: 'build_check', label: `فحص البناء: ${safeTarget}`, status: build?.state === 'passed' ? 'pass' : 'fail', command: build?.command, summary: build?.summary || 'تم تشغيل فحص البناء.', output: build?.output, nextAction: build?.state === 'passed' ? undefined : 'راجع مخرجات البناء وصحّح الأخطاء.' });
    },
    onError: (error, target) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'build_check', label: `فحص البناء: ${target ?? 'unknown'}`, status: 'fail', summary: (error as Error).message });
    }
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
      appendHistory({ kind: 'pick_files', label: 'اختيار ملفات', status: 'info', summary: `تمت إضافة ${incomingFiles.length} ملف للسياق.`, output: incomingFiles.join('\n') || undefined });
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'pick_files', label: 'اختيار ملفات', status: 'fail', summary: (error as Error).message });
    }
  });

  const discoverFiles = useMutation({
    mutationFn: async () => ensureOk<DiscoveryResult>(await window.daman.discoverDeveloperAssistantFiles({
      taskType,
      mode: assistantMode === 'auto' ? undefined : assistantMode,
      prompt,
      selectedFiles,
      forceExactFilesOnly: config.forceExactFilesOnly,
      overrideConfig: config
    })),
    onSuccess: (payload) => {
      setStatus({ tone: 'success', text: payload.summary });
      appendHistory({ kind: 'discover_files', label: 'اكتشاف الملفات', status: payload.taskClassification?.blocked ? 'warning' : 'info', summary: payload.summary, output: (payload.recommendedSelection || []).join('\n') || undefined });
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'discover_files', label: 'اكتشاف الملفات', status: 'fail', summary: (error as Error).message });
    }
  });

  const runTask = useMutation({
    mutationFn: async () => ensureOk<DevResult>(await window.daman.runDeveloperAssistantTask({
      taskType,
      mode: assistantMode === 'auto' ? undefined : assistantMode,
      prompt,
      errorText,
      selectedFiles,
      forceExactFilesOnly: config.forceExactFilesOnly,
      includeProjectTree: config.includeProjectTree,
      overrideConfig: config
    })),
    onSuccess: (data) => {
      setStatus({ tone: 'success', text: 'تمت معالجة الطلب وإرجاع نتيجة منظمة بدون تطبيق أي تغيير تلقائي.' });
      const blocked = Boolean(data.taskClassification?.blocked);
      const hasWarnings = Boolean(data.warnings?.length);
      appendHistory({
        kind: 'run_task',
        label: 'تشغيل مهمة المساعد',
        status: blocked || hasWarnings ? 'warning' : 'info',
        summary: data.summary,
        output: JSON.stringify({ currentState: data.currentState, problem: data.problem, proposedPlan: data.proposedPlan, risks: data.risks }, null, 2),
        nextAction: data.nextStep
      });
    },
    onError: (error) => {
      setStatus({ tone: 'error', text: (error as Error).message });
      appendHistory({ kind: 'run_task', label: 'تشغيل مهمة المساعد', status: 'fail', summary: (error as Error).message });
    }
  });

  if (!isAdmin) {
    return (
      <ModuleShell title="مساعد التطوير" subtitle="هذه الوحدة محجوزة للإدارة فقط لأنها تقرأ سورس النظام وتتصل بواجهة AI خارجية.">
        <AlertPanel tone="warning">حسابك ليس إداريًا. افتحها بحساب admin فقط.</AlertPanel>
      </ModuleShell>
    );
  }

  const result = runTask.data;
  const discovery = discoverFiles.data;
  const currentMode = modeLabel(assistantMode, taskType, prompt);
  const resolvedMode = assistantMode === 'auto' ? inferUiMode(taskType, prompt) : assistantMode;
  const rootStatus = overviewQuery.data?.rootStatus;
  const savedRootInvalid = Boolean(rootStatus && !rootStatus.isSavedRootValid);
  const exactFilesWithoutSelection = Boolean(config.forceExactFilesOnly && !selectedFiles.length);
  const implementationWithoutSelection = resolvedMode === 'implementation' && !selectedFiles.length;
  const canRunTask = Boolean(prompt.trim() && !implementationWithoutSelection && !exactFilesWithoutSelection);
  const blockedResult = result?.taskClassification?.blocked ? result : null;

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
    <ModuleShell title="مساعد التطوير" subtitle="مساعد تطوير محدود وآمن: يقرأ ملفات مختارة فقط، ويقترح تعديلًا منظمًا بالعربية، ولا يطبق أي تعديل تلقائيًا.">
      {status ? <div className="mb-4"><AlertPanel tone={status.tone}>{status.text}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-5 xl:grid-cols-[460px_1fr]">
        <div className="space-y-5">
          <GroupLabel title="الإعداد والمدخلات" hint="النموذج والنطاق والمهمة وملفات السياق" />
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">إعدادات التشغيل</h3>
            <div className="grid gap-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.enabled} onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))} /> تفعيل الوحدة</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.safeMode} onChange={(e) => setConfig((prev) => ({ ...prev, safeMode: e.target.checked }))} /> تفعيل الوضع الآمن</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.includeProjectTree} onChange={(e) => setConfig((prev) => ({ ...prev, includeProjectTree: e.target.checked }))} /> تضمين شجرة المشروع (أبطأ)</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={config.forceExactFilesOnly} onChange={(e) => setConfig((prev) => ({ ...prev, forceExactFilesOnly: e.target.checked }))} /> حصر النطاق في الملفات المحددة فقط</label>
              <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300">
                الوضع الحالي: <span className="font-bold text-slate-100">{currentMode}</span>
              </div>
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.model} onChange={(e) => setConfig((prev) => ({ ...prev, model: e.target.value }))} placeholder="اسم النموذج التقني مثل gpt-4o-mini" />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.baseUrl} onChange={(e) => setConfig((prev) => ({ ...prev, baseUrl: e.target.value }))} placeholder="رابط واجهة OpenAI API" />
              <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="password" value={config.apiKey} onChange={(e) => setConfig((prev) => ({ ...prev, apiKey: e.target.value }))} placeholder="مفتاح OpenAI API" />
              <div className="grid gap-2">
                <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={config.projectRoot} onChange={(e) => setConfig((prev) => ({ ...prev, projectRoot: e.target.value }))} placeholder="مسار جذر المشروع الذي يحتوي package.json" />
                {savedRootInvalid ? (
                  <AlertPanel tone="warning">
                    {rootStatus?.message || 'مسار المشروع المحفوظ غير صالح أو لا يحتوي package.json.'}
                  </AlertPanel>
                ) : null}
                <button onClick={() => redetectRoot.mutate()} disabled={redetectRoot.isPending} className="rounded-xl border border-cyan-700 px-4 py-2 text-sm font-bold text-cyan-200 disabled:opacity-50">إعادة اكتشاف الجذر الحالي</button>
              </div>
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
                <option value="patch_proposal">اقتراح تعديل برمجي</option>
                <option value="refactor">إعادة هيكلة آمنة</option>
                <option value="validation">تحقق وفحوص يدوية</option>
                <option value="migration">ترحيل قاعدة بيانات (محظور حاليًا)</option>
              </select>
              <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={assistantMode} onChange={(e) => setAssistantMode(e.target.value as DevAssistantUiMode)}>
                <option value="auto">تلقائي: يحدد الوضع من نوع المهمة والوصف</option>
                <option value="audit">تدقيق فقط بدون تعديلات</option>
                <option value="proposal">اقتراح تعديل بدون تطبيق</option>
                <option value="implementation">تنفيذ مقترح لملفات محددة فقط</option>
              </select>
              <textarea className="min-h-[140px] rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="اكتب المهمة باللغة العربية بشكل مباشر وواضح." />
              <textarea className="min-h-[90px] rounded-2xl border border-slate-700 bg-slate-900 px-3 py-3" value={errorText} onChange={(e) => setErrorText(e.target.value)} placeholder="سجل الخطأ أو تتبع الخطأ التقني إن وجد (اختياري)" />
              {exactFilesWithoutSelection ? <AlertPanel tone="warning">نطاق الملفات المحددة فقط مفعل، لكن لا توجد ملفات صالحة مختارة بعد.</AlertPanel> : null}
              {implementationWithoutSelection ? <AlertPanel tone="warning">وضع التنفيذ المقترح يتطلب اختيار ملفات محددة يدويًا قبل التشغيل.</AlertPanel> : null}
              <div className="flex flex-wrap gap-2">
                <button onClick={() => pickFiles.mutate()} disabled={pickFiles.isPending} className="rounded-xl border border-slate-700 px-4 py-2 font-bold">اختيار ملفات يدويًا</button>
                <button onClick={() => discoverFiles.mutate()} disabled={discoverFiles.isPending || (!prompt.trim() && !selectedFiles.length)} className="rounded-xl border border-cyan-700 px-4 py-2 font-bold text-cyan-200 disabled:opacity-50">اقتراح ملفات مرتبطة</button>
                <button onClick={() => setSelectedFiles([])} className="rounded-xl border border-slate-700 px-4 py-2">تفريغ الملفات</button>
                <button onClick={() => runTask.mutate()} disabled={runTask.isPending || !canRunTask} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">تشغيل المهمة بدون تطبيق تلقائي</button>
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
            <ContextSummary
              selectedCount={selectedFiles.length}
              maxFiles={config.maxFiles}
              discoveredCount={(discovery?.groupedCandidates || []).reduce((total, group) => total + group.candidates.length, 0)}
              recommendedCount={discovery?.recommendedSelection?.length || 0}
            />
            <div className="space-y-2 rounded-xl border border-dashed border-slate-700 p-3 text-sm text-slate-300">
              {selectedFiles.length ? selectedFiles.map((file) => (
                <div key={file} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2">
                  <span className="truncate">{file}</span>
                  <button onClick={() => removeSelectedFile(file)} className="rounded-lg border border-red-800 px-2 py-1 text-xs text-red-300">حذف</button>
                </div>
              )) : <AlertPanel>لا توجد ملفات محددة بعد. يمكن تشغيل الاكتشاف الذكي من وصف المهمة، أو اختيار ملفات يدويًا قبل وضع التنفيذ.</AlertPanel>}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <UsageGuide />
          <GroupLabel title="البيئة والأدوات" hint="وضع التنفيذ وقدرات المساعد المتاحة" />
          <ExecutionModeBadge
            resolvedMode={resolvedMode}
            forceExactFilesOnly={config.forceExactFilesOnly}
            apiKeyPresent={Boolean(config.apiKey)}
          />

          <ToolAvailability groups={DEV_TOOL_GROUPS} runtime={toolAvailabilityQuery.data} />

          <GroupLabel title="السياق والمشروع" hint="ملخص المشروع وحالة الجذر" />
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">ملخص المشروع الحالي</h3>
            {overviewQuery.isLoading ? <AlertPanel>جارٍ قراءة المشروع...</AlertPanel> : null}
            {overviewQuery.error ? <AlertPanel tone="error">{(overviewQuery.error as Error).message}</AlertPanel> : null}
            {overviewQuery.data ? (
              <div className="space-y-3">
                {overviewQuery.data.rootStatus?.isSavedRootValid ? null : (
                  <AlertPanel tone="warning">{overviewQuery.data.rootStatus?.message || 'مسار المشروع المحفوظ غير صالح.'}</AlertPanel>
                )}
                <SystemStatus
                  stats={[
                    { label: 'اسم المشروع', value: overviewQuery.data.summary.projectName },
                    { label: 'حالة Git', value: gitStateLabel(validationStatus?.git?.state || overviewQuery.data.summary.gitState) },
                    { label: 'الوضع الآمن', value: overviewQuery.data.summary.currentSafetyMode },
                    { label: 'النموذج الحالي', value: overviewQuery.data.summary.currentModel },
                    { label: 'النطاق الحالي', value: scopeLabel(overviewQuery.data.summary.currentScope) },
                    { label: 'الخدمات', value: overviewQuery.data.summary.servicesCount },
                    { label: 'وحدات الواجهة', value: overviewQuery.data.summary.uiModulesCount },
                    { label: 'ملفات الترحيل', value: overviewQuery.data.summary.migrationsCount },
                    { label: 'أوامر package.json', value: overviewQuery.data.summary.packageScriptsCount },
                    { label: 'جذر المشروع', value: overviewQuery.data.summary.rootPath, wide: true }
                  ]}
                />
                {overviewQuery.data.summary.detectedRisks.length ? (
                  <div className="rounded-xl border border-amber-800 bg-amber-950/20 p-3 text-sm text-amber-100">
                    {renderList('مخاطر مكتشفة', overviewQuery.data.summary.detectedRisks, 'لا توجد مخاطر مكتشفة.')}
                  </div>
                ) : <AlertPanel tone="success">لا توجد مخاطر مشروع واضحة في الملخص الحالي.</AlertPanel>}
              </div>
            ) : null}
          </div>

          <GroupLabel title="الفحوص والإجراءات" hint="فحص Git وفحوص البناء والاكتشاف الذكي" />
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-bold">لوحة التحقق اليدوي</h3>
              <button onClick={() => refreshGitStatus.mutate()} disabled={refreshGitStatus.isPending} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold text-slate-200 disabled:opacity-50">فحص حالة Git</button>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {(['server', 'ui', 'electron'] as DevAssistantBuildTarget[]).map((target) => {
                const build = validationStatus?.builds?.[target];
                return (
                  <div key={target} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm">
                    <div className="font-bold text-slate-100">{buildTargetLabel(target)}</div>
                    <div className="mt-1 text-slate-400">{buildStateLabel(build?.state || 'not_run')}</div>
                    <div className="mt-1 text-xs text-slate-500">آخر تشغيل: {formatDateTime(build?.ranAt)}</div>
                    {build?.summary ? <div className="mt-1 text-xs text-slate-400">{build.summary}</div> : <div className="mt-1 text-xs text-slate-500">لم يتم تشغيل هذا الفحص بعد.</div>}
                    <button onClick={() => runBuildCheck.mutate(target)} disabled={runBuildCheck.isPending} className="mt-3 rounded-lg border border-cyan-700 px-3 py-1 text-xs font-bold text-cyan-200 disabled:opacity-50">تشغيل الفحص</button>
                  </div>
                );
              })}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm">
                <div className="font-bold text-slate-100">Git</div>
                <div className="mt-1 text-slate-400">{gitStateLabel(validationStatus?.git?.state)}</div>
                <div className="mt-1 text-xs text-slate-500">آخر فحص: {formatDateTime(validationStatus?.git?.checkedAt)}</div>
                <div className="mt-1 text-xs text-slate-500">{validationStatus?.git?.summary || 'اضغط زر فحص حالة Git لعرض الملخص.'}</div>
              </div>
            </div>
            <div className="mt-3 text-xs text-slate-500">لا يتم تشغيل أي بناء أو أمر Git تلقائيًا عند فتح الصفحة.</div>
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
                  <div className="mt-2 text-xs text-slate-400">الوضع: {modeValueLabel(discovery.mode)} | النطاق: {scopeLabel(discovery.scope)} | الثقة: {discovery.confidence}%</div>
                  <div className="mt-1 text-xs text-slate-400">تصنيف المهمة: {taskCategoryLabel(discovery.taskClassification.category)} - {discovery.taskClassification.reason}</div>
                  <div className="mt-2 text-xs text-slate-400">الكلمات المفهومة: {(discovery.normalizedTerms || []).join('، ') || 'لا يوجد'}</div>
                  <div className="mt-1 text-xs text-slate-400">أفضل ترشيح تلقائي: {(discovery.recommendedSelection || []).join('، ') || 'لا يوجد'}</div>
                  <div className="mt-1 text-xs text-slate-500">الأنماط المستبعدة افتراضيًا: {(discovery.excludedPatterns || []).join('، ') || 'لا يوجد'}</div>
                </div>
                {discovery.taskClassification.blocked ? <AlertPanel tone="error">هذا الطلب مصنف كطلب محظور: {discovery.taskClassification.reason}</AlertPanel> : null}
                {discovery.warnings?.length ? (
                  <div className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-100">
                    {renderList('تنبيهات الاكتشاف', discovery.warnings, 'لا توجد تنبيهات.')}
                  </div>
                ) : null}
                <div className="grid gap-3 xl:grid-cols-2">
                  {renderList('الملفات المختارة', (discovery.selectedFiles || []).map((item) => ({ title: item.path, reason: `${item.reason} | المجال: ${discoveryDomainLabel(item.domain)} | المصدر: ${selectionSourceLabel(item.source)} | الأولوية: ${item.priority}` })), 'لا توجد ملفات مختارة صالحة.')}
                  {renderList('الملفات المستبعدة', (discovery.skippedFiles || []).map((item) => ({ title: item.path, reason: `${item.reason} | المجال: ${discoveryDomainLabel(item.domain)}` })), 'لا توجد ملفات مستبعدة.')}
                </div>
                <div className="space-y-3">
                  {discovery.groupedCandidates?.length ? discovery.groupedCandidates.map((group) => (
                    <div key={group.domain} className="rounded-2xl border border-slate-800 bg-slate-950 p-3">
                      <div className="mb-3 text-sm font-bold text-slate-100">{group.label}</div>
                      <div className="space-y-3">
                        {group.candidates.map((candidate) => (
                          <div key={candidate.path} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="font-bold text-slate-100">{candidate.path}</div>
                              <div className="flex items-center gap-2 text-xs">
                                <span className="rounded-full border border-cyan-800 px-2 py-1 text-cyan-200">الدرجة: {candidate.score}</span>
                                <span className="rounded-full border border-slate-700 px-2 py-1 text-slate-300">{selectionSourceLabel(candidate.source)}</span>
                                {candidate.alreadySelected ? <span className="rounded-full border border-emerald-800 px-2 py-1 text-emerald-200">محدد حاليًا</span> : null}
                                {!candidate.alreadySelected ? <button onClick={() => addCandidateToSelection(candidate.path)} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-200">إضافة</button> : null}
                              </div>
                            </div>
                            {candidate.preview ? <div className="mb-2 text-xs text-slate-400">{candidate.preview}</div> : null}
                            <div className="text-xs text-slate-300">لماذا رُشح: {candidate.reasons.join('، ')}</div>
                            <div className="mt-1 text-xs text-slate-500">الكلمات المطابقة: {candidate.matchedTerms.join('، ') || 'لا يوجد'}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )) : <AlertPanel>لا توجد مرشحات معروضة. عدّل وصف المهمة أو اختر ملفًا يدويًا لبدء الاكتشاف.</AlertPanel>}
                </div>
              </div>
            )}
          </div>

          {result ? (
            <div className="space-y-5">
              {blockedResult ? (
                <AlertPanel tone="error">
                  تم حظر الطلب قبل إرساله للنموذج: {blockedResult.taskClassification.reason}
                </AlertPanel>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-700 bg-cyan-950/30 p-4">
                <div className="text-sm font-bold text-cyan-100">نتيجة اقتراح/تدقيق فقط — لم يُطبَّق أي تغيير.</div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="rounded-full border border-cyan-600 px-2 py-0.5 text-cyan-200">اقتراح فقط</span>
                  <span className={`rounded-full border px-2 py-0.5 ${result.safety.fileWritesAllowed ? 'border-amber-600 text-amber-200' : 'border-emerald-700 text-emerald-200'}`}>
                    {result.safety.fileWritesAllowed ? 'كتابة الملفات مفعّلة' : 'لم تُكتب أي ملفات'}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-cyan-800 bg-cyan-950/20 p-4">
                <h3 className="mb-3 text-lg font-bold">الوضع والنطاق</h3>
                <div className="grid gap-2 text-sm text-slate-200 md:grid-cols-2">
                  <div><span className="text-slate-500">الوضع:</span> {modeValueLabel(result.mode)}</div>
                  <div><span className="text-slate-500">النطاق:</span> {scopeLabel(result.scope)}</div>
                  <div><span className="text-slate-500">تصنيف المهمة:</span> {taskCategoryLabel(result.taskClassification.category)}</div>
                  <div><span className="text-slate-500">الأمان:</span> كتابة ملفات={result.safety.fileWritesAllowed ? 'مسموح' : 'متوقف'}، ترحيلات={result.safety.migrationsAllowed ? 'مسموحة' : 'متوقفة'}، أوامر={result.safety.commandsAllowed ? 'مسموحة' : 'متوقفة'}</div>
                  <div><span className="text-slate-500">الخطوة التالية:</span> {result.nextStep}</div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                <h3 className="mb-2 text-lg font-bold">الملخص</h3>
                <p className="text-sm text-slate-300">{result.summary}</p>
                <div className="mt-3 text-xs text-slate-500">النموذج: {result.meta.usedModel} | الوضع الآمن: {result.meta.usedSafeMode ? 'مفعل' : 'غير مفعل'} | الملفات: {result.meta.selectedFiles.length}</div>
              </div>

              <div className="grid gap-5 xl:grid-cols-2">
                {renderList('الملفات المستخدمة', result.selectedFilesDetails.map((item) => ({ title: item.path, reason: `${item.reason} | المجال: ${discoveryDomainLabel(item.domain)} | المصدر: ${selectionSourceLabel(item.source)} | الأولوية: ${item.priority}` })), 'لا توجد ملفات مثبتة.')}
                {renderList('الملفات المستبعدة', result.skippedFiles.map((item) => ({ title: item.path, reason: `${item.reason} | المجال: ${discoveryDomainLabel(item.domain)}` })), 'لا توجد ملفات مستبعدة.')}
              </div>

              {result.warnings?.length ? (
                <div className="rounded-2xl border border-amber-800 bg-amber-950/20 p-4">
                  {renderList('تنبيهات', result.warnings, 'لا توجد تنبيهات.')}
                </div>
              ) : null}

              <div className="grid gap-5 xl:grid-cols-2">
                {renderList('الحالة الحالية', result.currentState, 'لا توجد حالة حالية معروضة.')}
                {renderList('المشكلة', result.problem, 'لا توجد مشكلة محددة.')}
                {renderList('السبب المحتمل', result.probableCause, 'لم يتم تحديد سبب محتمل.')}
                {renderList('الملفات المتأثرة', result.filesToUpdate.length ? result.filesToUpdate : result.meta.selectedFiles, 'لا توجد ملفات متأثرة محددة.')}
                {renderList('الخطة المقترحة', result.proposedPlan, 'لا توجد خطة مقترحة.')}
                {renderList('المخاطر', result.risks, 'لا توجد مخاطر مذكورة.')}
                {renderList('أوامر التحقق', result.verificationSteps, 'لا توجد أوامر تحقق مقترحة.')}
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                  <h4 className="mb-2 font-bold">هل يحتاج تدخل يدوي؟</h4>
                  <div className={result.manualInterventionRequired ? 'text-sm text-amber-200' : 'text-sm text-emerald-200'}>
                    {result.manualInterventionRequired ? 'نعم' : 'لا'}
                  </div>
                  <div className="mt-2 text-sm text-slate-300">{result.manualInterventionReason}</div>
                </div>
              </div>

              <div className="rounded-2xl border border-dashed border-amber-800 bg-amber-950/10 p-4">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold">تعديلات مقترحة (غير مطبّقة)</h4>
                  <span className="rounded-full border border-amber-600 px-2 py-0.5 text-[11px] text-amber-200">اقتراح فقط</span>
                </div>
                <p className="mb-3 text-xs text-amber-200/80">هذه مقترحات للمراجعة فقط ولم تُكتب على أي ملف. التطبيق يتم يدويًا في المحرر/الطرفية.</p>
                <div className="space-y-4">
                  {result.implementation.map((item, index) => (
                    <details key={`${item.path}-${index}`} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                      <summary className="cursor-pointer text-sm text-emerald-300">{implementationActionLabel(item.action)} - {item.path || 'ملاحظة عامة'}</summary>
                      <pre className="mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap text-xs text-slate-200">{item.content}</pre>
                    </details>
                  ))}
                  {!result.implementation.length ? <AlertPanel>لا يوجد تنفيذ مقترح في هذا الوضع.</AlertPanel> : null}
                </div>
              </div>
            </div>
          ) : (
            <AlertPanel>
              لا توجد نتيجة مهمة بعد. اكتب وصفًا واضحًا، ثم شغّل الاكتشاف الذكي أو اختر ملفات يدويًا. إذا كان الطلب غير آمن فسيظهر هنا كطلب محظور بدل إرساله للنموذج.
            </AlertPanel>
          )}

          <GroupLabel title="السجل والمراجعة" hint="سجل العمليات وملخصات القرار والتقارير" />
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <h3 className="mb-3 text-lg font-bold">السجل والتدقيق</h3>
            <div className="space-y-3">
              <AuditSummary items={history} />
              <ResultHistory items={history} onClear={() => setHistory([])} />
            </div>
          </div>

          <ReadinessDashboard history={history} gitState={validationStatus?.git?.state} />

          <WorkspaceReports
            history={history}
            selectedCount={selectedFiles.length}
            overview={overviewQuery.data}
            toolAvailability={toolAvailabilityQuery.data}
            gitSummary={validationStatus?.git?.summary}
          />

          <GroupLabel title="الفحص اليدوي" hint="تأكيد بصري لما يجب فحصه يدويًا" />
          <SmokeChecklist />
        </div>
      </div>
    </ModuleShell>
  );
}
