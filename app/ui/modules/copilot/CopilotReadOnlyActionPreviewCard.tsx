import { useState } from 'react';
import type { CopilotReadOnlyActionPilot } from './copilotReadOnlyActionPilot';
import { CopilotReadOnlyActionResultCard } from './CopilotReadOnlyActionResultCard';
import { useCopilotReadOnlyDataSnapshot, type CopilotReadOnlyIntent, type CopilotReadOnlySnapshot } from './useCopilotReadOnlyDataSnapshot';
import type { CopilotProductProfitIntelligence, CopilotInventoryIntelligence, CopilotReorderDraftPreview, CopilotSupplierIntelligence, CopilotSalesIntelligence, CopilotFinanceCashboxIntelligence, CopilotPricingSuggestion, CopilotCustomerIntelligenceSnapshot, CopilotCustomerCandidate } from './copilotReadOnlyDataContracts';

// Phase 117N / 122B: DAMAN Copilot read-only action PREVIEW card. Supported (read-only) intents get a
// "عرض المعاينة" button. Clicking it now attempts a REAL read-only snapshot via the click-gated hook (which
// calls only wired read bridges); while loading it shows "جاري قراءة البيانات", on success it shows the real
// snapshot, and on error/empty it shows "تعذر قراءة البيانات الآن" and keeps the LOCAL preview as fallback.
// Every other intent is blocked with no execution button. No mutation, no backend, no execution here — the
// card itself never touches window.daman (the hook does).

const CONFIDENCE_LABEL: Record<string, string> = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };

// Phase 126: read-only product-profit intelligence sections. Rendered only when a section has items.
const INTELLIGENCE_SECTIONS: Array<{ key: 'topProfitable' | 'weakMargin' | 'priceReviewCandidates' | 'lowConfidence'; label: string }> = [
  { key: 'topProfitable', label: 'أعلى المنتجات ربحًا' },
  { key: 'weakMargin', label: 'منتجات هامشها ضعيف' },
  { key: 'priceReviewCandidates', label: 'منتجات تحتاج مراجعة سعر' },
  { key: 'lowConfidence', label: 'تكلفة غير مؤكدة' },
];

// Phase 128: read-only inventory intelligence risk sections. Rendered only when a section has items.
const INVENTORY_INTEL_SECTIONS: Array<{ key: 'criticalStock' | 'outOfStock' | 'lowStock' | 'reorderCandidates'; label: string }> = [
  { key: 'criticalStock', label: 'أخطر المنتجات' },
  { key: 'outOfStock', label: 'نفد المخزون' },
  { key: 'lowStock', label: 'منخفض المخزون' },
  { key: 'reorderCandidates', label: 'مرشح لإعادة الطلب' },
];

function CopilotReadOnlySnapshotBlock({ snapshot }: { snapshot: CopilotReadOnlySnapshot }) {
  if (snapshot.kind === 'inventory') {
    const d = snapshot.data;
    return (
      <div className="mt-2 space-y-0.5 rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-[10px] text-emerald-100">
        <div>إجمالي المنتجات: {d.totalProducts}</div>
        <div>منخفض المخزون: {d.lowStockCount}</div>
        <div>نفد المخزون: {d.outOfStockCount}</div>
        <div>منتجات غير نشطة: {d.inactiveProductsCount}</div>
        {d.inventoryValueEstimate !== undefined ? <div>قيمة المخزون التقديرية: {d.inventoryValueEstimate}</div> : null}
        {d.topRisks.length > 0 ? (
          <div className="pt-0.5">
            <div className="text-emerald-200/70">أعلى المخاطر</div>
            {d.topRisks.map((r, i) => <div key={`${r.name}-${i}`} className="text-emerald-100/90">• {r.name} ({r.qtyOnHand}/{r.minStock})</div>)}
          </div>
        ) : null}
        <div className="pt-0.5 text-[9px] text-emerald-200/80">{d.safetyLabel}</div>
        <div className="text-[9px] text-slate-400">لا يوجد تعديل على البيانات</div>
      </div>
    );
  }
  const d = snapshot.data;
  return (
    <div className="mt-2 space-y-0.5 rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-[10px] text-emerald-100">
      <div>المنتج: {d.productName}</div>
      <div>سعر البيع: {d.salePrice}</div>
      <div>التكلفة: {d.costPrice}</div>
      <div>الربح: {d.grossProfit}</div>
      <div>هامش الربح: {d.marginPercent}%</div>
      <div>درجة الثقة: {CONFIDENCE_LABEL[d.confidence] ?? d.confidence}</div>
      <div className="pt-0.5 text-[9px] text-emerald-200/80">{d.safetyLabel}</div>
      <div className="text-[9px] text-slate-400">لا يوجد تعديل على البيانات</div>
    </div>
  );
}

export function CopilotReadOnlyActionPreviewCard({ pilot }: { pilot: CopilotReadOnlyActionPilot }) {
  const [shown, setShown] = useState(false);
  const [customerShown, setCustomerShown] = useState(false);
  const { status, snapshot, candidates, intelligence, inventoryIntelligence, reorderDraft, supplierIntelligence, salesIntelligence, financeCashboxIntelligence, pricingSuggestion, customerIntelligence, customerCandidates, loadSnapshot, selectProduct, selectCustomer } = useCopilotReadOnlyDataSnapshot();

  if (!pilot.supported) {
    const isCustomer = pilot.sourceIntent === 'customer_followup';
    return (
      <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2 text-right" dir="rtl">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-300">{pilot.title}</span>
          <span className="rounded-full border border-rose-700/40 px-1.5 py-0.5 text-[9px] text-rose-200">غير مدعوم للتنفيذ الآن</span>
        </div>
        <div className="mt-1 text-[10px] text-amber-200/80">هذا الأمر يحتاج مرحلة تنفيذ منفصلة</div>
        <div className="mt-0.5 text-[9px] text-slate-500">لا يوجد تنفيذ في هذه المرحلة</div>
        {isCustomer ? (
          <div className="mt-2 border-t border-slate-800 pt-2">
            <div className="text-[10px] font-bold text-cyan-200/80">تحليل عميل</div>
            {!customerShown ? (
              <button type="button" onClick={() => { setCustomerShown(true); void loadSnapshot('customer_intelligence'); }} className="mt-1 rounded-lg bg-cyan-600 px-2 py-1 text-[10px] font-bold text-white">عرض المعاينة</button>
            ) : (
              <div>
                {status === 'loading' ? <div className="mt-2 text-[10px] text-slate-400">جاري قراءة البيانات</div> : null}
                {status === 'ready' && customerIntelligence ? <CopilotReadOnlyCustomerIntelligenceBlock intelligence={customerIntelligence} candidates={customerCandidates} onSelect={selectCustomer} /> : null}
                {status === 'error' || status === 'empty' ? (
                  <div className="mt-2">
                    <div className="text-[10px] text-amber-200/80">تعذر قراءة البيانات الآن</div>
                    {pilot.resultPreview ? <div className="mt-2"><CopilotReadOnlyActionResultCard result={pilot.resultPreview} /></div> : null}
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  const onShow = () => {
    setShown(true);
    void loadSnapshot(pilot.sourceIntent as CopilotReadOnlyIntent);
  };

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">{pilot.title}</span>
        <span className="rounded-full border border-emerald-700/40 px-1.5 py-0.5 text-[9px] text-emerald-200">مدعوم كقراءة فقط</span>
      </div>
      <div className="mt-1 text-[10px] text-slate-500">معاينة قراءة فقط</div>
      {!shown ? (
        <button type="button" onClick={onShow} className="mt-1 rounded-lg bg-cyan-600 px-2 py-1 text-[10px] font-bold text-white">عرض المعاينة</button>
      ) : (
        <div>
          {status === 'loading' ? <div className="mt-2 text-[10px] text-slate-400">جاري قراءة البيانات</div> : null}
          {status === 'ready' && inventoryIntelligence ? <CopilotReadOnlyInventoryIntelligenceBlock intelligence={inventoryIntelligence} /> : null}
          {status === 'ready' && reorderDraft && reorderDraft.items.length > 0 ? <CopilotReadOnlyReorderDraftBlock draft={reorderDraft} /> : null}
          {status === 'ready' && supplierIntelligence ? <CopilotReadOnlySupplierIntelligenceBlock intelligence={supplierIntelligence} /> : null}
          {status === 'ready' && salesIntelligence ? <CopilotReadOnlySalesIntelligenceBlock intelligence={salesIntelligence} /> : null}
          {status === 'ready' && financeCashboxIntelligence ? <CopilotReadOnlyFinanceCashboxIntelligenceBlock intelligence={financeCashboxIntelligence} /> : null}
          {status === 'ready' && intelligence ? <CopilotReadOnlyIntelligenceBlock intelligence={intelligence} /> : null}
          {status === 'ready' && !snapshot && candidates.length > 1 ? (
            <div className="mt-2 space-y-1">
              <div className="text-[10px] font-bold text-cyan-200/80">اختر المنتج</div>
              <div className="text-[9px] text-slate-500">أفضل النتائج</div>
              {candidates.slice(0, 5).map((c) => (
                <div key={c.productId ?? c.productName} className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-1.5 text-right">
                  <div className="text-[10px] font-bold text-slate-100">{c.productName}</div>
                  <div className="mt-0.5 text-[9px] text-slate-400">سعر البيع: {c.salePrice} · التكلفة: {c.costPrice} · هامش الربح: {c.marginPercent}%</div>
                  <div className="text-[9px] text-slate-400">درجة الثقة: {CONFIDENCE_LABEL[c.confidence] ?? c.confidence}</div>
                  <button type="button" onClick={() => selectProduct(c.productId)} className="mt-1 rounded bg-cyan-600 px-2 py-0.5 text-[9px] font-bold text-white">عرض الربح</button>
                </div>
              ))}
            </div>
          ) : null}
          {status === 'ready' && snapshot ? <CopilotReadOnlySnapshotBlock snapshot={snapshot} /> : null}
          {status === 'ready' && pricingSuggestion ? <CopilotReadOnlyPricingBlock suggestion={pricingSuggestion} /> : null}
          {status === 'error' || status === 'empty' ? (
            <div className="mt-2">
              <div className="text-[10px] text-amber-200/80">تعذر قراءة البيانات الآن</div>
              {pilot.resultPreview ? <div className="mt-2"><CopilotReadOnlyActionResultCard result={pilot.resultPreview} /></div> : null}
            </div>
          ) : null}
        </div>
      )}
      <div className="mt-1 text-[9px] text-slate-500">لا يوجد تعديل على البيانات</div>
    </div>
  );
}

// Read-only product-profit intelligence panel. Renders only the sections that have items; purely presents
// already-computed analysis — no bridge call, no mutation, no business action.
function CopilotReadOnlyIntelligenceBlock({ intelligence }: { intelligence: CopilotProductProfitIntelligence }) {
  const sections = INTELLIGENCE_SECTIONS.filter((s) => intelligence[s.key].length > 0);
  if (sections.length === 0) return null;
  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء ربح المنتجات</span>
        <span className="text-[9px] text-emerald-200/80">قراءة فقط</span>
      </div>
      {sections.map((s) => (
        <div key={s.key} className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">{s.label}</div>
          {intelligence[s.key].map((c, i) => (
            <div key={`${c.productId ?? c.productName}-${i}`} className="text-[9px] text-slate-400">
              • {c.productName} · الربح: {c.grossProfit} · هامش الربح: {c.marginPercent}% · درجة الثقة: {CONFIDENCE_LABEL[c.confidence] ?? c.confidence}
            </div>
          ))}
        </div>
      ))}
      <div className="text-[9px] text-slate-500">لا يوجد تعديل على البيانات</div>
    </div>
  );
}

// Read-only inventory intelligence panel. Renders only the sections that have items; purely presents
// already-computed analysis — no bridge call, no mutation, no business action.
function CopilotReadOnlyInventoryIntelligenceBlock({ intelligence }: { intelligence: CopilotInventoryIntelligence }) {
  const riskSections = INVENTORY_INTEL_SECTIONS.filter((s) => intelligence[s.key].length > 0);
  const hasInactive = intelligence.inactiveProducts.length > 0;
  const hasValue = intelligence.inventoryValueEstimate !== undefined;
  if (riskSections.length === 0 && !hasInactive && !hasValue) return null;
  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء المخزون</span>
        <span className="text-[9px] text-emerald-200/80">قراءة فقط</span>
      </div>
      {riskSections.map((s) => (
        <div key={s.key} className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">{s.label}</div>
          {intelligence[s.key].map((r, i) => (
            <div key={`${r.name}-${i}`} className="text-[9px] text-slate-400">• {r.name} ({r.qtyOnHand}/{r.minStock}){r.sku ? ` · ${r.sku}` : ''}</div>
          ))}
        </div>
      ))}
      {hasInactive ? (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">منتجات راكدة</div>
          {intelligence.inactiveProducts.map((p, i) => (
            <div key={`${p.name}-${i}`} className="text-[9px] text-slate-400">• {p.name} ({p.qtyOnHand}){p.estimatedValue !== undefined ? ` · ${p.estimatedValue}` : ''}</div>
          ))}
        </div>
      ) : null}
      {hasValue ? <div className="text-[9px] text-slate-300">قيمة المخزون التقديرية: {intelligence.inventoryValueEstimate}</div> : null}
      <div className="text-[9px] text-slate-500">لا يوجد تعديل على البيانات</div>
    </div>
  );
}

// Phase 134: read-only reorder DRAFT preview. Compact, copy-only summary of what COULD be reordered, computed
// from the already-loaded inventory rows. There is NO purchase-order creation, NO inventory mutation, and NO
// supplier send — the only action is copying the draft text locally to the clipboard.
function CopilotReadOnlyReorderDraftBlock({ draft }: { draft: CopilotReorderDraftPreview }) {
  const items = draft.items.slice(0, 5);
  if (items.length === 0) return null;
  const num = (n?: number) => (n === undefined ? '—' : n);
  const copyText = [
    'مسودة إعادة الطلب',
    ...items.map((it) =>
      `• ${it.productName} · المتوفر: ${it.qtyOnHand}${it.minStock !== undefined ? ` · الحد الأدنى: ${it.minStock}` : ''} · الكمية المقترحة: ${it.suggestedQty} · الأولوية: ${it.priority} · سبب الطلب: ${it.reason}${it.estimatedValue !== undefined ? ` · القيمة التقديرية: ${it.estimatedValue}` : ''}`,
    ),
    ...(draft.totalEstimatedValue !== undefined ? [`إجمالي المسودة: ${draft.totalEstimatedValue}`] : []),
    'قراءة فقط · لا يوجد إنشاء أمر شراء · لا يوجد تعديل على المخزون · لا يوجد إرسال للمورد',
  ].join('\n');
  const onCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) void navigator.clipboard.writeText(copyText);
  };
  return (
    <div className="mt-2 space-y-1 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">مسودة إعادة الطلب</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      <div className="text-[9px] font-bold text-slate-300">منتجات مقترحة للطلب</div>
      {items.map((it, i) => (
        <div key={`${it.productId ?? it.productName}-${i}`} className="rounded border border-slate-700/50 bg-slate-900/30 p-1">
          <div className="font-bold text-slate-100">{it.productName}</div>
          <div className="text-slate-400">المتوفر: {it.qtyOnHand}{it.minStock !== undefined ? ` · الحد الأدنى: ${it.minStock}` : ''} · الكمية المقترحة: {it.suggestedQty}</div>
          <div className="text-slate-400">الأولوية: {it.priority} · سبب الطلب: {it.reason}{it.estimatedValue !== undefined ? ` · القيمة التقديرية: ${it.estimatedValue}` : ''}</div>
        </div>
      ))}
      {draft.totalEstimatedValue !== undefined ? <div className="text-slate-300">إجمالي المسودة: {num(draft.totalEstimatedValue)}</div> : null}
      <button type="button" onClick={onCopy} className="mt-1 rounded bg-slate-700 px-2 py-0.5 text-[9px] font-bold text-slate-100">نسخ المسودة</button>
      <div className="text-slate-500">لا يوجد إنشاء أمر شراء</div>
      <div className="text-slate-500">لا يوجد تعديل على المخزون</div>
      <div className="text-slate-500">لا يوجد إرسال للمورد</div>
    </div>
  );
}

// Phase 136: read-only SUPPLIER intelligence. Presents already-computed supplier review — no bridge call
// here, no supplier send, no purchase-order creation, no supplier/inventory mutation. When there is no safe
// supplier read data it is fallback-only and says so; supplier names are never invented. Follow-up ideas and
// notes are TEXT ONLY — there are no send/order/update buttons.
const SUPPLIER_RISK_LABEL: Record<string, string> = { منخفض: 'منخفض', متوسط: 'متوسط', مرتفع: 'مرتفع', 'غير مؤكد': 'غير مؤكد' };
function CopilotReadOnlySupplierIntelligenceBlock({ intelligence }: { intelligence: CopilotSupplierIntelligence }) {
  const s = intelligence;
  const isFallback = s.bridgeStatus === 'fallback-only';
  return (
    <div className="mt-2 space-y-1 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء الموردين</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      {isFallback ? <div className="text-amber-200/80">لا توجد بيانات مورد آمنة متاحة</div> : null}
      <div className="text-[9px] font-bold text-slate-300">ملخص الموردين</div>
      {s.suppliers.length > 0 ? (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">موردون محتملون</div>
          {s.suppliers.map((c, i) => (
            <div key={`${c.supplierId ?? c.supplierName}-${i}`} className="text-slate-400">
              • {c.supplierName}{c.phone ? ` · ${c.phone}` : ''} · مستوى مخاطر المورد: {SUPPLIER_RISK_LABEL[c.riskLevel] ?? c.riskLevel}
              {c.notes.length > 0 ? <div className="text-slate-500">ملاحظات المورد: {c.notes.join(' · ')}</div> : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="text-slate-400">مراجعة المورد مطلوبة يدويًا</div>
      )}
      {s.productsNeedingSupplierReview.length > 0 ? (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">منتجات تحتاج مراجعة مورد</div>
          {s.productsNeedingSupplierReview.map((it, i) => (
            <div key={`${it.productName}-${i}`} className="text-slate-400">• {it.productName}{it.sku ? ` · ${it.sku}` : ''}{it.suggestedQty !== undefined ? ` · الكمية المقترحة: ${it.suggestedQty}` : ''} · {it.reason} · الأولوية: {it.priority}</div>
          ))}
        </div>
      ) : null}
      {s.notes.length > 0 ? (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">ملاحظات المورد</div>
          {s.notes.map((n, i) => <div key={`n-${i}`} className="text-slate-400">• {n}</div>)}
        </div>
      ) : null}
      {s.followupIdeas.length > 0 ? (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">فرص متابعة المورد</div>
          {s.followupIdeas.map((f, i) => <div key={`f-${i}`} className="text-slate-400">• {f}</div>)}
        </div>
      ) : null}
      <div className="text-slate-500">لا يوجد إرسال للمورد</div>
      <div className="text-slate-500">لا يوجد إنشاء أمر شراء</div>
      <div className="text-slate-500">لا يوجد تعديل على بيانات المورد</div>
    </div>
  );
}

// Phase 137: read-only SALES intelligence. Presents already-computed sales analysis from safe read data — no
// bridge call here, no sale/invoice creation, no checkout, no discount/return/refund, no payment/cashbox
// mutation. When there is no safe sales data it is fallback-only and says so; sales totals are never invented.
// Opportunities and alerts are TEXT ONLY — there are no sale/checkout/payment/discount/return buttons.
function CopilotReadOnlySalesIntelligenceBlock({ intelligence }: { intelligence: CopilotSalesIntelligence }) {
  const s = intelligence;
  const isFallback = s.bridgeStatus === 'fallback-only';
  const num = (n?: number) => (n === undefined ? '—' : n);
  const txt = (t?: string) => (t === undefined || t === '' ? '—' : t);
  return (
    <div className="mt-2 space-y-1 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء المبيعات</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      {isFallback ? (
        <div className="space-y-0.5">
          <div className="text-amber-200/80">لا توجد بيانات مبيعات آمنة متاحة</div>
          <div className="text-slate-400">مراجعة المبيعات مطلوبة يدويًا</div>
        </div>
      ) : (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">ملخص المبيعات</div>
          <div>إجمالي المبيعات: {num(s.totalSales)}</div>
          <div>عدد الفواتير: {num(s.invoiceCount)}</div>
          <div>متوسط الفاتورة: {num(s.averageInvoiceValue)}</div>
          <div>آخر نشاط بيع: {txt(s.lastSaleDate)}</div>
          {s.highValueInvoices.length > 0 ? (
            <div className="space-y-0.5">
              <div className="text-[9px] font-bold text-slate-300">فواتير مرتفعة القيمة</div>
              {s.highValueInvoices.map((inv, i) => (
                <div key={`${inv.invoiceId ?? inv.label ?? 'inv'}-${i}`} className="text-slate-400">• {txt(inv.label)}{inv.total !== undefined ? ` · ${inv.total}` : ''}{inv.date ? ` · ${inv.date}` : ''}</div>
              ))}
            </div>
          ) : null}
          {s.opportunities.length > 0 ? (
            <div className="space-y-0.5">
              <div className="text-[9px] font-bold text-slate-300">فرص تحسين البيع</div>
              {s.opportunities.map((o, i) => <div key={`o-${i}`} className="text-slate-400">• {o}</div>)}
            </div>
          ) : null}
          {s.alerts.length > 0 ? (
            <div className="space-y-0.5">
              <div className="text-[9px] font-bold text-slate-300">تنبيهات المبيعات</div>
              {s.alerts.map((a, i) => <div key={`a-${i}`} className="text-slate-400">• {a}</div>)}
            </div>
          ) : null}
        </div>
      )}
      <div className="text-slate-500">لا يوجد إنشاء فاتورة</div>
      <div className="text-slate-500">لا يوجد تنفيذ بيع أو Checkout</div>
      <div className="text-slate-500">لا يوجد خصم أو مرتجع</div>
    </div>
  );
}

// Phase 138: read-only FINANCE / CASHBOX intelligence. Presents already-computed finance analysis from safe
// read data — no bridge call here, no payment creation, no cashbox entry, no expense/income creation, no
// customer-ledger mutation, no sale/checkout. When there is no safe finance data it is fallback-only and says
// so; balances/totals are never invented. Alerts and opportunities are TEXT ONLY — there are no
// payment/cashbox/expense/income/collect/checkout buttons.
function CopilotReadOnlyFinanceCashboxIntelligenceBlock({ intelligence }: { intelligence: CopilotFinanceCashboxIntelligence }) {
  const s = intelligence;
  const isFallback = s.bridgeStatus === 'fallback-only';
  const num = (n?: number) => (n === undefined ? '—' : n);
  return (
    <div className="mt-2 space-y-1 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء المالية والخزنة</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      {isFallback ? (
        <div className="space-y-0.5">
          <div className="text-amber-200/80">لا توجد بيانات مالية آمنة متاحة</div>
          <div className="text-slate-400">مراجعة الوضع المالي مطلوبة يدويًا</div>
        </div>
      ) : (
        <div className="space-y-0.5">
          <div className="text-[9px] font-bold text-slate-300">ملخص مالي</div>
          <div>رصيد الخزنة: {num(s.cashboxBalance)}</div>
          <div>مبيعات اليوم: {num(s.todaySales)}</div>
          <div>مصروفات اليوم: {num(s.todayExpenses)}</div>
          <div>صافي اليوم: {num(s.todayNet)}</div>
          <div>السيولة المتاحة: {num(s.availableCash)}</div>
          <div>ضغط نقدي: {s.cashPressure}</div>
          {s.alerts.length > 0 ? (
            <div className="space-y-0.5">
              <div className="text-[9px] font-bold text-slate-300">تنبيهات مالية</div>
              {s.alerts.map((a, i) => <div key={`fa-${i}`} className="text-slate-400">• {a}</div>)}
            </div>
          ) : null}
          {s.opportunities.length > 0 ? (
            <div className="space-y-0.5">
              <div className="text-[9px] font-bold text-slate-300">فرص تحسين مالي</div>
              {s.opportunities.map((o, i) => <div key={`fo-${i}`} className="text-slate-400">• {o}</div>)}
            </div>
          ) : null}
        </div>
      )}
      <div className="text-slate-500">لا يوجد تحصيل أو دفع</div>
      <div className="text-slate-500">لا يوجد تعديل على الخزنة</div>
      <div className="text-slate-500">لا يوجد قيد مالي</div>
    </div>
  );
}

// Read-only ADVISORY pricing suggestions for the selected product. Copy-only — no save/apply/update/execute.
// Purely presents an already-computed suggestion; no bridge call, no mutation, no price change.
function CopilotReadOnlyPricingBlock({ suggestion }: { suggestion: CopilotPricingSuggestion }) {
  const s = suggestion;
  const num = (n?: number) => (n === undefined ? '—' : n);
  const pct = (n?: number) => (n === undefined ? '—' : `${n}%`);
  const copyText = [
    s.productName,
    `السعر الحالي: ${num(s.currentSalePrice)}`,
    `التكلفة: ${num(s.costPrice)}`,
    `الهامش الحالي: ${pct(s.currentMarginPercent)}`,
    `أقل سعر آمن: ${num(s.minimumSafePrice)}`,
    `السعر المقترح: ${num(s.suggestedPrice)}`,
    `السعر المستهدف: ${num(s.targetPrice)}`,
    `الهامش المتوقع: ${pct(s.expectedMarginPercent)}`,
    `سبب الاقتراح: ${s.reason}`,
    `مخاطر التسعير: ${s.riskLabel}`,
    'قراءة فقط · لا يوجد تعديل على السعر · لا يوجد حفظ أو تنفيذ',
  ].join('\n');
  const onCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) void navigator.clipboard.writeText(copyText);
  };
  return (
    <div className="mt-2 space-y-0.5 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">اقتراحات التسعير</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      <div>السعر الحالي: {num(s.currentSalePrice)}</div>
      <div>التكلفة: {num(s.costPrice)}</div>
      <div>الهامش الحالي: {pct(s.currentMarginPercent)}</div>
      <div>أقل سعر آمن: {num(s.minimumSafePrice)}</div>
      <div>السعر المقترح: {num(s.suggestedPrice)}</div>
      <div>السعر المستهدف: {num(s.targetPrice)}</div>
      <div>الهامش المتوقع: {pct(s.expectedMarginPercent)}</div>
      <div>سبب الاقتراح: {s.reason}</div>
      <div>مخاطر التسعير: {s.riskLabel}</div>
      <button type="button" onClick={onCopy} className="mt-1 rounded bg-slate-700 px-2 py-0.5 text-[9px] font-bold text-slate-100">نسخ الاقتراح</button>
      <div className="text-slate-500">لا يوجد تعديل على السعر</div>
      <div className="text-slate-500">لا يوجد حفظ أو تنفيذ</div>
    </div>
  );
}

// Read-only customer intelligence panel. Purely presents already-computed analysis of wired customer read
// data — no bridge call here, no customer/ledger/payment mutation, no WhatsApp, no follow-up creation. Any
// follow-up ideas and alerts are TEXT ONLY; there are no send/collect/create buttons.
function CopilotReadOnlyCustomerIntelligenceBlock({ intelligence, candidates, onSelect }: { intelligence: CopilotCustomerIntelligenceSnapshot; candidates: CopilotCustomerCandidate[]; onSelect: (customerId?: string) => void }) {
  const s = intelligence;
  const num = (n?: number) => (n === undefined ? '—' : n);
  const txt = (t?: string) => (t === undefined || t === '' ? '—' : t);
  return (
    <div className="mt-2 space-y-0.5 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2 text-right text-[9px] text-slate-300" dir="rtl">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-cyan-200/80">ذكاء العملاء</span>
        <span className="text-emerald-200/80">قراءة فقط</span>
      </div>
      {candidates.length > 1 ? (
        <div className="flex flex-wrap gap-1 pb-0.5">
          {candidates.map((c) => (
            <button key={c.customerId ?? c.customerName} type="button" onClick={() => onSelect(c.customerId)} className="rounded border border-slate-700 px-1.5 py-0.5 text-[9px] text-slate-300">{c.customerName}</button>
          ))}
        </div>
      ) : null}
      <div>ملخص العميل: {txt(s.customerName)}{s.phone ? ` · ${s.phone}` : ''}</div>
      <div>آخر نشاط: {txt(s.lastActivityLabel)}</div>
      <div>إجمالي المشتريات: {num(s.totalPurchases)}</div>
      <div>عدد الفواتير: {num(s.invoiceCount)}</div>
      <div>الرصيد الحالي: {num(s.outstandingBalance)}</div>
      <div>آخر فاتورة: {txt(s.lastInvoiceDate)}{s.lastInvoiceTotal !== undefined ? ` · ${s.lastInvoiceTotal}` : ''}</div>
      <div>مستوى المخاطرة: {s.riskLevel}</div>
      {s.suggestedFollowups.length > 0 ? (
        <div className="space-y-0.5">
          <div className="font-bold text-slate-300">فرص متابعة مقترحة</div>
          {s.suggestedFollowups.map((f, i) => <div key={`f-${i}`} className="text-slate-400">• {f}</div>)}
        </div>
      ) : null}
      {s.alerts.length > 0 ? (
        <div className="space-y-0.5">
          <div className="font-bold text-slate-300">تنبيهات العميل</div>
          {s.alerts.map((a, i) => <div key={`a-${i}`} className="text-slate-400">• {a}</div>)}
        </div>
      ) : null}
      <div className="text-slate-500">لا يوجد تعديل على بيانات العميل</div>
      <div className="text-slate-500">لا يوجد تحصيل أو إرسال واتساب</div>
      <div className="text-slate-500">لا يوجد إنشاء متابعة</div>
    </div>
  );
}
