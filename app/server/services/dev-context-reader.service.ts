import fs from 'node:fs';
import path from 'node:path';
import type {
  DevAssistantDiscoveryCandidate,
  DevAssistantDiscoveryResult,
  DevAssistantProjectOverview,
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
  migration: ['migration', 'schema', 'sql', 'ترحيل', 'قاعدة']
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

export function resolveProjectRoot(input?: string) {
  const candidate = path.resolve((input || process.cwd()).trim() || process.cwd());
  const manifest = path.join(candidate, 'package.json');
  if (!fs.existsSync(manifest)) throw new Error(`مسار المشروع غير صالح أو لا يحتوي package.json: ${candidate}`);
  return candidate;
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

export class DevContextReaderService {
  getProjectOverview(projectRoot: string): DevAssistantProjectOverview {
    const root = resolveProjectRoot(projectRoot);
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string; scripts?: Record<string, string> };
    const listFiles = (folder: string) => {
      const full = path.join(root, folder);
      if (!fs.existsSync(full)) return [] as string[];
      return fs.readdirSync(full).map((name) => `${folder}/${name}`).sort();
    };

    return {
      projectRoot: root,
      packageName: packageJson.name || 'unknown',
      scripts: Object.keys(packageJson.scripts || {}).sort(),
      moduleFiles: listFiles('app/ui/modules'),
      migrationFiles: listFiles('app/server/db/migrations'),
      docsFiles: listFiles('docs'),
      notes: [
        'Developer Assistant يقرأ فقط الملفات المسموح بها داخل app/docs/scripts وملفات root المحددة.',
        'الوضع الآمن safe mode يمنع طلبات إعادة بناء المشروع كاملًا أو auto-apply.',
        'المخرجات تظل اقتراحات code patch وليست تنفيذًا تلقائيًا على الملفات.'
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

    const selectedFiles = unique((input.selectedFiles || []).map((item) => normalizeSlash(String(item || '').trim())).filter(Boolean));
    const selectedSet = new Set(selectedFiles);
    const selectedNames = selectedFiles.map((item) => path.posix.basename(item).replace(/\.[^.]+$/, '').toLowerCase());
    const selectedDirs = selectedFiles.map((item) => path.posix.dirname(item).toLowerCase());
    const rawTerms = tokenizeText([input.prompt, input.taskType, ...selectedFiles, ...(TASK_KEYWORDS[input.taskType] || [])].join(' '));
    const normalizedTerms = unique(rawTerms.map(normalizeTerm).filter(Boolean)).slice(0, 18);
    const { wantsDocs, wantsDevAssistant } = inferTargetMode(input, normalizedTerms);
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

      const pushReason = (reason: string, amount: number) => {
        score += amount;
        reasons.push(reason);
      };

      if (selectedSet.has(relativePath)) {
        pushReason('ملف محدد يدويًا بالفعل', 500);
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
      if (isDevAssistantFile && (wantsDevAssistant || selectedSet.has(relativePath))) pushReason('هذا الملف جزء مباشر من Developer Assistant', 90);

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
          }
        }

        for (const selectedName of selectedNames) {
          if (selectedName && loweredContent.includes(selectedName)) {
            pushReason(`المحتوى يشير إلى ملف/مفهوم مختار: ${selectedName}`, 10);
          }
        }

        if (selectedFiles.length && selectedFiles.some((item) => loweredContent.includes(path.posix.basename(item).toLowerCase()))) {
          pushReason('يوجد ترابط نصي مباشر مع أحد الملفات المختارة', 10);
        }
      }

      if (score < -50) continue;

      candidates.push({
        path: relativePath,
        score,
        reasons: unique(reasons).slice(0, 5),
        matchedTerms: unique(matchedTerms).slice(0, 8),
        preview,
        alreadySelected: selectedSet.has(relativePath)
      });
    }

    const ranked = candidates
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .slice(0, config.maxDiscoveryCandidates);

    const recommendedSelection = unique([
      ...selectedFiles,
      ...ranked.filter((item) => !item.alreadySelected).map((item) => item.path)
    ]).slice(0, config.maxFiles);

    const summary = ranked.length
      ? `تم العثور على ${ranked.length} ملفًا مرشحًا. سيتم ترشيح أفضل ${recommendedSelection.length} ملف/ملفات للقراءة العميقة ضمن الحد الحالي.`
      : 'لم يتم العثور على ملفات مرتبطة بما يكفي. عدّل الوصف أو ابدأ باختيار ملف أساسي يدويًا.';

    return {
      summary,
      normalizedTerms,
      candidates: ranked,
      recommendedSelection,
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
          ]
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
