import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { AiGenerateResult, AiStatusSummary } from '@shared/types/ipc';
import { AssistantCapabilityCards } from './AssistantCapabilityCards';
import { AssistantAwarenessCards } from './AssistantAwarenessCards';

type AssistantIntentCategory = 'sales' | 'inventory' | 'customers' | 'reports' | 'maintenance' | 'whatsapp' | 'permissions' | 'development' | 'general';

function classifyAssistantIntent(input: string): {
  label: string;
  category: AssistantIntentCategory;
} {
  const text = input.toLowerCase();
  if (/(مبيعات|بيع|فاتورة|sales|invoice)/.test(text)) return { category: 'sales', label: 'المبيعات' };
  if (/(مخزون|منتج|كمية|inventory|stock|product)/.test(text)) return { category: 'inventory', label: 'المخزون' };
  if (/(عميل|عملاء|customer)/.test(text)) return { category: 'customers', label: 'العملاء' };
  if (/(تقرير|تحليل|ملخص|report|summary)/.test(text)) return { category: 'reports', label: 'التقارير' };
  if (/(صيانة|جهاز|repair|maintenance)/.test(text)) return { category: 'maintenance', label: 'الصيانة' };
  if (/(واتساب|رسالة|whatsapp|message)/.test(text)) return { category: 'whatsapp', label: 'واتساب' };
  if (/(صلاحيات|دور|مستخدم|permission|role)/.test(text)) return { category: 'permissions', label: 'الصلاحيات' };
  if (/(كود|باتش|ملف|build|code|patch|file)/.test(text)) return { category: 'development', label: 'التطوير' };
  return { category: 'general', label: 'عام' };
}

function classifyAssistantRisk(input: string): { level: 'safe' | 'caution' | 'danger'; label: string; reason: string } {
  const text = input.toLowerCase();
  if (/(commit|tag|migration|ترحيل|حذف|delete|دفع|payment|مرتجع|إرسال|send|execute|تنفيذ)/.test(text)) {
    return { level: 'danger', label: 'خطر ولا ينفذ تلقائيًا', reason: 'الطلب يحتوي كلمات قد تؤدي إلى إجراء خارجي أو تدميري.' };
  }
  if (/(واتساب|whatsapp|صلاحيات|permission|role|build|باتش|patch)/.test(text)) {
    return { level: 'caution', label: 'يحتاج مراجعة', reason: 'الطلب قد يمس إعدادات أو إجراءات حساسة.' };
  }
  if (/(تحليل|عرض|اقترح|اشرح|analyz|show|suggest|explain)/.test(text)) {
    return { level: 'safe', label: 'آمن للقراءة', reason: 'طلب قراءة/تحليل فقط.' };
  }
  return { level: 'caution', label: 'يحتاج مراجعة', reason: 'غير مصنّف بدقة، يُعرض للمراجعة.' };
}

function getAssistantSuggestedSections(category: AssistantIntentCategory): Array<{ id: string; label: string; reason: string }> {
  switch (category) {
    case 'sales':
    case 'reports':
      return [
        { id: 'executive', label: 'المساعد التنفيذي', reason: 'ملخص الأداء والمبيعات.' },
        { id: 'decisions', label: 'القرارات الاستراتيجية', reason: 'قرارات مقترحة مرتبطة بالأداء.' },
        { id: 'forecast', label: 'ذكاء التوقعات', reason: 'توقعات البيع والمخزون.' }
      ];
    case 'inventory':
      return [
        { id: 'operations', label: 'ملخص العمليات', reason: 'حالة المخزون والعمليات.' },
        { id: 'anomalies', label: 'الحالات غير الطبيعية', reason: 'رصد شذوذ المخزون.' },
        { id: 'recommendations', label: 'التوصيات الذكية', reason: 'توصيات لتحسين المخزون.' }
      ];
    case 'customers':
      return [
        { id: 'customers', label: 'ذكاء العملاء', reason: 'مؤشرات العملاء.' },
        { id: 'activity', label: 'نشاط المساعد', reason: 'آخر النشاطات ذات الصلة.' },
        { id: 'timeline', label: 'الجدول الزمني', reason: 'تسلسل الأحداث.' }
      ];
    case 'whatsapp':
      return [
        { id: 'telegram', label: 'نشاط تيليجرام', reason: 'نشاط القنوات (واتساب ليس تنفيذًا هنا).' },
        { id: 'activity', label: 'نشاط المساعد', reason: 'متابعة النشاط ذي الصلة.' },
        { id: 'review', label: 'اختصارات المراجعة', reason: 'مراجعة قبل أي تشغيل.' }
      ];
    case 'development':
      return [
        { id: 'developer', label: 'مركز المطورين', reason: 'خطط ومسوّدات التطوير.' }
      ];
    case 'permissions':
      return [
        { id: 'review', label: 'اختصارات المراجعة', reason: 'مراجعة الصلاحيات والمخاطر.' },
        { id: 'decisions', label: 'القرارات الاستراتيجية', reason: 'قرارات تتطلب موافقة.' }
      ];
    case 'maintenance':
      return [
        { id: 'service', label: 'ذكاء الصيانة', reason: 'حالة الصيانة والأجهزة.' },
        { id: 'activity', label: 'نشاط المساعد', reason: 'آخر تحديثات الصيانة.' }
      ];
    case 'general':
    default:
      return [
        { id: 'operations', label: 'ملخص العمليات', reason: 'نظرة عامة على النظام.' },
        { id: 'executive', label: 'المساعد التنفيذي', reason: 'ملخص تنفيذي شامل.' }
      ];
  }
}

function buildAssistantSafeNextStep(_category: AssistantIntentCategory, risk: 'safe' | 'caution' | 'danger'): string {
  if (risk === 'danger') return 'هذا الطلب يحتوي على مخاطرة عالية. المساعد سيقترح خطة فقط ولن ينفذ أي شيء.';
  if (risk === 'caution') return 'راجع البيانات أولًا ولا تنفذ أي إجراء إلا بعد تأكيد صريح.';
  return 'ابدأ بمراجعة القسم المقترح واطلب تحليلًا أعمق قبل أي تنفيذ.';
}

function buildAssistantLocalSummary(input: string, category: AssistantIntentCategory, riskLevel: 'safe' | 'caution' | 'danger'): {
  title: string;
  summary: string;
  why: string[];
  nextActions: string[];
  blockedActions: string[];
} {
  const titleByCategory: Record<AssistantIntentCategory, string> = {
    sales: 'مراجعة مبيعات',
    reports: 'مراجعة تقارير',
    inventory: 'مراجعة مخزون',
    customers: 'مراجعة عملاء',
    maintenance: 'مراجعة صيانة',
    whatsapp: 'مراجعة قناة اتصال (آمنة)',
    permissions: 'مراجعة صلاحيات',
    development: 'مراجعة تطويرية (حساسة)',
    general: 'مراجعة عامة آمنة'
  };
  const summaryByCategory: Record<AssistantIntentCategory, string> = {
    sales: 'الطلب يبدو متعلقًا بالمبيعات أو الفواتير، لذلك الأنسب مراجعته من زاوية الأداء والتنبيهات والقرارات.',
    reports: 'الطلب يبدو متعلقًا بالتقارير والتحليل، لذلك الأنسب مراجعته من زاوية الملخصات والقرارات والتوقعات.',
    inventory: 'الطلب يبدو متعلقًا بالمخزون أو المنتجات، لذلك الأفضل البدء بمراجعة العمليات والشذوذ والتوصيات.',
    customers: 'الطلب يبدو متعلقًا بالعملاء، لذلك الأفضل مراجعة مؤشرات العملاء والنشاط والجدول الزمني.',
    maintenance: 'الطلب يبدو متعلقًا بالصيانة أو الأجهزة، لذلك الأفضل مراجعة حالة الصيانة والنشاط ذي الصلة.',
    whatsapp: 'الطلب يلمس قناة اتصال خارجية، لذلك سيتم التعامل معه كمراجعة آمنة فقط بدون إرسال رسائل.',
    permissions: 'الطلب يبدو متعلقًا بالصلاحيات، لذلك يُعامل بحذر ويُراجع عبر المراجعة والقرارات قبل أي تغيير.',
    development: 'الطلب يبدو تطويريًا، لذلك يتم اعتباره عالي الحساسية ولا ينتج عنه أي تعديل ملفات أو أوامر.',
    general: 'الطلب عام، لذلك سيقترح المساعد مسار مراجعة آمن قبل أي خطوة.'
  };
  const riskWhy = riskLevel === 'danger'
    ? 'مستوى الخطر مرتفع، لذلك لن يُنفَّذ أي إجراء تلقائيًا.'
    : riskLevel === 'caution'
      ? 'مستوى الخطر متوسط، لذلك يلزم تأكيد صريح قبل أي إجراء.'
      : 'مستوى الخطر منخفض، والطلب للقراءة والتحليل فقط.';
  const trimmed = input.trim();
  const why = [
    `التصنيف المكتشف محليًا هو «${category}» بناءً على كلمات الطلب${trimmed ? `: «${trimmed.slice(0, 40)}${trimmed.length > 40 ? '…' : ''}»` : ''}.`,
    riskWhy,
    'هذه المرحلة للقراءة والتحليل المحلي فقط ولا تستدعي أي نموذج أو خدمة خارجية.'
  ];
  const nextActions = [
    'راجع القسم المقترح أولًا.',
    'اطلب تحليلًا أضيق لو احتجت تفصيلًا أعمق.',
    'لا تنفذ أي إجراء قبل تأكيد صريح منك.'
  ];
  const blockedActions = [
    'لن يتم إرسال رسائل.',
    'لن يتم تعديل ملفات.',
    'لن يتم تشغيل أوامر.',
    'لن يتم استدعاء نموذج ذكاء اصطناعي.',
    'لن يتم تغيير بيانات النظام.'
  ];
  return { title: titleByCategory[category], summary: summaryByCategory[category], why, nextActions, blockedActions };
}

type AssistantSafetyPreset = 'read_only' | 'review' | 'sensitive';

function getSafetyPresetMeta(preset: AssistantSafetyPreset): { label: string; description: string; warning: string; tone: string } {
  if (preset === 'review') {
    return {
      label: 'مراجعة آمنة',
      description: 'يركز المساعد على مراجعة الطلب وتحديد الخطوة الآمنة التالية.',
      warning: 'أي إجراء يحتاج موافقة صريحة خارج هذه اللوحة.',
      tone: 'مراجعة'
    };
  }
  if (preset === 'sensitive') {
    return {
      label: 'حساس / خطر',
      description: 'يعامل المساعد الطلب كطلب عالي الحساسية حتى لو بدا بسيطًا.',
      warning: 'لن يتم تنفيذ أي شيء، وسيتم عرض التحذيرات بوضوح.',
      tone: 'صارم'
    };
  }
  return {
    label: 'قراءة فقط',
    description: 'يعرض المساعد تحليلًا محليًا دون أي تنفيذ.',
    warning: 'لا توجد أوامر أو تعديلات في هذا الوضع.',
    tone: 'هادئ'
  };
}

type AssistantSafetyDecision = 'allow_read_only' | 'needs_review' | 'blocked';

function buildLocalSafetyReview(input: string, category: AssistantIntentCategory, riskLevel: 'safe' | 'caution' | 'danger', preset: AssistantSafetyPreset): {
  decision: AssistantSafetyDecision;
  label: string;
  summary: string;
  reasons: string[];
  requiredConfirmation: string;
} {
  const riskReason = riskLevel === 'danger'
    ? 'مستوى الخطر المكتشف مرتفع.'
    : riskLevel === 'caution'
      ? 'مستوى الخطر المكتشف متوسط.'
      : 'مستوى الخطر المكتشف منخفض.';
  const presetReason = preset === 'sensitive'
    ? 'وضع الأمان المحلي مضبوط على «حساس / خطر».'
    : preset === 'review'
      ? 'وضع الأمان المحلي مضبوط على «مراجعة آمنة».'
      : 'وضع الأمان المحلي مضبوط على «قراءة فقط».';
  const reasons = [riskReason, presetReason, `هذه المراجعة محلية للعرض فقط ضمن تصنيف «${category}» ولا تستدعي أي خدمة خارجية.`];

  if (riskLevel === 'danger') {
    return {
      decision: 'blocked',
      label: 'ممنوع التنفيذ التلقائي',
      summary: 'هذا الطلب عالي الحساسية، وسيتم التعامل معه كمراجعة محلية فقط.',
      reasons,
      requiredConfirmation: 'يلزم قرار يدوي واضح خارج هذه اللوحة قبل أي خطوة.'
    };
  }
  if (preset === 'sensitive') {
    return {
      decision: 'needs_review',
      label: 'يحتاج مراجعة صارمة',
      summary: 'تم اختيار وضع حساس، لذلك يتم رفع مستوى التحفظ في العرض فقط.',
      reasons,
      requiredConfirmation: 'لا يتم اتخاذ أي إجراء تلقائيًا.'
    };
  }
  if (riskLevel === 'caution') {
    return {
      decision: 'needs_review',
      label: 'يحتاج مراجعة',
      summary: 'الطلب يحتاج مراجعة قبل أي خطوة لاحقة.',
      reasons,
      requiredConfirmation: 'اطلب تأكيدًا صريحًا قبل أي إجراء.'
    };
  }
  return {
    decision: 'allow_read_only',
    label: 'مسموح للقراءة فقط',
    summary: 'يمكن عرض تحليل محلي آمن دون أي تنفيذ.',
    reasons,
    requiredConfirmation: 'لا يوجد تنفيذ داخل هذه المرحلة.'
  };
}

// Phase 19: smallest local guard — allow AI draft for safe, general customer message drafts only.
// Returns true only for a general draft/follow-up wording request with no sensitive data and no execution intent.
function isSafeCustomerDraftRequest(text: string): boolean {
  const value = text.toLowerCase();
  const blocked = /(رقم هاتف|هاتف|تليفون|عنوان|رصيد|دين|مديونية|فاتورة|خصم|سعر|دفع|تحصيل|تحويل|إرسال|ابعت|واتساب|sms|حفظ|تعديل|حذف|اعتماد|تنفيذ|apply|approve|commit|tag|أمر|تشغيل|inventory|finance|pos|supplier|customer balance)/i;
  if (blocked.test(value)) return false;
  const draftIntent = /(مسودة|رسالة|متابعة|رد|صياغة|اكتب)/.test(value);
  const customerHint = /(العميل|العملاء|طلبه|التواصل|customer)/.test(value);
  return draftIntent && customerHint;
}

export function IntelligentAssistantPanel({ aiStatus }: { aiStatus?: AiStatusSummary }) {
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantResponse, setAssistantResponse] = useState('');
  const [responseAt, setResponseAt] = useState('');
  const [copied, setCopied] = useState(false);
  const [intent, setIntent] = useState<ReturnType<typeof classifyAssistantIntent> | null>(null);
  const [risk, setRisk] = useState<ReturnType<typeof classifyAssistantRisk> | null>(null);
  const [suggestedSections, setSuggestedSections] = useState<ReturnType<typeof getAssistantSuggestedSections>>([]);
  const [safeNextStep, setSafeNextStep] = useState('');
  const [assistantSummary, setAssistantSummary] = useState<ReturnType<typeof buildAssistantLocalSummary> | null>(null);
  const [safetyPreset, setSafetyPreset] = useState<AssistantSafetyPreset>('read_only');
  const [safetyReview, setSafetyReview] = useState<ReturnType<typeof buildLocalSafetyReview> | null>(null);
  const [assistantHistory, setAssistantHistory] = useState<Array<{ id: string; input: string; category: string; risk: string; createdAt: string; topSection: string; safeStep: string }>>([]);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micArmed, setMicArmed] = useState(false);
  const [micExpiresAt, setMicExpiresAt] = useState(0);
  const [micArmPending, setMicArmPending] = useState(false);
  const [micArmError, setMicArmError] = useState<string | null>(null);
  const [micPreviewActive, setMicPreviewActive] = useState(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedBufferReady, setRecordedBufferReady] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [sttDisabledNotice, setSttDisabledNotice] = useState<string | null>(null);
  const [sttChecking, setSttChecking] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [transcriptReviewVisible, setTranscriptReviewVisible] = useState(false);
  const [transcriptSource, setTranscriptSource] = useState<'local_stt' | null>(null);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [transcriptReady, setTranscriptReady] = useState(false);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStartedAtRef = useRef<number>(0);
  const recordedDurationMsRef = useRef<number>(0);
  const recordingMimeTypeRef = useRef<string>('audio/webm');
  const presetMeta = getSafetyPresetMeta(safetyPreset);
  const trimmedAssistantInput = assistantInput.trim();
  const liveDraftCategory = classifyAssistantIntent(trimmedAssistantInput).category;

  const aiDraftMutation = useMutation<AiGenerateResult, Error, string>({
    mutationFn: async (text: string) => {
      const result = await window.daman.aiGenerateAssistantDraft({ text });
      if (!result || result.ok !== true || !result.data) {
        throw new Error(result?.error || 'ai_draft_failed');
      }
      return result.data;
    }
  });

  const aiDraftFnAvailable = typeof window !== 'undefined' && typeof window.daman?.aiGenerateAssistantDraft === 'function';
  const aiDraftDisabledReason = !trimmedAssistantInput
    ? 'اكتب طلبًا أولًا قبل صياغة المسودة.'
    : aiStatus?.enabled !== true
      ? 'مزود الذكاء غير مفعّل في الإعدادات.'
      : risk?.level === 'danger'
        ? 'الطلب مصنّف كخطر، لذلك توليد المسودة موقوف.'
        : safetyPreset === 'sensitive'
          ? 'وضع الحماية الحساسة يمنع توليد مسودة AI.'
          : safetyReview?.decision === 'blocked'
            ? 'مراجعة الأمان المحلية منعت توليد المسودة.'
            : (liveDraftCategory === 'customers' && !isSafeCustomerDraftRequest(trimmedAssistantInput))
              ? 'طلبات العملاء لا تُرسل للذكاء إلا إذا كانت مسودة عامة بدون بيانات أو تنفيذ.'
              : !aiDraftFnAvailable
                ? 'قناة الصياغة غير متاحة في هذه النسخة.'
                : aiDraftMutation.isPending
                  ? 'جاري صياغة المسودة...'
                  : null;
  const aiDraftEnabled = aiDraftDisabledReason === null;

  const ttsAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const aiDraftText = aiDraftMutation.data?.responseText?.trim() ?? '';
  const canReadAiDraftAloud = Boolean(aiDraftMutation.data)
    && aiDraftMutation.data?.status !== 'failed'
    && ttsAvailable
    && aiDraftText.length > 0
    && safetyPreset !== 'sensitive'
    && safetyReview?.decision !== 'blocked'
    && risk?.level !== 'danger'
    && !isSpeaking;

  const handleReadAiDraftAloud = () => {
    if (!canReadAiDraftAloud) return;
    const text = aiDraftMutation.data?.responseText?.trim() ?? '';
    if (!text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ar-EG';
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleStopReadAloud = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  // Phase 36/38: push-to-talk arms the permission boundary, then (Phase 38) opens an
  // audio-only preview stream from the explicit click. It never records, never saves,
  // never runs speech-to-text, never produces a transcript, never uploads audio.
  const micChannelsAvailable = typeof window !== 'undefined'
    && typeof window.daman?.armAssistantMicPermission === 'function'
    && typeof window.daman?.disarmAssistantMicPermission === 'function'
    && typeof window.daman?.getAssistantMicPermissionState === 'function';

  // Phase 80: transcript review state lives ONLY in the component. Clearing it never touches assistantInput.
  const clearTranscriptReview = () => {
    setTranscriptDraft('');
    setTranscriptReviewVisible(false);
    setTranscriptSource(null);
    setTranscriptError(null);
    setTranscriptReady(false);
  };

  // Phase 80: explicit user action ONLY. Copies the reviewed transcript into the message box. It does NOT
  // call the AI, does NOT send/auto-submit, does NOT execute commands. Promoted text in assistantInput is
  // the user's, so it is NOT cleared by audio/transcript cleanup.
  const useTranscriptInMessage = () => {
    if (!transcriptReady || !transcriptDraft.trim()) return;
    setAssistantInput(transcriptDraft);
    setTranscriptReviewVisible(false);
  };

  // Stops the preview stream tracks immediately and clears the ref. No data is kept.
  // Also tears down any active in-memory recording and drops its buffer.
  const stopMicPreview = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordedBufferReady(false);
    const stream = micStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    micStreamRef.current = null;
    clearTranscriptReview();
    setMicPreviewActive(false);
  };

  // Phase 40: in-memory recording buffer only. No save, no file, no upload, no STT, no AI.
  const clearRecordingBuffer = () => {
    audioChunksRef.current = [];
    setRecordedBufferReady(false);
    recordedDurationMsRef.current = 0;
    recordingStartedAtRef.current = 0;
    setSttDisabledNotice(null);
    clearTranscriptReview();
  };

  // Phase 77: manual-only disabled-STT call. Triggered ONLY by an explicit button click when a buffer is
  // ready; never auto-fired on recording stop and never from a useEffect. It passes the REAL in-memory
  // recording to the LOCAL IPC handler (no upload, no network, no save, no ObjectURL, no playback). The
  // backend stays gated (config.enabled=false, RUNTIME_TRANSPORT_READY=false) so the result is
  // STT_ENGINE_MISSING. It builds no transcript pipeline and never forwards anything to the AI. audioBytes
  // are never stored in state; the Blob/ArrayBuffer are dropped after the call.
  const transcribeRecordingManually = async () => {
    if (sttChecking || isRecording) return;
    if (!recordedBufferReady || audioChunksRef.current.length === 0) {
      setSttDisabledNotice('لا يوجد تسجيل جاهز للتحويل.');
      return;
    }
    const durationMs = recordedDurationMsRef.current;
    if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 60000) {
      setSttDisabledNotice('مدة التسجيل غير صالحة للتحويل.');
      return;
    }
    setSttChecking(true);
    setSttDisabledNotice(null);
    try {
      const mimeType = recordingMimeTypeRef.current || 'audio/webm';
      const blob = new Blob(audioChunksRef.current, { type: mimeType });
      if (blob.size <= 0 || blob.size > 8000000) {
        setSttDisabledNotice('حجم التسجيل غير صالح للتحويل.');
        return;
      }
      const arrayBuffer = await blob.arrayBuffer();
      const result = await window.daman.transcribeLocalAudio({
        source: 'assistant_voice_buffer',
        mimeType,
        durationMs,
        sizeBytes: blob.size,
        requestId: `stt-${Date.now()}`,
        createdAt: new Date().toISOString(),
        audioBytes: new Uint8Array(arrayBuffer),
      });
      const data = result.ok ? result.data : undefined;
      if (!result.ok) {
        setSttDisabledNotice('تعذّر تنفيذ التحويل: ' + (result.error || result.code || 'خطأ غير متوقع'));
      } else if (data && data.ok === false) {
        if (data.errorCode === 'STT_ENGINE_MISSING') {
          setSttDisabledNotice('تحويل الصوت إلى نص غير مفعّل بعد');
        } else {
          setSttDisabledNotice('تعذّر التحويل: ' + (data.errorMessage || data.errorCode || 'غير معروف'));
        }
      } else if (data && data.ok === true && typeof data.transcript === 'string' && data.transcript.trim()) {
        // Phase 80 STT success: route the transcript to the REVIEW state ONLY. No AI call, no
        // aiDraftMutation, no sendMessage, no setAssistantInput here, no command execution, no
        // persistence. The user reviews it and explicitly promotes it via useTranscriptInMessage.
        setTranscriptDraft(data.transcript);
        setTranscriptReviewVisible(true);
        setTranscriptSource('local_stt');
        setTranscriptReady(true);
        setTranscriptError(null);
        setSttDisabledNotice(null);
      } else {
        setSttDisabledNotice('تم استلام نتيجة بدون نص قابل للاستخدام.');
      }
    } catch {
      setSttDisabledNotice('تعذّر تنفيذ التحويل.');
    } finally {
      setSttChecking(false);
    }
  };

  const stopRecordingPreviewOnly = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    if (recordingStartedAtRef.current > 0) {
      recordedDurationMsRef.current = Date.now() - recordingStartedAtRef.current;
    }
    setIsRecording(false);
  };

  const startRecordingPreviewOnly = () => {
    setRecordingError(null);
    const stream = micStreamRef.current;
    if (!stream) {
      setRecordingError('افتح الميكروفون أولًا قبل التسجيل المؤقت.');
      return;
    }
    if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
      setRecordingError('التسجيل غير مدعوم في هذه البيئة.');
      return;
    }
    try {
      audioChunksRef.current = [];
      setRecordedBufferReady(false);
      recordedDurationMsRef.current = 0;
      const recorder = new MediaRecorder(stream);
      recordingMimeTypeRef.current = recorder.mimeType || 'audio/webm';
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onstop = () => {
        setRecordedBufferReady(audioChunksRef.current.length > 0);
      };
      mediaRecorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      recorder.start();
      setIsRecording(true);
    } catch {
      setRecordingError('تعذر بدء التسجيل المؤقت.');
      setIsRecording(false);
    }
  };

  const handleArmMicPermission = () => {
    if (!micChannelsAvailable || micArmPending || micArmed) return;
    setMicArmPending(true);
    setMicArmError(null);
    window.daman.armAssistantMicPermission()
      .then((result) => {
        if (!(result?.ok && result.data?.armed)) {
          setMicArmError('تعذّر تجهيز إذن الميكروفون.');
          return undefined;
        }
        setMicArmed(true);
        setMicExpiresAt(Number(result.data.expiresAt) || 0);
        // Mic preview only: audio-only, no video, no recording, no STT.
        return navigator.mediaDevices.getUserMedia({ audio: true, video: false })
          .then((stream) => {
            micStreamRef.current = stream;
            setMicPreviewActive(true);
          })
          .catch(() => {
            stopMicPreview();
            setMicArmError('تعذر فتح الميكروفون. تحقق من صلاحيات الجهاز.');
            setMicArmed(false);
            setMicExpiresAt(0);
            if (micChannelsAvailable) {
              void window.daman.disarmAssistantMicPermission().catch(() => undefined);
            }
          });
      })
      .catch(() => setMicArmError('تعذّر تجهيز إذن الميكروفون.'))
      .finally(() => setMicArmPending(false));
  };

  const handleDisarmMicPermission = () => {
    stopMicPreview();
    if (!micChannelsAvailable) {
      setMicArmed(false);
      setMicExpiresAt(0);
      return;
    }
    window.daman.disarmAssistantMicPermission()
      .then((result) => {
        setMicArmed(result?.ok && result.data ? Boolean(result.data.armed) : false);
        setMicExpiresAt(result?.ok && result.data ? Number(result.data.expiresAt) || 0 : 0);
      })
      .catch(() => { setMicArmed(false); setMicExpiresAt(0); });
  };

  useEffect(() => {
    if (!micArmed || !micExpiresAt) return;
    const remainingMs = micExpiresAt - Date.now();
    if (remainingMs <= 0) {
      stopMicPreview();
      setMicArmed(false);
      setMicExpiresAt(0);
      return;
    }
    const timer = setTimeout(() => {
      stopMicPreview();
      setMicArmed(false);
      setMicExpiresAt(0);
    }, remainingMs);
    return () => clearTimeout(timer);
  }, [micArmed, micExpiresAt]);

  // Stop any recording + preview stream and disarm on unmount; never leave the mic open.
  useEffect(() => {
    return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      }
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      recordedDurationMsRef.current = 0;
      recordingStartedAtRef.current = 0;
      clearTranscriptReview();
      const stream = micStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      micStreamRef.current = null;
      if (typeof window !== 'undefined' && typeof window.daman?.disarmAssistantMicPermission === 'function') {
        void window.daman.disarmAssistantMicPermission().catch(() => undefined);
      }
    };
  }, []);

  const handleAnalyze = () => {
    if (!trimmedAssistantInput) return;
    const nextIntent = classifyAssistantIntent(assistantInput);
    const nextRisk = classifyAssistantRisk(assistantInput);
    const nextSections = getAssistantSuggestedSections(nextIntent.category);
    const nextSafeStep = buildAssistantSafeNextStep(nextIntent.category, nextRisk.level);
    const nextSummary = buildAssistantLocalSummary(assistantInput, nextIntent.category, nextRisk.level);
    const nextReview = buildLocalSafetyReview(trimmedAssistantInput, nextIntent.category, nextRisk.level, safetyPreset);
    setIntent(nextIntent);
    setRisk(nextRisk);
    setSuggestedSections(nextSections);
    setSafeNextStep(nextSafeStep);
    setAssistantSummary(nextSummary);
    setSafetyReview(nextReview);
    setAssistantResponse('تم استلام الطلب. هذه المرحلة لا تنفذ أوامر بعد.');
    setResponseAt(new Date().toLocaleTimeString('ar-EG'));
    setCopied(false);
    if (trimmedAssistantInput) {
      const entry = {
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        input: assistantInput,
        category: nextIntent.category,
        risk: nextRisk.level,
        createdAt: new Date().toISOString(),
        topSection: nextSections[0]?.label ?? '—',
        safeStep: nextSafeStep
      };
      setAssistantHistory((prev) => [entry, ...prev].slice(0, 5));
    }
  };

  const handleCopyResponse = () => {
    const lines = [
      'نتيجة التحليل المحلي',
      assistantInput ? `الطلب: ${assistantInput}` : '',
      assistantResponse,
      intent ? `التصنيف: ${intent.label} (${intent.category})` : '',
      risk ? `الخطر: ${risk.label}` : '',
      `وضع الأمان المحلي: ${getSafetyPresetMeta(safetyPreset).label}`,
      assistantSummary ? `الملخص: ${assistantSummary.summary}` : '',
      safetyReview ? `قرار الأمان المحلي: ${safetyReview.label}` : '',
      safetyReview ? `سبب: ${safetyReview.reasons[0] ?? ''}` : '',
      safetyReview ? `التأكيد المطلوب: ${safetyReview.requiredConfirmation}` : '',
      safeNextStep ? `الخطوة الآمنة: ${safeNextStep}` : '',
      'الحدود: لا إرسال رسائل، لا تعديل ملفات، لا تشغيل أوامر، لا استدعاء نموذج، لا تغيير بيانات النظام.'
    ].filter(Boolean).join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(lines).then(() => setCopied(true)).catch(() => undefined);
    }
  };

  return (
    <div dir="rtl" className="mb-6 rounded-lg border border-cyan-800 bg-slate-900 p-4 text-right">
      <h2 className="text-lg font-bold text-cyan-100">المساعد الذكي</h2>
      <div className="mt-1 text-[12px] text-slate-400">محادثة آمنة للتحليل والاقتراحات — لا تنفيذ بدون موافقة.</div>
      <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-2 py-0.5 text-emerald-200/90">Read-only</span>
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-2 py-0.5 text-emerald-200/90">Draft-only</span>
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-2 py-0.5 text-emerald-200/90">No auto-send</span>
        <span className="rounded-full border border-emerald-700/40 bg-emerald-950/20 px-2 py-0.5 text-emerald-200/90">Safe mode</span>
      </div>
      <div className="mt-1 rounded border border-amber-800 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">هذه المرحلة للقراءة والتحليل فقط ولا تنفذ أي أوامر أو تعديلات.</div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-400">
        <span>المزود: <span className="text-slate-200">{aiStatus?.provider ?? 'غير معروف'}</span></span>
        <span>النموذج: <span className="text-slate-200">{aiStatus?.model ?? 'غير متاح'}</span></span>
        <span>الحالة: <span className="text-slate-200">{aiStatus?.status ?? 'غير معروفة'}</span></span>
        {typeof aiStatus?.latencyMs === 'number' ? <span>زمن الاستجابة: <span className="text-slate-200">{aiStatus.latencyMs} مللي ثانية</span></span> : null}
      </div>
      <div className="mt-1 text-[11px] text-slate-500">المساعد سيبدأ محليًا على المزود المتاح، لكن هذا الباتش لا يستدعي النموذج.</div>
      <div className="mt-3">
        <div className="text-xs font-bold text-slate-200">وضع الأمان المحلي</div>
        <div className="mt-1 flex flex-wrap gap-2">
          {([['read_only', 'قراءة فقط'], ['review', 'مراجعة آمنة'], ['sensitive', 'حساس / خطر']] as Array<[AssistantSafetyPreset, string]>).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setSafetyPreset(value)}
              aria-label={`اختيار وضع الأمان: ${label}`}
              aria-pressed={safetyPreset === value}
              className={`rounded-lg border px-3 py-1 text-xs ${safetyPreset === value ? 'border-cyan-600 bg-cyan-950/30 text-cyan-100' : 'border-slate-700 text-slate-200 hover:bg-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <AssistantAwarenessCards />
      <AssistantCapabilityCards onPick={(prompt) => { setAssistantInput(prompt); setCopied(false); }} />
      <textarea
        value={assistantInput}
        onChange={(event) => setAssistantInput(event.target.value)}
        placeholder="اكتب طلبك هنا..."
        maxLength={500}
        aria-label="إدخال طلب المساعد المحلي"
        className="mt-3 min-h-[132px] w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm leading-relaxed text-slate-100"
      />
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>{!trimmedAssistantInput ? 'اكتب طلبًا أولًا ليتم تحليله محليًا.' : ''}</span>
        <span>{assistantInput.length}/500</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={handleAnalyze} disabled={!trimmedAssistantInput} aria-label="إرسال الطلب للمراجعة محليًا" className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">إرسال للمراجعة</button>
        <button type="button" onClick={() => { setAssistantInput(''); setAssistantResponse(''); setResponseAt(''); setCopied(false); }} aria-label="مسح المحادثة" className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">مسح المحادثة</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {['حلل مبيعات اليوم', 'راجع مخاطر المخزون', 'اقترح متابعات العملاء', 'افحص حالة الصيانة', 'راجع الفواتير غير المدفوعة', 'اشرح حالة النظام'].map((sample) => (
          <button key={sample} type="button" onClick={() => { setAssistantInput(sample); setCopied(false); }} className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800">{sample}</button>
        ))}
      </div>
      {assistantResponse ? (
        <div className="mt-3 space-y-2 rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-200">نتيجة التحليل المحلي {responseAt ? <span className="font-normal text-slate-500">— {responseAt}</span> : null}</div>
            <button type="button" onClick={handleCopyResponse} aria-label="نسخ نتيجة التحليل المحلي" className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200">{copied ? 'تم النسخ' : 'نسخ النتيجة'}</button>
          </div>
          {assistantInput ? (
            <div className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-cyan-800/40 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-50">{assistantInput}</div>
            </div>
          ) : null}
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100">
              <div className="mb-1 text-[10px] font-bold text-slate-400">نتيجة تحليل</div>
              <div className="whitespace-pre-wrap">{assistantResponse}</div>
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-xs text-slate-300">
            <div className="font-bold text-slate-200">وضع الأمان الحالي: {presetMeta.label}</div>
            <div className="mt-1 text-slate-400">{presetMeta.description}</div>
            <div className="mt-1 text-amber-200/90">{presetMeta.warning}</div>
            <div className="mt-1 text-slate-500">
              {safetyPreset === 'sensitive'
                ? 'تم اختيار وضع حساس، لذلك تُعرض النتيجة بنبرة أكثر تحفظًا.'
                : safetyPreset === 'review'
                  ? 'تم اختيار وضع مراجعة آمنة، لذلك الأولوية لفهم الطلب قبل أي خطوة.'
                  : 'تم اختيار وضع قراءة فقط، لذلك النتيجة تفسيرية فقط.'}
            </div>
          </div>
          {safetyReview ? (
            <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs text-slate-200">
              <div className="text-sm font-bold text-slate-100">مراجعة الأمان المحلية</div>
              <div className="mt-1 font-bold text-cyan-100">{safetyReview.label}</div>
              <div className="mt-1 text-slate-300">{safetyReview.summary}</div>
              <div className="mt-2 font-bold text-slate-200">الأسباب</div>
              <ul className="mt-1 list-disc space-y-1 pr-5 text-slate-300">
                {safetyReview.reasons.map((line, index) => <li key={`review-${index}`}>{line}</li>)}
              </ul>
              <div className="mt-2 text-amber-200/90">التأكيد المطلوب: {safetyReview.requiredConfirmation}</div>
              <div className="mt-1 text-[11px] text-slate-500">هذه المراجعة لا تمنح صلاحية تنفيذ، ولا تغيّر أي بيانات.</div>
            </div>
          ) : null}
          {assistantSummary ? (
            <div className="rounded-lg border border-cyan-900 bg-cyan-950/10 p-3 text-xs text-slate-200">
              <div className="text-sm font-bold text-cyan-100">ملخص المساعد المحلي</div>
              <div className="mt-1 font-bold text-slate-100">{assistantSummary.title}</div>
              <div className="mt-1 text-slate-300">{assistantSummary.summary}</div>
              <div className="mt-2 font-bold text-slate-200">لماذا؟</div>
              <ul className="mt-1 list-disc space-y-1 pr-5 text-slate-300">
                {assistantSummary.why.map((line, index) => <li key={`why-${index}`}>{line}</li>)}
              </ul>
              <div className="mt-2 font-bold text-slate-200">ماذا أفعل الآن؟</div>
              <ul className="mt-1 list-disc space-y-1 pr-5 text-slate-300">
                {assistantSummary.nextActions.map((line, index) => <li key={`do-${index}`}>{line}</li>)}
              </ul>
              <div className="mt-2 font-bold text-slate-200">ما الذي لن يحدث تلقائيًا؟</div>
              <ul className="mt-1 list-disc space-y-1 pr-5 text-rose-200/90">
                {assistantSummary.blockedActions.map((line, index) => <li key={`block-${index}`}>{line}</li>)}
              </ul>
            </div>
          ) : null}
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs text-slate-300">
            <div className="text-sm font-bold text-slate-100">صياغة مسودة بالذكاء</div>
            <div className="mt-1 text-slate-400">يولّد المساعد مسودة نصية عبر المزود المحلي ضمن حدود أمان صارمة، دون تنفيذ أي إجراء.</div>
            <div className="mt-2 text-[11px] text-slate-400">
              حالة المزود: <span className="text-slate-200">{aiStatus ? (aiStatus.enabled ? 'مفعّل في الإعدادات' : 'غير مفعّل في الإعدادات') : 'غير معروفة'}</span>
              {aiStatus ? <span className="text-slate-500"> — {aiStatus.provider} / {aiStatus.model} / {aiStatus.status}</span> : null}
            </div>
            <div className="mt-2">
              <button
                type="button"
                onClick={() => { if (aiDraftEnabled) aiDraftMutation.mutate(trimmedAssistantInput); }}
                disabled={!aiDraftEnabled}
                aria-label="صياغة مسودة بالذكاء"
                className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-100 disabled:opacity-50"
              >صياغة مسودة بالذكاء</button>
            </div>
            {aiDraftDisabledReason ? <div className="mt-1 text-[11px] text-amber-200/80">{aiDraftDisabledReason}</div> : null}
            {aiDraftMutation.isPending ? <div className="mt-2 text-[11px] text-slate-400">جاري صياغة المسودة...</div> : null}
            {aiDraftMutation.isError ? <div className="mt-2 text-[11px] text-rose-200/90">تعذر توليد المسودة الآن. تحقق من تشغيل المزود المحلي أو جرّب لاحقًا.</div> : null}
            {aiDraftMutation.data ? (
              <div className="mt-2 rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-200">
                <div className="font-bold text-slate-100">مسودة مقترحة</div>
                {aiDraftMutation.data.responseText ? <div className="mt-1 whitespace-pre-wrap text-slate-300">{aiDraftMutation.data.responseText}</div> : null}
                {aiDraftMutation.data.status !== 'completed' || aiDraftMutation.data.errorMessage ? (
                  <>
                    <div className="mt-1 text-[11px] text-amber-200/80">المزود المحلي لم ينجح في توليد المسودة الآن. يمكنك المحاولة مرة أخرى بعد التأكد من تشغيل Ollama أو اختيار نموذج أسرع.</div>
                    <div className="mt-1 text-[11px] text-slate-500">الحالة: {aiDraftMutation.data.status}{aiDraftMutation.data.errorMessage ? ` — ${aiDraftMutation.data.errorMessage}` : ''}</div>
                    {aiDraftEnabled ? (
                      <div className="mt-2">
                        <button type="button" onClick={() => { if (aiDraftEnabled) aiDraftMutation.mutate(trimmedAssistantInput); }} aria-label="إعادة محاولة صياغة المسودة" className="rounded-lg border border-cyan-700 px-3 py-1 text-[11px] text-cyan-100">إعادة المحاولة</button>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {aiDraftText ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={handleReadAiDraftAloud} disabled={!canReadAiDraftAloud} aria-label="قراءة نص المسودة صوتيًا" className="rounded-lg border border-cyan-700 px-3 py-1 text-[11px] text-cyan-100 disabled:opacity-50">قراءة النص</button>
                    {isSpeaking ? <button type="button" onClick={handleStopReadAloud} aria-label="إيقاف القراءة الصوتية" className="rounded-lg border border-rose-700 px-3 py-1 text-[11px] text-rose-200">إيقاف القراءة</button> : null}
                  </div>
                ) : null}
                <div className="mt-1 text-[11px] text-slate-500">القراءة الصوتية محلية من المتصفح، ولا تستخدم الميكروفون أو التسجيل.</div>
                <div className="mt-1 text-[11px] text-slate-500">هذه مسودة نصية فقط ولا تنفذ أي إجراء.</div>
              </div>
            ) : null}
            <div className="mt-2 text-[11px] text-slate-500">عند بطء النموذج المحلي قد تظهر مهلة timeout، وهذا لا يؤثر على بيانات النظام.</div>
            <div className="mt-2 text-[11px] text-slate-500">يُستخدم المزود المحلي فقط لتوليد نص؛ لا OpenAI، ولا تنفيذ أوامر.</div>
            <div className="mt-1 text-[11px] text-slate-500">عرض الحالة لا يعني تشغيل النموذج.</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs text-slate-300">
            <div className="text-sm font-bold text-slate-100">الإدخال الصوتي</div>
            <div className="mt-1 text-slate-400">غير مفعّل حاليًا. سيحتاج إلى موافقة صريحة قبل فتح الميكروفون.</div>
            <div className="mt-1 text-amber-200/80">لا يوجد تسجيل صوتي، ولا يعمل الميكروفون في هذه المرحلة.</div>
            <div className="mt-1 text-slate-500">تم تجهيز حدود إذن الميكروفون، لكن التسجيل مازال غير مفعّل.</div>
            <div className="mt-1 text-slate-500">أي تحويل صوت إلى نص سيعرض transcript للمراجعة قبل أي تحليل أو مسودة.</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleArmMicPermission}
                disabled={!micChannelsAvailable || micArmPending || micArmed}
                aria-label="تجهيز إذن الميكروفون للتحدث (بدون تسجيل)"
                className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-100 disabled:opacity-50"
              >{micArmPending ? 'جارٍ التجهيز...' : 'اضغط للتحدث (تجهيز الإذن فقط)'}</button>
              {micArmed ? (
                <button type="button" onClick={handleDisarmMicPermission} aria-label="إلغاء جاهزية الميكروفون" className="rounded-lg border border-rose-700 px-3 py-1 text-xs text-rose-200">إلغاء جاهزية الميكروفون</button>
              ) : null}
            </div>
            <div className="mt-1 text-[11px] text-amber-200/80">
              {!micChannelsAvailable
                ? 'إذن الميكروفون: غير متاح في هذه البيئة'
                : micPreviewActive
                  ? 'الميكروفون مفتوح مؤقتًا — لا يوجد تسجيل'
                  : micArmed
                    ? 'إذن الميكروفون جاهز مؤقتًا — التسجيل غير مفعّل'
                    : 'إذن الميكروفون: غير مسلّح'}
            </div>
            {micArmError ? <div className="mt-1 text-[11px] text-rose-200/90">{micArmError}</div> : null}
            <div className="mt-1 text-[11px] text-slate-500">القراءة الصوتية محلية، والتسجيل (إن بدأ) داخل الذاكرة فقط.</div>
            <div className="mt-1 text-[11px] text-slate-500">تحويل الصوت إلى نص غير مفعّل حاليًا — سيُضاف لاحقًا في مرحلة منفصلة.</div>
            {micPreviewActive ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {!isRecording ? (
                  <button type="button" onClick={startRecordingPreviewOnly} aria-label="بدء تسجيل مؤقت داخل الذاكرة" className="rounded-lg border border-cyan-700 px-3 py-1 text-[11px] text-cyan-100">بدء تسجيل مؤقت</button>
                ) : (
                  <button type="button" onClick={stopRecordingPreviewOnly} aria-label="إيقاف التسجيل المؤقت" className="rounded-lg border border-rose-700 px-3 py-1 text-[11px] text-rose-200">إيقاف التسجيل المؤقت</button>
                )}
                {recordedBufferReady ? (
                  <button type="button" onClick={clearRecordingBuffer} aria-label="مسح التسجيل المؤقت من الذاكرة" className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] text-slate-300">مسح التسجيل المؤقت</button>
                ) : null}
                {recordedBufferReady && !isRecording ? (
                  <button type="button" onClick={transcribeRecordingManually} disabled={sttChecking || isRecording} aria-label="تحويل التسجيل إلى نص" className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] text-slate-300 disabled:opacity-50">تحويل التسجيل إلى نص</button>
                ) : null}
              </div>
            ) : null}
            {recordingError ? <div className="mt-1 text-[11px] text-rose-200/90">{recordingError}</div> : null}
            {isRecording ? <div className="mt-1 text-[11px] text-amber-200/80">التسجيل المؤقت: يعمل الآن — لا يتم الحفظ</div> : null}
            {!isRecording && recordedBufferReady ? <div className="mt-1 text-[11px] text-slate-400">تم التقاط Buffer مؤقت داخل الذاكرة — لا يُحفظ ولا يُرفع</div> : null}
            {sttDisabledNotice ? <div className="mt-1 text-[11px] text-amber-200/90" role="status">{sttDisabledNotice}</div> : null}
            {transcriptReviewVisible ? (
              <div className="mt-2 rounded-lg border border-slate-700 p-2">
                <div className="text-[11px] text-slate-300">مراجعة النص قبل استخدامه{transcriptSource === 'local_stt' ? ' (تفريغ محلي)' : ''}</div>
                {transcriptError ? <div className="mt-1 text-[11px] text-rose-200/90">{transcriptError}</div> : null}
                <textarea
                  value={transcriptDraft}
                  onChange={(event) => setTranscriptDraft(event.target.value)}
                  aria-label="مراجعة النص الناتج من التفريغ"
                  rows={3}
                  className="mt-1 w-full rounded border border-slate-700 bg-slate-900 p-2 text-[11px] text-slate-100"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={useTranscriptInMessage} aria-label="استخدام النص في الرسالة" className="rounded-lg border border-cyan-700 px-3 py-1 text-[11px] text-cyan-100">استخدام النص في الرسالة</button>
                  <button type="button" onClick={clearTranscriptReview} aria-label="مسح النص" className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] text-slate-300">مسح النص</button>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">النص الناتج لا يُرسل للمساعد تلقائيًا · راجعه أو امسحه قبل الاستخدام · استخدام النص يضعه في خانة الرسالة فقط.</div>
              </div>
            ) : null}
            <div className="mt-1 text-[11px] text-slate-500">التسجيل مؤقت في الذاكرة فقط · لا يُحفظ الصوت ولا يُرفع · عند الضغط يدويًا يُمرَّر التسجيل محليًا لمحرك التفريغ النصي · التفريغ النصي غير مفعّل حاليًا · لا يُرسل أي نص للمساعد تلقائيًا.</div>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-400">
              <span className="rounded border border-slate-800 px-2 py-0.5">وضع الاستماع: متوقف</span>
              <span className="rounded border border-slate-800 px-2 py-0.5">الميكروفون: {micPreviewActive ? 'مفتوح مؤقتًا (بدون تسجيل)' : micArmed ? 'إذن مهيّأ (بدون تسجيل)' : 'مغلق'}</span>
              <span className="rounded border border-slate-800 px-2 py-0.5">التسجيل: {isRecording ? 'يعمل مؤقتًا (بدون حفظ)' : 'غير نشط'}</span>
            </div>
            <ul className="mt-2 list-disc space-y-1 pr-5 text-[11px] text-slate-500">
              <li>لا تسجيل في الخلفية</li>
              <li>لا تشغيل تلقائي</li>
              <li>لا إرسال أو تنفيذ من الصوت</li>
              <li>لا كاميرا</li>
            </ul>
            <div className="mt-3 text-xs font-bold text-slate-200">سياسة الميكروفون</div>
            <ul className="mt-1 list-disc space-y-1 pr-5 text-[11px] text-slate-500">
              <li>الميكروفون مغلق عمدًا في هذه النسخة.</li>
              <li>فتح الميكروفون لاحقًا يحتاج مرحلة منفصلة وموافقة صريحة.</li>
              <li>عند التفعيل مستقبلًا سيكون push-to-talk فقط (ضغط للتحدث).</li>
              <li>لا يوجد مساعد دائم الاستماع (always-listening).</li>
              <li>لا يوجد تسجيل في الخلفية.</li>
              <li>لا يوجد إرسال تلقائي أو تنفيذ تلقائي من الصوت.</li>
              <li>لا توجد كاميرا.</li>
              <li>أي transcript مستقبلي سيُعرض للمراجعة قبل أي تحليل أو مسودة.</li>
            </ul>
            <div className="mt-3 text-xs font-bold text-slate-200">الخطوات المستقبلية (عند التفعيل)</div>
            <ol className="mt-1 list-decimal space-y-1 pr-5 text-[11px] text-slate-500">
              <li>اضغط للتحدث (push-to-talk).</li>
              <li>مراجعة النص المحوّل (transcript).</li>
              <li>تأكيد يدوي قبل أي تحليل أو مسودة.</li>
            </ol>
          </div>
          {intent ? (
            <div className="text-xs text-slate-300">
              <div>التصنيف المتوقع: <span className="font-bold text-cyan-200">{intent.label}</span> ({intent.category})</div>
              <div className="text-slate-500">تصنيف محلي مبدئي، لا يعتمد على LLM.</div>
            </div>
          ) : null}
          {risk ? (
            <div className="text-xs">
              <span className={`inline-flex rounded border px-2 py-1 ${risk.level === 'safe' ? 'border-emerald-700 text-emerald-200' : risk.level === 'danger' ? 'border-rose-700 text-rose-200' : 'border-amber-700 text-amber-200'}`}>{risk.label}</span>
              <span className="ms-2 text-slate-500">{risk.reason}</span>
            </div>
          ) : null}
          <div className="text-[11px] text-slate-400">
            {aiStatus?.enabled === false
              ? 'مزود الذكاء غير مفعّل، لكن التحليل المحلي يعمل.'
              : 'حالة المزود لا تمنع التحليل المحلي لأن هذه المرحلة لا تستدعي النموذج.'}
          </div>
          {suggestedSections.length ? (
            <details className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs">
              <summary className="cursor-pointer font-bold text-slate-200">الأقسام المقترحة للمراجعة</summary>
              <ul className="mt-2 space-y-1 text-slate-300">
                {suggestedSections.map((sec) => (
                  <li key={sec.id}><span className="font-bold text-cyan-200">{sec.label}</span> — <span className="text-slate-500">{sec.reason}</span></li>
                ))}
              </ul>
            </details>
          ) : null}
          {safeNextStep ? (
            <details className="rounded-lg border border-emerald-900 bg-emerald-950/10 p-3 text-xs text-emerald-100">
              <summary className="cursor-pointer font-bold">الخطوة الآمنة التالية</summary>
              <div className="mt-2 text-emerald-200/90">{safeNextStep}</div>
            </details>
          ) : null}
          <details className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-500">
            <summary className="cursor-pointer font-bold text-slate-400">حدود هذه المرحلة</summary>
            <div className="mt-2">لا يتم تشغيل أوامر، لا يتم إرسال رسائل، لا يتم تعديل ملفات، لا يتم استدعاء نموذج ذكاء اصطناعي.</div>
          </details>
          {intent ? (
            <details className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs">
              <summary className="cursor-pointer font-bold text-slate-200">خطة آمنة مقترحة</summary>
              <ol className="mt-2 list-decimal space-y-1 pr-5 text-slate-300">
                <li>فهم الطلب</li>
                <li>تحديد النطاق ({intent.label})</li>
                <li>تقييم المخاطر</li>
                <li>اقتراح خطوة آمنة</li>
                <li>انتظار موافقة المستخدم</li>
              </ol>
            </details>
          ) : null}
        </div>
      ) : null}
      {assistantHistory.length ? (
        <details className="mt-4 rounded-lg border border-slate-800 bg-slate-900 p-3">
          <summary className="cursor-pointer text-xs font-bold text-slate-200">سجل هذه الجلسة (آخر 5)</summary>
          <div className="mt-2 mb-2 flex items-center justify-end gap-2">
            <button type="button" onClick={() => setAssistantHistory([])} className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300">مسح سجل هذه الجلسة</button>
          </div>
          <div className="space-y-1">
            {assistantHistory.slice(0, 5).map((entry, index) => (
              <div key={entry.id} className="rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-bold text-slate-200">#{index + 1} — {entry.input}</span>
                  <span className="shrink-0 text-slate-500">{new Date(entry.createdAt).toLocaleTimeString('ar-EG')}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1 text-slate-500">
                  <span className="rounded border border-slate-700 px-1">{entry.category}</span>
                  <span className="rounded border border-slate-700 px-1">{entry.risk}</span>
                  <span className="rounded border border-slate-700 px-1">{entry.topSection}</span>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
