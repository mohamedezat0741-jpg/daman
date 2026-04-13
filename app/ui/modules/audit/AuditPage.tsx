import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell } from '../common/ModuleShell';

type AuditListItem = {
  id: string;
  actorUserId: string;
  actorName: string;
  actorUsername: string;
  moduleKey: string;
  actionType: string;
  entityType: string;
  entityId: string;
  metadataJson?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  createdAt: string;
};

type AuditListResponse = {
  items: AuditListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: {
    totalLogs: number;
    actorsCount: number;
    modulesCount: number;
    entityTypesCount: number;
    changedRowsCount: number;
  };
  facets: {
    modules: Array<{ value: string; count: number }>;
    actions: Array<{ value: string; count: number }>;
    actors: Array<{ value: string; label: string; count: number }>;
    entityTypes: Array<{ value: string; count: number }>;
  };
};

type AuditDetails = AuditListItem & {
  changedKeys: string[];
  diffCount: number;
  hasStructuredDiff: boolean;
  related: Array<{ id: string; actionType: string; createdAt: string }>;
};

function prettyJson(value?: string | null) {
  if (!value) return '{}';
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export function AuditPage() {
  const [search, setSearch] = useState('');
  const [moduleKey, setModuleKey] = useState('');
  const [actionType, setActionType] = useState('');
  const [actorUserId, setActorUserId] = useState('');
  const [entityType, setEntityType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState<string>('');

  const filters = useMemo(
    () => ({ search, moduleKey, actionType, actorUserId, entityType, from, to, page, pageSize }),
    [search, moduleKey, actionType, actorUserId, entityType, from, to, page, pageSize]
  );

  const { data, error, isLoading, isFetching } = useQuery({
    queryKey: ['audit', filters],
    queryFn: async () => {
      const result = await window.daman.listAuditLogs(filters);
      if (!result.ok) throw new Error(result.error);
      return result.data as AuditListResponse;
    }
  });

  const rows = data?.items ?? [];

  useEffect(() => {
    if (!rows.length) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !rows.some((row) => row.id === selectedId)) {
      setSelectedId(rows[0].id);
    }
  }, [rows, selectedId]);

  const detailsQuery = useQuery({
    queryKey: ['audit-details', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const result = await window.daman.getAuditLogDetails(selectedId);
      if (!result.ok) throw new Error(result.error);
      return result.data as AuditDetails;
    }
  });

  const selected = detailsQuery.data ?? null;

  const resetPage = () => setPage(1);

  return (
    <ModuleShell title="AuditWatch" subtitle="مركز مراجعة تدقيق تشغيلي مع فلترة SQL، صفحات، تفاصيل المستخدم، وسجل مرتبط لنفس الكيان.">
      <StatGrid
        items={[
          { label: 'السجلات المطابقة', value: data?.summary.totalLogs ?? 0 },
          { label: 'المستخدمون', value: data?.summary.actorsCount ?? 0 },
          { label: 'الموديولات', value: data?.summary.modulesCount ?? 0 },
          { label: 'سجلات before/after', value: data?.summary.changedRowsCount ?? 0 }
        ]}
      />

      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-8">
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={search} onChange={(e) => { setSearch(e.target.value); resetPage(); }} placeholder="بحث عام" />
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={moduleKey} onChange={(e) => { setModuleKey(e.target.value); resetPage(); }}>
          <option value="">كل الموديولات</option>
          {(data?.facets.modules ?? []).map((item) => <option key={item.value} value={item.value}>{item.value} ({item.count})</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={actionType} onChange={(e) => { setActionType(e.target.value); resetPage(); }}>
          <option value="">كل الإجراءات</option>
          {(data?.facets.actions ?? []).map((item) => <option key={item.value} value={item.value}>{item.value} ({item.count})</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={actorUserId} onChange={(e) => { setActorUserId(e.target.value); resetPage(); }}>
          <option value="">كل المستخدمين</option>
          {(data?.facets.actors ?? []).map((item) => <option key={item.value} value={item.value}>{item.label} ({item.count})</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={entityType} onChange={(e) => { setEntityType(e.target.value); resetPage(); }}>
          <option value="">كل الكيانات</option>
          {(data?.facets.entityTypes ?? []).map((item) => <option key={item.value} value={item.value}>{item.value} ({item.count})</option>)}
        </select>
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" type="date" value={from} onChange={(e) => { setFrom(e.target.value); resetPage(); }} />
        <input className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" type="date" value={to} onChange={(e) => { setTo(e.target.value); resetPage(); }} />
        <button
          className="rounded-xl border border-slate-700 px-3 py-2 text-sm font-bold text-slate-200"
          onClick={async () => {
            const result = await window.daman.exportAuditCsv({ ...filters, page: 1, pageSize: 5000 });
            setStatus(result.ok ? 'تم تصدير سجل التدقيق CSV' : result.error || 'فشل التصدير');
          }}
        >
          تصدير CSV
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">
        <div>الصفحة {data?.page ?? page} / {data?.totalPages ?? 1} — {data?.total ?? 0} سجل</div>
        <div className="flex items-center gap-2">
          <select className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
            {[25, 50, 100, 150].map((size) => <option key={size} value={size}>{size} / صفحة</option>)}
          </select>
          <button className="rounded-lg border border-slate-700 px-3 py-1 disabled:opacity-40" disabled={(data?.page ?? page) <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>السابق</button>
          <button className="rounded-lg border border-slate-700 px-3 py-1 disabled:opacity-40" disabled={(data?.page ?? page) >= (data?.totalPages ?? 1)} onClick={() => setPage((current) => current + 1)}>التالي</button>
        </div>
      </div>

      {status ? <div className="mb-4"><AlertPanel>{status}</AlertPanel></div> : null}
      {error ? <div className="mb-4"><AlertPanel tone="error">{(error as Error).message}</AlertPanel></div> : null}
      {isFetching && !isLoading ? <div className="mb-4"><AlertPanel>جارٍ تحديث النتائج…</AlertPanel></div> : null}

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <TableShell
          headers={['المستخدم', 'الموديول', 'الإجراء', 'الكيان', 'المرجع', 'التوقيت']}
          emptyText={isLoading ? 'جارٍ تحميل السجلات...' : 'لا توجد سجلات تدقيق'}
          rows={rows.map((row) => [
            <button key={row.id} onClick={() => setSelectedId(row.id)} className={`text-right font-bold hover:underline ${selectedId === row.id ? 'text-emerald-300' : 'text-slate-200'}`}>
              {row.actorName}
              <div className="text-xs font-normal text-slate-500">{row.actorUsername}</div>
            </button>,
            row.moduleKey,
            row.actionType,
            row.entityType,
            row.entityId,
            new Date(row.createdAt).toLocaleString('ar-EG')
          ])}
        />

        <div className="space-y-4">
          {selected ? (
            <>
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                <div><span className="text-slate-500">المستخدم:</span> {selected.actorName} <span className="text-xs text-slate-500">({selected.actorUsername})</span></div>
                <div><span className="text-slate-500">الموديول:</span> {selected.moduleKey}</div>
                <div><span className="text-slate-500">الإجراء:</span> {selected.actionType}</div>
                <div><span className="text-slate-500">الكيان:</span> {selected.entityType}</div>
                <div><span className="text-slate-500">المرجع:</span> {selected.entityId}</div>
                <div><span className="text-slate-500">عدد الحقول المتغيرة:</span> {selected.diffCount}</div>
                <div><span className="text-slate-500">التوقيت:</span> {new Date(selected.createdAt).toLocaleString('ar-EG')}</div>
              </div>

              {selected.changedKeys.length ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-2 font-bold">الحقول المتغيرة</div>
                  <div className="flex flex-wrap gap-2">
                    {selected.changedKeys.map((key) => (
                      <span key={key} className="rounded-full border border-slate-700 px-3 py-1 text-xs text-emerald-300">{key}</span>
                    ))}
                  </div>
                </div>
              ) : null}

              {selected.related.length ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-2 font-bold">سجلات مرتبطة بنفس الكيان</div>
                  <div className="space-y-2">
                    {selected.related.map((item) => (
                      <button key={item.id} onClick={() => setSelectedId(item.id)} className="flex w-full items-center justify-between rounded-xl border border-slate-800 px-3 py-2 text-right hover:bg-slate-900">
                        <span>{item.actionType}</span>
                        <span className="text-xs text-slate-500">{new Date(item.createdAt).toLocaleString('ar-EG')}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <div className="mb-2 text-sm font-bold">Metadata</div>
                <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{prettyJson(selected.metadataJson)}</pre>
              </div>
              <div>
                <div className="mb-2 text-sm font-bold">Before</div>
                <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{prettyJson(selected.beforeJson)}</pre>
              </div>
              <div>
                <div className="mb-2 text-sm font-bold">After</div>
                <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{prettyJson(selected.afterJson)}</pre>
              </div>
            </>
          ) : detailsQuery.isLoading ? (
            <AlertPanel>جارٍ تحميل تفاصيل السجل…</AlertPanel>
          ) : (
            <AlertPanel>اختر سجلًا لعرض التفاصيل.</AlertPanel>
          )}
          {detailsQuery.error ? <AlertPanel tone="error">{(detailsQuery.error as Error).message}</AlertPanel> : null}
        </div>
      </div>
    </ModuleShell>
  );
}
