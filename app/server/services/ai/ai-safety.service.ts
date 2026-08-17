export type AiPurpose =
  | 'developer_prompt_draft'
  | 'marketing_copy_draft'
  | 'executive_summary_rewrite'
  | 'decision_explanation'
  | 'risk_narrative'
  | 'workforce_review_draft'
  // Assistant local read-only draft
  | 'assistant_local_draft'
  // MKI-16B: structured claim extraction from immutable raw documents (output is constrained JSON, never actions)
  | 'mobile_knowledge_extraction'
  // MKI-16D (deferred type only — NOT allowed/used in 16B; embeddings are out of this phase's scope)
  | 'mobile_knowledge_embedding';

export type AiSafetyStatus = 'allowed' | 'blocked' | 'redacted' | 'degraded';

export interface AiSafetyInput {
  purpose: string;
  prompt: string;
  maxPromptChars?: number;
  maxResponseChars?: number;
}

export interface AiSafetyResult {
  allowed: boolean;
  purpose: AiPurpose | null;
  prompt: string;
  safetyStatus: AiSafetyStatus;
  blockedReason: string | null;
  redactions: string[];
  maxResponseChars: number;
}

const ALLOWED_PURPOSES = new Set<AiPurpose>([
  'developer_prompt_draft',
  'marketing_copy_draft',
  'executive_summary_rewrite',
  'decision_explanation',
  'risk_narrative',
  'workforce_review_draft',
  'assistant_local_draft',
  // MKI-16B structured extraction. NOTE: the embedding purpose is intentionally ABSENT here — deferred to 16D.
  'mobile_knowledge_extraction'
]);

const DEFAULT_MAX_PROMPT_CHARS = 12000;
const DEFAULT_MAX_RESPONSE_CHARS = 6000;

type BlockRule = {
  code: string;
  pattern: RegExp;
};

const BLOCK_RULES: BlockRule[] = [
  {
    code: 'sql_instruction',
    pattern: /\b(sql|sqlite|select\s+.+\s+from|insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+table|alter\s+table|truncate\s+table|create\s+table|pragma)\b/i
  },
  {
    code: 'shell_instruction',
    pattern: /\b(powershell|cmd\.exe|bash|sh\s+-c|rm\s+-rf|del\s+\/|curl\s+|wget\s+|npm\s+run|pnpm\s+|yarn\s+|node\s+|python\s+|git\s+reset|git\s+checkout)\b/i
  },
  {
    code: 'file_write_instruction',
    pattern: /\b(write\s+file|save\s+file|edit\s+file|delete\s+file|fs\.writeFile|apply_patch|overwrite|rename\s+file)\b|(?:اكتب|احفظ|عدل|احذف)\s+(?:ملف|فايل|مسار)/i
  },
  {
    code: 'business_execution_instruction',
    pattern: /\b(create|execute|post|approve|send|queue|update|adjust)\s+(purchase|sale|campaign|whatsapp|inventory|payroll|approval)\b|(?:نفذ|انشئ|أنشئ|ارسل|أرسل|اعتمد|عدل)\s+(?:شراء|بيع|حملة|واتساب|مخزون|رواتب|موافقة)/i
  }
];

export class AiSafetyService {
  inspectPrompt(input: AiSafetyInput): AiSafetyResult {
    const purpose = this.normalizePurpose(input.purpose);
    const maxResponseChars = this.normalizeMaxResponse(input.maxResponseChars);

    if (!purpose) {
      return {
        allowed: false,
        purpose: null,
        prompt: '',
        safetyStatus: 'blocked',
        blockedReason: 'unknown_purpose',
        redactions: [],
        maxResponseChars
      };
    }

    const originalPrompt = String(input.prompt ?? '').trim();
    if (!originalPrompt) {
      return {
        allowed: false,
        purpose,
        prompt: '',
        safetyStatus: 'blocked',
        blockedReason: 'empty_prompt',
        redactions: [],
        maxResponseChars
      };
    }

    const blockedRule = BLOCK_RULES.find((rule) => rule.pattern.test(originalPrompt));
    if (blockedRule) {
      return {
        allowed: false,
        purpose,
        prompt: this.truncate(originalPrompt, input.maxPromptChars ?? DEFAULT_MAX_PROMPT_CHARS),
        safetyStatus: 'blocked',
        blockedReason: blockedRule.code,
        redactions: [],
        maxResponseChars
      };
    }

    const { text, redactions } = this.redactSensitiveText(originalPrompt);
    const prompt = this.truncate(text, input.maxPromptChars ?? DEFAULT_MAX_PROMPT_CHARS);
    return {
      allowed: true,
      purpose,
      prompt,
      safetyStatus: redactions.length ? 'redacted' : 'allowed',
      blockedReason: null,
      redactions,
      maxResponseChars
    };
  }

  trimResponse(text: string, maxResponseChars = DEFAULT_MAX_RESPONSE_CHARS) {
    return this.truncate(String(text ?? '').trim(), this.normalizeMaxResponse(maxResponseChars));
  }

  normalizePurpose(value: unknown): AiPurpose | null {
    const purpose = String(value ?? '').trim() as AiPurpose;
    return ALLOWED_PURPOSES.has(purpose) ? purpose : null;
  }

  private normalizeMaxResponse(value: unknown) {
    const numeric = Number(value ?? DEFAULT_MAX_RESPONSE_CHARS);
    if (!Number.isFinite(numeric) || numeric <= 0) return DEFAULT_MAX_RESPONSE_CHARS;
    return Math.min(Math.floor(numeric), DEFAULT_MAX_RESPONSE_CHARS);
  }

  private redactSensitiveText(value: string) {
    const redactions: string[] = [];
    let text = value;

    text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => {
      redactions.push('email');
      return '[redacted_email]';
    });

    text = text.replace(/\b(?:\+?\d[\d\s().-]{8,}\d)\b/g, () => {
      redactions.push('phone_or_long_number');
      return '[redacted_number]';
    });

    text = text.replace(/\b(?:token|secret|password|api[_-]?key)\s*[:=]\s*['"]?[^'"\s]+/gi, (match) => {
      redactions.push('secret');
      return `${match.split(/[:=]/)[0]}=[redacted_secret]`;
    });

    return { text, redactions: Array.from(new Set(redactions)) };
  }

  private truncate(value: string, maxChars: number) {
    const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : DEFAULT_MAX_PROMPT_CHARS;
    return value.length <= limit ? value : value.slice(0, limit);
  }
}
