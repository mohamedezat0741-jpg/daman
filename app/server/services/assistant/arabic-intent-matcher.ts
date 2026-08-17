import { AssistantIntentRegistry, type AssistantIntent } from './assistant-intent-registry.js';

export interface MatchResult {
  intent: AssistantIntent | null;
  confidence: number;
  matchedKeyword: string | null;
}

const EGYPTIAN_WORDS = new Map<string, string>([
  ['هات', 'اعرض'],
  ['وريني', 'اعرض'],
  ['فين', 'موقع'],
  ['النهارده', 'اليوم'],
  ['النهاردة', 'اليوم'],
  ['النهاردي', 'اليوم'],
  ['داه', 'هذا'],
  ['ده', 'هذا'],
  ['دا', 'هذا'],
  ['دي', 'هذه']
]);

export class ArabicIntentMatcher {
  constructor(private readonly registry: AssistantIntentRegistry) {}

  normalizeArabicText(text: string): string {
    let normalized = String(text ?? '').trim();
    if (!normalized) return '';

    normalized = normalized
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/\u0640/g, '')
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .toLowerCase();

    return normalized
      .replace(/[^\p{L}\p{N}_#/@.+-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .split(' ')
      .map((word) => EGYPTIAN_WORDS.get(word) ?? word)
      .join(' ')
      .trim();
  }

  splitWords(text: string): string[] {
    return this.normalizeArabicText(text)
      .split(/\s+/)
      .map((word) => word.trim())
      .filter(Boolean);
  }

  matchIntent(text: string): MatchResult {
    const normalized = this.normalizeArabicText(text);
    const words = new Set(this.splitWords(normalized));
    let best: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };

    const codexPlanIntent = this.registry.getIntent('developer.plan_codex_fix');
    if (codexPlanIntent) {
      const codexPlanTriggers = [
        'حلل المشكلة واكتب خطة',
        'حلل المشكلة واكتب خطة ل codex',
        'جهز خطة ل codex',
        'خطة ل codex',
        'خطة codex'
      ];
      for (const trigger of codexPlanTriggers) {
        if (normalized.includes(this.normalizeArabicText(trigger))) {
          return { intent: codexPlanIntent, confidence: 0.99, matchedKeyword: trigger };
        }
      }
    }

    const marketingIntelligenceWords = [
      'ما أفضل حملة الآن',
      'ما افضل حملة الان',
      'هل أعمل حملة الآن',
      'هل اعمل حملة الان',
      'ما أفضل جمهور للتسويق',
      'ما افضل جمهور للتسويق',
      'ما العملاء المناسبون لحملة',
      'ما الفرص التسويقية',
      'ما توصيات التسويق',
      'ما قرارات التسويق',
      'ما تنبيهات التسويق',
      'ما الحملات التي يجب تجنبها',
      'اعطني ملخص التسويق',
      'ملخص التسويق',
      'حوّل فرصة التسويق إلى خطة',
      'حول فرصة التسويق إلى خطة',
      'حوّل قرار التسويق إلى خطة',
      'حول قرار التسويق إلى خطة'
    ];
    if (marketingIntelligenceWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestMarketing: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('marketing_intelligence.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestMarketing.confidence) {
          bestMarketing = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestMarketing.confidence >= 0.42) return bestMarketing;
    }

    const customerIntelligenceWords = [
      'من أهم العملاء',
      'من اهم العملاء',
      'أهم العملاء',
      'اهم العملاء',
      'من أكبر العملاء',
      'من العملاء VIP',
      'عملاء VIP',
      'العملاء VIP',
      'العملاء المهمين',
      'من العملاء المعرضين للتوقف',
      'العملاء المعرضين للتوقف',
      'عملاء خطر التوقف',
      'من يجب متابعته',
      'من العملاء الذين يجب متابعتهم',
      'عملاء يحتاجون متابعة',
      'ما توصيات العملاء',
      'توصيات العملاء',
      'ما قرارات العملاء',
      'قرارات العملاء',
      'اعطني ملخص العملاء',
      'ملخص العملاء',
      'حوّل قرار العميل إلى خطة',
      'حول قرار العميل إلى خطة',
      'حوّل قرار العميل لخطة'
    ];
    if (customerIntelligenceWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestCustomer: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('customer_intelligence.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestCustomer.confidence) {
          bestCustomer = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestCustomer.confidence >= 0.42) return bestCustomer;
    }

    const workforceWords = [
      'من أفضل موظف',
      'من افضل موظف',
      'أفضل موظف',
      'افضل موظف',
      'من أضعف موظف',
      'من اضعف موظف',
      'أضعف موظف',
      'اضعف موظف',
      'من يستحق مكافأة',
      'مين يستحق مكافأة',
      'من يحتاج تدريب',
      'مين محتاج تدريب',
      'من لديه خطر غياب',
      'خطر غياب',
      'من لديه مشكلة في الكاش',
      'مشكلة في الكاش',
      'فرق كاش',
      'تسليم الشفت',
      'ما توصيات الموظفين',
      'توصيات الموظفين',
      'ما قرارات الموظفين',
      'قرارات الموظفين',
      'اعطني ملخص الموظفين',
      'ملخص الموظفين',
      'حوّل قرار الموظف إلى خطة',
      'حول قرار الموظف إلى خطة',
      'حوّل قرار الموظف لخطة'
    ];
    if (workforceWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestWorkforce: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('workforce.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestWorkforce.confidence) {
          bestWorkforce = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestWorkforce.confidence >= 0.42) return bestWorkforce;
    }

    const aiAssistWords = [
      'اكتب تقرير إداري',
      'اكتب تقرير اداري',
      'حسّن رسالة حملة',
      'حسن رسالة حملة',
      'جهز prompt ل codex',
      'جهز برومبت ل codex',
      'اشرح القرار',
      'لخص المخاطر',
      'اكتب مراجعة موظف',
      'اكتب تقييم موظف',
      'marketing copy',
      'codex prompt'
    ];
    if (aiAssistWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestAi: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('ai_assist.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestAi.confidence) {
          bestAi = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestAi.confidence >= 0.42) return bestAi;
    }

    const executiveCopilotWords = [
      'كيف حال الشركة',
      'قيّم الشركة',
      'قيم الشركة',
      'ماذا أفعل الآن',
      'ماذا افعل الان',
      'ما أخطر مشكلة',
      'ما اخطر مشكله',
      'ما أهم 3 مخاطر',
      'ما اهم 3 مخاطر',
      'ما أهم 3 فرص',
      'ما اهم 3 فرص',
      'لماذا النظام قلق',
      'ما القرار الأفضل',
      'ما القرار الأفضل الآن',
      'ما القرار الافضل',
      'اشرح لي القرار',
      'اعطني ملخص تنفيذي',
      'أعطني ملخص تنفيذي',
      'ما الذي يحتاج انتباهي',
      'ما الذي يحتاج انتباهي اليوم'
    ];
    if (executiveCopilotWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestCopilot: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('executive_final.') || item.intentKey.startsWith('executive_copilot.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestCopilot.confidence) {
          bestCopilot = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestCopilot.confidence >= 0.42) return bestCopilot;
    }

    const graphWords = [
      'اشرح لي المشكلة بالكامل',
      'اشرح المشكلة كاملة',
      'اعرض سلسلة الأسباب',
      'سلسلة الأسباب',
      'ما علاقة المورد بالمشكلة',
      'كيف وصلنا لهذا القرار',
      'اشرح القرار خطوة بخطوة',
      'اعرض graph للمنتج',
      'اعرض جراف للمنتج',
      'اعرض graph للمورد',
      'اعرض جراف للمورد',
      'decision graph',
      'product graph',
      'supplier graph',
      'risk chain'
    ];
    if (graphWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestGraph: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_graph.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestGraph.confidence) {
          bestGraph = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestGraph.confidence >= 0.42) return bestGraph;
    }

    const decisionWords = [
      'ما أفضل قرار الآن',
      'ما افضل قرار الان',
      'ما أفضل قرار للمخزون',
      'ما افضل قرار للمخزون',
      'ما أفضل قرار للموردين',
      'ما افضل قرار للموردين',
      'ما القرار الأعلى تأثيرا',
      'ما القرار الاعلى تاثيرا',
      'ما البدائل المتاحة',
      'اعرض بدائل القرار',
      'حوّل القرار إلى خطة',
      'حول القرار إلى خطة'
    ];
    if (decisionWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestDecision: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_decision.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestDecision.confidence) {
          bestDecision = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestDecision.confidence >= 0.42) return bestDecision;
    }

    const rootCauseWords = [
      'لماذا المخزون سيء',
      'ما سبب المشاكل',
      'لماذا الصحة العامة منخفضة',
      'ما السبب الرئيسي للمخاطر',
      'لماذا توجد تنبيهات كثيرة',
      'سبب كثرة التنبيهات',
      'سبب مشاكل المخزون'
    ];
    if (rootCauseWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestRootCause: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_root_cause.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestRootCause.confidence) {
          bestRootCause = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestRootCause.confidence >= 0.42) return bestRootCause;
    }

    const alertPriorityWords = [
      'ما أهم التنبيهات الآن',
      'ما اهم التنبيهات الان',
      'اختصر التنبيهات',
      'ما أول 5 تنبيهات مهمة',
      'ما اول 5 تنبيهات مهمة',
      'ما التنبيهات التي يمكن تجاهلها',
      'ما ضغط المخزون الحالي',
      'اعترف بمجموعة تنبيهات',
      'اعترف بمجموعة التنبيهات',
      'تجاهل مجموعة تنبيهات',
      'تجاهل مجموعة التنبيهات'
    ];
    if (alertPriorityWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestAlertPriority: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_alert_priority.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestAlertPriority.confidence) {
          bestAlertPriority = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestAlertPriority.confidence >= 0.42) return bestAlertPriority;
    }

    const alertWords = [
      'ما التنبيهات الحالية',
      'اعرض التنبيهات',
      'ملخص التنبيهات',
      'ما التنبيهات الحرجة',
      'التنبيهات الحرجة',
      'ما أخطر تنبيه الآن',
      'ما اخطر تنبيه الان',
      'هل يوجد خطر عاجل',
      'اعرض تنبيهات المخزون',
      'تنبيهات المخزون',
      'اعترف بالتنبيه',
      'اعترف تنبيه',
      'تجاهل التنبيه',
      'تجاهل تنبيه'
    ];
    if (alertWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestAlert: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_alert.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestAlert.confidence) {
          bestAlert = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestAlert.confidence >= 0.42) return bestAlert;
    }

    const companyBrainWords = [
      'كيف حال الشركة',
      'قيّم الشركة',
      'قيم الشركة',
      'ما أهم المخاطر',
      'ما اهم المخاطر',
      'ما أهم الفرص',
      'ما اهم الفرص',
      'ما أول قرار يجب اتخاذه',
      'ما اول قرار يجب اتخاذه',
      'أول قرار',
      'اول قرار',
      'أعطني ملخص تنفيذي',
      'اعطني ملخص تنفيذي',
      'ملخص تنفيذي'
    ];
    if (companyBrainWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestBrain: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('company_brain.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestBrain.confidence) {
          bestBrain = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestBrain.confidence >= 0.42) return bestBrain;
    }

    const anomalyWords = [
      'ما المشاكل غير الطبيعية الآن',
      'مشاكل غير طبيعية',
      'غير طبيعي',
      'شيء غريب',
      'غريب في المخزون',
      'انخفاض مبيعات',
      'عملاء خطر',
      'موردين خطر',
      'أداءهم غير طبيعي',
      'حوّل المشكلة',
      'حول المشكلة',
      'المشكلة إلى توصية'
    ];
    if (anomalyWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestAnomaly: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_anomaly.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestAnomaly.confidence) {
          bestAnomaly = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestAnomaly.confidence >= 0.42) return bestAnomaly;
    }

    const recommendationWords = [
      'توصية',
      'توصيات',
      'ماذا يجب ان اشتري',
      'ماذا يجب أن أشتري',
      'اعادة طلب',
      'إعادة طلب',
      'تواصل',
      'فرص تسويقية',
      'حوّل التوصية',
      'حول التوصية',
      'التوصية الى خطة',
      'التوصية إلى خطة'
    ];
    if (recommendationWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestRecommendation: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_recommendation.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestRecommendation.confidence) {
          bestRecommendation = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestRecommendation.confidence >= 0.42) return bestRecommendation;
    }

    const forecastWords = ['توقع', 'توقعات', 'سينفد', 'ستنفد', 'نفاد', 'ركود', 'للتوقف', 'churn', 'forecast'];
    if (forecastWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestForecast: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.intentKey.startsWith('business_forecast.'))) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestForecast.confidence) {
          bestForecast = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestForecast.confidence >= 0.42) return bestForecast;
    }

    const planningWords = ['خطط', 'خطة', 'اقترح', 'راجع', 'حلل', 'ملخص', 'رفع سعر', 'راكدة', 'بطيئة'];
    if (planningWords.some((word) => normalized.includes(this.normalizeArabicText(word)))) {
      let bestPlan: MatchResult = { intent: null, confidence: 0, matchedKeyword: null };
      for (const intent of this.registry.getAllIntents().filter((item) => item.planType)) {
        const score = this.scoreIntent(intent, normalized, words);
        if (score.confidence > bestPlan.confidence) {
          bestPlan = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
        }
      }
      if (bestPlan.confidence >= 0.42) return bestPlan;
    }

    const codexDraftIntent = this.registry.getIntent('developer.codex_prompt_draft');
    if (codexDraftIntent) {
      const codexDraftTriggers = [
        'اكتب prompt ل codex',
        'جهز prompt ل codex',
        'prompt ل codex',
        'كود ل codex',
        'نص ل codex',
        'اكتب prompt',
        'جهز prompt'
      ];
      for (const trigger of codexDraftTriggers) {
        if (normalized.includes(this.normalizeArabicText(trigger))) {
          return { intent: codexDraftIntent, confidence: 0.99, matchedKeyword: trigger };
        }
      }
    }

    for (const intent of this.registry.getAllIntents()) {
      const score = this.scoreIntent(intent, normalized, words);
      if (score.confidence > best.confidence) {
        best = { intent, confidence: score.confidence, matchedKeyword: score.matchedKeyword };
      }
    }

    return best.confidence >= 0.42 ? best : { intent: null, confidence: 0, matchedKeyword: null };
  }

  private scoreIntent(intent: AssistantIntent, normalizedText: string, words: Set<string>) {
    let confidence = 0;
    let matchedKeyword: string | null = null;

    for (const example of intent.arabicExamples) {
      const normalizedExample = this.normalizeArabicText(example);
      if (!normalizedExample) continue;
      if (normalizedText === normalizedExample || normalizedText.includes(normalizedExample)) {
        return { confidence: 0.98, matchedKeyword: example };
      }

      const exampleWords = this.splitWords(normalizedExample);
      const overlap = exampleWords.filter((word) => words.has(word)).length;
      if (exampleWords.length > 0) {
        const exampleScore = overlap / Math.max(exampleWords.length, words.size || 1);
        if (exampleScore >= 0.5 && exampleScore + 0.18 > confidence) {
          confidence = Math.min(0.9, exampleScore + 0.18);
          matchedKeyword = example;
        }
      }
    }

    const keywordHits = intent.arabicKeywords.filter((keyword) => {
      const normalizedKeyword = this.normalizeArabicText(keyword);
      return Boolean(normalizedKeyword) && (words.has(normalizedKeyword) || normalizedText.includes(normalizedKeyword));
    });

    if (keywordHits.length > 0) {
      const keywordScore = Math.min(0.88, 0.34 + keywordHits.length * 0.18);
      if (keywordScore > confidence) {
        confidence = keywordScore;
        matchedKeyword = keywordHits[0] ?? null;
      }
    }

    return { confidence, matchedKeyword };
  }
}
