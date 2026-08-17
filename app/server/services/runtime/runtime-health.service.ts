import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import { RuntimeEventService } from './runtime-event.service.js';

export type RuntimeHealthIssueLevel = 'critical' | 'warning' | 'info';

export interface RuntimeHealthIssue {
  level: RuntimeHealthIssueLevel;
  code: string;
  message: string;
  suggestedAction?: string | null;
  canAutoFix?: boolean;
  riskLevel?: 'low' | 'medium' | 'high' | 'critical';
  commandName?: string | null;
  // optional structured payload for cycles/duplicates
  details?: Record<string, unknown> | null;
}

function nowIso() {
  return new Date().toISOString();
}

function tableExists(tableName: string) {
  const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

const DIRECTIONAL_GRAPH_EDGE_TYPES = new Set(['replacement_for', 'upgrade_of', 'requires', 'required', 'parent_of', 'depends_on']);

export class RuntimeHealthService {
  constructor(private readonly eventService?: RuntimeEventService) {}

  getRuntimeHealthSummary() {
    const graphHealth = this.runCompatibilityGraphHealthChecks();
    const eventStats = this.eventService?.getEventStats?.() ?? {
      total: 0,
      unprocessed: 0,
      bySeverity: {},
      bySourceModule: {},
      latestCreatedAt: null
    };
    const critical = graphHealth.issues.filter((issue) => issue.level === 'critical');
    const warnings = graphHealth.issues.filter((issue) => issue.level === 'warning');
    const infos = graphHealth.issues.filter((issue) => issue.level === 'info');

    // Integrate Telegram observer health without making Telegram disabled a critical failure
    let telegramInfo: { enabled: boolean; degraded?: boolean; message?: string; botTokenMasked?: string | null; observerStatus?: string } | null = null;
    try {
      const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'telegram.config' LIMIT 1`).get() as { valueJson?: string } | undefined;
      if (row && row.valueJson) {
        const cfg = JSON.parse(row.valueJson);
        const enabled = Boolean(cfg?.enabled);
        const hasToken = Boolean(cfg?.botToken);
        const hasChatIds = Array.isArray(cfg?.chatIds) ? cfg.chatIds.length > 0 : Boolean(cfg?.chatId);
        const degraded = enabled && (!hasToken || !hasChatIds);
        telegramInfo = {
          enabled,
          degraded,
          message: !enabled ? 'disabled' : degraded ? 'Telegram observer enabled but missing token or chatIds' : 'ok',
          botTokenMasked: hasToken ? String(cfg.botToken).slice(0, 4) + '***' : null,
          observerStatus: !enabled ? 'disabled' : degraded ? 'degraded' : 'configured'
        };
        if (degraded) {
          warnings.push({ level: 'warning', code: 'telegram_degraded', message: 'Telegram observer configuration is incomplete', suggestedAction: 'Provide botToken and chatIds', details: { botTokenMasked: telegramInfo.botTokenMasked } });
        } else if (enabled) {
          // check recent failures in delivery log
          try {
            const recentFails = db.prepare(`SELECT COUNT(1) as c FROM telegram_delivery_log WHERE status = 'failed' AND created_at > datetime('now', '-10 minutes')`).get() as { c?: number } | undefined;
            const failCount = Number(recentFails?.c ?? 0);
            if (failCount > 10) {
              warnings.push({ level: 'warning', code: 'telegram_delivery_failures', message: `Telegram delivery failed ${failCount} times in last 10 minutes`, suggestedAction: 'Investigate network or bot token', details: { failCount } });
            }
          } catch {}
        }
      }
    } catch {}

    const backupSummary = {
      totalBackups: 0,
      latestBackupStatus: null as string | null,
      latestBackupAt: null as string | null,
      latestVerifiedAt: null as string | null,
      failedCount: 0,
      pendingVerificationCount: 0,
      lastRestoreStatus: null as string | null,
      lastRestoreAt: null as string | null
    };

    try {
      const counts = db.prepare(`
        SELECT
          COUNT(1) as total,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
          SUM(CASE WHEN status = 'created' THEN 1 ELSE 0 END) as pending
        FROM backup_records
      `).get() as { total?: number; failed?: number; pending?: number } | undefined;
      backupSummary.totalBackups = Number(counts?.total ?? 0);
      backupSummary.failedCount = Number(counts?.failed ?? 0);
      backupSummary.pendingVerificationCount = Number(counts?.pending ?? 0);

      const latestBackup = db.prepare(`
        SELECT status, created_at as createdAt, verified_at as verifiedAt
        FROM backup_records
        ORDER BY created_at DESC
        LIMIT 1
      `).get() as { status?: string; createdAt?: string; verifiedAt?: string } | undefined;
      if (latestBackup) {
        backupSummary.latestBackupStatus = latestBackup.status ?? null;
        backupSummary.latestBackupAt = latestBackup.createdAt ?? null;
        backupSummary.latestVerifiedAt = latestBackup.verifiedAt ?? null;
      }

      const latestRestore = db.prepare(`
        SELECT status, completed_at as completedAt
        FROM restore_records
        ORDER BY started_at DESC
        LIMIT 1
      `).get() as { status?: string; completedAt?: string } | undefined;
      if (latestRestore) {
        backupSummary.lastRestoreStatus = latestRestore.status ?? null;
        backupSummary.lastRestoreAt = latestRestore.completedAt ?? null;
      }
    } catch {
      // best effort only
    }

    let maintenanceMode = false;
    try {
      const maintenanceRow = db.prepare(`SELECT value_json FROM app_settings WHERE key = 'runtime.maintenance_mode' LIMIT 1`).get() as { value_json?: string } | undefined;
      if (maintenanceRow?.value_json) {
        const parsed = JSON.parse(maintenanceRow.value_json);
        maintenanceMode = parsed?.enabled === true;
      }
    } catch {
      maintenanceMode = false;
    }

    if (backupSummary.totalBackups === 0) {
      warnings.push({
        level: 'warning',
        code: 'backup_missing',
        message: 'No backups have been created yet',
        suggestedAction: 'Create a backup to establish a recovery point'
      });
    }

    if (maintenanceMode) {
      warnings.push({
        level: 'warning',
        code: 'maintenance_mode_active',
        message: 'System is currently in maintenance mode',
        suggestedAction: 'Exit maintenance mode once recovery or maintenance tasks complete'
      });
    }

    const telegramCommandPollingOffset = (() => {
      try {
        const row = db.prepare(`SELECT value_json as valueJson FROM telegram_runtime_state WHERE key = ? LIMIT 1`).get('telegram.command_polling.offset') as { valueJson?: string } | undefined;
        const parsed = row?.valueJson ? JSON.parse(row.valueJson) : {};
        return {
          offset: Number(parsed?.offset ?? 0),
          updatedAt: parsed?.updatedAt ?? null
        };
      } catch {
        return { offset: 0, updatedAt: null };
      }
    })();

    const telegramAuthorizedChatsCount = (() => {
      const explicit = db.prepare(`SELECT chat_id as chatId FROM telegram_authorized_chats WHERE enabled = 1`).all() as Array<{ chatId?: string }>;
      const explicitIds = new Set(explicit.map((row) => String(row.chatId ?? '').trim()).filter(Boolean));
      const configRow = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'telegram.config' LIMIT 1`).get() as { valueJson?: string } | undefined;
      if (configRow?.valueJson) {
        try {
          const cfg = JSON.parse(configRow.valueJson);
          const addIds = (ids: unknown) => {
            if (!Array.isArray(ids)) return;
            for (const id of ids) {
              const normalized = String(id ?? '').trim();
              if (normalized) explicitIds.add(normalized);
            }
          };
          addIds(cfg?.ownerChatIds);
          addIds(cfg?.adminChatIds);
          addIds(cfg?.inventoryChatIds);
          addIds(cfg?.marketingChatIds);
        } catch {}
      }
      return explicitIds.size;
    })();
    const telegramCommandStats = (() => {
      try {
        const row = db.prepare(`
          SELECT
            MAX(created_at) as lastCommandAt,
            SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failedCommandCount,
            SUM(CASE WHEN status = 'rate_limited' THEN 1 ELSE 0 END) as rateLimitedCount
          FROM telegram_command_log
        `).get() as { lastCommandAt?: string | null; failedCommandCount?: number | null; rateLimitedCount?: number | null } | undefined;
        return {
          lastCommandAt: row?.lastCommandAt ?? null,
          failedCommandCount: Number(row?.failedCommandCount ?? 0),
          rateLimitedCount: Number(row?.rateLimitedCount ?? 0)
        };
      } catch {
        return { lastCommandAt: null, failedCommandCount: 0, rateLimitedCount: 0 };
      }
    })();
    const approvalPendingCount = Number((db.prepare(`SELECT COUNT(1) as c FROM approval_requests WHERE status = 'pending'`).get() as { c?: number } | undefined)?.c ?? 0);
    const approvalExpiredCount = Number((db.prepare(`SELECT COUNT(1) as c FROM approval_requests WHERE status = 'expired'`).get() as { c?: number } | undefined)?.c ?? 0);

    let approvalExecutableCount = 0;
    let approvalFailedExecutionCount = 0;
    if (tableExists('approval_action_executions')) {
      approvalExecutableCount = Number((db.prepare(`
        SELECT COUNT(1) as c
        FROM approval_requests r
        WHERE r.status = 'approved'
          AND NOT EXISTS (
            SELECT 1 FROM approval_action_executions e
            WHERE e.approval_request_id = r.id AND e.status = 'success'
          )
      `).get() as { c?: number } | undefined)?.c ?? 0);
      approvalFailedExecutionCount = Number((db.prepare(`SELECT COUNT(1) as c FROM approval_action_executions WHERE status = 'failed'`).get() as { c?: number } | undefined)?.c ?? 0);
    }

    const status = critical.length > 0 ? 'critical' : warnings.length > 0 ? 'degraded' : 'healthy';
    const recoveryActions: string[] = [];
    if (graphHealth.issues.some((i) => i.code === 'duplicate_edge')) recoveryActions.push('deduplicateGraphEdges');
    if (graphHealth.issues.some((i) => i.code === 'graph_cycle' || i.code === 'cycle_detected')) recoveryActions.push('resolveGraphCycle');
    if (graphHealth.issues.length) recoveryActions.push('rebuildCompatibilityGraphCache');

    return {
      ok: status === 'healthy',
      status,
      criticalCount: critical.length,
      warningCount: warnings.length + infos.length,
      critical: critical,
      warnings: warnings.concat(infos),
      modules: [
        'compatibility_graph',
        'runtime_events',
        'runtime_cache',
        'backup_restore',
        'maintenance'
      ],
      recoveryActions,
      lastCheckedAt: nowIso(),
      eventStats,
      migrationReady: tableExists('runtime_events'),
      backupSummary,
      maintenanceMode,
      telegram: {
        enabled: Boolean(telegramInfo?.enabled ?? false),
        observerStatus: telegramInfo?.observerStatus ?? 'disabled',
        commandPollingStatus: !telegramInfo?.enabled ? 'disabled' : telegramInfo?.degraded ? 'degraded' : telegramCommandPollingOffset.updatedAt ? 'active' : 'configured',
        commandPollingOffset: telegramCommandPollingOffset,
        authorizedChatsCount: telegramAuthorizedChatsCount,
        lastCommandAt: telegramCommandStats.lastCommandAt,
        failedCommandCount: telegramCommandStats.failedCommandCount,
        rateLimitedCount: telegramCommandStats.rateLimitedCount
      },
      approval: {
        pendingCount: approvalPendingCount,
        expiredCount: approvalExpiredCount,
        executableCount: approvalExecutableCount,
        failedExecutionCount: approvalFailedExecutionCount
      }
    };
  }

  runCompatibilityGraphHealthChecks() {
    const issues: RuntimeHealthIssue[] = [];

    // Duplicate edges grouped by canonical key (source, target, edge_type, profile)
    const dupRows = db.prepare(`
      SELECT
        e.id, e.source_product_id as sourceProductId, e.target_product_id as targetProductId,
        e.edge_type as edgeType, e.confidence, e.source_kind as sourceKind, e.source_id as sourceId,
        COALESCE(cpp.compatibility_profile_id, NULL) as compatibilityProfileId, e.updated_at as updatedAt
      FROM product_graph_edges e
      LEFT JOIN compatibility_profile_products cpp ON e.source_kind = 'profile' AND e.source_id = cpp.id
      WHERE e.status = 'active'
    `).all() as Array<Record<string, unknown>>;

    // group by key
    const groups = new Map<string, Array<Record<string, unknown>>>();
    for (const r of dupRows) {
      const key = `${String(r.sourceProductId)}::${String(r.targetProductId)}::${String(r.edgeType)}::${String(r.compatibilityProfileId ?? '')}`;
      const arr = groups.get(key) ?? [];
      arr.push(r);
      groups.set(key, arr);
    }

    for (const [key, arr] of groups) {
      if (arr.length <= 1) continue;
      // build details
      const duplicateEdgeIds = arr.map((a) => String(a.id));
      const confidenceValues = arr.map((a) => Number(a.confidence ?? 0));
      const approvalStates = arr.map((a) => String(a.sourceKind ?? 'unknown'));
      const [s, t, et] = key.split('::');
      issues.push({
        level: 'warning',
        code: 'duplicate_edge',
        message: `Duplicate edges between ${s} -> ${t} (${et})`,
        suggestedAction: 'merge_duplicate_edges',
        canAutoFix: true,
        riskLevel: 'medium',
        details: {
          sourceProductId: s,
          targetProductId: t,
          relationType: et,
          duplicateEdgeIds,
          confidenceValues,
          approvalStates
        }
      });
    }

    // stale edges
    const staleEdges = db
      .prepare(`
        SELECT id
        FROM product_graph_edges
        WHERE status = 'active' AND updated_at < datetime('now', '-180 days')
        LIMIT 5
      `)
      .all() as Array<Record<string, unknown>>;
    if (staleEdges.length) {
      issues.push({ level: 'info', code: 'stale_edge', message: `${staleEdges.length} edges older than 180 days`, suggestedAction: 'Review and refresh profiles or rules' });
    }

    // low confidence approved
    const lowConfidence = db
      .prepare(`
        SELECT id, source_product_id as s, target_product_id as t
        FROM product_graph_edges
        WHERE approval_state = 'approved' AND confidence < 0.3
        LIMIT 10
      `)
      .all() as Array<Record<string, unknown>>;
    for (const row of lowConfidence) {
      issues.push({ level: 'warning', code: 'low_confidence_approved', message: `Low confidence approved edge ${String(row.id)} between ${String(row.s)} and ${String(row.t)}`, suggestedAction: 'Consider manual review or suppression', riskLevel: 'medium' });
    }

    // Cycle detection with detailed cycle info
    const adj = new Map<string, string[]>();
    const edges = db.prepare(`
      SELECT id, source_product_id as s, target_product_id as t, edge_type as et, confidence, source_kind as sourceKind, source_id as sourceId
      FROM product_graph_edges
      WHERE status = 'active' AND approval_state = 'approved'
    `).all().filter((edge: Record<string, unknown>) => DIRECTIONAL_GRAPH_EDGE_TYPES.has(String(edge.et))) as Array<Record<string, unknown>>;
    const nameMap = new Map<string, string>();
    const productIds = new Set<string>();
    for (const e of edges) {
      const s = String(e.s);
      const t = String(e.t);
      productIds.add(s);
      productIds.add(t);
      const list = adj.get(s) ?? [];
      list.push(t);
      adj.set(s, list);
    }

    const visitedGlobal = new Set<string>();
    const cyclesFound: Array<{ id: string; products: string[]; edges: string[]; relationTypes: string[]; confidence: number[]; sources: Array<Record<string, unknown>> }> = [];

    function dfs(start: string, node: string, stack: string[], seen: Set<string>) {
      if (seen.has(node)) return;
      seen.add(node);
      const outs = adj.get(node) ?? [];
      for (const out of outs) {
        const idx = stack.indexOf(out);
        if (idx !== -1) {
          // cycle from stack[idx] .. end + out
          const cycleNodes = stack.slice(idx).concat(out);
          // collect edges that connect these nodes sequentially
          const cycleEdges: string[] = [];
          const relationTypes: string[] = [];
          const confidences: number[] = [];
          const sources: Array<Record<string, unknown>> = [];
          for (let i = 0; i < cycleNodes.length - 1; i++) {
            const a = cycleNodes[i];
            const b = cycleNodes[i + 1];
            const match = edges.find((er) => String(er.s) === a && String(er.t) === b);
            if (match) {
              cycleEdges.push(String(match.id));
              relationTypes.push(String(match.et));
              confidences.push(Number(match.confidence ?? 0));
              sources.push({ sourceKind: match.sourceKind, sourceId: match.sourceId });
            }
          }
          const cycleId = crypto.randomUUID();
          cyclesFound.push({ id: cycleId, products: cycleNodes, edges: cycleEdges, relationTypes, confidence: confidences, sources });
        } else {
          stack.push(out);
          dfs(start, out, stack, seen);
          stack.pop();
        }
      }
    }

    for (const pid of Array.from(productIds)) {
      if (visitedGlobal.has(pid)) continue;
      const seen = new Set<string>();
      try {
        dfs(pid, pid, [pid], seen);
      } catch {}
      for (const x of seen) visitedGlobal.add(x);
    }

    for (const cyc of cyclesFound.slice(0, 10)) {
      // map product names
      const names = (db.prepare(`SELECT id, name FROM products WHERE id IN (${cyc.products.map(() => '?').join(',')})`).all(...cyc.products) as Array<{ id: string; name: string }>).reduce((acc, r) => { acc[r.id] = r.name; return acc; }, {} as Record<string, string>);
      const involvedProductNames = cyc.products.map((p) => names[p] ?? null);
      const lowestConfIdx = cyc.confidence.reduce((minIdx, cur, idx, arr) => (cur < (arr[minIdx] ?? Infinity) ? idx : minIdx), 0);
      issues.push({
        level: 'critical',
        code: 'graph_cycle',
        message: `Cycle detected involving products ${cyc.products.join(',')}`,
        suggestedAction: 'suppress_lowest_confidence_edge',
        canAutoFix: true,
        riskLevel: 'critical',
        details: {
          cycleId: cyc.id,
          involvedProductIds: cyc.products,
          involvedProductNames,
          edgeIds: cyc.edges,
          relationTypes: cyc.relationTypes,
          confidence: cyc.confidence,
          source: cyc.sources,
          suggestedAction: 'suppress_lowest_confidence_edge',
          lowestConfidenceEdgeIndex: lowestConfIdx
        }
      });
      // persist minimal conflict row for operator visibility
      const now = new Date().toISOString();
      const existing = db.prepare(`SELECT id FROM compatibility_conflicts WHERE conflict_type = 'circular_relation' AND details_json = ? LIMIT 1`).get(JSON.stringify({ edgeIds: cyc.edges })) as { id?: string } | undefined;
      if (!existing) {
        const conflictId = crypto.randomUUID();
        db.prepare(`INSERT INTO compatibility_conflicts (id, conflict_type, severity, details_json, approval_state, created_at, updated_at) VALUES (?, 'circular_relation', 'critical', ?, 'open', ?, ?)`)
          .run(conflictId, JSON.stringify({ cycleId: cyc.id, edgeIds: cyc.edges, productIds: cyc.products }), now, now);
      }
    }

    if (tableExists('sales_items')) {
      const usedInSales = db
        .prepare(`
          SELECT e.id, e.source_product_id as s, e.target_product_id as t
          FROM product_graph_edges e
          JOIN sales_items si ON (si.product_id = e.source_product_id OR si.product_id = e.target_product_id)
          WHERE e.edge_type = 'incompatible_with' AND e.approval_state = 'approved'
          LIMIT 5
        `)
        .all() as Array<Record<string, unknown>>;

      for (const row of usedInSales) {
        issues.push({
          level: 'critical',
          code: 'approved_incompatible_in_sales',
          message: `Approved incompatible edge ${String(row.id)} used in sales`,
          suggestedAction: 'Block sale or review rule'
        });
      }

      const orphanedProducts = db
        .prepare(`
          SELECT p.id, p.name, COUNT(si.id) as sales
          FROM products p
          JOIN sales_items si ON si.product_id = p.id
          GROUP BY p.id
          HAVING sales > 50 AND NOT EXISTS (SELECT 1 FROM product_graph_edges e WHERE e.source_product_id = p.id LIMIT 1)
          LIMIT 5
        `)
        .all() as Array<Record<string, unknown>>;

      for (const row of orphanedProducts) {
        issues.push({
          level: 'info',
          code: 'high_sales_no_compat',
          message: `Product ${String(row.id)} has high sales but no compatibility edges`,
          suggestedAction: 'Consider importing compatibility for this product'
        });
      }
    }

    if (tableExists('compatibility_rules')) {
      const missingEvidence = db
        .prepare(`
          SELECT id
          FROM compatibility_rules
          WHERE (evidence IS NULL OR TRIM(evidence) = '') AND approval_state = 'approved'
          LIMIT 10
        `)
        .all() as Array<Record<string, unknown>>;

      for (const row of missingEvidence) {
        issues.push({
          level: 'warning',
          code: 'rule_no_evidence',
          message: `Approved rule ${String(row.id)} has no evidence`,
          suggestedAction: 'Attach evidence or reduce confidence'
        });
      }
    }

    const criticalIssues = issues.filter((issue) => issue.level === 'critical');
    if (criticalIssues.length && this.eventService) {
      try {
        this.eventService.emitEvent({
          type: 'compatibility.graph_health_warning',
          payload: { criticalCount: criticalIssues.length, sample: criticalIssues.slice(0, 3) },
          actorUserId: null
        });
      } catch {
        // ignore event persistence failures here
      }
    }

    return {
      generatedAt: nowIso(),
      issues
    };
  }
}
