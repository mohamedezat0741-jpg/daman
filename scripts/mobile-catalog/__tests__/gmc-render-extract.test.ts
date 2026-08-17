// GMC-1-R1 tests: the bounded renderer (with an INJECTED fake browser — no real Chromium) and the PURE extractor
// (over a clearly-labelled offline HTML fixture — not real evidence). Proves allowlist + caps + redirect rejection +
// incomplete-render-yields-no-facts, and that extraction is deterministic, evidence-linked, charging-governed, and
// invents nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderOfficialPage, hostAllowed, urlAllowed, RENDER_LIMITS, type RenderBrowserLike, type RenderPageLike } from '../gmc-render.js';
import { parseJsonLd, extractLabelValuePairs, extractSpecs, mapPairsToSpecs } from '../gmc-extract.js';

// a synthetic Samsung-STYLE fixture — EXAMPLE ONLY, never real device evidence.
const FIXTURE_HTML = `<!doctype html><html><head>
<script type="application/ld+json">{"@type":"Product","name":"EXAMPLE Galaxy A-Fixture"}</script></head>
<body><table class="spec-table">
<tr><th>Battery</th><td>5000 mAh</td></tr>
<tr><th>USB</th><td>USB Type-C</td></tr>
<tr><th>Display size</th><td>6.6 inches</td></tr>
<tr><th>Refresh rate</th><td>120 Hz</td></tr>
<tr><th>Chipset</th><td>Example SoC 1000</td></tr>
<tr><th>Weight</th><td>213 g</td></tr>
<tr><th>Wired charging</th><td>Supports up to 25W device charging</td></tr>
<tr><th>Charging</th><td>45W charger sold separately</td></tr>
<tr><th>Marketing</th><td>Awesome is for everyone</td></tr>
</table></body></html>`;
const FIXTURE_TEXT = 'Battery 5000 mAh USB Type-C 6.6 inches 120 Hz Example SoC 1000 213 g';

// ── renderer (fake browser) ──
function fakePage(opts: { status: number; finalUrl: string; html: string; specNodes: number; jsonLd: number; text: string }): RenderPageLike {
  return {
    setUserAgent: async () => undefined,
    goto: async () => ({ status: () => opts.status, url: () => opts.finalUrl }),
    url: () => opts.finalUrl, title: async () => 'EXAMPLE title', content: async () => opts.html,
    evaluate: (async () => ({ text: opts.text, jsonLd: opts.jsonLd, specNodes: opts.specNodes, textLen: opts.text.length })) as RenderPageLike['evaluate'],
    close: async () => undefined,
  };
}
const fakeBrowser = (page: RenderPageLike): RenderBrowserLike => ({ newPage: async () => page, close: async () => undefined });

test('1. host allowlist: only samsung.com is allowed', () => {
  assert.equal(hostAllowed('www.samsung.com'), true); assert.equal(hostAllowed('samsung.com'), true);
  assert.equal(hostAllowed('www.gsmarena.com'), false); assert.equal(urlAllowed('https://evil.example/samsung.com'), false);
});
test('2. a non-allowlisted URL is rejected before any navigation', async () => {
  let opened = false; const browser: RenderBrowserLike = { newPage: async () => { opened = true; return fakePage({ status: 200, finalUrl: 'x', html: '', specNodes: 0, jsonLd: 0, text: '' }); }, close: async () => undefined };
  const r = await renderOfficialPage('https://www.amazon.eg/x', { browser, nowIso: () => 'Z', loadBudget: { used: 0 } });
  assert.equal(r.capture.warnings[0], 'host_not_in_allowlist'); assert.equal(opened, false);
});
test('3. the page-load budget is enforced', async () => {
  const r = await renderOfficialPage('https://www.samsung.com/eg/x', { browser: fakeBrowser(fakePage({ status: 200, finalUrl: 'https://www.samsung.com/eg/x', html: FIXTURE_HTML, specNodes: 1, jsonLd: 1, text: FIXTURE_TEXT })), nowIso: () => 'Z', loadBudget: { used: RENDER_LIMITS.maxPageLoads } });
  assert.equal(r.capture.warnings[0], 'page_load_budget_exhausted');
});
test('4. a redirect leaving the allowlist yields no rendered html', async () => {
  const r = await renderOfficialPage('https://www.samsung.com/eg/x', { browser: fakeBrowser(fakePage({ status: 200, finalUrl: 'https://tracker.example/x', html: FIXTURE_HTML, specNodes: 1, jsonLd: 1, text: FIXTURE_TEXT })), nowIso: () => 'Z', loadBudget: { used: 0 } });
  assert.equal(r.renderedHtml, null); assert.ok(r.capture.warnings.includes('redirect_left_allowlist'));
});
test('5. a complete render produces a deterministic capture with content + visible-text hashes', async () => {
  const budget = { used: 0 };
  const a = await renderOfficialPage('https://www.samsung.com/eg/x', { browser: fakeBrowser(fakePage({ status: 200, finalUrl: 'https://www.samsung.com/eg/x', html: FIXTURE_HTML, specNodes: 1, jsonLd: 1, text: FIXTURE_TEXT })), nowIso: () => 'Z', loadBudget: budget });
  assert.equal(a.capture.renderCompleted, true); assert.equal(a.capture.structuredDataFound, true);
  assert.ok(a.capture.contentHash && a.capture.visibleTextHash && a.renderedHtml);
  assert.equal(budget.used, 1);
  const b = await renderOfficialPage('https://www.samsung.com/eg/x', { browser: fakeBrowser(fakePage({ status: 200, finalUrl: 'https://www.samsung.com/eg/x', html: FIXTURE_HTML, specNodes: 1, jsonLd: 1, text: FIXTURE_TEXT })), nowIso: () => 'Z', loadBudget: { used: 0 } });
  assert.equal(a.capture.captureId, b.capture.captureId);   // deterministic
});
test('6. an incomplete render (no spec container) extracts NO facts', async () => {
  const r = await renderOfficialPage('https://www.samsung.com/eg/x', { browser: fakeBrowser(fakePage({ status: 200, finalUrl: 'https://www.samsung.com/eg/x', html: '<html><body>app shell</body></html>', specNodes: 0, jsonLd: 0, text: 'app shell' })), nowIso: () => 'Z', loadBudget: { used: 0 } });
  assert.equal(r.capture.renderCompleted, false); assert.equal(r.renderedHtml, null);
  assert.ok(r.capture.warnings.some((w) => w.includes('render_incomplete')));
});

// ── extractor (pure, offline fixture) ──
test('7. JSON-LD and label/value pairs are parsed from the rendered HTML', () => {
  assert.equal(parseJsonLd(FIXTURE_HTML)[0]['@type'], 'Product');
  const pairs = extractLabelValuePairs(FIXTURE_HTML);
  assert.ok(pairs.find((p) => p.label === 'Battery' && p.value === '5000 mAh'));
});
test('8. extraction is governed: battery/connector/display/weight normalized with evidence; unmapped ignored', () => {
  const { specs } = extractSpecs(FIXTURE_HTML, FIXTURE_TEXT);
  const by = (k: string) => specs.find((s) => s.fieldKey === k);
  assert.deepEqual([by('battery_mah')?.normalizedValue, by('battery_mah')?.unit], ['5000', 'mAh']);
  assert.equal(by('connector_type')?.normalizedValue, 'usb_c');
  assert.deepEqual([by('display_size_inches')?.normalizedValue, by('display_size_inches')?.unit], ['6.6', 'inch']);
  assert.deepEqual([by('weight_g')?.normalizedValue, by('weight_g')?.unit], ['213', 'g']);
  for (const s of specs) { assert.ok(s.evidenceQuote.length > 0 && s.evidenceLocation === 'rendered_spec_table' && s.sourceTier === 'T0'); }
});
test('9. charging governance: a device-qualified 25W is device_max; a charger-sold-separately 45W is not a device fact', () => {
  const { charging } = extractSpecs(FIXTURE_HTML, FIXTURE_TEXT);
  const dev = charging.find((c) => c.semanticGroup === 'device_maximum_charging_wattage');
  assert.ok(dev && dev.normalizedValue === '25' && dev.productionEligible === true);
  const sep = charging.find((c) => /sold separately/.test(c.evidenceQuote));
  assert.ok(sep && sep.productionEligible === false && sep.reviewRequired === true);
  assert.ok(!charging.some((c) => c.fieldKey === 'min_wattage'));
});
test('10. marketing-only text is not extracted as a spec (unmapped)', () => {
  const { specs, unmappedLabels } = extractSpecs(FIXTURE_HTML, FIXTURE_TEXT);
  assert.ok(!specs.some((s) => /awesome/i.test(s.rawValue)));
  assert.ok(unmappedLabels.includes('Marketing'));
});

// ── Samsung official-label mappings (from the real A55 product page structure) ──
test('11. a combined "168.3mm (6.6\\")" display value normalizes to the INCH number, never the leading mm', () => {
  const { specs } = mapPairsToSpecs([{ label: 'Size (Main Display)', value: '168.3mm (6.6")' }]);
  const d = specs.find((s) => s.fieldKey === 'display_size_inches');
  assert.deepEqual([d?.normalizedValue, d?.unit], ['6.6', 'inch']);
});
test('12. "Dimension (HxWxD, mm)" splits into three governed physical fields', () => {
  const { specs } = mapPairsToSpecs([{ label: 'Dimension (HxWxD, mm)', value: '161.1 x 77.4 x 8.2' }]);
  assert.equal(specs.find((s) => s.fieldKey === 'height_mm')?.normalizedValue, '161.1');
  assert.equal(specs.find((s) => s.fieldKey === 'width_mm')?.normalizedValue, '77.4');
  assert.equal(specs.find((s) => s.fieldKey === 'thickness_mm')?.normalizedValue, '8.2');
});
test('13. Samsung "Processor" (clock speeds) is NOT misattributed to chipset', () => {
  const { specs, unmappedLabels } = mapPairsToSpecs([{ label: 'Processor', value: '2.75GHz, 2GHz' }]);
  assert.ok(!specs.some((s) => s.fieldKey === 'chipset'));
  assert.ok(unmappedLabels.includes('Processor'));
});
test('14. a battery value that does not state mAh is flagged for review, not fabricated', () => {
  const { specs } = mapPairsToSpecs([{ label: 'Battery', value: 'Up to 25' }]);
  const b = specs.find((s) => s.fieldKey === 'battery_mah');
  assert.equal(b?.normalizedValue, null); assert.equal(b?.reviewRequired, true);
});
test('15. connector/usb/bluetooth/nfc Samsung labels map correctly with evidence', () => {
  const { specs } = mapPairsToSpecs([{ label: 'USB Interface', value: 'USB Type-C' }, { label: 'Bluetooth Version', value: 'Bluetooth v5.3' }, { label: 'NFC', value: 'Yes' }]);
  assert.equal(specs.find((s) => s.fieldKey === 'connector_type')?.normalizedValue, 'usb_c');
  assert.equal(specs.find((s) => s.fieldKey === 'bluetooth_version')?.rawValue, 'Bluetooth v5.3');
  assert.ok(specs.every((s) => s.evidenceQuote.length > 0 && s.sourceTier === 'T0'));
});
