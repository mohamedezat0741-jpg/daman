import { buildDeltaFact, buildFact, formatAmount, formatCount } from './businessFacts';
import type {
  CopilotBusinessFact,
  CopilotDateRange,
  CopilotEntityKind,
  CopilotEntityRef,
  CopilotFactRequest,
} from './conversationTypes';

// §20 / §21 — the ONLY place conversation touches DAMAN data.
//
// It calls the SAME already-wired, permission-guarded read bridges the read-only intelligence hook uses
// (reports:overview, products:list, customers:list, repairs:list) and turns their real values into fact
// envelopes. It performs no mutation and no execution.
//
// A metric with no safe wired read returns `unsupported` — the Copilot then says it has no verified value.
// That is deliberate: an honest "I don't have that" is required, an invented number is not an option.

export type CopilotFactFetchResult =
  | { status: 'ready'; facts: CopilotBusinessFact[] }
  | { status: 'empty' }
  | { status: 'unsupported' }
  | { status: 'error' };

export interface CopilotFactSourcePort {
  fetchFacts(request: CopilotFactRequest, now: string): Promise<CopilotFactFetchResult>;
  /** Read-only candidate lists used ONLY to disambiguate a name the user typed (§7). */
  loadCandidates(kind: CopilotEntityKind): Promise<CopilotEntityRef[]>;
}

/** Metrics with no safe wired read in the current frozen read-only bridge set. */
export const COPILOT_UNSUPPORTED_METRICS: readonly string[] = [
  'top_employee',
  'supplier_balance',
  'cheaper_alternative',
  'compatibility_check',
];

type BridgeResult<T> = { ok?: boolean; data?: T } | null | undefined;

const okData = <T>(res: BridgeResult<T>): T | null =>
  res && res.ok === true && res.data !== undefined ? (res.data as T) : null;

interface OverviewShape {
  salesCount?: number;
  salesTotal?: number;
  cashboxBalanceTotal?: number;
  lowStock?: Array<{ productId?: string; name: string; qtyOnHand: number; minStock: number }>;
}

interface ProductShape {
  id?: string;
  productId?: string;
  name?: string;
  qtyOnHand?: number;
}

interface CustomerShape {
  id?: string;
  name?: string;
  balance?: number;
  lastInvoiceDate?: string | null;
  lastInvoiceTotal?: number;
}

interface RepairShape {
  id?: string;
  repairNo?: string;
  deviceName?: string;
  customerName?: string;
  status?: string;
  createdAt?: string;
}

const REPAIR_STATUS_LABEL: Record<string, string> = {
  received: 'مستلم',
  diagnosing: 'قيد الفحص',
  repairing: 'قيد الصيانة',
  ready: 'جاهز للتسليم',
  delivered: 'تم التسليم',
};

const OPEN_REPAIR_STATUSES = ['received', 'diagnosing', 'repairing', 'ready'];
/** A repair counts as late when it is still open and older than this many days. Documented, not invented. */
const LATE_REPAIR_DAYS = 7;

function daysBetween(fromIso: string, toDay: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(`${toDay}T23:59:59Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.floor((to - from) / 86400000);
}

function damanBridge(): Record<string, (...args: unknown[]) => Promise<unknown>> | null {
  const bridge = (globalThis as { daman?: unknown }).daman ?? (globalThis as { window?: { daman?: unknown } }).window?.daman;
  return (bridge as Record<string, (...args: unknown[]) => Promise<unknown>> | undefined) ?? null;
}

/**
 * Creates the DAMAN-backed fact source. Every call goes through the existing bridge, so existing
 * permission enforcement applies unchanged — the conversation gets exactly the data the user may see.
 */
export function createDamanFactSource(): CopilotFactSourcePort {
  const call = async <T>(method: string, ...args: unknown[]): Promise<T | null> => {
    const bridge = damanBridge();
    const fn = bridge?.[method];
    if (typeof fn !== 'function') return null;
    try {
      return okData<T>((await fn(...args)) as BridgeResult<T>);
    } catch {
      return null;
    }
  };

  const overviewFor = (range: CopilotDateRange | null | undefined) =>
    call<OverviewShape>('getReportsOverview', range ? { from: range.from, to: range.to } : {});

  const salesFacts = async (request: CopilotFactRequest, now: string, key: 'sales.total' | 'sales.invoice_count'): Promise<CopilotFactFetchResult> => {
    const current = await overviewFor(request.range);
    if (!current) return { status: 'error' };
    const value = key === 'sales.total' ? current.salesTotal : current.salesCount;
    if (typeof value !== 'number') return { status: 'empty' };
    const display = key === 'sales.total' ? formatAmount(value) : formatCount(value);
    const primary = buildFact({ key, rawValue: value, displayValue: display, sourceModule: 'sales', queriedAt: now });
    const facts = [primary];

    if (request.compareRange) {
      const other = await overviewFor(request.compareRange);
      const otherValue = key === 'sales.total' ? other?.salesTotal : other?.salesCount;
      if (typeof otherValue === 'number') {
        const previous = buildFact({
          key: `${key}.previous`,
          rawValue: otherValue,
          displayValue: key === 'sales.total' ? formatAmount(otherValue) : formatCount(otherValue),
          sourceModule: 'sales',
          queriedAt: now,
        });
        facts.push(previous);
        const delta = buildDeltaFact(primary, previous, `${key}.delta`, now);
        if (delta) facts.push(delta);
      }
    }
    return { status: 'ready', facts };
  };

  const fetchFacts = async (request: CopilotFactRequest, now: string): Promise<CopilotFactFetchResult> => {
    if (COPILOT_UNSUPPORTED_METRICS.includes(request.metric)) return { status: 'unsupported' };

    switch (request.metric) {
      case 'sales_total':
        return salesFacts(request, now, 'sales.total');
      case 'invoice_count':
        return salesFacts(request, now, 'sales.invoice_count');

      case 'cashbox_balance': {
        const overview = await overviewFor(null);
        if (!overview) return { status: 'error' };
        if (typeof overview.cashboxBalanceTotal !== 'number') return { status: 'empty' };
        return {
          status: 'ready',
          facts: [
            buildFact({
              key: 'finance.cashbox_balance',
              rawValue: overview.cashboxBalanceTotal,
              displayValue: formatAmount(overview.cashboxBalanceTotal),
              sourceModule: 'finance',
              queriedAt: now,
            }),
          ],
        };
      }

      case 'low_stock': {
        const overview = await overviewFor(null);
        if (!overview) return { status: 'error' };
        const rows = overview.lowStock ?? [];
        return {
          status: 'ready',
          facts: [
            buildFact({
              key: 'inventory.low_stock_count',
              rawValue: rows.length,
              displayValue: formatCount(rows.length),
              sourceModule: 'inventory',
              queriedAt: now,
            }),
          ],
        };
      }

      case 'stock_qty': {
        if (!request.entity) return { status: 'empty' };
        const products = await call<ProductShape[]>('listProducts', '');
        if (!products) return { status: 'error' };
        const row = products.find((p) => (p.id ?? p.productId) === request.entity?.id);
        if (!row || typeof row.qtyOnHand !== 'number') return { status: 'empty' };
        return {
          status: 'ready',
          facts: [
            buildFact({
              key: 'inventory.stock_qty',
              rawValue: row.qtyOnHand,
              displayValue: `${formatCount(row.qtyOnHand)} قطعة`,
              sourceModule: 'inventory',
              sourceEntityId: request.entity.id,
              queriedAt: now,
            }),
          ],
        };
      }

      case 'customer_balance':
      case 'customer_last_invoice': {
        if (!request.entity) return { status: 'empty' };
        const raw = await call<CustomerShape[] | { items?: CustomerShape[] }>('listCustomers', '');
        if (!raw) return { status: 'error' };
        const rows: CustomerShape[] = Array.isArray(raw) ? raw : (raw.items ?? []);
        const row = rows.find((c) => c.id === request.entity?.id);
        if (!row) return { status: 'empty' };
        if (request.metric === 'customer_balance') {
          if (typeof row.balance !== 'number') return { status: 'empty' };
          return {
            status: 'ready',
            facts: [
              buildFact({
                key: 'customers.balance',
                rawValue: row.balance,
                displayValue: formatAmount(row.balance),
                sourceModule: 'customers',
                sourceEntityId: row.id ?? null,
                queriedAt: now,
              }),
            ],
          };
        }
        if (typeof row.lastInvoiceTotal !== 'number' && !row.lastInvoiceDate) return { status: 'empty' };
        const amount = typeof row.lastInvoiceTotal === 'number' ? formatAmount(row.lastInvoiceTotal) : '';
        const date = row.lastInvoiceDate ? String(row.lastInvoiceDate).slice(0, 10) : '';
        return {
          status: 'ready',
          facts: [
            buildFact({
              key: 'customers.last_invoice',
              rawValue: row.lastInvoiceTotal ?? null,
              displayValue: [amount, date ? `بتاريخ ${date}` : ''].filter(Boolean).join(' '),
              sourceModule: 'customers',
              sourceEntityId: row.id ?? null,
              queriedAt: now,
            }),
          ],
        };
      }

      case 'late_repairs':
      case 'oldest_repair':
      case 'repair_status': {
        const overview = await call<{ items?: RepairShape[] }>('listRepairs');
        if (!overview) return { status: 'error' };
        const items = overview.items ?? [];
        const today = now.slice(0, 10);
        const open = items.filter((r) => OPEN_REPAIR_STATUSES.includes(String(r.status ?? '')));

        if (request.metric === 'late_repairs') {
          const late = open.filter((r) => r.createdAt && daysBetween(r.createdAt, today) > LATE_REPAIR_DAYS);
          return {
            status: 'ready',
            facts: [
              buildFact({
                key: 'repairs.late_count',
                rawValue: late.length,
                displayValue: formatCount(late.length),
                sourceModule: 'repairs',
                queriedAt: now,
              }),
            ],
          };
        }

        if (request.metric === 'oldest_repair') {
          const sorted = [...open].filter((r) => r.createdAt).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
          const oldest = sorted[0];
          if (!oldest) return { status: 'empty' };
          return {
            status: 'ready',
            facts: [
              buildFact({
                key: 'repairs.oldest',
                rawValue: oldest.repairNo ?? oldest.id ?? null,
                displayValue: `${oldest.repairNo ?? ''} — ${oldest.deviceName ?? ''} (${REPAIR_STATUS_LABEL[String(oldest.status)] ?? String(oldest.status ?? '')})`.trim(),
                sourceModule: 'repairs',
                sourceEntityId: oldest.id ?? null,
                queriedAt: now,
              }),
            ],
          };
        }

        if (!request.entity) return { status: 'empty' };
        const row = items.find((r) => r.id === request.entity?.id);
        if (!row) return { status: 'empty' };
        return {
          status: 'ready',
          facts: [
            buildFact({
              key: 'repairs.status',
              rawValue: row.status ?? null,
              displayValue: REPAIR_STATUS_LABEL[String(row.status)] ?? String(row.status ?? ''),
              sourceModule: 'repairs',
              sourceEntityId: row.id ?? null,
              queriedAt: now,
            }),
          ],
        };
      }

      default:
        return { status: 'unsupported' };
    }
  };

  const loadCandidates = async (kind: CopilotEntityKind): Promise<CopilotEntityRef[]> => {
    if (kind === 'customer') {
      const raw = await call<CustomerShape[] | { items?: CustomerShape[] }>('listCustomers', '');
      const rows: CustomerShape[] = Array.isArray(raw) ? raw : (raw?.items ?? []);
      return rows
        .filter((r) => r.id && r.name)
        .map((r) => ({ kind: 'customer' as const, id: String(r.id), label: String(r.name) }));
    }
    if (kind === 'product') {
      const rows = (await call<ProductShape[]>('listProducts', '')) ?? [];
      return rows
        .filter((r) => (r.id ?? r.productId) && r.name)
        .map((r) => ({ kind: 'product' as const, id: String(r.id ?? r.productId), label: String(r.name) }));
    }
    if (kind === 'repair') {
      const overview = await call<{ items?: RepairShape[] }>('listRepairs');
      return (overview?.items ?? [])
        .filter((r) => r.id)
        .map((r) => ({ kind: 'repair' as const, id: String(r.id), label: `${r.repairNo ?? ''} ${r.deviceName ?? ''}`.trim() }));
    }
    return [];
  };

  return { fetchFacts, loadCandidates };
}

/** A fact source that answers nothing — used when the bridge is unavailable (§40 keeps chat usable). */
export const EMPTY_FACT_SOURCE: CopilotFactSourcePort = {
  fetchFacts: async () => ({ status: 'unsupported' }),
  loadCandidates: async () => [],
};
