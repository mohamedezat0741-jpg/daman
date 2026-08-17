import { type ReactNode, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type {
  BusinessForecastSummary,
  BusinessRecommendationSummary,
  BusinessAnomalySummary,
  CompanyExecutiveSummary,
  BusinessAlertSummary,
  BusinessAlertPrioritySummary,
  HiddenNoiseAlertRecord,
  BusinessRootCauseSummary,
  BusinessDecisionSummary,
  BusinessDecisionDetails,
  BusinessGraphSummary,
  BusinessGraphChain,
  ExecutiveCopilotSummary,
  ExecutiveCopilotDailyBrief,
  ExecutiveFinalDashboard,
  AiStatusSummary,
  WorkforceSummary,
  CustomerSummary,
  MarketingSummary,
  QueryResult
} from '@shared/types/ipc';
import { useAuth } from '@ui/auth/AuthContext';
import { canAccessModule } from '@ui/auth/permission-helpers';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell';
import { IntelligentAssistantPanel } from './components/IntelligentAssistantPanel';
import { AssistantWorkspaceShell } from './components/AssistantWorkspaceShell';
import { InsightsDock } from './components/InsightsDock';

type TimelineFilter = 'all' | 'plans' | 'drafts' | 'approvals' | 'mappings' | 'handoffs';
type SectionId =
  | 'operations'
  | 'executive'
  | 'service'
  | 'workforce'
  | 'customers'
  | 'marketing'
  | 'brain'
  | 'alertPriority'
  | 'rootCause'
  | 'decisions'
  | 'graph'
  | 'alerts'
  | 'forecast'
  | 'recommendations'
  | 'anomalies'
  | 'timeline'
  | 'activity'
  | 'review'
  | 'telegram'
  | 'developer';

const TIMELINE_FILTERS: TimelineFilter[] = ['all', 'plans', 'drafts', 'approvals', 'mappings', 'handoffs'];

const filterLabels: Record<TimelineFilter, string> = {
  all: 'كل العناصر',
  plans: 'الخطط',
  drafts: 'المسودات',
  approvals: 'الموافقات',
  mappings: 'التعيينات',
  handoffs: 'التسليمات'
};

const typeIcons: Record<string, string> = {
  plan: '📋',
  draft: '✍️',
  approval: '✅',
  mapping: '🗺️',
  handoff: '📦'
};

const statusLabels: Record<string, string> = {
  planning: 'قيد التخطيط',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  draft: 'مسودة',
  pending: 'قيد الانتظار',
  approved: 'موافق عليه',
  rejected: 'مرفوض',
  mapped: 'معين',
  prepared: 'مُعد',
  opened: 'مفتوح',
  completed_manually: 'مكتمل يدويًا',
  review_ready: 'جاهز للمراجعة',
  cancelled: 'ملغي',
  abandoned: 'مهجور'
};

function ensureOk<T>(result: QueryResult<T>): T {
  if (!result || result.ok !== true) throw new Error(result?.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function shortId(value?: string | null) {
  return value ? value.slice(0, 8) : '-';
}

function formatNumber(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0';
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(numeric);
}

function formatPercent(value: unknown) {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric)) return '0%';
  return `${formatNumber(numeric * 100)}%`;
}

const ARABIC_LABELS: Record<string, string> = {
  critical_issues_pressure: 'ضغط المشكلات الحرجة',
  business_alert_groups: 'مجموعات تنبيه الأعمال',
  convert_to_plan_only: 'تحويل إلى خطة فقط',
  inventory_dead_stock_pressure: 'ضغط المخزون الراكد',
  high_restock_pressure: 'ضغط إعادة الطلب',
  noBusinessExecution: 'لا يوجد تنفيذ أعمال',
  review_restock_recommendations: 'مراجعة توصيات إعادة الطلب',
  company_health: 'صحة الشركة',
  inventory: 'المخزون',
  runtime: 'التشغيل',
  company: 'الشركة',
  sales: 'المبيعات',
  supplier: 'الموردون',
  staff: 'الموظفون',
  customer: 'العملاء',
  customers: 'العملاء',
  marketing: 'التسويق',
  product: 'المنتج',
  products: 'المنتجات',
  alert: 'تنبيه',
  alert_group: 'مجموعة تنبيه',
  root_cause: 'سبب جذري',
  recommendation: 'توصية',
  anomaly: 'حالة غير طبيعية',
  decision: 'قرار',
  assistant_plan: 'خطة مساعد',
  forecast: 'توقع',
  critical: 'حرج',
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
  none: 'لا يوجد',
  degraded: 'يعمل جزئياً',
  healthy: 'سليم',
  offline: 'غير متصل',
  online: 'متصل',
  unknown: 'غير معروف',
  stable: 'مستقر',
  warning: 'تحذير',
  active: 'نشط',
  acknowledged: 'تمت المراجعة',
  dismissed: 'تم التجاهل',
  resolved: 'تم الحل',
  expired: 'منتهي',
  recommended: 'موصى به',
  reviewed: 'تمت مراجعته',
  converted_to_plan: 'تم تحويله إلى خطة',
  pending: 'قيد الانتظار',
  completed: 'مكتمل',
  failed: 'فشل',
  blocked: 'محظور',
  allowed: 'مسموح',
  redacted: 'منقح',
  enabled: 'مفعّل',
  disabled: 'معطّل',
  ollama: 'محرك الذكاء المحلي',
  review_only: 'مراجعة فقط',
  purchase_order_review: 'مراجعة أمر شراء',
  marketing_campaign_review: 'مراجعة حملة تسويق',
  inventory_transfer_review: 'مراجعة تحويل مخزون',
  product_price_review: 'مراجعة سعر منتج'
};

const ARABIC_TOKEN_LABELS: Record<string, string> = {
  active: 'نشط',
  alert: 'تنبيه',
  alerts: 'تنبيهات',
  anomaly: 'حالة غير طبيعية',
  anomalies: 'حالات غير طبيعية',
  audience: 'جمهور',
  audiences: 'جماهير',
  avg: 'متوسط',
  best: 'أفضل',
  brain: 'عقل',
  campaign: 'حملة',
  cause: 'سبب',
  causes: 'أسباب',
  churn: 'تسرب',
  company: 'الشركة',
  confidence: 'الثقة',
  connected: 'مرتبطة',
  count: 'عدد',
  critical: 'حرج',
  customer: 'عميل',
  customers: 'عملاء',
  data: 'البيانات',
  dead: 'راكد',
  decision: 'قرار',
  decisions: 'قرارات',
  degraded: 'جزئي',
  dormant: 'خامل',
  employee: 'موظف',
  employees: 'موظفون',
  enabled: 'مفعّل',
  estimated: 'مقدر',
  forecast: 'توقع',
  graph: 'معرفة',
  group: 'مجموعة',
  grouped: 'مجمعة',
  groups: 'مجموعات',
  health: 'الصحة',
  hidden: 'مخفية',
  high: 'مرتفع',
  impact: 'الأثر',
  inventory: 'المخزون',
  isolated: 'معزولة',
  latest: 'الأحدث',
  links: 'روابط',
  low: 'منخفض',
  marketing: 'التسويق',
  medium: 'متوسط',
  module: 'النطاق',
  new: 'جديد',
  noise: 'ضجيج',
  offline: 'غير متصل',
  online: 'متصل',
  operation: 'عملية',
  operations: 'العمليات',
  opportunities: 'فرص',
  opportunity: 'فرصة',
  option: 'خيار',
  options: 'خيارات',
  overall: 'عام',
  payroll: 'الرواتب',
  performer: 'الأداء',
  pressure: 'ضغط',
  priority: 'الأولوية',
  quality: 'الجودة',
  reason: 'السبب',
  recommendation: 'توصية',
  recommendations: 'توصيات',
  recommended: 'موصى به',
  restock: 'إعادة الطلب',
  risk: 'مخاطر',
  risks: 'مخاطر',
  runtime: 'التشغيل',
  sales: 'المبيعات',
  score: 'درجة',
  severity: 'الشدة',
  source: 'المصدر',
  staff: 'الموظفين',
  status: 'الحالة',
  stock: 'مخزون',
  strategic: 'استراتيجي',
  supplier: 'مورد',
  suppliers: 'موردون',
  top: 'أهم',
  total: 'إجمالي',
  type: 'نوع',
  urgency: 'الإلحاح',
  value: 'القيمة',
  vip: 'VIP'
};

function formatArabicLabel(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'غير متوفر';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (Array.isArray(value)) return value.length ? value.map(formatArabicLabel).join('، ') : 'غير متوفر';
  if (typeof value === 'object') return 'تفاصيل متاحة';

  const raw = String(value).trim();
  if (!raw) return 'غير متوفر';
  const direct = ARABIC_LABELS[raw] ?? ARABIC_LABELS[raw.toLowerCase()];
  if (direct) return direct;
  if (/[\u0600-\u06FF]/.test(raw) && !/[A-Za-z_]/.test(raw)) return raw;

  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = spaced.split(' ').filter(Boolean);
  if (words.length === 0) return raw;
  return words.map((word) => ARABIC_LABELS[word] ?? ARABIC_TOKEN_LABELS[word.toLowerCase()] ?? word).join(' ');
}

function formatCompanyScore(value: unknown): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'غير متوفر';
  return formatNumber(numeric);
}

function truncateText(value: unknown, maxLength = 120): string {
  const formatted = formatArabicLabel(value);
  return formatted.length > maxLength ? `${formatted.slice(0, maxLength).trim()}...` : formatted;
}

function getStatusBadgeClass(status: string): string {
  if (status === 'completed' || status === 'completed_manually' || status === 'approved')
    return 'border-emerald-700/50 bg-emerald-950/20 text-emerald-100';
  if (status === 'pending' || status === 'in_progress')
    return 'border-amber-700/50 bg-amber-950/20 text-amber-100';
  if (status === 'rejected' || status === 'cancelled')
    return 'border-rose-700/50 bg-rose-950/20 text-rose-100';
  if (status === 'opened' || status === 'review_ready')
    return 'border-sky-700/50 bg-sky-950/20 text-sky-100';
  return 'border-slate-700 bg-slate-950 text-slate-300';
}

function getRiskBadgeClass(risk: string): string {
  if (risk === 'high') return 'border-rose-700/50 bg-rose-950/20 text-rose-100';
  if (risk === 'medium') return 'border-amber-700/50 bg-amber-950/20 text-amber-100';
  return 'border-emerald-700/50 bg-emerald-950/20 text-emerald-100';
}

function getExecutiveStatusBadgeClass(status: string): string {
  if (status === 'critical') return 'border-rose-700/50 bg-rose-950/20 text-rose-100';
  if (status === 'warning') return 'border-amber-700/50 bg-amber-950/20 text-amber-100';
  return 'border-emerald-700/50 bg-emerald-950/20 text-emerald-100';
}

function getAiStatusBadgeClass(status: string): string {
  if (status === 'online') return 'border-emerald-700/50 bg-emerald-950/20 text-emerald-100';
  if (status === 'offline') return 'border-rose-700/50 bg-rose-950/20 text-rose-100';
  if (status === 'degraded') return 'border-amber-700/50 bg-amber-950/20 text-amber-100';
  return 'border-slate-700 bg-slate-950 text-slate-300';
}

function summarizeObject(value: Record<string, unknown> | null | undefined) {
  const entries = Object.entries(value ?? {}).slice(0, 3);
  if (entries.length === 0) return 'مراجعة فقط';
  return entries.map(([key, item]) => `${formatArabicLabel(key)}: ${formatArabicLabel(item)}`).join(' | ');
}

function formatGraphChainPath(chain: BusinessGraphChain) {
  return chain.entities.slice(0, 5).map((entity) => `${formatArabicLabel(entity.entityType)} ${shortId(entity.entityId)}`).join(' ← ');
}

function UnavailableLine() {
  return (
    <div className="rounded border border-slate-800 bg-slate-950/40 px-3 py-2 text-sm text-slate-400">
      غير متوفر حالياً
    </div>
  );
}

function CollapsibleSection({
  sectionId,
  title,
  count,
  expandedSections,
  onToggle,
  children
}: {
  sectionId: SectionId;
  title: string;
  count: number;
  expandedSections: Set<SectionId>;
  onToggle: (sectionId: SectionId) => void;
  children: ReactNode;
}) {
  const expanded = expandedSections.has(sectionId);

  return (
    <section className="mb-3 rounded-lg border border-slate-800 bg-slate-950/30">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-right text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-900/60"
        onClick={() => onToggle(sectionId)}
        aria-expanded={expanded}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="w-4 text-center text-slate-400">{expanded ? '▼' : '▶'}</span>
          <span className="truncate">{title} ({formatNumber(count)})</span>
        </span>
      </button>
      {expanded && (
        <div className="border-t border-slate-800 p-4">
          {children}
        </div>
      )}
    </section>
  );
}

function ShowAllHint({ total, visible = 5 }: { total: number; visible?: number }) {
  if (total <= visible) return null;
  return (
    <div className="pt-2 text-xs font-semibold text-sky-300">
      عرض الكل ({formatNumber(total)})
    </div>
  );
}

/**
 * Unified Operations Command Center
 * Monitors all assistant output: plans, drafts, approvals, mappings, handoffs
 * Access: owner, admin, manager (viewer is read-only)
 */
export function AssistantCommandCenterPage() {
  const { session } = useAuth();
  const currentUser = session?.user;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('all');
  const [expandedAlertGroupId, setExpandedAlertGroupId] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<SectionId>>(new Set());

  // Check permissions
  const hasAccess = canAccessModule(currentUser, 'assistant_command_center');

  if (!hasAccess) {
    return (
      <AlertPanel tone="error">
        ليس لديك صلاحية للوصول لمركز قيادة المساعد
      </AlertPanel>
    );
  }

  // Log command center opened
  const { data: _logData } = useQuery({
    queryKey: ['assistantCommandCenter.logOpened'],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterLogOpened({
        timestamp: new Date().toISOString()
      });
      return result;
    },
    staleTime: Infinity
  });

  // Get summary data
  const { data: summaryData, isLoading: summaryLoading, error: summaryError } = useQuery({
    queryKey: ['assistantCommandCenter.getSummary'],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterGetSummary();
      return ensureOk(result);
    },
    refetchInterval: 30000 // Refresh every 30 seconds
  });

  // Get timeline data
  const { data: timelineData, isLoading: timelineLoading, error: timelineError } = useQuery({
    queryKey: ['assistantCommandCenter.getTimeline', timelineFilter],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterGetTimeline({
        limit: 100,
        filter: timelineFilter === 'all' ? undefined : timelineFilter
      });
      return ensureOk(result);
    },
    refetchInterval: 30000
  });

  // Get activity feed
  const { data: feedData, isLoading: feedLoading, error: feedError } = useQuery({
    queryKey: ['assistantCommandCenter.getActivityFeed'],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterGetActivityFeed({ limit: 50 });
      return ensureOk(result);
    },
    refetchInterval: 30000
  });

  // Get developer activity
  const { data: devActivity, isLoading: devLoading } = useQuery({
    queryKey: ['assistantCommandCenter.getDeveloperActivity'],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterGetDeveloperActivity();
      return ensureOk(result);
    },
    refetchInterval: 60000
  });

  // Get Telegram activity
  const { data: telegramActivity } = useQuery({
    queryKey: ['assistantCommandCenter.getTelegramActivity'],
    queryFn: async () => {
      const result = await window.daman.assistantCommandCenterGetTelegramActivity();
      return ensureOk(result);
    },
    refetchInterval: 60000
  });

  const { data: forecastSummary } = useQuery<BusinessForecastSummary>({
    queryKey: ['businessForecast.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessForecastGetSummary();
      return ensureOk<BusinessForecastSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: recommendationSummary } = useQuery<BusinessRecommendationSummary>({
    queryKey: ['businessRecommendation.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessRecommendationGetSummary();
      return ensureOk<BusinessRecommendationSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: anomalySummary } = useQuery<BusinessAnomalySummary>({
    queryKey: ['businessAnomaly.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessAnomalyGetSummary();
      return ensureOk<BusinessAnomalySummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: companyBrainSummary } = useQuery<CompanyExecutiveSummary>({
    queryKey: ['companyBrain.getExecutiveSummary'],
    queryFn: async () => {
      const result = await window.daman.companyBrainGetExecutiveSummary();
      return ensureOk<CompanyExecutiveSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: businessAlertSummary } = useQuery<BusinessAlertSummary>({
    queryKey: ['businessAlert.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessAlertGetSummary();
      return ensureOk<BusinessAlertSummary>(result);
    },
    refetchInterval: 30000
  });

  const { data: alertPrioritySummary } = useQuery<BusinessAlertPrioritySummary>({
    queryKey: ['alertPriority.getSummary'],
    queryFn: async () => {
      const result = await window.daman.alertPriorityGetSummary();
      return ensureOk<BusinessAlertPrioritySummary>(result);
    },
    refetchInterval: 30000
  });

  const { data: rootCauseSummary } = useQuery<BusinessRootCauseSummary>({
    queryKey: ['businessRootCause.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessRootCauseGetSummary();
      return ensureOk<BusinessRootCauseSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: decisionSummary } = useQuery<BusinessDecisionSummary>({
    queryKey: ['businessDecision.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessDecisionGetSummary();
      return ensureOk<BusinessDecisionSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: graphSummary } = useQuery<BusinessGraphSummary>({
    queryKey: ['businessKnowledgeGraph.getSummary'],
    queryFn: async () => {
      const result = await window.daman.businessKnowledgeGraphGetSummary();
      return ensureOk<BusinessGraphSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: executiveCopilotSummary } = useQuery<ExecutiveCopilotSummary>({
    queryKey: ['executiveCopilot.getSummary'],
    queryFn: async () => {
      const result = await window.daman.executiveCopilotGetSummary();
      return ensureOk<ExecutiveCopilotSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: executiveCopilotDailyBrief } = useQuery<ExecutiveCopilotDailyBrief>({
    queryKey: ['executiveCopilot.getDailyBrief'],
    queryFn: async () => {
      const result = await window.daman.executiveCopilotGetDailyBrief();
      return ensureOk<ExecutiveCopilotDailyBrief>(result);
    },
    refetchInterval: 60000
  });

  const { data: executiveFinalDashboard, error: executiveFinalError } = useQuery<ExecutiveFinalDashboard>({
    queryKey: ['executiveFinal.getDashboard'],
    queryFn: async () => {
      const result = await window.daman.executiveFinalGetDashboard();
      return ensureOk<ExecutiveFinalDashboard>(result);
    },
    refetchInterval: 60000
  });

  const { data: aiStatus, error: aiStatusError } = useQuery<AiStatusSummary>({
    queryKey: ['ai.getStatus'],
    queryFn: async () => {
      const result = await window.daman.aiGetStatus();
      return ensureOk<AiStatusSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: workforceSummary } = useQuery<WorkforceSummary>({
    queryKey: ['workforceIntelligence.getSummary'],
    queryFn: async () => {
      const result = await window.daman.workforceIntelligenceGetSummary();
      return ensureOk<WorkforceSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: customerIntelligenceSummary } = useQuery<CustomerSummary>({
    queryKey: ['customerIntelligence.getSummary'],
    queryFn: async () => {
      const result = await window.daman.customerIntelligenceGetSummary();
      return ensureOk<CustomerSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: marketingIntelligenceSummary } = useQuery<MarketingSummary>({
    queryKey: ['marketingIntelligence.getSummary'],
    queryFn: async () => {
      const result = await window.daman.marketingIntelligenceGetSummary();
      return ensureOk<MarketingSummary>(result);
    },
    refetchInterval: 60000
  });

  const { data: hiddenNoiseAlerts } = useQuery<HiddenNoiseAlertRecord[]>({
    queryKey: ['alertPriority.listNoise'],
    queryFn: async () => {
      const result = await window.daman.alertPriorityListNoise({ limit: 1000 });
      return ensureOk<HiddenNoiseAlertRecord[]>(result);
    },
    refetchInterval: 30000
  });

  const convertDecisionMutation = useMutation({
    mutationFn: async (id: string) => {
      const result = await window.daman.businessDecisionConvertToPlan({ id });
      return ensureOk(result);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['businessDecision.getSummary'] });
      void queryClient.invalidateQueries({ queryKey: ['assistantCommandCenter.getSummary'] });
    }
  });

  const summary = summaryData;
  const timeline = timelineData || [];
  const feed = feedData || [];
  const dev = devActivity;
  const telegram = telegramActivity;
  const forecast = forecastSummary;
  const recommendation = recommendationSummary;
  const anomaly = anomalySummary;
  const brain = companyBrainSummary;
  const alerts = businessAlertSummary;
  const alertPriority = alertPrioritySummary;
  const rootCause = rootCauseSummary;
  const decisions = decisionSummary;
  const graph = graphSummary;
  const copilot = executiveCopilotSummary;
  const dailyBrief = executiveCopilotDailyBrief;
  const executiveFinal = executiveFinalDashboard;
  const workforce = workforceSummary;
  const customerIntelligence = customerIntelligenceSummary;
  const marketingIntelligence = marketingIntelligenceSummary;
  const noiseAlerts = hiddenNoiseAlerts || [];
  const roleIds = currentUser?.roleIds ?? [];
  const canManageAlerts = roleIds.some((roleId) =>
    ['owner', 'admin', 'role-owner', 'role-admin'].includes(roleId)
  );

  const toggleSection = (sectionId: SectionId) => {
    setExpandedSections((current) => {
      const next = new Set(current);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  const sectionCounts: Record<SectionId, number> = {
    operations: summary ? 5 : 0,
    executive: copilot ? 1 : 0,
    service: 0,
    workforce: workforce?.employeeCount ?? 0,
    customers: customerIntelligence?.customerCount ?? 0,
    marketing: marketingIntelligence?.audienceCount ?? 0,
    brain: brain ? brain.risks.length + brain.opportunities.length + brain.priorityActions.length : 0,
    alertPriority: alertPriority?.totalActiveAlerts ?? 0,
    rootCause: rootCause?.activeCount ?? 0,
    decisions: decisions?.totalCount ?? 0,
    graph: graph?.entitiesCount ?? 0,
    alerts: alerts?.activeCount ?? 0,
    forecast: forecast
      ? forecast.productForecastCount + forecast.customerForecastCount + forecast.supplierForecastCount + forecast.staffForecastCount
      : 0,
    recommendations: recommendation?.activeCount ?? 0,
    anomalies: anomaly?.activeCount ?? 0,
    timeline: timeline.length,
    activity: feed.length,
    review: summary ? 4 : 0,
    telegram: telegram?.lastCommands?.length ?? 0,
    developer: dev
      ? (dev.plans?.length ?? 0) + (dev.drafts?.length ?? 0) + (dev.exportedPrompts?.length ?? 0)
      : 0
  };

  const errors = [summaryError, timelineError, feedError, executiveFinalError, aiStatusError];
  const hasErrors = errors.some((e) => e);

  return (
    <ModuleShell
      title="مركز قيادة المساعد"
      subtitle="مراقبة موحدة لجميع مخرجات النظام"
      breadcrumbs={['الرئيسية', 'نظم الدعم', 'مركز القيادة']}
      isLoading={summaryLoading || timelineLoading}
    >
      <div dir="rtl" className="text-right">
      {hasErrors && (
        <div className="mb-4">
          {summaryError && (
            <AlertPanel tone="error">
              {`خطأ تحميل الملخص: ${summaryError.message}`}
            </AlertPanel>
          )}
          {timelineError && (
            <AlertPanel tone="error">
              {`خطأ تحميل الجدول الزمني: ${timelineError.message}`}
            </AlertPanel>
          )}
          {feedError && (
            <AlertPanel tone="error">
              {`خطأ تحميل نشاط المساعد: ${feedError.message}`}
            </AlertPanel>
          )}
          {executiveFinalError && (
            <AlertPanel tone="error">
              {`خطأ تحميل الملخص التنفيذي: ${executiveFinalError.message}`}
            </AlertPanel>
          )}
        </div>
      )}

      {aiStatusError && (
        <div className="mb-4">
          <AlertPanel tone="error">
            {`خطأ تحميل الذكاء المحلي: ${aiStatusError.message}`}
          </AlertPanel>
        </div>
      )}

      <div className="mb-6 space-y-4">
        {!executiveFinal ? (
          <UnavailableLine />
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs text-slate-400">درجة الشركة</div>
              <div className="mt-2 text-3xl font-bold text-emerald-300">
                {formatCompanyScore(executiveFinal.companyScore)}
              </div>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs text-slate-400">الحالة التنفيذية</div>
              <div className={`mt-2 inline-flex rounded border px-2 py-1 text-sm font-semibold ${getExecutiveStatusBadgeClass(executiveFinal.overallStatus)}`}>
                {formatArabicLabel(executiveFinal.overallStatus)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                {executiveFinal.createdAt ? formatDateTime(executiveFinal.createdAt) : 'غير متوفر حالياً'}
              </div>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs text-slate-400">حالة الذكاء المحلي</div>
              {!aiStatus ? (
                <div className="mt-2 text-sm text-slate-400">غير متوفر حالياً</div>
              ) : (
                <div className="mt-2 space-y-2 text-sm text-slate-300">
                  <span className={`inline-flex rounded border px-2 py-1 text-xs ${getAiStatusBadgeClass(aiStatus.status)}`}>
                    {formatArabicLabel(aiStatus.status)}
                  </span>
                  <div>{aiStatus.enabled ? 'مفعّل' : 'معطّل'} | محرك الذكاء المحلي | {formatArabicLabel(aiStatus.model)}</div>
                  <div className="text-xs text-slate-500">
                    {aiStatus.latencyMs === null ? 'زمن الاستجابة غير متوفر' : `${formatNumber(aiStatus.latencyMs)} مللي ثانية`}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 xl:col-span-3">
              <div className="text-sm font-semibold text-slate-200">أفضل إجراء قادم</div>
              <div className="mt-2 truncate text-base font-bold text-slate-100">
                {truncateText(executiveFinal.nextBestAction.title, 80)}
              </div>
              <p
                className="mt-2 overflow-hidden text-sm leading-6 text-slate-400"
                style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}
              >
                {truncateText(executiveFinal.nextBestAction.reason, 180)}
              </p>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 xl:col-span-3">
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div>
                  <div className="mb-3 text-sm font-semibold text-slate-200">أهم 3 مخاطر</div>
                  <div className="space-y-2">
                    {executiveFinal.topRisks.length ? executiveFinal.topRisks.slice(0, 3).map((risk, index) => (
                      <div key={`${risk.source}-${risk.id ?? index}`} className="rounded border border-slate-800 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 truncate font-semibold text-slate-100">{index + 1}. {formatArabicLabel(risk.title)}</div>
                          <span className={`rounded border px-2 py-1 text-xs ${getRiskBadgeClass(risk.severity === 'critical' || risk.severity === 'high' ? 'high' : risk.severity === 'medium' ? 'medium' : 'low')}`}>
                            {formatArabicLabel(risk.severity ?? risk.priority)}
                          </span>
                        </div>
                        <div className="mt-1 text-sm text-slate-400">{truncateText(risk.summary, 120)}</div>
                      </div>
                    )) : (
                      <UnavailableLine />
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-3 text-sm font-semibold text-slate-200">أهم 3 فرص</div>
                  <div className="space-y-2">
                    {executiveFinal.topOpportunities.length ? executiveFinal.topOpportunities.slice(0, 3).map((opportunity, index) => (
                      <div key={`${opportunity.source}-${opportunity.id ?? index}`} className="rounded border border-slate-800 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 truncate font-semibold text-slate-100">{index + 1}. {formatArabicLabel(opportunity.title)}</div>
                          <span className="rounded border border-emerald-700/50 bg-emerald-950/20 px-2 py-1 text-xs text-emerald-100">
                            {formatArabicLabel(opportunity.priority ?? opportunity.source)}
                          </span>
                        </div>
                        <div className="mt-1 text-sm text-slate-400">{truncateText(opportunity.summary, 120)}</div>
                      </div>
                    )) : (
                      <UnavailableLine />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <AssistantWorkspaceShell aiStatus={aiStatus}>
        <IntelligentAssistantPanel aiStatus={aiStatus} />
      </AssistantWorkspaceShell>

      <InsightsDock>
      <CollapsibleSection sectionId="operations" title="ملخص العمليات" count={sectionCounts.operations} expandedSections={expandedSections} onToggle={toggleSection}>
      {/* Summary Stats */}
      {summary && (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-100 mb-4">📊 ملخص العمليات</h2>
          <StatGrid
            items={[
              { label: 'خطط نشطة', value: summary.activePlans, tone: 'neutral' },
              { label: 'عناصر حديثة (7 أيام)', value: summary.recentItemCount, tone: 'neutral' },
              { label: 'مخاطر عالية', value: summary.risk.high, tone: 'danger' },
              { label: 'مخاطر متوسطة', value: summary.risk.medium, tone: 'warning' },
              { label: 'مخاطر منخفضة', value: summary.risk.low, tone: 'success' }
            ]}
          />
        </div>
      )}

      {/* Pending Work Center */}
      {summary && (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-100 mb-4">⏳ مركز الأعمال المعلقة</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div
              className="p-4 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer hover:border-amber-500 transition-colors"
              onClick={() => setTimelineFilter('drafts')}
            >
              <div className="text-sm text-slate-400 mb-2">مسودات معلقة</div>
              <div className="text-2xl font-bold text-amber-400">{summary.pending.drafts}</div>
            </div>
            <div
              className="p-4 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer hover:border-sky-500 transition-colors"
              onClick={() => setTimelineFilter('approvals')}
            >
              <div className="text-sm text-slate-400 mb-2">موافقات معلقة</div>
              <div className="text-2xl font-bold text-sky-400">{summary.pending.approvals}</div>
            </div>
            <div
              className="p-4 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer hover:border-purple-500 transition-colors"
              onClick={() => setTimelineFilter('mappings')}
            >
              <div className="text-sm text-slate-400 mb-2">تعيينات معلقة</div>
              <div className="text-2xl font-bold text-purple-400">{summary.pending.mappings}</div>
            </div>
            <div
              className="p-4 bg-slate-900 border border-slate-700 rounded-lg cursor-pointer hover:border-emerald-500 transition-colors"
              onClick={() => setTimelineFilter('handoffs')}
            >
              <div className="text-sm text-slate-400 mb-2">تسليمات معلقة</div>
              <div className="text-2xl font-bold text-emerald-400">{summary.pending.handoffs}</div>
            </div>
          </div>
        </div>
      )}

      </CollapsibleSection>

      <CollapsibleSection sectionId="executive" title="المساعد التنفيذي" count={sectionCounts.executive} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">المساعد التنفيذي</h2>
        {!copilot ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">درجة الشركة</div>
                <div className="text-3xl font-bold text-emerald-300">{formatCompanyScore(copilot.overallHealthScore)}</div>
                <div className="text-xs text-slate-500 mt-2">{formatArabicLabel(copilot.companyStatus)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الثقة</div>
                <div className="text-3xl font-bold text-sky-300">{formatNumber(copilot.confidenceScore)}%</div>
                <div className="text-xs text-slate-500 mt-2">{copilot.createdAt ? formatDateTime(copilot.createdAt) : 'مباشر'}</div>
              </div>
              <div className="col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الملخص التنفيذي</div>
                <div className="text-sm text-slate-200 leading-6">{truncateText(copilot.summary || 'البيانات غير كافية.', 220)}</div>
              </div>
            </div>
            <div className="xl:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أفضل إجراء قادم</div>
                <div className="truncate text-sm text-slate-100">{truncateText(copilot.nextBestAction.actionTitle, 80)}</div>
                <div className="text-xs text-slate-400 mt-2">{truncateText(copilot.nextBestAction.reason, 140)}</div>
                <div className="text-xs text-slate-500 mt-2">
                  المخاطر {formatArabicLabel(copilot.nextBestAction.risk)} | الثقة {formatNumber(copilot.nextBestAction.confidence)}%
                </div>
                <div className="text-xs text-slate-500 mt-2">{formatArabicLabel(copilot.nextBestAction.allowedNextStep)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم خطر وقرار</div>
                <div className="text-xs text-slate-400">أهم خطر</div>
                <div className="text-sm text-slate-100 mb-3">{formatArabicLabel(copilot.topRisk?.title ?? 'البيانات غير كافية')}</div>
                <div className="text-xs text-slate-400">أهم قرار</div>
                <div className="text-sm text-slate-100">{formatArabicLabel(copilot.topDecision?.title ?? 'البيانات غير كافية')}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم سلسلة مخاطر</div>
                <div className="text-sm text-slate-100">{formatArabicLabel(copilot.supportingChain?.summary ?? 'البيانات غير كافية')}</div>
                <div className="text-xs text-slate-500 mt-2">الدرجة {formatNumber(copilot.supportingChain?.score)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">الموجز اليومي</div>
                {dailyBrief?.attentionItems?.length ? (
                  <div className="space-y-2">
                    {dailyBrief.attentionItems.slice(0, 5).map((item, index) => (
                      <div key={`${item}-${index}`} className="text-sm text-slate-200">{index + 1}. {formatArabicLabel(item)}</div>
                    ))}
                    <ShowAllHint total={dailyBrief.attentionItems.length} />
                  </div>
                ) : (
                  <div className="text-sm text-slate-400">البيانات غير كافية.</div>
                )}
              </div>
            </div>
            <div className="xl:col-span-3 text-xs text-slate-500">
              {copilot.safetyNote || 'قراءة تنفيذية فقط. لا يتم تنفيذ أي إجراء تلقائيًا.'}
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="service" title="ذكاء الصيانة" count={sectionCounts.service} expandedSections={expandedSections} onToggle={toggleSection}>
        <UnavailableLine />
      </CollapsibleSection>

      <CollapsibleSection sectionId="workforce" title="ذكاء الموظفين" count={sectionCounts.workforce} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">ذكاء الموظفين</h2>
        {!workforce ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الموظفون</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(workforce.employeeCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات نشطة</div>
                <div className="text-2xl font-bold text-rose-300">{formatNumber(workforce.activeAlertsCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مخاطر الحضور</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(workforce.attendanceRiskCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مخاطر الرواتب</div>
                <div className="text-2xl font-bold text-orange-300">{formatNumber(workforce.payrollRiskCount)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أفضل أداء</div>
                <div className="text-sm text-slate-100">{workforce.topPerformer?.employeeName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  الأداء {formatNumber(workforce.topPerformer?.performanceScore)} | الحضور {formatNumber(workforce.topPerformer?.attendanceScore)} | الثقة {formatNumber(workforce.topPerformer?.trustScore)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أقل أداء</div>
                <div className="text-sm text-slate-100">{workforce.lowPerformer?.employeeName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  الأداء {formatNumber(workforce.lowPerformer?.performanceScore)} | المخاطر {formatNumber(workforce.lowPerformer?.riskScore)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">التوصيات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(workforce.activeRecommendationsCount)}</div>
                <div className="text-xs text-slate-500 mt-2">توصيات مراجعة نشطة</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم القرارات</div>
                <div className="space-y-2">
                  {(workforce.topDecisions || []).slice(0, 5).map((decision) => (
                    <div key={decision.id} className="text-xs text-slate-300">
                      {formatArabicLabel(decision.decisionType)} | الأثر {formatNumber(decision.impactScore)}
                    </div>
                  ))}
                  <ShowAllHint total={workforce.topDecisions?.length ?? 0} />
                  {!workforce.topDecisions?.length && <div className="text-xs text-slate-500">لا توجد قرارات مقترحة.</div>}
                </div>
              </div>
            </div>
            <div className="lg:col-span-3 text-xs text-slate-500">
              {workforce.safetyNote || 'لا يتم تنفيذ رواتب أو خصومات أو مكافآت تلقائيًا.'}
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="customers" title="ذكاء العملاء" count={sectionCounts.customers} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">ذكاء العملاء</h2>
        {!customerIntelligence ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حاليًا
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">العملاء</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(customerIntelligence.customerCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">عملاء VIP</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(customerIntelligence.vipCustomersCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مخاطر التسرب</div>
                <div className="text-2xl font-bold text-rose-300">{formatNumber(customerIntelligence.churnRiskCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات نشطة</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(customerIntelligence.activeAlertsCount)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أفضل عميل</div>
                <div className="text-sm text-slate-100">{customerIntelligence.topCustomer?.customerName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  المبيعات {formatNumber(customerIntelligence.topCustomer?.totalSales)} | VIP {formatNumber(customerIntelligence.topCustomer?.vipScore)} | الولاء {formatNumber(customerIntelligence.topCustomer?.loyaltyScore)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">التوصيات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(customerIntelligence.activeRecommendationsCount)}</div>
                <div className="text-xs text-slate-500 mt-2">توصيات عملاء للمراجعة فقط</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">مرشحو إعادة التفعيل</div>
                <div className="text-2xl font-bold text-purple-300">{formatNumber(customerIntelligence.reactivationCandidateCount)}</div>
                <div className="text-xs text-slate-500 mt-2">لا يتم إنشاء واتساب أو حملة</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم القرارات</div>
                <div className="space-y-2">
                  {(customerIntelligence.topDecisions || []).slice(0, 5).map((decision) => (
                    <div key={decision.id} className="text-xs text-slate-300">
                      {formatArabicLabel(decision.decisionType)} | الأثر {formatNumber(decision.impactScore)}
                    </div>
                  ))}
                  <ShowAllHint total={customerIntelligence.topDecisions?.length ?? 0} />
                  {!customerIntelligence.topDecisions?.length && <div className="text-xs text-slate-500">لا توجد قرارات عملاء مقترحة.</div>}
                </div>
              </div>
            </div>
            <div className="lg:col-span-3 text-xs text-slate-500">
              {customerIntelligence.safetyNote || 'لا يتم إرسال WhatsApp أو إنشاء حملة أو تعديل أرصدة أو إنشاء مبيعات تلقائيًا.'}
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="marketing" title="ذكاء التسويق" count={sectionCounts.marketing} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">ذكاء التسويق</h2>
        {!marketingIntelligence ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حاليًا
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الجماهير</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(marketingIntelligence.audienceCount)}</div>
                <div className="text-xs text-slate-500 mt-2">من {formatNumber(marketingIntelligence.audienceSegmentsCount)} شرائح</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الفرص</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(marketingIntelligence.opportunitiesCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">التوصيات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(marketingIntelligence.recommendationsCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">التنبيهات / القرارات</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(marketingIntelligence.alertsCount)} / {formatNumber(marketingIntelligence.decisionsCount)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أفضل جمهور</div>
                <div className="text-sm text-slate-100">{marketingIntelligence.bestAudience?.segmentName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  العملاء {formatNumber(marketingIntelligence.bestAudience?.customerCount)} | القيمة {formatNumber(marketingIntelligence.bestAudience?.estimatedValue)} | الثقة {formatNumber(marketingIntelligence.bestAudience?.confidenceScore)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">الشريحة الخاملة</div>
                <div className="text-sm text-slate-100">{marketingIntelligence.dormantSegment?.segmentName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  العملاء {formatNumber(marketingIntelligence.dormantSegment?.customerCount)} | التسرب {formatNumber(marketingIntelligence.dormantSegment?.churnRiskAvg)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">شريحة VIP</div>
                <div className="text-sm text-slate-100">{marketingIntelligence.vipSegment?.segmentName ?? 'غير متوفر'}</div>
                <div className="text-xs text-slate-500 mt-2">
                  العملاء {formatNumber(marketingIntelligence.vipSegment?.customerCount)} | درجة VIP {formatNumber(marketingIntelligence.vipSegment?.vipScoreAvg)}
                </div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">جودة البيانات</div>
                <div className="text-2xl font-bold text-purple-300">{formatNumber(marketingIntelligence.dataQualitySummary.data_quality_score)}</div>
                <div className="text-xs text-slate-500 mt-2">
                  العملاء {formatNumber(marketingIntelligence.dataQualitySummary.customer_count)} | نشط 90 يوم {formatNumber(marketingIntelligence.dataQualitySummary.active_90d)}
                </div>
              </div>
            </div>
            <div className="lg:col-span-3 space-y-2 text-xs text-slate-500">
              {marketingIntelligence.dataQualityWarning && (
                <div className="text-amber-200">{marketingIntelligence.dataQualityWarning}</div>
              )}
              <div>{marketingIntelligence.safetyNote || 'لا يتم إنشاء أو إرسال أي حملة تلقائيًا.'}</div>
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="brain" title="عقل الشركة" count={sectionCounts.brain} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">عقل الشركة</h2>
        {!brain ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الدرجة العامة</div>
                <div className="text-3xl font-bold text-emerald-300">{formatCompanyScore(brain.overallScore)}</div>
                <div className="text-xs text-slate-500 mt-2">{formatArabicLabel(brain.statusLabel)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مخاطر العمليات</div>
                <div className="text-3xl font-bold text-rose-300">{formatNumber(brain.departmentScores.operationsRisk)}</div>
                <div className="text-xs text-slate-500 mt-2">0-100</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">درجة المخزون</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(brain.departmentScores.inventory)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">درجة المبيعات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(brain.departmentScores.sales)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">درجة العملاء</div>
                <div className="text-2xl font-bold text-purple-300">{formatNumber(brain.departmentScores.customer)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الموردون / الموظفون</div>
                <div className="text-sm text-slate-200">الموردون {formatNumber(brain.departmentScores.supplier)}</div>
                <div className="text-sm text-slate-200 mt-1">الموظفون {formatNumber(brain.departmentScores.staff)}</div>
              </div>
            </div>
            <div className="xl:col-span-2 grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم المخاطر</div>
                {brain.risks.length === 0 ? (
                  <div className="text-sm text-slate-400">لا توجد مخاطر نشطة حالياً</div>
                ) : (
                  <div className="space-y-2">
                    {brain.risks.slice(0, 5).map((item) => (
                      <div key={`${item.sourceType}-${item.sourceId ?? item.rank}`} className="border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">{formatArabicLabel(item.module)} | {formatArabicLabel(item.severity)}</div>
                      </div>
                    ))}
                    <ShowAllHint total={brain.risks.length} />
                  </div>
                )}
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم الفرص</div>
                {brain.opportunities.length === 0 ? (
                  <div className="text-sm text-slate-400">لا توجد فرص بارزة حالياً</div>
                ) : (
                  <div className="space-y-2">
                    {brain.opportunities.slice(0, 5).map((item) => (
                      <div key={`${item.sourceType}-${item.sourceId ?? item.rank}`} className="border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">{formatArabicLabel(item.module)} | {formatArabicLabel(item.priority)}</div>
                      </div>
                    ))}
                    <ShowAllHint total={brain.opportunities.length} />
                  </div>
                )}
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">إجراءات ذات أولوية</div>
                {brain.priorityActions.length === 0 ? (
                  <div className="text-sm text-slate-400">المتابعة اليومية للقراءات</div>
                ) : (
                  <div className="space-y-2">
                    {brain.priorityActions.slice(0, 5).map((item) => (
                      <div key={`${item.sourceType}-${item.sourceId ?? item.rank}`} className="border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">{formatArabicLabel(item.module)} | {formatArabicLabel(item.severity)}</div>
                      </div>
                    ))}
                    <ShowAllHint total={brain.priorityActions.length} />
                  </div>
                )}
              </div>
            </div>
            <div className="xl:col-span-3 text-xs text-slate-500">
              للقراءة فقط: هذا القسم لا ينفذ أي إجراء تجاري تلقائياً.
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="alertPriority" title="التنبيهات ذات الأولوية" count={sectionCounts.alertPriority} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">التنبيهات ذات الأولوية</h2>
        {!alertPriority ? (
          <UnavailableLine />
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات نشطة</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(alertPriority.totalActiveAlerts)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مجموعات نشطة</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(alertPriority.activeGroupsCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات مجمعة</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(alertPriority.groupedAlertsCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">ضجيج مخفي</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(alertPriority.hiddenNoiseCount)}</div>
              </div>
            </div>

            <div className="xl:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-sm font-semibold text-slate-200 mb-3">أهم 5 مجموعات</div>
              {alertPriority.topGroups.length === 0 ? (
                <UnavailableLine />
              ) : (
                <div className="space-y-3">
                  {alertPriority.topGroups.slice(0, 5).map((group) => {
                    const isExpanded = expandedAlertGroupId === group.id;
                    const memberNoise = noiseAlerts.filter((alert) => alert.groupId === group.id).slice(0, 5);
                    const actionSummary = summarizeObject(group.recommendedAction);
                    return (
                      <div key={group.id} className="border-b border-slate-800 pb-3 last:border-b-0 last:pb-0">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                          <div>
                            <div className="text-sm font-semibold text-slate-100">{formatArabicLabel(group.title)}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              {formatArabicLabel(group.groupKey)} | {formatArabicLabel(group.module)} | {formatArabicLabel(group.severity)} | الدرجة {formatNumber(group.priorityScore)} | التنبيهات {formatNumber(group.alertCount)}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">{actionSummary}</div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="px-2 py-1 text-xs rounded border border-slate-700 text-slate-200 bg-slate-950 hover:bg-slate-800"
                              onClick={() => setExpandedAlertGroupId(isExpanded ? null : group.id)}
                            >
                              {isExpanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}
                            </button>
                          </div>
                        </div>
                        {isExpanded && (
                          <div className="mt-3 rounded border border-slate-800 bg-slate-950/70 p-3">
                            <div className="text-xs text-slate-400 mb-2">
                              التنبيه المرجعي: {shortId(group.representativeAlertId)}
                            </div>
                            {memberNoise.length === 0 ? (
                              <div className="text-xs text-slate-500">لا توجد تنبيهات مخفية ضمن هذه المجموعة.</div>
                            ) : (
                              <div className="space-y-1">
                                {memberNoise.map((alert) => (
                                  <div key={alert.id} className="text-xs text-slate-300">
                                    {formatArabicLabel(alert.severity)} | {formatArabicLabel(alert.title)}
                                  </div>
                                ))}
                                <ShowAllHint total={noiseAlerts.filter((alert) => alert.groupId === group.id).length} />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-4 text-xs text-slate-500">
                للقراءة فقط: هذا القسم يعرض مجموعات التنبيهات ولا ينفذ أي إجراء تجاري.
              </div>
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="rootCause" title="تحليل الأسباب الجذرية" count={sectionCounts.rootCause} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">تحليل الأسباب الجذرية</h2>
        {!rootCause ? (
          <UnavailableLine />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">أسباب نشطة</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(rootCause.activeCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">أسباب حرجة</div>
                <div className="text-2xl font-bold text-rose-300">{formatNumber(rootCause.criticalCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">أسباب المخزون</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(rootCause.inventoryCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">أسباب الشركة</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(rootCause.companyCount)}</div>
              </div>
              <div className="col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الموردون / المبيعات / الموظفون</div>
                <div className="text-sm text-slate-200">
                  الموردون {formatNumber(rootCause.supplierCount)} | المبيعات {formatNumber(rootCause.salesCount)} | الموظفون {formatNumber(rootCause.staffCount)}
                </div>
              </div>
            </div>
            <div className="lg:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-sm font-semibold text-slate-200 mb-3">أهم الأسباب الجذرية</div>
              {rootCause.topRootCauses.length === 0 ? (
                <div className="text-sm text-slate-400">غير متوفر حالياً</div>
              ) : (
                <div className="space-y-3">
                  {rootCause.topRootCauses.slice(0, 5).map((item) => (
                    <div key={item.id} className="border-b border-slate-800 pb-3 last:border-b-0 last:pb-0">
                      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                        <div>
                          <div className="text-sm font-semibold text-slate-100">{formatArabicLabel(item.title)}</div>
                          <div className="text-xs text-slate-500 mt-1">
                            {formatArabicLabel(item.rootCauseType)} | {formatArabicLabel(item.module)} | {formatArabicLabel(item.severity)} | الثقة {formatNumber(item.confidenceScore)}%
                          </div>
                          <div className="text-xs text-slate-400 mt-2">السبب: {formatArabicLabel(item.primaryCause)}</div>
                          <div className="text-xs text-slate-500 mt-1">الأدلة: {summarizeObject(item.evidence)}</div>
                        </div>
                        <div className="text-xs text-slate-400 lg:text-right lg:max-w-xs">
                          {summarizeObject(item.recommendedAction)}
                        </div>
                      </div>
                    </div>
                  ))}
                  <ShowAllHint total={rootCause.topRootCauses.length} />
                </div>
              )}
              <div className="text-xs text-slate-500 mt-3">
                تحليل للقراءة فقط: يشرح الأسباب ولا ينشئ مشتريات أو حملات أو رسائل واتساب أو حركات مخزون أو تغييرات أسعار.
              </div>
            </div>
          </div>
        )}
        {rootCause?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(rootCause.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="decisions" title="القرارات الاستراتيجية" count={sectionCounts.decisions} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">القرارات الاستراتيجية</h2>
        {!decisions ? (
          <UnavailableLine />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">موصى بها</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(decisions.recommendedCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">إجمالي القرارات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(decisions.totalCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">المخزون</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(decisions.inventoryCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الموردون</div>
                <div className="text-2xl font-bold text-purple-300">{formatNumber(decisions.supplierCount)}</div>
              </div>
              <div className="col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تم تحويلها إلى خطة</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(decisions.convertedToPlanCount)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-sm font-semibold text-slate-200 mb-3">أهم القرارات</div>
              {decisions.topDecisions.length === 0 ? (
                <div className="text-sm text-slate-400">غير متوفر حالياً</div>
              ) : (
                <div className="space-y-3">
                  {decisions.topDecisions.slice(0, 5).map((item: BusinessDecisionDetails) => {
                    const option = item.options.find((row) => row.id === item.recommendedOptionId || row.recommended) ?? item.options[0] ?? null;
                    return (
                      <div key={item.id} className="border-b border-slate-800 pb-3 last:border-b-0 last:pb-0">
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                          <div>
                            <div className="text-sm font-semibold text-slate-100">{formatArabicLabel(item.title)}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              {formatArabicLabel(item.decisionType)} | {formatArabicLabel(item.module)} | الخيارات {formatNumber(item.options.length)}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                              الأثر {formatNumber(item.impactScore)} | المخاطر {formatNumber(item.riskScore)} | الثقة {formatNumber(item.confidenceScore)}%
                            </div>
                            <div className="text-xs text-slate-500 mt-1">
                              الخيار الموصى به: {formatArabicLabel(option?.optionName ?? 'مراجعة فقط')}
                            </div>
                          </div>
                          {canManageAlerts && item.status === 'recommended' && (
                            <button
                              type="button"
                              className="px-2 py-1 text-xs rounded border border-sky-700/60 text-sky-100 bg-sky-950/30 hover:bg-sky-900/40 disabled:opacity-50"
                              onClick={() => convertDecisionMutation.mutate(item.id)}
                              disabled={convertDecisionMutation.isPending}
                            >
                              تحويل إلى خطة
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <ShowAllHint total={decisions.topDecisions.length} />
                </div>
              )}
              <div className="text-xs text-slate-500 mt-3">
                للمراجعة فقط: التحويل ينشئ خطة مساعد فقط ولا ينشئ مسودات أو موافقات أو مشتريات أو حملات أو حركات مخزون أو تغييرات أسعار.
              </div>
            </div>
          </div>
        )}
        {decisions?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(decisions.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="graph" title="خريطة المعرفة" count={sectionCounts.graph} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">خريطة المعرفة</h2>
        {!graph ? (
          <UnavailableLine />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">الكيانات</div>
                <div className="text-2xl font-bold text-slate-100">{formatNumber(graph.entitiesCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">العلاقات</div>
                <div className="text-2xl font-bold text-sky-300">{formatNumber(graph.relationshipsCount)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">مرتبطة</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(graph.graphHealth.connectedEntities)}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">معزولة</div>
                <div className="text-2xl font-bold text-amber-300">{formatNumber(graph.graphHealth.isolatedEntities)}</div>
              </div>
              <div className="col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">صحة الخريطة</div>
                <div className="text-sm text-slate-200">متوسط الروابط لكل كيان: {formatNumber(graph.graphHealth.averageRelationshipsPerEntity)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 grid grid-cols-1 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-sm font-semibold text-slate-200 mb-3">أهم الكيانات المرتبطة</div>
                {graph.topConnectedEntities.length === 0 ? (
                  <div className="text-sm text-slate-400">غير متوفر حالياً</div>
                ) : (
                  <div className="space-y-2">
                    {graph.topConnectedEntities.slice(0, 5).map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-3 border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                        <div>
                          <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                          <div className="text-xs text-slate-500">{formatArabicLabel(item.entityType)} | {formatArabicLabel(item.module)} | {formatArabicLabel(item.riskLevel ?? 'none')}</div>
                        </div>
                        <div className="text-xs text-slate-400 text-right">روابط {formatNumber(item.connectionCount)}</div>
                      </div>
                    ))}
                    <ShowAllHint total={graph.topConnectedEntities.length} />
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                  <div className="text-sm font-semibold text-slate-200 mb-3">أهم سلاسل المخاطر</div>
                  {graph.topRiskChains.length === 0 ? (
                    <div className="text-sm text-slate-400">غير متوفر حالياً</div>
                  ) : (
                    <div className="space-y-2">
                      {graph.topRiskChains.slice(0, 5).map((chain) => (
                        <div key={chain.chainId} className="border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                          <div className="text-sm text-slate-100">{formatArabicLabel(chain.summary)}</div>
                          <div className="text-xs text-slate-500 mt-1">الدرجة {formatNumber(chain.score)} | {formatGraphChainPath(chain)}</div>
                        </div>
                      ))}
                      <ShowAllHint total={graph.topRiskChains.length} />
                    </div>
                  )}
                </div>
                <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                  <div className="text-sm font-semibold text-slate-200 mb-3">أهم سلاسل القرارات</div>
                  {graph.topDecisionChains.length === 0 ? (
                    <div className="text-sm text-slate-400">غير متوفر حالياً</div>
                  ) : (
                    <div className="space-y-2">
                      {graph.topDecisionChains.slice(0, 5).map((chain) => (
                        <div key={chain.chainId} className="border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                          <div className="text-sm text-slate-100">{formatArabicLabel(chain.summary)}</div>
                          <div className="text-xs text-slate-500 mt-1">الدرجة {formatNumber(chain.score)} | {formatGraphChainPath(chain)}</div>
                        </div>
                      ))}
                      <ShowAllHint total={graph.topDecisionChains.length} />
                    </div>
                  )}
                </div>
              </div>
              <div className="text-xs text-slate-500">
                خريطة للقراءة فقط: تربط مخرجات الذكاء الحالية ولا تنشئ مشتريات أو حملات أو رسائل واتساب أو حركات مخزون أو تغييرات أسعار أو موافقات.
              </div>
            </div>
          </div>
        )}
        {graph?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(graph.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="alerts" title="تنبيهات الأعمال" count={sectionCounts.alerts} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">تنبيهات الأعمال</h2>
        {!alerts ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات نشطة</div>
                <div className="text-2xl font-bold text-slate-100">{alerts.activeCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات حرجة</div>
                <div className="text-2xl font-bold text-rose-300">{alerts.criticalCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات مرتفعة</div>
                <div className="text-2xl font-bold text-amber-300">{alerts.highCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">تنبيهات المخزون</div>
                <div className="text-2xl font-bold text-sky-300">{alerts.inventoryCount}</div>
              </div>
              <div className="col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">آخر تنبيه</div>
                <div className="text-sm text-slate-200">{alerts.latestAlertAt ? formatDateTime(alerts.latestAlertAt) : 'غير متوفر حالياً'}</div>
              </div>
            </div>
            <div className="lg:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-sm font-semibold text-slate-200 mb-3">أهم 5 تنبيهات</div>
              {alerts.topAlerts.length === 0 ? (
                <div className="text-sm text-slate-400">لا توجد تنبيهات نشطة حالياً</div>
              ) : (
                <div className="space-y-2">
                  {alerts.topAlerts.slice(0, 5).map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-3 border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                      <div>
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">
                          {formatArabicLabel(item.alertType)} | {formatArabicLabel(item.module)} | {formatArabicLabel(item.severity)}
                        </div>
                      </div>
                    </div>
                  ))}
                  <ShowAllHint total={alerts.topAlerts.length} />
                </div>
              )}
              <div className="text-xs text-slate-500 mt-3">
                مراقبة للقراءة فقط: لا يتم تنفيذ أي إجراء تجاري من هذا القسم.
              </div>
            </div>
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="forecast" title="ذكاء التوقعات" count={sectionCounts.forecast} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">ذكاء التوقعات</h2>
        {!forecast ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-xs text-slate-400 mb-2">منتجات معرضة لنفاد المخزون</div>
              <div className="text-2xl font-bold text-rose-300">{forecast.stockoutLikelyCount}</div>
              <div className="text-xs text-slate-500 mt-2">
                {forecast.topStockout[0]?.productName ?? forecast.topStockout[0]?.productId ?? 'غير متوفر حالياً'}
                {forecast.topStockout[0] ? ` | ${formatPercent(forecast.topStockout[0].stockoutProbability)}` : ''}
              </div>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-xs text-slate-400 mb-2">مخاطر المخزون الراكد</div>
              <div className="text-2xl font-bold text-amber-300">{forecast.deadStockHighCount}</div>
              <div className="text-xs text-slate-500 mt-2">
                {forecast.topDeadStock[0]?.productName ?? forecast.topDeadStock[0]?.productId ?? 'غير متوفر حالياً'}
                {forecast.topDeadStock[0] ? ` | ${formatPercent(forecast.topDeadStock[0].deadStockProbability)}` : ''}
              </div>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-xs text-slate-400 mb-2">مخاطر تسرب العملاء</div>
              <div className="text-2xl font-bold text-sky-300">{forecast.customerChurnHighCount}</div>
              <div className="text-xs text-slate-500 mt-2">
                {forecast.topCustomerChurn[0]?.customerName ?? forecast.topCustomerChurn[0]?.customerId ?? 'غير متوفر حالياً'}
                {forecast.topCustomerChurn[0] ? ` | ${formatPercent(forecast.topCustomerChurn[0].churnRisk)}` : ''}
              </div>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-xs text-slate-400 mb-2">توصية شراء من المورد</div>
              <div className="text-2xl font-bold text-emerald-300">{forecast.supplierRecommendedCount}</div>
              <div className="text-xs text-slate-500 mt-2">
                {forecast.topSuppliers[0]?.supplierName ?? forecast.topSuppliers[0]?.supplierId ?? 'غير متوفر حالياً'}
                {forecast.topSuppliers[0] ? ` | ${formatPercent(forecast.topSuppliers[0].purchaseRecommendationScore)}` : ''}
              </div>
            </div>
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-xs text-slate-400 mb-2">مخاطر الموظفين</div>
              <div className="text-2xl font-bold text-purple-300">{forecast.staffRiskCount}</div>
              <div className="text-xs text-slate-500 mt-2">
                {forecast.topStaffRisk[0]?.staffName ?? forecast.topStaffRisk[0]?.staffId ?? 'غير متوفر حالياً'}
                {forecast.topStaffRisk[0] ? ` | ${formatPercent(forecast.topStaffRisk[0].performanceRisk)}` : ''}
              </div>
            </div>
          </div>
        )}
        {forecast?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(forecast.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="recommendations" title="التوصيات الذكية" count={sectionCounts.recommendations} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">التوصيات الذكية</h2>
        {!recommendation ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">توصيات حرجة</div>
                <div className="text-2xl font-bold text-rose-300">{recommendation.criticalCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">أثر مرتفع</div>
                <div className="text-2xl font-bold text-amber-300">{recommendation.highImpactCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">إلحاح مرتفع</div>
                <div className="text-2xl font-bold text-sky-300">{recommendation.highUrgencyCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">القيمة المقدرة</div>
                <div className="text-2xl font-bold text-emerald-300">{formatNumber(recommendation.estimatedValueTotal)}</div>
              </div>
            </div>
            <div className="lg:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="text-sm font-semibold text-slate-200 mb-3">أهم 5 توصيات</div>
              {recommendation.topRecommendations.length === 0 ? (
                <div className="text-sm text-slate-400">لا توجد توصيات نشطة حالياً</div>
              ) : (
                <div className="space-y-2">
                  {recommendation.topRecommendations.slice(0, 5).map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-3 border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                      <div>
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">{formatArabicLabel(item.recommendationType)} | {formatArabicLabel(item.module)}</div>
                      </div>
                      <div className="text-right text-xs text-slate-400">
                        <div>{formatArabicLabel(item.priority)}</div>
                        <div>الإلحاح {formatNumber(item.urgencyScore)} / الأثر {formatNumber(item.impactScore)}</div>
                      </div>
                    </div>
                  ))}
                  <ShowAllHint total={recommendation.topRecommendations.length} />
                </div>
              )}
              <div className="text-xs text-slate-500 mt-3">للقراءة فقط: لا يتم تنفيذ أي إجراء من هذا القسم.</div>
            </div>
          </div>
        )}
        {recommendation?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(recommendation.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="anomalies" title="الحالات غير الطبيعية" count={sectionCounts.anomalies} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">الحالات غير الطبيعية</h2>
        {!anomaly ? (
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
            غير متوفر حالياً
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-1 grid grid-cols-2 gap-4">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">حالات نشطة</div>
                <div className="text-2xl font-bold text-slate-100">{anomaly.activeCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">حالات حرجة</div>
                <div className="text-2xl font-bold text-rose-300">{anomaly.criticalCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">حالات مرتفعة</div>
                <div className="text-2xl font-bold text-amber-300">{anomaly.highCount}</div>
              </div>
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
                <div className="text-xs text-slate-400 mb-2">حالات جديدة</div>
                <div className="text-2xl font-bold text-sky-300">{anomaly.newCount}</div>
              </div>
            </div>
            <div className="lg:col-span-2 p-4 bg-slate-900 border border-slate-700 rounded-lg">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="text-sm font-semibold text-slate-200">أهم 5 حالات</div>
                <div className="text-xs text-slate-500">
                  آخر رصد: {anomaly.latestDetectedAt ? formatDateTime(anomaly.latestDetectedAt) : 'غير متوفر حالياً'}
                </div>
              </div>
              {anomaly.topAnomalies.length === 0 ? (
                <div className="text-sm text-slate-400">لا توجد حالات غير طبيعية نشطة حالياً</div>
              ) : (
                <div className="space-y-2">
                  {anomaly.topAnomalies.slice(0, 5).map((item) => (
                    <div key={item.id} className="flex items-start justify-between gap-3 border-b border-slate-800 pb-2 last:border-b-0 last:pb-0">
                      <div>
                        <div className="text-sm text-slate-100">{formatArabicLabel(item.title)}</div>
                        <div className="text-xs text-slate-500">{formatArabicLabel(item.anomalyType)} | {formatArabicLabel(item.module)}</div>
                      </div>
                      <div className="text-right text-xs text-slate-400">
                        <div>{formatArabicLabel(item.severity)}</div>
                        <div>ثقة {formatNumber(item.confidenceScore)}%</div>
                      </div>
                    </div>
                  ))}
                  <ShowAllHint total={anomaly.topAnomalies.length} />
                </div>
              )}
              <div className="text-xs text-slate-500 mt-3">للقراءة فقط: لا يتم تنفيذ أي إجراء من هذا القسم.</div>
            </div>
          </div>
        )}
        {anomaly?.updatedAt && (
          <div className="text-xs text-slate-500 mt-2">آخر تحديث: {formatDateTime(anomaly.updatedAt)}</div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="timeline" title="الجدول الزمني" count={sectionCounts.timeline} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-slate-100">📈 الجدول الزمني الموحد</h2>
          <div className="flex gap-2 flex-wrap">
            {TIMELINE_FILTERS.map((filter) => (
              <button
                key={filter}
                onClick={() => setTimelineFilter(filter)}
                className={`px-3 py-1 rounded text-sm transition-colors ${
                  timelineFilter === filter
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {filterLabels[filter]}
              </button>
            ))}
          </div>
        </div>

        {timelineLoading ? (
          <div className="text-sm text-slate-400">جاري التحميل...</div>
        ) : timeline.length === 0 ? (
          <UnavailableLine />
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {timeline.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="p-3 bg-slate-900 border border-slate-700 rounded hover:border-slate-500 transition-colors cursor-pointer"
                onClick={() => {
                  if (item.type === 'handoff') {
                    navigate(`/handoffs?id=${item.id}`);
                  }
                }}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-start gap-3 flex-1">
                    <span className="text-xl">{typeIcons[item.type] || '📄'}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-200 truncate">{formatArabicLabel(item.title)}</div>
                      <div className="text-xs text-slate-500 mt-1">{formatDateTime(item.createdAt)}</div>
                      <div className="flex gap-2 mt-2">
                        <span
                          className={`text-xs px-2 py-1 rounded border ${getStatusBadgeClass(item.status)}`}
                        >
                          {statusLabels[item.status] || formatArabicLabel(item.status)}
                        </span>
                        <span
                          className={`text-xs px-2 py-1 rounded border ${getRiskBadgeClass(item.riskLevel)}`}
                        >
                          {item.riskLevel === 'high' ? '🔴' : item.riskLevel === 'medium' ? '🟡' : '🟢'}{' '}
                          {formatArabicLabel(item.riskLevel)}
                        </span>
                        <span className="text-xs px-2 py-1 rounded border border-slate-600 bg-slate-950 text-slate-400">
                          {formatArabicLabel(item.module)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            <ShowAllHint total={timeline.length} />
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="activity" title="نشاط المساعد" count={sectionCounts.activity} expandedSections={expandedSections} onToggle={toggleSection}>
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">📡 نشاط المساعد</h2>
        {feedLoading ? (
          <div className="text-sm text-slate-400">جاري التحميل...</div>
        ) : feed.length === 0 ? (
          <UnavailableLine />
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto bg-slate-900 border border-slate-700 rounded p-4">
            {feed.slice(0, 5).map((event) => (
              <div key={event.id} className="text-xs text-slate-300 border-b border-slate-700 pb-2 last:border-b-0">
                <div className="font-semibold text-slate-200">{formatArabicLabel(event.eventType)}</div>
                <div className="text-slate-500">{formatDateTime(event.createdAt)}</div>
                <div className="text-slate-400 mt-1">
                  {formatArabicLabel(event.contextType)}: {shortId(event.contextId)}
                </div>
              </div>
            ))}
            <ShowAllHint total={feed.length} />
          </div>
        )}
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="review" title="اختصارات المراجعة" count={sectionCounts.review} expandedSections={expandedSections} onToggle={toggleSection}>
      {summary && (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-100 mb-4">⚠️ مركز المخاطر</h2>
          <div className="grid grid-cols-3 gap-4">
            <div className="p-4 bg-rose-950/30 border border-rose-700/50 rounded-lg">
              <div className="text-sm text-rose-400 mb-2">مخاطر عالية</div>
              <div className="text-3xl font-bold text-rose-300">{summary.risk.high}</div>
            </div>
            <div className="p-4 bg-amber-950/30 border border-amber-700/50 rounded-lg">
              <div className="text-sm text-amber-400 mb-2">مخاطر متوسطة</div>
              <div className="text-3xl font-bold text-amber-300">{summary.risk.medium}</div>
            </div>
            <div className="p-4 bg-emerald-950/30 border border-emerald-700/50 rounded-lg">
              <div className="text-sm text-emerald-400 mb-2">مخاطر منخفضة</div>
              <div className="text-3xl font-bold text-emerald-300">{summary.risk.low}</div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Review Panel */}
      <div className="mb-6">
        <h2 className="text-lg font-bold text-slate-100 mb-4">🔍 لوحة المراجعة السريعة</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
            <div className="text-sm font-semibold text-slate-300 mb-2">تسليمات الشراء</div>
            <button
              onClick={() => navigate('/handoffs?type=purchase_order_review')}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm"
            >
              فتح مركز المراجعة
            </button>
          </div>
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
            <div className="text-sm font-semibold text-slate-300 mb-2">تسليمات التسويق</div>
            <button
              onClick={() => navigate('/handoffs?type=marketing_campaign_review')}
              className="px-3 py-1 bg-pink-600 hover:bg-pink-700 text-white rounded text-sm"
            >
              فتح مركز المراجعة
            </button>
          </div>
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
            <div className="text-sm font-semibold text-slate-300 mb-2">تسليمات المخزون</div>
            <button
              onClick={() => navigate('/handoffs?type=inventory_transfer_review')}
              className="px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded text-sm"
            >
              فتح مركز المراجعة
            </button>
          </div>
          <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg">
            <div className="text-sm font-semibold text-slate-300 mb-2">تسليمات الأسعار</div>
            <button
              onClick={() => navigate('/handoffs?type=product_price_review')}
              className="px-3 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded text-sm"
            >
              فتح مركز المراجعة
            </button>
          </div>
        </div>
      </div>

      </CollapsibleSection>

      <CollapsibleSection sectionId="telegram" title="نشاط تيليجرام" count={sectionCounts.telegram} expandedSections={expandedSections} onToggle={toggleSection}>
      {!telegram ? (
        <UnavailableLine />
      ) : (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-100 mb-4">💬 نشاط تيليجرام</h2>
          {!telegram.lastCommands || telegram.lastCommands.length === 0 ? (
            <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
              غير متوفر حالياً
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="text-sm text-slate-400 mb-2">آخر أوامر</div>
                <div className="space-y-1 bg-slate-950 border border-slate-700 rounded p-3">
                  {telegram.lastCommands.slice(0, 5).map((cmd, idx) => (
                    <div key={idx} className="text-xs text-slate-300">
                      /{cmd.command} - {formatDateTime(cmd.timestamp)}
                    </div>
                  ))}
                  <ShowAllHint total={telegram.lastCommands.length} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      </CollapsibleSection>

      <CollapsibleSection sectionId="developer" title="مركز المطورين" count={sectionCounts.developer} expandedSections={expandedSections} onToggle={toggleSection}>
      {!dev ? (
        <UnavailableLine />
      ) : (
        <div className="mb-6">
          <h2 className="text-lg font-bold text-slate-100 mb-4">👨‍💻 مركز المطورين</h2>
          <div className="grid grid-cols-1 gap-4">
            {dev.plans && dev.plans.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-slate-300 mb-2">خطط المطورين ({dev.plans.length})</div>
                <div className="space-y-1 bg-slate-950 border border-slate-700 rounded p-3 max-h-32 overflow-y-auto">
                  {dev.plans.slice(0, 5).map((p) => (
                    <div key={p.id} className="text-xs text-slate-300">
                      {formatArabicLabel(p.title)} - {formatDateTime(p.createdAt)}
                    </div>
                  ))}
                  <ShowAllHint total={dev.plans.length} />
                </div>
              </div>
            )}

            {dev.drafts && dev.drafts.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-slate-300 mb-2">مسودات المطورين ({dev.drafts.length})</div>
                <div className="space-y-1 bg-slate-950 border border-slate-700 rounded p-3 max-h-32 overflow-y-auto">
                  {dev.drafts.slice(0, 5).map((d) => (
                    <div key={d.id} className="text-xs text-slate-300">
                      {formatArabicLabel(d.title)} - {formatDateTime(d.createdAt)}
                    </div>
                  ))}
                  <ShowAllHint total={dev.drafts.length} />
                </div>
              </div>
            )}

            {dev.exportedPrompts && dev.exportedPrompts.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-slate-300 mb-2">
                  موجهات مُصدَّرة ({dev.exportedPrompts.length})
                </div>
                <div className="space-y-1 bg-slate-950 border border-slate-700 rounded p-3 max-h-32 overflow-y-auto">
                  {dev.exportedPrompts.slice(0, 5).map((p) => (
                    <div key={p.draftId} className="text-xs text-slate-300">
                      {p.draftId.slice(0, 8)} - {formatDateTime(p.createdAt)}
                    </div>
                  ))}
                  <ShowAllHint total={dev.exportedPrompts.length} />
                </div>
              </div>
            )}

            {(!dev.plans || dev.plans.length === 0) && (!dev.drafts || dev.drafts.length === 0) && (!dev.exportedPrompts || dev.exportedPrompts.length === 0) && (
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-lg text-slate-400 text-center">
                لا توجد أنشطة مطورين حالياً
              </div>
            )}
          </div>
        </div>
      )}

      </CollapsibleSection>
      </InsightsDock>

      {/* Disclaimer */}
      <div className="mt-8 p-4 bg-slate-900/50 border border-slate-700 rounded text-xs text-slate-400">
        <strong>ملاحظة مهمة:</strong> مركز القيادة للقراءة فقط. جميع الإجراءات البيئية (الشراء، التسويق، إلخ) معطّلة.
        يتم تنفيذ جميع العمليات يدويًا فقط من خلال مراكز المراجعة المختصة.
      </div>
      </div>
    </ModuleShell>
  );
}


