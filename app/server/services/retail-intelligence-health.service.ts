import { db } from '../db/database.js';
import type { RetailIntelligenceHealthCheck, RetailIntelligenceHealthSummary } from '../../shared/types/domain.js';

type HealthCheckKey = RetailIntelligenceHealthCheck['key'];
type SampleRow = Record<string, string | number | null>;

function severityFor(key: HealthCheckKey, count: number): RetailIntelligenceHealthCheck['severity'] {
  if (count <= 0) return 'ok';
  if (key === 'negative_product_locations' || key === 'conflicting_compatibility_rules') return 'critical';
  return 'warning';
}

function normalizeSample(rows: unknown[]): SampleRow[] {
  return rows.slice(0, 5).map((row) => {
    const source = row && typeof row === 'object' ? row as Record<string, unknown> : {};
    return Object.fromEntries(Object.entries(source).map(([key, value]) => {
      if (typeof value === 'number' || typeof value === 'string' || value === null) return [key, value];
      if (value === undefined) return [key, null];
      return [key, String(value)];
    })) as SampleRow;
  });
}

function countFromQuery(sql: string) {
  const row = db.prepare(sql).get() as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

function buildCheck(input: {
  key: HealthCheckKey;
  label: string;
  countSql: string;
  sampleSql: string;
}): RetailIntelligenceHealthCheck {
  const count = countFromQuery(input.countSql);
  const sample = normalizeSample(db.prepare(input.sampleSql).all() as unknown[]);
  return {
    key: input.key,
    label: input.label,
    count,
    severity: severityFor(input.key, count),
    sample
  };
}

export class RetailIntelligenceHealthService {
  getSummary(): RetailIntelligenceHealthSummary {
    const checks: RetailIntelligenceHealthCheck[] = [
      buildCheck({
        key: 'products_without_location',
        label: 'Products with stock and no active location',
        countSql: `
          SELECT COUNT(*) as count
          FROM (
            SELECT p.id
            FROM products p
            JOIN inventory_balances ib ON ib.product_id = p.id
            WHERE COALESCE(p.is_active, 1) = 1
            GROUP BY p.id
            HAVING COALESCE(SUM(ib.qty_on_hand), 0) > 0
              AND NOT EXISTS (
                SELECT 1
                FROM product_locations pl
                JOIN storage_locations sl ON sl.id = pl.location_id
                WHERE pl.product_id = p.id AND sl.status = 'active'
              )
          )
        `,
        sampleSql: `
          SELECT p.id as productId, p.sku, p.name, COALESCE(SUM(ib.qty_on_hand), 0) as qtyOnHand
          FROM products p
          JOIN inventory_balances ib ON ib.product_id = p.id
          WHERE COALESCE(p.is_active, 1) = 1
          GROUP BY p.id, p.sku, p.name
          HAVING COALESCE(SUM(ib.qty_on_hand), 0) > 0
            AND NOT EXISTS (
              SELECT 1
              FROM product_locations pl
              JOIN storage_locations sl ON sl.id = pl.location_id
              WHERE pl.product_id = p.id AND sl.status = 'active'
            )
          ORDER BY qtyOnHand DESC, p.name ASC
          LIMIT 5
        `
      }),
      buildCheck({
        key: 'negative_product_locations',
        label: 'Product locations with invalid quantities',
        countSql: `
          SELECT COUNT(*) as count
          FROM product_locations
          WHERE quantity < 0
             OR reserved_quantity < 0
             OR damaged_quantity < 0
             OR reserved_quantity + damaged_quantity > quantity
        `,
        sampleSql: `
          SELECT product_id as productId, location_id as locationId, quantity, reserved_quantity as reservedQuantity, damaged_quantity as damagedQuantity
          FROM product_locations
          WHERE quantity < 0
             OR reserved_quantity < 0
             OR damaged_quantity < 0
             OR reserved_quantity + damaged_quantity > quantity
          LIMIT 5
        `
      }),
      buildCheck({
        key: 'undistributed_stock',
        label: 'Products whose inventory stock is not fully distributed to locations',
        countSql: `
          SELECT COUNT(*) as count
          FROM (
            SELECT
              p.id,
              COALESCE(inv.inventoryQty, 0) as inventoryQty,
              COALESCE(locationTotals.assignedQty, 0) as assignedQty
            FROM products p
            LEFT JOIN (
              SELECT product_id, COALESCE(SUM(qty_on_hand), 0) as inventoryQty
              FROM inventory_balances
              GROUP BY product_id
            ) inv ON inv.product_id = p.id
            LEFT JOIN (
              SELECT product_id, COALESCE(SUM(quantity), 0) as assignedQty
              FROM product_locations
              GROUP BY product_id
            ) locationTotals ON locationTotals.product_id = p.id
            WHERE COALESCE(p.is_active, 1) = 1
            GROUP BY p.id, inv.inventoryQty, locationTotals.assignedQty
            HAVING ABS(inventoryQty - assignedQty) > 0.0001
          )
        `,
        sampleSql: `
          SELECT
            p.id as productId,
            p.sku,
            p.name,
            COALESCE(inv.inventoryQty, 0) as inventoryQty,
            COALESCE(locationTotals.assignedQty, 0) as assignedQty,
            COALESCE(inv.inventoryQty, 0) - COALESCE(locationTotals.assignedQty, 0) as differenceQty
          FROM products p
          LEFT JOIN (
            SELECT product_id, COALESCE(SUM(qty_on_hand), 0) as inventoryQty
            FROM inventory_balances
            GROUP BY product_id
          ) inv ON inv.product_id = p.id
          LEFT JOIN (
            SELECT product_id, COALESCE(SUM(quantity), 0) as assignedQty
            FROM product_locations
            GROUP BY product_id
          ) locationTotals ON locationTotals.product_id = p.id
          WHERE COALESCE(p.is_active, 1) = 1
            AND ABS(COALESCE(inv.inventoryQty, 0) - COALESCE(locationTotals.assignedQty, 0)) > 0.0001
          ORDER BY ABS(COALESCE(inv.inventoryQty, 0) - COALESCE(locationTotals.assignedQty, 0)) DESC, p.name ASC
          LIMIT 5
        `
      }),
      buildCheck({
        key: 'orphan_compatibility_profiles',
        label: 'Compatibility profiles with no product or device links',
        countSql: `
          SELECT COUNT(*) as count
          FROM compatibility_profiles cp
          WHERE NOT EXISTS (SELECT 1 FROM product_profile_links ppl WHERE ppl.compatibility_profile_id = cp.id)
            AND NOT EXISTS (SELECT 1 FROM device_profile_links dpl WHERE dpl.compatibility_profile_id = cp.id)
        `,
        sampleSql: `
          SELECT cp.id as profileId, cp.code, cp.name, cp.type, cp.status
          FROM compatibility_profiles cp
          WHERE NOT EXISTS (SELECT 1 FROM product_profile_links ppl WHERE ppl.compatibility_profile_id = cp.id)
            AND NOT EXISTS (SELECT 1 FROM device_profile_links dpl WHERE dpl.compatibility_profile_id = cp.id)
          ORDER BY cp.updated_at DESC
          LIMIT 5
        `
      }),
      buildCheck({
        key: 'broken_product_profile_links',
        label: 'Product profile links pointing to missing products or profiles',
        countSql: `
          SELECT COUNT(*) as count
          FROM product_profile_links ppl
          LEFT JOIN products p ON p.id = ppl.product_id
          LEFT JOIN compatibility_profiles cp ON cp.id = ppl.compatibility_profile_id
          WHERE p.id IS NULL OR cp.id IS NULL
        `,
        sampleSql: `
          SELECT ppl.id as linkId, ppl.product_id as productId, ppl.compatibility_profile_id as profileId, ppl.relation_type as relationType
          FROM product_profile_links ppl
          LEFT JOIN products p ON p.id = ppl.product_id
          LEFT JOIN compatibility_profiles cp ON cp.id = ppl.compatibility_profile_id
          WHERE p.id IS NULL OR cp.id IS NULL
          LIMIT 5
        `
      }),
      buildCheck({
        key: 'conflicting_compatibility_rules',
        label: 'Product pairs with compatible and incompatible direct rules',
        countSql: `
          SELECT COUNT(*) as count
          FROM (
            SELECT source_product_id, target_product_id
            FROM product_compatibility_rules
            WHERE status = 'active'
            GROUP BY source_product_id, target_product_id
            HAVING SUM(CASE WHEN relation_type = 'incompatible' THEN 1 ELSE 0 END) > 0
               AND SUM(CASE WHEN relation_type IN ('compatible', 'recommended', 'required', 'alternative') THEN 1 ELSE 0 END) > 0
          )
        `,
        sampleSql: `
          SELECT source_product_id as sourceProductId, target_product_id as targetProductId, GROUP_CONCAT(relation_type, ',') as relationTypes
          FROM product_compatibility_rules
          WHERE status = 'active'
          GROUP BY source_product_id, target_product_id
          HAVING SUM(CASE WHEN relation_type = 'incompatible' THEN 1 ELSE 0 END) > 0
             AND SUM(CASE WHEN relation_type IN ('compatible', 'recommended', 'required', 'alternative') THEN 1 ELSE 0 END) > 0
          LIMIT 5
        `
      })
    ];

    const warningCount = checks.filter((check) => check.severity === 'warning').length;
    const criticalCount = checks.filter((check) => check.severity === 'critical').length;
    const issueCount = checks.reduce((sum, check) => sum + check.count, 0);
    return {
      generatedAt: new Date().toISOString(),
      checks,
      totals: {
        issueCount,
        warningCount,
        criticalCount
      }
    };
  }
}
