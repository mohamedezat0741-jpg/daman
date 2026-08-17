import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MobileKnowledgeMappingSuggestionService } from '../mobile-knowledge-mapping-suggestion.service.js';

// Phase MKI-15 (Workstream B): behavior tests for the PURE read-only header mapping suggestion service.

const svc = new MobileKnowledgeMappingSuggestionService();
const one = (header: string) => svc.suggestHeaderMappings({ headers: [header] }).suggestions[0];

test('1. Arabic aliases map to canonical targets with high confidence', () => {
  assert.equal(one('كود المورد').suggestedTarget, 'supplier_sku_external');
  assert.equal(one('نوع الملحق').suggestedTarget, 'accessory_type');
  assert.equal(one('العلامة التجارية').suggestedTarget, 'brand');
  assert.equal(one('الموديل').suggestedTarget, 'model');
  assert.equal(one('نوع الموصل').suggestedTarget, 'connector');
  assert.equal(one('القدرة وات').suggestedTarget, 'wattage');
  assert.equal(one('ملاحظات المورد').suggestedTarget, 'notes');
  for (const h of ['كود المورد', 'الموديل', 'نوع الموصل']) {
    const s = one(h);
    assert.equal(s.classification, 'mapped');
    assert.equal(s.confidence, 'high');
    assert.ok(s.reasonAr.length > 0, 'Arabic reason present');
  }
});

test('2. English aliases map to canonical targets', () => {
  assert.equal(one('supplier sku').suggestedTarget, 'supplier_sku_external');
  assert.equal(one('supplier_sku').suggestedTarget, 'supplier_sku_external');
  assert.equal(one('SKU').suggestedTarget, 'supplier_sku_external');
  assert.equal(one('item code').suggestedTarget, 'supplier_sku_external');
  assert.equal(one('accessory type').suggestedTarget, 'accessory_type');
  assert.equal(one('Type').suggestedTarget, 'accessory_type');
  assert.equal(one('brand').suggestedTarget, 'brand');
  assert.equal(one('Manufacturer').suggestedTarget, 'brand');
  assert.equal(one('model').suggestedTarget, 'model');
  assert.equal(one('device model').suggestedTarget, 'model');
  assert.equal(one('connector').suggestedTarget, 'connector');
  assert.equal(one('port type').suggestedTarget, 'connector');
  assert.equal(one('wattage').suggestedTarget, 'wattage');
  assert.equal(one('power').suggestedTarget, 'wattage');
  assert.equal(one('watt').suggestedTarget, 'wattage');
  assert.equal(one('notes').suggestedTarget, 'notes');
  assert.equal(one('description').suggestedTarget, 'notes');
});

test('3. price/cost family is ALWAYS out_of_scope (Arabic + English + composed)', () => {
  for (const h of ['price', 'cost', 'wholesale', 'retail', 'msrp', 'السعر', 'unit_price', 'Retail Price']) {
    const s = one(h);
    assert.equal(s.classification, 'out_of_scope', `${h} must be out_of_scope`);
    assert.equal(s.suggestedTarget, 'out_of_scope');
    assert.equal(s.requiresManualDecision, true, 'out_of_scope is never auto-applied as data');
  }
});

test('4. quantity/stock family is ALWAYS out_of_scope', () => {
  for (const h of ['quantity', 'qty', 'stock', 'inventory', 'availability', 'balance', 'الكمية', 'المخزون', 'stock_qty']) {
    assert.equal(one(h).classification, 'out_of_scope', `${h} must be out_of_scope`);
  }
});

test('5. compatibility claims are ALWAYS needs_review (advisory), never mapped', () => {
  for (const h of ['compatibility', 'compatible with', 'fitment claim', 'ادعاء التوافق', 'متوافق مع']) {
    const s = one(h);
    assert.equal(s.classification, 'needs_review', `${h} must be needs_review`);
    assert.equal(s.suggestedTarget, 'needs_review');
    assert.equal(s.requiresManualDecision, true);
  }
});

test('6. unknown headers stay unmapped with low confidence — no guessing', () => {
  for (const h of ['xyz', 'عمود غامض', 'random_thing_123']) {
    const s = one(h);
    assert.equal(s.classification, 'unmapped', `${h} must stay unmapped`);
    assert.equal(s.suggestedTarget, null);
    assert.equal(s.confidence, 'low');
    assert.equal(s.requiresManualDecision, true, 'low confidence must require a manual decision');
  }
});

test('7. duplicate data-target detection is informational (both suggestions kept)', () => {
  const r = svc.suggestHeaderMappings({ headers: ['brand', 'manufacturer'] });
  assert.equal(r.suggestions.length, 2);
  assert.ok(r.suggestions.every((s) => s.suggestedTarget === 'brand'));
  assert.equal(r.summary.duplicateTargets.length, 1);
  assert.equal(r.summary.duplicateTargets[0].target, 'brand');
  assert.deepEqual(r.summary.duplicateTargets[0].headers.sort(), ['brand', 'manufacturer']);
  assert.ok(r.suggestions[0].duplicateTargetWith.includes('manufacturer'));
});

test('8. existingMapping marks headers as alreadyInTemplate without changing classification safety', () => {
  const r = svc.suggestHeaderMappings({ headers: ['brand', 'price'], existingMapping: { brand: 'brand' } });
  const brand = r.suggestions.find((s) => s.sourceHeader === 'brand')!;
  const price = r.suggestions.find((s) => s.sourceHeader === 'price')!;
  assert.equal(brand.alreadyInTemplate, true);
  assert.equal(price.alreadyInTemplate, false);
  assert.equal(price.classification, 'out_of_scope', 'price stays out_of_scope even next to a template');
});

test('9. supplier_sku suggestions target ONLY the external reference (never a product id)', () => {
  for (const h of ['sku', 'supplier sku', 'كود المورد', 'item code']) {
    assert.equal(one(h).suggestedTarget, 'supplier_sku_external');
  }
  // product-id style headers are out_of_scope, never a mapping target.
  assert.equal(one('product_id').classification, 'out_of_scope');
});

test('10. result summary + safety flags are complete and consistent', () => {
  const r = svc.suggestHeaderMappings({ headers: ['brand', 'price', 'compatibility', 'mystery_col'] });
  assert.equal(r.summary.total, 4);
  assert.equal(r.summary.mapped, 1);
  assert.equal(r.summary.outOfScope, 1);
  assert.equal(r.summary.needsReview, 1);
  assert.equal(r.summary.unmapped, 1);
  assert.equal(r.summary.mapped + r.summary.outOfScope + r.summary.needsReview + r.summary.unmapped, r.summary.total);
  assert.equal(r.safety.advisoryOnly, true);
  assert.equal(r.safety.nothingPersisted, true);
  assert.equal(r.safety.priceStockAlwaysOutOfScope, true);
  assert.equal(r.safety.compatibilityClaimsNeedReview, true);
  assert.equal(r.safety.supplierSkuExternalOnly, true);
});

test('11. input validation: headers required; empty/blank headers dropped; capped at 100', () => {
  assert.throws(() => svc.suggestHeaderMappings({} as never), /headers array is required/);
  const r = svc.suggestHeaderMappings({ headers: ['', '  ', 'brand'] });
  assert.equal(r.summary.total, 1);
  const many = svc.suggestHeaderMappings({ headers: Array.from({ length: 250 }, (_, i) => `col_${i}`) });
  assert.equal(many.summary.total, 100);
});

test('12. determinism: same input -> same output (pure function, no clock/random dependency)', () => {
  const a = svc.suggestHeaderMappings({ headers: ['brand', 'price', 'وات'] });
  const b = svc.suggestHeaderMappings({ headers: ['brand', 'price', 'وات'] });
  assert.deepEqual(a, b);
});
