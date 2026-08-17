import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import { AttendanceEngineService } from '../attendance-engine.service.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';

export type WorkforcePriority = 'critical' | 'high' | 'medium' | 'low';
export type WorkforceRiskLabel = 'high' | 'medium' | 'low' | 'unknown';
export type WorkforceRecommendationStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
export type WorkforceAlertStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
export type WorkforceDecisionStatus = 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface WorkforceEmployeeMemoryRecord {
  employeeId: string;
  employeeName: string;
  role: string | null;
  sales30d: number;
  invoices30d: number;
  avgInvoiceValue: number;
  returns30d: number;
  attendanceDays30d: number | null;
  absenceDays30d: number | null;
  lateDays30d: number | null;
  targetAmount: number | null;
  targetAchievementPercent: number | null;
  commissionEstimate: number | null;
  salaryBase: number | null;
  advances30d: number | null;
  deductions30d: number | null;
  cashVariance30d: number | null;
  performanceScore: number;
  attendanceScore: number;
  trustScore: number;
  growthScore: number;
  riskScore: number;
  updatedAt: string;
}

export interface WorkforceForecastRecord {
  employeeId: string;
  employeeName: string;
  targetProbability: WorkforceRiskLabel;
  performanceDropRisk: WorkforceRiskLabel;
  absenceRisk: WorkforceRiskLabel;
  burnoutRisk: WorkforceRiskLabel;
  commissionForecast: number | null;
  payrollRisk: WorkforceRiskLabel;
  forecastConfidence: number;
  forecastReason: string;
  updatedAt: string;
}

export interface WorkforceRecommendationRecord {
  id: string;
  employeeId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: WorkforcePriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: WorkforceRecommendationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceAlertRecord {
  id: string;
  employeeId: string;
  alertType: string;
  severity: WorkforcePriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: WorkforceAlertStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceDecisionRecord {
  id: string;
  employeeId: string | null;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: WorkforceDecisionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceSummary {
  updatedAt: string | null;
  employeeCount: number;
  topPerformer: WorkforceEmployeeMemoryRecord | null;
  lowPerformer: WorkforceEmployeeMemoryRecord | null;
  attendanceRiskCount: number;
  payrollRiskCount: number;
  activeAlertsCount: number;
  activeRecommendationsCount: number;
  recommendedDecisionsCount: number;
  topDecisions: WorkforceDecisionRecord[];
  safetyNote: string;
}

export interface WorkforceRebuildResult {
  memoryRows: number;
  forecastRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface WorkforceListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  employeeId?: string | null;
  limit?: number;
  offset?: number;
}

type Row = Record<string, unknown>;

type EmployeeSource = {
  id: string;
  name: string;
  role: string | null;
  userId: string | null;
  baseSalary: number | null;
  status: string | null;
  workingDaysPerMonth: number;
  workingHoursPerDay: number;
  targetAmount: number | null;
};

type EmployeeCandidateMetrics = Omit<WorkforceEmployeeMemoryRecord, 'performanceScore' | 'attendanceScore' | 'trustScore' | 'growthScore' | 'riskScore' | 'updatedAt'> & {
  previousSales30d: number;
  attendanceKnown: boolean;
};

type RecommendationCandidate = {
  employeeId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: WorkforcePriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
};

type AlertCandidate = {
  employeeId: string;
  alertType: string;
  severity: WorkforcePriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
};

type DecisionCandidate = {
  employeeId: string | null;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
};

const SAFETY_NOTE = 'قراءة إدارية فقط. لا يتم تنفيذ رواتب أو خصومات أو مكافآت تلقائيًا.';

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round(value: unknown, digits = 2) {
  const numeric = safeNumber(value, 0);
  const factor = 10 ** digits;
  return Math.round((numeric + Number.EPSILON) * factor) / factor;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseRecordArray(value: unknown): Array<Record<string, unknown>> {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as Array<Record<string, unknown>> : [];
  } catch {
    return [];
  }
}

function riskLabelFromScore(score: number): WorkforceRiskLabel {
  if (score >= 70) return 'high';
  if (score >= 45) return 'medium';
  return 'low';
}

function priorityFromScores(urgency: number, risk: number): WorkforcePriority {
  if (risk >= 90 || urgency >= 90) return 'critical';
  if (risk >= 70 || urgency >= 75) return 'high';
  if (risk >= 45 || urgency >= 45) return 'medium';
  return 'low';
}

function nowMinusDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

export class WorkforceIntelligenceService {
  private readonly attendanceEngineService = new AttendanceEngineService();

  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly assistantPlanningService: AssistantPlanningService
  ) {}

  rebuildWorkforceIntelligence(): WorkforceRebuildResult {
    this.recordEvent('workforce_intelligence.rebuild_started', { scope: 'all' });
    this.emitRuntimeEvent('workforce_intelligence.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const memoryRows = this.rebuildEmployeeMemory();
        const forecastRows = this.rebuildWorkforceForecasts();
        const recommendationRows = this.rebuildWorkforceRecommendations();
        const alertRows = this.rebuildWorkforceAlerts();
        const decisionRows = this.rebuildWorkforceDecisions();
        const summary = this.getWorkforceSummary();
        const snapshot = this.recordSnapshot('all', {
          memoryRows,
          forecastRows,
          recommendationRows,
          alertRows,
          decisionRows,
          employeeCount: summary.employeeCount,
          activeAlertsCount: summary.activeAlertsCount,
          activeRecommendationsCount: summary.activeRecommendationsCount,
          recommendedDecisionsCount: summary.recommendedDecisionsCount
        });
        return {
          memoryRows,
          forecastRows,
          recommendationRows,
          alertRows,
          decisionRows,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.recordEvent('workforce_intelligence.rebuild_completed', result);
      this.emitRuntimeEvent('workforce_intelligence.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      const payload = { scope: 'all', error: error instanceof Error ? error.message : String(error) };
      this.recordEvent('workforce_intelligence.rebuild_failed', payload);
      this.emitRuntimeEvent('workforce_intelligence.rebuild_failed', 'warning', payload);
      throw error;
    }
  }

  rebuildEmployeeMemory(): number {
    if (!this.tableExists('staff') || !this.tableExists('workforce_employee_memory')) return 0;
    const now = new Date().toISOString();
    const employees = this.readEmployees();
    const rawMetrics = employees.map((employee) => this.buildEmployeeMetrics(employee));
    const maxSales = Math.max(1, ...rawMetrics.map((row) => row.sales30d));
    const maxInvoices = Math.max(1, ...rawMetrics.map((row) => row.invoices30d));

    for (const raw of rawMetrics) {
      const performanceScore = this.calculatePerformanceScore(raw, maxSales, maxInvoices);
      const attendanceScore = this.calculateAttendanceScore(raw);
      const trustScore = this.calculateTrustScore(raw);
      const growthScore = this.calculateGrowthScore(raw);
      const riskScore = this.calculateRiskScore(raw, performanceScore, attendanceScore, trustScore);
      db.prepare(`
        INSERT INTO workforce_employee_memory (
          employee_id, employee_name, role, sales_30d, invoices_30d, avg_invoice_value,
          returns_30d, attendance_days_30d, absence_days_30d, late_days_30d,
          target_amount, target_achievement_percent, commission_estimate, salary_base,
          advances_30d, deductions_30d, cash_variance_30d,
          performance_score, attendance_score, trust_score, growth_score, risk_score, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id) DO UPDATE SET
          employee_name = excluded.employee_name,
          role = excluded.role,
          sales_30d = excluded.sales_30d,
          invoices_30d = excluded.invoices_30d,
          avg_invoice_value = excluded.avg_invoice_value,
          returns_30d = excluded.returns_30d,
          attendance_days_30d = excluded.attendance_days_30d,
          absence_days_30d = excluded.absence_days_30d,
          late_days_30d = excluded.late_days_30d,
          target_amount = excluded.target_amount,
          target_achievement_percent = excluded.target_achievement_percent,
          commission_estimate = excluded.commission_estimate,
          salary_base = excluded.salary_base,
          advances_30d = excluded.advances_30d,
          deductions_30d = excluded.deductions_30d,
          cash_variance_30d = excluded.cash_variance_30d,
          performance_score = excluded.performance_score,
          attendance_score = excluded.attendance_score,
          trust_score = excluded.trust_score,
          growth_score = excluded.growth_score,
          risk_score = excluded.risk_score,
          updated_at = excluded.updated_at
      `).run(
        raw.employeeId,
        raw.employeeName,
        raw.role,
        raw.sales30d,
        raw.invoices30d,
        raw.avgInvoiceValue,
        raw.returns30d,
        raw.attendanceDays30d,
        raw.absenceDays30d,
        raw.lateDays30d,
        raw.targetAmount,
        raw.targetAchievementPercent,
        raw.commissionEstimate,
        raw.salaryBase,
        raw.advances30d,
        raw.deductions30d,
        raw.cashVariance30d,
        performanceScore,
        attendanceScore,
        trustScore,
        growthScore,
        riskScore,
        now
      );
    }
    this.recordEvent('workforce_intelligence.memory_rebuilt', { count: rawMetrics.length });
    return rawMetrics.length;
  }

  rebuildWorkforceForecasts(): number {
    if (!this.tableExists('workforce_employee_memory') || !this.tableExists('workforce_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = this.listEmployeeMemory({ limit: 500 });
    for (const employee of rows) {
      const targetProbability = this.targetProbability(employee);
      const performanceDropRisk = employee.performanceScore < 45 || employee.returns30d > Math.max(100, employee.sales30d * 0.15)
        ? 'high'
        : employee.performanceScore < 65 ? 'medium' : 'low';
      const absenceRisk = employee.absenceDays30d === null && employee.lateDays30d === null
        ? 'unknown'
        : safeNumber(employee.absenceDays30d, 0) >= 3 || safeNumber(employee.lateDays30d, 0) >= 5 ? 'high'
          : safeNumber(employee.absenceDays30d, 0) >= 1 || safeNumber(employee.lateDays30d, 0) >= 2 ? 'medium' : 'low';
      const burnoutRisk = employee.attendanceDays30d !== null && employee.attendanceDays30d >= 27 && employee.performanceScore < 55 ? 'medium' : 'low';
      const payrollRiskScore = this.payrollRiskScore(employee);
      const payrollRisk = payrollRiskScore === null ? 'unknown' : riskLabelFromScore(payrollRiskScore);
      const forecastConfidence = this.forecastConfidence(employee);
      const forecastReason = [
        `performance=${round(employee.performanceScore)}`,
        `attendance=${round(employee.attendanceScore)}`,
        `trust=${round(employee.trustScore)}`,
        employee.targetAchievementPercent === null ? 'target=unknown' : `target=${round(employee.targetAchievementPercent)}%`,
        employee.commissionEstimate === null ? 'commission=unknown' : `commission=${round(employee.commissionEstimate)}`
      ].join(' | ');

      db.prepare(`
        INSERT INTO workforce_forecasts (
          employee_id, employee_name, target_probability, performance_drop_risk,
          absence_risk, burnout_risk, commission_forecast, payroll_risk,
          forecast_confidence, forecast_reason, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id) DO UPDATE SET
          employee_name = excluded.employee_name,
          target_probability = excluded.target_probability,
          performance_drop_risk = excluded.performance_drop_risk,
          absence_risk = excluded.absence_risk,
          burnout_risk = excluded.burnout_risk,
          commission_forecast = excluded.commission_forecast,
          payroll_risk = excluded.payroll_risk,
          forecast_confidence = excluded.forecast_confidence,
          forecast_reason = excluded.forecast_reason,
          updated_at = excluded.updated_at
      `).run(
        employee.employeeId,
        employee.employeeName,
        targetProbability,
        performanceDropRisk,
        absenceRisk,
        burnoutRisk,
        employee.commissionEstimate,
        payrollRisk,
        forecastConfidence,
        forecastReason,
        now
      );
    }
    this.recordEvent('workforce_intelligence.forecasts_rebuilt', { count: rows.length });
    return rows.length;
  }

  rebuildWorkforceRecommendations(): number {
    if (!this.tableExists('workforce_employee_memory') || !this.tableExists('workforce_recommendations')) return 0;
    const now = new Date().toISOString();
    const candidates = this.recommendationCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertRecommendation(candidate, now).id);
    this.expireUntouched('workforce_recommendations', 'active', touched, now);
    this.recordEvent('workforce_intelligence.recommendations_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildWorkforceAlerts(): number {
    if (!this.tableExists('workforce_employee_memory') || !this.tableExists('workforce_alerts')) return 0;
    const now = new Date().toISOString();
    const candidates = this.alertCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertAlert(candidate, now).id);
    this.expireUntouched('workforce_alerts', 'active', touched, now);
    this.recordEvent('workforce_intelligence.alerts_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildWorkforceDecisions(): number {
    if (!this.tableExists('workforce_decisions')) return 0;
    const now = new Date().toISOString();
    const candidates = this.decisionCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertDecision(candidate, now).id);
    this.expireUntouched('workforce_decisions', 'recommended', touched, now);
    this.recordEvent('workforce_intelligence.decisions_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  getWorkforceSummary(): WorkforceSummary {
    const topPerformer = this.listTopPerformers(1)[0] ?? null;
    const lowPerformer = this.listLowPerformers(1)[0] ?? null;
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM workforce_employee_memory`),
      employeeCount: this.countRows('workforce_employee_memory'),
      topPerformer,
      lowPerformer,
      attendanceRiskCount: this.countWhere('workforce_forecasts', `absence_risk IN ('high', 'medium')`),
      payrollRiskCount: this.countWhere('workforce_forecasts', `payroll_risk IN ('high', 'medium')`),
      activeAlertsCount: this.countWhere('workforce_alerts', `status = 'active'`),
      activeRecommendationsCount: this.countWhere('workforce_recommendations', `status = 'active'`),
      recommendedDecisionsCount: this.countWhere('workforce_decisions', `status = 'recommended'`),
      topDecisions: this.listWorkforceDecisions({ status: 'recommended', limit: 5 }),
      safetyNote: SAFETY_NOTE
    };
  }

  listEmployeeMemory(filters: WorkforceListFilters = {}): WorkforceEmployeeMemoryRecord[] {
    if (!this.tableExists('workforce_employee_memory')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.employeeId) {
      clauses.push('employee_id = ?');
      params.push(filters.employeeId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = normalizeLimit(filters.limit, 50, 500);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM workforce_employee_memory
      ${where}
      ORDER BY performance_score DESC, risk_score ASC, employee_name ASC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listTopPerformers(limit = 5): WorkforceEmployeeMemoryRecord[] {
    if (!this.tableExists('workforce_employee_memory')) return [];
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM workforce_employee_memory
      ORDER BY performance_score DESC, attendance_score DESC, trust_score DESC, sales_30d DESC
      LIMIT ?
    `).all(normalizeLimit(limit, 5, 50)) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listLowPerformers(limit = 5): WorkforceEmployeeMemoryRecord[] {
    if (!this.tableExists('workforce_employee_memory')) return [];
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM workforce_employee_memory
      ORDER BY performance_score ASC, risk_score DESC, sales_30d ASC, employee_name ASC
      LIMIT ?
    `).all(normalizeLimit(limit, 5, 50)) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listAttendanceRisks(limit = 10): WorkforceForecastRecord[] {
    return this.listForecasts(`absence_risk IN ('high', 'medium')`, limit);
  }

  listCommissionRecommendations(limit = 10): WorkforceRecommendationRecord[] {
    return this.listRecommendations({ type: 'commission_review', status: 'active', limit });
  }

  listPayrollRisks(limit = 10): WorkforceForecastRecord[] {
    return this.listForecasts(`payroll_risk IN ('high', 'medium')`, limit);
  }

  listWorkforceAlerts(filters: WorkforceListFilters = {}): WorkforceAlertRecord[] {
    if (!this.tableExists('workforce_alerts')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('alert_type = ?');
      params.push(filters.type);
    }
    if (filters.priority) {
      clauses.push('severity = ?');
      params.push(filters.priority);
    }
    if (filters.employeeId) {
      clauses.push('employee_id = ?');
      params.push(filters.employeeId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, alert_type as alertType, severity, title, summary,
             trigger_rule as triggerRule, trigger_value_json as triggerValueJson,
             recommended_action_json as recommendedActionJson, status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_alerts
      ${where}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapAlert(row));
  }

  listRecommendations(filters: WorkforceListFilters = {}): WorkforceRecommendationRecord[] {
    if (!this.tableExists('workforce_recommendations')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('recommendation_type = ?');
      params.push(filters.type);
    }
    if (filters.priority) {
      clauses.push('priority = ?');
      params.push(filters.priority);
    }
    if (filters.employeeId) {
      clauses.push('employee_id = ?');
      params.push(filters.employeeId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, recommendation_type as recommendationType, title, summary,
             priority, impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson,
             status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_recommendations
      ${where}
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               impact_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapRecommendation(row));
  }

  listWorkforceDecisions(filters: WorkforceListFilters = {}): WorkforceDecisionRecord[] {
    if (!this.tableExists('workforce_decisions')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('decision_type = ?');
      params.push(filters.type);
    }
    if (filters.employeeId) {
      clauses.push('employee_id = ?');
      params.push(filters.employeeId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, decision_type as decisionType, title, problem_summary as problemSummary,
             recommended_option_json as recommendedOptionJson, alternatives_json as alternativesJson,
             confidence_score as confidenceScore, risk_score as riskScore, impact_score as impactScore,
             status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_decisions
      ${where}
      ORDER BY impact_score DESC, risk_score DESC, confidence_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapDecision(row));
  }

  dismissRecommendation(id: string): WorkforceRecommendationRecord {
    const recommendation = this.findRecommendationByPrefix(id);
    if (!recommendation) throw new Error(`Workforce recommendation not found: ${id}`);
    if (recommendation.status !== 'active') return recommendation;
    const now = new Date().toISOString();
    db.prepare(`UPDATE workforce_recommendations SET status = 'dismissed', updated_at = ? WHERE id = ?`).run(now, recommendation.id);
    this.recordEvent('workforce_intelligence.recommendation_dismissed', { recommendationId: recommendation.id, recommendationType: recommendation.recommendationType });
    this.emitRuntimeEvent('workforce_intelligence.recommendation_dismissed', 'info', { recommendationId: recommendation.id }, recommendation.id);
    const updated = this.findRecommendationByPrefix(recommendation.id);
    if (!updated) throw new Error(`Workforce recommendation could not be loaded after dismiss: ${recommendation.id}`);
    return updated;
  }

  acknowledgeAlert(id: string): WorkforceAlertRecord {
    const alert = this.findAlertByPrefix(id);
    if (!alert) throw new Error(`Workforce alert not found: ${id}`);
    if (alert.status !== 'active') return alert;
    const now = new Date().toISOString();
    db.prepare(`UPDATE workforce_alerts SET status = 'acknowledged', updated_at = ? WHERE id = ?`).run(now, alert.id);
    this.recordEvent('workforce_intelligence.alert_acknowledged', { alertId: alert.id, alertType: alert.alertType });
    this.emitRuntimeEvent('workforce_intelligence.alert_acknowledged', 'info', { alertId: alert.id }, alert.id);
    const updated = this.findAlertByPrefix(alert.id);
    if (!updated) throw new Error(`Workforce alert could not be loaded after acknowledge: ${alert.id}`);
    return updated;
  }

  convertDecisionToAssistantPlan(id: string): { decision: WorkforceDecisionRecord; plan: AssistantPlanRecord } {
    return withTransaction(() => {
      const decision = this.findDecisionByPrefix(id);
      if (!decision) throw new Error(`Workforce decision not found: ${id}`);
      const text = [
        decision.title,
        decision.problemSummary,
        `الخيار المقترح: ${String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'مراجعة يدوية')}`
      ].join('\n');
      const plan = this.assistantPlanningService.createPlan({
        planType: 'staff.plan_performance',
        text,
        channel: 'in_app',
        userId: null,
        chatId: null,
        context: {
          source: 'workforce_decision',
          decisionId: decision.id,
          decisionType: decision.decisionType,
          employeeId: decision.employeeId,
          recommendedOption: decision.recommendedOption,
          alternatives: decision.alternatives,
          noDraftInWF1: true,
          noApproval: true,
          noPayroll: true,
          noFinancialTransaction: true,
          noBusinessExecution: true
        }
      });
      const now = new Date().toISOString();
      db.prepare(`UPDATE workforce_decisions SET status = 'converted_to_plan', updated_at = ? WHERE id = ?`).run(now, decision.id);
      this.recordEvent('workforce_intelligence.decision_converted_to_plan', { decisionId: decision.id, planId: plan.id, planType: plan.planType });
      this.emitRuntimeEvent('workforce_intelligence.decision_converted_to_plan', 'info', { decisionId: decision.id, planId: plan.id }, decision.id);
      const updated = this.findDecisionByPrefix(decision.id);
      if (!updated) throw new Error(`Workforce decision could not be loaded after conversion: ${decision.id}`);
      return { decision: updated, plan };
    });
  }

  private readEmployees(): EmployeeSource[] {
    const rows = db.prepare(`
      SELECT s.id, s.name, s.role, s.user_id as userId, s.status,
             COALESCE(cfg.base_salary, s.base_salary) as baseSalary,
             COALESCE(NULLIF(cfg.working_days_per_month, 0), 26) as workingDaysPerMonth,
             COALESCE(NULLIF(cfg.working_hours_per_day, 0), 8) as workingHoursPerDay,
             (
               SELECT ss.monthly_target
               FROM sales_staff ss
               WHERE ss.id = s.id OR (s.user_id IS NOT NULL AND ss.user_id = s.user_id)
               ORDER BY ss.created_at DESC
               LIMIT 1
             ) as targetAmount
      FROM staff s
      LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
      WHERE COALESCE(s.status, 'active') <> 'inactive'
      ORDER BY s.name ASC
    `).all() as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? row.id),
      role: row.role === null || row.role === undefined ? null : String(row.role),
      userId: row.userId === null || row.userId === undefined ? null : String(row.userId),
      baseSalary: nullableNumber(row.baseSalary),
      status: row.status === null || row.status === undefined ? null : String(row.status),
      workingDaysPerMonth: Math.max(1, safeNumber(row.workingDaysPerMonth, 26)),
      workingHoursPerDay: Math.max(1, safeNumber(row.workingHoursPerDay, 8)),
      targetAmount: nullableNumber(row.targetAmount)
    }));
  }

  private buildEmployeeMetrics(employee: EmployeeSource): EmployeeCandidateMetrics {
    const from30 = nowMinusDaysIso(30);
    const from60 = nowMinusDaysIso(60);
    const now = new Date().toISOString();
    const sales = this.salesMetrics(employee.id, from30, now);
    const previousSales = this.salesMetrics(employee.id, from60, from30);
    const returns30d = this.returns30d(employee.id, from30, now);
    const attendance = this.attendanceMetrics(employee, from30.slice(0, 10), now.slice(0, 10));
    const payroll = this.payrollAdjustments30d(employee.id, from30, now);
    const cashVariance30d = this.cashVariance30d(employee.id, from30, now);
    const commissionEstimate = this.commissionEstimate30d(employee.id, from30, now);
    const targetAchievementPercent = employee.targetAmount && employee.targetAmount > 0 ? round((sales.total / employee.targetAmount) * 100) : null;

    return {
      employeeId: employee.id,
      employeeName: employee.name,
      role: employee.role,
      sales30d: sales.total,
      invoices30d: sales.count,
      avgInvoiceValue: sales.count > 0 ? round(sales.total / sales.count) : 0,
      returns30d,
      attendanceDays30d: attendance.attendanceDays,
      absenceDays30d: attendance.absenceDays,
      lateDays30d: attendance.lateDays,
      targetAmount: employee.targetAmount,
      targetAchievementPercent,
      commissionEstimate,
      salaryBase: employee.baseSalary,
      advances30d: payroll.advances,
      deductions30d: payroll.deductions,
      cashVariance30d,
      previousSales30d: previousSales.total,
      attendanceKnown: attendance.known
    };
  }

  private salesMetrics(staffId: string, fromIso: string, toIso: string) {
    if (!this.tableExists('sales')) return { count: 0, total: 0 };
    const row = db.prepare(`
      SELECT COUNT(1) as count, COALESCE(SUM(total), 0) as total
      FROM sales
      WHERE staff_id = ?
        AND status = 'posted'
        AND created_at >= ?
        AND created_at < ?
    `).get(staffId, fromIso, toIso) as Row | undefined;
    return { count: safeNumber(row?.count, 0), total: round(row?.total, 2) };
  }

  private returns30d(staffId: string, fromIso: string, toIso: string) {
    if (!this.tableExists('returns') || !this.tableExists('sales')) return 0;
    const row = db.prepare(`
      SELECT COALESCE(SUM(r.total), 0) as value
      FROM returns r
      JOIN sales s ON s.id = r.sale_id
      WHERE s.staff_id = ?
        AND r.created_at >= ?
        AND r.created_at < ?
    `).get(staffId, fromIso, toIso) as Row | undefined;
    return round(row?.value, 2);
  }

  private attendanceMetrics(employee: EmployeeSource, fromDate: string, toDate: string) {
    if (!this.tableExists('staff_attendance_sessions') && !this.tableExists('staff_shift_assignments')) {
      return { known: false, attendanceDays: null as number | null, absenceDays: null as number | null, lateDays: null as number | null };
    }
    try {
      const summary = this.attendanceEngineService.getStaffAttendance({
        staffId: employee.id,
        from: fromDate,
        to: toDate,
        workingDaysPerMonth: employee.workingDaysPerMonth,
        workingHoursPerDay: employee.workingHoursPerDay,
        includeTestShifts: false,
        debug: false
      });
      return {
        known: true,
        attendanceDays: round(summary.workedDays, 2),
        absenceDays: round(summary.absenceDays, 2),
        lateDays: null as number | null
      };
    } catch {
      return { known: false, attendanceDays: null as number | null, absenceDays: null as number | null, lateDays: null as number | null };
    }
  }

  private payrollAdjustments30d(staffId: string, fromIso: string, toIso: string) {
    if (!this.tableExists('staff_payroll_adjustments')) return { advances: null as number | null, deductions: null as number | null };
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN lower(adjustment_type) IN ('advance','loan','salary_advance') THEN amount ELSE 0 END), 0) as advances,
        COALESCE(SUM(CASE WHEN lower(adjustment_type) IN ('deduction','fine') THEN amount ELSE 0 END), 0) as deductions
      FROM staff_payroll_adjustments
      WHERE staff_id = ?
        AND created_at >= ?
        AND created_at < ?
        AND voided_at IS NULL
    `).get(staffId, fromIso, toIso) as Row | undefined;
    return {
      advances: round(row?.advances, 2),
      deductions: round(row?.deductions, 2)
    };
  }

  private cashVariance30d(staffId: string, fromIso: string, toIso: string) {
    if (!this.tableExists('staff_shift_assignments') || !this.tableExists('drawer_sessions')) return null;
    const row = db.prepare(`
      SELECT COALESCE(SUM(ABS(COALESCE(ds.variance_amount, 0))), 0) as value
      FROM staff_shift_assignments ssa
      JOIN drawer_sessions ds ON ds.id = ssa.shift_id
      WHERE ssa.staff_id = ?
        AND COALESCE(ds.closed_at, ds.opened_at) >= ?
        AND COALESCE(ds.closed_at, ds.opened_at) < ?
        AND COALESCE(ds.is_test_shift, 0) = 0
    `).get(staffId, fromIso, toIso) as Row | undefined;
    return round(row?.value, 2);
  }

  private commissionEstimate30d(staffId: string, fromIso: string, toIso: string) {
    if (!this.tableExists('sales_staff_commissions') || !this.tableExists('sales')) return null;
    const row = db.prepare(`
      SELECT COALESCE(SUM(c.commission_amount), 0) as value, COUNT(1) as count
      FROM sales_staff_commissions c
      JOIN sales s ON s.id = c.sale_id
      WHERE s.staff_id = ?
        AND c.created_at >= ?
        AND c.created_at < ?
    `).get(staffId, fromIso, toIso) as Row | undefined;
    if (safeNumber(row?.count, 0) === 0) return null;
    return round(row?.value, 2);
  }

  private calculatePerformanceScore(raw: EmployeeCandidateMetrics, maxSales: number, maxInvoices: number) {
    const salesRatio = raw.sales30d > 0 ? raw.sales30d / maxSales : 0;
    const invoiceRatio = raw.invoices30d > 0 ? raw.invoices30d / maxInvoices : 0;
    const targetScore = raw.targetAchievementPercent === null ? 0.5 : clamp(raw.targetAchievementPercent / 100, 0, 1);
    const returnPenalty = raw.sales30d > 0 ? clamp(raw.returns30d / raw.sales30d, 0, 1) : 0;
    return round(clamp(salesRatio * 40 + targetScore * 35 + invoiceRatio * 20 + (1 - returnPenalty) * 5));
  }

  private calculateAttendanceScore(raw: EmployeeCandidateMetrics) {
    if (!raw.attendanceKnown) return 50;
    const absence = safeNumber(raw.absenceDays30d, 0);
    const late = safeNumber(raw.lateDays30d, 0);
    const attendance = safeNumber(raw.attendanceDays30d, 0);
    const attendanceBoost = clamp(attendance / 26, 0, 1) * 10;
    return round(clamp(90 + attendanceBoost - absence * 12 - late * 5));
  }

  private calculateTrustScore(raw: EmployeeCandidateMetrics) {
    const cashVariance = safeNumber(raw.cashVariance30d, 0);
    const returnsRatio = raw.sales30d > 0 ? raw.returns30d / raw.sales30d : raw.returns30d > 0 ? 1 : 0;
    const salary = Math.max(1, safeNumber(raw.salaryBase, 0));
    const cashPenalty = cashVariance > 0 ? clamp((cashVariance / salary) * 80, 0, 45) : 0;
    const returnsPenalty = clamp(returnsRatio * 80, 0, 35);
    return round(clamp(100 - cashPenalty - returnsPenalty));
  }

  private calculateGrowthScore(raw: EmployeeCandidateMetrics) {
    if (raw.previousSales30d <= 0 && raw.sales30d <= 0) return 45;
    if (raw.previousSales30d <= 0 && raw.sales30d > 0) return 65;
    const growth = (raw.sales30d - raw.previousSales30d) / raw.previousSales30d;
    return round(clamp(50 + growth * 50));
  }

  private calculateRiskScore(raw: EmployeeCandidateMetrics, performanceScore: number, attendanceScore: number, trustScore: number) {
    const payrollRisk = this.payrollRiskScore(raw);
    const payrollPart = payrollRisk === null ? 0 : payrollRisk * 0.15;
    const absencePart = safeNumber(raw.absenceDays30d, 0) * 5;
    const cashPart = safeNumber(raw.cashVariance30d, 0) > 0 ? 10 : 0;
    return round(clamp((100 - performanceScore) * 0.32 + (100 - attendanceScore) * 0.28 + (100 - trustScore) * 0.25 + payrollPart + absencePart + cashPart));
  }

  private targetProbability(employee: WorkforceEmployeeMemoryRecord): WorkforceRiskLabel {
    if (employee.targetAchievementPercent === null) return 'unknown';
    if (employee.targetAchievementPercent >= 80) return 'high';
    if (employee.targetAchievementPercent >= 50) return 'medium';
    return 'low';
  }

  private payrollRiskScore(employee: Pick<WorkforceEmployeeMemoryRecord, 'advances30d' | 'deductions30d' | 'salaryBase'>) {
    if (employee.salaryBase === null || employee.salaryBase <= 0) return null;
    const amount = safeNumber(employee.advances30d, 0) + safeNumber(employee.deductions30d, 0);
    if (amount <= 0) return 0;
    return clamp((amount / employee.salaryBase) * 100);
  }

  private forecastConfidence(employee: WorkforceEmployeeMemoryRecord) {
    let score = 35;
    if (employee.invoices30d >= 10) score += 25;
    else if (employee.invoices30d >= 3) score += 15;
    if (employee.targetAmount !== null) score += 15;
    if (employee.attendanceDays30d !== null || employee.absenceDays30d !== null) score += 15;
    if (employee.salaryBase !== null) score += 5;
    if (employee.commissionEstimate !== null) score += 5;
    return round(clamp(score));
  }

  private recommendationCandidates(): RecommendationCandidate[] {
    const memory = this.listEmployeeMemory({ limit: 500 });
    const forecasts = new Map(this.listForecasts('1 = 1', 500).map((row) => [row.employeeId, row]));
    const candidates: RecommendationCandidate[] = [];
    const push = (candidate: RecommendationCandidate) => candidates.push(candidate);

    for (const employee of memory) {
      const forecast = forecasts.get(employee.employeeId);
      if (employee.performanceScore >= 80 && employee.attendanceScore >= 80 && employee.trustScore >= 75) {
        push(this.recommendation(employee, 'bonus_review', 'مراجعة مكافأة', `${employee.employeeName} أداءه قوي وحضوره جيد.`, 'high', 80, 70, 75, { performanceScore: employee.performanceScore, attendanceScore: employee.attendanceScore }, { action: 'manual_bonus_review', autoPayroll: false }));
      }
      if (employee.performanceScore >= 82 && employee.growthScore >= 65) {
        push(this.recommendation(employee, 'promotion_review', 'مراجعة ترقية أو صلاحيات', `${employee.employeeName} يظهر أداء ونمو جيدين.`, 'medium', 65, 45, 70, { growthScore: employee.growthScore }, { action: 'manual_promotion_review', autoChangeRole: false }));
      }
      if (employee.performanceScore < 45 && employee.invoices30d > 0) {
        push(this.recommendation(employee, 'training_review', 'مراجعة تدريب', `${employee.employeeName} يحتاج متابعة تدريبية بسبب انخفاض الأداء.`, 'high', 75, 75, 70, { performanceScore: employee.performanceScore, invoices30d: employee.invoices30d }, { action: 'manual_training_plan', autoDiscipline: false }));
      }
      if (forecast?.targetProbability === 'low') {
        push(this.recommendation(employee, 'target_adjustment', 'مراجعة التارجت', `${employee.employeeName} بعيد عن التارجت الحالي.`, 'medium', 60, 60, forecast.forecastConfidence, { targetAchievementPercent: employee.targetAchievementPercent, targetAmount: employee.targetAmount }, { action: 'manual_target_review', autoTargetChange: false }));
      }
      if (safeNumber(employee.absenceDays30d, 0) >= 2 || safeNumber(employee.lateDays30d, 0) >= 4) {
        push(this.recommendation(employee, 'attendance_review', 'مراجعة الحضور', `${employee.employeeName} لديه مؤشرات غياب أو تأخير تحتاج مراجعة.`, 'high', 70, 80, 70, { absenceDays30d: employee.absenceDays30d, lateDays30d: employee.lateDays30d }, { action: 'manual_attendance_review', autoDeduction: false }));
      }
      if (employee.commissionEstimate === null && employee.sales30d > 0) {
        push(this.recommendation(employee, 'commission_review', 'مراجعة العمولة', `${employee.employeeName} لديه مبيعات بدون بيانات عمولة مؤكدة.`, 'medium', 55, 55, 55, { sales30d: employee.sales30d, commissionEstimate: null }, { action: 'manual_commission_review', autoCommission: false }));
      }
      if (forecast?.payrollRisk === 'high') {
        push(this.recommendation(employee, 'payroll_review', 'مراجعة مخاطر الراتب', `${employee.employeeName} لديه سلف أو خصومات مرتفعة مقارنة بالراتب.`, 'high', 70, 80, forecast.forecastConfidence, { advances30d: employee.advances30d, deductions30d: employee.deductions30d, salaryBase: employee.salaryBase }, { action: 'manual_payroll_review', autoPayment: false }));
      }
      if (safeNumber(employee.cashVariance30d, 0) > 0) {
        push(this.recommendation(employee, 'shift_handover_review', 'مراجعة تسليم الشفت', `${employee.employeeName} لديه فرق كاش يحتاج مراجعة يدوية.`, safeNumber(employee.cashVariance30d, 0) > 1000 ? 'critical' : 'high', 85, 90, 75, { cashVariance30d: employee.cashVariance30d }, { action: 'manual_shift_handover_review', autoCashAdjustment: false }));
      }
    }
    return candidates;
  }

  private alertCandidates(): AlertCandidate[] {
    const memory = this.listEmployeeMemory({ limit: 500 });
    const forecasts = new Map(this.listForecasts('1 = 1', 500).map((row) => [row.employeeId, row]));
    const candidates: AlertCandidate[] = [];
    const push = (candidate: AlertCandidate) => candidates.push(candidate);

    for (const employee of memory) {
      const forecast = forecasts.get(employee.employeeId);
      const absence = safeNumber(employee.absenceDays30d, 0);
      const late = safeNumber(employee.lateDays30d, 0);
      const cashVariance = safeNumber(employee.cashVariance30d, 0);
      const returnsRatio = employee.sales30d > 0 ? employee.returns30d / employee.sales30d : 0;
      if (absence >= 3) push(this.alert(employee, 'repeated_absence', absence >= 6 ? 'critical' : 'high', 'غياب متكرر', `${employee.employeeName} لديه ${absence} أيام غياب تقريبًا خلال آخر 30 يوم.`, 'absence_days_30d >= 3', { absenceDays30d: employee.absenceDays30d }, { action: 'manual_attendance_review', autoDeduction: false }));
      if (late >= 5) push(this.alert(employee, 'repeated_late_arrival', 'high', 'تأخير متكرر', `${employee.employeeName} لديه تأخير متكرر يحتاج متابعة.`, 'late_days_30d >= 5', { lateDays30d: employee.lateDays30d }, { action: 'manual_late_review', autoDeduction: false }));
      if (employee.performanceScore < 35 && employee.invoices30d > 0) push(this.alert(employee, 'low_performance', 'high', 'أداء منخفض', `${employee.employeeName} أداؤه منخفض مقارنة بباقي الفريق.`, 'performance_score < 35', { performanceScore: employee.performanceScore }, { action: 'manual_training_review', autoWarning: false }));
      if (forecast?.targetProbability === 'low') push(this.alert(employee, 'target_failure_risk', 'high', 'خطر فشل التارجت', `${employee.employeeName} احتمالية تحقيق التارجت منخفضة.`, 'target_probability = low', { targetAchievementPercent: employee.targetAchievementPercent }, { action: 'manual_target_review', autoTargetChange: false }));
      if (cashVariance > 0) push(this.alert(employee, 'high_cash_variance', cashVariance > 1000 ? 'critical' : 'high', 'فرق كاش', `${employee.employeeName} لديه فرق كاش مسجل يحتاج مراجعة.`, 'cash_variance_30d > 0', { cashVariance30d: employee.cashVariance30d }, { action: 'manual_cash_review', autoCashTransaction: false }));
      if (returnsRatio >= 0.15 && employee.returns30d > 0) push(this.alert(employee, 'high_returns', returnsRatio >= 0.3 ? 'high' : 'medium', 'مرتجعات مرتفعة', `${employee.employeeName} لديه نسبة مرتجعات مرتفعة.`, 'returns_30d / sales_30d >= 0.15', { returns30d: employee.returns30d, sales30d: employee.sales30d }, { action: 'manual_returns_review', autoPenalty: false }));
      if (forecast?.payrollRisk === 'high') push(this.alert(employee, 'payroll_risk', 'high', 'خطر رواتب', `${employee.employeeName} لديه ضغط سلف أو خصومات مرتفع.`, 'payroll_risk = high', { advances30d: employee.advances30d, deductions30d: employee.deductions30d, salaryBase: employee.salaryBase }, { action: 'manual_payroll_review', autoPayment: false }));
      if (employee.sales30d > 0 && employee.commissionEstimate === null) push(this.alert(employee, 'commission_anomaly', 'medium', 'عمولة غير مؤكدة', `${employee.employeeName} لديه مبيعات بدون سجل عمولة واضح.`, 'sales_30d > 0 AND commission_estimate IS NULL', { sales30d: employee.sales30d }, { action: 'manual_commission_review', autoCommission: false }));
    }
    return candidates;
  }

  private decisionCandidates(): DecisionCandidate[] {
    const recommendations = this.listRecommendations({ status: 'active', limit: 500 });
    const alerts = this.listWorkforceAlerts({ status: 'active', limit: 500 });
    const memoryById = new Map(this.listEmployeeMemory({ limit: 500 }).map((row) => [row.employeeId, row]));
    const candidates: DecisionCandidate[] = [];
    const seen = new Set<string>();
    const add = (candidate: DecisionCandidate) => {
      const key = `${candidate.employeeId ?? 'company'}:${candidate.decisionType}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push(candidate);
    };

    for (const recommendation of recommendations) {
      const employee = memoryById.get(recommendation.employeeId);
      if (!employee) continue;
      if (recommendation.recommendationType === 'bonus_review' || recommendation.recommendationType === 'promotion_review') {
        add(this.decision(employee, 'bonus_decision', 'قرار مراجعة مكافأة', recommendation.summary, 'مراجعة مكافأة يدوية', ['تأجيل القرار', 'تعديل التارجت قبل المكافأة'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'training_review') {
        add(this.decision(employee, 'training_decision', 'قرار تدريب موظف', recommendation.summary, 'خطة تدريب يدوية', ['متابعة أسبوعية فقط', 'مراجعة توزيع الشفتات'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'target_adjustment') {
        add(this.decision(employee, 'target_review_decision', 'قرار مراجعة التارجت', recommendation.summary, 'مراجعة التارجت يدويًا', ['الإبقاء على التارجت', 'تقسيم التارجت على مراحل'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'commission_review') {
        add(this.decision(employee, 'commission_adjustment_decision', 'قرار مراجعة العمولة', recommendation.summary, 'مراجعة قواعد العمولة يدويًا', ['الإبقاء على الوضع الحالي', 'مراجعة مبيعات الموظف أولًا'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'payroll_review') {
        add(this.decision(employee, 'payroll_review_decision', 'قرار مراجعة الراتب', recommendation.summary, 'مراجعة السلف والخصومات يدويًا', ['متابعة فقط', 'جدولة مراجعة مع الموظف'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'shift_handover_review') {
        add(this.decision(employee, 'shift_handover_decision', 'قرار مراجعة تسليم الشفت', recommendation.summary, 'فتح مراجعة شفت يدوية', ['متابعة بدون تعديل', 'مراجعة drawer reconciliation'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      }
    }

    for (const alert of alerts) {
      const employee = memoryById.get(alert.employeeId);
      if (!employee) continue;
      if (alert.alertType === 'low_performance' || alert.alertType === 'target_failure_risk') {
        add(this.decision(employee, 'warning_decision', 'قرار تحذير أو متابعة أداء', alert.summary, 'مراجعة تحذير إداري يدوي', ['خطة تدريب بدل التحذير', 'مراجعة التارجت'], this.severityScore(alert.severity), this.severityScore(alert.severity), 70));
      }
      if (alert.alertType === 'repeated_absence' || alert.alertType === 'repeated_late_arrival') {
        add(this.decision(employee, 'warning_decision', 'قرار متابعة حضور', alert.summary, 'مراجعة إنذار حضور يدوي', ['مراجعة جدول العمل', 'متابعة بدون خصم'], this.severityScore(alert.severity), this.severityScore(alert.severity), 70));
      }
    }
    return candidates;
  }

  private recommendation(employee: WorkforceEmployeeMemoryRecord, recommendationType: string, title: string, summary: string, priority: WorkforcePriority, impactScore: number, urgencyScore: number, confidenceScore: number, reason: Record<string, unknown>, suggestedAction: Record<string, unknown>): RecommendationCandidate {
    return { employeeId: employee.employeeId, recommendationType, title, summary, priority, impactScore, urgencyScore, confidenceScore, reason, suggestedAction };
  }

  private alert(employee: WorkforceEmployeeMemoryRecord, alertType: string, severity: WorkforcePriority, title: string, summary: string, triggerRule: string, triggerValue: Record<string, unknown>, recommendedAction: Record<string, unknown>): AlertCandidate {
    return { employeeId: employee.employeeId, alertType, severity, title, summary, triggerRule, triggerValue, recommendedAction };
  }

  private decision(employee: WorkforceEmployeeMemoryRecord, decisionType: string, title: string, problemSummary: string, recommendedAction: string, alternatives: string[], impactScore: number, riskScore: number, confidenceScore: number): DecisionCandidate {
    return {
      employeeId: employee.employeeId,
      decisionType,
      title,
      problemSummary,
      recommendedOption: {
        optionName: recommendedAction,
        action: recommendedAction,
        autoExecution: false,
        payrollExecution: false,
        financialTransaction: false
      },
      alternatives: alternatives.map((item, index) => ({ optionName: item, rank: index + 2, autoExecution: false })),
      confidenceScore: round(clamp(confidenceScore)),
      riskScore: round(clamp(riskScore)),
      impactScore: round(clamp(impactScore))
    };
  }

  private upsertRecommendation(candidate: RecommendationCandidate, now: string): WorkforceRecommendationRecord {
    const existing = db.prepare(`
      SELECT id
      FROM workforce_recommendations
      WHERE employee_id = ? AND recommendation_type = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.employeeId, candidate.recommendationType) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE workforce_recommendations
        SET title = ?, summary = ?, priority = ?, impact_score = ?, urgency_score = ?,
            confidence_score = ?, reason_json = ?, suggested_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO workforce_recommendations (
          id, employee_id, recommendation_type, title, summary, priority, impact_score,
          urgency_score, confidence_score, reason_json, suggested_action_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.employeeId, candidate.recommendationType, candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, now);
      this.recordEvent('workforce_intelligence.recommendation_created', { recommendationId: id, employeeId: candidate.employeeId, recommendationType: candidate.recommendationType });
    }
    const recommendation = this.findRecommendationByPrefix(id);
    if (!recommendation) throw new Error(`Workforce recommendation could not be saved: ${id}`);
    return recommendation;
  }

  private upsertAlert(candidate: AlertCandidate, now: string): WorkforceAlertRecord {
    const existing = db.prepare(`
      SELECT id
      FROM workforce_alerts
      WHERE employee_id = ? AND alert_type = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.employeeId, candidate.alertType) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE workforce_alerts
        SET severity = ?, title = ?, summary = ?, trigger_rule = ?, trigger_value_json = ?,
            recommended_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO workforce_alerts (
          id, employee_id, alert_type, severity, title, summary, trigger_rule,
          trigger_value_json, recommended_action_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.employeeId, candidate.alertType, candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, now);
      this.recordEvent('workforce_intelligence.alert_created', { alertId: id, employeeId: candidate.employeeId, alertType: candidate.alertType });
    }
    const alert = this.findAlertByPrefix(id);
    if (!alert) throw new Error(`Workforce alert could not be saved: ${id}`);
    return alert;
  }

  private upsertDecision(candidate: DecisionCandidate, now: string): WorkforceDecisionRecord {
    const existing = db.prepare(`
      SELECT id
      FROM workforce_decisions
      WHERE decision_type = ?
        AND status = 'recommended'
        AND (employee_id = ? OR (employee_id IS NULL AND ? IS NULL))
      LIMIT 1
    `).get(candidate.decisionType, candidate.employeeId, candidate.employeeId) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE workforce_decisions
        SET title = ?, problem_summary = ?, recommended_option_json = ?, alternatives_json = ?,
            confidence_score = ?, risk_score = ?, impact_score = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, id);
    } else {
      db.prepare(`
        INSERT INTO workforce_decisions (
          id, employee_id, decision_type, title, problem_summary, recommended_option_json,
          alternatives_json, confidence_score, risk_score, impact_score, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recommended', ?, ?)
      `).run(id, candidate.employeeId, candidate.decisionType, candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, now);
      this.recordEvent('workforce_intelligence.decision_created', { decisionId: id, employeeId: candidate.employeeId, decisionType: candidate.decisionType });
    }
    const decision = this.findDecisionByPrefix(id);
    if (!decision) throw new Error(`Workforce decision could not be saved: ${id}`);
    return decision;
  }

  private expireUntouched(tableName: string, activeStatus: string, touchedIds: string[], now: string) {
    if (!this.tableExists(tableName)) return;
    if (touchedIds.length === 0) {
      db.prepare(`UPDATE ${tableName} SET status = 'expired', updated_at = ? WHERE status = ?`).run(now, activeStatus);
      return;
    }
    const placeholders = touchedIds.map(() => '?').join(', ');
    db.prepare(`UPDATE ${tableName} SET status = 'expired', updated_at = ? WHERE status = ? AND id NOT IN (${placeholders})`).run(now, activeStatus, ...touchedIds);
  }

  private listForecasts(where: string, limit = 20): WorkforceForecastRecord[] {
    if (!this.tableExists('workforce_forecasts')) return [];
    const rows = db.prepare(`
      SELECT employee_id as employeeId, employee_name as employeeName, target_probability as targetProbability,
             performance_drop_risk as performanceDropRisk, absence_risk as absenceRisk, burnout_risk as burnoutRisk,
             commission_forecast as commissionForecast, payroll_risk as payrollRisk,
             forecast_confidence as forecastConfidence, forecast_reason as forecastReason, updated_at as updatedAt
      FROM workforce_forecasts
      WHERE ${where}
      ORDER BY CASE performance_drop_risk WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               CASE absence_risk WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               updated_at DESC
      LIMIT ?
    `).all(normalizeLimit(limit, 20, 500)) as Row[];
    return rows.map((row) => this.mapForecast(row));
  }

  private findRecommendationByPrefix(prefix: string): WorkforceRecommendationRecord | null {
    if (!this.tableExists('workforce_recommendations')) return null;
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, recommendation_type as recommendationType, title, summary,
             priority, impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson,
             status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_recommendations
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Workforce recommendation id prefix is ambiguous');
    return this.mapRecommendation(rows[0]);
  }

  private findAlertByPrefix(prefix: string): WorkforceAlertRecord | null {
    if (!this.tableExists('workforce_alerts')) return null;
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, alert_type as alertType, severity, title, summary,
             trigger_rule as triggerRule, trigger_value_json as triggerValueJson,
             recommended_action_json as recommendedActionJson, status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_alerts
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Workforce alert id prefix is ambiguous');
    return this.mapAlert(rows[0]);
  }

  private findDecisionByPrefix(prefix: string): WorkforceDecisionRecord | null {
    if (!this.tableExists('workforce_decisions')) return null;
    const rows = db.prepare(`
      SELECT id, employee_id as employeeId, decision_type as decisionType, title, problem_summary as problemSummary,
             recommended_option_json as recommendedOptionJson, alternatives_json as alternativesJson,
             confidence_score as confidenceScore, risk_score as riskScore, impact_score as impactScore,
             status, created_at as createdAt, updated_at as updatedAt
      FROM workforce_decisions
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Workforce decision id prefix is ambiguous');
    return this.mapDecision(rows[0]);
  }

  private mapMemory(row: Row): WorkforceEmployeeMemoryRecord {
    return {
      employeeId: String(row.employeeId),
      employeeName: String(row.employeeName),
      role: row.role === null || row.role === undefined ? null : String(row.role),
      sales30d: safeNumber(row.sales30d, 0),
      invoices30d: safeNumber(row.invoices30d, 0),
      avgInvoiceValue: safeNumber(row.avgInvoiceValue, 0),
      returns30d: safeNumber(row.returns30d, 0),
      attendanceDays30d: nullableNumber(row.attendanceDays30d),
      absenceDays30d: nullableNumber(row.absenceDays30d),
      lateDays30d: nullableNumber(row.lateDays30d),
      targetAmount: nullableNumber(row.targetAmount),
      targetAchievementPercent: nullableNumber(row.targetAchievementPercent),
      commissionEstimate: nullableNumber(row.commissionEstimate),
      salaryBase: nullableNumber(row.salaryBase),
      advances30d: nullableNumber(row.advances30d),
      deductions30d: nullableNumber(row.deductions30d),
      cashVariance30d: nullableNumber(row.cashVariance30d),
      performanceScore: safeNumber(row.performanceScore, 0),
      attendanceScore: safeNumber(row.attendanceScore, 0),
      trustScore: safeNumber(row.trustScore, 0),
      growthScore: safeNumber(row.growthScore, 0),
      riskScore: safeNumber(row.riskScore, 0),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapForecast(row: Row): WorkforceForecastRecord {
    return {
      employeeId: String(row.employeeId),
      employeeName: String(row.employeeName),
      targetProbability: String(row.targetProbability || 'unknown') as WorkforceRiskLabel,
      performanceDropRisk: String(row.performanceDropRisk || 'unknown') as WorkforceRiskLabel,
      absenceRisk: String(row.absenceRisk || 'unknown') as WorkforceRiskLabel,
      burnoutRisk: String(row.burnoutRisk || 'unknown') as WorkforceRiskLabel,
      commissionForecast: nullableNumber(row.commissionForecast),
      payrollRisk: String(row.payrollRisk || 'unknown') as WorkforceRiskLabel,
      forecastConfidence: safeNumber(row.forecastConfidence, 0),
      forecastReason: String(row.forecastReason ?? ''),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapRecommendation(row: Row): WorkforceRecommendationRecord {
    return {
      id: String(row.id),
      employeeId: String(row.employeeId),
      recommendationType: String(row.recommendationType),
      title: String(row.title),
      summary: String(row.summary),
      priority: String(row.priority || 'low') as WorkforcePriority,
      impactScore: safeNumber(row.impactScore, 0),
      urgencyScore: safeNumber(row.urgencyScore, 0),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      reason: parseRecord(row.reasonJson),
      suggestedAction: parseRecord(row.suggestedActionJson),
      status: String(row.status || 'active') as WorkforceRecommendationStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapAlert(row: Row): WorkforceAlertRecord {
    return {
      id: String(row.id),
      employeeId: String(row.employeeId),
      alertType: String(row.alertType),
      severity: String(row.severity || 'low') as WorkforcePriority,
      title: String(row.title),
      summary: String(row.summary),
      triggerRule: String(row.triggerRule),
      triggerValue: parseRecord(row.triggerValueJson),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status || 'active') as WorkforceAlertStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapDecision(row: Row): WorkforceDecisionRecord {
    return {
      id: String(row.id),
      employeeId: row.employeeId === null || row.employeeId === undefined ? null : String(row.employeeId),
      decisionType: String(row.decisionType),
      title: String(row.title),
      problemSummary: String(row.problemSummary),
      recommendedOption: parseRecord(row.recommendedOptionJson),
      alternatives: parseRecordArray(row.alternativesJson),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      riskScore: safeNumber(row.riskScore, 0),
      impactScore: safeNumber(row.impactScore, 0),
      status: String(row.status || 'recommended') as WorkforceDecisionStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private memoryColumns() {
    return `
      employee_id as employeeId, employee_name as employeeName, role,
      sales_30d as sales30d, invoices_30d as invoices30d, avg_invoice_value as avgInvoiceValue,
      returns_30d as returns30d, attendance_days_30d as attendanceDays30d,
      absence_days_30d as absenceDays30d, late_days_30d as lateDays30d,
      target_amount as targetAmount, target_achievement_percent as targetAchievementPercent,
      commission_estimate as commissionEstimate, salary_base as salaryBase,
      advances_30d as advances30d, deductions_30d as deductions30d, cash_variance_30d as cashVariance30d,
      performance_score as performanceScore, attendance_score as attendanceScore,
      trust_score as trustScore, growth_score as growthScore, risk_score as riskScore,
      updated_at as updatedAt
    `;
  }

  private severityScore(severity: WorkforcePriority) {
    if (severity === 'critical') return 95;
    if (severity === 'high') return 80;
    if (severity === 'medium') return 55;
    return 30;
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('workforce_intelligence_events')) return;
    db.prepare(`
      INSERT INTO workforce_intelligence_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('workforce_intelligence_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO workforce_intelligence_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'workforce.intelligence',
      aggregateType: 'workforce_intelligence',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private countRows(tableName: string) {
    if (!this.tableExists(tableName)) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ${tableName}`);
  }

  private countWhere(tableName: string, where: string) {
    if (!this.tableExists(tableName)) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ${tableName} WHERE ${where}`);
  }

  private scalar(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return safeNumber(row?.value, 0);
    } catch {
      return 0;
    }
  }

  private stringValue(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return row?.value === null || row?.value === undefined ? null : String(row.value);
    } catch {
      return null;
    }
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }
}

export function formatWorkforceEmployeeForArabic(employee: WorkforceEmployeeMemoryRecord) {
  return `${employee.employeeName} | أداء ${round(employee.performanceScore)} | حضور ${round(employee.attendanceScore)} | ثقة ${round(employee.trustScore)} | خطر ${round(employee.riskScore)}`;
}

export function formatWorkforceDecisionForArabic(decision: WorkforceDecisionRecord) {
  const option = String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'مراجعة يدوية');
  return `${decision.id.slice(0, 8)} | ${decision.decisionType} | ${decision.title} | الخيار: ${option}`;
}
