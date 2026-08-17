import type { DeveloperAssistantConfig } from '../../types/dev-assistant.types.js';

type ChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: {
    message?: string;
  };
};

export class OpenAiDevClient {
  async createStructuredResponse(config: DeveloperAssistantConfig, messages: Array<{ role: 'system' | 'user'; content: string }>) {
    if (!config.apiKey.trim()) throw new Error('مفتاح OpenAI API مطلوب داخل إعدادات Developer Assistant');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(5_000, config.requestTimeoutMs || 60_000));

    try {
      const response = await fetch(config.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages
        }),
        signal: controller.signal
      });

      const payload = await response.json() as ChatCompletionResponse;
      if (!response.ok) {
        throw new Error(payload?.error?.message || `OpenAI request failed with status ${response.status}`);
      }

      const content = payload.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) return content;
      if (Array.isArray(content)) {
        const text = content.map((item) => item?.text || '').join('\n').trim();
        if (text) return text;
      }
      throw new Error('استجابة OpenAI لا تحتوي على محتوى قابل للاستخدام');
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error(`انتهت مهلة طلب Developer Assistant بعد ${Math.round(Math.max(5_000, config.requestTimeoutMs || 60_000) / 1000)} ثانية. قلل الملفات أو أوقف تضمين شجرة المشروع أو ارفع المهلة.`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
