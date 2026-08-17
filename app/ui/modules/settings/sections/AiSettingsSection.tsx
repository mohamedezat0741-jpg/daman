import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthContext';
import { AlertPanel } from '../../common/ModuleShell';
import type { AiStatusSummary, QueryResult } from '../../../shared/types/ipc';

type SettingRow = { key: string; value: unknown; updatedAt: string };
type StatusTone = 'success' | 'warning' | 'error' | 'neutral';

function ensureOk<T>(result: QueryResult<T>) {
  if (!result.ok) throw new Error(result.error || 'Unexpected error');
  return result.data as T;
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function formatDate(value?: string | null) {
  if (!value) return 'n/a';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ar-EG');
}

export function AiSettingsSection() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [enabled, setEnabled] = useState(true);
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434');
  const [model, setModel] = useState('llama3.1');
  const [timeoutMs, setTimeoutMs] = useState('8000');
  const [statusMessage, setStatusMessage] = useState<{ tone: StatusTone; text: string } | null>(null);

  const settingsQuery = useQuery<SettingRow[]>({
    queryKey: ['settings'],
    queryFn: async () => ensureOk<SettingRow[]>(await window.daman.listSettings()),
    staleTime: 10000
  });

  const aiStatusQuery = useQuery<AiStatusSummary>({
    queryKey: ['ai-status'],
    queryFn: async () => ensureOk<AiStatusSummary>(await window.daman.aiGetStatus()),
    refetchInterval: 10000
  });

  useEffect(() => {
    const row = settingsQuery.data?.find((item) => item.key === 'ai.local_ollama');
    const value = asObject(row?.value);
    if (!row) return;
    setEnabled(value.enabled === undefined ? true : Boolean(value.enabled));
    setBaseUrl(String(value.baseUrl ?? 'http://127.0.0.1:11434'));
    setModel(String(value.model ?? 'llama3.1'));
    setTimeoutMs(String(value.timeoutMs ?? 8000));
  }, [settingsQuery.data]);

  const saveConfig = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateSetting({
      key: 'ai.local_ollama',
      value: {
        enabled,
        baseUrl: baseUrl.trim() || 'http://127.0.0.1:11434',
        model: model.trim() || 'llama3.1',
        timeoutMs: Number(timeoutMs || 8000)
      },
      actorUserId
    })),
    onSuccess: async () => {
      setStatusMessage({ tone: 'success', text: 'تم حفظ إعدادات الذكاء المحلي' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings'] }),
        queryClient.invalidateQueries({ queryKey: ['ai-status'] })
      ]);
    },
    onError: (error) => setStatusMessage({ tone: 'error', text: (error as Error).message })
  });

  const testConnection = useMutation({
    mutationFn: async () => ensureOk<AiStatusSummary>(await window.daman.aiCheckHealth()),
    onSuccess: async (status) => {
      setStatusMessage({
        tone: status.status === 'online' ? 'success' : 'warning',
        text: `Ollama status: ${status.status}`
      });
      await queryClient.invalidateQueries({ queryKey: ['ai-status'] });
    },
    onError: (error) => setStatusMessage({ tone: 'error', text: (error as Error).message })
  });

  const status = aiStatusQuery.data;

  return (
    <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <h3 className="text-xl font-black text-white">Local AI / Ollama</h3>

        {statusMessage ? (
          <div className="mt-5"><AlertPanel tone={statusMessage.tone}>{statusMessage.text}</AlertPanel></div>
        ) : null}

        <div className="mt-5 grid gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            تفعيل الذكاء المحلي
          </label>

          <label className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
            <span className="block text-slate-400">Ollama Base URL</span>
            <input className="mt-2 w-full bg-transparent text-slate-100 outline-none" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
          </label>

          <label className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
            <span className="block text-slate-400">Model Name</span>
            <input className="mt-2 w-full bg-transparent text-slate-100 outline-none" value={model} onChange={(event) => setModel(event.target.value)} />
          </label>

          <label className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100">
            <span className="block text-slate-400">Timeout (ms)</span>
            <input className="mt-2 w-full bg-transparent text-slate-100 outline-none" type="number" min="1000" value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => saveConfig.mutate()} disabled={saveConfig.isPending} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">
            حفظ الإعدادات
          </button>
          <button onClick={() => testConnection.mutate()} disabled={testConnection.isPending} className="rounded-2xl bg-sky-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            اختبار الاتصال
          </button>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-800 bg-slate-950 p-5">
        <h3 className="text-xl font-black text-white">AI Status</h3>
        <div className="mt-5 grid gap-3 text-sm text-slate-200">
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Enabled</span><span>{status?.enabled ? 'yes' : 'no'}</span></div>
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Status</span><span>{status?.status ?? 'unknown'}</span></div>
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Model</span><span>{status?.model ?? model}</span></div>
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Latency</span><span>{status?.latencyMs ?? 'n/a'} ms</span></div>
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Requests today</span><span>{status?.requestsToday ?? 0}</span></div>
          <div className="flex justify-between gap-3 border-b border-slate-800 pb-2"><span className="text-slate-400">Failures today</span><span>{status?.failuresToday ?? 0}</span></div>
          <div className="flex justify-between gap-3"><span className="text-slate-400">Last checked</span><span>{formatDate(status?.lastCheckedAt)}</span></div>
        </div>
      </div>
    </div>
  );
}
