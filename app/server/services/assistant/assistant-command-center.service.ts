import { db } from '../../db/database.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AuditService } from '../audit.service.js';

export interface TimelineItem {
  id: string;
  type: 'plan' | 'draft' | 'approval' | 'mapping' | 'handoff';
  status: string;
  title: string;
  createdAt: string;
  riskLevel: string;
  module: string;
}

export interface PendingWorkCounts {
  drafts: number;
  approvals: number;
  mappings: number;
  handoffs: number;
}

export interface RiskSummary {
  high: number;
  medium: number;
  low: number;
}

export interface ActivityEvent {
  id: string;
  eventType: string;
  contextId: string;
  contextType: string;
  createdAt: string;
  details: Record<string, unknown>;
}

export interface TelegramActivity {
  lastCommands: Array<{ command: string; timestamp: string; chatId: string }>;
  lastDraftsFromTelegram: Array<{ title: string; draftType: string; timestamp: string }>;
  lastExports: Array<{ exportType: string; timestamp: string }>;
  lastApprovalRequests: Array<{ draftTitle: string; timestamp: string }>;
}

export interface DeveloperActivity {
  plans: Array<{ id: string; title: string; createdAt: string }>;
  drafts: Array<{ id: string; title: string; createdAt: string }>;
  exportedPrompts: Array<{ draftId: string; prompt: string; createdAt: string }>;
}

export interface CommandCenterSummary {
  timestamp: string;
  pending: PendingWorkCounts;
  risk: RiskSummary;
  recentItemCount: number;
  activePlans: number;
}

export class AssistantCommandCenterService {
  constructor(
    private runtimeEventService: RuntimeEventService,
    private auditService: AuditService
  ) {}

  private tableColumns(tableName: string): Set<string> {
    try {
      const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name?: string }>;
      return new Set(rows.map((row) => row.name).filter((name): name is string => Boolean(name)));
    } catch {
      return new Set();
    }
  }

  private warnMissingColumns(tableName: string, missingColumns: string[]): void {
    if (missingColumns.length > 0) {
      console.warn(`[AssistantCommandCenterService] Missing columns in ${tableName}: ${missingColumns.join(', ')}`);
    }
  }

  private safeParseJsonObject(value: unknown): Record<string, unknown> {
    if (value === null || value === undefined) {
      return {};
    }

    if (typeof value === 'object') {
      return Array.isArray(value) ? {} : (value as Record<string, unknown>);
    }

    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }

    return {};
  }

  private safeParseJson(value: unknown): unknown {
    if (value === null || value === undefined) {
      return {};
    }

    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        return {};
      }
    }

    return value;
  }

  /**
   * Get unified timeline from all assistant-related tables
   */
  getTimeline(limit: number = 100, filter?: 'plans' | 'drafts' | 'approvals' | 'mappings' | 'handoffs'): TimelineItem[] {
    const items: TimelineItem[] = [];

    try {
      // Plans
      if (!filter || filter === 'plans') {
        const plans = db.prepare(`
          SELECT 
            id, 
            title, 
            'plan' as type,
            status,
            risk_level as riskLevel,
            module,
            created_at as createdAt
          FROM assistant_plans
          ORDER BY created_at DESC
          LIMIT ${Math.min(limit, 100)}
        `).all() as any[];

        items.push(
          ...plans.map((p) => ({
            id: p.id,
            type: 'plan' as const,
            status: p.status,
            title: p.title,
            createdAt: p.createdAt,
            riskLevel: p.riskLevel || 'low',
            module: p.module || 'general'
          }))
        );
      }

      // Drafts
      if (!filter || filter === 'drafts') {
        const drafts = db.prepare(`
          SELECT 
            id,
            title,
            'draft' as type,
            status,
            draft_type as module,
            created_at as createdAt
          FROM assistant_drafts
          ORDER BY created_at DESC
          LIMIT ${Math.min(limit, 100)}
        `).all() as any[];

        items.push(
          ...drafts.map((d) => ({
            id: d.id,
            type: 'draft' as const,
            status: d.status,
            title: d.title,
            createdAt: d.createdAt,
            riskLevel: 'low',
            module: d.module || 'general'
          }))
        );
      }

      // Approvals
      if (!filter || filter === 'approvals') {
        const approvalColumns = this.tableColumns('approval_requests');
        // schema-compatible fallback: context_id -> entity_id/source_module/id
        const approvalTitleSelect = approvalColumns.has('context_id') ? 'context_id as title' : approvalColumns.has('entity_id') ? 'entity_id as title' : approvalColumns.has('source_module') ? 'source_module as title' : 'id as title';
        const approvals = db.prepare(`
          SELECT 
            id,
            'approval' as type,
            status,
            ${approvalTitleSelect},
            created_at as createdAt
          FROM approval_requests
          ORDER BY created_at DESC
          LIMIT ${Math.min(limit, 100)}
        `).all() as any[];

        items.push(
          ...approvals.map((a) => ({
            id: a.id,
            type: 'approval' as const,
            status: a.status,
            title: `Approval: ${a.title}`,
            createdAt: a.createdAt,
            riskLevel: 'medium',
            module: 'approval'
          }))
        );
      }

      // Mappings
      if (!filter || filter === 'mappings') {
        const mappings = db.prepare(`
          SELECT 
            id,
            'mapping' as type,
            status,
            draft_type as module,
            execution_mode as executionMode,
            risk_policy as riskPolicy,
            created_at as createdAt
          FROM approval_execution_mappings
          ORDER BY created_at DESC
          LIMIT ${Math.min(limit, 100)}
        `).all() as any[];

        items.push(
          ...mappings.map((m) => ({
            id: m.id,
            type: 'mapping' as const,
            status: m.status,
            title: `Mapping: ${m.module} (${m.executionMode})`,
            createdAt: m.createdAt,
            riskLevel: m.riskPolicy === 'high_risk' ? 'high' : 'medium',
            module: m.module || 'general'
          }))
        );
      }

      // Handoffs
      if (!filter || filter === 'handoffs') {
        const handoffColumns = this.tableColumns('manual_execution_handoffs');
        // schema-compatible fallback: handoff_module -> target_module/title
        const handoffModuleSelect = handoffColumns.has('target_module')
          ? 'target_module as module'
          : handoffColumns.has('title')
            ? 'title as module'
            : 'NULL as module';

        const handoffs = db.prepare(`
          SELECT 
            id,
            'handoff' as type,
            status,
            ${handoffModuleSelect},
            created_at as createdAt
          FROM manual_execution_handoffs
          ORDER BY created_at DESC
          LIMIT ${Math.min(limit, 100)}
        `).all() as any[];

        items.push(
          ...handoffs.map((h) => ({
            id: h.id,
            type: 'handoff' as const,
            status: h.status,
            title: `Handoff: ${h.module}`,
            createdAt: h.createdAt,
            riskLevel: 'high',
            module: h.module || 'general'
          }))
        );
      }

      // Sort by created time and limit
      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return items.slice(0, limit);
    } catch (error) {
      console.error('Error getting timeline:', error);
      return [];
    }
  }

  /**
   * Get counts of pending work items
   */
  getPendingWorkCounts(): PendingWorkCounts {
    try {
      const drafts =
        (db.prepare("SELECT COUNT(*) as c FROM assistant_drafts WHERE status = 'draft'").get() as any)?.c || 0;
      const approvals =
        (db
          .prepare("SELECT COUNT(*) as c FROM approval_requests WHERE status IN ('pending', 'approved')")
          .get() as any)?.c || 0;
      const mappings =
        (db
          .prepare(
            "SELECT COUNT(*) as c FROM approval_execution_mappings WHERE status IN ('created', 'mapped', 'review_ready')"
          )
          .get() as any)?.c || 0;
      const handoffs =
        (db
          .prepare(
            "SELECT COUNT(*) as c FROM manual_execution_handoffs WHERE status IN ('pending', 'in_review')"
          )
          .get() as any)?.c || 0;

      return { drafts, approvals, mappings, handoffs };
    } catch (error) {
      console.error('Error getting pending work counts:', error);
      return { drafts: 0, approvals: 0, mappings: 0, handoffs: 0 };
    }
  }

  /**
   * Get risk summary based on plans and mappings
   */
  getRiskSummary(): RiskSummary {
    try {
      // Get risk distribution from plans
      const planRisks = db.prepare(`
        SELECT 
          COALESCE(risk_level, 'low') as level,
          COUNT(*) as count
        FROM assistant_plans
        WHERE status != 'abandoned'
        GROUP BY risk_level
      `).all() as any[];

      // Get risk distribution from mappings
      const mappingRisks = db.prepare(`
        SELECT 
          CASE 
            WHEN risk_policy = 'high_risk' THEN 'high'
            WHEN risk_policy = 'medium_risk' THEN 'medium'
            ELSE 'low'
          END as level,
          COUNT(*) as count
        FROM approval_execution_mappings
        WHERE status != 'failed'
        GROUP BY risk_policy
      `).all() as any[];

      let high = 0, medium = 0, low = 0;

      planRisks.forEach((r: any) => {
        if (r.level === 'high') high += r.count;
        else if (r.level === 'medium') medium += r.count;
        else low += r.count;
      });

      mappingRisks.forEach((r: any) => {
        if (r.level === 'high') high += r.count;
        else if (r.level === 'medium') medium += r.count;
        else low += r.count;
      });

      return { high, medium, low };
    } catch (error) {
      console.error('Error getting risk summary:', error);
      return { high: 0, medium: 0, low: 0 };
    }
  }

  /**
   * Get activity feed from runtime events
   */
  getActivityFeed(limit: number = 50): ActivityEvent[] {
    try {
      const runtimeColumns = this.tableColumns('runtime_events');
      const missingColumns: string[] = [];
      const contextIdSelect = runtimeColumns.has('context_id') ? 'context_id as contextId' : runtimeColumns.has('aggregate_id') ? 'aggregate_id as contextId' : 'NULL as contextId';
      const contextTypeSelect = runtimeColumns.has('context_type') ? 'context_type as contextType' : runtimeColumns.has('aggregate_type') ? 'aggregate_type as contextType' : runtimeColumns.has('source_module') ? 'source_module as contextType' : 'NULL as contextType';
      const detailsSelect = runtimeColumns.has('details') ? 'details' : runtimeColumns.has('payload') ? 'payload as details' : runtimeColumns.has('payload_json') ? 'payload_json as details' : 'NULL as details';

      const eventTypes = [
        'assistant.plan_created',
        'assistant.draft_created',
        'assistant.draft_approval_requested',
        'approval.execution_mapped',
        'manual_handoff.created',
        'manual_handoff.opened',
        'manual_handoff.completed_manually'
      ];

      const placeholders = eventTypes.map(() => '?').join(',');
      const events = db.prepare(`
        SELECT 
          id,
          event_type as eventType,
          ${contextIdSelect},
          ${contextTypeSelect},
          created_at as createdAt,
          ${detailsSelect}
        FROM runtime_events
        WHERE event_type IN (${placeholders})
        ORDER BY created_at DESC
        LIMIT ?
      `).all(...eventTypes, limit) as any[];

      return events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        contextId: e.contextId,
        contextType: e.contextType,
        createdAt: e.createdAt,
        details: this.safeParseJsonObject(this.safeParseJson(e.details))
      }));
    } catch (error) {
      console.error('Error getting activity feed:', error);
      return [];
    }
  }

  /**
   * Get Telegram activity summary
   */
  getTelegramActivity(): TelegramActivity {
    try {
      // This would require Telegram activity logging tables
      // For now, return empty activity since Telegram logging may not be implemented
      return {
        lastCommands: [],
        lastDraftsFromTelegram: [],
        lastExports: [],
        lastApprovalRequests: []
      };
    } catch (error) {
      console.error('Error getting Telegram activity:', error);
      return {
        lastCommands: [],
        lastDraftsFromTelegram: [],
        lastExports: [],
        lastApprovalRequests: []
      };
    }
  }

  /**
   * Get developer activity (developer module)
   */
  getDeveloperActivity(): DeveloperActivity {
    try {
      const mappingColumns = this.tableColumns('approval_execution_mappings');
      // schema-compatible fallback: payload -> result_json/reason
      const promptSelect = mappingColumns.has('payload') ? 'payload as prompt' : mappingColumns.has('result_json') ? 'result_json as prompt' : mappingColumns.has('reason') ? 'reason as prompt' : 'NULL as prompt';

      const plans = db.prepare(`
        SELECT id, title, created_at as createdAt
        FROM assistant_plans
        WHERE module = 'developer'
        ORDER BY created_at DESC
        LIMIT 20
      `).all() as any[];

      const drafts = db.prepare(`
        SELECT id, title, created_at as createdAt
        FROM assistant_drafts
        WHERE module = 'developer' OR draft_type = 'developer.codex_prompt_draft'
        ORDER BY created_at DESC
        LIMIT 20
      `).all() as any[];

      const prompts = db.prepare(`
        SELECT 
          id,
          draft_id as draftId,
          ${promptSelect},
          created_at as createdAt
        FROM approval_execution_mappings
        WHERE execution_mode = 'read_only_export'
        AND draft_type = 'developer.codex_prompt_draft'
        ORDER BY created_at DESC
        LIMIT 20
      `).all() as any[];

      return {
        plans: plans.map((p) => ({ id: p.id, title: p.title, createdAt: p.createdAt })),
        drafts: drafts.map((d) => ({ id: d.id, title: d.title, createdAt: d.createdAt })),
        exportedPrompts: prompts.map((p) => ({
          draftId: p.draftId,
          prompt: JSON.stringify(this.safeParseJson(p.prompt)),
          createdAt: p.createdAt
        }))
      };
    } catch (error) {
      console.error('Error getting developer activity:', error);
      return {
        plans: [],
        drafts: [],
        exportedPrompts: []
      };
    }
  }

  /**
   * Get complete command center summary
   */
  getSummary(): CommandCenterSummary {
    try {
      const pending = this.getPendingWorkCounts();
      const risk = this.getRiskSummary();

      const recentItems = db.prepare(`
        SELECT COUNT(*) as c FROM (
          SELECT created_at FROM assistant_plans WHERE created_at > datetime('now', '-7 days')
          UNION ALL
          SELECT created_at FROM assistant_drafts WHERE created_at > datetime('now', '-7 days')
          UNION ALL
          SELECT created_at FROM approval_requests WHERE created_at > datetime('now', '-7 days')
          UNION ALL
          SELECT created_at FROM approval_execution_mappings WHERE created_at > datetime('now', '-7 days')
          UNION ALL
          SELECT created_at FROM manual_execution_handoffs WHERE created_at > datetime('now', '-7 days')
        )
      `).get() as any;

      const activePlans = db.prepare(
        "SELECT COUNT(*) as c FROM assistant_plans WHERE status IN ('planning', 'in_progress')"
      ).get() as any;

      return {
        timestamp: new Date().toISOString(),
        pending,
        risk,
        recentItemCount: recentItems?.c || 0,
        activePlans: activePlans?.c || 0
      };
    } catch (error) {
      console.error('Error getting command center summary:', error);
      return {
        timestamp: new Date().toISOString(),
        pending: { drafts: 0, approvals: 0, mappings: 0, handoffs: 0 },
        risk: { high: 0, medium: 0, low: 0 },
        recentItemCount: 0,
        activePlans: 0
      };
    }
  }

  /**
   * Log command center opened event
   */
  logCommandCenterOpened(userId: string, role: string): void {
    try {
      this.runtimeEventService.emitEvent({
        type: 'assistant.command_center_opened',
        payload: { role, timestamp: new Date().toISOString() },
        sourceModule: 'command_center',
        severity: 'info'
      });

      // Log to audit
      // Note: AuditService method call would go here if needed
    } catch (error) {
      console.error('Error logging command center opened:', error);
    }
  }
}

