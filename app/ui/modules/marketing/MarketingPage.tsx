import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import type {
  CustomerIntelligenceProfile,
  MarketingCouponGoal,
  MarketingCouponRecommendation,
  MarketingPersistedCoupon,
  MarketingGrowthOverview
} from '@shared/types/marketing';
import type { HandoffReviewContext, WhatsAppStatus } from '@shared/types/ipc';
import { useAuth } from '@ui/auth/AuthContext';
import { HandoffReviewContextPanel } from '@ui/components/handoffs/HandoffReviewContextPanel';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDate, formatDateTime, formatMoney } from '../common/ModuleShell';
import { ProductMediaPreview } from '../products/shared';

type SegmentBuilder = {
  customerType: string;
  tag: string;
  minBalance: string;
  minPoints: string;
  onlyPositiveBalance: boolean;
  productNames: string[];
};

type CampaignRow = {
  id: string;
  name: string;
  status: 'draft' | 'queued' | 'sending' | 'completed' | 'failed' | 'cancelled' | 'ready' | string;
  templateName?: string;
  logsCount?: number;
  queuedCount?: number;
  sentCount?: number;
  failedCount?: number;
};

type TemplateRow = {
  id: string;
  code?: string;
  name: string;
  bodyText?: string;
};

type AudienceEstimate = {
  audienceCount: number;
  sample: Array<{
    id: string;
    name: string;
    balance: number;
    loyaltyPoints: number;
    whatsapp: string;
  }>;
};

type MarketingMessageType =
  | 'coupon_offer'
  | 'winback'
  | 'upsell'
  | 'reengagement'
  | 'reminder'
  | 'inventory_alert'
  | 'thank_you'
  | 'follow_up';

type GeneratedMarketingMessage = {
  customerId: string;
  campaignId?: string | null;
  messageType: MarketingMessageType;
  tone: string;
  headline: string;
  body: string;
  text: string;
  summary: string;
  suggestedAction: string;
  reasonInternal: string;
  confidence: number;
  couponCode?: string | null;
  couponRecommendation?: MarketingCouponRecommendation | MarketingPersistedCoupon | null;
  variables: Record<string, string | number | null>;
};

type CampaignExecutionSummary = {
  campaignId: string;
  campaignStatus?: string;
  audienceCount?: number;
  generatedCount?: number;
  queuedCount?: number;
  failedCount?: number;
  dedupedCount?: number;
  warning?: string | null;
  errors?: string[];
  failureReasons?: Array<{ customerId?: string; customerName?: string; reason: string; count?: number }>;
  sampleMessages?: Array<{ text: string; couponCode?: string | null }>;
};

type MarketingSection = 'overview' | 'customers' | 'coupons' | 'campaigns' | 'audience' | 'performance';
type CampaignWizardStep = 1 | 2 | 3 | 4 | 5 | 6;

const emptyBuilder: SegmentBuilder = {
  customerType: '',
  tag: '',
  minBalance: '0',
  minPoints: '0',
  onlyPositiveBalance: false,
  productNames: []
};

const sectionTabs: Array<{ id: MarketingSection; label: string; hint: string }> = [
  { id: 'overview', label: 'نظرة عامة', hint: 'أفضل إجراء اليوم' },
  { id: 'customers', label: 'العملاء الذكيون', hint: 'من نتابع الآن؟' },
  { id: 'coupons', label: 'معمل الكوبونات', hint: 'هل الخصم آمن؟' },
  { id: 'campaigns', label: 'بناء الحملات', hint: 'ابنِ الحملة خطوة بخطوة' },
  { id: 'audience', label: 'الجمهور', hint: 'من سنستهدف؟' },
  { id: 'performance', label: 'الأداء', hint: 'ماذا حدث في الحملات؟' }
];

const wizardSteps: Array<{ step: CampaignWizardStep; title: string; hint: string }> = [
  { step: 1, title: 'هدف الحملة', hint: 'ما النتيجة المطلوبة؟' },
  { step: 2, title: 'الجمهور', hint: 'من الأنسب للاستهداف؟' },
  { step: 3, title: 'العرض', hint: 'هل الخصم آمن ومفيد؟' },
  { step: 4, title: 'الرسالة', hint: 'كيف سنخاطب العميل؟' },
  { step: 5, title: 'التوقعات', hint: 'ماذا نتوقع قبل التنفيذ؟' },
  { step: 6, title: 'التأكيد', hint: 'مراجعة أخيرة قبل الإنشاء' }
];

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function normalizeCampaignPayload(data: any): { campaigns: CampaignRow[]; templates: TemplateRow[] } {
  return {
    campaigns: Array.isArray(data?.campaigns) ? data.campaigns : [],
    templates: Array.isArray(data?.templates) ? data.templates : []
  };
}

function confidenceBadgeClass(level?: string) {
  if (level === 'high') return 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100';
  if (level === 'medium') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
}

function severityBadgeClass(level?: string) {
  if (level === 'high' || level === 'critical') return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
  if (level === 'medium' || level === 'warning') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  return 'border-cyan-500/30 bg-cyan-950/30 text-cyan-100';
}

function engagementBadgeClass(status?: string) {
  if (status === 'active') return 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100';
  if (status === 'warming') return 'border-cyan-500/30 bg-cyan-950/30 text-cyan-100';
  if (status === 'at_risk') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  if (status === 'inactive') return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
  return 'border-slate-700 bg-slate-900 text-slate-200';
}

function eligibilityBadgeClass(status?: string) {
  if (status === 'eligible') return 'border-emerald-500/30 bg-emerald-950/30 text-emerald-100';
  if (status === 'limited') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
}

function formatConfidenceLabel(level?: string) {
  if (level === 'high') return 'ثقة عالية';
  if (level === 'medium') return 'ثقة متوسطة';
  return 'ثقة منخفضة';
}

function formatEngagement(status?: string) {
  if (status === 'active') return 'نشط';
  if (status === 'warming') return 'دافئ';
  if (status === 'at_risk') return 'معرض للانقطاع';
  if (status === 'inactive') return 'غير نشط';
  return 'جديد';
}

function formatRisk(level?: string) {
  if (level === 'critical') return 'خطر حرج';
  if (level === 'high') return 'خطر مرتفع';
  if (level === 'medium') return 'خطر متوسط';
  return 'خطر منخفض';
}

function formatRiskLevel(level?: string) {
  if (level === 'high') return 'مرتفعة';
  if (level === 'medium') return 'متوسطة';
  return 'منخفضة';
}

function formatEligibility(status?: string) {
  if (status === 'eligible') return 'قابل للاستهداف';
  if (status === 'limited') return 'يحتاج حذرًا';
  return 'موقوف';
}

function formatCouponType(type?: string) {
  if (type === 'winback_coupon') return 'كوبون استرجاع عميل';
  if (type === 'basket_expansion_coupon') return 'كوبون زيادة السلة';
  if (type === 'inventory_flush_coupon') return 'كوبون تصريف مخزون';
  if (type === 'premium_upgrade_coupon') return 'كوبون ترقية عميل';
  if (type === 'time_limited_coupon') return 'كوبون محدود الوقت';
  return 'كوبون آمن على الهامش';
}

function formatOpportunityType(type?: string) {
  if (type === 'winback') return 'استرجاع عميل';
  if (type === 'basket_growth') return 'زيادة السلة';
  if (type === 'inventory_flush') return 'تصريف مخزون';
  if (type === 'upsell') return 'ترقية ذكية';
  if (type === 'cross_sell') return 'بيع تكميلي';
  return 'حماية الهامش';
}

function formatDataQualityLabel(label?: string) {
  if (label === 'strong') return 'قوية';
  if (label === 'fair') return 'متوسطة';
  return 'ضعيفة';
}

function formatCampaignStatus(status?: string) {
  if (status === 'draft') return 'مسودة';
  if (status === 'queued') return 'في طابور واتساب';
  if (status === 'sending') return 'جارٍ التجهيز';
  if (status === 'ready') return 'جاهزة';
  if (status === 'completed') return 'مكتملة';
  if (status === 'failed') return 'فشلت';
  if (status === 'cancelled') return 'ملغاة';
  return status || 'غير معروفة';
}

function formatCouponStatus(status?: string) {
  if (status === 'draft') return 'مسودة';
  if (status === 'suggested') return 'مقترح';
  if (status === 'active') return 'مفعّل';
  if (status === 'used') return 'مستخدم';
  if (status === 'expired') return 'منتهي';
  if (status === 'cancelled') return 'ملغي';
  return status || 'غير معروفة';
}

function formatCustomerSegment(segment?: string) {
  if (segment === 'champion') return 'عميل قوي';
  if (segment === 'loyal') return 'عميل مخلص';
  if (segment === 'potential') return 'عميل واعد';
  if (segment === 'new') return 'عميل جديد';
  if (segment === 'at_risk') return 'معرض للانقطاع';
  return 'منقطع';
}

function formatGoalLabel(goal: MarketingCouponGoal) {
  if (goal === 'winback') return 'استرجاع عملاء';
  if (goal === 'basket_expansion') return 'زيادة السلة';
  if (goal === 'inventory_flush') return 'تصريف مخزون';
  if (goal === 'premium_upgrade') return 'عملاء مميزون';
  if (goal === 'time_limited') return 'عرض موسمي';
  return 'حماية الهامش';
}

function getGoalDescription(goal: MarketingCouponGoal) {
  if (goal === 'winback') return 'نستهدف عملاء انخفض نشاطهم لكن لديهم فرصة عودة جيدة.';
  if (goal === 'basket_expansion') return 'نحاول رفع قيمة السلة الحالية بعرض خفيف وآمن.';
  if (goal === 'inventory_flush') return 'نحرك مخزونًا بطيئًا دون فتح خصم يضر الربحية.';
  if (goal === 'premium_upgrade') return 'نوجه عرضًا أعلى قيمة لعميل يمكنه تحمل ترقية ذكية.';
  if (goal === 'time_limited') return 'نصنع دافعًا زمنيًا لاتخاذ قرار أسرع.';
  return 'نحافظ على الربحية قبل أي توسع في الخصم.';
}

function messageTypeFromGoal(goal: MarketingCouponGoal): MarketingMessageType {
  if (goal === 'winback') return 'winback';
  if (goal === 'premium_upgrade') return 'upsell';
  if (goal === 'inventory_flush') return 'inventory_alert';
  if (goal === 'basket_expansion') return 'reengagement';
  return 'coupon_offer';
}

function formatExecutionSummary(result: CampaignExecutionSummary) {
  const reason = result.warning || result.failureReasons?.[0]?.reason || result.errors?.[0] || '';
  return [
    `العملاء: ${result.audienceCount ?? 0}`,
    `دخل الطابور: ${result.queuedCount ?? 0}`,
    `فشل: ${result.failedCount ?? 0}`,
    reason ? `السبب: ${reason}` : ''
  ].filter(Boolean).join(' | ');
}

function audienceReasonFromBuilder(builder: SegmentBuilder) {
  const reasons: string[] = [];
  if (builder.customerType) reasons.push(`نوع العميل: ${builder.customerType}`);
  if (builder.tag.trim()) reasons.push(`وسم الجمهور: ${builder.tag.trim()}`);
  if (Number(builder.minBalance || 0) > 0) reasons.push(`رصيد لا يقل عن ${builder.minBalance}`);
  if (Number(builder.minPoints || 0) > 0) reasons.push(`نقاط لا تقل عن ${builder.minPoints}`);
  if (builder.onlyPositiveBalance) reasons.push('أصحاب رصيد موجب فقط');
  if (builder.productNames.length) reasons.push(`اهتمام بمنتجات: ${builder.productNames.slice(0, 2).join('، ')}`);
  return reasons.length ? reasons.join(' • ') : 'جمهور عام من العملاء الحاليين دون شروط إضافية.';
}

function priorityLabel(priority: 'high' | 'medium' | 'low') {
  if (priority === 'high') return 'أولوية عالية';
  if (priority === 'medium') return 'أولوية متوسطة';
  return 'أولوية منخفضة';
}

function priorityBadgeClass(priority: 'high' | 'medium' | 'low') {
  if (priority === 'high') return 'border-rose-500/30 bg-rose-950/30 text-rose-100';
  if (priority === 'medium') return 'border-amber-500/30 bg-amber-950/30 text-amber-100';
  return 'border-cyan-500/30 bg-cyan-950/30 text-cyan-100';
}

function customerTypeLabel(value: string) {
  if (value === 'vip') return 'عملاء مميزون';
  if (value === 'wholesale') return 'عملاء جملة';
  if (value === 'retail') return 'عملاء قطاعي';
  return 'كل الأنواع';
}

function pickCouponCandidate(profiles: CustomerIntelligenceProfile[], goal: MarketingCouponGoal) {
  if (!profiles.length) return '';
  if (goal === 'winback') {
    return (
      profiles.find((item) => item.memory.inactivityRisk.level === 'critical' || item.memory.inactivityRisk.level === 'high')
        ?.customerId ?? profiles[0].customerId
    );
  }
  if (goal === 'premium_upgrade') {
    return (
      profiles.find((item) => item.behavioralScore.segment === 'champion' || item.behavioralScore.segment === 'loyal')
        ?.customerId ?? profiles[0].customerId
    );
  }
  if (goal === 'basket_expansion' || goal === 'margin_safe') {
    return (
      profiles.find((item) => item.memory.marketingEligibility.status === 'eligible' && item.memory.averageOrderValue > 0)
        ?.customerId ?? profiles[0].customerId
    );
  }
  return profiles[0].customerId;
}

function SectionShell({
  title,
  subtitle,
  actions,
  children,
  variant = 'default'
}: {
  title: string;
  subtitle: string;
  actions?: JSX.Element | null;
  children: JSX.Element;
  variant?: 'default' | 'hero' | 'minimal';
}) {
  // hero: Strong visual hierarchy with subtle background
  // default: Light border, minimal styling
  // minimal: Just spacing, no borders
  const variantClasses = {
    hero: 'rounded-[28px] border border-emerald-800/20 bg-gradient-to-b from-emerald-950/5 to-transparent backdrop-blur-sm p-8',
    default: 'rounded-[20px] border-b border-slate-800/30 bg-transparent p-6 pt-7',
    minimal: 'rounded-[20px] p-6 space-y-4'
  };

  return (
    <section className={variantClasses[variant]}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h3 className="text-2xl font-bold text-white">{title}</h3>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </div>
        {actions}
      </div>
      <div className={variant === 'minimal' ? '' : 'mt-6'}>{children}</div>
    </section>
  );
}

function EmptyState({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: JSX.Element | null;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center">
      <div className="text-sm font-semibold text-slate-200">{title}</div>
      <div className="mt-2 text-sm text-slate-500">{description}</div>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function QueuePreviewDrawer({
  campaign,
  onClose,
  onOpenWhatsAppCenter
}: {
  campaign: CampaignRow;
  onClose: () => void;
  onOpenWhatsAppCenter: () => void;
}) {
  const targetedCount = Number(campaign.queuedCount ?? 0) + Number(campaign.sentCount ?? 0) + Number(campaign.failedCount ?? 0);
  return (
    <div className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm">
      <div className="absolute inset-y-0 left-0 w-full max-w-[34rem] overflow-y-auto border-r border-slate-800 bg-slate-950 p-5 shadow-2xl" dir="rtl">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="text-xs tracking-[0.18em] text-emerald-300/80">معاينة الإرسال</div>
            <h3 className="text-2xl font-bold text-white">{campaign.name}</h3>
            <div className="text-sm text-slate-400">نراجع الطابور قبل الانتقال إلى مركز واتساب.</div>
          </div>
          <button onClick={onClose} className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300">
            إغلاق
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">الحالة</div>
            <div className="mt-1 font-bold text-white">{formatCampaignStatus(campaign.status)}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">القالب</div>
            <div className="mt-1 font-bold text-white">{campaign.templateName || 'غير محدد'}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">عدد المستهدفين التقريبي</div>
            <div className="mt-1 font-bold text-white">{targetedCount || 'غير متاح بعد'}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">تم الإرسال</div>
            <div className="mt-1 font-bold text-emerald-300">{Number(campaign.sentCount ?? 0)}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">فشل</div>
            <div className="mt-1 font-bold text-rose-300">{Number(campaign.failedCount ?? 0)}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-xs text-slate-500">دخل الطابور</div>
            <div className="mt-1 font-bold text-emerald-300">{Number(campaign.queuedCount ?? 0)}</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 md:col-span-2">
            <div className="text-xs text-slate-500">سبب الفشل</div>
            <div className="mt-1 font-bold text-white">{Number(campaign.failedCount ?? 0) ? 'راجع مركز واتساب لمعرفة آخر خطأ مسجل.' : 'لا توجد أسباب فشل مسجلة.'}</div>
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-300">
          هذه المعاينة تساعدك على فهم حالة الطابور أولًا، ثم الانتقال إلى مركز واتساب لمراجعة التنفيذ الفعلي ومتابعة الرسائل.
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button onClick={onOpenWhatsAppCenter} className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white">
            فتح مركز واتساب
          </button>
        </div>
      </div>
    </div>
  );
}

function CustomerDrawer({
  profile,
  coupon,
  loading,
  onClose
}: {
  profile?: CustomerIntelligenceProfile | null;
  coupon?: MarketingCouponRecommendation | null;
  loading: boolean;
  onClose: () => void;
}) {
  const warnings = profile?.memory.dataQuality.warnings ?? [];

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-sm">
      <div className="absolute inset-y-0 left-0 w-full max-w-[44rem] overflow-y-auto border-r border-slate-800 bg-slate-950 p-5 shadow-2xl" dir="rtl">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="text-xs tracking-[0.2em] text-emerald-300/80">ملف العميل</div>
            <h3 className="text-2xl font-bold text-white">{profile?.memory.name || 'تفاصيل العميل'}</h3>
            {profile ? (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className={`rounded-full border px-2.5 py-1 ${confidenceBadgeClass(profile.memory.confidenceLevel)}`}>
                  {formatConfidenceLabel(profile.memory.confidenceLevel)} {Math.round(profile.memory.confidenceScore)}%
                </span>
                <span className={`rounded-full border px-2.5 py-1 ${engagementBadgeClass(profile.memory.engagementStatus)}`}>
                  {formatEngagement(profile.memory.engagementStatus)}
                </span>
                <span className={`rounded-full border px-2.5 py-1 ${eligibilityBadgeClass(profile.memory.marketingEligibility.status)}`}>
                  {formatEligibility(profile.memory.marketingEligibility.status)}
                </span>
              </div>
            ) : null}
          </div>
          <button onClick={onClose} className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300">
            إغلاق
          </button>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">جارٍ تحميل تفاصيل العميل...</div>
        ) : null}

        {!loading && !profile ? (
          <EmptyState title="تعذر تحميل ملف العميل" description="حاول إعادة فتح العميل أو تحديث البيانات." />
        ) : null}

        {profile ? (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="text-xs text-slate-500">قيمة العميل</div>
                <div className="mt-1 text-xl font-bold text-emerald-300">{formatMoney(profile.behavioralScore.lifetimeValue)}</div>
                <div className="mt-2 text-sm text-slate-400">مساهمة ربحية: {formatMoney(profile.behavioralScore.profitContribution)}</div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="text-xs text-slate-500">خطر الانقطاع</div>
                <div className="mt-1 text-xl font-bold text-white">{formatRisk(profile.memory.inactivityRisk.level)}</div>
                <div className="mt-2 text-sm text-slate-400">{profile.memory.inactivityRisk.reason}</div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="text-xs text-slate-500">آخر شراء</div>
                <div className="mt-1 font-bold text-white">{formatDateTime(profile.memory.lastPurchaseAt)}</div>
                <div className="mt-2 text-sm text-slate-400">أول شراء: {formatDateTime(profile.memory.firstPurchaseAt)}</div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="text-xs text-slate-500">حساسية الخصم</div>
                <div className="mt-1 font-bold text-white">{profile.memory.discountSensitivity}</div>
                <div className="mt-2 text-sm text-slate-400">سلوك المرتجعات: {profile.memory.refundBehavior}</div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <h4 className="font-bold text-white">المنتجات المفضلة</h4>
              <div className="mt-3 flex flex-wrap gap-2">
                {profile.memory.favoriteProducts.length ? profile.memory.favoriteProducts.slice(0, 5).map((item) => (
                  <span key={item.id} className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-200">
                    {item.name}
                  </span>
                )) : <span className="text-sm text-slate-500">لا توجد منتجات مفضلة واضحة بعد.</span>}
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-800/40 bg-emerald-950/10 p-4">
              <h4 className="font-bold text-emerald-200">أفضل خطوة مقترحة</h4>
              <div className="mt-2 text-base font-semibold text-white">{profile.nextBestAction}</div>
              <div className="mt-2 text-sm text-slate-300">{profile.insights[0]?.reason ?? profile.memory.recommendedAction.reason}</div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <h4 className="font-bold text-white">أفضل كوبون مناسب</h4>
              {coupon ? (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-white">{formatCouponType(coupon.couponType)}</div>
                    <div className="flex gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-xs ${confidenceBadgeClass(coupon.confidenceLevel)}`}>
                        {Math.round(coupon.confidenceScore)}%
                      </span>
                      <span className={`rounded-full border px-2.5 py-1 text-xs ${severityBadgeClass(coupon.safetyLevel)}`}>
                        {coupon.safetyLevel === 'safe' ? 'آمن' : coupon.safetyLevel === 'moderate' ? 'متوسط' : 'خطر'}
                      </span>
                    </div>
                  </div>
                  <div className="text-sm text-slate-300">{coupon.reason}</div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">
                      <div className="text-xs text-slate-500">أمان الخصم</div>
                      <div className="mt-1">{coupon.marginSafety}</div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">
                      <div className="text-xs text-slate-500">رسالة مناسبة</div>
                      <div className="mt-1">{coupon.recommendedMessage}</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3 text-sm text-slate-500">لا توجد توصية كوبون كافية لهذا العميل حاليًا.</div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <h4 className="font-bold text-white">الرؤى التفسيرية</h4>
              <div className="mt-3 space-y-3">
                {profile.insights.length ? profile.insights.slice(0, 3).map((insight) => (
                  <div key={insight.title} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-white">{insight.title}</div>
                      <span className={`rounded-full border px-2.5 py-1 text-xs ${severityBadgeClass(insight.severity)}`}>
                        {insight.severity === 'critical' ? 'مهم جدًا' : insight.severity === 'warning' ? 'يحتاج متابعة' : 'معلومة'}
                      </span>
                    </div>
                    <div className="mt-2 text-sm text-slate-300">{insight.description}</div>
                    <div className="mt-2 text-xs text-slate-400">الإجراء المقترح: {insight.recommendedAction}</div>
                  </div>
                )) : <div className="text-sm text-slate-500">لا توجد رؤى كافية حاليًا.</div>}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <h4 className="font-bold text-white">تحذيرات جودة البيانات</h4>
              <div className="mt-3 space-y-2">
                {warnings.length ? warnings.map((warning) => (
                  <div key={warning.code} className={`rounded-xl border p-3 text-sm ${severityBadgeClass(warning.severity)}`}>
                    {warning.message}
                  </div>
                )) : <div className="text-sm text-slate-500">لا توجد تحذيرات حرجة لهذا العميل.</div>}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function MarketingPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const routeHandoffReviewContext = (location.state as { handoffReviewContext?: HandoffReviewContext } | null)?.handoffReviewContext ?? null;
  const [dismissedHandoffId, setDismissedHandoffId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<MarketingSection>('overview');
  const [customerSearch, setCustomerSearch] = useState('');
  const [engagementStatus, setEngagementStatus] = useState<'all' | 'new' | 'active' | 'warming' | 'at_risk' | 'inactive'>('all');
  const [riskFilter, setRiskFilter] = useState<'all' | 'low' | 'medium' | 'high' | 'critical'>('all');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'eligible' | 'limited' | 'blocked'>('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<CampaignWizardStep>(1);
  const [campaignName, setCampaignName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [builder, setBuilder] = useState<SegmentBuilder>(emptyBuilder);
  const [segmentJson, setSegmentJson] = useState('{}');
  const [statusMessage, setStatusMessage] = useState('');
  const [couponCustomerId, setCouponCustomerId] = useState<string>('');
  const [couponGoal, setCouponGoal] = useState<MarketingCouponGoal>('winback');
  const [messageType, setMessageType] = useState<MarketingMessageType>('coupon_offer');
  const [previewCampaign, setPreviewCampaign] = useState<CampaignRow | null>(null);
  const [lastExecutionSummary, setLastExecutionSummary] = useState<CampaignExecutionSummary | null>(null);

  const campaignsQuery = useQuery({
    queryKey: ['campaigns'],
    queryFn: async () => normalizeCampaignPayload(ensureOk(await window.daman.listCampaigns()))
  });

  const customerIntelligenceQuery = useQuery({
    queryKey: ['marketing-customer-intelligence', customerSearch, engagementStatus, riskFilter, eligibilityFilter],
    queryFn: async () => ensureOk<CustomerIntelligenceProfile[]>(await window.daman.getMarketingAllCustomerIntelligenceProfiles({
      search: customerSearch,
      engagementStatus,
      inactivityRisk: riskFilter,
      marketingEligibility: eligibilityFilter,
      page: 1,
      pageSize: 40
    }))
  });

  const customerMemoryQuery = useQuery({
    queryKey: ['marketing-customer-memory', customerSearch, engagementStatus, riskFilter, eligibilityFilter],
    queryFn: async () => ensureOk(await window.daman.getMarketingCustomerMemoryList({
      search: customerSearch,
      engagementStatus,
      inactivityRisk: riskFilter,
      marketingEligibility: eligibilityFilter,
      page: 1,
      pageSize: 40
    }))
  });

  const customerDrawerQuery = useQuery({
    queryKey: ['marketing-customer-intelligence-detail', selectedCustomerId],
    enabled: Boolean(selectedCustomerId),
    queryFn: async () => ensureOk<CustomerIntelligenceProfile>(await window.daman.getMarketingCustomerIntelligenceProfile(selectedCustomerId!, {}))
  });

  const drawerCouponGoal = useMemo<MarketingCouponGoal>(() => {
    const profile = customerDrawerQuery.data;
    if (!profile) return 'margin_safe';
    if (profile.memory.inactivityRisk.level === 'high' || profile.memory.inactivityRisk.level === 'critical') return 'winback';
    if (profile.behavioralScore.segment === 'champion' || profile.behavioralScore.segment === 'loyal') return 'premium_upgrade';
    return 'margin_safe';
  }, [customerDrawerQuery.data]);

  const customerDrawerCouponQuery = useQuery({
    queryKey: ['marketing-customer-drawer-coupon', selectedCustomerId, drawerCouponGoal],
    enabled: Boolean(selectedCustomerId),
    queryFn: async () =>
      ensureOk<MarketingPersistedCoupon>(await window.daman.generateMarketingCoupon({
        customerId: selectedCustomerId!,
        goal: drawerCouponGoal
      }))
  });

  const couponRecommendationQuery = useQuery({
    queryKey: ['marketing-coupon-primary', couponCustomerId, couponGoal],
    enabled: Boolean(couponCustomerId),
    queryFn: async () =>
      ensureOk<MarketingPersistedCoupon>(await window.daman.generateMarketingCoupon({
        customerId: couponCustomerId,
        goal: couponGoal
      }))
  });

  const couponAlternativesQuery = useQuery({
    queryKey: ['marketing-coupon-alternatives', couponCustomerId, couponGoal],
    enabled: Boolean(couponCustomerId),
    queryFn: async () =>
      ensureOk<MarketingCouponRecommendation[]>(await window.daman.getMarketingCouponRecommendations({
        customerId: couponCustomerId,
        goal: couponGoal
      }))
  });

  const whatsAppStatusQuery = useQuery({
    queryKey: ['whatsapp-status'],
    queryFn: async () => ensureOk<WhatsAppStatus>(await window.daman.getWhatsAppStatus()),
    retry: false,
    staleTime: 30_000,
    refetchInterval: 15_000,
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const smartMessageQuery = useQuery({
    queryKey: ['marketing-smart-message', couponCustomerId, couponGoal, messageType],
    enabled: Boolean(couponCustomerId),
    queryFn: async () =>
      ensureOk<GeneratedMarketingMessage>(await window.daman.generateSmartMessage({
        customerId: couponCustomerId,
        messageType,
        couponGoal
      })),
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const queueSmartMessage = useMutation({
    mutationFn: async () =>
      ensureOk(await window.daman.queueSmartMessage({
        customerId: couponCustomerId,
        messageType,
        couponGoal,
        actorUserId,
        sourceModule: 'marketing.coupon_lab'
      })),
    onSuccess: () => {
      setStatusMessage('تمت إضافة رسالة العميل إلى طابور واتساب بنجاح.');
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-status'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['marketing-smart-message', couponCustomerId, couponGoal, messageType] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const activateCoupon = useMutation({
    mutationFn: async () => {
      if (!couponRecommendation?.id) throw new Error('لا يوجد كوبون محفوظ لتفعيله');
      return ensureOk(await window.daman.activateMarketingCoupon({ couponId: couponRecommendation.id }));
    },
    onSuccess: () => {
      setStatusMessage('تم تفعيل الكوبون وحفظه للاستخدام داخل البيع.');
      void queryClient.invalidateQueries({ queryKey: ['marketing-coupon-primary', couponCustomerId, couponGoal] });
      void queryClient.invalidateQueries({ queryKey: ['marketing-smart-message', couponCustomerId, couponGoal, messageType] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const refreshCustomerMemory = useMutation({
    mutationFn: async () => ensureOk(await window.daman.refreshMarketingCustomerMemory()),
    onSuccess: () => {
      setStatusMessage('تم تحديث بيانات العملاء الذكية من الواقع الحالي.');
      void queryClient.invalidateQueries({ queryKey: ['marketing-customer-memory'] });
      void queryClient.invalidateQueries({ queryKey: ['marketing-customer-intelligence'] });
      void queryClient.invalidateQueries({ queryKey: ['marketing-growth-overview'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const productsQuery = useQuery({
    queryKey: ['marketing-products'],
    queryFn: async () => ensureOk(await window.daman.listProducts(''))
  });

  const campaigns = campaignsQuery.data?.campaigns ?? [];
  const templates = campaignsQuery.data?.templates ?? [];
  const featuredProducts = (productsQuery.data ?? []).filter((row: any) => row?.imagePath || row?.name).slice(0, 8);

  useEffect(() => {
    if (!selectedTemplateId && templates[0]?.id) {
      setSelectedTemplateId(String(templates[0].id));
    }
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    if (!customerIntelligenceQuery.data?.length) return;
    const nextCandidate = pickCouponCandidate(customerIntelligenceQuery.data, couponGoal);
    if (!couponCustomerId || !customerIntelligenceQuery.data.some((item) => item.customerId === couponCustomerId)) {
      setCouponCustomerId(nextCandidate);
    }
  }, [couponCustomerId, couponGoal, customerIntelligenceQuery.data]);

  useEffect(() => {
    setSegmentJson(JSON.stringify({
      audience: 'customers',
      customerType: builder.customerType || undefined,
      tag: builder.tag || undefined,
      minBalance: Number(builder.minBalance || 0),
      minPoints: Number(builder.minPoints || 0),
      onlyPositiveBalance: builder.onlyPositiveBalance ? 1 : 0,
      couponGoal,
      productNames: builder.productNames
    }, null, 2));
  }, [builder, couponGoal]);

  const audienceEstimateQuery = useQuery({
    queryKey: ['marketing-audience', segmentJson],
    queryFn: async () => ensureOk<AudienceEstimate>(await window.daman.estimateCampaignAudience(segmentJson))
  });

  const growthOverviewQuery = useQuery({
    queryKey: [
      'marketing-growth-overview',
      segmentJson,
      couponCustomerId,
      couponGoal,
      customerIntelligenceQuery.data?.map((item) => item.customerId).join(','),
      audienceEstimateQuery.data?.sample?.map((item) => String(item.id)).join(','),
      audienceEstimateQuery.data?.audienceCount ?? 0
    ],
    enabled: customerIntelligenceQuery.isSuccess,
    queryFn: async () =>
      ensureOk<MarketingGrowthOverview>(await window.daman.getMarketingGrowthOverview({
        customerIds: (customerIntelligenceQuery.data ?? []).map((item) => item.customerId),
        audienceSampleIds: (audienceEstimateQuery.data?.sample ?? []).map((item) => String(item.id)),
        audienceCount: audienceEstimateQuery.data?.audienceCount ?? 0,
        audienceReason: audienceReasonFromBuilder(builder),
        couponCustomerId: couponCustomerId || null,
        couponGoal
      }))
  });

  const selectedTemplate = templates.find((row) => row.id === selectedTemplateId);
  const couponRecommendation = couponRecommendationQuery.data;
  const couponAlternatives = couponAlternativesQuery.data ?? [];
  const customerRows = customerMemoryQuery.data?.items ?? [];
  const customerSummary = customerMemoryQuery.data?.summary;
  const intelligenceRows = customerIntelligenceQuery.data ?? [];
  const growthOpportunity = growthOverviewQuery.data?.growthOpportunity ?? null;
  const recommendationFeed = growthOverviewQuery.data?.recommendations ?? [];
  const audienceSummary = growthOverviewQuery.data?.audienceSummary;
  const campaignForecast = growthOverviewQuery.data?.forecast ?? null;
  const hasTemplates = templates.length > 0;
  const canCreateCampaign = Boolean(campaignName.trim() && selectedTemplateId);

  const selectedProducts = useMemo(
    () => featuredProducts.filter((row: any) => builder.productNames.includes(row.name)),
    [builder.productNames, featuredProducts]
  );

  const templatePreview = useMemo(() => {
    const body = String(selectedTemplate?.bodyText || 'مرحبًا {{name}}، لدينا لك عرض مرتبط بمنتجاتك المفضلة: {{products}}');
    return body
      .replace(/{{\s*name\s*}}/g, '[اسم العميل]')
      .replace(/{{\s*balance\s*}}/g, '[الرصيد]')
      .replace(/{{\s*points\s*}}/g, '[النقاط]')
      .replace(/{{\s*campaign\s*}}/g, campaignName || '[اسم الحملة]')
      .replace(/{{\s*products\s*}}/g, builder.productNames.length ? builder.productNames.join('، ') : '[منتجات مختارة]');
  }, [builder.productNames, campaignName, selectedTemplate?.bodyText]);

  const campaignPerformanceSummary = useMemo(() => {
    return campaigns.reduce(
      (acc, campaign) => {
        acc.total += 1;
        acc.queued += Number(campaign.queuedCount ?? 0);
        acc.sent += Number(campaign.sentCount ?? 0);
        acc.failed += Number(campaign.failedCount ?? 0);
        if (campaign.status === 'ready') acc.ready += 1;
        if (campaign.status === 'draft') acc.draft += 1;
        if (campaign.status === 'completed') acc.completed += 1;
        return acc;
      },
      { total: 0, queued: 0, sent: 0, failed: 0, ready: 0, draft: 0, completed: 0 }
    );
  }, [campaigns]);

  const createCampaign = useMutation({
    mutationFn: async () =>
      ensureOk(await window.daman.createCampaign({
        name: campaignName,
        templateId: selectedTemplateId,
        segmentJson,
        couponGoal,
        actorUserId
      })),
    onSuccess: () => {
      setCampaignName('');
      setBuilder(emptyBuilder);
      setWizardStep(1);
      setLastExecutionSummary(null);
      setStatusMessage('تم إنشاء الحملة كمسودة ويمكنك مراجعتها قبل التنفيذ.');
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const updateCampaign = useMutation({
    mutationFn: async (payload: { campaignId: string; status: string }) =>
      ensureOk(await window.daman.updateCampaignStatus({ ...payload, actorUserId })),
    onSuccess: () => {
      setStatusMessage('تم تحديث حالة الحملة.');
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const executeCampaign = useMutation({
    mutationFn: async (campaignId: string) =>
      ensureOk<CampaignExecutionSummary>(await window.daman.executeCampaign({ campaignId, actorUserId })),
    onSuccess: (result) => {
      setLastExecutionSummary(result);
      setStatusMessage(formatExecutionSummary(result));
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue-overview'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const createAndExecuteCampaign = useMutation({
    mutationFn: async () => {
      const created = ensureOk<{ campaignId: string }>(await window.daman.createCampaign({
        name: campaignName,
        templateId: selectedTemplateId,
        segmentJson,
        couponGoal,
        actorUserId
      }));
      return ensureOk<CampaignExecutionSummary>(await window.daman.executeCampaign({ campaignId: created.campaignId, actorUserId }));
    },
    onSuccess: (result) => {
      setLastExecutionSummary(result);
      setStatusMessage(formatExecutionSummary(result));
      if ((result.queuedCount ?? 0) > 0) {
        setCampaignName('');
        setBuilder(emptyBuilder);
        setWizardStep(1);
      }
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-center-queue-overview'] });
    },
    onError: (error) => setStatusMessage((error as Error).message)
  });

  const toggleProduct = (nameValue: string) => {
    setBuilder((current) => ({
      ...current,
      productNames: current.productNames.includes(nameValue)
        ? current.productNames.filter((value) => value !== nameValue)
        : [...current.productNames, nameValue].slice(0, 6)
    }));
  };

  const openCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setActiveSection('customers');
  };

  const applyBestSuggestion = () => {
    if (!growthOpportunity) return;
    const customer = intelligenceRows.find((item) => item.customerId === couponCustomerId) ?? intelligenceRows[0];
    const productNames = customer?.memory.favoriteProducts.slice(0, 2).map((item) => item.name) ?? [];
    const goal = (growthOpportunity.couponGoal as MarketingCouponGoal | undefined) ?? couponGoal;
    setCampaignName(`حملة ${growthOpportunity.title} - ${growthOpportunity.audienceLabel}`);
    if (!selectedTemplateId && templates[0]?.id) {
      setSelectedTemplateId(String(templates[0].id));
    }
    setCouponGoal(goal);
    if (customer?.customerId) {
      setCouponCustomerId(customer.customerId);
    }
    setMessageType(messageTypeFromGoal(goal));
    setBuilder((current) => ({
      ...current,
      customerType: customer?.memory.customerType === 'retail' ? '' : customer?.memory.customerType ?? current.customerType,
      productNames: productNames.length ? productNames : current.productNames
    }));
    setWizardStep(2);
    setActiveSection('campaigns');
    setStatusMessage(`تم تجهيز الحملة من أفضل فرصة مقترحة: ${growthOpportunity.recommendedAction}`);
  };

  const rehydrateCampaign = (campaign: CampaignRow) => {
    setCampaignName(campaign.name);
    const template = templates.find((row) => row.name === campaign.templateName || row.id === campaign.templateName);
    if (template?.id) {
      setSelectedTemplateId(String(template.id));
    }
    setActiveSection('campaigns');
    setWizardStep(6);
    setStatusMessage(`تم فتح الحملة "${campaign.name}" للمراجعة أو إعادة التشغيل الذكية.`);
  };

  const nextWizardStep = () => setWizardStep((current) => (current < 6 ? ((current + 1) as CampaignWizardStep) : current));
  const previousWizardStep = () => setWizardStep((current) => (current > 1 ? ((current - 1) as CampaignWizardStep) : current));

  const renderOverview = () => (
    <div className="space-y-6">
      {/* HERO SECTION - DOMINANT VISUAL PRESENCE */}
      {growthOpportunity ? (
        <div className="grid gap-5 lg:grid-cols-[1.6fr_0.9fr]">
          {/* Main Hero Card */}
          <div className="rounded-[32px] border border-emerald-700/25 bg-gradient-to-br from-emerald-950/15 via-slate-950 to-slate-950 p-8 shadow-2xl shadow-emerald-900/10 relative overflow-hidden">
            {/* Subtle glow effect */}
            <div className="absolute -top-40 -right-40 w-80 h-80 bg-emerald-600/5 rounded-full blur-3xl pointer-events-none"></div>
            <div className="relative z-10">
              <div className="flex flex-wrap items-center gap-3 mb-6">
                <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 tracking-wider">
                  {formatOpportunityType(growthOpportunity.type)}
                </span>
                <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${confidenceBadgeClass(growthOpportunity.confidenceLevel)}`}>
                  {formatConfidenceLabel(growthOpportunity.confidenceLevel)} {Math.round(growthOpportunity.confidenceScore)}%
                </span>
                <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${severityBadgeClass(growthOpportunity.riskLevel)}`}>
                  الخطر {formatRiskLevel(growthOpportunity.riskLevel)}
                </span>
              </div>

              <h2 className="text-4xl font-bold text-white mb-4 leading-tight">{growthOpportunity.title}</h2>
              <p className="text-lg leading-8 text-slate-200 mb-6">{growthOpportunity.reason}</p>

              <div className="grid gap-4 md:grid-cols-2 mb-8">
                <div className="rounded-2xl border border-slate-700/40 bg-slate-900/40 p-4">
                  <div className="text-sm font-medium text-slate-400">الجمهور المستهدف</div>
                  <div className="mt-2 text-xl font-bold text-white">{growthOpportunity.audienceLabel}</div>
                </div>
                <div className="rounded-2xl border border-slate-700/40 bg-slate-900/40 p-4">
                  <div className="text-sm font-medium text-slate-400">الإجراء المقترح</div>
                  <div className="mt-2 text-xl font-bold text-white">{growthOpportunity.recommendedAction}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  onClick={applyBestSuggestion}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-6 py-3 text-sm font-bold text-white transition-colors shadow-lg shadow-emerald-600/30"
                >
                  استخدام الاقتراح
                </button>
                <button
                  onClick={() => setActiveSection('audience')}
                  className="rounded-xl border border-slate-600 hover:border-slate-500 px-6 py-3 text-sm font-semibold text-slate-200 transition-colors"
                >
                  مراجعة الجمهور
                </button>
              </div>
            </div>
          </div>

          {/* KPI Cards Column - Right side */}
          <div className="grid gap-4 content-start">
            <div className="rounded-2xl border border-emerald-700/25 bg-emerald-950/10 p-5">
              <div className="text-xs font-medium text-slate-500">الربح المتوقع</div>
              <div className="mt-2 text-3xl font-bold text-emerald-300">{formatMoney(growthOpportunity.expectedProfit)}</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">الإيراد المتوقع</div>
              <div className="mt-2 text-2xl font-bold text-white">{formatMoney(growthOpportunity.expectedRevenue)}</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">مستوى الثقة</div>
              <div className="mt-2 text-2xl font-bold text-white">{Math.round(growthOpportunity.confidenceScore)}%</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">تأثر الهامش</div>
              <div className="mt-2 text-2xl font-bold text-white">{couponRecommendation ? `${couponRecommendation.expectedMargin}%` : 'يعتمد على العرض'}</div>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState
          title="لا توجد فرصة جاهزة الآن"
          description="لا توجد بيانات عملاء كافية بعد. المبيعات السريعة لا تدخل في التسويق."
          action={
            <button
              onClick={() => refreshCustomerMemory.mutate()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white"
            >
              تحديث بيانات العملاء
            </button>
          }
        />
      )}

      {/* RECOMMENDATIONS & OPERATIONAL SUMMARY */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <SectionShell
          title="أهم 3 توصيات"
          subtitle="ترتيب سريع لما يستحق الانتباه الآن"
          variant="default"
        >
          {recommendationFeed.length ? (
            <div className="space-y-3">
              {recommendationFeed.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4 hover:bg-slate-900/60 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                    <div className="font-semibold text-white text-lg">{item.title}</div>
                    <div className="flex gap-2">
                      <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${priorityBadgeClass(item.priority)}`}>
                        {priorityLabel(item.priority)}
                      </span>
                      <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${confidenceBadgeClass(item.confidenceLevel)}`}>
                        {Math.round(item.confidenceScore)}%
                      </span>
                    </div>
                  </div>
                  <div className="text-sm text-slate-300 mb-2">{item.reason}</div>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-400">
                    <div>الأثر: <span className="text-slate-200 font-medium">{item.expectedImpact}</span></div>
                    <div>الإجراء: <span className="text-slate-200 font-medium">{item.action}</span></div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="لا توجد بيانات عملاء كافية بعد" description="المبيعات السريعة لا تدخل في التسويق. عند توفر عملاء حقيقيين وبيانات شراء كافية ستظهر التوصيات هنا." />
          )}
        </SectionShell>

        <SectionShell
          title="ملخص تشغيلي"
          subtitle="مؤشرات سريعة قبل الدخول في التفاصيل"
          variant="default"
        >
          <div className="grid gap-3 grid-cols-2">
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
              <div className="text-xs font-medium text-slate-500">خطر الانقطاع</div>
              <div className="mt-2 text-2xl font-bold text-amber-300">{customerSummary?.highRiskCustomers ?? 0}</div>
              <div className="mt-1 text-xs text-slate-500">عميل</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
              <div className="text-xs font-medium text-slate-500">قابلون للاستهداف</div>
              <div className="mt-2 text-2xl font-bold text-emerald-300">{customerSummary?.eligibleCustomers ?? 0}</div>
              <div className="mt-1 text-xs text-slate-500">عميل</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
              <div className="text-xs font-medium text-slate-500">حملات جاهزة</div>
              <div className="mt-2 text-2xl font-bold text-cyan-300">{campaignPerformanceSummary.ready}</div>
              <div className="mt-1 text-xs text-slate-500">حملة</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
              <div className="text-xs font-medium text-slate-500">رسائل مرسلة</div>
              <div className="mt-2 text-2xl font-bold text-white">{campaignPerformanceSummary.sent}</div>
              <div className="mt-1 text-xs text-slate-500">رسالة</div>
            </div>
          </div>
        </SectionShell>
      </div>
    </div>
  );

  const renderCustomers = () => (
    <SectionShell
      title="العملاء الذكيون"
      subtitle="اعرف من يحتاج متابعة الآن، ومن يحمل قيمة حقيقية، ومن يحتاج استرجاعًا"
      actions={
        <button
          onClick={() => refreshCustomerMemory.mutate()}
          disabled={refreshCustomerMemory.isPending}
          className="rounded-xl border border-slate-600 hover:border-slate-500 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors disabled:opacity-50"
        >
          {refreshCustomerMemory.isPending ? 'جارٍ...' : 'تحديث البيانات'}
        </button>
      }
      variant="default"
    >
      <div className="mb-6 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <input
          className="rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600/50"
          placeholder="ابحث باسم أو هاتف"
          value={customerSearch}
          onChange={(event) => setCustomerSearch(event.target.value)}
        />
        <select className="rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50" value={engagementStatus} onChange={(event) => setEngagementStatus(event.target.value as any)}>
          <option value="all">كل الحالات</option>
          <option value="active">نشط</option>
          <option value="warming">دافئ</option>
          <option value="at_risk">معرض للانقطاع</option>
          <option value="inactive">غير نشط</option>
          <option value="new">جديد</option>
        </select>
        <select className="rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50" value={riskFilter} onChange={(event) => setRiskFilter(event.target.value as any)}>
          <option value="all">كل مستويات الخطر</option>
          <option value="low">منخفض</option>
          <option value="medium">متوسط</option>
          <option value="high">مرتفع</option>
          <option value="critical">حرج</option>
        </select>
        <select className="rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50" value={eligibilityFilter} onChange={(event) => setEligibilityFilter(event.target.value as any)}>
          <option value="all">كل حالات الاستهداف</option>
          <option value="eligible">قابل</option>
          <option value="limited">محدود</option>
          <option value="blocked">موقوف</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-700/30 bg-slate-900/40">
        {customerIntelligenceQuery.isLoading ? (
          <div className="p-8 text-center text-slate-400">جارٍ تحميل العملاء الذكيين...</div>
        ) : intelligenceRows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-700/30 bg-slate-950/50">
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">العميل</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">التصنيف</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">آخر شراء</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">القيمة</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">الخطر</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">الإجراء</th>
                  <th className="px-6 py-4 text-right text-xs font-semibold text-slate-400">الثقة</th>
                </tr>
              </thead>
              <tbody>
                {intelligenceRows.map((item, index) => (
                  <tr key={item.customerId} className={`border-b border-slate-700/20 hover:bg-slate-900/60 transition-colors ${index % 2 === 0 ? 'bg-slate-950/20' : ''}`}>
                    <td className="px-6 py-4">
                      <button onClick={() => openCustomer(item.customerId)} className="text-right block group">
                        <div className="font-semibold text-white group-hover:text-emerald-300 transition-colors">{item.memory.name}</div>
                        <div className="mt-1 text-xs text-slate-500">{item.memory.whatsapp || item.memory.phone || 'بلا'}</div>
                      </button>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${engagementBadgeClass(item.memory.engagementStatus)}`}>
                        {formatCustomerSegment(item.behavioralScore.segment)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-300">
                      <div>{formatDate(item.memory.lastPurchaseAt)}</div>
                      <div className="text-xs text-slate-500 mt-1">{item.memory.daysSinceLastPurchase != null ? `${item.memory.daysSinceLastPurchase}يوم` : 'بلا'}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-emerald-300">{formatMoney(item.behavioralScore.lifetimeValue)}</div>
                      <div className="text-xs text-slate-500 mt-1">{item.memory.totalOrders}طلب</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-white">{formatRisk(item.memory.inactivityRisk.level)}</div>
                      <div className="text-xs text-slate-500 mt-1">{Math.round(item.memory.inactivityRisk.score)}%</div>
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-300">
                      <div className="font-medium text-white">{item.nextBestAction}</div>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${confidenceBadgeClass(item.memory.confidenceLevel)}`}>
                        {Math.round(item.memory.confidenceScore)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-8 text-center text-slate-400">لا توجد بيانات عملاء كافية بعد. المبيعات السريعة لا تدخل في التسويق.</div>
        )}
      </div>
    </SectionShell>
  );

  const renderCoupons = () => (
    <SectionShell
      title="معمل الكوبونات الذكي"
      subtitle="قيّم أمان الخصم قبل أن تضغط على الربحية أو تفتح عرضًا غير محسوب"
      variant="default"
    >
      {whatsAppStatusQuery.data && !whatsAppStatusQuery.data.connected ? (
        <div className="mb-5 rounded-2xl border border-amber-700/30 bg-amber-950/10 p-4 text-sm text-amber-100">
          <div className="font-semibold">تحذير واتساب</div>
          <div className="mt-1 text-slate-300">لا يوجد اتصال واتساب حاليًا. لن تتم جدولة الرسائل حتى يتم إعادة الاتصال.</div>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 mb-6">
        <div>
          <label className="text-sm font-medium text-slate-300 mb-2 block">اختر عميلًا</label>
          <select
            className="w-full rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50"
            value={couponCustomerId}
            onChange={(event) => setCouponCustomerId(event.target.value)}
          >
            <option value="">-- لم يتم الاختيار بعد --</option>
            {intelligenceRows.map((item) => (
              <option key={item.customerId} value={item.customerId}>
                {item.memory.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-sm font-medium text-slate-300 mb-2 block">هدف الكوبون</label>
          <select
            className="w-full rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50"
            value={couponGoal}
            onChange={(event) => setCouponGoal(event.target.value as MarketingCouponGoal)}
          >
            <option value="winback">استرجاع عملاء</option>
            <option value="basket_expansion">زيادة السلة</option>
            <option value="margin_safe">حماية الهامش</option>
            <option value="premium_upgrade">عملاء مميزون</option>
            <option value="inventory_flush">تصريف مخزون</option>
            <option value="time_limited">عرض موسمي</option>
          </select>
        </div>
      </div>

      {!couponCustomerId ? (
        <EmptyState
          title="اختر عميلًا أولًا"
          description="سنقيّم الكوبون بناءً على السلوك الفعلي والهامش والمخاطر، ثم نوضح هل القرار آمن أم لا."
          action={
            <button onClick={() => setActiveSection('customers')} className="rounded-xl border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-200">
              اذهب إلى العملاء
            </button>
          }
        />
      ) : couponRecommendationQuery.isLoading ? (
        <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-6 text-sm text-slate-400">جارٍ تقييم الكوبون الأنسب...</div>
      ) : couponRecommendation ? (
        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          {/* Main Coupon Analysis */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-700/25 bg-emerald-950/10 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <div className="text-sm font-semibold text-emerald-200">أفضل كوبون مقترح</div>
                  <div className="mt-1 text-xs text-slate-400">
                    الكود: {couponRecommendation.couponCode} • الحالة: {formatCouponStatus(couponRecommendation.status)}
                  </div>
                  <div className="mt-2 text-base text-slate-200">سبب الاقتراح: {couponRecommendation.reason}</div>
                </div>
                <div className="flex gap-2">
                  <span className={`rounded-full border px-3 py-1.5 text-xs font-medium ${confidenceBadgeClass(couponRecommendation.confidenceLevel)}`}>
                    {Math.round(couponRecommendation.confidenceScore)}%
                  </span>
                  <span className={`rounded-full border px-3 py-1.5 text-xs font-medium ${severityBadgeClass(couponRecommendation.safetyLevel)}`}>
                    {couponRecommendation.safetyLevel === 'safe' ? '✓ آمن' : couponRecommendation.safetyLevel === 'moderate' ? '⚠ متوسط' : '✗ خطر'}
                  </span>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-3 pt-4 border-t border-emerald-800/20">
                <div>
                  <div className="text-xs font-medium text-slate-400">الخصم المقترح</div>
                  <div className="mt-2 text-3xl font-bold text-white">{couponRecommendation.discountValue}%</div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-400">الهامش المتوقع</div>
                  <div className="mt-2 text-3xl font-bold text-emerald-300">{couponRecommendation.expectedMargin}%</div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-400">الربح المتوقع</div>
                  <div className="mt-2 text-3xl font-bold text-emerald-300">{formatMoney(couponRecommendation.expectedProfitImpact)}</div>
                </div>
              </div>
            </div>

            <div className="grid gap-3">
              <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
                <div className="text-sm font-medium text-slate-400 mb-2">سبب الاقتراح</div>
                <div className="text-sm text-slate-200">{couponRecommendation.reason}</div>
              </div>
              <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
                <div className="text-sm font-medium text-slate-400 mb-2">لماذا هذا العميل؟</div>
                <div className="text-sm text-slate-200">{couponRecommendation.targetReason}</div>
              </div>
              <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
                <div className="text-sm font-medium text-slate-400 mb-2">لماذا هذا الخصم آمن؟</div>
                <div className="text-sm text-slate-200">{couponRecommendation.marginSafety}</div>
              </div>
            </div>
          </div>

          {/* Right Column - Protections & Risks */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <h4 className="font-semibold text-white mb-4">حماية الربحية</h4>
              <div className="space-y-3 text-sm text-slate-300">
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500 mb-1">تأثير المخزون</div>
                  <div>{couponRecommendation.inventoryImpact}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500 mb-1">الرسالة المقترحة</div>
                  <div>{couponRecommendation.recommendedMessage}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500 mb-1">أدلة القرار</div>
                  <div className="text-xs space-y-1">
                    {couponRecommendation.evidence.map((item) => (
                      <div key={item.label}>{item.label}: <span className="text-slate-200 font-medium">{item.value}</span></div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {couponRecommendation.warnings.length ? (
              <div className="rounded-2xl border border-amber-700/25 bg-amber-950/10 p-4">
                <div className="font-semibold text-amber-200 mb-3">⚠ تحذيرات الربحية</div>
                <div className="space-y-2">
                  {couponRecommendation.warnings.map((warning) => (
                    <div key={warning.code} className="text-sm text-amber-100/80">{warning.message}</div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h4 className="font-semibold text-white">رسالة واتساب الذكية</h4>
                  <p className="text-sm text-slate-400">عرض نص الرسالة الذكية وجدولتها مباشرة لعميل معين.</p>
                </div>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">نوع الرسالة</label>
                  <select
                    className="w-full rounded-2xl border border-slate-700/30 bg-slate-900/50 px-4 py-3 text-white focus:outline-none focus:border-emerald-600/50"
                    value={messageType}
                    onChange={(event) => setMessageType(event.target.value as MarketingMessageType)}
                  >
                    <option value="coupon_offer">عرض كوبون</option>
                    <option value="winback">استرجاع العميل</option>
                    <option value="upsell">ترقية قيمة</option>
                    <option value="reengagement">إعادة تفاعل</option>
                    <option value="reminder">تذكير</option>
                    <option value="inventory_alert">تنبيه مخزون</option>
                    <option value="thank_you">شكر</option>
                    <option value="follow_up">متابعة</option>
                  </select>
                </div>

                {smartMessageQuery.isLoading ? (
                  <div className="rounded-xl border border-slate-700/20 bg-slate-950/50 p-4 text-sm text-slate-400">جارٍ توليد نص رسالة واتساب...</div>
                ) : smartMessageQuery.data ? (
                  <div className="space-y-3 rounded-xl border border-slate-700/20 bg-slate-950/50 p-4 text-sm text-slate-200">
                    <div className="font-semibold text-white">{smartMessageQuery.data.headline}</div>
                    <div className="whitespace-pre-line">{smartMessageQuery.data.body}</div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-700/20 bg-slate-950/50 p-4 text-sm text-slate-400">اختر عميلًا ونوع رسالة لعرض المحتوى الذكي هنا.</div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    onClick={() => activateCoupon.mutate()}
                    disabled={!couponRecommendation?.id || couponRecommendation.status === 'active' || activateCoupon.isPending}
                    className="rounded-xl border border-emerald-700/40 bg-emerald-950/10 px-4 py-3 text-sm font-bold text-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {activateCoupon.isPending ? 'جارٍ التفعيل...' : couponRecommendation.status === 'active' ? 'الكوبون مفعّل' : 'تفعيل الكوبون'}
                  </button>
                  <button
                    onClick={() => queueSmartMessage.mutate()}
                    disabled={!smartMessageQuery.data || !whatsAppStatusQuery.data?.connected || queueSmartMessage.isPending}
                    className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {queueSmartMessage.isPending ? 'تحميل...' : 'إرساله للعميل'}
                  </button>
                </div>
                {whatsAppStatusQuery.data && !whatsAppStatusQuery.data.connected ? (
                  <div className="text-sm text-amber-200">واتساب غير متصل. لن تدخل الرسالة الطابور قبل إصلاح الاتصال.</div>
                ) : null}
              </div>
            </div>

            {couponAlternatives.length > 1 ? (
              <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
                <div className="font-semibold text-white mb-3">بدائل قريبة</div>
                <div className="space-y-2">
                  {couponAlternatives.slice(1, 3).map((item, index) => (
                    <div key={`${item.couponType}-${index}`} className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3 text-sm">
                      <div className="font-medium text-white">{formatCouponType(item.couponType)}</div>
                      <div className="mt-1 text-slate-400 text-xs">{item.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <EmptyState title="لا توجد توصية موثوقة" description="البيانات الحالية لا تكفي لإخراج كوبون قابل للدفاع عنه ربحيًا." />
        </div>
      )}
    </SectionShell>
  );

  const renderCampaigns = () => (
    <div className="space-y-5">
      <SectionShell
        title="بناء حملة"
        subtitle="نبني الحملة خطوة بخطوة حتى تعرف الهدف والجمهور والعرض والتوقعات قبل الإنشاء."
        actions={
          <button onClick={applyBestSuggestion} disabled={!growthOpportunity} className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">
            إنشاء من أفضل اقتراح
          </button>
        }
      >
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex min-w-max items-stretch gap-2">
              {wizardSteps.map((item) => (
                <button
                  key={item.step}
                  onClick={() => setWizardStep(item.step)}
                  className={`min-w-[10rem] rounded-2xl border px-4 py-3 text-right transition ${
                    wizardStep === item.step
                      ? 'border-emerald-600 bg-emerald-950/15 text-white'
                      : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="rounded-full border border-slate-700 px-2.5 py-1 text-xs">{item.step}</span>
                    <span className="text-xs text-slate-500">خطوة</span>
                  </div>
                  <div className="mt-3 font-semibold">{item.title}</div>
                  <div className="mt-1 text-xs text-slate-500">{item.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            {wizardStep === 1 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">اختر هدف الحملة</h4>
                  <p className="mt-1 text-sm text-slate-400">ابدأ بالهدف حتى لا تبني حملة بلا سبب واضح.</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {(['winback', 'basket_expansion', 'inventory_flush', 'premium_upgrade', 'time_limited', 'margin_safe'] as MarketingCouponGoal[]).map((goal) => (
                    <button
                      key={goal}
                      onClick={() => {
                        setCouponGoal(goal);
                        setMessageType(messageTypeFromGoal(goal));
                        const suggestedCustomer = pickCouponCandidate(intelligenceRows, goal);
                        if (suggestedCustomer) {
                          setCouponCustomerId(suggestedCustomer);
                        }
                        setWizardStep(2);
                      }}
                      className={`rounded-2xl border p-4 text-right ${
                        couponGoal === goal ? 'border-emerald-600 bg-emerald-950/10' : 'border-slate-800 bg-slate-950'
                      }`}
                    >
                      <div className="font-semibold text-white">{formatGoalLabel(goal)}</div>
                      <div className="mt-2 text-sm text-slate-400">{getGoalDescription(goal)}</div>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {wizardStep === 2 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">حدّد الجمهور</h4>
                  <p className="mt-1 text-sm text-slate-400">الجمهور الجيد أهم من الرسالة نفسها في كثير من الأحيان.</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <select className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" value={builder.customerType} onChange={(e) => setBuilder((current) => ({ ...current, customerType: e.target.value }))}>
                    <option value="">كل التصنيفات</option>
                    <option value="vip">عملاء مميزون</option>
                    <option value="wholesale">عملاء جملة</option>
                    <option value="retail">عملاء قطاعي</option>
                  </select>
                  <input className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" placeholder="وسم الجمهور" value={builder.tag} onChange={(e) => setBuilder((current) => ({ ...current, tag: e.target.value }))} />
                  <input className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" placeholder="حد أدنى للرصيد" value={builder.minBalance} onChange={(e) => setBuilder((current) => ({ ...current, minBalance: e.target.value }))} />
                  <input className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" placeholder="حد أدنى للنقاط" value={builder.minPoints} onChange={(e) => setBuilder((current) => ({ ...current, minPoints: e.target.value }))} />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input type="checkbox" checked={builder.onlyPositiveBalance} onChange={(e) => setBuilder((current) => ({ ...current, onlyPositiveBalance: e.target.checked }))} />
                  العملاء أصحاب الرصيد الموجب فقط
                </label>
                {audienceSummary ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                      <div className="text-xs text-slate-500">سبب اختيار الجمهور</div>
                      <div className="mt-1">{audienceSummary.reason}</div>
                    </div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                      <div className="text-xs text-slate-500">عدد العملاء المتوقع</div>
                      <div className="mt-1 font-bold text-white">{audienceSummary.customerCount}</div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                    <div className="text-xs text-slate-500">سبب اختيار الجمهور</div>
                    <div className="mt-1">{audienceReasonFromBuilder(builder)}</div>
                  </div>
                )}
              </div>
            ) : null}

            {wizardStep === 3 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">العرض والكوبون</h4>
                  <p className="mt-1 text-sm text-slate-400">نقيّم العرض قبل اعتماده، حتى لا يتحول الخصم إلى ضغط على الربح.</p>
                </div>
                {couponRecommendation ? (
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                      <div className="font-semibold text-white">{formatCouponType(couponRecommendation.couponType)}</div>
                      <div className="mt-2 text-sm text-slate-300">{couponRecommendation.reason}</div>
                      <div className="mt-3 grid gap-3 md:grid-cols-3">
                        <div><div className="text-xs text-slate-500">الخصم</div><div className="mt-1 font-bold text-white">{couponRecommendation.discountValue}%</div></div>
                        <div><div className="text-xs text-slate-500">الهامش</div><div className="mt-1 font-bold text-emerald-300">{couponRecommendation.expectedMargin}%</div></div>
                        <div><div className="text-xs text-slate-500">الربح</div><div className="mt-1 font-bold text-emerald-300">{formatMoney(couponRecommendation.expectedProfitImpact)}</div></div>
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
                      <div className="text-xs text-slate-500">أمان الخصم</div>
                      <div className="mt-1">{couponRecommendation.marginSafety}</div>
                    </div>
                  </div>
                ) : (
                  <EmptyState title="لا توجد توصية كوبون بعد" description="اختر عميلًا وهدفًا مناسبًا أولًا حتى نقترح عرضًا قابلًا للدفاع عنه." />
                )}
              </div>
            ) : null}

            {wizardStep === 4 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">صياغة الرسالة</h4>
                  <p className="mt-1 text-sm text-slate-400">Preview الرسالة قبل إنشاء الحملة، والنص النهائي يولد لكل عميل عند الإرسال.</p>
                </div>
                <input className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" placeholder="اسم الحملة" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} />
                <select className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3" value={selectedTemplateId} onChange={(e) => setSelectedTemplateId(e.target.value)}>
                  {templates.length ? templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>) : <option value="">لا توجد قوالب رسائل</option>}
                </select>
                {!selectedTemplateId ? (
                  <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950 p-4 text-sm text-slate-500">
                    اختر قالب رسالة أولًا
                  </div>
                ) : smartMessageQuery.isLoading ? (
                  <div className="rounded-2xl border border-slate-700 bg-slate-950 p-4 text-sm leading-7 text-slate-400">جارٍ توليد preview الرسالة...</div>
                ) : (
                  <div className="rounded-2xl border border-slate-700 bg-slate-950 p-4 text-sm leading-7 text-slate-200">
                    <div className="whitespace-pre-line">{smartMessageQuery.data?.body || templatePreview}</div>
                    {smartMessageQuery.data?.reasonInternal ? (
                      <div className="mt-3 border-t border-slate-800 pt-3 text-xs text-slate-500">
                        السبب الداخلي: {smartMessageQuery.data.reasonInternal}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}

            {wizardStep === 5 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">التوقعات قبل التنفيذ</h4>
                  <p className="mt-1 text-sm text-slate-400">اقرأ الوصول المتوقع والربح والثقة قبل اتخاذ القرار.</p>
                </div>
                {campaignForecast ? (
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">الوصول المتوقع</div><div className="mt-1 font-bold text-white">{campaignForecast.expectedReach}</div></div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">التحويل المتوقع</div><div className="mt-1 font-bold text-white">{campaignForecast.expectedConversionRate}%</div></div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">الإيراد المتوقع</div><div className="mt-1 font-bold text-emerald-300">{formatMoney(campaignForecast.expectedRevenue)}</div></div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">الربح المتوقع</div><div className="mt-1 font-bold text-emerald-300">{formatMoney(campaignForecast.expectedProfit)}</div></div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">الثقة</div><div className="mt-1 font-bold text-white">{campaignForecast.confidenceScore}%</div></div>
                    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="text-xs text-slate-500">المخاطر</div><div className="mt-1 font-bold text-white">{formatRiskLevel(campaignForecast.riskLevel)}</div></div>
                  </div>
                ) : (
                  <EmptyState title="التوقعات منخفضة الثقة" description="لا توجد بيانات كافية لحساب توقع موثوق لهذه الشريحة." />
                )}
              </div>
            ) : null}

            {wizardStep === 6 ? (
              <div className="space-y-4">
                <div>
                  <h4 className="font-bold text-white">تأكيد الحملة</h4>
                  <p className="mt-1 text-sm text-slate-400">احفظها كمسودة أو أرسلها فعليًا إلى طابور واتساب.</p>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                    <div className="text-xs text-slate-500">اسم الحملة</div>
                    <div className="mt-1 font-bold text-white">{campaignName || 'لم يتم تحديد الاسم بعد'}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                    <div className="text-xs text-slate-500">الهدف</div>
                    <div className="mt-1 font-bold text-white">{formatGoalLabel(couponGoal)}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                    <div className="text-xs text-slate-500">نوع الجمهور</div>
                    <div className="mt-1 font-bold text-white">{customerTypeLabel(builder.customerType)}</div>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                    <div className="text-xs text-slate-500">القالب</div>
                    <div className="mt-1 font-bold text-white">{selectedTemplate?.name || 'لم يتم اختيار قالب'}</div>
                  </div>
                </div>
                <div className={whatsAppStatusQuery.data?.connected ? 'text-sm text-emerald-200' : 'text-sm text-amber-200'}>
                  حالة واتساب: {whatsAppStatusQuery.data?.connected ? 'متصل، يمكن إدخال الرسائل للطابور.' : 'غير متصل. سيتم حفظ الحملة كمسودة ولن تدخل الطابور.'}
                </div>
                {lastExecutionSummary ? (
                  <div className="text-sm text-slate-300">{formatExecutionSummary(lastExecutionSummary)}</div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2">
                  <button
                    disabled={createCampaign.isPending || createAndExecuteCampaign.isPending || !canCreateCampaign}
                    onClick={() => createCampaign.mutate()}
                    className="rounded-2xl border border-slate-700 px-4 py-4 font-bold text-slate-100 disabled:opacity-50"
                  >
                    {createCampaign.isPending ? 'جارٍ الحفظ...' : 'حفظ كمسودة'}
                  </button>
                  <button
                    disabled={createCampaign.isPending || createAndExecuteCampaign.isPending || !canCreateCampaign}
                    onClick={() => createAndExecuteCampaign.mutate()}
                    className="rounded-2xl bg-emerald-600 px-4 py-4 font-bold text-white disabled:opacity-50"
                  >
                    {createAndExecuteCampaign.isPending ? 'جارٍ الإرسال للطابور...' : 'إرسال إلى طابور واتساب'}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-800 pt-4">
              <button
                onClick={previousWizardStep}
                disabled={wizardStep === 1}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-200 disabled:opacity-40"
              >
                الخطوة السابقة
              </button>
              <div className="text-xs text-slate-500">الخطوة {wizardStep} من 6</div>
              <button
                onClick={nextWizardStep}
                disabled={wizardStep === 6}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
              >
                الخطوة التالية
              </button>
            </div>
          </div>
        </div>
      </SectionShell>
    </div>
  );

  const renderAudience = () => (
    <div className="space-y-6">
      <SectionShell
        title="الجمهور"
        subtitle="نفهم من الشريحة المستهدفة ولماذا تستحق الحملة الآن"
        variant="default"
      >
        {audienceSummary ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-6">
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="rounded-full border border-slate-700/30 bg-slate-950/50 px-3 py-1.5 text-xs font-medium text-slate-300">{audienceSummary.audienceStateLabel}</span>
                <span className={`rounded-full border px-3 py-1.5 text-xs font-medium ${confidenceBadgeClass(audienceSummary.averageConfidenceLevel)}`}>
                  {formatConfidenceLabel(audienceSummary.averageConfidenceLevel)} {Math.round(audienceSummary.averageConfidenceScore)}%
                </span>
                <span className="rounded-full border border-slate-700/30 bg-slate-950/50 px-3 py-1.5 text-xs font-medium text-slate-300">
                  جودة {formatDataQualityLabel(audienceSummary.dataQualityLabel)}
                </span>
              </div>
              <div className="grid gap-4 grid-cols-2">
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500">عدد العملاء</div>
                  <div className="mt-2 text-2xl font-bold text-white">{audienceSummary.customerCount}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500">قيمة العميل</div>
                  <div className="mt-2 text-2xl font-bold text-emerald-300">{formatMoney(audienceSummary.averageCustomerValue)}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500">التكرار/شهر</div>
                  <div className="mt-2 text-2xl font-bold text-white">{audienceSummary.averagePurchaseFrequencyPerMonth.toFixed(1)}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                  <div className="text-xs font-medium text-slate-500">خطر الانقطاع</div>
                  <div className="mt-2 text-2xl font-bold text-amber-300">{audienceSummary.churnRiskRate}%</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-6">
              <div className="text-sm font-medium text-slate-400 mb-4">لماذا هذا الجمهور؟</div>
              <div className="text-base leading-7 text-slate-200 mb-4">{audienceSummary.reason}</div>
              <div className="grid gap-3">
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3 text-sm">
                  <div className="text-xs font-medium text-slate-500 mb-1">نية الشراء</div>
                  <div className="text-slate-200">{audienceSummary.averagePurchaseFrequencyPerMonth >= 1 ? 'جيّدة' : 'متوسطة إلى ضعيفة'}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3 text-sm">
                  <div className="text-xs font-medium text-slate-500 mb-1">احتمال الإعادة</div>
                  <div className="text-slate-200">{audienceSummary.churnRiskRate >= 50 ? 'مرتفع إذا كان العرض خفيفًا' : 'معتدل'}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3 text-sm">
                  <div className="text-xs font-medium text-slate-500 mb-1">حساسية السعر</div>
                  <div className="text-slate-200">{couponRecommendation ? 'مستندة إلى السلوك' : 'تعتمد على العميل'}</div>
                </div>
                <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3 text-sm">
                  <div className="text-xs font-medium text-slate-500 mb-1">أفضل ربح</div>
                  <div className="text-slate-200">{audienceSummary.bestProfitOpportunity}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <EmptyState
            title="لا يوجد ملخص جمهور بعد"
            description="حدّد الجمهور من خطوات الحملة أو عدّل المرشحات."
            action={
              <button onClick={() => setActiveSection('campaigns')} className="rounded-xl border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-200">
                اذهب إلى بناء الحملات
              </button>
            }
          />
        )}
      </SectionShell>

      <SectionShell
        title="معاينة الجمهور"
        subtitle="عينة من العملاء الذين ستصلهم الحملة"
        variant="default"
      >
        {(audienceEstimateQuery.data?.sample ?? []).length ? (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {audienceEstimateQuery.data?.sample.map((row) => (
              <div key={row.id} className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4 hover:bg-slate-900/60 transition-colors">
                <div className="font-semibold text-white">{row.name}</div>
                <div className="mt-3 space-y-2 text-sm text-slate-300">
                  <div className="flex justify-between"><span className="text-slate-500">واتساب:</span><span>{row.whatsapp || 'غير متوفر'}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">الرصيد:</span><span className="text-emerald-300">{formatMoney(Number(row.balance || 0))}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">النقاط:</span><span>{Number(row.loyaltyPoints || 0)}</span></div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="لا توجد عينة مطابقة" description="جرّب تعديل شروط الجمهور حتى تتضح العينة المستهدفة." />
        )}
      </SectionShell>
    </div>
  );

  const renderPerformance = () => (
    <div className="space-y-6">
      <SectionShell
        title="أداء الحملات"
        subtitle="مراجعة مختصرة لما أُنشئ ونُفذ حتى الآن"
        variant="default"
      >
        <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
          <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
            <div className="text-xs font-medium text-slate-500">إجمالي الحملات</div>
            <div className="mt-2 text-3xl font-bold text-white">{campaignPerformanceSummary.total}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
            <div className="text-xs font-medium text-slate-500">جاهزة</div>
            <div className="mt-2 text-3xl font-bold text-emerald-300">{campaignPerformanceSummary.ready}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
            <div className="text-xs font-medium text-slate-500">مكتملة</div>
            <div className="mt-2 text-3xl font-bold text-cyan-300">{campaignPerformanceSummary.completed}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-4">
            <div className="text-xs font-medium text-slate-500">مرسلة</div>
            <div className="mt-2 text-3xl font-bold text-white">{campaignPerformanceSummary.sent}</div>
          </div>
        </div>
      </SectionShell>

      <SectionShell
        title="آخر الحملات"
        subtitle="نراجع الحالة والإرسال والنتائج"
        variant="default"
      >
        {campaigns.length ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((campaign) => (
              <div key={campaign.id} className="rounded-2xl border border-slate-700/30 bg-slate-900/40 hover:bg-slate-900/60 transition-colors overflow-hidden group">
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <div className="font-semibold text-white group-hover:text-emerald-300 transition-colors">{campaign.name}</div>
                      <div className="mt-1 text-xs text-slate-500">قالب: {campaign.templateName || 'غير محدد'}</div>
                    </div>
                    <span className={`rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      campaign.status === 'ready' ? 'border border-emerald-700/25 bg-emerald-950/10 text-emerald-200' :
                      campaign.status === 'completed' ? 'border border-cyan-700/25 bg-cyan-950/10 text-cyan-200' :
                      'border border-slate-700/30 bg-slate-950/30 text-slate-300'
                    }`}>
                      {formatCampaignStatus(campaign.status)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-4">
                    <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                      <div className="text-xs font-medium text-slate-500">المستهدفون</div>
                      <div className="mt-1 text-lg font-bold text-white">{Number(campaign.queuedCount ?? 0) + Number(campaign.sentCount ?? 0) + Number(campaign.failedCount ?? 0)}</div>
                    </div>
                    <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                      <div className="text-xs font-medium text-slate-500">في الطابور</div>
                      <div className="mt-1 text-lg font-bold text-emerald-300">{Number(campaign.queuedCount ?? 0)}</div>
                    </div>
                    <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                      <div className="text-xs font-medium text-slate-500">فشل</div>
                      <div className="mt-1 text-lg font-bold text-rose-300">{Number(campaign.failedCount ?? 0)}</div>
                    </div>
                    <div className="rounded-xl border border-slate-700/20 bg-slate-950/30 p-3">
                      <div className="text-xs font-medium text-slate-500">مرسل</div>
                      <div className="mt-1 text-lg font-bold text-white">{Number(campaign.sentCount ?? 0)}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setPreviewCampaign(campaign)} className="rounded-lg border border-slate-600 hover:border-slate-500 px-3 py-2 text-xs font-medium text-slate-200 transition-colors flex-1">تفاصيل</button>
                    <button
                      onClick={() => executeCampaign.mutate(campaign.id)}
                      disabled={executeCampaign.isPending || campaign.status === 'sending'}
                      className="rounded-lg border border-emerald-700/40 hover:border-emerald-600/60 bg-emerald-950/10 px-3 py-2 text-xs font-medium text-emerald-200 transition-colors flex-1 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {executeCampaign.isPending ? 'جارٍ الإرسال...' : 'إرسال للطابور'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="لا توجد حملات بعد"
            description="ابدأ من أفضل فرصة اليوم أو من بناء الحملة خطوة بخطوة"
            action={
              <button onClick={() => setActiveSection('campaigns')} className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-bold text-white transition-colors">
                ابدأ بناء حملة
              </button>
            }
          />
        )}
      </SectionShell>
    </div>
  );

  const renderCurrentSection = () => {
    if (activeSection === 'overview') return renderOverview();
    if (activeSection === 'customers') return renderCustomers();
    if (activeSection === 'coupons') return renderCoupons();
    if (activeSection === 'campaigns') return renderCampaigns();
    if (activeSection === 'audience') return renderAudience();
    return renderPerformance();
  };
  const marketingReviewContext = routeHandoffReviewContext?.targetModule === 'marketing' && routeHandoffReviewContext.handoffId !== dismissedHandoffId
    ? routeHandoffReviewContext
    : null;

  return (
    <>
      <ModuleShell
        title="التسويق"
        subtitle="نظام قرار تسويقي يوضح ماذا نفعل الآن، ومن نستهدف، وما أثر القرار قبل تنفيذه"
      >
        <div dir="rtl" className="space-y-6 text-right">
          {marketingReviewContext ? (
            <HandoffReviewContextPanel
              handoffReviewContext={marketingReviewContext}
              onDismiss={() => setDismissedHandoffId(marketingReviewContext.handoffId)}
            />
          ) : null}

          {/* Quick KPI Banner - Minimal and Clean */}
          <div className="grid gap-4 md:grid-cols-4">
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">الحملات الحالية</div>
              <div className="mt-2 text-3xl font-bold text-white">{campaigns.length}</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">خطر الانقطاع</div>
              <div className="mt-2 text-3xl font-bold text-amber-300">{customerSummary?.highRiskCustomers ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">قابلون للاستهداف</div>
              <div className="mt-2 text-3xl font-bold text-emerald-300">{customerSummary?.eligibleCustomers ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-slate-700/30 bg-slate-900/40 p-5">
              <div className="text-xs font-medium text-slate-500">متوسط الثقة</div>
              <div className="mt-2 text-3xl font-bold text-cyan-300">{customerSummary ? `${Math.round(customerSummary.averageConfidenceScore)}%` : '0%'}</div>
            </div>
          </div>

          {/* Alert Panel */}
          {(campaignsQuery.error || productsQuery.error || audienceEstimateQuery.error || customerMemoryQuery.error || growthOverviewQuery.error) ? (
            <AlertPanel tone="error">
              تعذر تحميل جزء من بيانات التسويق. يمكنك المتابعة في الأقسام التي تعمل ثم إعادة المحاولة لاحقًا.
            </AlertPanel>
          ) : null}

          {statusMessage ? <AlertPanel tone="success">{statusMessage}</AlertPanel> : null}

          {/* Navigation Tabs - Enhanced Design */}
          <div className="sticky top-3 z-20">
            <div className="rounded-[24px] border border-slate-700/30 bg-slate-950/95 p-3 backdrop-blur-md shadow-lg shadow-black/50">
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                {sectionTabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveSection(tab.id)}
                    className={`min-w-[9.5rem] rounded-xl border px-3 py-2.5 text-right transition-all ${
                      activeSection === tab.id
                        ? 'border-emerald-500/50 bg-emerald-950/30 text-emerald-100 shadow-lg shadow-emerald-600/20'
                        : 'border-slate-700/30 bg-slate-900/40 text-slate-300 hover:border-slate-600/50 hover:bg-slate-900/60'
                    }`}
                  >
                    <div className="font-semibold text-sm">{tab.label}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{tab.hint}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <div className="relative">
            {renderCurrentSection()}
          </div>
        </div>
      </ModuleShell>

      {/* Customer Detail Drawer */}
      {selectedCustomerId ? (
        <CustomerDrawer
          profile={customerDrawerQuery.data}
          coupon={customerDrawerCouponQuery.data}
          loading={customerDrawerQuery.isLoading || customerDrawerCouponQuery.isLoading}
          onClose={() => setSelectedCustomerId(null)}
        />
      ) : null}

      {/* Campaign Queue Preview Drawer */}
      {previewCampaign ? (
        <QueuePreviewDrawer
          campaign={previewCampaign}
          onClose={() => setPreviewCampaign(null)}
          onOpenWhatsAppCenter={() => {
            const campaignId = previewCampaign.id;
            setPreviewCampaign(null);
            navigate('/whatsapp-center', { state: { campaignId, source: 'marketing' } });
          }}
        />
      ) : null}
    </>
  );
}
