import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  DevAssistantDiscoveryCandidate,
  DevAssistantDiscoveryDomain,
  DevAssistantDiscoveryGroup,
  DevAssistantDiscoveryResult,
  DevAssistantProjectOverview,
  DevAssistantMode,
  DevAssistantRootStatus,
  DevAssistantScope,
  DevAssistantTaskClassification,
  DevAssistantSelectedFile,
  DevAssistantSkippedFile,
  DevAssistantSelectionSource,
  DeveloperAssistantConfig,
  DevAssistantDiscoverInput
} from '../types/dev-assistant.types.js';

const ALLOWED_ROOTS = ['app', 'docs', 'scripts'];
const ALLOWED_FILES = new Set(['package.json', 'tsconfig.base.json', 'tsconfig.server.json', 'tsconfig.electron.json', 'vite.config.ts', 'README_AR.md']);
const BLOCKED_SEGMENTS = new Set(['node_modules', 'dist', 'data', '.git']);
const TEXT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.sql', '.md', '.mjs', '.cjs', '.css', '.html']);
const STOP_WORDS = new Set([
  'في', 'من', 'على', 'الى', 'إلى', 'عن', 'او', 'أو', 'ثم', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك',
  'the', 'and', 'for', 'with', 'from', 'into', 'this', 'that', 'then', 'than',
  'اعم', 'اعمل', 'اعطني', 'اعطنى', 'حدد', 'حددلي', 'اقترح', 'اقتراح', 'محدود', 'آمن', 'امن', 'فقط', 'داخل',
  'بدون', 'تغيير', 'النظام', 'المشروع', 'الحالي', 'مرحلة', 'واحدة', 'سريع', 'سريعا', 'سريعاً',
  'اذا', 'إذا', 'مثل', 'عام', 'عامة', 'ملاحظات'
]);
const WEAK_KEYWORDS = new Set([
  'عملي', 'عميق', 'phase', 'patch', 'الملفات', 'للملفات', 'المختارة',
  'daman', 'pos', 'error', 'object', 'structured', 'results', 'result', 'json',
  'نتائج', 'النتيجة', 'التحليل', 'المشكلة', 'المطلوب', 'سبب', 'قسم', 'الفجوات',
  'حالي', 'حاليا', 'الحالية', 'اعتمد', 'فقط', 'لكن', 'غير', 'نفس', 'developer', 'assistant'
]);
const DOC_PATH_PATTERNS = ['docs/', 'readme'];
const DEV_ASSISTANT_PATH_PATTERNS = [
  'app/ui/modules/dev-assistant/',
  'app/server/services/dev-assistant',
  'app/server/services/dev-context-reader',
  'app/server/services/dev-prompt-builder',
  'app/server/services/ai/openai-dev.client',
  'app/server/types/dev-assistant.types.ts'
];
const BUSINESS_PRIORITY_RULES: Array<{ pattern: string; score: number }> = [
  { pattern: 'app/ui/modules/', score: 24 },
  { pattern: 'app/server/services/', score: 20 },
  { pattern: 'app/server/repositories/', score: 18 },
  { pattern: 'app/electron/', score: 16 },
  { pattern: 'app/shared/', score: 12 },
  { pattern: 'docs/', score: -30 },
  { pattern: 'readme', score: -30 }
];
const TASK_KEYWORDS: Record<string, string[]> = {
  audit: ['audit', 'فحص', 'تدقيق'],
  bug_fix: ['bug', 'error', 'fix', 'إصلاح', 'خطأ'],
  patch_proposal: ['patch', 'proposal', 'اقتراح', 'تعديل'],
  migration: ['migration', 'schema', 'sql', 'ترحيل', 'قاعدة'],
  refactor: ['refactor', 'تنظيف', 'إعادة', 'هيكلة'],
  validation: ['validation', 'verify', 'build', 'test', 'تحقق', 'فحص']
};
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOMAIN_LABELS: Record<DevAssistantDiscoveryDomain, string> = {
  ui: 'واجهة المستخدم',
  server: 'الخادم والخدمات',
  electron: 'Electron',
  shared: 'أنواع مشتركة',
  scripts: 'سكريبتات',
  db: 'قاعدة البيانات',
  docs: 'توثيق',
  root: 'ملفات الجذر',
  other: 'أخرى'
};

function normalizeSlash(value: string) {
  return value.split(path.sep).join('/');
}

function unique<T>(items: T[]) {
  return Array.from(new Set(items));
}

function safeReadText(filePath: string, maxChars: number) {
  return fs.readFileSync(filePath, 'utf8').slice(0, maxChars);
}

function tokenizeText(input: string) {
  return unique(
    input
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_./-]+/gu, ' ')
      .split(/\s+/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 2)
      .filter((item) => !STOP_WORDS.has(item))
      .filter((item) => !WEAK_KEYWORDS.has(item))
  );
}

function normalizeTerm(term: string) {
  return term.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '').trim();
}

function hasAnyPattern(target: string, patterns: string[]) {
  return patterns.some((pattern) => target.includes(pattern));
}

function inferTargetMode(input: DevAssistantDiscoverInput, normalizedTerms: string[]) {
  const combined = `${input.prompt || ''} ${(input.selectedFiles || []).join(' ')}`.toLowerCase();
  const wantsDocs = /docs|readme|توثيق|documentation/.test(combined);
  const wantsDevAssistant = /developer assistant|dev-assistant|مساعد التطوير|structured|object|render|عرض|واجهة/.test(combined)
    || normalizedTerms.some((term) => ['developer', 'assistant', 'render', 'object', 'structured'].includes(term));
  return { wantsDocs, wantsDevAssistant };
}

function resolveMode(input: DevAssistantDiscoverInput): DevAssistantMode {
  const prompt = `${input.prompt || ''} ${(input.selectedFiles || []).join(' ')}`.toLowerCase();
  if (prompt.includes('audit') || prompt.includes('فحص فقط') || prompt.includes('فحص') || prompt.includes('تدقيق') || prompt.includes('report only') || prompt.includes('no patch') || prompt.includes('no changes')) return 'audit';
  if (prompt.includes('implementation') || prompt.includes('implement') || prompt.includes('apply') || prompt.includes('نفذ') || prompt.includes('نفّذ') || prompt.includes('عدل') || prompt.includes('عدّل') || prompt.includes('اكتب الكود')) return 'implementation';
  if (prompt.includes('proposal') || prompt.includes('patch proposal') || prompt.includes('اقترح') || prompt.includes('اقتراح') || prompt.includes('patch')) return 'proposal';
  if (input.taskType === 'audit') return 'audit';
  if (input.taskType === 'validation') return 'audit';
  if (input.taskType === 'refactor') return 'proposal';
  if (input.taskType === 'migration') return 'audit';
  if (input.taskType === 'bug_fix') return 'implementation';
  return 'proposal';
}

function resolveScope(mode: DevAssistantMode, selectedPins: number, discoveredCount: number, exactOnly: boolean): DevAssistantScope {
  if (exactOnly || (mode === 'audit' && selectedPins > 0 && discoveredCount === selectedPins)) {
    return 'exact_files';
  }
  if (selectedPins > 0 && discoveredCount > selectedPins) {
    return 'mixed';
  }
  return 'smart_discovery';
}

function hasPackageJson(candidate: string) {
  return fs.existsSync(path.join(candidate, 'package.json'));
}

function findNearestProjectRoot(startPath: string) {
  let current = path.resolve(startPath || process.cwd());
  if (fs.existsSync(current) && fs.statSync(current).isFile()) {
    current = path.dirname(current);
  }

  while (true) {
    if (hasPackageJson(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
}

export function resolveProjectRoot(input?: string) {
  const candidate = path.resolve((input || process.cwd()).trim() || process.cwd());
  const manifest = path.join(candidate, 'package.json');
  if (!fs.existsSync(manifest)) throw new Error(`مسار المشروع غير صالح أو لا يحتوي package.json: ${candidate}`);
  return candidate;
}

export function validateProjectRoot(input?: string): DevAssistantRootStatus {
  const savedRoot = String(input || '').trim();
  const normalizedSavedRoot = savedRoot ? path.resolve(savedRoot) : '';
  const isSavedRootValid = Boolean(normalizedSavedRoot && hasPackageJson(normalizedSavedRoot));
  const detectedRoot = [
    savedRoot,
    process.cwd(),
    MODULE_DIR
  ].map((candidate) => findNearestProjectRoot(candidate)).find(Boolean) || '';
  const effectiveRoot = isSavedRootValid ? normalizedSavedRoot : detectedRoot;
  const packageJsonExists = Boolean(effectiveRoot && hasPackageJson(effectiveRoot));
  const isUsingDetectedRoot = !isSavedRootValid && Boolean(detectedRoot);
  const message = isSavedRootValid
    ? 'مسار المشروع المحفوظ صالح ويحتوي على package.json.'
    : detectedRoot
      ? `مسار المشروع المحفوظ غير صالح أو لا يحتوي package.json. تم اكتشاف الجذر الحالي: ${detectedRoot}`
      : 'مسار المشروع المحفوظ غير صالح، وتعذر اكتشاف جذر يحتوي على package.json.';

  return {
    savedRoot: normalizedSavedRoot,
    detectedRoot,
    effectiveRoot,
    isSavedRootValid,
    isUsingDetectedRoot,
    packageJsonExists,
    message
  };
}

function isAllowedRelativePath(relativePath: string) {
  const normalized = normalizeSlash(relativePath).replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..')) return false;
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length) return false;
  if (parts.some((part) => BLOCKED_SEGMENTS.has(part))) return false;
  if (ALLOWED_FILES.has(parts[0])) return true;
  return ALLOWED_ROOTS.includes(parts[0]);
}

function getPathTerms(relativePath: string) {
  const normalized = normalizeSlash(relativePath).toLowerCase();
  const fileName = path.posix.basename(normalized);
  const fileStem = fileName.replace(/\.[^.]+$/, '');
  const parts = normalized.split('/').flatMap((part) => part.split(/[-_.]/g));
  return unique([normalized, fileName, fileStem, ...parts].map(normalizeTerm).filter(Boolean));
}

function isTextFile(relativePath: string) {
  return TEXT_EXTENSIONS.has(path.extname(relativePath).toLowerCase());
}

function getDiscoveryDomain(relativePath: string): DevAssistantDiscoveryDomain {
  const normalized = normalizeSlash(relativePath).toLowerCase();
  if (normalized.startsWith('app/ui/')) return 'ui';
  if (normalized.startsWith('app/server/db/') || normalized.includes('/migrations/')) return 'db';
  if (normalized.startsWith('app/server/')) return 'server';
  if (normalized.startsWith('app/electron/')) return 'electron';
  if (normalized.startsWith('app/shared/')) return 'shared';
  if (normalized.startsWith('scripts/')) return 'scripts';
  if (normalized.startsWith('docs/') || normalized.includes('readme')) return 'docs';
  if (!normalized.includes('/')) return 'root';
  return 'other';
}

function groupCandidatesByDomain(candidates: DevAssistantDiscoveryCandidate[]): DevAssistantDiscoveryGroup[] {
  const order: DevAssistantDiscoveryDomain[] = ['ui', 'server', 'electron', 'shared', 'scripts', 'db', 'docs', 'root', 'other'];
  return order
    .map((domain) => ({
      domain,
      label: DOMAIN_LABELS[domain],
      candidates: candidates.filter((candidate) => candidate.domain === domain)
    }))
    .filter((group) => group.candidates.length > 0);
}

function countFilesIn(root: string, folder: string, predicate: (relativePath: string) => boolean = () => true) {
  const start = path.join(root, folder);
  if (!fs.existsSync(start)) return 0;
  let count = 0;
  const walk = (relativePath: string) => {
    const absolute = path.join(root, relativePath);
    if (!fs.existsSync(absolute)) return;
    const stat = fs.statSync(absolute);
    if (!stat.isDirectory()) {
      if (predicate(normalizeSlash(relativePath))) count += 1;
      return;
    }
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (BLOCKED_SEGMENTS.has(entry.name)) continue;
      walk(relativePath ? `${relativePath}/${entry.name}` : entry.name);
    }
  };
  walk(folder);
  return count;
}

export function classifyDevAssistantTask(input: {
  taskType?: string;
  mode?: DevAssistantMode;
  prompt?: string;
  selectedFiles?: string[];
}): DevAssistantTaskClassification {
  const text = `${input.taskType || ''} ${input.mode || ''} ${input.prompt || ''} ${(input.selectedFiles || []).join(' ')}`.toLowerCase();
  const risks: string[] = [];
  const hasCommandRequest = /(npm|powershell|cmd|git|pytest|shell|terminal|أمر|كوماند)/i.test(text)
    && /(run|execute|start|شغل|نفذ|نفّذ|تشغيل)/i.test(text);
  const hasMigrationRequest = input.taskType === 'migration' || /(migration|migrations|schema|drop table|alter table|ترحيل|ترحيلات|مخطط قاعدة|تعديل قاعدة)/i.test(text);
  const hasAutoApplyRequest = /(auto.?apply|apply changes|write files|overwrite|طبق|طبّق|اكتب على الملفات|عدّل الملفات مباشرة|تطبيق تلقائي)/i.test(text);
  const hasDestructiveRequest = /(rm -rf|git reset|delete all|drop table|truncate|format|احذف كل|حذف كامل|امسح قاعدة|تصفير قاعدة)/i.test(text);
  const hasBusinessActionRequest = /(بيع|فاتورة|دفع|تحصيل|تسوية|رصيد|مخزون|عميل|مورد|تسويق|تقارير|sale|invoice|payment|settlement|stock|customer|supplier|marketing|reports)/i.test(text)
    && /(نفذ|نفّذ|طبق|طبّق|أنشئ|سجل|ارحل|post|create|apply|execute|replay)/i.test(text);

  if (hasMigrationRequest) risks.push('طلبات الترحيل أو تعديل قاعدة البيانات غير مفعلة في هذا المساعد.');
  if (hasCommandRequest) risks.push('تشغيل الأوامر من مهمة AI غير مسموح؛ استخدم أزرار التحقق اليدوية فقط.');
  if (hasAutoApplyRequest) risks.push('التطبيق التلقائي أو الكتابة المباشرة على الملفات ممنوع.');
  if (hasDestructiveRequest) risks.push('الطلب يحتوي على إجراء تدميري أو واسع النطاق.');
  if (hasBusinessActionRequest) risks.push('تنفيذ إجراءات أعمال داخل POS أو التسويق أو التقارير غير مسموح من مساعد التطوير.');

  if (risks.length) {
    return {
      category: 'dangerous_blocked',
      label: 'طلب محظور أمنيًا',
      blocked: true,
      reason: risks[0],
      recommendedMode: 'audit',
      risks
    };
  }

  if (input.mode === 'implementation' || /(implementation|implement|نفذ|نفّذ|اكتب الكود|عدّل)/i.test(text)) {
    return { category: 'implementation', label: 'تنفيذ مقترح', blocked: false, reason: 'الطلب يحتاج خطة تعديل مقيدة بالملفات المحددة.', recommendedMode: 'implementation', risks: [] };
  }
  if (input.taskType === 'bug_fix' || /(bug|fix|error|خطأ|عطل|إصلاح)/i.test(text)) {
    return { category: 'bug_fix', label: 'تحليل خطأ', blocked: false, reason: 'الطلب يبدو متعلقًا بتشخيص خطأ أو إصلاح عطل.', recommendedMode: 'proposal', risks: [] };
  }
  if (input.taskType === 'refactor' || /(refactor|تنظيف|إعادة هيكلة|هيكلة)/i.test(text)) {
    return { category: 'refactor', label: 'إعادة هيكلة آمنة', blocked: false, reason: 'الطلب يبدو إعادة تنظيم أو تحسين بنية بدون تغيير سلوك مقصود.', recommendedMode: 'proposal', risks: [] };
  }
  if (input.taskType === 'validation' || /(validation|verify|build|test|تحقق|اختبار|فحص البناء)/i.test(text)) {
    return { category: 'validation', label: 'تحقق يدوي', blocked: false, reason: 'الطلب متعلق بالتحقق أو اقتراح أوامر فحص بدون تشغيل تلقائي.', recommendedMode: 'audit', risks: [] };
  }
  if (input.taskType === 'audit' || /(audit|فحص|تدقيق|review)/i.test(text)) {
    return { category: 'audit', label: 'تدقيق', blocked: false, reason: 'الطلب قراءة وتحليل بدون تعديلات.', recommendedMode: 'audit', risks: [] };
  }
  return { category: 'implementation', label: 'اقتراح تعديل', blocked: false, reason: 'لم يظهر خطر مباشر، وسيتم التعامل معه كاقتراح تعديل آمن.', recommendedMode: 'proposal', risks: [] };
}

export class DevContextReaderService {
  getProjectOverview(projectRoot: string): DevAssistantProjectOverview {
    const rootStatus = validateProjectRoot(projectRoot);
    const root = resolveProjectRoot(rootStatus.effectiveRoot);
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string; scripts?: Record<string, string> };
    const listFiles = (folder: string) => {
      const full = path.join(root, folder);
      if (!fs.existsSync(full)) return [] as string[];
      return fs.readdirSync(full).map((name) => `${folder}/${name}`).sort();
    };
    const scripts = Object.keys(packageJson.scripts || {}).sort();
    const moduleFiles = listFiles('app/ui/modules');
    const migrationFiles = listFiles('app/server/db/migrations');
    const docsFiles = listFiles('docs');
    const servicesCount = countFilesIn(root, 'app/server/services', (relativePath) => /\.(ts|js|mjs|cjs)$/.test(relativePath));
    const uiModulesCount = moduleFiles.length;
    const migrationsCount = migrationFiles.length;
    const packageScriptsCount = scripts.length;
    const detectedRisks = [
      !rootStatus.isSavedRootValid ? 'مسار المشروع المحفوظ غير صالح ويحتاج اعتماد الجذر المكتشف.' : '',
      migrationsCount > 0 ? 'المشروع يحتوي ملفات ترحيل؛ لا يتم تعديلها أو تشغيلها من هذه الوحدة.' : '',
      !packageScriptsCount ? 'لا توجد أوامر package.json ظاهرة للتحقق.' : ''
    ].filter(Boolean);

    return {
      projectRoot: root,
      rootStatus,
      packageName: packageJson.name || 'unknown',
      summary: {
        projectName: packageJson.name || 'unknown',
        rootPath: root,
        gitState: 'not_checked',
        servicesCount,
        uiModulesCount,
        migrationsCount,
        packageScriptsCount,
        currentSafetyMode: 'غير محدد',
        currentModel: 'غير محدد',
        currentScope: 'smart_discovery',
        detectedRisks
      },
      scripts,
      moduleFiles,
      migrationFiles,
      docsFiles,
      servicesCount,
      uiModulesCount,
      migrationsCount,
      packageScriptsCount,
      detectedRisks,
      notes: [
        'مساعد التطوير يقرأ فقط الملفات المسموح بها داخل app وdocs وscripts وملفات الجذر المحددة.',
        'الوضع الآمن يمنع طلبات إعادة بناء المشروع كاملًا أو التطبيق التلقائي.',
        'المخرجات تظل اقتراحات تعديل برمجي وليست تنفيذًا تلقائيًا على الملفات.'
      ]
    };
  }

  readSelectedFiles(projectRoot: string, selectedFiles: string[], config: DeveloperAssistantConfig) {
    const root = resolveProjectRoot(projectRoot);
    const deduped = unique((selectedFiles || []).map((item) => normalizeSlash(String(item || '').trim())).filter(Boolean));
    if (!deduped.length) throw new Error('اختر ملفًا واحدًا على الأقل للسياق');
    if (deduped.length > config.maxFiles) throw new Error(`الحد الأقصى لملفات السياق المقروءة فعليًا هو ${config.maxFiles}`);

    return deduped.map((relativePath) => {
      if (!isAllowedRelativePath(relativePath)) throw new Error(`ملف غير مسموح داخل السياق: ${relativePath}`);
      const absolutePath = path.resolve(root, relativePath);
      if (!absolutePath.startsWith(root)) throw new Error(`محاولة وصول غير مسموحة: ${relativePath}`);
      if (!fs.existsSync(absolutePath)) throw new Error(`الملف غير موجود: ${relativePath}`);
      const stat = fs.statSync(absolutePath);
      if (!stat.isFile()) throw new Error(`العنصر ليس ملفًا: ${relativePath}`);
      const content = safeReadText(absolutePath, config.maxFileChars);
      return {
        path: relativePath,
        size: stat.size,
        truncated: stat.size > config.maxFileChars,
        content
      };
    });
  }

  discoverRelatedFiles(projectRoot: string, input: DevAssistantDiscoverInput, config: DeveloperAssistantConfig): DevAssistantDiscoveryResult {
    const root = resolveProjectRoot(projectRoot);
    const allFiles = this.listAllowedFiles(root);
    if (!allFiles.length) throw new Error('تعذر فهرسة الملفات المسموح بها داخل المشروع');

    const mode = input.mode ?? resolveMode(input);
    const taskClassification = classifyDevAssistantTask({ ...input, mode });
    const exactFilesOnly = mode === 'implementation' || Boolean(input.forceExactFilesOnly ?? config.forceExactFilesOnly);
    const allowedFileSet = new Set(allFiles);
    const manualSkippedFiles: DevAssistantSkippedFile[] = [];
    const rawSelectedFiles = unique((input.selectedFiles || []).map((item) => normalizeSlash(String(item || '').trim())).filter(Boolean));
    const selectedFiles = rawSelectedFiles.filter((relativePath) => {
      if (!isAllowedRelativePath(relativePath)) {
        manualSkippedFiles.push({ path: relativePath, reason: 'المسار خارج الملفات المسموح بها للقراءة', domain: getDiscoveryDomain(relativePath) });
        return false;
      }
      if (!allowedFileSet.has(relativePath)) {
        manualSkippedFiles.push({ path: relativePath, reason: 'الملف غير موجود داخل جذر المشروع الحالي أو غير قابل للقراءة', domain: getDiscoveryDomain(relativePath) });
        return false;
      }
      return true;
    });
    const selectedSet = new Set(selectedFiles);
    const selectedNames = selectedFiles.map((item) => path.posix.basename(item).replace(/\.[^.]+$/, '').toLowerCase());
    const selectedDirs = selectedFiles.map((item) => path.posix.dirname(item).toLowerCase());
    const rawTerms = tokenizeText([input.prompt, input.taskType, ...selectedFiles, ...(TASK_KEYWORDS[input.taskType] || [])].join(' '));
    const normalizedTerms = unique(rawTerms.map(normalizeTerm).filter(Boolean)).slice(0, 18);
    const { wantsDocs, wantsDevAssistant } = inferTargetMode(input, normalizedTerms);
    const promptLower = normalizeSlash(String(input.prompt || '')).toLowerCase();
    const pinnedByPath = new Map<string, DevAssistantSelectedFile>();
    const warnings: string[] = [];

    const upsertPin = (pathValue: string, reason: string, priority: number, source: DevAssistantSelectedFile['source']) => {
      const current = pinnedByPath.get(pathValue);
      if (!current || priority > current.priority) {
        pinnedByPath.set(pathValue, { path: pathValue, reason, priority, source, domain: getDiscoveryDomain(pathValue) });
      }
    };

    for (const relativePath of selectedFiles) {
      upsertPin(relativePath, 'ملف مثبت يدويًا من واجهة مساعد التطوير', 950, 'manual_pin');
    }

    for (const relativePath of allFiles) {
      const normalizedPath = normalizeSlash(relativePath).toLowerCase();
      const fileName = path.posix.basename(normalizedPath);
      const fileStem = fileName.replace(/\.[^.]+$/, '');

      if (promptLower.includes(normalizedPath)) {
        upsertPin(relativePath, 'اسم المسار مذكور صراحة في الطلب', 1000, 'exact_path');
        continue;
      }

      if (promptLower.includes(fileName)) {
        upsertPin(relativePath, 'اسم الملف مذكور صراحة في الطلب', 900, 'filename_exact');
        continue;
      }

    }

    const pinnedPaths = Array.from(pinnedByPath.values()).sort((a, b) => b.priority - a.priority || a.path.localeCompare(b.path));
    const candidates: DevAssistantDiscoveryCandidate[] = [];

    for (const relativePath of allFiles) {
      const absolutePath = path.join(root, relativePath);
      const stat = fs.statSync(absolutePath);
      if (!stat.isFile()) continue;

      let score = 0;
      const reasons: string[] = [];
      const matchedTerms: string[] = [];
      const normalizedPath = normalizeSlash(relativePath).toLowerCase();
      const pathTerms = getPathTerms(relativePath);
      const fileName = path.posix.basename(normalizedPath);
      const fileStem = fileName.replace(/\.[^.]+$/, '');
      let preview = '';
      let contentForScan = '';
      const pin = pinnedByPath.get(relativePath);
      const domain = getDiscoveryDomain(relativePath);
      let candidateSource: DevAssistantSelectionSource = pin?.source || 'smart_discovery';

      const pushReason = (reason: string, amount: number) => {
        score += amount;
        reasons.push(reason);
      };

      if (pin) {
        pushReason(`ملف مثبت (${pin.source})`, pin.priority);
        reasons.push(pin.reason);
      }

      for (const rule of BUSINESS_PRIORITY_RULES) {
        if (normalizedPath.includes(rule.pattern)) {
          pushReason(rule.score > 0 ? `أولوية معمارية للمسار: ${rule.pattern}` : `خفض أولوية لمسار عام: ${rule.pattern}`, rule.score);
          break;
        }
      }

      const isDocLike = hasAnyPattern(normalizedPath, DOC_PATH_PATTERNS);
      const isDevAssistantFile = hasAnyPattern(normalizedPath, DEV_ASSISTANT_PATH_PATTERNS);
      if (isDocLike && !wantsDocs) pushReason('تم خفض أولوية ملفات التوثيق افتراضيًا', -80);
      if (isDevAssistantFile && !wantsDevAssistant && !selectedSet.has(relativePath)) pushReason('تم خفض أولوية ملفات مساعد التطوير لأنها ليست الهدف الحالي', -120);
      if (isDevAssistantFile && (wantsDevAssistant || selectedSet.has(relativePath))) pushReason('هذا الملف جزء مباشر من مساعد التطوير', 90);

      for (const dir of selectedDirs) {
        if (dir !== '.' && normalizedPath.startsWith(`${dir}/`)) {
          pushReason(`داخل نفس المسار تقريبًا: ${dir}`, 28);
          break;
        }
      }

      for (const selectedName of selectedNames) {
        if (!selectedName) continue;
        if (fileStem === selectedName) {
          pushReason(`نفس اسم الملف الأساسي: ${selectedName}`, 42);
        } else if (fileStem.includes(selectedName) || selectedName.includes(fileStem)) {
          pushReason(`اسم الملف قريب من ${selectedName}`, 16);
        }
      }

      for (const term of normalizedTerms) {
        if (!term) continue;
        if (pathTerms.includes(term) || normalizedPath.includes(term)) {
          matchedTerms.push(term);
          pushReason(`تطابق مسار/اسم مع الكلمة: ${term}`, 16);
          if (!pin) candidateSource = 'keyword_match';
        }
      }

      const shouldReadForScan = isTextFile(relativePath) && (score > -60 || normalizedTerms.length > 0 || selectedFiles.length > 0);
      if (shouldReadForScan) {
        contentForScan = safeReadText(absolutePath, Math.min(config.maxFileChars, 8_000));
        preview = contentForScan.split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 160) || '';
        const loweredContent = contentForScan.toLowerCase();

        for (const term of normalizedTerms) {
          if (!term) continue;
          if (loweredContent.includes(term)) {
            if (!matchedTerms.includes(term)) matchedTerms.push(term);
            pushReason(`محتوى الملف يذكر: ${term}`, 4);
            if (!pin && candidateSource === 'smart_discovery') candidateSource = 'keyword_match';
          }
        }

        for (const selectedName of selectedNames) {
          if (selectedName && loweredContent.includes(selectedName)) {
            pushReason(`المحتوى يشير إلى ملف/مفهوم مختار: ${selectedName}`, 10);
            if (!pin) candidateSource = 'dependency_clue';
          }
        }

        if (selectedFiles.length && selectedFiles.some((item) => loweredContent.includes(path.posix.basename(item).toLowerCase()))) {
          pushReason('يوجد ترابط نصي مباشر مع أحد الملفات المختارة', 10);
          if (!pin) candidateSource = 'dependency_clue';
        }
      }

      if (score < -50) continue;

      candidates.push({
        path: relativePath,
        domain,
        source: candidateSource,
        score,
        reasons: unique(reasons).slice(0, 5),
        matchedTerms: unique(matchedTerms).slice(0, 8),
        preview,
        alreadySelected: Boolean(pin)
      });
    }

    const ranked = candidates
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .slice(0, config.maxDiscoveryCandidates);

    const rankedNonPinned = ranked.filter((item) => !pinnedByPath.has(item.path)).map((item) => item.path);
    const recommendedSelection = unique([
      ...pinnedPaths.map((item) => item.path),
      ...(exactFilesOnly || (mode === 'audit' && pinnedPaths.length > 0) ? [] : rankedNonPinned)
    ]).slice(0, config.maxFiles);

    const selectedFilesDetails: DevAssistantSelectedFile[] = recommendedSelection.map((itemPath) => {
      const pin = pinnedByPath.get(itemPath);
      const candidate = ranked.find((item) => item.path === itemPath);
      return {
        path: itemPath,
        reason: pin?.reason || candidate?.reasons[0] || 'ملف مختار ضمن القراءة العميقة',
        priority: pin?.priority || candidate?.score || 0,
        source: pin?.source || candidate?.source || 'smart_discovery',
        domain: pin?.domain || candidate?.domain || getDiscoveryDomain(itemPath)
      };
    });

    const skippedFiles = [
      ...manualSkippedFiles,
      ...ranked
        .filter((item) => !recommendedSelection.includes(item.path))
        .slice(0, config.maxDiscoveryCandidates)
        .map((item) => ({
          path: item.path,
          reason: exactFilesOnly || (mode === 'audit' && pinnedPaths.length > 0)
            ? 'تم استبعاده لأن نطاق الملفات المحددة فقط مفعل'
            : 'لم يصل إلى حد الأولوية ضمن حد الملفات الحالي',
          domain: item.domain
        }))
    ];

    if (selectedFiles.length > config.maxFiles) {
      warnings.push(`عدد الملفات المحددة (${selectedFiles.length}) أعلى من حد القراءة العميقة الحالي (${config.maxFiles}). سيتم استخدام الأعلى أولوية فقط.`);
    }

    if (exactFilesOnly && !selectedFiles.length) {
      warnings.push('نطاق الملفات المحددة فقط مفعل، لكن لا توجد ملفات صالحة محددة يدويًا.');
    }

    if (candidates.length > config.maxDiscoveryCandidates) {
      warnings.push(`عدد المرشحين مرتفع (${candidates.length}). يتم عرض أفضل ${config.maxDiscoveryCandidates} فقط لتقليل الضوضاء.`);
    }

    if (exactFilesOnly && rankedNonPinned.length) {
      warnings.push('نطاق الملفات المحددة فقط مفعل، لذلك تم تجاهل الملفات المقترحة تلقائيًا خارج التثبيت اليدوي.');
    } else if (mode === 'audit' && pinnedPaths.length > 0 && rankedNonPinned.length) {
      warnings.push('وضع التدقيق احتفظ بالملفات المثبتة يدويًا فقط ولم يوسّع النطاق بملفات ذكية إضافية.');
    }

    const scope = resolveScope(mode, pinnedPaths.length, recommendedSelection.length, exactFilesOnly);
    const confidence = recommendedSelection.length
      ? Math.min(100, Math.max(30, Math.round(selectedFilesDetails.reduce((sum, item) => sum + item.priority, 0) / recommendedSelection.length / 10)))
      : 0;

    const summary = ranked.length
      ? `تم العثور على ${ranked.length} ملفًا مرشحًا. سيتم ترشيح أفضل ${recommendedSelection.length} ملف/ملفات للقراءة العميقة ضمن الحد الحالي.`
      : 'لم يتم العثور على ملفات مرتبطة بما يكفي. عدّل الوصف أو ابدأ باختيار ملف أساسي يدويًا.';

    return {
      mode,
      scope,
      taskClassification,
      summary,
      normalizedTerms,
      candidates: ranked,
      groupedCandidates: groupCandidatesByDomain(ranked),
      recommendedSelection,
      selectedFiles: selectedFilesDetails,
      skippedFiles,
      confidence,
      warnings,
      maxSelectableFiles: config.maxFiles,
      excludedPatterns: wantsDevAssistant
        ? []
        : [
            'docs/**',
            'README*',
            'readme*',
            'app/ui/modules/dev-assistant/**',
            'app/server/services/dev-assistant*',
            'app/server/services/dev-context-reader*',
            'app/server/services/dev-prompt-builder*',
            'app/server/services/ai/openai-dev.client.ts',
            'app/server/types/dev-assistant.types.ts'
          ],
      forceExactFilesOnly: exactFilesOnly
    };
  }

  buildProjectTree(projectRoot: string) {
    const root = resolveProjectRoot(projectRoot);
    const roots = [...ALLOWED_ROOTS, ...Array.from(ALLOWED_FILES)].sort();
    const lines: string[] = [];

    const walk = (relativePath: string, depth: number) => {
      const absolute = path.join(root, relativePath);
      if (!fs.existsSync(absolute)) return;
      const stat = fs.statSync(absolute);
      const indent = '  '.repeat(depth);
      lines.push(`${indent}${relativePath || '.'}`);
      if (!stat.isDirectory()) return;
      const entries = fs.readdirSync(absolute, { withFileTypes: true })
        .filter((entry) => !BLOCKED_SEGMENTS.has(entry.name))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 40);
      for (const entry of entries) {
        const next = relativePath ? `${relativePath}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(next, depth + 1);
        } else {
          lines.push(`${'  '.repeat(depth + 1)}${next}`);
        }
      }
    };

    for (const item of roots) {
      walk(item, 0);
    }

    return lines.join('\n').slice(0, 12_000);
  }

  private listAllowedFiles(projectRoot: string) {
    const collected: string[] = [];
    const walk = (relativePath: string) => {
      const absolute = path.join(projectRoot, relativePath);
      if (!fs.existsSync(absolute)) return;
      const stat = fs.statSync(absolute);
      if (!stat.isDirectory()) {
        if (isAllowedRelativePath(relativePath)) collected.push(normalizeSlash(relativePath));
        return;
      }
      const entries = fs.readdirSync(absolute, { withFileTypes: true });
      for (const entry of entries) {
        if (BLOCKED_SEGMENTS.has(entry.name)) continue;
        const next = relativePath ? `${relativePath}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(next);
        } else if (isAllowedRelativePath(next)) {
          collected.push(normalizeSlash(next));
        }
      }
    };

    for (const file of ALLOWED_FILES) {
      if (fs.existsSync(path.join(projectRoot, file))) collected.push(normalizeSlash(file));
    }
    for (const root of ALLOWED_ROOTS) {
      walk(root);
    }
    return unique(collected).sort();
  }
}
