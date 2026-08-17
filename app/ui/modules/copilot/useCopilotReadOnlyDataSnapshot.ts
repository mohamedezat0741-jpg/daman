import { useState } from 'react';
import {
  buildInventoryAnalysisSnapshot,
  buildInventoryIntelligence,
  buildProductProfitSnapshot,
  buildProductProfitCandidates,
  buildProductProfitIntelligence,
  buildPricingSuggestionForCandidate,
  buildCustomerIntelligenceSnapshot,
  buildCustomerCandidates,
  buildReorderDraftPreview,
  buildSupplierIntelligence,
  buildSalesIntelligence,
  buildFinanceCashboxIntelligence,
  type CopilotInventoryAnalysisSnapshot,
  type CopilotInventoryIntelligence,
  type CopilotReorderDraftPreview,
  type CopilotSupplierIntelligence,
  type CopilotSalesIntelligence,
  type CopilotFinanceCashboxIntelligence,
  type CopilotProductProfitSnapshot,
  type CopilotProductProfitCandidate,
  type CopilotProductProfitIntelligence,
  type CopilotPricingSuggestion,
  type CopilotCustomerIntelligenceSnapshot,
  type CopilotCustomerCandidate,
  type CopilotCustomerRowInput,
  type ProductProfitRowInput,
} from './copilotReadOnlyDataContracts';

// Phase 122B: DAMAN Copilot read-only data hook. STRICTLY user-click gated — there is NO useEffect and no
// auto-load; data is fetched only when loadSnapshot() is called from a click handler. It calls ONLY the
// verified, already-wired read-only bridges (products:list, reports:overview, dashboard:summary,
// feasibility.getProductProfitability, reports:finance). It performs NO mutation, NO execution, and if any
// read fails / is permission-denied / empty it returns 'error' | 'empty' so the card keeps its local
// fallback preview. It NEVER calls the unregistered feasibility intelligence/health/insights methods.

export type CopilotReadOnlyIntent = 'inventory_analysis' | 'product_profit_check' | 'customer_intelligence';
export type CopilotReadOnlyDataStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error';

export type CopilotReadOnlySnapshot =
  | { kind: 'inventory'; data: CopilotInventoryAnalysisSnapshot }
  | { kind: 'profit'; data: CopilotProductProfitSnapshot };

interface CopilotReadOnlyDataState {
  status: CopilotReadOnlyDataStatus;
  snapshot: CopilotReadOnlySnapshot | null;
  candidates: CopilotProductProfitCandidate[];
  intelligence: CopilotProductProfitIntelligence | null;
  inventoryIntelligence: CopilotInventoryIntelligence | null;
  reorderDraft: CopilotReorderDraftPreview | null;
  supplierIntelligence: CopilotSupplierIntelligence | null;
  salesIntelligence: CopilotSalesIntelligence | null;
  financeCashboxIntelligence: CopilotFinanceCashboxIntelligence | null;
  pricingSuggestion: CopilotPricingSuggestion | null;
  customerIntelligence: CopilotCustomerIntelligenceSnapshot | null;
  customerCandidates: CopilotCustomerCandidate[];
  customerRows: CopilotCustomerRowInput[];
  selectedCustomerId?: string;
  profitRows: ProductProfitRowInput[];
  selectedProductId?: string;
  errorMessage: string | null;
}

const INITIAL: CopilotReadOnlyDataState = { status: 'idle', snapshot: null, candidates: [], intelligence: null, inventoryIntelligence: null, reorderDraft: null, supplierIntelligence: null, salesIntelligence: null, financeCashboxIntelligence: null, pricingSuggestion: null, customerIntelligence: null, customerCandidates: [], customerRows: [], selectedCustomerId: undefined, profitRows: [], selectedProductId: undefined, errorMessage: null };

const nowIso = (): string => new Date().toISOString();
const okData = <T>(res: { ok?: boolean; data?: T } | null | undefined): T | null =>
  res && res.ok === true && res.data !== undefined ? (res.data as T) : null;

// Adapts a finance-overview profitability row (unitPrice/marginPct/netProfit) into the common profit input.
const financeRowToProfitInput = (r: {
  productId?: string; name: string; unitPrice: number; unitCost: number; unitProfit?: number; netProfit?: number; marginPct: number; warnings?: string[];
}): ProductProfitRowInput => ({
  productId: r.productId,
  name: r.name,
  salePrice: r.unitPrice,
  unitCost: r.unitCost,
  profit: r.unitProfit ?? r.netProfit,
  profitMarginPct: r.marginPct,
  warnings: r.warnings,
});

export function useCopilotReadOnlyDataSnapshot() {
  const [state, setState] = useState<CopilotReadOnlyDataState>(INITIAL);

  // inventory_analysis ONLY — reads product list + reports overview + dashboard summary. Never touches the
  // profit bridges.
  const loadInventorySnapshot = async (): Promise<void> => {
    const [productsRes, overviewRes, dashboardRes] = await Promise.all([
      window.daman.listProducts(''),
      window.daman.getReportsOverview({}),
      window.daman.getDashboardSummary(),
    ]);
    const products = okData<any[]>(productsRes);
    if (!products) {
      setState({ ...INITIAL, status: 'error', errorMessage: 'read_failed' });
      return;
    }
    if (products.length === 0) {
      setState({ ...INITIAL, status: 'empty' });
      return;
    }
    const dashboard = okData<any>(dashboardRes);
    const snapshot = buildInventoryAnalysisSnapshot({
      products,
      overview: okData<any>(overviewRes),
      dashboard,
      generatedAt: nowIso(),
    });
    const inventoryIntelligence = buildInventoryIntelligence(products, snapshot, nowIso());
    // Phase 134: read-only reorder draft, built from the SAME already-loaded product rows + intelligence.
    // No new bridge call, no purchase order, no inventory/supplier action.
    const reorderDraft = buildReorderDraftPreview(products, inventoryIntelligence, nowIso());
    // Phase 136: read-only supplier intelligence. No safe supplier read bridge is available to this hook
    // within the frozen read-only bridge contract, so this is FALLBACK-ONLY — built purely from the reorder
    // draft. No new bridge call, no supplier send, no purchase order, no invented supplier data.
    const supplierIntelligence = buildSupplierIntelligence(null, reorderDraft, nowIso());
    // Phase 137: read-only sales intelligence from the ALREADY-loaded dashboard summary (real totals/counts/
    // recent invoices). No new bridge call, no sale/checkout, no discount/return, no invented sales data.
    const salesIntelligence = buildSalesIntelligence(
      dashboard ? { totalSales: dashboard.todaySalesTotal, invoiceCount: dashboard.todayInvoicesCount, recentSales: dashboard.recentSales } : null,
      nowIso(),
    );
    // Phase 138: read-only finance/cashbox intelligence from the SAME already-loaded dashboard summary (real
    // cashbox balances + today sales/expenses/net). No new bridge call, no payment/cashbox/expense/income
    // creation, no ledger mutation, no invented balances.
    const financeCashboxIntelligence = buildFinanceCashboxIntelligence(
      dashboard
        ? {
            cashboxBalance: dashboard.cashboxBalanceTotal,
            mainCashboxBalance: dashboard.mainCashboxBalanceTotal,
            walletBalance: dashboard.walletBalanceTotal,
            todaySales: dashboard.todaySalesTotal,
            todayExpenses: dashboard.todayExpensesTotal,
            todayNet: dashboard.todayNetOperational,
          }
        : null,
      nowIso(),
    );
    setState({ ...INITIAL, status: 'ready', snapshot: { kind: 'inventory', data: snapshot }, inventoryIntelligence, reorderDraft, supplierIntelligence, salesIntelligence, financeCashboxIntelligence });
  };

  // product_profit_check ONLY — primary: feasibility profitability; fallback: finance overview. It NEVER
  // reads inventory sources, and on no-data it returns 'empty' (never inventory) so the card shows the local
  // fallback.
  const loadProfitSnapshot = async (selectedProductId?: string): Promise<void> => {
    const profitRes = await window.daman.getFeasibilityProductProfitability({});
    let rows = (okData<ProductProfitRowInput[]>(profitRes) ?? []) as ProductProfitRowInput[];
    if (rows.length === 0) {
      const financeRes = await window.daman.getFinanceOverview({});
      const finance = okData<any>(financeRes);
      const financeRows: any[] = finance?.profitabilityByProduct ?? [];
      rows = financeRows.map(financeRowToProfitInput);
    }
    if (rows.length === 0) {
      setState({ ...INITIAL, status: 'empty' });
      return;
    }
    const candidates = buildProductProfitCandidates(rows);
    const intelligence = buildProductProfitIntelligence(candidates, nowIso());
    // Multiple products and none chosen yet → show the read-only selector (no snapshot until the user picks).
    if (candidates.length > 1 && !selectedProductId) {
      setState({ ...INITIAL, status: 'ready', candidates, intelligence, profitRows: rows });
      return;
    }
    const snapshot = buildProductProfitSnapshot(rows, nowIso(), selectedProductId);
    if (!snapshot) {
      setState({ ...INITIAL, status: 'empty' });
      return;
    }
    const pricingSuggestion = buildPricingSuggestionForCandidate(snapshot, nowIso());
    setState({ ...INITIAL, status: 'ready', snapshot: { kind: 'profit', data: snapshot }, candidates, intelligence, pricingSuggestion, profitRows: rows, selectedProductId });
  };

  // customer_intelligence ONLY — reads the wired customers:list read bridge. It NEVER mutates, sends
  // WhatsApp, creates follow-ups, or touches payments/ledger. On no-data it returns 'empty' so the card
  // shows the local fallback.
  const loadCustomerIntelligence = async (selectedCustomerId?: string): Promise<void> => {
    const res = await window.daman.listCustomers('');
    const data = okData<any>(res);
    if (!data) {
      setState({ ...INITIAL, status: 'error', errorMessage: 'read_failed' });
      return;
    }
    const rows: CopilotCustomerRowInput[] = Array.isArray(data) ? data : (data.items ?? []);
    if (rows.length === 0) {
      setState({ ...INITIAL, status: 'empty' });
      return;
    }
    const customerCandidates = buildCustomerCandidates(rows);
    const targetId = selectedCustomerId ?? customerCandidates[0]?.customerId ?? rows[0]?.id;
    const target = rows.find((r) => r.id === targetId) ?? rows[0];
    const customerIntelligence = buildCustomerIntelligenceSnapshot(target, nowIso());
    if (!customerIntelligence) {
      setState({ ...INITIAL, status: 'empty' });
      return;
    }
    setState({ ...INITIAL, status: 'ready', customerIntelligence, customerCandidates, customerRows: rows, selectedCustomerId: target.id });
  };

  // Explicit, exhaustive routing. Each supported intent runs ONLY its own loader; an unexpected intent
  // errors out and NEVER falls back to the inventory read sequence.
  const loadSnapshot = async (intent: CopilotReadOnlyIntent, selectedProductId?: string): Promise<void> => {
    setState({ ...INITIAL, status: 'loading' });
    try {
      if (intent === 'inventory_analysis') {
        await loadInventorySnapshot();
        return;
      }
      if (intent === 'product_profit_check') {
        await loadProfitSnapshot(selectedProductId);
        return;
      }
      if (intent === 'customer_intelligence') {
        await loadCustomerIntelligence();
        return;
      }
      setState({ ...INITIAL, status: 'error', errorMessage: 'unsupported_intent' });
    } catch {
      setState({ ...INITIAL, status: 'error', errorMessage: 'read_failed' });
    }
  };

  // Build the profit snapshot for the chosen product from ALREADY-loaded rows — no new bridge call.
  const selectProduct = (productId?: string): void => {
    setState((prev) => {
      if (prev.profitRows.length === 0) return prev;
      const snapshot = buildProductProfitSnapshot(prev.profitRows, nowIso(), productId);
      if (!snapshot) return prev;
      const pricingSuggestion = buildPricingSuggestionForCandidate(snapshot, nowIso());
      return { ...prev, status: 'ready', snapshot: { kind: 'profit', data: snapshot }, pricingSuggestion, selectedProductId: productId };
    });
  };

  // Rebuild the customer snapshot for the chosen customer from ALREADY-loaded rows — no new bridge call.
  const selectCustomer = (customerId?: string): void => {
    setState((prev) => {
      if (prev.customerRows.length === 0) return prev;
      const target = prev.customerRows.find((r) => r.id === customerId) ?? prev.customerRows[0];
      const customerIntelligence = buildCustomerIntelligenceSnapshot(target, nowIso());
      if (!customerIntelligence) return prev;
      return { ...prev, status: 'ready', customerIntelligence, selectedCustomerId: target.id };
    });
  };

  const reset = () => setState(INITIAL);

  return {
    status: state.status,
    snapshot: state.snapshot,
    candidates: state.candidates,
    intelligence: state.intelligence,
    inventoryIntelligence: state.inventoryIntelligence,
    reorderDraft: state.reorderDraft,
    supplierIntelligence: state.supplierIntelligence,
    salesIntelligence: state.salesIntelligence,
    financeCashboxIntelligence: state.financeCashboxIntelligence,
    pricingSuggestion: state.pricingSuggestion,
    customerIntelligence: state.customerIntelligence,
    customerCandidates: state.customerCandidates,
    selectedProductId: state.selectedProductId,
    selectedCustomerId: state.selectedCustomerId,
    errorMessage: state.errorMessage,
    loadSnapshot,
    selectProduct,
    selectCustomer,
    reset,
  };
}
