// Phase 122B: DAMAN Copilot read-only data contracts + PURE mappers. This module has NO I/O: no
// window.daman, no fetch, no imports from app/server or app/electron, no shared IPC imports. It only
// defines the compact read-only snapshot shapes shown in the Copilot preview and the pure functions that
// map already-fetched read-only bridge data into those snapshots. All snapshots are read-only and carry the
// safety label "قراءة فقط". Mappers never mutate their inputs and never invent product data.

export type CopilotReadOnlyConfidence = 'low' | 'medium' | 'high';
export const COPILOT_READONLY_SAFETY_LABEL = 'قراءة فقط' as const;

export interface CopilotInventoryTopRisk {
  name: string;
  sku?: string;
  qtyOnHand: number;
  minStock: number;
}

export interface CopilotInventoryAnalysisSnapshot {
  totalProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  inactiveProductsCount: number;
  inventoryValueEstimate?: number;
  topRisks: CopilotInventoryTopRisk[];
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

export interface CopilotInventoryInactiveProduct {
  name: string;
  sku?: string;
  qtyOnHand: number;
  estimatedValue?: number;
}

// Phase 128: read-only inventory intelligence — pure analysis of ALREADY-loaded product rows. No business
// action, no bridge call, no invented data. Each list is capped at 3 items and may be empty.
export interface CopilotInventoryIntelligence {
  criticalStock: CopilotInventoryTopRisk[];
  outOfStock: CopilotInventoryTopRisk[];
  lowStock: CopilotInventoryTopRisk[];
  reorderCandidates: CopilotInventoryTopRisk[];
  inactiveProducts: CopilotInventoryInactiveProduct[];
  inventoryValueEstimate?: number;
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

export interface CopilotProductProfitSnapshot {
  productId?: string;
  productName: string;
  salePrice: number;
  costPrice: number;
  grossProfit: number;
  marginPercent: number;
  confidence: CopilotReadOnlyConfidence;
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

// Phase 124: a compact, read-only product-profit candidate the user can pick from when several profitable
// products are returned. Same confidence/cost/profit rules as the snapshot; no invented data.
export interface CopilotProductProfitCandidate {
  productId?: string;
  productName: string;
  salePrice: number;
  costPrice: number;
  grossProfit: number;
  marginPercent: number;
  confidence: CopilotReadOnlyConfidence;
}

export type CopilotPricingRiskLabel = 'منخفض' | 'متوسط' | 'مرتفع' | 'غير مؤكد';

// Phase 130: read-only pricing suggestion for ONE product, derived purely from an already-loaded profit
// candidate. It is advisory only — no price update, no save, no execution. Optional numeric fields are
// omitted when the underlying data (e.g. cost) is missing.
export interface CopilotPricingSuggestion {
  productId?: string;
  productName: string;
  currentSalePrice?: number;
  costPrice?: number;
  currentMarginPercent?: number;
  minimumSafePrice?: number;
  suggestedPrice?: number;
  targetPrice?: number;
  expectedMarginPercent?: number;
  reason: string;
  riskLabel: CopilotPricingRiskLabel;
  confidence: CopilotReadOnlyConfidence;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
  generatedAt: string;
}

// Phase 126: read-only product-profit intelligence — pure analysis of ALREADY-loaded candidate rows. No
// business action, no bridge call, no invented data. Each list is capped and may be empty.
export interface CopilotProductProfitIntelligence {
  topProfitable: CopilotProductProfitCandidate[];
  weakMargin: CopilotProductProfitCandidate[];
  priceReviewCandidates: CopilotProductProfitCandidate[];
  lowConfidence: CopilotProductProfitCandidate[];
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

export type CopilotCustomerRiskLevel = 'منخفض' | 'متوسط' | 'مرتفع' | 'غير مؤكد';

// Phase 132: read-only customer intelligence snapshot, derived purely from an already-loaded customer read
// row. Advisory only — no customer/ledger/payment mutation, no WhatsApp, no follow-up creation. Optional
// numeric fields are omitted when the underlying data is missing (never invented).
export interface CopilotCustomerIntelligenceSnapshot {
  customerId?: string;
  customerName?: string;
  phone?: string;
  totalPurchases?: number;
  invoiceCount?: number;
  outstandingBalance?: number;
  lastInvoiceDate?: string;
  lastInvoiceTotal?: number;
  lastActivityLabel?: string;
  riskLevel: CopilotCustomerRiskLevel;
  suggestedFollowups: string[];
  alerts: string[];
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

export interface CopilotCustomerCandidate {
  customerId?: string;
  customerName: string;
  phone?: string;
  outstandingBalance?: number;
  lastActivityLabel?: string;
  confidence: CopilotReadOnlyConfidence;
}

// Structural subset of a wired customer read row (customers:list). Declared locally — no imports.
export interface CopilotCustomerRowInput {
  id?: string;
  name?: string;
  phone?: string | null;
  balance?: number;
  isActive?: number;
  creditLimit?: number | null;
  totalPurchases?: number;
  invoiceCount?: number;
  lastInvoiceDate?: string | null;
  lastInvoiceTotal?: number;
  lastActivityLabel?: string;
}

// ---- Structural inputs (subset of the wired read bridges) — declared locally so this file imports nothing.

export interface InventoryProductRowInput {
  productId?: string;
  id?: string;
  sku?: string | null;
  name: string;
  qtyOnHand: number;
  minStock?: number | null;
  reorderQty?: number | null;
  costPrice?: number | null;
  isActive?: number;
}

export type CopilotReorderPriority = 'منخفض' | 'متوسط' | 'مرتفع';

// Phase 134: a single read-only reorder-draft line, derived purely from an already-loaded inventory product
// row. Advisory only — no purchase order, no inventory mutation, no supplier action. estimatedValue is
// omitted (never invented) when the product has no cost price.
export interface CopilotReorderDraftItem {
  productId?: string;
  productName: string;
  sku?: string;
  qtyOnHand: number;
  minStock?: number;
  reorderQty?: number;
  suggestedQty: number;
  reason: string;
  priority: CopilotReorderPriority;
  estimatedValue?: number;
}

// Phase 134: read-only reorder DRAFT preview — a compact, copy-only suggestion of what could be reordered,
// built entirely from already-loaded inventory rows. It NEVER creates a purchase order, updates inventory,
// or contacts a supplier. Capped at 5 items; totalEstimatedValue is present only when at least one item has a
// real estimated value.
export interface CopilotReorderDraftPreview {
  items: CopilotReorderDraftItem[];
  totalEstimatedValue?: number;
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

export interface InventoryOverviewInput {
  // ReportsOverview provides lowStock rows; the count/value fields are optional and only used if present.
  lowStock?: Array<{ name: string; sku?: string | null; qtyOnHand: number; minStock: number }>;
  totalProducts?: number;
  inactiveProductsCount?: number;
  lowStockCount?: number;
  inventoryValueEstimate?: number;
}

export interface InventoryDashboardInput {
  lowStockCount?: number;
}

export interface CopilotInventoryAnalysisSources {
  products: InventoryProductRowInput[];
  overview?: InventoryOverviewInput | null;
  dashboard?: InventoryDashboardInput | null;
  generatedAt: string;
}

export interface ProductProfitRowInput {
  productId?: string;
  name: string;
  salePrice: number;
  unitCost?: number | null;
  productCost?: number | null;
  avgPurchaseCost?: number | null;
  profit?: number;
  profitMarginPct: number;
  warnings?: string[];
}

const isLowStock = (p: InventoryProductRowInput): boolean => {
  const min = p.minStock ?? 0;
  return min > 0 && p.qtyOnHand <= min;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

// Builds a read-only inventory snapshot from already-fetched bridge data. Prefers overview counts when
// present, otherwise derives them from the product rows. Never mutates inputs.
export function buildInventoryAnalysisSnapshot(sources: CopilotInventoryAnalysisSources): CopilotInventoryAnalysisSnapshot {
  const products = sources.products ?? [];
  const overview = sources.overview ?? null;
  const dashboard = sources.dashboard ?? null;

  const totalProducts = overview?.totalProducts ?? products.length;
  const outOfStockCount = products.filter((p) => p.qtyOnHand <= 0).length;
  const inactiveProductsCount = overview?.inactiveProductsCount ?? products.filter((p) => p.isActive === 0).length;
  const derivedLowStockCount = products.filter(isLowStock).length;
  const lowStockCount = dashboard?.lowStockCount ?? overview?.lowStockCount ?? overview?.lowStock?.length ?? derivedLowStockCount;

  let inventoryValueEstimate: number | undefined = overview?.inventoryValueEstimate;
  if (inventoryValueEstimate === undefined) {
    const anyCost = products.some((p) => p.costPrice !== null && p.costPrice !== undefined);
    if (anyCost) {
      inventoryValueEstimate = round2(products.reduce((sum, p) => sum + p.qtyOnHand * (p.costPrice ?? 0), 0));
    }
  }

  let topRisks: CopilotInventoryTopRisk[];
  if (overview?.lowStock && overview.lowStock.length > 0) {
    topRisks = overview.lowStock.slice(0, 5).map((r) => ({ name: r.name, sku: r.sku ?? undefined, qtyOnHand: r.qtyOnHand, minStock: r.minStock }));
  } else {
    topRisks = products
      .filter(isLowStock)
      .slice()
      .sort((a, b) => ((b.minStock ?? 0) - b.qtyOnHand) - ((a.minStock ?? 0) - a.qtyOnHand))
      .slice(0, 5)
      .map((p) => ({ name: p.name, sku: p.sku ?? undefined, qtyOnHand: p.qtyOnHand, minStock: p.minStock ?? 0 }));
  }

  return {
    totalProducts,
    lowStockCount,
    outOfStockCount,
    inactiveProductsCount,
    inventoryValueEstimate,
    topRisks,
    generatedAt: sources.generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

const toInventoryRisk = (p: InventoryProductRowInput): CopilotInventoryTopRisk => ({
  name: p.name,
  sku: p.sku ?? undefined,
  qtyOnHand: p.qtyOnHand,
  minStock: p.minStock ?? 0,
});

// Ratio of stock to its minimum (0 for out-of-stock, Infinity when no minimum is set and stock exists).
const stockRatio = (p: InventoryProductRowInput): number => {
  const min = p.minStock ?? 0;
  if (min <= 0) return p.qtyOnHand <= 0 ? 0 : Number.POSITIVE_INFINITY;
  return p.qtyOnHand / min;
};

// Builds read-only inventory intelligence from ALREADY-loaded product rows + the computed snapshot. Pure
// analysis only — no bridge call, no mutation, no invented data. Every list is capped at 3 items and may be
// empty; empty product rows → all empty.
export function buildInventoryIntelligence(
  products: InventoryProductRowInput[],
  snapshot: CopilotInventoryAnalysisSnapshot | null,
  generatedAt: string,
): CopilotInventoryIntelligence {
  const list = products ?? [];

  const outOfStock = list.filter((p) => p.qtyOnHand <= 0).slice(0, 3).map(toInventoryRisk);

  const lowStock = list.filter((p) => p.qtyOnHand > 0 && isLowStock(p)).slice(0, 3).map(toInventoryRisk);

  const criticalStock = list
    .filter((p) => p.qtyOnHand <= 0 || isLowStock(p))
    .slice()
    .sort((a, b) => {
      const aOut = a.qtyOnHand <= 0 ? 1 : 0;
      const bOut = b.qtyOnHand <= 0 ? 1 : 0;
      return (bOut - aOut) || (stockRatio(a) - stockRatio(b));
    })
    .slice(0, 3)
    .map(toInventoryRisk);

  const reorderCandidates = list
    .filter((p) => {
      const min = p.minStock ?? 0;
      const belowMin = min > 0 && p.qtyOnHand <= min;
      const ro = p.reorderQty;
      const belowReorder = ro !== null && ro !== undefined && p.qtyOnHand <= ro;
      return belowMin || belowReorder;
    })
    .slice()
    .sort((a, b) => stockRatio(a) - stockRatio(b))
    .slice(0, 3)
    .map(toInventoryRisk);

  const inactiveProducts: CopilotInventoryInactiveProduct[] = list
    .filter((p) => p.isActive === 0)
    .slice(0, 3)
    .map((p) => {
      const hasCost = p.costPrice !== null && p.costPrice !== undefined;
      return {
        name: p.name,
        sku: p.sku ?? undefined,
        qtyOnHand: p.qtyOnHand,
        estimatedValue: hasCost ? round2(p.qtyOnHand * (p.costPrice ?? 0)) : undefined,
      };
    });

  let inventoryValueEstimate: number | undefined = snapshot?.inventoryValueEstimate;
  if (inventoryValueEstimate === undefined) {
    const anyCost = list.some((p) => p.costPrice !== null && p.costPrice !== undefined);
    if (anyCost) {
      inventoryValueEstimate = round2(list.reduce((sum, p) => sum + p.qtyOnHand * (p.costPrice ?? 0), 0));
    }
  }

  return {
    criticalStock,
    outOfStock,
    lowStock,
    reorderCandidates,
    inactiveProducts,
    inventoryValueEstimate,
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

const hasReliableCost = (r: ProductProfitRowInput): boolean =>
  r.avgPurchaseCost !== null && r.avgPurchaseCost !== undefined ||
  r.productCost !== null && r.productCost !== undefined ||
  r.unitCost !== null && r.unitCost !== undefined;

// Shared, pure derivations so the snapshot and the candidate list always agree on cost/profit/confidence.
const deriveProfitCostPrice = (r: ProductProfitRowInput): number => r.avgPurchaseCost ?? r.productCost ?? r.unitCost ?? 0;
const deriveProfitGross = (r: ProductProfitRowInput, costPrice: number): number =>
  r.profit !== undefined ? r.profit : round2(r.salePrice - costPrice);
function deriveProfitConfidence(r: ProductProfitRowInput): CopilotReadOnlyConfidence {
  if (r.warnings && r.warnings.length > 0) return 'low';
  if (r.avgPurchaseCost !== null && r.avgPurchaseCost !== undefined) return 'high';
  if (r.productCost !== null && r.productCost !== undefined) return 'medium';
  return 'low';
}

// Builds a read-only product-profit snapshot. If no product is selected, uses the first reliable row (or the
// first available). Returns null when there is no row at all — the caller then falls back to the local
// preview. Never invents product data.
export function buildProductProfitSnapshot(
  rows: ProductProfitRowInput[],
  generatedAt: string,
  selectedProductId?: string,
): CopilotProductProfitSnapshot | null {
  const list = rows ?? [];
  if (list.length === 0) return null;

  const pick = selectedProductId
    ? list.find((r) => r.productId === selectedProductId) ?? list[0]
    : list.find((r) => r.salePrice > 0 && hasReliableCost(r) && (!r.warnings || r.warnings.length === 0)) ?? list[0];

  const costPrice = deriveProfitCostPrice(pick);
  return {
    productId: pick.productId,
    productName: pick.name,
    salePrice: pick.salePrice,
    costPrice,
    grossProfit: deriveProfitGross(pick, costPrice),
    marginPercent: pick.profitMarginPct,
    confidence: deriveProfitConfidence(pick),
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

// Builds the read-only candidate list the user picks from. Empty rows → []. No invented data. Sorted so the
// most useful choices surface first: valid product names, then higher confidence, then higher gross profit.
export function buildProductProfitCandidates(rows: ProductProfitRowInput[]): CopilotProductProfitCandidate[] {
  const list = rows ?? [];
  const candidates: CopilotProductProfitCandidate[] = list.map((r) => {
    const costPrice = deriveProfitCostPrice(r);
    return {
      productId: r.productId,
      productName: r.name,
      salePrice: r.salePrice,
      costPrice,
      grossProfit: deriveProfitGross(r, costPrice),
      marginPercent: r.profitMarginPct,
      confidence: deriveProfitConfidence(r),
    };
  });
  const confRank: Record<CopilotReadOnlyConfidence, number> = { high: 3, medium: 2, low: 1 };
  const nameValid = (c: CopilotProductProfitCandidate): number => (c.productName && c.productName.trim().length > 0 ? 1 : 0);
  return candidates.sort((a, b) =>
    (nameValid(b) - nameValid(a)) ||
    (confRank[b.confidence] - confRank[a.confidence]) ||
    (b.grossProfit - a.grossProfit),
  );
}

// Builds read-only product-profit intelligence from ALREADY-built candidates. Pure analysis only — no bridge
// call, no mutation, no invented data. Every list is capped at 3 items and may be empty.
export function buildProductProfitIntelligence(
  candidates: CopilotProductProfitCandidate[],
  generatedAt: string,
): CopilotProductProfitIntelligence {
  const list = candidates ?? [];

  const topProfitable = list
    .slice()
    .sort((a, b) => (b.grossProfit - a.grossProfit) || (b.marginPercent - a.marginPercent))
    .slice(0, 3);

  const weakMargin = list
    .filter((c) => c.marginPercent <= 10 || c.grossProfit <= 0)
    .sort((a, b) => (a.marginPercent - b.marginPercent) || (a.grossProfit - b.grossProfit))
    .slice(0, 3);

  const priceReviewCandidates = list
    .filter((c) => c.marginPercent <= 15 || c.confidence === 'low')
    .sort((a, b) => (a.marginPercent - b.marginPercent))
    .slice(0, 3);

  const lowConfidence = list
    .filter((c) => c.confidence === 'low')
    .slice(0, 3);

  return {
    topProfitable,
    weakMargin,
    priceReviewCandidates,
    lowConfidence,
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

// Builds a read-only, ADVISORY pricing suggestion for one product from an already-built profit candidate.
// Pure — no bridge call, no mutation, no price update, no invented data. Returns null when there is no
// candidate or no sale price. When cost is missing or confidence is low, it stays conservative and flags the
// uncertainty instead of aggressively raising the price.
export function buildPricingSuggestionForCandidate(
  candidate: CopilotProductProfitCandidate | null | undefined,
  generatedAt: string,
): CopilotPricingSuggestion | null {
  if (!candidate || !(candidate.salePrice > 0)) return null;

  const currentSalePrice = candidate.salePrice;
  const cost = candidate.costPrice;
  const costExists = cost > 0;
  const currentMarginPercent = candidate.marginPercent;
  const grossProfit = candidate.grossProfit;
  const confidence = candidate.confidence;

  const minimumSafePrice = costExists ? round2(cost * 1.10) : undefined;
  const targetPrice = costExists ? round2(cost * 1.25) : currentSalePrice;

  let suggestedPrice: number | undefined;
  if (confidence !== 'low' && costExists) {
    if (currentMarginPercent <= 10) suggestedPrice = round2(Math.max(currentSalePrice, targetPrice ?? currentSalePrice));
    else if (currentMarginPercent <= 15) suggestedPrice = round2(Math.max(currentSalePrice, cost * 1.20));
    else suggestedPrice = currentSalePrice;
  } else {
    // Low confidence or missing cost → conservative: keep current, only lift to the safe floor if below it.
    suggestedPrice = costExists && minimumSafePrice !== undefined && currentSalePrice < minimumSafePrice
      ? minimumSafePrice
      : currentSalePrice;
  }

  const expectedMarginPercent = costExists && suggestedPrice !== undefined && suggestedPrice > 0
    ? round2(((suggestedPrice - cost) / suggestedPrice) * 100)
    : undefined;

  let reason: string;
  if (!costExists) reason = 'بيانات التكلفة غير متوفرة';
  else if (confidence === 'low') reason = 'تكلفة غير مؤكدة';
  else if (grossProfit <= 0 || currentMarginPercent <= 10) reason = 'الهامش ضعيف';
  else if (currentMarginPercent <= 15) reason = 'الهامش قريب من الحد';
  else reason = 'السعر يبدو مقبولًا';

  let riskLabel: CopilotPricingRiskLabel;
  if (!costExists) riskLabel = 'غير مؤكد';
  else if (grossProfit <= 0 || currentMarginPercent <= 10) riskLabel = 'مرتفع';
  else if (currentMarginPercent <= 15 || confidence === 'low') riskLabel = 'متوسط';
  else riskLabel = 'منخفض';

  return {
    productId: candidate.productId,
    productName: candidate.productName,
    currentSalePrice,
    costPrice: costExists ? cost : undefined,
    currentMarginPercent,
    minimumSafePrice,
    suggestedPrice,
    targetPrice,
    expectedMarginPercent,
    reason,
    riskLabel,
    confidence,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
    generatedAt,
  };
}

// Optional: read-only pricing suggestions across several candidates. Pure; skips candidates with no
// suggestion. Never invents data.
export function buildPricingSuggestions(
  candidates: CopilotProductProfitCandidate[],
  generatedAt: string,
): CopilotPricingSuggestion[] {
  return (candidates ?? [])
    .map((c) => buildPricingSuggestionForCandidate(c, generatedAt))
    .filter((s): s is CopilotPricingSuggestion => s !== null);
}

// Builds a read-only customer intelligence snapshot from one already-loaded customer read row. Pure — no
// bridge call, no mutation, no WhatsApp, no follow-up creation, no payment/ledger. Returns null when there
// is no identifiable customer. Follow-ups and alerts are TEXT ONLY. Never invents totals.
export function buildCustomerIntelligenceSnapshot(
  input: CopilotCustomerRowInput | null | undefined,
  generatedAt: string,
): CopilotCustomerIntelligenceSnapshot | null {
  if (!input || (input.name === undefined && input.id === undefined)) return null;

  const balance = typeof input.balance === 'number' ? input.balance : 0;
  const creditLimit = input.creditLimit;
  const overLimit = creditLimit !== null && creditLimit !== undefined && creditLimit > 0 && balance >= creditLimit;

  let riskLevel: CopilotCustomerRiskLevel;
  if (balance > 0) riskLevel = overLimit ? 'مرتفع' : 'متوسط';
  else riskLevel = input.lastInvoiceDate ? 'منخفض' : 'غير مؤكد';

  const suggestedFollowups: string[] = [];
  if (balance > 0) suggestedFollowups.push('راجع رصيد العميل قبل أي بيع جديد');
  suggestedFollowups.push('يمكن مراجعة آخر فواتير العميل');
  suggestedFollowups.push('يمكن التواصل يدويًا إذا لزم الأمر');

  const alerts: string[] = [];
  if (balance > 0) alerts.push('يوجد رصيد مستحق على العميل');
  if (overLimit) alerts.push('تجاوز حد الائتمان');
  if (input.isActive === 0) alerts.push('حساب العميل غير نشط');

  return {
    customerId: input.id,
    customerName: input.name,
    phone: input.phone ?? undefined,
    totalPurchases: input.totalPurchases,
    invoiceCount: input.invoiceCount,
    outstandingBalance: typeof input.balance === 'number' ? round2(input.balance) : undefined,
    lastInvoiceDate: input.lastInvoiceDate ?? undefined,
    lastInvoiceTotal: input.lastInvoiceTotal,
    lastActivityLabel: input.lastActivityLabel,
    riskLevel,
    suggestedFollowups: suggestedFollowups.slice(0, 3),
    alerts: alerts.slice(0, 3),
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

const REORDER_PRIORITY_RANK: Record<CopilotReorderPriority, number> = { مرتفع: 3, متوسط: 2, منخفض: 1 };

// Builds a read-only reorder DRAFT preview from ALREADY-loaded inventory product rows (+ optional inventory
// intelligence used only as a fallback source). Pure — no bridge call, no mutation, no purchase order, no
// supplier action, no invented data. A product is a candidate when it is out of stock, at/below its minimum,
// or at/below its reorder point. suggestedQty is at least 1; estimatedValue is present only when a real cost
// exists. Capped at 5 items, highest priority first.
export function buildReorderDraftPreview(
  products: InventoryProductRowInput[],
  inventoryIntelligence: CopilotInventoryIntelligence | null,
  generatedAt: string,
): CopilotReorderDraftPreview {
  const list = products ?? [];
  const items: CopilotReorderDraftItem[] = [];

  for (const p of list) {
    const qty = p.qtyOnHand;
    const min = p.minStock;
    const ro = p.reorderQty;
    const hasMin = min !== null && min !== undefined && min > 0;
    const hasReorder = ro !== null && ro !== undefined && ro > 0;
    const outOfStock = qty <= 0;
    const belowMin = hasMin && qty <= (min as number);
    const belowReorder = hasReorder && qty <= (ro as number);
    if (!(outOfStock || belowMin || belowReorder)) continue;

    let suggestedQty: number;
    if (hasReorder && (ro as number) > qty) suggestedQty = (ro as number) - qty;
    else if (hasMin && (min as number) > qty) suggestedQty = (min as number) - qty;
    else if (outOfStock) suggestedQty = hasMin ? (min as number) : hasReorder ? (ro as number) : 1;
    else suggestedQty = 1;
    suggestedQty = Math.max(1, Math.round(suggestedQty));

    const priority: CopilotReorderPriority = outOfStock ? 'مرتفع' : belowMin ? 'متوسط' : 'منخفض';
    const reason = outOfStock ? 'نفد المخزون' : belowMin ? 'الكمية أقل من الحد الأدنى' : 'قريب من نقطة إعادة الطلب';

    const hasCost = p.costPrice !== null && p.costPrice !== undefined;
    const estimatedValue = hasCost ? round2(suggestedQty * (p.costPrice ?? 0)) : undefined;

    items.push({
      productId: p.productId ?? p.id,
      productName: p.name,
      sku: p.sku ?? undefined,
      qtyOnHand: qty,
      minStock: hasMin ? (min as number) : undefined,
      reorderQty: hasReorder ? (ro as number) : undefined,
      suggestedQty,
      reason,
      priority,
      estimatedValue,
    });
  }

  // Fallback: if the product rows yield nothing but inventory intelligence already flagged reorder
  // candidates, surface those (cost unknown → no estimated value; never invented).
  if (items.length === 0 && inventoryIntelligence) {
    for (const r of inventoryIntelligence.reorderCandidates) {
      const outOfStock = r.qtyOnHand <= 0;
      const belowMin = r.minStock > 0 && r.qtyOnHand <= r.minStock;
      const suggestedQty = Math.max(1, Math.round(r.minStock > r.qtyOnHand ? r.minStock - r.qtyOnHand : 1));
      items.push({
        productName: r.name,
        sku: r.sku,
        qtyOnHand: r.qtyOnHand,
        minStock: r.minStock > 0 ? r.minStock : undefined,
        suggestedQty,
        reason: outOfStock ? 'نفد المخزون' : belowMin ? 'الكمية أقل من الحد الأدنى' : 'قريب من نقطة إعادة الطلب',
        priority: outOfStock ? 'مرتفع' : belowMin ? 'متوسط' : 'منخفض',
      });
    }
  }

  items.sort((a, b) => (REORDER_PRIORITY_RANK[b.priority] - REORDER_PRIORITY_RANK[a.priority]) || (a.qtyOnHand - b.qtyOnHand));
  const limited = items.slice(0, 5);

  const anyValue = limited.some((i) => i.estimatedValue !== undefined);
  const totalEstimatedValue = anyValue
    ? round2(limited.reduce((sum, i) => sum + (i.estimatedValue ?? 0), 0))
    : undefined;

  return {
    items: limited,
    totalEstimatedValue,
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

export type CopilotSupplierRiskLevel = 'منخفض' | 'متوسط' | 'مرتفع' | 'غير مؤكد';

// Phase 136: a read-only supplier candidate, mapped ONLY from real supplier read rows. Name/phone are never
// invented; riskLevel stays 'غير مؤكد' unless real activity data (e.g. balance) is present. notes are
// read-only text taken verbatim from the supplier row.
export interface CopilotSupplierCandidate {
  supplierId?: string;
  supplierName: string;
  phone?: string;
  riskLevel: CopilotSupplierRiskLevel;
  notes: string[];
}

// A product line that may need a supplier review — derived ONLY from the already-built reorder draft.
export interface CopilotSupplierReviewItem {
  productName: string;
  sku?: string;
  suggestedQty?: number;
  reason: string;
  priority: CopilotReorderPriority;
}

// Phase 136: read-only SUPPLIER intelligence. When real supplier rows are available it maps them (real-read);
// otherwise it is fallback-only, built purely from the reorder draft — suppliers stays empty and NO supplier
// data is invented. It NEVER sends to a supplier, creates a purchase order, or mutates supplier data.
export interface CopilotSupplierIntelligence {
  suppliers: CopilotSupplierCandidate[];
  productsNeedingSupplierReview: CopilotSupplierReviewItem[];
  notes: string[];
  followupIdeas: string[];
  bridgeStatus: 'real-read' | 'fallback-only';
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

// Structural subset of a wired supplier read row (suppliers:list). Declared locally — no imports.
export interface CopilotSupplierRowInput {
  id?: string;
  name?: string;
  phone?: string | null;
  whatsapp?: string | null;
  balance?: number;
  notes?: string | null;
  isActive?: number;
}

// Builds read-only supplier intelligence. Pure — no bridge call, no mutation, no supplier send, no purchase
// order, no invented data. If real supplier rows are supplied it maps name/phone/notes verbatim (real-read);
// with no rows it is fallback-only (suppliers = [], explicit "no safe supplier data" note). The
// products-needing-review list is derived ONLY from the already-built reorder draft (capped at 5). Notes and
// follow-up ideas are TEXT ONLY and capped at 3.
export function buildSupplierIntelligence(
  input: CopilotSupplierRowInput[] | null | undefined,
  reorderDraft: CopilotReorderDraftPreview | null | undefined,
  generatedAt: string,
): CopilotSupplierIntelligence {
  const rows = (input ?? []).filter((r) => r && typeof r.name === 'string' && r.name.trim().length > 0);
  const hasReal = rows.length > 0;

  const suppliers: CopilotSupplierCandidate[] = hasReal
    ? rows.slice(0, 5).map((r) => {
        const balance = typeof r.balance === 'number' ? r.balance : undefined;
        // Only real activity data (balance) informs risk; otherwise it stays unknown. Never invented.
        let riskLevel: CopilotSupplierRiskLevel = 'غير مؤكد';
        if (balance !== undefined) riskLevel = balance > 0 ? 'متوسط' : 'منخفض';
        const noteText = typeof r.notes === 'string' ? r.notes.trim() : '';
        return {
          supplierId: r.id,
          supplierName: (r.name as string).trim(),
          phone: r.phone ?? undefined,
          riskLevel,
          notes: noteText.length > 0 ? [noteText] : [],
        };
      })
    : [];

  const draftItems = reorderDraft?.items ?? [];
  const productsNeedingSupplierReview: CopilotSupplierReviewItem[] = draftItems.slice(0, 5).map((it) => ({
    productName: it.productName,
    sku: it.sku,
    suggestedQty: it.suggestedQty,
    reason: it.reason,
    priority: it.priority,
  }));

  const notes: string[] = [];
  const followupIdeas: string[] = [];
  if (!hasReal) {
    notes.push('لا توجد بيانات مورد آمنة متاحة');
    followupIdeas.push('مراجعة المورد مطلوبة يدويًا');
  } else {
    notes.push('تمت قراءة بيانات الموردين المتاحة');
    followupIdeas.push('يمكن مراجعة أرصدة الموردين قبل أي طلب');
  }
  if (productsNeedingSupplierReview.length > 0) {
    followupIdeas.push('يمكن مطابقة المنتجات المقترحة مع الموردين يدويًا');
  }

  return {
    suppliers,
    productsNeedingSupplierReview,
    notes: notes.slice(0, 3),
    followupIdeas: followupIdeas.slice(0, 3),
    bridgeStatus: hasReal ? 'real-read' : 'fallback-only',
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

// A high-value invoice line — mapped ONLY from real recent-sale rows. Never invented.
export interface CopilotSalesHighValueInvoice {
  invoiceId?: string;
  label?: string;
  total?: number;
  date?: string;
}

// Phase 137: read-only SALES intelligence. Built from ALREADY-loaded safe read data (the dashboard summary
// carried by the inventory_analysis reads). Real totals/counts/dates only; when no safe sales data is present
// it is fallback-only and invents nothing. It NEVER creates a sale/invoice, checks out, applies a
// discount/return/refund, or mutates payment/cashbox.
export interface CopilotSalesIntelligence {
  totalSales?: number;
  invoiceCount?: number;
  averageInvoiceValue?: number;
  lastSaleDate?: string;
  highValueInvoices: CopilotSalesHighValueInvoice[];
  opportunities: string[];
  alerts: string[];
  bridgeStatus: 'real-read' | 'fallback-only';
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

// Structural subset of the wired dashboard-summary read (dashboard:summary). Declared locally — no imports.
export interface CopilotSalesRecentInvoiceInput {
  invoiceNo?: string;
  total?: number;
  createdAt?: string;
}
export interface CopilotSalesReadInput {
  totalSales?: number;
  invoiceCount?: number;
  recentSales?: CopilotSalesRecentInvoiceInput[];
}

// Builds read-only sales intelligence from an already-loaded safe read summary. Pure — no bridge call, no
// mutation, no sale/checkout/payment, no invented data. averageInvoiceValue is derived only when both total
// and a positive invoice count exist. highValueInvoices come only from real recent-sale rows. With no safe
// sales data it is fallback-only (all numeric fields undefined, explicit "no safe sales data" alert). Lists
// are capped at 3.
export function buildSalesIntelligence(
  input: CopilotSalesReadInput | null | undefined,
  generatedAt: string,
): CopilotSalesIntelligence {
  const totalSales = typeof input?.totalSales === 'number' ? input.totalSales : undefined;
  const invoiceCount = typeof input?.invoiceCount === 'number' ? input.invoiceCount : undefined;
  const recent = (input?.recentSales ?? []).filter(
    (r) => r && (typeof r.total === 'number' || typeof r.createdAt === 'string'),
  );
  const hasReal = totalSales !== undefined || invoiceCount !== undefined || recent.length > 0;

  if (!hasReal) {
    return {
      highValueInvoices: [],
      opportunities: ['مراجعة المبيعات مطلوبة يدويًا'],
      alerts: ['لا توجد بيانات مبيعات آمنة متاحة'],
      bridgeStatus: 'fallback-only',
      generatedAt,
      safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
    };
  }

  const averageInvoiceValue =
    totalSales !== undefined && invoiceCount !== undefined && invoiceCount > 0
      ? round2(totalSales / invoiceCount)
      : undefined;

  // recentSales arrive newest-first; the first row carrying a date is the last sale activity.
  const lastSaleDate = recent.find((r) => typeof r.createdAt === 'string')?.createdAt;

  const highValueInvoices: CopilotSalesHighValueInvoice[] = recent
    .filter((r) => typeof r.total === 'number')
    .slice()
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
    .slice(0, 3)
    .map((r) => ({ invoiceId: r.invoiceNo, label: r.invoiceNo, total: r.total, date: r.createdAt }));

  const opportunities: string[] = [];
  if (highValueInvoices.length > 0) opportunities.push('يمكن مراجعة الفواتير مرتفعة القيمة');
  opportunities.push('يمكن متابعة نشاط البيع بانتظام');

  const alerts: string[] = [];
  if (invoiceCount === 0) alerts.push('لا توجد فواتير في هذه القراءة');
  if (totalSales === 0) alerts.push('لا توجد مبيعات في هذه القراءة');

  return {
    totalSales,
    invoiceCount,
    averageInvoiceValue,
    lastSaleDate,
    highValueInvoices,
    opportunities: opportunities.slice(0, 3),
    alerts: alerts.slice(0, 3),
    bridgeStatus: 'real-read',
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

export type CopilotCashPressureLabel = 'منخفض' | 'متوسط' | 'مرتفع' | 'غير مؤكد';

// Phase 138: read-only FINANCE / CASHBOX intelligence. Built from ALREADY-loaded safe read data (the
// dashboard summary carried by the inventory_analysis reads). Real balances/totals only; when no safe finance
// data is present it is fallback-only and invents nothing. It NEVER creates a payment, a cashbox entry, an
// expense/income, a financial entry, or a sale/checkout, and it never mutates the customer ledger.
export interface CopilotFinanceCashboxIntelligence {
  cashboxBalance?: number;
  todaySales?: number;
  todayExpenses?: number;
  todayNet?: number;
  availableCash?: number;
  cashPressure: CopilotCashPressureLabel;
  alerts: string[];
  opportunities: string[];
  bridgeStatus: 'real-read' | 'fallback-only';
  generatedAt: string;
  safetyLabel: typeof COPILOT_READONLY_SAFETY_LABEL;
}

// Structural subset of the wired dashboard-summary read (dashboard:summary). Declared locally — no imports.
export interface CopilotFinanceReadInput {
  cashboxBalance?: number;
  mainCashboxBalance?: number;
  walletBalance?: number;
  todaySales?: number;
  todayExpenses?: number;
  todayNet?: number;
  availableCash?: number;
}

// Builds read-only finance/cashbox intelligence from an already-loaded safe read summary. Pure — no bridge
// call, no mutation, no payment/cashbox/expense/income/ledger creation, no invented balances. todayNet is
// computed as todaySales - todayExpenses ONLY when both exist (otherwise it falls back to a provided net).
// With no safe finance data it is fallback-only (all numeric fields undefined, explicit "no safe finance
// data" alert + "manual review" opportunity). Alerts/opportunities are TEXT ONLY and capped at 3.
export function buildFinanceCashboxIntelligence(
  input: CopilotFinanceReadInput | null | undefined,
  generatedAt: string,
): CopilotFinanceCashboxIntelligence {
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

  const cashboxBalance = num(input?.cashboxBalance) ?? num(input?.mainCashboxBalance);
  const todaySales = num(input?.todaySales);
  const todayExpenses = num(input?.todayExpenses);
  const availableCash = num(input?.availableCash) ?? cashboxBalance;

  let todayNet: number | undefined;
  if (todaySales !== undefined && todayExpenses !== undefined) todayNet = round2(todaySales - todayExpenses);
  else todayNet = num(input?.todayNet);

  const hasReal =
    cashboxBalance !== undefined ||
    todaySales !== undefined ||
    todayExpenses !== undefined ||
    todayNet !== undefined ||
    availableCash !== undefined;

  if (!hasReal) {
    return {
      cashPressure: 'غير مؤكد',
      alerts: ['لا توجد بيانات مالية آمنة متاحة'],
      opportunities: ['مراجعة الوضع المالي مطلوبة يدويًا'],
      bridgeStatus: 'fallback-only',
      generatedAt,
      safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
    };
  }

  // Cash pressure is derived ONLY from real fields — never invented. High when cash is negative or below
  // today's expenses; medium when expenses are heavy vs sales or the net is negative; low when stable.
  const cashRef = availableCash ?? cashboxBalance;
  let cashPressure: CopilotCashPressureLabel = 'غير مؤكد';
  if (cashRef !== undefined && cashRef < 0) cashPressure = 'مرتفع';
  else if (cashRef !== undefined && todayExpenses !== undefined && todayExpenses > 0 && cashRef < todayExpenses) cashPressure = 'مرتفع';
  else if (todaySales !== undefined && todayExpenses !== undefined && todaySales > 0 && todayExpenses > todaySales * 0.7) cashPressure = 'متوسط';
  else if (todayNet !== undefined && todayNet < 0) cashPressure = 'متوسط';
  else if (cashRef !== undefined || todayNet !== undefined) cashPressure = 'منخفض';

  const alerts: string[] = [];
  if (cashRef !== undefined && cashRef < 0) alerts.push('رصيد الخزنة سالب');
  if (todayNet !== undefined && todayNet < 0) alerts.push('صافي اليوم سالب');
  if (cashPressure === 'مرتفع') alerts.push('ضغط نقدي مرتفع');
  else if (cashPressure === 'متوسط') alerts.push('ضغط نقدي متوسط');

  const opportunities: string[] = [];
  if (todayNet !== undefined && todayNet > 0) opportunities.push('الأداء المالي اليومي إيجابي');
  if (cashPressure === 'مرتفع' || cashPressure === 'متوسط') opportunities.push('يمكن مراجعة المصروفات لتقليل الضغط النقدي');
  opportunities.push('يمكن متابعة السيولة والخزنة بانتظام');

  return {
    cashboxBalance,
    todaySales,
    todayExpenses,
    todayNet,
    availableCash,
    cashPressure,
    alerts: alerts.slice(0, 3),
    opportunities: opportunities.slice(0, 3),
    bridgeStatus: 'real-read',
    generatedAt,
    safetyLabel: COPILOT_READONLY_SAFETY_LABEL,
  };
}

// Optional: read-only compact customer candidates for a picker. Pure; skips rows with no name. Never
// invents data.
export function buildCustomerCandidates(rows: CopilotCustomerRowInput[]): CopilotCustomerCandidate[] {
  return (rows ?? [])
    .filter((r) => r.name !== undefined && r.name.trim().length > 0)
    .slice(0, 5)
    .map((r) => ({
      customerId: r.id,
      customerName: r.name as string,
      phone: r.phone ?? undefined,
      outstandingBalance: typeof r.balance === 'number' ? round2(r.balance) : undefined,
      lastActivityLabel: r.lastActivityLabel,
      confidence: (r.name && r.name.trim().length > 0 && typeof r.balance === 'number' ? 'high' : 'low') as CopilotReadOnlyConfidence,
    }));
}
