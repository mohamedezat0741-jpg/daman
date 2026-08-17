import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db/database.js';
import { PermissionService } from './permission.service.js';
import { DevContextReaderService, classifyDevAssistantTask, resolveProjectRoot, validateProjectRoot } from './dev-context-reader.service.js';
import { DevPromptBuilder } from './dev-prompt-builder.js';
import { OpenAiDevClient } from './ai/openai-dev.client.js';
import type {
  DevAssistantBuildStatus,
  DevAssistantBuildTarget,
  DevAssistantDiscoverInput,
  DevAssistantDiscoveryResult,
  DevAssistantGitStatus,
  DevAssistantProjectOverview,
  DevAssistantResult,
  DevAssistantRunInput,
  DevAssistantMode,
  DevAssistantRootStatus,
  DevAssistantScope,
  DevAssistantSafetySummary,
  DevAssistantSelectedFile,
  DevAssistantSkippedFile,
  DevAssistantTaskClassification,
  DevAssistantValidationStatus,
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
  maxDiscoveryCandidates: 10,
  forceExactFilesOnly: false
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

function normalizeDiscoveryDomain(value: unknown) {
  const domain = String(value || '').trim();
  if (['ui', 'server', 'electron', 'shared', 'scripts', 'db', 'docs', 'root', 'other'].includes(domain)) {
    return domain as DevAssistantSelectedFile['domain'];
  }
  return 'other';
}

function normalizeSelectedFilesList(value: unknown): DevAssistantSelectedFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const record = item as Record<string, unknown>;
      const path = String(record.path || '').trim();
      if (!path) return null;
      return {
        path,
        reason: String(record.reason || '').trim() || 'ملف مثبت',
        priority: Number(record.priority || 0),
        source: String(record.source || 'smart_discovery') as DevAssistantSelectedFile['source'],
        domain: normalizeDiscoveryDomain(record.domain)
      };
    })
    .filter(Boolean) as DevAssistantSelectedFile[];
}

function normalizeSkippedFilesList(value: unknown): DevAssistantSkippedFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const record = item as Record<string, unknown>;
      const path = String(record.path || '').trim();
      if (!path) return null;
      return {
        path,
        reason: String(record.reason || '').trim() || 'ملف مستبعد',
        domain: normalizeDiscoveryDomain(record.domain)
      };
    })
    .filter(Boolean) as DevAssistantSkippedFile[];
}

function resolveMode(taskType: string, prompt: string): DevAssistantMode {
  const text = `${taskType} ${prompt}`.toLowerCase();
  if (text.includes('audit') || text.includes('فحص فقط') || text.includes('فحص') || text.includes('تدقيق') || text.includes('report only') || text.includes('no patch') || text.includes('no changes')) return 'audit';
  if (text.includes('implementation') || text.includes('implement') || text.includes('apply') || text.includes('نفذ') || text.includes('نفّذ') || text.includes('عدل') || text.includes('عدّل') || text.includes('اكتب الكود')) return 'implementation';
  if (text.includes('proposal') || text.includes('patch proposal') || text.includes('اقترح') || text.includes('اقتراح') || text.includes('patch')) return 'proposal';
  if (taskType === 'audit') return 'audit';
  if (taskType === 'validation') return 'audit';
  if (taskType === 'refactor') return 'proposal';
  if (taskType === 'migration') return 'audit';
  if (taskType === 'bug_fix') return 'implementation';
  return 'proposal';
}

function resolveScope(mode: DevAssistantMode, selectedCount: number, discoveredCount: number, exactOnly: boolean): DevAssistantScope {
  if (exactOnly || (mode === 'audit' && selectedCount > 0 && selectedCount === discoveredCount)) return 'exact_files';
  if (selectedCount > 0 && discoveredCount > selectedCount) return 'mixed';
  return 'smart_discovery';
}

function buildSafetySummary(_mode: DevAssistantMode, _safeMode: boolean): DevAssistantSafetySummary {
  return {
    fileWritesAllowed: false,
    migrationsAllowed: false,
    commandsAllowed: false
  };
}

const BUILD_TARGETS: DevAssistantBuildTarget[] = ['server', 'ui', 'electron'];
const BUILD_SCRIPTS: Record<DevAssistantBuildTarget, string> = {
  server: 'build:server',
  ui: 'build:ui',
  electron: 'build:electron'
};

function trimCommandOutput(output: string) {
  return output.trim().slice(-8_000);
}

function notRunBuildStatus(target: DevAssistantBuildTarget): DevAssistantBuildStatus {
  const script = BUILD_SCRIPTS[target];
  return {
    target,
    state: 'not_run',
    command: `npm run ${script}`,
    summary: 'لم يتم تشغيل هذا الفحص بعد. اضغط زر الفحص لتشغيله يدويًا.'
  };
}

function createNotCheckedGitStatus(): DevAssistantGitStatus {
  return {
    state: 'not_checked',
    summary: 'لم يتم فحص حالة Git بعد. اضغط زر الفحص لتحديث الملخص.',
    stagedCount: 0,
    unstagedCount: 0,
    untrackedCount: 0
  };
}

export interface DevAssistantToolAvailability {
  generatedAt: string;
  environment: {
    node: { available: boolean; version?: string };
    npm: { available: boolean; version?: string };
    git: { available: boolean; version?: string };
  };
  project: { rootValid: boolean; rootPath?: string; packageJsonPresent: boolean };
  scripts: string[];
  openai: { configured: boolean; model?: string; baseUrl?: string };
}

// Read-only environment probe. Runs a fixed `<bin> --version` only; no user input,
// short timeout, never throws. npm.cmd needs shell:true on Windows + Node 22 (EINVAL otherwise).
function probeBinaryVersion(binary: string, useShell: boolean): { available: boolean; version?: string } {
  try {
    const result = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 5_000, windowsHide: true, shell: useShell });
    if (result.error || result.status !== 0) return { available: false };
    const version = String(result.stdout || '').trim().split(/\r?\n/)[0] || undefined;
    return { available: true, version };
  } catch {
    return { available: false };
  }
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
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const config = this.getConfig();
    const overview = this.contextReader.getProjectOverview(config.projectRoot);
    const detectedRisks = [
      ...overview.detectedRisks,
      !config.enabled ? 'الوحدة غير مفعلة حاليًا.' : '',
      !config.apiKey ? 'مفتاح OpenAI API غير محفوظ، لذلك لا يمكن إرسال مهام AI.' : '',
      config.forceExactFilesOnly ? 'نطاق الملفات المحددة فقط مفعل؛ يجب اختيار ملفات صالحة يدويًا.' : ''
    ].filter(Boolean);
    return {
      ...overview,
      detectedRisks,
      summary: {
        ...overview.summary,
        currentSafetyMode: config.safeMode ? 'الوضع الآمن مفعل' : 'الوضع الآمن غير مفعل',
        currentModel: config.model,
        currentScope: config.forceExactFilesOnly ? 'exact_files' : 'smart_discovery',
        detectedRisks
      },
      config: { ...config, apiKey: config.apiKey ? '********' : '' }
    };
  }

  redetectProjectRoot(userId: string, projectRootInput?: string): DevAssistantRootStatus {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const config = this.getConfig();
    return validateProjectRoot(projectRootInput || config.projectRoot);
  }

  getToolAvailability(userId: string, input: { projectRoot?: string } = {}): DevAssistantToolAvailability {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const config = this.getConfig();
    const rootStatus = validateProjectRoot(input.projectRoot || config.projectRoot);
    const projectRoot = resolveProjectRoot(rootStatus.effectiveRoot);
    let packageJsonPresent = false;
    let scripts: string[] = [];
    try {
      const packageJsonPath = path.join(projectRoot, 'package.json');
      if (fs.existsSync(packageJsonPath)) {
        packageJsonPresent = true;
        const parsed = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as { scripts?: Record<string, string> };
        scripts = Object.keys(parsed.scripts || {});
      }
    } catch {
      packageJsonPresent = false;
      scripts = [];
    }
    return {
      generatedAt: new Date().toISOString(),
      environment: {
        node: { available: true, version: process.versions.node },
        npm: probeBinaryVersion(process.platform === 'win32' ? 'npm.cmd' : 'npm', true),
        git: probeBinaryVersion('git', false)
      },
      project: { rootValid: packageJsonPresent, rootPath: projectRoot, packageJsonPresent },
      scripts,
      // Never expose the API key — only whether it is configured, plus non-secret model/baseUrl.
      openai: { configured: Boolean(config.apiKey), model: config.model, baseUrl: config.baseUrl }
    };
  }

  getValidationStatus(userId: string, input: { projectRoot?: string; includeGitStatus?: boolean } = {}): DevAssistantValidationStatus {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const rootStatus = validateProjectRoot(input.projectRoot || this.getConfig().projectRoot);
    const projectRoot = resolveProjectRoot(rootStatus.effectiveRoot);
    return this.buildValidationStatus(
      projectRoot,
      rootStatus,
      Object.fromEntries(BUILD_TARGETS.map((target) => [target, notRunBuildStatus(target)])) as Record<DevAssistantBuildTarget, DevAssistantBuildStatus>,
      input.includeGitStatus ? this.inspectGitStatus(projectRoot) : createNotCheckedGitStatus()
    );
  }

  runBuildCheck(userId: string, input: { target?: DevAssistantBuildTarget; projectRoot?: string }): DevAssistantValidationStatus {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const target = input.target;
    if (!target || !BUILD_TARGETS.includes(target)) {
      throw new Error('حدد فحص بناء صالحًا: server أو ui أو electron');
    }
    const rootStatus = validateProjectRoot(input.projectRoot || this.getConfig().projectRoot);
    const projectRoot = resolveProjectRoot(rootStatus.effectiveRoot);
    const builds = Object.fromEntries(BUILD_TARGETS.map((item) => [item, notRunBuildStatus(item)])) as Record<DevAssistantBuildTarget, DevAssistantBuildStatus>;
    builds[target] = this.runBuildTarget(projectRoot, target);
    return this.buildValidationStatus(projectRoot, rootStatus, builds, createNotCheckedGitStatus());
  }

  discoverRelatedFiles(userId: string, input: DevAssistantDiscoverInput): DevAssistantDiscoveryResult {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    if (!input.prompt?.trim() && !(input.selectedFiles || []).length) {
      throw new Error('اكتب وصف المهمة أو اختر ملفًا واحدًا على الأقل قبل تشغيل الاكتشاف الذكي');
    }
    const config = this.mergeConfig(input.overrideConfig);
    const projectRoot = resolveProjectRoot(validateProjectRoot(config.projectRoot).effectiveRoot);
    return this.contextReader.discoverRelatedFiles(projectRoot, input, config);
  }

  async runTask(userId: string, input: DevAssistantRunInput): Promise<DevAssistantResult> {
    this.permissionService.ensure(userId, 'dev_assistant', 'manage', 'مساعد التطوير متاح للمخولين فقط');
    const config = this.mergeConfig(input.overrideConfig);
    if (!input.prompt?.trim()) throw new Error('وصف المهمة مطلوب');
    const requestedMode = input.mode ?? resolveMode(input.taskType, input.prompt);
    const taskClassification = classifyDevAssistantTask({
      taskType: input.taskType,
      mode: requestedMode,
      prompt: input.prompt,
      selectedFiles: input.selectedFiles
    });
    const projectRoot = resolveProjectRoot(validateProjectRoot(config.projectRoot).effectiveRoot);
    if (taskClassification.blocked) {
      return this.buildBlockedTaskResult(input, projectRoot, config, taskClassification);
    }
    if (!config.enabled) throw new Error('مساعد التطوير غير مفعل. فعله أولًا من إعدادات الوحدة.');
    const mode = input.mode ?? taskClassification.recommendedMode;
    if (mode === 'implementation' && !(input.selectedFiles || []).map((item) => String(item || '').trim()).filter(Boolean).length) {
      throw new Error('وضع التنفيذ يتطلب اختيار ملفات محددة وصالحة يدويًا قبل التشغيل.');
    }
    const overview = this.contextReader.getProjectOverview(projectRoot);
    const discovery = this.contextReader.discoverRelatedFiles(projectRoot, {
      taskType: input.taskType,
      mode,
      prompt: input.prompt,
      selectedFiles: input.selectedFiles,
      forceExactFilesOnly: mode === 'implementation' ? true : input.forceExactFilesOnly ?? config.forceExactFilesOnly,
      overrideConfig: input.overrideConfig
    }, config);
    const selectedFiles = discovery.recommendedSelection;
    if (mode === 'implementation' && !selectedFiles.length) {
      throw new Error('وضع التنفيذ يتطلب ملفات صحيحة محددة صراحة داخل المشروع الحالي.');
    }
    const fileContexts = this.contextReader.readSelectedFiles(projectRoot, selectedFiles, config);
    const projectTree = (input.includeProjectTree ?? config.includeProjectTree) ? this.contextReader.buildProjectTree(projectRoot) : undefined;
    const safety = buildSafetySummary(mode, config.safeMode);
    const systemPrompt = this.promptBuilder.buildSystemPrompt({ mode, safety, exactFilesOnly: discovery.forceExactFilesOnly });
    const userPrompt = this.promptBuilder.buildUserPrompt({ request: { ...input, mode }, overview, projectTree, fileContexts, safeMode: config.safeMode, discovery, mode, safety, taskClassification });
    const rawText = await this.client.createStructuredResponse(config, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]);
    const parsed = this.parseModelResponse(rawText, input, projectRoot, config, selectedFiles, discovery, mode, safety, taskClassification);
    return {
      ...parsed,
      meta: {
        taskType: input.taskType,
        mode,
        scope: discovery.scope,
        projectRoot,
        selectedFiles,
        usedModel: config.model,
        usedSafeMode: config.safeMode,
        promptChars: userPrompt.length
      },
      rawText
    };
  }

  private buildBlockedTaskResult(
    input: DevAssistantRunInput,
    projectRoot: string,
    config: DeveloperAssistantConfig,
    taskClassification: DevAssistantTaskClassification
  ): DevAssistantResult {
    const safety = buildSafetySummary('audit', config.safeMode);
    const risks = taskClassification.risks.length ? taskClassification.risks : [taskClassification.reason];
    return {
      mode: 'audit',
      scope: 'exact_files',
      taskClassification,
      summary: 'تم حظر الطلب قبل إرساله للنموذج لأنه يخالف قواعد أمان مساعد التطوير.',
      currentState: [
        'لم يتم قراءة ملفات عميقة لهذا الطلب.',
        'لم يتم إرسال الطلب إلى نموذج AI.',
        'لم يتم تشغيل أوامر أو كتابة ملفات أو تنفيذ إجراءات أعمال.'
      ],
      gaps: [],
      problem: ['الطلب يتضمن إجراء غير مسموح في مساعد التطوير.'],
      probableCause: [taskClassification.reason],
      proposedPlan: [
        'حوّل الطلب إلى تدقيق أو اقتراح تعديل محدود بدون تشغيل أو تطبيق.',
        'اختر ملفات محددة إذا كان المطلوب تنفيذًا مقترحًا على الكود.',
        'استخدم أزرار التحقق اليدوية فقط لفحوص البناء وGit.'
      ],
      manualInterventionRequired: true,
      manualInterventionReason: 'يلزم تعديل صياغة الطلب أو تنفيذ الإجراء خارج مساعد التطوير بموافقة بشرية واضحة.',
      selectedPhase: 'حظر أمني',
      result: 'طلب محظور أمنيًا',
      nextStep: 'عدّل الطلب ليكون تدقيقًا أو خطة تعديل آمنة بدون أوامر أو ترحيلات أو إجراءات أعمال.',
      filesToUpdate: [],
      selectedFilesDetails: [],
      skippedFiles: [],
      safety,
      warnings: risks,
      implementation: [],
      verificationSteps: [],
      risks,
      meta: {
        taskType: input.taskType,
        mode: 'audit',
        scope: 'exact_files',
        projectRoot,
        selectedFiles: [],
        usedModel: config.model,
        usedSafeMode: config.safeMode,
        promptChars: input.prompt.length
      },
      rawText: ''
    };
  }

  private buildValidationStatus(
    projectRoot: string,
    rootStatus: DevAssistantRootStatus,
    builds: Record<DevAssistantBuildTarget, DevAssistantBuildStatus>,
    git: DevAssistantGitStatus
  ): DevAssistantValidationStatus {
    return {
      projectRoot,
      rootStatus,
      builds,
      git,
      generatedAt: new Date().toISOString()
    };
  }

  private runBuildTarget(projectRoot: string, target: DevAssistantBuildTarget): DevAssistantBuildStatus {
    const script = BUILD_SCRIPTS[target];
    const commandName = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const command = `${commandName} run ${script}`;
    const result = spawnSync(commandName, ['run', script], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 180_000,
      windowsHide: true,
      // Windows + Node 22 refuse to spawn npm.cmd (.cmd) directly without a shell (EINVAL).
      // Safe here: `script` comes from the fixed BUILD_SCRIPTS allow-list, never user input.
      shell: true
    });
    const output = trimCommandOutput([result.stdout, result.stderr].filter(Boolean).join('\n'));
    const exitCode = typeof result.status === 'number' ? result.status : result.error ? 1 : 0;
    const failed = Boolean(result.error) || exitCode !== 0;
    const errorText = result.error ? ` ${result.error.message}` : '';
    return {
      target,
      state: failed ? 'failed' : 'passed',
      command,
      summary: failed
        ? `فشل فحص ${target} برمز خروج ${exitCode}.${errorText}`
        : `نجح فحص ${target}.`,
      exitCode,
      output,
      ranAt: new Date().toISOString()
    };
  }

  private inspectGitStatus(projectRoot: string): DevAssistantGitStatus {
    const result = spawnSync('git', ['status', '--short', '--branch'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true
    });
    const output = trimCommandOutput([result.stdout, result.stderr].filter(Boolean).join('\n'));
    if (result.error || result.status !== 0) {
      return {
        state: 'error',
        summary: `تعذر قراءة حالة Git.${result.error ? ` ${result.error.message}` : ''}`,
        stagedCount: 0,
        unstagedCount: 0,
        untrackedCount: 0,
        output,
        checkedAt: new Date().toISOString()
      };
    }

    const lines = output.split(/\r?\n/).filter(Boolean);
    const branch = lines.find((line) => line.startsWith('## '))?.replace(/^##\s+/, '');
    const fileLines = lines.filter((line) => !line.startsWith('## '));
    const untrackedCount = fileLines.filter((line) => line.startsWith('??')).length;
    const stagedCount = fileLines.filter((line) => line[0] && line[0] !== ' ' && !line.startsWith('??')).length;
    const unstagedCount = fileLines.filter((line) => line[1] && line[1] !== ' ' && !line.startsWith('??')).length;
    const state: DevAssistantGitStatus['state'] = stagedCount > 0 ? 'staged' : (unstagedCount > 0 || untrackedCount > 0) ? 'dirty' : 'clean';
    const summary = state === 'clean'
      ? 'حالة Git نظيفة ولا توجد تغييرات ظاهرة.'
      : state === 'staged'
        ? `توجد تغييرات staged (${stagedCount}) مع تغييرات غير staged (${unstagedCount}) وملفات جديدة (${untrackedCount}).`
        : `توجد تغييرات غير محفوظة: غير staged (${unstagedCount}) وملفات جديدة (${untrackedCount}).`;

    return {
      state,
      summary,
      stagedCount,
      unstagedCount,
      untrackedCount,
      branch,
      output,
      checkedAt: new Date().toISOString()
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
      maxDiscoveryCandidates: clamp(Number(input.maxDiscoveryCandidates || DEFAULT_CONFIG.maxDiscoveryCandidates), 4, 20),
      forceExactFilesOnly: Boolean(input.forceExactFilesOnly ?? DEFAULT_CONFIG.forceExactFilesOnly)
    };
  }

  private mergeConfig(overrideConfig?: Partial<DeveloperAssistantConfig>) {
    return this.normalizeConfig({ ...this.getConfig(), ...(overrideConfig || {}) });
  }

  private parseModelResponse(
    rawText: string,
    input: DevAssistantRunInput,
    projectRoot: string,
    config: DeveloperAssistantConfig,
    selectedFiles: string[],
    discovery: DevAssistantDiscoveryResult,
    mode: DevAssistantMode,
    safety: DevAssistantSafetySummary,
    taskClassification: DevAssistantTaskClassification
  ): DevAssistantResult {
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
    const selectedFilesDetails = normalizeSelectedFilesList(parsed.selectedFiles ?? parsed.selectedFilesDetails ?? discovery.selectedFiles);
    const skippedFiles = normalizeSkippedFilesList(parsed.skippedFiles ?? discovery.skippedFiles);
    const effectiveMode = (String(parsed.mode || parsed.MODE || mode).toLowerCase() as DevAssistantMode) || mode;
    const effectiveScope = (String(parsed.scope || parsed.SCOPE || discovery.scope).toLowerCase() as DevAssistantScope) || discovery.scope;
    const resultText = normalizeTextItem(parsed.result || parsed.RESULT || parsed.summary) || 'لا يوجد ملخص';
    const nextStepText = normalizeTextItem(parsed.nextStep || parsed['NEXT STEP'] || parsed.next_step) || 'اعتمد النتيجة أو راجع الملفات المثبتة يدويًا.';
    const selectedPhase = normalizeTextItem(parsed.selectedPhase) || input.taskType;
    const warnings = normalizeTextList(parsed.warnings || discovery.warnings);
    const currentState = normalizeTextList(parsed.currentState);
    const gaps = normalizeTextList(parsed.gaps);
    const problem = normalizeTextList(parsed.problem || parsed.issue || parsed.gaps);
    const probableCause = normalizeTextList(parsed.probableCause || parsed.rootCause || parsed.cause);
    const proposedPlan = normalizeTextList(parsed.proposedPlan || parsed.plan || parsed.nextSteps || parsed.verificationPlan);
    const verificationSteps = normalizeTextList(parsed.verificationSteps || parsed.verificationCommands);
    const manualValue = parsed.manualInterventionRequired ?? parsed.needsManualIntervention ?? parsed.manualIntervention;
    const manualInterventionRequired = typeof manualValue === 'boolean'
      ? manualValue
      : /نعم|yes|required|manual|يدوي/i.test(String(manualValue || ''));
    const manualInterventionReason = normalizeTextItem(parsed.manualInterventionReason || parsed.manualIntervention || parsed.nextStep)
      || (manualInterventionRequired ? 'يحتاج مراجعة بشرية قبل أي تطبيق.' : 'لا يحتاج تدخلًا يدويًا قبل مراجعة الخطة.');
    const effectiveImplementation = effectiveMode === 'audit' ? [] : implementation;
    const effectiveFilesToUpdate = effectiveMode === 'audit' ? [] : filesToUpdate;
    if (effectiveMode === 'audit' && (implementation.length || filesToUpdate.length)) {
      warnings.push('تم تجاهل أي محتوى تنفيذ لأن وضع التدقيق للقراءة والتحليل فقط.');
    }
    const parsedSafety = parsed.safety && typeof parsed.safety === 'object'
      ? parsed.safety as Record<string, unknown>
      : {};
    const effectiveSafety: DevAssistantSafetySummary = {
      fileWritesAllowed: safety.fileWritesAllowed && Boolean(parsedSafety.fileWritesAllowed ?? safety.fileWritesAllowed),
      migrationsAllowed: safety.migrationsAllowed && Boolean(parsedSafety.migrationsAllowed ?? safety.migrationsAllowed),
      commandsAllowed: safety.commandsAllowed && Boolean(parsedSafety.commandsAllowed ?? safety.commandsAllowed)
    };

    return {
      mode: effectiveMode,
      scope: effectiveScope,
      taskClassification,
      summary: normalizeTextItem(parsed.summary) || resultText,
      currentState,
      gaps,
      problem: problem.length ? problem : (gaps.length ? gaps : [resultText]),
      probableCause: probableCause.length ? probableCause : ['لم يحدد النموذج سببًا محتملًا كافيًا.'],
      proposedPlan: proposedPlan.length ? proposedPlan : [nextStepText],
      manualInterventionRequired,
      manualInterventionReason,
      selectedPhase,
      result: resultText,
      nextStep: nextStepText,
      filesToUpdate: effectiveFilesToUpdate,
      selectedFilesDetails,
      skippedFiles,
      safety: effectiveSafety,
      warnings,
      implementation: effectiveImplementation,
      verificationSteps,
      risks: normalizeTextList(parsed.risks),
      meta: {
        taskType: input.taskType,
        mode: effectiveMode,
        scope: effectiveScope,
        projectRoot,
        selectedFiles,
        usedModel: config.model,
        usedSafeMode: config.safeMode,
        promptChars: rawText.length
      }
    };
  }
}
