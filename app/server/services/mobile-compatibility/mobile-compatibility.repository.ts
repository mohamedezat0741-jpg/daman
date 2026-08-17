// Mobile Compatibility Center — repository (SELECT-only over the derived read model).
// No writes, ever. No access to daman-pos.db, products, prices, cashbox, sales, or raw feeds.

import type { ReadModelHandle } from './mobile-compatibility.read-model.js';
import { getReadModel } from './mobile-compatibility.read-model.js';

export interface DeviceRow {
  catalog_row_id: string;
  brand: string;
  commercial_model: string;
  family: string;
  generation: string;
  variant: string;
  region: string;
  network_variant: string;
  model_codes: string;
  product_claim_count: number;
}

export interface ProductRow {
  part_id: string;
  source_org: string;
  part_category: string;
  compatibility_type: string;
  product_url: string;
  supplier_sku: string;
  source_product_id: string;
  source_variant_id: string;
  display_title: string;
  device_count: number;
}

export interface EdgeRow {
  part_id: string;
  target_device_id: string;
  compatibility_type: string;
  compatibility_level: string;
  verification_status: string;
  strongest_evidence_tier: string;
  source_org: string;
  part_category: string;
}

export interface ProductFilter {
  category?: string;
  sourceOrg?: string;
  limit: number;
  offset: number;
}

// Normalize a query the same way the Python builder normalized the search blobs.
export function normalizeQuery(text: string): string {
  if (!text) return '';
  const stripped = text.normalize('NFKD').replace(/[̀-ًͯ-ٰٟ]/g, '');
  return stripped
    .replace(/ـ/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(query: string): string[] {
  return normalizeQuery(query).split(' ').filter(Boolean).slice(0, 6);
}

export class MobileCompatibilityRepository {
  private readonly db: ReadModelHandle | null;

  // `undefined` -> open the default read model; an explicit handle (or `null`) is used as-is (null = unavailable).
  constructor(handle?: ReadModelHandle | null) {
    this.db = handle === undefined ? getReadModel() : handle;
  }

  get available(): boolean {
    return this.db !== null;
  }

  meta(): Record<string, string> {
    if (!this.db) return {};
    const rows = this.db.prepare('SELECT key, value FROM meta').all() as Array<{ key: string; value: string }>;
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  searchDevices(query: string, limit = 20): DeviceRow[] {
    if (!this.db) return [];
    const toks = tokens(query);
    if (!toks.length) return [];
    const where = toks.map(() => 'search_blob LIKE ?').join(' AND ');
    return this.db
      .prepare(
        `SELECT catalog_row_id, brand, commercial_model, family, generation, variant, region, network_variant,
                model_codes, product_claim_count
         FROM devices WHERE ${where}
         ORDER BY product_claim_count DESC, commercial_model ASC LIMIT ?`,
      )
      .all(...toks.map((t) => `%${t}%`), limit) as DeviceRow[];
  }

  searchProducts(query: string, limit = 20, category?: string): ProductRow[] {
    if (!this.db) return [];
    const toks = tokens(query);
    if (!toks.length) return [];
    const clauses = toks.map(() => 'search_blob LIKE ?');
    const params: unknown[] = toks.map((t) => `%${t}%`);
    if (category) {
      clauses.push('part_category = ?');
      params.push(category);
    }
    return this.db
      .prepare(
        `SELECT part_id, source_org, part_category, compatibility_type, product_url, supplier_sku,
                source_product_id, source_variant_id, display_title, device_count
         FROM parts WHERE ${clauses.join(' AND ')}
         ORDER BY device_count DESC, display_title ASC, part_id ASC LIMIT ?`,
      )
      .all(...params, limit) as ProductRow[];
  }

  getProduct(partId: string): ProductRow | null {
    if (!this.db) return null;
    return (
      (this.db
        .prepare(
          `SELECT part_id, source_org, part_category, compatibility_type, product_url, supplier_sku,
                  source_product_id, source_variant_id, display_title, device_count FROM parts WHERE part_id = ?`,
        )
        .get(partId) as ProductRow | undefined) ?? null
    );
  }

  getDevice(catalogRowId: string): DeviceRow | null {
    if (!this.db) return null;
    return (
      (this.db
        .prepare(
          `SELECT catalog_row_id, brand, commercial_model, family, generation, variant, region, network_variant,
                  model_codes, product_claim_count FROM devices WHERE catalog_row_id = ?`,
        )
        .get(catalogRowId) as DeviceRow | undefined) ?? null
    );
  }

  /** Compatible products for a device, joined to part identity, deterministically ordered + paginated. */
  deviceProducts(catalogRowId: string, filter: ProductFilter): Array<ProductRow & EdgeRow> {
    if (!this.db) return [];
    const clauses = ['e.target_device_id = ?'];
    const params: unknown[] = [catalogRowId];
    if (filter.category) {
      clauses.push('e.part_category = ?');
      params.push(filter.category);
    }
    if (filter.sourceOrg) {
      clauses.push('e.source_org = ?');
      params.push(filter.sourceOrg);
    }
    return this.db
      .prepare(
        `SELECT p.part_id, p.source_org, p.part_category, p.compatibility_type, p.product_url, p.supplier_sku,
                p.source_product_id, p.source_variant_id, p.display_title, p.device_count,
                e.target_device_id, e.compatibility_level, e.verification_status, e.strongest_evidence_tier
         FROM edges e JOIN parts p ON p.part_id = e.part_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY (p.supplier_sku <> '') DESC, e.source_org ASC, p.display_title ASC, p.part_id ASC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, filter.limit, filter.offset) as Array<ProductRow & EdgeRow>;
  }

  deviceProductCount(catalogRowId: string, category?: string, sourceOrg?: string): number {
    if (!this.db) return 0;
    const clauses = ['target_device_id = ?'];
    const params: unknown[] = [catalogRowId];
    if (category) {
      clauses.push('part_category = ?');
      params.push(category);
    }
    if (sourceOrg) {
      clauses.push('source_org = ?');
      params.push(sourceOrg);
    }
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM edges WHERE ${clauses.join(' AND ')}`)
      .get(...params) as { n: number };
    return row?.n ?? 0;
  }

  deviceCategoryCounts(catalogRowId: string): Array<{ part_category: string; n: number }> {
    if (!this.db) return [];
    return this.db
      .prepare(
        `SELECT part_category, COUNT(*) AS n FROM edges WHERE target_device_id = ?
         GROUP BY part_category ORDER BY n DESC`,
      )
      .all(catalogRowId) as Array<{ part_category: string; n: number }>;
  }

  productDevices(partId: string, limit = 100): EdgeRow[] {
    if (!this.db) return [];
    return this.db
      .prepare(
        `SELECT e.part_id, e.target_device_id, e.compatibility_type, e.compatibility_level, e.verification_status,
                e.strongest_evidence_tier, e.source_org, e.part_category, d.commercial_model AS commercial_model,
                d.brand AS brand, d.network_variant AS network_variant
         FROM edges e JOIN devices d ON d.catalog_row_id = e.target_device_id
         WHERE e.part_id = ? ORDER BY d.commercial_model ASC LIMIT ?`,
      )
      .all(partId, limit) as EdgeRow[];
  }

  listUnresolved(limit: number, offset: number): Array<Record<string, unknown>> {
    if (!this.db) return [];
    return this.db
      .prepare(
        `SELECT model, blocked_claims, supplier_count, category_value, egyptian_market_relevance,
                recent_device_relevance, suppliers, unresolved_reason
         FROM unresolved ORDER BY blocked_claims DESC, supplier_count DESC, model ASC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as Array<Record<string, unknown>>;
  }
}
