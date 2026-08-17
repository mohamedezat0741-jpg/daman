export interface CampaignExecutionRecord {
  campaignId: string;
  customerId: string;
  sentAt: Date;
  openedAt?: Date;
  convertedAt?: Date;
  orderValue?: number;
  discount?: number;
  profitImpact?: number;
  feedbackScore?: number;
}

export interface CampaignLearning {
  campaignId: string;
  totalSent: number;
  openRate: number;
  conversionRate: number;
  averageOrderValue: number;
  totalRevenue: number;
  totalProfit: number;
  marginImpact: number;
  discountEffectiveness: number;
  recommendedAdjustments: string[];
}

/**
 * CampaignMemoryService
 * تتبع تنفيذ الحملات والتعلم من النتائج لتحسين الحملات المستقبلية
 */
export class CampaignMemoryService {
  private records: Map<string, CampaignExecutionRecord[]> = new Map();
  private learnings: Map<string, CampaignLearning> = new Map();

  /**
   * سجل إرسال الحملة
   */
  recordCampaignSent(campaignId: string, customerIds: string[]): void {
    for (const customerId of customerIds) {
      const key = `${campaignId}`;
      const existing = this.records.get(key) || [];
      existing.push({
        campaignId,
        customerId,
        sentAt: new Date()
      });
      this.records.set(key, existing);
    }
  }

  /**
   * سجل فتح الحملة من العميل
   */
  recordCampaignOpened(campaignId: string, customerId: string): void {
    const records = this.records.get(campaignId) || [];
    const record = records.find((r) => r.customerId === customerId);
    if (record) {
      record.openedAt = new Date();
    }
  }

  /**
   * سجل تحويل (شراء) من الحملة
   */
  recordCampaignConversion(
    campaignId: string,
    customerId: string,
    orderValue: number,
    discount: number,
    profitImpact: number
  ): void {
    const records = this.records.get(campaignId) || [];
    const record = records.find((r) => r.customerId === customerId);
    if (record) {
      record.convertedAt = new Date();
      record.orderValue = orderValue;
      record.discount = discount;
      record.profitImpact = profitImpact;
    }
  }

  /**
   * حساب الدروس المستفادة من الحملة
   */
  analyzeCampaign(campaignId: string): CampaignLearning | null {
    const records = this.records.get(campaignId);
    if (!records || !records.length) return null;

    const opened = records.filter((r) => r.openedAt).length;
    const converted = records.filter((r) => r.convertedAt).length;
    const totalRevenue = records.reduce((sum, r) => sum + (r.orderValue || 0), 0);
    const totalProfit = records.reduce((sum, r) => sum + (r.profitImpact || 0), 0);
    const totalDiscount = records.reduce((sum, r) => sum + (r.discount || 0), 0);
    const averageOrderValue = converted > 0 ? totalRevenue / converted : 0;
    const marginImpact = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const discountEffectiveness = totalDiscount > 0 ? (totalProfit / totalDiscount) * 100 : 0;

    const recommendations: string[] = [];
    if (opened / records.length < 0.2) recommendations.push('معدل الفتح منخفض - قد تحتاج لتحسين الموضوع');
    if (converted / opened < 0.05) recommendations.push('معدل التحويل منخفض - قد تحتاج لعرض أفضل');
    if (marginImpact < 20) recommendations.push('الهامش منخفض - قد تحتاج لخصم أقل');
    if (discountEffectiveness < 100) recommendations.push('الخصم غير فعال - قد تحتاج لتعديل المبلغ');

    const learning: CampaignLearning = {
      campaignId,
      totalSent: records.length,
      openRate: records.length > 0 ? opened / records.length : 0,
      conversionRate: opened > 0 ? converted / opened : 0,
      averageOrderValue,
      totalRevenue,
      totalProfit,
      marginImpact,
      discountEffectiveness,
      recommendedAdjustments: recommendations
    };

    this.learnings.set(campaignId, learning);
    return learning;
  }

  /**
   * احصل على الدروس المستفادة من حملة
   */
  getCampaignLearning(campaignId: string): CampaignLearning | null {
    return this.learnings.get(campaignId) || null;
  }

  /**
   * احصل على جميع الدروس المستفادة
   */
  getAllLearnings(): CampaignLearning[] {
    return Array.from(this.learnings.values());
  }

  /**
   * احصل على أفضل الممارسات من الحملات السابقة
   */
  getBestPractices(): {
    bestOpenRate: number;
    bestConversionRate: number;
    bestMarginPercentage: number;
    mostEffectiveDiscountRange: string;
  } {
    const learnings = Array.from(this.learnings.values());
    if (!learnings.length) {
      return {
        bestOpenRate: 0.25,
        bestConversionRate: 0.05,
        bestMarginPercentage: 30,
        mostEffectiveDiscountRange: '5-15%'
      };
    }

    const bestOpenRate = Math.max(...learnings.map((l) => l.openRate));
    const bestConversionRate = Math.max(...learnings.map((l) => l.conversionRate));
    const bestMarginPercentage = Math.max(...learnings.map((l) => l.marginImpact));

    return {
      bestOpenRate,
      bestConversionRate,
      bestMarginPercentage,
      mostEffectiveDiscountRange: '5-15%'
    };
  }
}
