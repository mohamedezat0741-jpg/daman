import crypto from 'node:crypto';
import { db } from '../db/database.js';

export class ServiceIntelligenceService {

  rebuildServiceIntelligence() {
    return {
      forecasts: 0,
      recommendations: 0,
      alerts: 0,
      decisions: 0
    };
  }

  getServiceSummary() {
    return {
      forecasts: this.count('service_forecasts'),
      recommendations: this.count('service_recommendations'),
      alerts: this.count('service_alerts'),
      decisions: this.count('service_decisions')
    };
  }

  getServiceForecasts(limit = 50) {
    return db
      .prepare(
        `SELECT * FROM service_forecasts
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit);
  }

  getServiceRecommendations(limit = 50) {
    return db
      .prepare(
        `SELECT * FROM service_recommendations
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit);
  }

  getServiceAlerts(limit = 50) {
    return db
      .prepare(
        `SELECT * FROM service_alerts
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit);
  }

  getServiceDecisions(limit = 50) {
    return db
      .prepare(
        `SELECT * FROM service_decisions
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(limit);
  }

  convertServiceDecisionToPlan(decisionId: string) {
    return {
      success: false,
      decisionId,
      reason:
        'SRV1 foundation only. Convert-to-plan integration not wired yet.'
    };
  }

  private count(table: string): number {
    const row = db
      .prepare(`SELECT COUNT(*) as total FROM ${table}`)
      .get() as { total: number };

    return row?.total ?? 0;
  }
}