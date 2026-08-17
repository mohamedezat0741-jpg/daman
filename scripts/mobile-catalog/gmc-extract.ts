// GMC-1-R1 — PURE governed extraction from a rendered official page. Operates on the rendered HTML + visible text
// (no DOM, no browser). It extracts ONLY labeled specification values with a short verbatim evidence quote and a DOM
// location, normalizes deterministically, classifies charging semantics, and NEVER invents a value: an unlabeled
// number, marketing-only text, or an absent field yields `missing` (never a guess, never a T1 fallback).

import crypto from 'node:crypto';
import { normalizeConnector, normalizeBatteryMah, normalizeDisplayInches, normalizeWeightGrams, normalizeMillimeters, normalizeRefreshHz, normalizeText, classifyChargingWattage, type NormalizedValue } from './gmc-normalize.js';

export interface ExtractedSpec {
  fieldKey: string; rawValue: string; normalizedValue: string | null; unit: string | null; semanticGroup: string;
  evidenceQuote: string; evidenceLocation: string; sourceTier: 'T0'; exactMatch: boolean; unitMatch: boolean;
  semanticMatch: boolean; identityMatch: boolean; productionEligible: boolean; reviewRequired: boolean; warnings: string[];
}

// ---- JSON-LD (official structured data) ----
export function parseJsonLd(html: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) { try { const j = JSON.parse(m[1].trim()); (Array.isArray(j) ? j : [j]).forEach((x) => out.push(x as Record<string, unknown>)); } catch { /* malformed JSON-LD is skipped, never guessed */ } }
  return out;
}

// ---- rendered spec table / definition list: <tr><th|td>label</...><td>value</td> or <dt>label</dt><dd>value</dd> ----
export function extractLabelValuePairs(html: string): Array<{ label: string; value: string }> {
  const pairs: Array<{ label: string; value: string }> = [];
  const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  for (const m of html.matchAll(/<tr[^>]*>\s*<t[hd][^>]*>([\s\S]*?)<\/t[hd]>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)) { const label = strip(m[1]); const value = strip(m[2]); if (label && value) pairs.push({ label, value }); }
  for (const m of html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) { const label = strip(m[1]); const value = strip(m[2]); if (label && value) pairs.push({ label, value }); }
  return pairs;
}

const shortQuote = (label: string, value: string): string => `${label}: ${value}`.slice(0, 120);
const idsha = (fieldKey: string, value: string): string => crypto.createHash('sha256').update(`${fieldKey}|${value}`, 'utf8').digest('hex').slice(0, 12);

// extract the INCH value from a combined string like "168.3mm (6.6")" — take the number qualified by " or inch,
// never the leading mm number (a governed trap: never normalize the wrong number).
export function displayInchesFromCombined(raw: string): NormalizedValue {
  const s = String(raw ?? '');
  // the inch number may sit before OR after the " / ” / inch marker (RTL Arabic renders the quote before the number)
  const m = s.match(/(\d+(?:\.\d+)?)\s*(?:"|”|inch)/i) || s.match(/(?:"|”)\s*(\d+(?:\.\d+)?)/);
  if (m) return { normalizedValue: m[1], unit: 'inch', valueType: 'number', note: null };
  // deterministic fallback: a combined "<mm> (…<inch>…)" has a large mm number (>100) and a small inch number (4–9)
  const nums = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  const mm = nums.find((n) => n > 100); const inch = nums.find((n) => n >= 4 && n <= 9);
  if (mm != null && inch != null) return { normalizedValue: String(inch), unit: 'inch', valueType: 'number', note: 'inch_isolated_by_magnitude' };
  return { normalizedValue: null, unit: null, valueType: 'number', note: 'inch_value_not_isolable_review' };
}
// battery capacity ONLY when the value actually states mAh — a bare "Up to 25" is NOT a governed battery value.
function batteryOnlyIfMah(raw: string): NormalizedValue {
  return /mah/i.test(String(raw ?? '')) ? normalizeBatteryMah(raw) : { normalizedValue: null, unit: null, valueType: 'number', note: 'battery_value_not_stated_in_mAh_review' };
}

// map a spec label to a governed field + normalizer (closed; unknown labels are ignored, never guessed into a field).
// includes Samsung's official spec labels observed on the product page.
// includes Samsung's official English (Levant/global) AND Arabic (Egypt) spec labels. Arabic labels are matched
// specifically (e.g. "قدرة البطارية" = battery capacity, NOT the "بطارية" video-runtime row) — deterministic official
// label → governed field, never a guess.
const LABEL_FIELD: Array<{ re: RegExp; fieldKey: string; group: string; norm: (v: string) => NormalizedValue }> = [
  { re: /battery capacity|^battery$|قدرة البطارية/i, fieldKey: 'battery_mah', group: 'battery_charging', norm: batteryOnlyIfMah },
  { re: /^connectivity$|usb interface|^connector|charging port|^usb$|^الاتصال$|واجهة usb/i, fieldKey: 'connector_type', group: 'battery_charging', norm: normalizeConnector },
  { re: /usb version|إصدار usb/i, fieldKey: 'usb_standard', group: 'connectivity', norm: (v) => normalizeText(v, 20) },
  { re: /size \(main.display|display size|screen size|الحجم \(الشاشة/i, fieldKey: 'display_size_inches', group: 'display', norm: displayInchesFromCombined },
  { re: /max refresh rate|refresh rate|معدل التحديث/i, fieldKey: 'display_refresh_rate_hz', group: 'display', norm: normalizeRefreshHz },
  { re: /technology \(main.display|display type|panel|التكنولوجيا \(الشاشة/i, fieldKey: 'display_type', group: 'display', norm: (v) => normalizeText(v, 80) },
  { re: /resolution \(main.display|display resolution|الدقة \(الشاشة/i, fieldKey: 'display_resolution', group: 'display', norm: (v) => normalizeText(v, 40) },
  { re: /weight \(g\)|^weight$|^الوزن/i, fieldKey: 'weight_g', group: 'physical', norm: normalizeWeightGrams },
  // NB: Samsung's "Processor" / "CPU Speed" / "المعالج" / "سرعة وحدة المعالجة" cells hold clock speeds (e.g.
  // "2.9GHz, 2.6GHz"), NOT the chipset name — mapping them to chipset would misattribute. Only an explicit
  // "Chipset"/"SoC" label maps to chipset (Samsung's Egypt/Levant pages do NOT expose a labeled chipset).
  { re: /^chipset$|^soc$|system on chip/i, fieldKey: 'chipset', group: 'performance', norm: (v) => normalizeText(v, 120) },
  { re: /^memory[_ ]?\(gb\)|^ram|^الذاكرة[_ ]?\(gb\)/i, fieldKey: 'ram_gb', group: 'performance', norm: (v) => normalizeText(v, 40) },
  { re: /^storage \(gb\)|^سعة التخزين \(gb\)/i, fieldKey: 'storage_gb', group: 'performance', norm: (v) => normalizeText(v, 40) },
  { re: /external storage|بطاقة الذاكرة الخارجية/i, fieldKey: 'expandable_storage', group: 'performance', norm: (v) => normalizeText(v, 60) },
  { re: /^os$|operating system|^android|نظام التشغيل/i, fieldKey: 'operating_system', group: 'performance', norm: (v) => normalizeText(v, 60) },
  { re: /front camera - resolution|الكاميرا الأمامية - الدقة/i, fieldKey: 'front_camera_mp', group: 'camera', norm: (v) => normalizeText(v, 40) },
  { re: /video recording resolution|دقة تسجيل الفيديو/i, fieldKey: 'video_resolution', group: 'camera', norm: (v) => normalizeText(v, 60) },
  { re: /bluetooth version|إصدار بلوتوث/i, fieldKey: 'bluetooth_version', group: 'connectivity', norm: (v) => normalizeText(v, 20) },
  { re: /^nfc$/i, fieldKey: 'nfc_supported', group: 'connectivity', norm: (v) => normalizeText(v, 10) },
  { re: /^wi-?fi$/i, fieldKey: 'wifi_standard', group: 'connectivity', norm: (v) => normalizeText(v, 80) },
  { re: /^sim size|number of sim|حجم بطاقة sim|عدد بطاقة sim/i, fieldKey: 'sim_type', group: 'connectivity', norm: (v) => normalizeText(v, 60) },
];

export function extractSpecs(html: string, visibleText: string): { specs: ExtractedSpec[]; charging: ExtractedSpec[]; unmappedLabels: string[] } {
  void visibleText;
  return mapPairsToSpecs(extractLabelValuePairs(html));
}

// map already-extracted label/value pairs (from HTML regex OR live DOM) to governed specs + charging + unmapped.
export function mapPairsToSpecs(pairs: Array<{ label: string; value: string }>): { specs: ExtractedSpec[]; charging: ExtractedSpec[]; unmappedLabels: string[] } {
  const specs: ExtractedSpec[] = []; const charging: ExtractedSpec[] = []; const unmapped: string[] = [];
  for (const { label, value } of pairs) {
    // Samsung "Dimension (HxWxD, mm) = 161.1 x 77.4 x 8.2" -> three governed physical fields (never a single blob)
    if ((/dimension/i.test(label) || /الأبعاد|المواصفات المادية/.test(label)) && /mm|مم/i.test(`${label} ${value}`)) {
      const nums = (value.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      if (nums.length >= 3) {
        // assign by MAGNITUDE, not position: phone height>width>thickness always holds, and the value order varies by
        // locale (English "HxWxD" = 161.1x77.4x8.2 vs Arabic "7.4x77.5x162.2" = thickness-first) — sorting avoids
        // misattributing thickness as height. never trust the raw column order.
        const sorted = [...nums].sort((a, b) => b - a);   // [height, width, thickness]
        for (const [fk, idx] of [['height_mm', 0], ['width_mm', 1], ['thickness_mm', 2]] as Array<[string, number]>) {
          specs.push({ fieldKey: fk, rawValue: value, normalizedValue: String(sorted[idx]), unit: 'mm', semanticGroup: 'physical', evidenceQuote: shortQuote(label, value), evidenceLocation: 'rendered_spec_table', sourceTier: 'T0', exactMatch: true, unitMatch: true, semanticMatch: true, identityMatch: true, productionEligible: true, reviewRequired: false, warnings: ['dimension_assigned_by_magnitude'] });
        }
        continue;
      }
    }
    // charging wattage is governed separately (semantic classification before storage)
    if (/charg/i.test(label) && /\d+\s?w\b/i.test(value)) {
      const ctx = { mentionsDevice: /phone|device|galaxy|supports up to/i.test(`${label} ${value}`), mentionsCharger: /charger|adapter|sold separately/i.test(`${label} ${value}`), mentionsWireless: /wireless/i.test(label) };
      const c = classifyChargingWattage(value, ctx);
      charging.push({ fieldKey: c.semanticGroup === 'device_maximum_charging_wattage' ? 'device_maximum_charging_wattage' : 'charging_wattage_candidate', rawValue: value, normalizedValue: c.watts, unit: c.watts ? 'W' : null, semanticGroup: c.semanticGroup, evidenceQuote: shortQuote(label, value), evidenceLocation: 'rendered_spec_table', sourceTier: 'T0', exactMatch: true, unitMatch: !!c.watts, semanticMatch: c.semanticState === 'clear', identityMatch: true, productionEligible: c.productionEligible, reviewRequired: c.reviewRequired, warnings: c.semanticState === 'ambiguous' ? ['ambiguous_wattage_requires_human_review'] : [] });
      continue;
    }
    const map = LABEL_FIELD.find((x) => x.re.test(label));
    if (!map) { unmapped.push(label); continue; }
    const n = map.norm(value);
    specs.push({ fieldKey: map.fieldKey, rawValue: value, normalizedValue: n.normalizedValue, unit: n.unit, semanticGroup: map.group, evidenceQuote: shortQuote(label, value), evidenceLocation: 'rendered_spec_table', sourceTier: 'T0', exactMatch: true, unitMatch: n.unit != null || n.valueType !== 'number', semanticMatch: true, identityMatch: true, productionEligible: n.normalizedValue != null && (n.valueType !== 'number' || n.unit != null), reviewRequired: n.note != null, warnings: n.note ? [n.note] : [] });
  }
  void idsha;
  return { specs, charging, unmappedLabels: [...new Set(unmapped)] };
}
