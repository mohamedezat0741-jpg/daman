import type { WhatsAppService } from '../whatsapp.service.js';
import type {
  CustomerIntelligenceProfile,
  MarketingCouponGoal,
  MarketingCouponRecommendation,
  MarketingPersistedCoupon
} from '../../../shared/types/marketing.js';
import { CustomerInsightsService } from './customer-insights.service.js';
import { CouponEngineService } from './coupon-engine.service.js';
import { CampaignMemoryService } from './campaign-memory.service.js';
import { MarketingCouponService } from './marketing-coupon.service.js';

export type MarketingMessageType =
  | 'coupon_offer'
  | 'winback'
  | 'upsell'
  | 'reengagement'
  | 'reminder'
  | 'inventory_alert'
  | 'thank_you'
  | 'follow_up';

export type MarketingMessageTone = 'friendly' | 'urgent' | 'exclusive' | 'value' | 'curious' | 'reliable';
type ArabicMessageStyle = 'formal_short' | 'friendly_short' | 'direct_offer';

export interface GeneratedMarketingMessage {
  customerId: string;
  campaignId?: string | null;
  messageType: MarketingMessageType;
  tone: MarketingMessageTone;
  headline: string;
  body: string;
  text: string;
  summary: string;
  suggestedAction: string;
  reasonInternal: string;
  confidence: number;
  couponCode?: string | null;
  couponRecommendation?: MarketingCouponRecommendation | null;
  variables: Record<string, string | number | null>;
}

export class MessageIntelligenceService {
  constructor(
    private readonly customerInsightsService = new CustomerInsightsService(),
    private readonly couponEngineService = new CouponEngineService(),
    private readonly campaignMemoryService = new CampaignMemoryService(),
    private readonly whatsAppService?: WhatsAppService,
    private readonly marketingCouponService = new MarketingCouponService()
  ) {}

  generateMessageForCustomer(input: {
    customerId: string;
    messageType?: MarketingMessageType;
    couponGoal?: MarketingCouponGoal;
    campaignId?: string | null;
    actorUserId?: string;
    additionalContext?: string;
  }): GeneratedMarketingMessage {
    const profile = this.customerInsightsService.getCustomerIntelligenceProfile(input.customerId);
    if (!profile) throw new Error('العميل غير موجود أو لا يوجد ملف ذاكرة تسويقي صالح');

    const messageType = input.messageType ?? 'coupon_offer';
    const effectiveCouponGoal = this.detectCouponGoal(messageType, input.couponGoal, profile);
    const couponRecommendation = effectiveCouponGoal && input.actorUserId
      ? this.marketingCouponService.autoGenerateCouponForCustomer({
          customerId: input.customerId,
          goal: effectiveCouponGoal,
          campaignId: input.campaignId ?? null,
          actorUserId: input.actorUserId
        })
      : effectiveCouponGoal
        ? this.couponEngineService.generateCouponForCustomer({ customerId: input.customerId, goal: effectiveCouponGoal })
        : null;

    return this.buildGeneratedMessage({
      profile,
      messageType,
      couponRecommendation,
      additionalContext: input.additionalContext ?? '',
      campaignId: input.campaignId ?? null
    });
  }

  async queueSmartWhatsAppMessage(input: {
    customerId: string;
    messageType?: MarketingMessageType;
    couponGoal?: MarketingCouponGoal;
    additionalContext?: string;
    actorUserId: string;
    sourceModule?: string;
    scheduledAt?: string | null;
    campaignId?: string | null;
    messageOverride?: string | null;
  }) {
    if (!this.whatsAppService) throw new Error('خدمة واتساب غير متاحة في MessageIntelligenceService');
    const status = await this.whatsAppService.getStatus();
    if (!status.connected) {
      throw new Error('واتساب غير متصل. تم حفظ الرسالة كمسودة ولم تدخل الطابور.');
    }

    const profile = this.customerInsightsService.getCustomerIntelligenceProfile(input.customerId);
    if (!profile) throw new Error('العميل غير موجود أو لا يوجد ملف ذاكرة تسويقي صالح');

    const phone = profile.memory.whatsapp?.trim() || profile.memory.phone?.trim();
    if (!phone) throw new Error('لا يوجد رقم هاتف صالح لإرسال رسالة واتساب');

    const effectiveGoal = input.couponGoal ?? this.detectCouponGoal(input.messageType ?? 'coupon_offer', input.couponGoal, profile);
    const couponRecommendation: MarketingPersistedCoupon | null = effectiveGoal
      ? this.marketingCouponService.autoGenerateCouponForCustomer({
          customerId: profile.customerId,
          goal: effectiveGoal,
          campaignId: input.campaignId ?? null,
          actorUserId: input.actorUserId
        })
      : null;

    const generatedMessage = this.buildGeneratedMessage({
      profile,
      messageType: input.messageType ?? 'coupon_offer',
      couponRecommendation,
      additionalContext: input.additionalContext ?? '',
      campaignId: input.campaignId ?? null
    });

    const messageBody = input.messageOverride?.trim() || generatedMessage.body;
    const message = {
      ...generatedMessage,
      body: messageBody,
      text: messageBody
    };

    const result = this.whatsAppService.queueMessage({
      phone,
      message: message.body,
      entityType: 'customer',
      entityId: profile.customerId,
      recipientName: profile.memory.name,
      actorUserId: input.actorUserId,
      messageType: input.campaignId ? 'marketing_campaign' : 'marketing',
      sourceModule: input.sourceModule ?? 'marketing.message_intelligence',
      scheduledAt: input.scheduledAt ?? undefined,
      dedupeKey: input.campaignId ? `marketing_campaign:${input.campaignId}:${profile.customerId}` : undefined
    });

    if (input.campaignId) {
      this.campaignMemoryService.recordCampaignSent(input.campaignId, [profile.customerId]);
    }

    if (couponRecommendation) {
      this.marketingCouponService.activateCoupon({ couponId: couponRecommendation.id, actorUserId: input.actorUserId });
    }

    return {
      queueId: result.queueId,
      queuedAt: result.queuedAt,
      deduped: result.deduped,
      message
    };
  }

  getCampaignLearning(campaignId: string) {
    return this.campaignMemoryService.getCampaignLearning(campaignId);
  }

  getAllCampaignLearnings() {
    return this.campaignMemoryService.getAllLearnings();
  }

  private detectCouponGoal(
    messageType: MarketingMessageType,
    explicitGoal: MarketingCouponGoal | undefined,
    profile: CustomerIntelligenceProfile
  ): MarketingCouponGoal | null {
    if (explicitGoal) return explicitGoal;
    if (messageType === 'winback') return 'winback';
    if (messageType === 'upsell') return 'premium_upgrade';
    if (messageType === 'inventory_alert') return 'inventory_flush';
    if (messageType === 'reengagement') return 'basket_expansion';
    if (messageType === 'reminder') return 'margin_safe';
    if (messageType === 'coupon_offer') {
      if (profile.riskLevel === 'high') return 'winback';
      if (profile.valueSegment === 'high') return 'premium_upgrade';
      return 'basket_expansion';
    }
    return null;
  }

  private buildGeneratedMessage(input: {
    profile: CustomerIntelligenceProfile;
    messageType: MarketingMessageType;
    couponRecommendation: MarketingCouponRecommendation | null;
    additionalContext: string;
    campaignId?: string | null;
  }): GeneratedMarketingMessage {
    const { profile } = input;
    const name = profile.memory.name;
    const firstName = name.trim().split(/\s+/)[0] || name;
    const favoriteTarget = profile.memory.favoriteProducts[0]?.name || profile.memory.favoriteCategories[0]?.name || 'منتجات مختارة';
    const lastPurchaseLabel = profile.memory.lastPurchaseAt ? new Date(profile.memory.lastPurchaseAt).toLocaleDateString('ar-EG') : null;
    const tone = this.determineTone(input.messageType);
    const headline = this.buildHeadline(input.messageType, favoriteTarget, profile);
    const couponCode = input.couponRecommendation && 'couponCode' in input.couponRecommendation
      ? String((input.couponRecommendation as MarketingPersistedCoupon).couponCode || '')
      : null;
    const expiryDays = input.couponRecommendation?.expiresAt
      ? Math.max(1, Math.ceil((Date.parse(input.couponRecommendation.expiresAt) - Date.now()) / 86400000))
      : null;
    const expiryText = expiryDays ? `خلال ${expiryDays} أيام` : 'لفترة قصيرة';
    const confidence = Math.round(Math.min(
      Number(profile.memory.confidenceScore ?? 0),
      Number(input.couponRecommendation?.confidenceScore ?? profile.memory.confidenceScore ?? 0)
    ));
    const reasonInternal = [
      `customer=${profile.customerId}`,
      `risk=${profile.memory.inactivityRisk.level}`,
      `segment=${profile.behavioralScore.segment}`,
      `lastPurchase=${lastPurchaseLabel ?? 'none'}`,
      input.couponRecommendation ? `coupon=${couponCode || 'recommendation'}` : 'coupon=none',
      input.additionalContext ? `context=${input.additionalContext.trim()}` : ''
    ].filter(Boolean).join(' | ');

    if (input.couponRecommendation) {
      const coupon = input.couponRecommendation;
      const codeText = couponCode ? `الكود: ${couponCode}` : `خصمك ${coupon.discountValue}%`;
      const style = this.selectMessageStyle(profile, input.messageType, coupon);
      const body = (() => {
        if (style === 'formal_short') {
          return `أستاذ ${firstName}، جهزنا لك عرضًا مناسبًا على ${favoriteTarget} ${expiryText}. ${codeText}`;
        }
        if (style === 'direct_offer') {
          return `عرض مباشر من DAMAN: خصم ${coupon.discountValue}% على ${favoriteTarget} ${expiryText}. ${codeText}`;
        }
        if (input.messageType === 'upsell' || coupon.couponType === 'premium_upgrade_coupon') {
          return `أهلاً ${firstName}، بناءً على آخر مشترياتك عندك عرض مناسب على ${favoriteTarget}. ${codeText}`;
        }
        return `أهلاً ${firstName}، خصصنا لك عرضًا قصيرًا من DAMAN على ${favoriteTarget} ${expiryText}. ${codeText}`;
      })();

      return {
        customerId: profile.customerId,
        campaignId: input.campaignId ?? null,
        messageType: input.messageType,
        tone,
        headline,
        body,
        text: body,
        summary: `${headline} - خصم ${coupon.discountValue}%`,
        suggestedAction: coupon.recommendedMessage,
        reasonInternal,
        confidence,
        couponCode,
        couponRecommendation: coupon,
        variables: {
          name,
          target: favoriteTarget,
          discountValue: coupon.discountValue,
          minBasketValue: coupon.minBasketValue,
          expiryDays: expiryDays ?? null,
          reason: coupon.reason,
          confidenceLevel: coupon.confidenceLevel
        }
      };
    }

    const actionPhrase = profile.nextBestAction || `ترشيح مناسب على ${favoriteTarget}`;
    const body = profile.memory.inactivityRisk.level === 'critical' || profile.memory.inactivityRisk.level === 'high'
      ? `أهلاً ${firstName}، عندك ترشيح مختصر من DAMAN على ${favoriteTarget} لفترة قصيرة.`
      : `أهلاً ${firstName}، اخترنا لك ترشيحًا مناسبًا على ${favoriteTarget}${lastPurchaseLabel ? ` بعد آخر شراء بتاريخ ${lastPurchaseLabel}` : ''}.`;

    return {
      customerId: profile.customerId,
      campaignId: input.campaignId ?? null,
      messageType: input.messageType,
      tone,
      headline,
      body,
      text: body,
      summary: `${headline} ${actionPhrase}`,
      suggestedAction: actionPhrase,
      reasonInternal,
      confidence,
      couponCode: null,
      couponRecommendation: null,
      variables: {
        name,
        target: favoriteTarget,
        lastPurchaseAt: profile.memory.lastPurchaseAt,
        engagementStatus: profile.memory.engagementStatus,
        riskLevel: profile.memory.inactivityRisk.level,
        confidenceLevel: profile.memory.confidenceLevel
      }
    };
  }

  private selectMessageStyle(
    profile: CustomerIntelligenceProfile,
    messageType: MarketingMessageType,
    coupon: MarketingCouponRecommendation
  ): ArabicMessageStyle {
    if (profile.memory.customerType === 'wholesale' || profile.behavioralScore.segment === 'champion') {
      return 'formal_short';
    }
    if (messageType === 'inventory_alert' || coupon.couponType === 'time_limited_coupon' || coupon.couponType === 'inventory_flush_coupon') {
      return 'direct_offer';
    }
    if (profile.memory.inactivityRisk.level === 'critical' || profile.memory.inactivityRisk.level === 'high') {
      return 'friendly_short';
    }
    if (messageType === 'upsell' || coupon.couponType === 'premium_upgrade_coupon') {
      return 'friendly_short';
    }
    return profile.memory.discountSensitivity === 'high' ? 'direct_offer' : 'friendly_short';
  }

  private determineTone(messageType: MarketingMessageType): MarketingMessageTone {
    switch (messageType) {
      case 'winback':
      case 'inventory_alert':
        return 'urgent';
      case 'upsell':
        return 'exclusive';
      case 'reengagement':
      case 'reminder':
        return 'friendly';
      case 'thank_you':
        return 'reliable';
      case 'follow_up':
        return 'curious';
      default:
        return 'value';
    }
  }

  private buildHeadline(messageType: MarketingMessageType, favoriteTarget: string, profile: CustomerIntelligenceProfile) {
    switch (messageType) {
      case 'winback':
        return `عودة مناسبة إلى ${favoriteTarget}`;
      case 'upsell':
        return `ترقية مناسبة لـ ${profile.memory.name}`;
      case 'inventory_alert':
        return `عرض محدود على ${favoriteTarget}`;
      case 'reengagement':
        return 'عودة خفيفة بدون إزعاج';
      case 'reminder':
        return 'تذكير قصير بالعرض';
      case 'thank_you':
        return 'شكر وتقدير';
      case 'follow_up':
        return 'متابعة بعد الشراء';
      default:
        return `عرض خاص لـ ${profile.memory.name}`;
    }
  }
}
