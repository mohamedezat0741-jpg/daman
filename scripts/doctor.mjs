import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const cwd = process.cwd();
const packageJsonPath = path.join(cwd, 'package.json');
const lockPath = path.join(cwd, 'package-lock.json');

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function fail(message) {
  console.error(`✖ ${message}`);
  process.exitCode = 1;
}

function pass(message) {
  console.log(`✔ ${message}`);
}

function warn(message) {
  console.warn(`⚠ ${message}`);
}

const pkg = loadJson(packageJsonPath);
const lock = fs.existsSync(lockPath) ? loadJson(lockPath) : null;

const allDirectDeps = {
  ...(pkg.dependencies ?? {}),
  ...(pkg.devDependencies ?? {}),
  ...(pkg.optionalDependencies ?? {})
};

const badDirectDeps = Object.keys(allDirectDeps).filter((name) => /^@rollup\/rollup-(win32|linux|darwin)-/.test(name));
if (badDirectDeps.length > 0) {
  fail(`تم العثور على حزم platform-specific معرفة مباشرة في package.json: ${badDirectDeps.join(', ')}`);
} else {
  pass('لا توجد حزم platform-specific معرفة مباشرة في package.json');
}

const lockText = lock ? JSON.stringify(lock) : '';
if (!lock) {
  warn('package-lock.json غير موجود. هذا ليس كسرًا، لكنه يضعف ثبات البيئة.');
} else {
  pass('package-lock.json موجود');
  if (lockText.includes('packages.applied-caas-gateway1.internal.api.openai.org')) {
    warn('package-lock.json يحتوي على resolved URLs خاصة ببيئة الحاوية. هذا لا يكسر npm تلقائيًا، لكنه مؤشر أن lockfile قد أُنشئ خارج بيئة المستخدم النهائية.');
  } else {
    pass('package-lock.json لا يحتوي على resolved URLs خاصة ببيئة الحاوية');
  }
}

const mustExist = [
  'app/server/db/migrations/001_init.sql',
  'app/server/db/seed.ts',
  'app/server/services/query.service.ts',
  'app/electron/ipc/register.ts',
  'app/ui/app/router.tsx',
  'scripts/smoke.ts',
  'scripts/regression.ts'
];

for (const relPath of mustExist) {
  const fullPath = path.join(cwd, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`الملف المطلوب غير موجود: ${relPath}`);
  }
}
if (process.exitCode !== 1) pass('الملفات الأساسية المطلوبة للتشغيل والاختبار موجودة');

const nodeMajor = Number(process.versions.node.split('.')[0]);
if (Number.isNaN(nodeMajor) || nodeMajor < 22) {
  fail(`Node.js الحالي (${process.versions.node}) أقل من الإصدار المطلوب 22`);
} else {
  pass(`Node.js مناسب (${process.versions.node})`);
}

const nodeModulesPath = path.join(cwd, 'node_modules');
if (!fs.existsSync(nodeModulesPath)) {
  warn('node_modules غير موجودة. شغّل npm install قبل smoke/regression/build.');
} else {
  pass('node_modules موجودة');
}

const requiredBins = [
  ['tsx', path.join(nodeModulesPath, 'tsx', 'dist', 'cli.mjs')],
  ['typescript', path.join(nodeModulesPath, 'typescript', 'bin', 'tsc')],
  ['vite', path.join(nodeModulesPath, 'vite', 'bin', 'vite.js')]
];

for (const [name, binPath] of requiredBins) {
  if (!fs.existsSync(binPath)) {
    warn(`أداة ${name} غير موجودة في node_modules (${path.relative(cwd, binPath)})`);
  } else {
    pass(`أداة ${name} جاهزة`);
  }
}

try {
  execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
  pass('ffprobe متوفر لفحص فيديوهات المنتجات');
} catch {
  warn('ffprobe غير متوفر. إضافة صور المنتجات ستعمل، لكن التحقق من فيديوهات المنتجات سيفشل حتى تثبيت FFmpeg/ffprobe.');
}

if (process.exitCode === 1) {
  console.error('\nRuntime doctor وجد مشاكل يجب إصلاحها قبل الاعتماد على build/smoke.');
  process.exit(1);
}

console.log('\nRuntime doctor انتهى بدون blockers صريحة.');
