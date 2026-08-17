import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell'
import { describeAuditPermission, formatAuditValue, humanizeAuditActionType, humanizeAuditFieldKey, humanizeAuditModuleKey, humanizeAuditPath } from '@shared/audit/audit-presentation';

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


function parseJsonObject(value?: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function toStringArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [];
}


function summarizePermissionDiff(selected: AuditDetails | null) {
  if (!selected) return { added: [] as string[], removed: [] as string[] };
  const metadata = parseJsonObject(selected.metadataJson);
  const before = parseJsonObject(selected.beforeJson);
  const after = parseJsonObject(selected.afterJson);
  const beforeCodes = toStringArray(before?.directPermissionCodes ?? before?.permissionIds);
  const afterCodes = toStringArray(after?.directPermissionCodes ?? after?.permissionIds);
  const fallback = toStringArray(metadata?.permissionIds);
  const added = afterCodes.filter((code) => !beforeCodes.includes(code));
  const removed = beforeCodes.filter((code) => !afterCodes.includes(code));
  return {
    added: added.length ? added : fallback,
    removed,
  };
}


function flattenObject(value: unknown, prefix = ''): Array<{ key: string; value: string }> {
  if (value == null) return [];
  if (Array.isArray(value)) return [{ key: prefix || 'value', value: value.map((item) => String(item)).join(', ') || '[]' }];
  if (typeof value !== 'object') return [{ key: prefix || 'value', value: String(value) }];
  const rows: Array<{ key: string; value: string }> = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'permissionIds' || key === 'directPermissionCodes' || key === 'effectivePermissionCodes') continue;
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === 'object' && !Array.isArray(child)) rows.push(...flattenObject(child, nextKey));
    else if (Array.isArray(child)) rows.push({ key: nextKey, value: child.map((item) => String(item)).join(', ') || '[]' });
    else if (child != null && child !== '') rows.push({ key: nextKey, value: String(child) });
  }
  return rows;
}

function summarizeStructuredDiff(selected: AuditDetails | null) {
  if (!selected) return [];
  const before = parseJsonObject(selected.beforeJson) ?? {};
  const after = parseJsonObject(selected.afterJson) ?? {};
  const beforeRows = new Map(flattenObject(before).map((item) => [item.key, item.value]));
  const afterRows = new Map(flattenObject(after).map((item) => [item.key, item.value]));
  const keys = [...new Set([...beforeRows.keys(), ...afterRows.keys()])];
  return keys
    .map((key) => ({ key, label: humanizeAuditPath(key), before: beforeRows.get(key) ?? '—', after: afterRows.get(key) ?? '—' }))
    .filter((item) => item.before !== item.after)
    .slice(0, 20);
}

function summarizeMetadata(selected: AuditDetails | null) {
  if (!selected) return [];
  const metadata = parseJsonObject(selected.metadataJson);
  return flattenObject(metadata).slice(0, 20);
}


function renderJsonBlock(value?: string | null) {
  if (!value) return '—';
  try {
    const parsed = JSON.parse(value);
    return JSON.stringify(parsed, null, 2);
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
  const permissionDiff = useMemo(() => summarizePermissionDiff(selected), [selected]);
  const structuredDiff = useMemo(() => summarizeStructuredDiff(selected), [selected]);
  const metadataRows = useMemo(() => summarizeMetadata(selected), [selected]);

  const resetPage = () => setPage(1);

  return (
    <ModuleShell title="سجل المراجعة" subtitle="مركز مراجعة تدقيق تشغيلي مع فلترة SQL، صفحات، تفاصيل المستخدم، وسجل مرتبط لنفس الكيان.">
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
          {(data?.facets.modules ?? []).map((item) => <option key={item.value} value={item.value}>{humanizeAuditModuleKey(item.value)} ({item.count})</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2" value={actionType} onChange={(e) => { setActionType(e.target.value); resetPage(); }}>
          <option value="">كل الإجراءات</option>
          {(data?.facets.actions ?? []).map((item) => <option key={item.value} value={item.value}>{humanizeAuditActionType(item.value)} ({item.count})</option>)}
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
            `${humanizeAuditModuleKey(row.moduleKey)} (${row.moduleKey})`,
            humanizeAuditActionType(row.actionType),
            row.entityType,
            row.entityId,
            formatDateTime(row.createdAt)
          ])}
        />

        <div className="space-y-4">
          {selected ? (
            <>
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                <div><span className="text-slate-500">المستخدم:</span> {selected.actorName} <span className="text-xs text-slate-500">({selected.actorUsername})</span></div>
                <div><span className="text-slate-500">الموديول:</span> {humanizeAuditModuleKey(selected.moduleKey)} <span className="text-xs text-slate-500">({selected.moduleKey})</span></div>
                <div><span className="text-slate-500">الإجراء:</span> {humanizeAuditActionType(selected.actionType)}</div>
                <div><span className="text-slate-500">الكيان:</span> {selected.entityType}</div>
                <div><span className="text-slate-500">المرجع:</span> {selected.entityId}</div>
                <div><span className="text-slate-500">عدد الحقول المتغيرة:</span> {selected.diffCount}</div>
                <div><span className="text-slate-500">التوقيت:</span> {formatDateTime(selected.createdAt)}</div>
              </div>

              {selected.changedKeys.length ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-2 font-bold">الحقول المتغيرة</div>
                  <div className="flex flex-wrap gap-2">
                    {selected.changedKeys.map((key) => (
                      <span key={key} className="rounded-full border border-slate-700 px-3 py-1 text-xs text-emerald-300">{humanizeAuditPath(key)}</span>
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
                        <span>{humanizeAuditActionType(item.actionType)}</span>
                        <span className="text-xs text-slate-500">{formatDateTime(item.createdAt)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}


              {(permissionDiff.added.length || permissionDiff.removed.length) ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-2 font-bold">ملخص تغييرات الصلاحيات</div>
                  {permissionDiff.added.length ? (
                    <div className="mb-3">
                      <div className="mb-2 text-xs text-emerald-300">صلاحيات تمت إضافتها</div>
                      <div className="flex flex-wrap gap-2">{permissionDiff.added.map((key) => <span key={key} className="rounded-full border border-emerald-800 px-3 py-1 text-xs text-emerald-300">{describeAuditPermission(key)}</span>)}</div>
                    </div>
                  ) : null}
                  {permissionDiff.removed.length ? (
                    <div>
                      <div className="mb-2 text-xs text-rose-300">صلاحيات تمت إزالتها</div>
                      <div className="flex flex-wrap gap-2">{permissionDiff.removed.map((key) => <span key={key} className="rounded-full border border-rose-800 px-3 py-1 text-xs text-rose-300">{describeAuditPermission(key)}</span>)}</div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {structuredDiff.length ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-3 font-bold">الفروقات الرئيسية قبل / بعد</div>
                  <div className="space-y-2">
                    {structuredDiff.map((item) => (
                      <div key={item.key} className="rounded-xl border border-slate-800 px-3 py-2">
                        <div className="mb-1 text-xs text-slate-500">{item.label}</div>
                        <div className="grid gap-2 md:grid-cols-2">
                          <div className="rounded-lg border border-rose-900/60 bg-rose-950/20 px-3 py-2 text-xs text-rose-200">قبل: {formatAuditValue(item.before)}</div>
                          <div className="rounded-lg border border-emerald-900/60 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200">بعد: {formatAuditValue(item.after)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {metadataRows.length ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                  <div className="mb-3 font-bold">البيانات المرافقة المهمة</div>
                  <div className="space-y-2">
                    {metadataRows.map((item) => (
                      <div key={item.key} className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 px-3 py-2">
                        <div className="text-xs text-slate-500">{humanizeAuditPath(item.key)}</div>
                        <div className="max-w-[70%] text-left text-xs text-slate-200">{formatAuditValue(item.value)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <div className="mb-2 text-sm font-bold">البيانات المرافقة الخام</div>
                  <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{renderJsonBlock(selected.metadataJson)}</pre>
                </div>
                <div>
                  <div className="mb-2 text-sm font-bold">قبل التغيير الخام</div>
                  <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{renderJsonBlock(selected.beforeJson)}</pre>
                </div>
                <div>
                  <div className="mb-2 text-sm font-bold">بعد التغيير الخام</div>
                  <pre className="overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">{renderJsonBlock(selected.afterJson)}</pre>
                </div>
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
