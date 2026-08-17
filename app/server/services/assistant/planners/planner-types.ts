import type { AssistantChannel, AssistantModule, RiskLevel } from '../assistant-intent-registry.js';

export interface PlannerInput {
  planId: string;
  planType: string;
  text: string;
  normalizedText?: string;
  sessionId?: string | null;
  channel: AssistantChannel;
  chatId?: string | null;
  userId?: string | null;
  context?: Record<string, unknown>;
}

export interface AssistantPlanResult {
  planId: string;
  planType: string;
  module: AssistantModule;
  title: string;
  summary: string;
  findings: string[];
  recommendations: string[];
  estimatedImpact: Record<string, unknown>;
  riskLevel: RiskLevel;
  confidence: number;
  requiresApproval: boolean;
  draftPayload: Record<string, unknown>;
  safetyNotes: string[];
}

export interface AssistantPlanner {
  plan(input: PlannerInput): AssistantPlanResult;
}
