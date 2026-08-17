import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { nowIso } from './perfume.shared.js';
import type { AuditService } from './audit.service.js';
import type { PermissionService } from './permission.service.js';

export function deleteRecommendation(
  deps: { auditService: AuditService; permissionService: PermissionService },
  input: { recommendationId: string; actorUserId: string }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_recommendations', 'ليس لديك صلاحية إدارة توصيات العطور');
  return withTransaction(() => {
    const existing = db.prepare(`SELECT id FROM perfume_recommendations_v2 WHERE id = ?`).get(input.recommendationId) as { id: string } | undefined;
    if (!existing) throw new Error('الاقتراح غير موجود');
    db.prepare(`DELETE FROM perfume_recommendations_v2 WHERE id = ?`).run(input.recommendationId);
    deps.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'perfume.recommendation.deleted',
      moduleKey: 'Perfumes',
      entityType: 'perfume_recommendation',
      entityId: input.recommendationId,
      metadata: {},
      createdAt: nowIso()
    });
    return { id: input.recommendationId };
  });
}

export function generateAutoRecommendations(
  deps: { auditService: AuditService; permissionService: PermissionService },
  input: { actorUserId: string; topPerPerfume?: number }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_recommendations', 'ليس لديك صلاحية إدارة توصيات العطور');
  const limit = Math.max(1, Math.min(5, Number(input.topPerPerfume ?? 3)));
  return withTransaction(() => {
    const pairs = db.prepare(`
      WITH perfume_customer_pairs AS (
        SELECT DISTINCT s.customer_id as customerId, ps.perfume_id as perfumeId
        FROM sales s
        INNER JOIN sale_items si ON si.sale_id = s.id
        INNER JOIN perfume_sizes ps ON ps.product_id = si.product_id
        WHERE s.customer_id IS NOT NULL
      )
      SELECT a.perfumeId as perfumeId, b.perfumeId as recommendedPerfumeId, COUNT(*) as score
      FROM perfume_customer_pairs a
      INNER JOIN perfume_customer_pairs b ON b.customerId = a.customerId AND b.perfumeId <> a.perfumeId
      GROUP BY a.perfumeId, b.perfumeId
      HAVING COUNT(*) > 0
      ORDER BY a.perfumeId ASC, score DESC
    `).all() as Array<{ perfumeId: string; recommendedPerfumeId: string; score: number }>;
    let saved = 0;
    const reason = 'اقتراح تلقائي من مشتريات العملاء';
    const grouped = new Map<string, Array<{ perfumeId: string; recommendedPerfumeId: string; score: number }>>();
    for (const pair of pairs) {
      const arr = grouped.get(pair.perfumeId) ?? [];
      if (arr.length < limit) arr.push(pair);
      grouped.set(pair.perfumeId, arr);
    }
    for (const [, rows] of grouped) {
      for (const row of rows) {
        const existing = db.prepare(`SELECT id, reason FROM perfume_recommendations_v2 WHERE perfume_id = ? AND recommended_perfume_id = ?`).get(row.perfumeId, row.recommendedPerfumeId) as { id: string; reason: string | null } | undefined;
        const id = existing?.id ?? crypto.randomUUID();
        if (existing && existing.reason && !existing.reason.startsWith('اقتراح تلقائي')) continue;
        if (existing) {
          db.prepare(`UPDATE perfume_recommendations_v2 SET score = ?, reason = ? WHERE id = ?`).run(row.score, reason, id);
        } else {
          db.prepare(`INSERT INTO perfume_recommendations_v2 (id, perfume_id, recommended_perfume_id, score, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
            .run(id, row.perfumeId, row.recommendedPerfumeId, row.score, reason, nowIso());
        }
        saved += 1;
      }
    }
    deps.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'perfume.recommendation.auto-generated',
      moduleKey: 'Perfumes',
      entityType: 'perfume_recommendation',
      entityId: crypto.randomUUID(),
      metadata: { saved, limit },
      createdAt: nowIso()
    });
    return { saved };
  });
}

export function createRecommendation(
  deps: { auditService: AuditService; permissionService: PermissionService },
  input: { perfumeId: string; recommendedPerfumeId: string; score?: number; reason?: string | null; actorUserId: string }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_recommendations', 'ليس لديك صلاحية إدارة توصيات العطور');
  if (input.perfumeId === input.recommendedPerfumeId) throw new Error('لا يمكن اقتراح نفس العطر');
  return withTransaction(() => {
    const source = db.prepare(`SELECT id FROM perfume_items WHERE id = ?`).get(input.perfumeId) as { id: string } | undefined;
    const target = db.prepare(`SELECT id FROM perfume_items WHERE id = ?`).get(input.recommendedPerfumeId) as { id: string } | undefined;
    if (!source || !target) throw new Error('العطر أو الاقتراح غير موجود');
    const existing = db.prepare(`SELECT id FROM perfume_recommendations_v2 WHERE perfume_id = ? AND recommended_perfume_id = ?`)
      .get(input.perfumeId, input.recommendedPerfumeId) as { id: string } | undefined;
    const id = existing?.id ?? crypto.randomUUID();
    const ts = nowIso();
    if (existing) {
      db.prepare(`UPDATE perfume_recommendations_v2 SET score = ?, reason = ? WHERE id = ?`)
        .run(input.score ?? 1, input.reason ?? null, id);
    } else {
      db.prepare(`
        INSERT INTO perfume_recommendations_v2 (id, perfume_id, recommended_perfume_id, score, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, input.perfumeId, input.recommendedPerfumeId, input.score ?? 1, input.reason ?? null, ts);
    }
    deps.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'perfume.recommendation.saved',
      moduleKey: 'Perfumes',
      entityType: 'perfume_recommendation',
      entityId: id,
      metadata: input,
      createdAt: ts
    });
    return { id };
  });
}
