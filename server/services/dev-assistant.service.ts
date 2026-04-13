import { db } from '../db/database.js';
import { PermissionService } from './permission.service.js';
import { DevContextReaderService, resolveProjectRoot } from './dev-context-reader.service.js';
import { DevPromptBuilder } from './dev-prompt-builder.js';
import { OpenAiDevClient } from './ai/openai-dev.client.js';
import type {
  DevAssistantDiscoverInput,
  DevAssistantDiscoveryResult,
  DevAssistantProjectOverview,
  DevAssistantResult,
  DevAssistantRunInput,
  DeveloperAssistantConfig
} from '../types/dev-assistant.types.js';

const DEFAULT_CONFIG: DeveloperAssistantConfig = {
  enabled: false,
  model: 'gpt-4o-mini',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1/chat/completions',
  projectRoot: process.cwd(),
  maxFiles: 4,
  maxFileChars: 16000,
  requestTimeoutMs: 120000,
  safeMode: true,
  includeProjectTree: false,
  maxDiscoveryCandidates: 10
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function stripCodeFences(text: string) {
  return text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
}

function normalizeTextItem(item: unknown): string {
  if (typeof item === 'string') return item.trim();
  if (typeof item === 'number' || typeof item === 'boolean') return String(item);
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;
    const parts = [record.title, record.summary, record.detail, record.description, record.message, record.reason]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim());
    if (parts.length) return Array.from(new Set(parts)).join(' — ');
    try {
      return JSON.stringify(item, null, 2);
    } catch {
      return 'بيانات غير قابلة للعرض';
    }
  }
  return '';
}

function normalizeTextList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => normalizeTextItem(item))
    .map((item) => item.trim())
    .filter(Boolean);
}

export class DevAssistantService {
  private readonly permissionService = new PermissionService();
  private readonly contextReader = new DevContextReaderService();
  private readonly promptBuilder = new DevPromptBuilder();
  private readonly client = new OpenAiDevClient();

  getConfig() {
    const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = 'developer.assistant'`).get() as { valueJson?: string } | undefined;
    const parsed = row?.valueJson ? JSON.parse(row.valueJson) as Partial<DeveloperAssistantConfig> : {};
    return this.normalizeConfig(parsed);
  }

  getProjectOverview(userId: string): DevAssistantProjectOverview & { config: DeveloperAssistantConfig } {
    this.permissionService.ensure(userId, 'Admin', 'manage', 'Developer Assistant متاح للإدارة فقط');
    const config = this.getConfig();
    const projectRoot = resolveProjectRoot(config.projectRoot);
    return { ...this.contextReader.getProjectOverview(projectRoot), config: { ...config, apiKey: config.apiKey ? '********' : '' } };
  }

  discoverRelatedFiles(userId: string, input: DevAssistantDiscoverInput): DevAssistantDiscoveryResult {
    this.permissionService.ensure(userId, 'Admin', 'manage', 'Developer Assistant متاح للإدارة فقط');
    if (!input.prompt?.trim() && !(input.selectedFiles || []).length) {
      throw new Error('اكتب وصف المهمة أو اختر ملفًا واحدًا على الأقل قبل تشغيل الاكتشاف الذكي');
    }
    const config = this.mergeConfig(input.overrideConfig);
    const projectRoot = resolveProjectRoot(config.projectRoot);
    return this.contextReader.discoverRelatedFiles(projectRoot, input, config);
  }

  async runTask(userId: string, input: DevAssistantRunInput): Promise<DevAssistantResult> {
    this.permissionService.ensure(userId, 'Admin', 'manage', 'Developer Assistant متاح للإدارة فقط');
    const config = this.mergeConfig(input.overrideConfig);
    if (!config.enabled) throw new Error('Developer Assistant غير مفعل. فعله أولًا من إعدادات الوحدة.');
    if (!input.prompt?.trim()) throw new Error('وصف المهمة مطلوب');
    const projectRoot = resolveProjectRoot(config.projectRoot);
    const overview = this.contextReader.getProjectOverview(projectRoot);
    const selectedFiles = (input.selectedFiles ?? []).filter(Boolean);
    const fileContexts = this.contextReader.readSelectedFiles(projectRoot, selectedFiles, config);
    const projectTree = (input.includeProjectTree ?? config.includeProjectTree) ? this.contextReader.buildProjectTree(projectRoot) : undefined;
    const systemPrompt = this.promptBuilder.buildSystemPrompt();
    const userPrompt = this.promptBuilder.buildUserPrompt({ request: input, overview, projectTree, fileContexts, safeMode: config.safeMode });
    const rawText = await this.client.createStructuredResponse(config, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]);
    const parsed = this.parseModelResponse(rawText, input, projectRoot, config, selectedFiles);
    return {
      ...parsed,
      meta: {
        taskType: input.taskType,
        projectRoot,
        selectedFiles,
        usedModel: config.model,
        usedSafeMode: config.safeMode,
        promptChars: userPrompt.length
      },
      rawText
    };
  }

  private normalizeConfig(input: Partial<DeveloperAssistantConfig>): DeveloperAssistantConfig {
    return {
      enabled: Boolean(input.enabled ?? DEFAULT_CONFIG.enabled),
      model: String(input.model || DEFAULT_CONFIG.model).trim() || DEFAULT_CONFIG.model,
      apiKey: String(input.apiKey || DEFAULT_CONFIG.apiKey),
      baseUrl: String(input.baseUrl || DEFAULT_CONFIG.baseUrl).trim() || DEFAULT_CONFIG.baseUrl,
      projectRoot: String(input.projectRoot || DEFAULT_CONFIG.projectRoot).trim() || DEFAULT_CONFIG.projectRoot,
      maxFiles: clamp(Number(input.maxFiles || DEFAULT_CONFIG.maxFiles), 1, 12),
      maxFileChars: clamp(Number(input.maxFileChars || DEFAULT_CONFIG.maxFileChars), 2000, 40000),
      requestTimeoutMs: clamp(Number(input.requestTimeoutMs || DEFAULT_CONFIG.requestTimeoutMs), 5000, 180000),
      safeMode: Boolean(input.safeMode ?? DEFAULT_CONFIG.safeMode),
      includeProjectTree: Boolean(input.includeProjectTree ?? DEFAULT_CONFIG.includeProjectTree),
      maxDiscoveryCandidates: clamp(Number(input.maxDiscoveryCandidates || DEFAULT_CONFIG.maxDiscoveryCandidates), 4, 20)
    };
  }

  private mergeConfig(overrideConfig?: Partial<DeveloperAssistantConfig>) {
    return this.normalizeConfig({ ...this.getConfig(), ...(overrideConfig || {}) });
  }

  private parseModelResponse(rawText: string, input: DevAssistantRunInput, projectRoot: string, config: DeveloperAssistantConfig, selectedFiles: string[]): DevAssistantResult {
    let parsed: any;
    try {
      parsed = JSON.parse(stripCodeFences(rawText));
    } catch (error) {
      throw new Error(`تعذر تحليل رد النموذج كـ JSON. راجع النموذج أو قلل السياق. ${(error as Error).message}`);
    }

    const implementation = Array.isArray(parsed.implementation)
      ? parsed.implementation.map((item: any) => ({
          path: String(item?.path || '').trim(),
          action: ['create', 'update', 'delete', 'note'].includes(String(item?.action || '')) ? item.action : 'note',
          content: String(item?.content || '')
        })).filter((item: { path: string; action: string; content: string }) => item.path || item.content)
      : [];
    const filesToUpdate = Array.from(new Set([
      ...((Array.isArray(parsed.filesToUpdate) ? parsed.filesToUpdate : []).map((item: unknown) => String(item || '').trim()).filter(Boolean)),
      ...implementation.filter((item: { action: string }) => item.action !== 'note').map((item: { path: string }) => item.path)
    ]));

    return {
      summary: normalizeTextItem(parsed.summary) || 'لا يوجد ملخص',
      currentState: normalizeTextList(parsed.currentState),
      gaps: normalizeTextList(parsed.gaps),
      selectedPhase: normalizeTextItem(parsed.selectedPhase) || input.taskType,
      filesToUpdate,
      implementation,
      verificationSteps: normalizeTextList(parsed.verificationSteps),
      risks: normalizeTextList(parsed.risks),
      meta: {
        taskType: input.taskType,
        projectRoot,
        selectedFiles,
        usedModel: config.model,
        usedSafeMode: config.safeMode,
        promptChars: rawText.length
      }
    };
  }
}
