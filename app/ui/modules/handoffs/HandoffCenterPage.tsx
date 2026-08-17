import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type {
  HandoffReviewContext,
  ManualExecutionHandoffDetails,
  ManualExecutionHandoffFilters,
  ManualExecutionHandoffRecord,
  ManualExecutionHandoffStatus,
  QueryResult
} from '@shared/types/ipc';
import { useAuth } from '@ui/auth/AuthContext';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell';

type HandoffTypeFilter =
  | 'all'
  | 'purchase_order_review'
  | 'marketing_campaign_review'
  | 'inventory_transfer_review'
  | 'product_price_review';

type StatusFilter = 'all' | ManualExecutionHandoffStatus;
type Banner = { tone: 'success' | 'warning' | 'error' | 'neutral'; text: string } | null;

const STATUS_FILTERS: StatusFilter[] = ['all', 'prepared', 'opened', 'completed_manually', 'cancelled', 'expired'];
const TYPE_FILTERS: HandoffTypeFilter[] = ['all', 'purchase_order_review', 'marketing_campaign_review', 'inventory_transfer_review', 'product_price_review'];

const statusLabels: Record<StatusFilter, string> = {
  all: 'كل الحالات',
  prepared: 'Prepared',
  opened: 'Opened',
  completed_manually: 'Completed Manually',
  cancelled: 'Cancelled',
  expired: 'Expired'
};

const typeLabels: Record<HandoffTypeFilter, string> = {
  all: 'كل الأنواع',
  purchase_order_review: 'Purchase Review',
  marketing_campaign_review: 'Marketing Review',
  inventory_transfer_review: 'Inventory Transfer',
  product_price_review: 'Price Review'
};

const statusTone: Record<ManualExecutionHandoffStatus, string> = {
  prepared: 'border-amber-700/50 bg-amber-950/20 text-amber-100',
  opened: 'border-sky-700/50 bg-sky-950/20 text-sky-100',
  completed_manually: 'border-emerald-700/50 bg-emerald-950/20 text-emerald-100',
  cancelled: 'border-rose-700/50 bg-rose-950/20 text-rose-100',
  expired: 'border-slate-700 bg-slate-950 text-slate-300'
};

function ensureOk<T>(result: QueryResult<T>): T {
  if (!result || result.ok !== true) throw new Error(result?.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function shortId(value?: string | null) {
  return value ? value.slice(0, 8) : '-';
}

function stringifyPreview(value: unknown) {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function payloadRows(payload: Record<string, unknown>) {
  const safeKeys = ['mode', 'noBusinessExecution', 'mapping', 'approval', 'draft', 'plan', 'approvalPayload'];
  return safeKeys
    .filter((key) => Object.prototype.hasOwnProperty.call(payload, key))
    .map((key) => ({ key, value: payload[key] }));
}

function routeForHandoff(handoff: ManualExecutionHandoffRecord) {
  if (handoff.handoffType === 'purchase_order_review') return { path: '/purchases', limitation: null };
  if (handoff.handoffType === 'marketing_campaign_review') return { path: '/marketing', limitation: null };
  if (handoff.handoffType === 'inventory_transfer_review') return { path: '/stock-count', limitation: null };
  if (handoff.handoffType === 'product_price_review') return { path: '/products', limitation: null };
  return { path: null, limitation: 'هذا النوع لا يملك شاشة عمل مرتبطة حاليًا. راجع payload هنا فقط.' };
}

function DetailsPanel({
  details,
  canManage,
  isBusy,
  onOpen,
  onComplete,
  onCancel
}: {
  details: ManualExecutionHandoffDetails | null;
  canManage: boolean;
  isBusy: boolean;
  onOpen: (handoff: ManualExecutionHandoffRecord) => void;
  onComplete: (handoff: ManualExecutionHandoffRecord) => void;
  onCancel: (handoff: ManualExecutionHandoffRecord) => void;
}) {
  if (!details) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-400">
        اختر handoff من القائمة لعرض التفاصيل والـ timeline.
      </div>
    );
  }

  const { handoff, events } = details;
  const rows = payloadRows(handoff.payload);

  return (
    <div className="grid gap-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs text-slate-500">{shortId(handoff.id)} | {handoff.handoffType}</div>
            <h3 className="mt-2 text-xl font-bold text-slate-100">{handoff.title}</h3>
            <p className="mt-2 text-sm leading-6 text-slate-300">{handoff.summary}</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusTone[handoff.status]}`}>
            {handoff.status}
          </span>
        </div>

        <div className="mt-5 grid gap-3 text-sm md:grid-cols-2">
          <Info label="Target Module" value={handoff.targetModule} />
          <Info label="Approval Request" value={handoff.approvalRequestId} />
          <Info label="Draft" value={handoff.draftId ?? '-'} />
          <Info label="Plan" value={handoff.planId ?? '-'} />
          <Info label="Created" value={formatDateTime(handoff.createdAt)} />
          <Info label="Expires" value={formatDateTime(handoff.expiresAt)} />
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canManage || isBusy || handoff.status === 'completed_manually' || handoff.status === 'cancelled' || handoff.status === 'expired'}
            onClick={() => onOpen(handoff)}
            className="rounded-xl border border-sky-700 bg-sky-950/40 px-4 py-2 text-sm font-bold text-sky-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Open in Module
          </button>
          <button
            type="button"
            disabled={!canManage || isBusy || handoff.status === 'completed_manually' || handoff.status === 'cancelled' || handoff.status === 'expired'}
            onClick={() => onComplete(handoff)}
            className="rounded-xl border border-emerald-700 bg-emerald-950/40 px-4 py-2 text-sm font-bold text-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Mark Completed Manually
          </button>
          <button
            type="button"
            disabled={!canManage || isBusy || handoff.status === 'completed_manually' || handoff.status === 'cancelled'}
            onClick={() => onCancel(handoff)}
            className="rounded-xl border border-rose-700 bg-rose-950/40 px-4 py-2 text-sm font-bold text-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Cancel Handoff
          </button>
        </div>
        {!canManage ? <p className="mt-3 text-xs text-slate-500">حسابك لديه قراءة فقط لهذه الصفحة.</p> : null}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
        <h4 className="text-sm font-bold text-slate-200">Payload آمن ومنسق</h4>
        <div className="mt-3 grid gap-3">
          {rows.length ? rows.map((row) => (
            <div key={row.key} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <div className="text-xs font-bold text-emerald-300">{row.key}</div>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-300">{stringifyPreview(row.value)}</pre>
            </div>
          )) : <div className="text-sm text-slate-500">لا توجد بيانات payload.</div>}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
        <h4 className="text-sm font-bold text-slate-200">Timeline</h4>
        <div className="mt-3 grid gap-2">
          {events.length ? events.map((event) => (
            <div key={event.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-100">{event.eventType}</span>
                <span className="text-xs text-slate-500">{formatDateTime(event.createdAt)}</span>
              </div>
              <pre className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-slate-400">{stringifyPreview(event.details)}</pre>
            </div>
          )) : <div className="text-sm text-slate-500">لا توجد أحداث مسجلة.</div>}
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 break-all text-sm font-medium text-slate-200">{value}</div>
    </div>
  );
}

export function HandoffCenterPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission('handoffs', 'manage');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<HandoffTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [banner, setBanner] = useState<Banner>(null);

  const listFilters: ManualExecutionHandoffFilters = {
    status: statusFilter === 'all' ? null : statusFilter,
    limit: 200,
    offset: 0
  };

  const handoffsQuery = useQuery({
    queryKey: ['handoffs', listFilters.status],
    queryFn: async () => ensureOk<ManualExecutionHandoffRecord[]>(await window.daman.handoffList(listFilters))
  });

  const handoffs = handoffsQuery.data ?? [];
  const filteredHandoffs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return handoffs.filter((handoff) => {
      const matchesType = typeFilter === 'all' || handoff.handoffType === typeFilter;
      if (!matchesType) return false;
      if (!q) return true;
      return [
        handoff.id,
        handoff.title,
        handoff.summary,
        handoff.targetModule,
        handoff.handoffType,
        handoff.status
      ].some((value) => String(value ?? '').toLowerCase().includes(q));
    });
  }, [handoffs, search, typeFilter]);

  const detailsQuery = useQuery({
    queryKey: ['handoff-details', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => ensureOk<ManualExecutionHandoffDetails>(await window.daman.handoffGet({ id: selectedId }))
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['handoffs'] }),
      queryClient.invalidateQueries({ queryKey: ['handoff-details'] })
    ]);
  };

  const openMutation = useMutation({
    mutationFn: async (handoff: ManualExecutionHandoffRecord) => {
      const opened = ensureOk<ManualExecutionHandoffRecord>(await window.daman.handoffOpen({ id: handoff.id }));
      return opened;
    },
    onSuccess: async (opened) => {
      await refresh();
      const destination = routeForHandoff(opened);
      if (!destination.path) {
        setBanner({ tone: 'warning', text: destination.limitation || 'لا توجد شاشة عمل مرتبطة بهذا handoff.' });
        return;
      }
      if (destination.limitation) {
        setBanner({ tone: 'warning', text: destination.limitation });
      }
      const handoffReviewContext: HandoffReviewContext = {
        handoffId: opened.id,
        handoffType: opened.handoffType,
        targetModule: opened.targetModule,
        title: opened.title,
        summary: opened.summary,
        payload: opened.payload,
        status: opened.status,
        planId: opened.planId,
        draftId: opened.draftId,
        approvalRequestId: opened.approvalRequestId
      };
      navigate(destination.path, {
        state: { handoffReviewContext }
      });
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });

  const completeMutation = useMutation({
    mutationFn: async (handoff: ManualExecutionHandoffRecord) => ensureOk<ManualExecutionHandoffRecord>(await window.daman.handoffCompleteManually({ id: handoff.id })),
    onSuccess: async (handoff) => {
      setBanner({ tone: 'success', text: `تم تعليم handoff ${shortId(handoff.id)} كمكتمل يدويًا فقط.` });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });

  const cancelMutation = useMutation({
    mutationFn: async (handoff: ManualExecutionHandoffRecord) => ensureOk<ManualExecutionHandoffRecord>(await window.daman.handoffCancel({ id: handoff.id })),
    onSuccess: async (handoff) => {
      setBanner({ tone: 'success', text: `تم إلغاء handoff ${shortId(handoff.id)} بدون حذف السجل.` });
      await refresh();
    },
    onError: (error) => setBanner({ tone: 'error', text: (error as Error).message })
  });

  const isBusy = openMutation.isPending || completeMutation.isPending || cancelMutation.isPending;
  const selectedDetails = detailsQuery.data ?? null;
  const counts = {
    total: handoffs.length,
    prepared: handoffs.filter((handoff) => handoff.status === 'prepared').length,
    opened: handoffs.filter((handoff) => handoff.status === 'opened').length,
    completed: handoffs.filter((handoff) => handoff.status === 'completed_manually').length
  };

  return (
    <ModuleShell
      title="مركز التنفيذ اليدوي"
      subtitle="إدارة handoffs الناتجة عن الموافقات وتحويلها يدويًا إلى شاشة العمل المناسبة بدون تنفيذ تلقائي."
    >
      <StatGrid items={[
        { label: 'إجمالي handoffs', value: counts.total },
        { label: 'Prepared', value: counts.prepared },
        { label: 'Opened', value: counts.opened },
        { label: 'Completed Manually', value: counts.completed }
      ]} />

      <div className="mb-5">
        <AlertPanel tone="warning">هذه الصفحة لا تنفذ أي إجراء تلقائي. يتم فقط تجهيز البيانات للمراجعة والتنفيذ اليدوي.</AlertPanel>
      </div>
      {banner ? <div className="mb-5"><AlertPanel tone={banner.tone}>{banner.text}</AlertPanel></div> : null}
      {handoffsQuery.error ? <div className="mb-5"><AlertPanel tone="error">{(handoffsQuery.error as Error).message}</AlertPanel></div> : null}
      {detailsQuery.error ? <div className="mb-5"><AlertPanel tone="error">{(detailsQuery.error as Error).message}</AlertPanel></div> : null}

      <div className="mb-5 grid gap-3 xl:grid-cols-[1fr_240px_260px]">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="بحث بالمعرف أو العنوان أو القسم"
          className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none focus:border-emerald-500"
        />
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none focus:border-emerald-500"
        >
          {STATUS_FILTERS.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
        </select>
        <select
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value as HandoffTypeFilter)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none focus:border-emerald-500"
        >
          {TYPE_FILTERS.map((type) => <option key={type} value={type}>{typeLabels[type]}</option>)}
        </select>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(420px,0.95fr)]">
        <div>
          <TableShell headers={['ID', 'Type', 'Module', 'Status', 'Title', 'Created', 'Expires']}>
            {handoffsQuery.isLoading ? (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">جارٍ تحميل handoffs...</td></tr>
            ) : filteredHandoffs.length ? filteredHandoffs.map((handoff) => (
              <tr
                key={handoff.id}
                onClick={() => setSelectedId(handoff.id)}
                className={`cursor-pointer hover:bg-slate-800/60 ${selectedId === handoff.id ? 'bg-emerald-950/20' : ''}`}
              >
                <td className="px-4 py-3 align-top font-mono text-xs text-emerald-300">{shortId(handoff.id)}</td>
                <td className="px-4 py-3 align-top text-xs text-slate-300">{handoff.handoffType}</td>
                <td className="px-4 py-3 align-top text-sm text-slate-200">{handoff.targetModule}</td>
                <td className="px-4 py-3 align-top">
                  <span className={`rounded-full border px-2 py-1 text-[11px] font-bold ${statusTone[handoff.status]}`}>{handoff.status}</span>
                </td>
                <td className="px-4 py-3 align-top text-sm text-slate-100">{handoff.title}</td>
                <td className="px-4 py-3 align-top text-xs text-slate-400">{formatDateTime(handoff.createdAt)}</td>
                <td className="px-4 py-3 align-top text-xs text-slate-400">{formatDateTime(handoff.expiresAt)}</td>
              </tr>
            )) : (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">لا توجد handoffs مطابقة للفلاتر.</td></tr>
            )}
          </TableShell>
        </div>

        <DetailsPanel
          details={selectedDetails}
          canManage={canManage}
          isBusy={isBusy}
          onOpen={(handoff) => openMutation.mutate(handoff)}
          onComplete={(handoff) => completeMutation.mutate(handoff)}
          onCancel={(handoff) => cancelMutation.mutate(handoff)}
        />
      </div>
    </ModuleShell>
  );
}
