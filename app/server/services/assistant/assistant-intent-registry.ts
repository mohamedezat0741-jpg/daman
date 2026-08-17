export type AssistantChannel = 'telegram' | 'voice' | 'in_app' | 'developer';
export type AssistantModule =
  | 'inventory'
  | 'marketing'
  | 'products'
  | 'suppliers'
  | 'sales'
  | 'finance'
  | 'staff'
  | 'followup'
  | 'runtime'
  | 'developer';

export type RiskLevel =
  | 'LEVEL_0_READ_ONLY'
  | 'LEVEL_1_NAVIGATION'
  | 'LEVEL_2_DRAFT'
  | 'LEVEL_3_CONFIRMATION_REQUIRED'
  | 'LEVEL_4_APPROVAL_REQUIRED'
  | 'LEVEL_5_FORBIDDEN';

export interface AssistantIntent {
  intentKey: string;
  module: AssistantModule;
  arabicExamples: string[];
  arabicKeywords: string[];
  riskLevel: RiskLevel;
  allowedChannels: AssistantChannel[];
  requiresApproval: boolean;
  handlerName: string;
  description: string;
  draftType?: string;
  planType?: string;
}

export interface AssistantRequest {
  channel: AssistantChannel;
  userId?: string;
  chatId?: string | number;
  text: string;
  context?: Record<string, unknown>;
}

export interface AssistantActionPlan {
  requiresApproval: boolean;
  suggestedApprovalType?: string;
  reason: string;
}

export interface AssistantResponse {
  handled: boolean;
  intent: string | null;
  module: AssistantModule | null;
  riskLevel: RiskLevel | null;
  requiresApproval: boolean;
  responseText: string;
  actionPlan?: AssistantActionPlan | null;
  blockedReason?: string | null;
  draftId?: string | null;
  draftType?: string | null;
  planId?: string | null;
  planType?: string | null;
  summary?: string | null;
  findings?: string[] | null;
  recommendations?: string[] | null;
  confidence?: number | null;
  nextAction?: string | null;
  error?: string | null;
}

export interface AssistantHandler {
  handle(request: AssistantRequest): Promise<string | null> | string | null;
}

const PUBLIC_READ_CHANNELS: AssistantChannel[] = ['telegram', 'voice', 'in_app'];
const RUNTIME_READ_CHANNELS: AssistantChannel[] = ['telegram', 'voice', 'in_app', 'developer'];
const DEVELOPER_CHANNELS: AssistantChannel[] = ['developer'];

const readOnlyIntent = (
  intentKey: string,
  module: AssistantModule,
  arabicExamples: string[],
  arabicKeywords: string[],
  handlerName: string,
  description: string,
  allowedChannels: AssistantChannel[] = PUBLIC_READ_CHANNELS
): AssistantIntent => ({
  intentKey,
  module,
  arabicExamples,
  arabicKeywords,
  riskLevel: 'LEVEL_0_READ_ONLY',
  allowedChannels,
  requiresApproval: false,
  handlerName,
  description
});

const planningIntent = (
  intentKey: string,
  module: AssistantModule,
  arabicExamples: string[],
  arabicKeywords: string[],
  description: string,
  planType: string,
  draftType?: string
): AssistantIntent => ({
  intentKey,
  module,
  arabicExamples,
  arabicKeywords,
  riskLevel: 'LEVEL_2_DRAFT',
  allowedChannels: PUBLIC_READ_CHANNELS,
  requiresApproval: true,
  handlerName: 'handleNoOp',
  description,
  planType,
  draftType
});

export const ASSISTANT_INTENTS: AssistantIntent[] = [
  readOnlyIntent(
    'inventory.low_stock',
    'inventory',
    ['هات المخزون الحرج', 'اعرض المنتجات الناقصة', 'وريني المخزون المنخفض'],
    ['مخزون', 'حرج', 'ناقص', 'منخفض', 'خلصان'],
    'handleInventoryLowStock',
    'Read low stock summary'
  ),
  readOnlyIntent(
    'inventory.product_location',
    'inventory',
    ['فين المنتج ده', 'اعرض موقع المنتج', 'وريني مكان السلعة'],
    ['فين', 'موقع', 'مكان', 'رف', 'فرع'],
    'handleInventoryProductLocation',
    'Read product location summary'
  ),
  readOnlyIntent(
    'inventory.dead_stock',
    'inventory',
    ['هات المنتجات الموقوفة', 'اعرض البضاعة الراكدة', 'المخزون الراكد'],
    ['راكد', 'موقوف', 'متحركش', 'قديم', 'ميت'],
    'handleInventoryDeadStock',
    'Read dead stock summary'
  ),
  readOnlyIntent(
    'inventory.latest_movements',
    'inventory',
    ['آخر تحركات المخزون', 'اعرض الحركات الحديثة', 'آخر عمليات المخزون'],
    ['تحركات', 'حركات', 'عمليات', 'آخر', 'اخر'],
    'handleInventoryLatestMovements',
    'Read latest inventory movements'
  ),

  readOnlyIntent(
    'marketing.active_campaigns',
    'marketing',
    ['الحملات النشطة', 'اعرض الحملات الجارية', 'هات الحملات المفعلة'],
    ['حملة', 'حملات', 'نشطة', 'جارية', 'مفعلة'],
    'handleMarketingActiveCampaigns',
    'Read active marketing campaign summary'
  ),
  readOnlyIntent(
    'marketing.coupon_summary',
    'marketing',
    ['ملخص الكوبونات', 'اعرض الكوبونات النشطة', 'حالة الكوبونات'],
    ['كوبون', 'كوبونات', 'قسيمة', 'خصم'],
    'handleMarketingCouponSummary',
    'Read coupon summary'
  ),
  readOnlyIntent(
    'marketing.failed_messages',
    'marketing',
    ['الرسائل الفاشلة', 'اعرض الرسائل غير المرسلة', 'الأخطاء في الرسائل'],
    ['رسائل', 'فاشلة', 'فشل', 'واتساب', 'غير مرسلة'],
    'handleMarketingFailedMessages',
    'Read failed marketing message summary'
  ),

  readOnlyIntent(
    'marketing_intelligence.summary',
    'marketing',
    ['اعطني ملخص التسويق', 'ملخص التسويق', 'اعرض ذكاء التسويق', 'marketing intelligence'],
    ['ملخص التسويق', 'ذكاء التسويق', 'marketing intelligence', 'التسويق'],
    'handleMarketingIntelligenceSummary',
    'Read marketing intelligence summary',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.best_campaign',
    'marketing',
    ['ما أفضل حملة الآن', 'هل أعمل حملة الآن', 'ما القرار التسويقي الأفضل', 'أفضل حملة تسويقية'],
    ['أفضل حملة', 'افضل حملة', 'هل أعمل حملة', 'قرار تسويقي', 'القرار التسويقي الأفضل'],
    'handleMarketingBestCampaign',
    'Read best marketing campaign decision',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.best_audience',
    'marketing',
    ['ما أفضل جمهور للتسويق', 'ما العملاء المناسبون لحملة', 'أفضل جمهور للتسويق', 'جمهور الحملة المناسب'],
    ['أفضل جمهور', 'افضل جمهور', 'جمهور للتسويق', 'العملاء المناسبون لحملة', 'جمهور الحملة'],
    'handleMarketingBestAudience',
    'Read best marketing audience',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.opportunities',
    'marketing',
    ['ما الفرص التسويقية', 'اعرض فرص التسويق', 'ما أكبر فرصة تسويقية'],
    ['الفرص التسويقية', 'فرص التسويق', 'أكبر فرصة تسويقية', 'اكبر فرصة تسويقية'],
    'handleMarketingOpportunities',
    'Read marketing opportunities',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.recommendations',
    'marketing',
    ['ما توصيات التسويق', 'اعرض توصيات التسويق', 'توصيات التسويق'],
    ['توصيات التسويق', 'توصية تسويق', 'marketing recommendations'],
    'handleMarketingRecommendations',
    'Read marketing recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.alerts',
    'marketing',
    ['ما تنبيهات التسويق', 'اعرض تنبيهات التسويق', 'تنبيهات التسويق'],
    ['تنبيهات التسويق', 'تنبيه تسويق', 'marketing alerts'],
    'handleMarketingAlerts',
    'Read marketing alerts',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.decisions',
    'marketing',
    ['ما قرارات التسويق', 'اعرض قرارات التسويق', 'قرارات التسويق'],
    ['قرارات التسويق', 'قرار التسويق', 'marketing decisions'],
    'handleMarketingDecisions',
    'Read marketing decisions',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.avoid_campaigns',
    'marketing',
    ['ما الحملات التي يجب تجنبها', 'أي حملة يجب تجنبها', 'ما الحملات التي يجب تأجيلها'],
    ['تجنب حملة', 'الحملات التي يجب تجنبها', 'تأجيل حملة', 'لا أعمل حملة'],
    'handleMarketingAvoidCampaigns',
    'Read marketing campaigns to avoid',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.convert_opportunity_to_plan',
    'marketing',
    ['حوّل فرصة التسويق إلى خطة', 'حول فرصة التسويق لخطة', 'حوّل فرصة تسويقية إلى خطة'],
    ['حوّل فرصة التسويق إلى خطة', 'حول فرصة التسويق', 'فرصة التسويق إلى خطة', 'فرصة تسويقية إلى خطة'],
    'handleMarketingOpportunityConvertToPlan',
    'Convert marketing opportunity to assistant plan only',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'marketing_intelligence.convert_decision_to_plan',
    'marketing',
    ['حوّل قرار التسويق إلى خطة', 'حول قرار التسويق لخطة', 'حوّل قرار تسويقي إلى خطة'],
    ['حوّل قرار التسويق إلى خطة', 'حول قرار التسويق', 'قرار التسويق إلى خطة', 'قرار تسويقي إلى خطة'],
    'handleMarketingDecisionConvertToPlan',
    'Convert marketing decision to assistant plan only',
    ['telegram', 'in_app']
  ),

  readOnlyIntent(
    'products.search',
    'products',
    ['ابحث عن المنتج', 'اعرض المنتجات', 'هات بيانات المنتج'],
    ['ابحث', 'بحث', 'منتج', 'منتجات', 'سلعة'],
    'handleProductsSearch',
    'Read product search summary'
  ),
  readOnlyIntent(
    'products.profitability',
    'products',
    ['أرباح المنتجات', 'الربحية', 'أكثر المنتجات ربحية'],
    ['ربح', 'ارباح', 'ربحية', 'هامش'],
    'handleProductsProfitability',
    'Read product profitability summary'
  ),
  readOnlyIntent(
    'products.compatibility',
    'products',
    ['توافق المنتجات', 'اعرض الرسم البياني', 'العلاقات بين المنتجات'],
    ['توافق', 'علاقة', 'علاقات', 'رسم', 'compatibility'],
    'handleProductsCompatibility',
    'Read product compatibility graph summary'
  ),
  readOnlyIntent(
    'products.alternatives',
    'products',
    ['بدائل المنتج', 'منتجات مشابهة', 'استبدالات ممكنة'],
    ['بديل', 'بدائل', 'مشابه', 'استبدال'],
    'handleProductsAlternatives',
    'Read product alternatives summary'
  ),
  readOnlyIntent(
    'customer_intelligence.summary',
    'marketing',
    ['اعطني ملخص العملاء', 'ملخص العملاء', 'اعرض ذكاء العملاء'],
    ['ملخص العملاء', 'ذكاء العملاء', 'customer intelligence', 'العملاء'],
    'handleCustomerSummary',
    'Read customer intelligence summary',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.top_customers',
    'marketing',
    ['من أهم العملاء', 'اهم العملاء', 'من أكبر العملاء'],
    ['أهم العملاء', 'اهم العملاء', 'أكبر العملاء', 'top customers'],
    'handleCustomerTopCustomers',
    'Read top customers',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.vip_customers',
    'marketing',
    ['من العملاء VIP', 'اعرض عملاء VIP', 'العملاء المهمين'],
    ['عملاء vip', 'العملاء vip', 'vip customers', 'العملاء المهمين'],
    'handleCustomerVipCustomers',
    'Read VIP customers',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.churn_risks',
    'marketing',
    ['من العملاء المعرضين للتوقف', 'من العملاء المعرضين للفقد', 'عملاء خطر التوقف'],
    ['العملاء المعرضين للتوقف', 'خطر التوقف', 'عملاء خطر', 'churn customers'],
    'handleCustomerChurnRisks',
    'Read customer churn risks',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.followup',
    'marketing',
    ['من يجب متابعته', 'من العملاء الذين يجب متابعتهم', 'عملاء يحتاجون متابعة'],
    ['يجب متابعته', 'يحتاجون متابعة', 'متابعة العملاء', 'followup customers'],
    'handleCustomerFollowup',
    'Read customer follow-up recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.recommendations',
    'marketing',
    ['ما توصيات العملاء', 'اعرض توصيات العملاء', 'توصيات العملاء'],
    ['توصيات العملاء', 'customer recommendations'],
    'handleCustomerRecommendations',
    'Read customer recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.decisions',
    'marketing',
    ['ما قرارات العملاء', 'اعرض قرارات العملاء', 'قرارات العملاء'],
    ['قرارات العملاء', 'customer decisions'],
    'handleCustomerDecisions',
    'Read customer decisions',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'customer_intelligence.convert_decision_to_plan',
    'marketing',
    ['حوّل قرار العميل إلى خطة', 'حول قرار العميل لخطة', 'حوّل قرار العميل لخطة'],
    ['حوّل قرار العميل إلى خطة', 'حول قرار العميل', 'قرار العميل إلى خطة'],
    'handleCustomerDecisionConvertToPlan',
    'Convert customer decision to assistant plan only',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.summary',
    'staff',
    ['اعطني ملخص الموظفين', 'ملخص الموظفين', 'اعرض ذكاء الموظفين'],
    ['ملخص الموظفين', 'ذكاء الموظفين', 'workforce', 'الموظفين'],
    'handleWorkforceSummary',
    'Read workforce intelligence summary',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.top_performer',
    'staff',
    ['من أفضل موظف', 'افضل موظف', 'من أفضل موظف في المبيعات'],
    ['أفضل موظف', 'افضل موظف', 'top staff', 'أفضل العاملين'],
    'handleWorkforceTopPerformer',
    'Read top workforce performers',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.low_performer',
    'staff',
    ['من أضعف موظف', 'اضعف موظف', 'من أقل موظف أداء'],
    ['أضعف موظف', 'اضعف موظف', 'أقل أداء', 'ضعيف الأداء'],
    'handleWorkforceLowPerformer',
    'Read low workforce performers',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.bonus_review',
    'staff',
    ['من يستحق مكافأة', 'مين يستحق مكافأة', 'موظف يستاهل مكافأة'],
    ['يستحق مكافأة', 'يستاهل مكافأة', 'مكافأة', 'bonus'],
    'handleWorkforceBonus',
    'Read bonus review recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.training_review',
    'staff',
    ['من يحتاج تدريب', 'مين محتاج تدريب', 'من يحتاج متابعة'],
    ['يحتاج تدريب', 'محتاج تدريب', 'تدريب', 'training'],
    'handleWorkforceTraining',
    'Read training review recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.attendance_risk',
    'staff',
    ['من لديه خطر غياب', 'مين عنده خطر غياب', 'مخاطر الحضور'],
    ['خطر غياب', 'غياب', 'تأخير', 'الحضور'],
    'handleWorkforceAttendanceRisk',
    'Read attendance risks',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.cash_risk',
    'staff',
    ['من لديه مشكلة في الكاش', 'مشاكل الكاش مع الموظفين', 'فرق كاش الموظفين'],
    ['مشكلة في الكاش', 'فرق كاش', 'تسليم الشفت', 'كاش الموظفين'],
    'handleWorkforceCashRisk',
    'Read workforce cash and shift handover risks',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.recommendations',
    'staff',
    ['ما توصيات الموظفين', 'اعرض توصيات الموظفين', 'توصيات العاملين'],
    ['توصيات الموظفين', 'توصيات العاملين', 'staff recommendations'],
    'handleWorkforceRecommendations',
    'Read workforce recommendations',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.decisions',
    'staff',
    ['ما قرارات الموظفين', 'اعرض قرارات الموظفين', 'قرارات العاملين'],
    ['قرارات الموظفين', 'قرارات العاملين', 'staff decisions'],
    'handleWorkforceDecisions',
    'Read workforce decisions',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'workforce.convert_decision_to_plan',
    'staff',
    ['حوّل قرار الموظف إلى خطة', 'حول قرار الموظف لخطة', 'حوّل قرار العامل إلى خطة'],
    ['حوّل قرار الموظف إلى خطة', 'حول قرار الموظف', 'قرار الموظف إلى خطة'],
    'handleWorkforceDecisionConvertToPlan',
    'Convert workforce decision to assistant plan only',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.company_status',
    'runtime',
    ['كيف حال الشركة', 'قيّم الشركة', 'قيم الشركة'],
    ['كيف حال الشركة', 'حالة الشركة', 'تقييم الشركة', 'executive final'],
    'handleExecutiveFinalCompanyStatus',
    'Read Executive Copilot Final company status',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.next_action',
    'runtime',
    ['ماذا أفعل الآن', 'ما الذي يجب فعله الآن', 'ما الإجراء القادم'],
    ['ماذا أفعل الآن', 'ماذا افعل الان', 'الإجراء القادم', 'الخطوة القادمة', 'next action'],
    'handleExecutiveFinalNextAction',
    'Read Executive Copilot Final next best action',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.top_risks',
    'runtime',
    ['ما أهم 3 مخاطر', 'ما اهم 3 مخاطر', 'ما أهم المخاطر'],
    ['أهم 3 مخاطر', 'اهم 3 مخاطر', 'أهم المخاطر', 'مخاطر الشركة', 'top risks'],
    'handleExecutiveFinalTopRisks',
    'Read Executive Copilot Final top risks',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.top_opportunities',
    'runtime',
    ['ما أهم 3 فرص', 'ما اهم 3 فرص', 'ما أهم الفرص'],
    ['أهم 3 فرص', 'اهم 3 فرص', 'أهم الفرص', 'فرص الشركة', 'top opportunities'],
    'handleExecutiveFinalTopOpportunities',
    'Read Executive Copilot Final top opportunities',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.best_decision',
    'runtime',
    ['ما القرار الأفضل الآن', 'ما أفضل قرار الآن', 'ما القرار الأفضل'],
    ['القرار الأفضل', 'افضل قرار', 'أفضل قرار', 'قرار تنفيذي'],
    'handleExecutiveFinalBestDecision',
    'Read Executive Copilot Final best decision',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.executive_summary',
    'runtime',
    ['اعطني ملخص تنفيذي', 'أعطني ملخص تنفيذي', 'ملخص تنفيذي'],
    ['اعطني ملخص تنفيذي', 'أعطني ملخص تنفيذي', 'ملخص تنفيذي', 'executive summary'],
    'handleExecutiveFinalSummary',
    'Read Executive Copilot Final summary',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_final.attention',
    'runtime',
    ['ما الذي يحتاج انتباهي اليوم', 'ما الذي يحتاج انتباهي', 'أين أركز اليوم'],
    ['يحتاج انتباهي اليوم', 'يحتاج انتباهي', 'أين أركز', 'اين اركز', 'daily brief'],
    'handleExecutiveFinalAttention',
    'Read Executive Copilot Final daily attention items',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'ai_assist.executive_report',
    'runtime',
    ['اكتب تقرير إداري', 'اكتب تقرير اداري', 'حسن الملخص التنفيذي بالذكاء المحلي'],
    ['اكتب تقرير إداري', 'اكتب تقرير اداري', 'تقرير إداري', 'تقرير اداري', 'local ai report'],
    'handleAiExecutiveReport',
    'Generate local AI executive text draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'ai_assist.marketing_copy',
    'marketing',
    ['حسّن رسالة حملة', 'حسن رسالة حملة', 'اكتب صياغة تسويقية'],
    ['حسّن رسالة حملة', 'حسن رسالة حملة', 'رسالة حملة', 'صياغة تسويقية', 'marketing copy'],
    'handleAiMarketingCopy',
    'Generate local AI marketing copy draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'ai_assist.codex_prompt',
    'runtime',
    ['جهز prompt ل Codex', 'جهز برومبت ل Codex', 'اكتب prompt لكودكس'],
    ['جهز prompt ل codex', 'جهز برومبت', 'prompt ل codex', 'codex prompt'],
    'handleAiDeveloperPrompt',
    'Generate local AI developer prompt draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'ai_assist.decision_explanation',
    'runtime',
    ['اشرح القرار', 'اشرح لي القرار', 'اكتب شرح القرار'],
    ['اشرح القرار', 'شرح القرار', 'decision explanation'],
    'handleAiDecisionExplanation',
    'Generate local AI decision explanation draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'ai_assist.risk_narrative',
    'runtime',
    ['لخص المخاطر', 'اكتب ملخص المخاطر', 'اكتب سرد المخاطر'],
    ['لخص المخاطر', 'ملخص المخاطر', 'سرد المخاطر', 'risk narrative'],
    'handleAiRiskNarrative',
    'Generate local AI risk narrative draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'ai_assist.workforce_review',
    'staff',
    ['اكتب مراجعة موظف', 'جهز مراجعة موظف', 'اكتب تقييم موظف'],
    ['اكتب مراجعة موظف', 'مراجعة موظف', 'تقييم موظف', 'workforce review'],
    'handleAiWorkforceReview',
    'Generate local AI workforce review draft only',
    ['telegram', 'in_app', 'developer']
  ),
  readOnlyIntent(
    'executive_copilot.company_status',
    'runtime',
    ['كيف حال الشركة', 'قيّم الشركة', 'قيم الشركة'],
    ['كيف حال الشركة', 'قيّم الشركة', 'قيم الشركة', 'حالة الشركة', 'executive copilot'],
    'handleExecutiveCopilotSummary',
    'Read executive copilot company status',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.next_action',
    'runtime',
    ['ماذا أفعل الآن', 'ما الذي يجب فعله الآن', 'ما الإجراء القادم'],
    ['ماذا أفعل الآن', 'ماذا افعل الان', 'الإجراء القادم', 'الخطوة القادمة', 'next action'],
    'handleExecutiveCopilotNextAction',
    'Read executive copilot next best action',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.top_risk',
    'runtime',
    ['ما أخطر مشكلة', 'ما أخطر مشكلة الآن', 'ما الخطر الأكبر'],
    ['ما أخطر مشكلة', 'ما اخطر مشكله', 'الخطر الأكبر', 'اخطر مشكلة'],
    'handleExecutiveCopilotTopRisk',
    'Read executive copilot top risk',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.concern',
    'runtime',
    ['لماذا النظام قلق', 'لماذا النظام متوتر', 'ما سبب القلق'],
    ['لماذا النظام قلق', 'النظام قلق', 'سبب القلق'],
    'handleExecutiveCopilotConcern',
    'Read executive copilot concern explanation',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.best_decision',
    'runtime',
    ['ما القرار الأفضل', 'ما أفضل قرار الآن', 'ما القرار الأفضل الآن'],
    ['ما القرار الأفضل', 'ما القرار الافضل', 'أفضل قرار', 'افضل قرار'],
    'handleExecutiveCopilotBestDecision',
    'Read executive copilot best decision',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.explain_decision',
    'runtime',
    ['اشرح لي القرار', 'اشرح القرار', 'اشرح لي القرار خطوة بخطوة'],
    ['اشرح لي القرار', 'اشرح القرار', 'شرح القرار'],
    'handleExecutiveCopilotExplainDecision',
    'Read executive copilot decision explanation',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.executive_summary',
    'runtime',
    ['اعطني ملخص تنفيذي', 'أعطني ملخص تنفيذي', 'ملخص تنفيذي'],
    ['اعطني ملخص تنفيذي', 'أعطني ملخص تنفيذي', 'ملخص تنفيذي'],
    'handleExecutiveCopilotSummary',
    'Read executive copilot summary',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'executive_copilot.attention',
    'runtime',
    ['ما الذي يحتاج انتباهي', 'ما يحتاج انتباهي الآن', 'أين أركز الآن'],
    ['ما الذي يحتاج انتباهي', 'يحتاج انتباهي', 'أين أركز', 'اين اركز'],
    'handleExecutiveCopilotAttention',
    'Read executive copilot attention items',
    ['telegram', 'in_app']
  ),
  readOnlyIntent(
    'business_graph.full_problem',
    'runtime',
    ['اشرح لي المشكلة بالكامل', 'اشرح المشكلة كاملة', 'اعرض الصورة الكاملة للمشكلة'],
    ['المشكلة بالكامل', 'المشكلة كاملة', 'الصورة الكاملة', 'اشرح لي المشكلة'],
    'handleGraphFullProblem',
    'Read full knowledge graph problem chain'
  ),
  readOnlyIntent(
    'business_graph.cause_chain',
    'runtime',
    ['اعرض سلسلة الأسباب', 'سلسلة الأسباب', 'اعرض سلسلة المخاطر'],
    ['سلسلة الأسباب', 'سلسلة المخاطر', 'risk chain', 'cause chain'],
    'handleGraphCauseChain',
    'Read knowledge graph cause chains'
  ),
  readOnlyIntent(
    'business_graph.supplier_problem',
    'suppliers',
    ['ما علاقة المورد بالمشكلة', 'علاقة المورد بالمشكلة', 'كيف المورد مرتبط بالمشكلة'],
    ['علاقة المورد', 'المورد بالمشكلة', 'supplier graph', 'supplier problem'],
    'handleGraphSupplierProblem',
    'Read supplier problem graph'
  ),
  readOnlyIntent(
    'business_graph.decision_path',
    'runtime',
    ['كيف وصلنا لهذا القرار', 'اشرح القرار خطوة بخطوة', 'اعرض مسار القرار'],
    ['وصلنا لهذا القرار', 'القرار خطوة بخطوة', 'مسار القرار', 'decision graph'],
    'handleGraphDecisionPath',
    'Read decision graph path'
  ),
  readOnlyIntent(
    'business_graph.product',
    'products',
    ['اعرض Graph للمنتج', 'اعرض جراف للمنتج', 'اعرض علاقة المنتج'],
    ['graph للمنتج', 'جراف للمنتج', 'علاقة المنتج', 'product graph'],
    'handleGraphProduct',
    'Read product graph'
  ),
  readOnlyIntent(
    'business_graph.supplier',
    'suppliers',
    ['اعرض Graph للمورد', 'اعرض جراف للمورد', 'اعرض علاقة المورد'],
    ['graph للمورد', 'جراف للمورد', 'علاقة المورد', 'supplier graph'],
    'handleGraphSupplier',
    'Read supplier graph'
  ),
  readOnlyIntent(
    'business_decision.summary',
    'runtime',
    ['ما أفضل قرار الآن', 'أفضل قرار الآن', 'اعرض القرارات الاستراتيجية'],
    ['أفضل قرار', 'افضل قرار', 'قرارات استراتيجية', 'القرارات الاستراتيجية'],
    'handleDecisionSummary',
    'Read strategic decision summary'
  ),
  readOnlyIntent(
    'business_decision.inventory',
    'inventory',
    ['ما أفضل قرار للمخزون', 'أفضل قرار للمخزون', 'قرار المخزون'],
    ['قرار للمخزون', 'قرار المخزون', 'قرارات المخزون'],
    'handleDecisionInventory',
    'Read inventory strategic decisions'
  ),
  readOnlyIntent(
    'business_decision.suppliers',
    'suppliers',
    ['ما أفضل قرار للموردين', 'أفضل قرار للموردين', 'قرار الموردين'],
    ['قرار للموردين', 'قرار الموردين', 'قرارات الموردين'],
    'handleDecisionSuppliers',
    'Read supplier strategic decisions'
  ),
  readOnlyIntent(
    'business_decision.impact',
    'runtime',
    ['ما القرار الأعلى تأثيرًا', 'أعلى قرار تأثيرًا', 'قرار عالي التأثير'],
    ['الأعلى تأثير', 'اعلى تأثير', 'عالي التأثير', 'قرار تأثير'],
    'handleDecisionImpact',
    'Read highest impact decision'
  ),
  readOnlyIntent(
    'business_decision.alternatives',
    'runtime',
    ['ما البدائل المتاحة', 'اعرض بدائل القرار', 'ما خيارات القرار'],
    ['البدائل المتاحة', 'بدائل القرار', 'خيارات القرار', 'بدائل متاحة'],
    'handleDecisionAlternatives',
    'Read decision alternatives'
  ),
  readOnlyIntent(
    'business_decision.convert_to_plan',
    'runtime',
    ['حوّل القرار إلى خطة', 'حول القرار إلى خطة', 'اعمل خطة من القرار'],
    ['حوّل القرار', 'حول القرار', 'خطة من القرار', 'القرار إلى خطة'],
    'handleDecisionConvertToPlan',
    'Convert strategic decision to assistant plan only'
  ),
  readOnlyIntent(
    'business_root_cause.summary',
    'runtime',
    ['ما سبب المشاكل', 'ما السبب الرئيسي للمخاطر', 'حلل أسباب المشاكل'],
    ['سبب المشاكل', 'السبب الرئيسي', 'اسباب المشاكل', 'أسباب المشاكل', 'المخاطر'],
    'handleRootCauseSummary',
    'Read root cause summary'
  ),
  readOnlyIntent(
    'business_root_cause.inventory',
    'inventory',
    ['لماذا المخزون سيء', 'ما سبب مشاكل المخزون', 'سبب سوء المخزون'],
    ['لماذا المخزون', 'المخزون سيء', 'مشاكل المخزون', 'سوء المخزون'],
    'handleRootCauseInventory',
    'Read inventory root causes'
  ),
  readOnlyIntent(
    'business_root_cause.company',
    'runtime',
    ['لماذا الصحة العامة منخفضة', 'سبب انخفاض صحة الشركة', 'لماذا الشركة منخفضة'],
    ['الصحة العامة منخفضة', 'صحة الشركة', 'انخفاض الصحة', 'الشركة منخفضة'],
    'handleRootCauseCompany',
    'Read company root causes'
  ),
  readOnlyIntent(
    'business_root_cause.risks',
    'runtime',
    ['ما السبب الرئيسي للمخاطر', 'ما سبب المخاطر', 'سبب المخاطر الرئيسي'],
    ['سبب المخاطر', 'السبب الرئيسي للمخاطر', 'مخاطر'],
    'handleRootCauseRisks',
    'Read main risk root cause'
  ),
  readOnlyIntent(
    'business_root_cause.alert_volume',
    'runtime',
    ['لماذا توجد تنبيهات كثيرة', 'سبب كثرة التنبيهات', 'لماذا التنبيهات كثيرة'],
    ['تنبيهات كثيرة', 'كثرة التنبيهات', 'لماذا توجد تنبيهات'],
    'handleRootCauseAlertVolume',
    'Read why alert volume is high'
  ),
  readOnlyIntent(
    'business_alert_priority.summary',
    'runtime',
    ['ما أهم التنبيهات الآن', 'اختصر التنبيهات', 'ملخص أولويات التنبيهات'],
    ['أهم التنبيهات', 'اهم التنبيهات', 'اختصر التنبيهات', 'أولويات التنبيهات', 'اولويات التنبيهات'],
    'handleAlertPrioritySummary',
    'Read prioritized alert groups'
  ),
  readOnlyIntent(
    'business_alert_priority.top_five',
    'runtime',
    ['ما أول 5 تنبيهات مهمة', 'أول خمس تنبيهات مهمة', 'top alerts'],
    ['أول 5', 'اول 5', 'خمس تنبيهات', 'top alerts'],
    'handleAlertPriorityTopFive',
    'Read top five alert groups'
  ),
  readOnlyIntent(
    'business_alert_priority.noise',
    'runtime',
    ['ما التنبيهات التي يمكن تجاهلها', 'اعرض ضوضاء التنبيهات', 'noise alerts'],
    ['يمكن تجاهلها', 'ضوضاء التنبيهات', 'noise alerts', 'hidden alerts'],
    'handleAlertPriorityNoise',
    'Read hidden noise alerts'
  ),
  readOnlyIntent(
    'business_alert_priority.inventory_pressure',
    'inventory',
    ['ما ضغط المخزون الحالي', 'اعرض ضغط المخزون', 'ضغط المخزون الحالي'],
    ['ضغط المخزون', 'ضغط مخزون', 'inventory pressure'],
    'handleAlertPriorityInventoryPressure',
    'Read inventory alert pressure'
  ),
  readOnlyIntent(
    'business_alert_priority.acknowledge_group',
    'runtime',
    ['اعترف بمجموعة تنبيهات', 'اعترف بمجموعة التنبيهات', 'acknowledge alert group'],
    ['اعترف بمجموعة', 'مجموعة تنبيهات', 'ack alert group'],
    'handleAlertGroupAcknowledge',
    'Acknowledge an alert group only'
  ),
  readOnlyIntent(
    'business_alert_priority.dismiss_group',
    'runtime',
    ['تجاهل مجموعة تنبيهات', 'تجاهل مجموعة التنبيهات', 'dismiss alert group'],
    ['تجاهل مجموعة', 'مجموعة تنبيهات', 'dismiss alert group'],
    'handleAlertGroupDismiss',
    'Dismiss an alert group only'
  ),
  readOnlyIntent(
    'business_alert.summary',
    'runtime',
    ['ما التنبيهات الحالية', 'اعرض التنبيهات', 'ملخص التنبيهات'],
    ['تنبيهات', 'التنبيهات الحالية', 'alerts'],
    'handleAlertSummary',
    'Read active business alerts'
  ),
  readOnlyIntent(
    'business_alert.critical',
    'runtime',
    ['ما التنبيهات الحرجة', 'اعرض التنبيهات الحرجة', 'التنبيهات الحرجة'],
    ['تنبيهات حرجة', 'التنبيهات الحرجة', 'critical alerts'],
    'handleAlertCritical',
    'Read critical business alerts'
  ),
  readOnlyIntent(
    'business_alert.top_risk',
    'runtime',
    ['ما أخطر تنبيه الآن', 'هل يوجد خطر عاجل', 'أخطر تنبيه'],
    ['أخطر تنبيه', 'خطر عاجل', 'اخطر تنبيه'],
    'handleAlertTopRisk',
    'Read the most severe active alert'
  ),
  readOnlyIntent(
    'business_alert.inventory',
    'inventory',
    ['اعرض تنبيهات المخزون', 'تنبيهات المخزون', 'ما تنبيهات المخزون'],
    ['تنبيهات المخزون', 'مخزون تنبيه', 'inventory alerts'],
    'handleAlertInventory',
    'Read inventory alerts'
  ),
  readOnlyIntent(
    'business_alert.acknowledge',
    'runtime',
    ['اعترف بالتنبيه', 'تمت مراجعة التنبيه', 'acknowledge alert'],
    ['اعترف بالتنبيه', 'اعترف تنبيه', 'مراجعة التنبيه', 'ack alert'],
    'handleAlertAcknowledge',
    'Acknowledge a business alert only'
  ),
  readOnlyIntent(
    'business_alert.dismiss',
    'runtime',
    ['تجاهل التنبيه', 'اخف التنبيه', 'dismiss alert'],
    ['تجاهل التنبيه', 'تجاهل تنبيه', 'dismiss alert'],
    'handleAlertDismiss',
    'Dismiss a business alert only'
  ),
  readOnlyIntent(
    'company_brain.health',
    'runtime',
    ['كيف حال الشركة', 'قيّم الشركة', 'قيم الشركة'],
    ['حال الشركة', 'قيّم الشركة', 'قيم الشركة', 'صحة الشركة', 'company brain'],
    'handleCompanyBrainHealth',
    'Read company brain health summary'
  ),
  readOnlyIntent(
    'company_brain.risks',
    'runtime',
    ['ما أهم المخاطر', 'ما اهم المخاطر', 'اعرض مخاطر الشركة'],
    ['أهم المخاطر', 'اهم المخاطر', 'مخاطر الشركة', 'risks'],
    'handleCompanyBrainRisks',
    'Read top company risks'
  ),
  readOnlyIntent(
    'company_brain.opportunities',
    'runtime',
    ['ما أهم الفرص', 'ما اهم الفرص', 'اعرض فرص الشركة'],
    ['أهم الفرص', 'اهم الفرص', 'فرص الشركة', 'opportunities'],
    'handleCompanyBrainOpportunities',
    'Read top company opportunities'
  ),
  readOnlyIntent(
    'company_brain.priority',
    'runtime',
    ['ما أول قرار يجب اتخاذه', 'ما اول قرار يجب اتخاذه', 'ما الأولوية الأولى'],
    ['أول قرار', 'اول قرار', 'الأولوية الأولى', 'اولويه', 'priority'],
    'handleCompanyBrainPriority',
    'Read first priority action'
  ),
  readOnlyIntent(
    'company_brain.executive_summary',
    'runtime',
    ['أعطني ملخص تنفيذي', 'اعطني ملخص تنفيذي', 'ملخص تنفيذي'],
    ['ملخص تنفيذي', 'اعطني ملخص', 'أعطني ملخص', 'executive summary'],
    'handleCompanyBrainExecutiveSummary',
    'Read executive company summary'
  ),
  readOnlyIntent(
    'business_anomaly.summary',
    'runtime',
    ['ما المشاكل غير الطبيعية الآن', 'اعرض الحالات الغريبة', 'هل يوجد شيء غير طبيعي'],
    ['مشاكل غير طبيعية', 'غير طبيعي', 'حالات غريبة', 'شيء غريب', 'anomalies'],
    'handleAnomalySummary',
    'Read business anomaly summary'
  ),
  readOnlyIntent(
    'business_anomaly.inventory',
    'inventory',
    ['هل يوجد شيء غريب في المخزون', 'اعرض مشاكل المخزون غير الطبيعية', 'ما الحالات غير الطبيعية في المخزون'],
    ['غريب في المخزون', 'مشاكل المخزون', 'غير طبيعي في المخزون', 'مخزون غريب'],
    'handleAnomalyInventory',
    'Read inventory anomalies'
  ),
  readOnlyIntent(
    'business_anomaly.sales',
    'sales',
    ['هل يوجد انخفاض مبيعات', 'اعرض مشاكل المبيعات غير الطبيعية', 'هل المبيعات فيها شيء غريب'],
    ['انخفاض مبيعات', 'مشاكل المبيعات', 'مبيعات غير طبيعية', 'مبيعات غريبة'],
    'handleAnomalySales',
    'Read sales anomalies'
  ),
  readOnlyIntent(
    'business_anomaly.customers',
    'sales',
    ['هل يوجد عملاء خطر', 'اعرض عملاء خطر', 'ما العملاء الخطر الآن'],
    ['عملاء خطر', 'عميل خطر', 'خطر العملاء', 'عملاء غير طبيعي'],
    'handleAnomalyCustomers',
    'Read customer anomalies'
  ),
  readOnlyIntent(
    'business_anomaly.suppliers',
    'suppliers',
    ['هل يوجد موردين خطر', 'اعرض موردين خطر', 'ما الموردين الخطر الآن'],
    ['موردين خطر', 'مورد خطر', 'خطر الموردين', 'موردين غير طبيعي'],
    'handleAnomalySuppliers',
    'Read supplier anomalies'
  ),
  readOnlyIntent(
    'business_anomaly.staff',
    'staff',
    ['هل يوجد موظفين أداءهم غير طبيعي', 'اعرض مشاكل أداء الموظفين', 'ما الموظفين غير الطبيعيين في الأداء'],
    ['موظفين أداءهم غير طبيعي', 'أداء الموظفين غير طبيعي', 'مشاكل أداء الموظفين', 'موظفين خطر'],
    'handleAnomalyStaff',
    'Read staff anomalies'
  ),
  readOnlyIntent(
    'business_anomaly.convert_to_recommendation',
    'runtime',
    ['حوّل المشكلة إلى توصية', 'حول المشكلة لتوصية', 'اعمل توصية من المشكلة'],
    ['حوّل المشكلة', 'حول المشكلة', 'المشكلة إلى توصية', 'توصية من المشكلة'],
    'handleAnomalyConvertToRecommendation',
    'Convert an anomaly into a recommendation only'
  ),

  readOnlyIntent(
    'business_recommendation.summary',
    'runtime',
    ['ما أهم التوصيات الآن', 'اعرض أهم التوصيات', 'ملخص التوصيات العملية'],
    ['توصيات', 'توصية', 'اهم التوصيات', 'أهم التوصيات', 'recommendations'],
    'handleRecommendationSummary',
    'Read business recommendations summary'
  ),
  readOnlyIntent(
    'business_recommendation.purchase',
    'suppliers',
    ['ماذا يجب أن أشتري', 'ما الذي يجب شراؤه', 'توصيات الشراء القادمة'],
    ['اشتري', 'أشتري', 'شراء', 'اشترى', 'شراؤه', 'توصيات الشراء'],
    'handleRecommendationPurchasing',
    'Read purchasing recommendations'
  ),
  readOnlyIntent(
    'business_recommendation.restock',
    'inventory',
    ['ما المنتجات التي يجب إعادة طلبها', 'اعرض توصيات إعادة الطلب', 'ما المنتجات التي تحتاج إعادة طلب'],
    ['إعادة طلب', 'اعادة طلب', 'تحتاج إعادة', 'توصيات إعادة', 'restock'],
    'handleRecommendationRestock',
    'Read restock recommendations'
  ),
  readOnlyIntent(
    'business_recommendation.customers',
    'sales',
    ['ما العملاء الذين يجب التواصل معهم', 'اعرض توصيات العملاء', 'من العملاء المناسبين للمتابعة'],
    ['العملاء', 'عملاء', 'زبائن', 'التواصل', 'متابعة', 'توصيات العملاء'],
    'handleRecommendationCustomers',
    'Read customer recommendations'
  ),
  readOnlyIntent(
    'business_recommendation.suppliers',
    'suppliers',
    ['ما المورد الأفضل للشراء', 'اعرض توصيات الموردين', 'أفضل مورد للشراء القادم'],
    ['المورد', 'مورد', 'الموردين', 'أفضل مورد', 'افضل مورد'],
    'handleRecommendationSuppliers',
    'Read supplier recommendations'
  ),
  readOnlyIntent(
    'business_recommendation.staff',
    'staff',
    ['ما توصيات الموظفين', 'اعرض توصيات الموظفين', 'ما توصيات الفريق'],
    ['توصيات الموظفين', 'موظفين', 'الموظفين', 'فريق'],
    'handleRecommendationStaff',
    'Read staff recommendations'
  ),
  readOnlyIntent(
    'business_recommendation.marketing',
    'marketing',
    ['ما الفرص التسويقية', 'اعرض فرص التسويق', 'ما فرص الحملات'],
    ['فرص تسويقية', 'الفرص التسويقية', 'تسويق', 'حملات', 'فرص الحملات'],
    'handleRecommendationMarketing',
    'Read marketing recommendation opportunities'
  ),
  readOnlyIntent(
    'business_recommendation.convert_to_plan',
    'runtime',
    ['حوّل التوصية إلى خطة', 'حول التوصية إلى خطة', 'اعمل خطة من التوصية'],
    ['حول التوصية', 'حوّل التوصية', 'التوصية إلى خطة', 'خطة من التوصية'],
    'handleRecommendationConvertToPlan',
    'Convert a recommendation into an assistant plan only'
  ),

  readOnlyIntent(
    'business_forecast.summary',
    'runtime',
    ['اعطني ملخص التوقعات', 'ملخص التوقعات', 'اعرض توقعات الأعمال'],
    ['توقعات', 'توقع', 'ملخص', 'forecast'],
    'handleForecastSummary',
    'Read business forecast summary'
  ),
  readOnlyIntent(
    'business_forecast.stockout',
    'inventory',
    ['ما المنتجات التي ستنفد قريبًا', 'متى سينفد المخزون', 'المنتجات المتوقع نفادها'],
    ['سينفد', 'ستنفد', 'نفاد', 'ينفد', 'مخزون', 'قريبا', 'قريبًا'],
    'handleForecastStockout',
    'Read stockout forecast'
  ),
  readOnlyIntent(
    'business_forecast.dead_stock',
    'products',
    ['ما المنتجات المتوقع ركودها', 'توقع المنتجات الراكدة', 'ما المنتجات الراكدة القادمة'],
    ['ركود', 'راكدة', 'راكد', 'متوقع', 'توقع'],
    'handleForecastDeadStock',
    'Read dead stock forecast'
  ),
  readOnlyIntent(
    'business_forecast.customer_churn',
    'sales',
    ['ما العملاء المعرضين للتوقف', 'العملاء المتوقع توقفهم', 'من العملاء المعرضين للانقطاع'],
    ['عملاء', 'زبائن', 'توقف', 'للتوقف', 'انقطاع', 'churn'],
    'handleForecastCustomerChurn',
    'Read customer churn forecast'
  ),
  readOnlyIntent(
    'business_forecast.suppliers',
    'suppliers',
    ['ما الموردين الأفضل للشراء القادم', 'توقع الموردين للشراء القادم', 'أفضل مورد للشراء القادم'],
    ['موردين', 'الموردين', 'شراء', 'القادم', 'الأفضل', 'افضل'],
    'handleForecastSuppliers',
    'Read supplier purchase forecast'
  ),
  readOnlyIntent(
    'business_forecast.staff',
    'staff',
    ['توقع أداء الموظفين', 'اعرض توقع الموظفين', 'ما توقع أداء الفريق'],
    ['توقع', 'أداء', 'اداء', 'موظفين', 'الموظفين', 'فريق'],
    'handleForecastStaff',
    'Read staff performance forecast'
  ),
  readOnlyIntent(
    'business.memory_overview',
    'runtime',
    ['اعرض ذاكرة الأعمال', 'ملخص ذاكرة النظام', 'ما ذاكرة العمل الحالية'],
    ['ذاكرة', 'memory', 'سجل', 'ملخص'],
    'handleBusinessMemoryOverview',
    'Read business memory overview'
  ),
  readOnlyIntent(
    'business.products_memory',
    'products',
    ['اعرض ذاكرة المنتجات', 'ملخص ذاكرة المنتجات', 'ما ذاكرة المنتجات'],
    ['منتجات', 'ذاكرة', 'inventory', 'memory'],
    'handleBusinessProductsMemory',
    'Read products memory summary'
  ),
  readOnlyIntent(
    'business.stock_risk',
    'inventory',
    ['خطر المخزون', 'اعرض مخاطر المخزون', 'حالة المخزون الخطرة'],
    ['خطر', 'مخاطر', 'مخزون', 'stock'],
    'handleBusinessStockRisk',
    'Read inventory stock risk summary'
  ),
  readOnlyIntent(
    'business.dormant_customers',
    'sales',
    ['العملاء الخاملين', 'العملاء غير النشطين', 'العملاء الراكدين'],
    ['خامل', 'غير نشط', 'زبائن', 'عملاء', 'inactive', 'dormant'],
    'handleBusinessDormantCustomers',
    'Read dormant customers summary'
  ),

  readOnlyIntent(
    'suppliers.balance_summary',
    'suppliers',
    ['رصيد الموردين', 'حسابات الموردين', 'اعرض الأرصدة'],
    ['رصيد', 'ارصدة', 'مورد', 'موردين', 'حساب'],
    'handleSuppliersBalanceSummary',
    'Read supplier balance summary'
  ),
  readOnlyIntent(
    'suppliers.latest_purchases',
    'suppliers',
    ['آخر الشراءات', 'الطلبيات الحديثة', 'اعرض آخر المشتريات'],
    ['شراء', 'مشتريات', 'طلبية', 'طلبيات', 'اخر'],
    'handleSuppliersLatestPurchases',
    'Read latest supplier purchases'
  ),
  readOnlyIntent(
    'suppliers.risk_summary',
    'suppliers',
    ['المخاطر مع الموردين', 'الموردين المشكلة', 'الموردين الخطرين'],
    ['مخاطر', 'خطر', 'مشكلة', 'موردين'],
    'handleSuppliersRiskSummary',
    'Read supplier risk summary'
  ),

  readOnlyIntent(
    'sales.today_summary',
    'sales',
    ['كم مبيعات النهاردة', 'المبيعات اليومية', 'اعرض مبيعات اليوم'],
    ['مبيعات', 'اليوم', 'اليومية', 'النهارده', 'النهاردة'],
    'handleSalesTodaySummary',
    'Read today sales summary'
  ),
  readOnlyIntent(
    'sales.top_products',
    'sales',
    ['أكثر المنتجات مبيعًا', 'أفضل المنتجات', 'الأكثر بيعا'],
    ['اكثر', 'أفضل', 'افضل', 'مبيعا', 'مبيعات', 'منتجات'],
    'handleSalesTopProducts',
    'Read top selling products'
  ),
  readOnlyIntent(
    'sales.top_staff',
    'sales',
    ['أفضل الموظفين', 'أكثر الموظفين مبيعًا', 'أداء الموظفين'],
    ['موظف', 'موظفين', 'افضل', 'أداء', 'اداء'],
    'handleSalesTopStaff',
    'Read top sales staff'
  ),

  readOnlyIntent(
    'finance.today_summary',
    'finance',
    ['الملخص المالي اليوم', 'الأوضاع المالية', 'ملخص الحساب'],
    ['مالي', 'مالية', 'حساب', 'ايراد', 'مصروف'],
    'handleFinanceTodaySummary',
    'Read today finance summary'
  ),
  readOnlyIntent(
    'finance.cashbox_status',
    'finance',
    ['حالة الصندوق', 'رصيد الصندوق', 'أموال الصندوق'],
    ['صندوق', 'خزنة', 'كاش', 'رصيد'],
    'handleFinanceCashboxStatus',
    'Read cashbox status'
  ),

  readOnlyIntent(
    'runtime.health',
    'runtime',
    ['اعرض صحة النظام', 'حالة النظام', 'الصحة'],
    ['صحة', 'حالة', 'نظام', 'health'],
    'handleRuntimeHealth',
    'Read runtime health summary',
    RUNTIME_READ_CHANNELS
  ),
  readOnlyIntent(
    'runtime.events',
    'runtime',
    ['الأحداث الأخيرة', 'آخر الأحداث', 'السجل'],
    ['حدث', 'احداث', 'أحداث', 'سجل', 'events'],
    'handleRuntimeEvents',
    'Read recent runtime events',
    RUNTIME_READ_CHANNELS
  ),
  readOnlyIntent(
    'runtime.backup_status',
    'runtime',
    ['حالة النسخ الاحتياطي', 'آخر نسخة احتياطية', 'النسخ الاحتياطية'],
    ['نسخة', 'نسخ', 'احتياطي', 'backup', 'backups'],
    'handleRuntimeBackupStatus',
    'Read backup status',
    RUNTIME_READ_CHANNELS
  ),

  readOnlyIntent(
    'developer.runtime_errors',
    'developer',
    ['الأخطاء الأخيرة', 'آخر الأخطاء', 'تقرير الأخطاء'],
    ['خطأ', 'اخطاء', 'أخطاء', 'error', 'errors'],
    'handleDeveloperRuntimeErrors',
    'Read recent runtime errors',
    DEVELOPER_CHANNELS
  ),
  readOnlyIntent(
    'developer.latest_migrations',
    'developer',
    ['آخر الميجريشنات', 'الهجرات الأخيرة', 'سجل migrations'],
    ['migration', 'migrations', 'ميجريشن', 'هجرة', 'هجرات'],
    'handleDeveloperLatestMigrations',
    'Read latest migration records',
    DEVELOPER_CHANNELS
  ),
  readOnlyIntent(
    'developer.build_status',
    'developer',
    ['حالة البناء', 'آخر build', 'البناء'],
    ['build', 'بناء', 'تجميع'],
    'handleDeveloperBuildStatus',
    'Read build status note',
    DEVELOPER_CHANNELS
  ),
  readOnlyIntent(
    'developer.generate_codex_prompt',
    'developer',
    ['اكتب prompt ل codex', 'أنشئ prompt للمساعد', 'اقترح prompt'],
    ['prompt', 'codex', 'برومبت', 'اكتب'],
    'handleDeveloperGenerateCodexPrompt',
    'Generate a read-only Codex prompt suggestion',
    DEVELOPER_CHANNELS
  ),
  planningIntent(
    'inventory.plan_reorder',
    'inventory',
    ['خطط إعادة طلب المنتجات الناقصة', 'جهز خطة شراء للمخزون الحرج', 'خطط شراء للمنتجات الناقصة'],
    ['خطط', 'خطة شراء', 'إعادة طلب', 'اعادة طلب', 'منتجات ناقصة', 'مخزون حرج', 'ناقص'],
    'Create an operational reorder plan and safe purchase draft',
    'inventory.plan_reorder',
    'purchase.order_draft'
  ),
  planningIntent(
    'inventory.plan_transfer',
    'inventory',
    ['اقترح تحويل مخزون', 'خطط نقل منتجات من المخزن للفرع'],
    ['تحويل مخزون', 'نقل منتجات', 'المخزن', 'الفرع', 'خطط نقل'],
    'Create an inventory transfer plan and safe draft',
    'inventory.plan_transfer',
    'inventory.transfer_draft'
  ),
  planningIntent(
    'marketing.plan_campaign',
    'marketing',
    ['خطط حملة للعملاء الخاملين', 'اقترح حملة واتساب'],
    ['خطط حملة', 'حملة واتساب', 'عملاء خاملين', 'خاملين', 'اقترح حملة'],
    'Create a marketing campaign plan and safe draft',
    'marketing.plan_campaign',
    'marketing.campaign_draft'
  ),
  planningIntent(
    'create_followup_task_draft',
    'followup',
    ['اقترح مهمة متابعة', 'جهز مسودة مهمة متابعة', 'سجل متابعة لعميل'],
    ['متابعة', 'مهمة متابعة', 'تذكير متابعة', 'follow up', 'followup'],
    'Propose a follow-up task as a draft only — no task is created until approved and manually confirmed',
    'followup.create_task',
    'followup.task_draft'
  ),
  planningIntent(
    'products.plan_price_review',
    'products',
    ['راجع أسعار المنتجات', 'ما المنتجات التي تحتاج رفع سعر'],
    ['راجع أسعار', 'رفع سعر', 'مراجعة سعر', 'تحتاج رفع', 'أسعار المنتجات'],
    'Create a product price review plan and safe draft',
    'products.plan_price_review',
    'products.price_change_draft'
  ),
  planningIntent(
    'products.plan_dead_stock',
    'products',
    ['ما المنتجات الراكدة', 'حلل المنتجات البطيئة'],
    ['منتجات راكدة', 'المنتجات الراكدة', 'منتجات بطيئة', 'البطيئة', 'حلل المنتجات'],
    'Create a dead-stock analysis plan and safe draft',
    'products.plan_dead_stock',
    'products.price_change_draft'
  ),
  planningIntent(
    'purchase.plan_supplier_order',
    'suppliers',
    ['اقترح طلب شراء حسب الموردين', 'جهز خطة شراء بالموردين'],
    ['حسب الموردين', 'خطة شراء بالموردين', 'طلب شراء حسب', 'موردين'],
    'Create a supplier-based purchase plan and safe draft',
    'purchase.plan_supplier_order',
    'purchase.order_draft'
  ),
  planningIntent(
    'finance.plan_cash_summary',
    'finance',
    ['اعمل ملخص مالي', 'حلل السيولة'],
    ['ملخص مالي', 'حلل السيولة', 'السيولة', 'النقدية'],
    'Create a safe financial summary plan',
    'finance.plan_cash_summary',
    'approval.request_draft'
  ),
  planningIntent(
    'staff.plan_performance',
    'staff',
    ['حلل أداء الموظفين', 'اقترح تارجت'],
    ['أداء الموظفين', 'اداء الموظفين', 'تارجت', 'هدف الموظفين'],
    'Create a staff performance plan',
    'staff.plan_performance',
    'approval.request_draft'
  ),
  planningIntent(
    'developer.plan_codex_fix',
    'developer',
    ['حلل المشكلة واكتب خطة إصلاح', 'جهز خطة ل codex', 'حلل المشكلة واكتب خطة ل codex'],
    ['حلل المشكلة', 'خطة إصلاح', 'خطة ل codex', 'خطة codex', 'اكتب خطة'],
    'Create a Codex fix analysis plan and safe prompt draft',
    'developer.plan_codex_fix',
    'developer.codex_prompt_draft'
  ),
  {
    intentKey: 'marketing.draft_campaign',
    module: 'marketing',
    arabicExamples: ['جهز حملة للعملاء الخاملين', 'اعمل مسودة حملة واتساب', 'اقترح حملة للزبائن القدامى'],
    arabicKeywords: ['حملة', 'مسودة', 'واتساب', 'خاملين', 'زبائن', 'عملاء قدامى'],
    riskLevel: 'LEVEL_2_DRAFT',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create a marketing campaign draft',
    draftType: 'marketing.campaign_draft'
  },
  {
    intentKey: 'purchase.draft_order',
    module: 'suppliers',
    arabicExamples: ['جهز طلب شراء للمنتجات الناقصة', 'اعمل مسودة طلب شراء للمورد'],
    arabicKeywords: ['طلب شراء', 'مشتريات', 'مسودة', 'مورد', 'ناقصة', 'نقص'],
    riskLevel: 'LEVEL_2_DRAFT',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create a purchase order draft',
    draftType: 'purchase.order_draft'
  },
  {
    intentKey: 'inventory.draft_transfer',
    module: 'inventory',
    arabicExamples: ['جهز تحويل مخزون', 'اقترح نقل منتجات من المخزن للفرع'],
    arabicKeywords: ['تحويل', 'مخزون', 'نقل', 'فرع', 'منتجات', 'نقل مخزون'],
    riskLevel: 'LEVEL_2_DRAFT',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create an inventory transfer draft',
    draftType: 'inventory.transfer_draft'
  },
  {
    intentKey: 'products.draft_price_change',
    module: 'products',
    arabicExamples: ['اقترح تعديل سعر المنتج', 'جهز مسودة تغيير سعر'],
    arabicKeywords: ['سعر', 'تعديل', 'مسودة', 'منتج', 'تغيير سعر', 'اقتراح'],
    riskLevel: 'LEVEL_2_DRAFT',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create a products price change draft',
    draftType: 'products.price_change_draft'
  },
  {
    intentKey: 'developer.codex_prompt_draft',
    module: 'developer',
    arabicExamples: ['اكتب prompt ل codex يصلح المشكلة', 'جهز أمر ل codex'],
    arabicKeywords: ['prompt', 'codex', 'امر', 'مشكل', 'لاحل', 'اصلاح'],
    riskLevel: 'LEVEL_2_DRAFT',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create a developer codex prompt draft',
    draftType: 'developer.codex_prompt_draft'
  },
  {
    intentKey: 'approval.create_from_draft',
    module: 'runtime',
    arabicExamples: ['اطلب موافقة على المسودة الأخيرة', 'ابعث المسودة للمدير', 'حوّلها لطلب موافقة'],
    arabicKeywords: ['موافقة', 'مسودة', 'طلب موافقة', 'راجع', 'مدير'],
    riskLevel: 'LEVEL_4_APPROVAL_REQUIRED',
    allowedChannels: PUBLIC_READ_CHANNELS,
    requiresApproval: true,
    handlerName: 'handleNoOp',
    description: 'Create approval request from the latest assistant draft'
  }
];

export class AssistantIntentRegistry {
  private readonly intents = new Map<string, AssistantIntent>();

  constructor(intents: AssistantIntent[] = ASSISTANT_INTENTS) {
    for (const intent of intents) {
      this.intents.set(intent.intentKey, intent);
    }
  }

  getIntent(intentKey: string): AssistantIntent | undefined {
    return this.intents.get(intentKey);
  }

  getAllIntents(): AssistantIntent[] {
    return Array.from(this.intents.values());
  }

  getIntentsByModule(module: AssistantModule): AssistantIntent[] {
    return this.getAllIntents().filter((intent) => intent.module === module);
  }

  getIntentsByChannel(channel: AssistantChannel): AssistantIntent[] {
    return this.getAllIntents().filter((intent) => intent.allowedChannels.includes(channel));
  }

  getIntentsByRiskLevel(riskLevel: RiskLevel): AssistantIntent[] {
    return this.getAllIntents().filter((intent) => intent.riskLevel === riskLevel);
  }
}
