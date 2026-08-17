import { db } from '../../db/database.js';
import type { ExecutiveCopilotFinalService } from '../business-intelligence/executive-copilot-final.service.js';

type Row = Record<string, unknown>;

export interface AiContextBuildInput {
  purpose?: string | null;
  focus?: string | null;
  limit?: number;
}

export interface AiContextSummary {
  generatedAt: string;
  purpose: string | null;
  focus: string | null;
  executiveFinal: Record<string, unknown> | null;
  executiveCopilot: Record<string, unknown> | null;
  decisions: Row[];
  risks: Row[];
  opportunities: Row[];
  workforce: Record<string, unknown>;
  customers: Record<string, unknown>;
  marketing: Record<string, unknown>;
  dataQuality: {
    missingSources: string[];
    warnings: string[];
  };
}

export class AiContextBuilderService {
  constructor(private readonly executiveCopilotFinalService?: ExecutiveCopilotFinalService) {}

  buildContextSummary(input: AiContextBuildInput = {}): AiContextSummary {
    const limit = this.normalizeLimit(input.limit, 3, 10);
    const missingSources: string[] = [];
    const warnings: string[] = [];

    const executiveFinal = this.buildExecutiveFinalContext(missingSources, warnings);
    const executiveCopilot = this.buildExecutiveCopilotContext(missingSources);
    const decisions = this.listDecisions(limit, missingSources);
    const risks = [
      ...this.listRootCauses(limit, missingSources),
      ...this.listAlertGroups(limit, missingSources)
    ].slice(0, limit);
    const opportunities = [
      ...this.listBusinessRecommendations(limit, missingSources),
      ...this.listMarketingOpportunities(limit, missingSources)
    ].slice(0, limit);

    return {
      generatedAt: new Date().toISOString(),
      purpose: input.purpose ?? null,
      focus: input.focus ?? null,
      executiveFinal,
      executiveCopilot,
      decisions,
      risks,
      opportunities,
      workforce: this.buildWorkforceContext(missingSources),
      customers: this.buildCustomerContext(missingSources),
      marketing: this.buildMarketingContext(missingSources, warnings),
      dataQuality: {
        missingSources: Array.from(new Set(missingSources)),
        warnings: Array.from(new Set(warnings))
      }
    };
  }

  private buildExecutiveFinalContext(missingSources: string[], warnings: string[]) {
    if (!this.tableExists('executive_copilot_final_snapshots')) {
      missingSources.push('executive_copilot_final_snapshots');
      return null;
    }
    try {
      const dashboard = this.executiveCopilotFinalService?.getExecutiveDashboard();
      if (dashboard) {
        const dataQuality = dashboard.dataQuality ?? {};
        if (Array.isArray(dataQuality.missingSourceWarnings)) warnings.push(...dataQuality.missingSourceWarnings);
        return {
          overallStatus: dashboard.overallStatus,
          companyScore: dashboard.companyScore,
          executiveSummary: dashboard.executiveSummary,
          nextBestAction: dashboard.nextBestAction,
          topRisks: dashboard.topRisks.slice(0, 3),
          topOpportunities: dashboard.topOpportunities.slice(0, 3),
          topDecision: dashboard.topDecision,
          dataQuality,
          confidenceScore: dashboard.confidenceScore,
          createdAt: dashboard.createdAt
        };
      }
    } catch (error) {
      warnings.push(`executive_copilot_final unavailable: ${this.errorMessage(error)}`);
    }

    const row = db.prepare(`
      SELECT overall_status as overallStatus, company_score as companyScore, executive_summary as executiveSummary,
             next_best_action_json as nextBestActionJson, top_risks_json as topRisksJson,
             top_opportunities_json as topOpportunitiesJson, top_decision_json as topDecisionJson,
             data_quality_json as dataQualityJson, confidence_score as confidenceScore, created_at as createdAt
      FROM executive_copilot_final_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as Row | undefined;
    if (!row) {
      warnings.push('executive_copilot_final_snapshots has no rows');
      return null;
    }
    return {
      overallStatus: row.overallStatus,
      companyScore: row.companyScore,
      executiveSummary: row.executiveSummary,
      nextBestAction: this.parseJson(row.nextBestActionJson),
      topRisks: this.parseArray(row.topRisksJson).slice(0, 3),
      topOpportunities: this.parseArray(row.topOpportunitiesJson).slice(0, 3),
      topDecision: this.parseJson(row.topDecisionJson),
      dataQuality: this.parseJson(row.dataQualityJson),
      confidenceScore: row.confidenceScore,
      createdAt: row.createdAt
    };
  }

  private buildExecutiveCopilotContext(missingSources: string[]) {
    if (!this.tableExists('executive_copilot_briefs')) {
      missingSources.push('executive_copilot_briefs');
      return null;
    }
    const row = db.prepare(`
      SELECT title, summary, overall_health_score as overallHealthScore, confidence_score as confidenceScore, created_at as createdAt
      FROM executive_copilot_briefs
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as Row | undefined;
    return row ?? null;
  }

  private listDecisions(limit: number, missingSources: string[]) {
    if (!this.tableExists('business_decisions')) {
      missingSources.push('business_decisions');
      return [];
    }
    return db.prepare(`
      SELECT id, module, title, problem_summary as problemSummary, confidence_score as confidenceScore,
             risk_score as riskScore, impact_score as impactScore, status, updated_at as updatedAt
      FROM business_decisions
      WHERE status = 'recommended'
      ORDER BY impact_score DESC, confidence_score DESC, updated_at DESC
      LIMIT ?
    `).all(limit) as Row[];
  }

  private listRootCauses(limit: number, missingSources: string[]) {
    if (!this.tableExists('business_root_causes')) {
      missingSources.push('business_root_causes');
      return [];
    }
    return db.prepare(`
      SELECT id, module, severity, title, summary, primary_cause as primaryCause,
             confidence_score as confidenceScore, updated_at as updatedAt, 'business_root_causes' as source
      FROM business_root_causes
      WHERE status = 'active'
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC, updated_at DESC
      LIMIT ?
    `).all(limit) as Row[];
  }

  private listAlertGroups(limit: number, missingSources: string[]) {
    if (!this.tableExists('business_alert_groups')) {
      missingSources.push('business_alert_groups');
      return [];
    }
    return db.prepare(`
      SELECT id, module, severity, title, summary, alert_count as alertCount, critical_count as criticalCount,
             priority_score as priorityScore, confidence_score as confidenceScore, updated_at as updatedAt,
             'business_alert_groups' as source
      FROM business_alert_groups
      WHERE status = 'active'
      ORDER BY priority_score DESC, critical_count DESC, updated_at DESC
      LIMIT ?
    `).all(limit) as Row[];
  }

  private listBusinessRecommendations(limit: number, missingSources: string[]) {
    if (!this.tableExists('business_recommendations')) {
      missingSources.push('business_recommendations');
      return [];
    }
    return db.prepare(`
      SELECT id, module, priority, title, summary, estimated_value as estimatedValue,
             impact_score as impactScore, confidence_score as confidenceScore, updated_at as updatedAt,
             'business_recommendations' as source
      FROM business_recommendations
      WHERE status = 'active'
      ORDER BY impact_score DESC, urgency_score DESC, confidence_score DESC, updated_at DESC
      LIMIT ?
    `).all(limit) as Row[];
  }

  private listMarketingOpportunities(limit: number, missingSources: string[]) {
    if (!this.tableExists('marketing_opportunities')) {
      missingSources.push('marketing_opportunities');
      return [];
    }
    return db.prepare(`
      SELECT id, priority, title, summary, estimated_reach as estimatedReach, estimated_value as estimatedValue,
             expected_conversion_rate as expectedConversionRate, confidence_score as confidenceScore,
             updated_at as updatedAt, 'marketing_opportunities' as source
      FROM marketing_opportunities
      WHERE status = 'active'
      ORDER BY estimated_value DESC, confidence_score DESC, updated_at DESC
      LIMIT ?
    `).all(limit) as Row[];
  }

  private buildWorkforceContext(missingSources: string[]) {
    if (!this.tableExists('workforce_employee_memory')) {
      missingSources.push('workforce_employee_memory');
      return { employeeCount: 0 };
    }
    const aggregate = db.prepare(`
      SELECT COUNT(1) as employeeCount,
             AVG(performance_score) as avgPerformanceScore,
             AVG(risk_score) as avgRiskScore,
             MAX(updated_at) as updatedAt
      FROM workforce_employee_memory
    `).get() as Row;
    const riskBands = db.prepare(`
      SELECT COUNT(1) as highRiskEmployees
      FROM workforce_employee_memory
      WHERE risk_score >= 70
    `).get() as Row;
    return { ...aggregate, ...riskBands };
  }

  private buildCustomerContext(missingSources: string[]) {
    if (!this.tableExists('customer_memory')) {
      missingSources.push('customer_memory');
      return { customerCount: 0 };
    }
    return db.prepare(`
      SELECT COUNT(1) as customerCount,
             AVG(vip_score) as avgVipScore,
             AVG(churn_score) as avgChurnScore,
             AVG(risk_score) as avgRiskScore,
             MAX(updated_at) as updatedAt
      FROM customer_memory
    `).get() as Row;
  }

  private buildMarketingContext(missingSources: string[], warnings: string[]) {
    if (!this.tableExists('marketing_audience_memory')) {
      missingSources.push('marketing_audience_memory');
      return { audienceCount: 0 };
    }
    const aggregate = db.prepare(`
      SELECT COUNT(1) as audienceCount,
             SUM(customer_count) as coveredCustomers,
             AVG(data_quality_score) as avgDataQualityScore,
             AVG(confidence_score) as avgConfidenceScore,
             MAX(updated_at) as updatedAt
      FROM marketing_audience_memory
    `).get() as Row;
    if (Number(aggregate.avgDataQualityScore ?? 0) < 50) warnings.push('marketing data quality is low');
    return aggregate;
  }

  private tableExists(name: string) {
    const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) as { name?: string } | undefined;
    return Boolean(row?.name);
  }

  private parseJson(value: unknown): Record<string, unknown> {
    if (!value) return {};
    if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    try {
      const parsed = JSON.parse(String(value));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }

  private parseArray(value: unknown): Row[] {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object') as Row[];
    try {
      const parsed = JSON.parse(String(value));
      return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') as Row[] : [];
    } catch {
      return [];
    }
  }

  private normalizeLimit(value: unknown, fallback: number, max: number) {
    const numeric = Number(value ?? fallback);
    if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
    return Math.min(Math.floor(numeric), max);
  }

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
