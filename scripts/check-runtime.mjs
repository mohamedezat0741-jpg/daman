import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const major = Number(process.versions.node.split('.')[0]);
if (Number.isNaN(major) || major < 22) {
  console.error('هذا الإصدار من DAMAN POS يحتاج Node.js 22 أو أحدث.');
  console.error(`الإصدار الحالي: ${process.versions.node}`);
  process.exit(1);
}

const packageJsonPath = path.join(process.cwd(), 'package.json');
if (!fs.existsSync(packageJsonPath)) {
  console.error('package.json غير موجود. شغّل الأمر من جذر المشروع.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const directDeps = {
  ...(pkg.dependencies ?? {}),
  ...(pkg.devDependencies ?? {}),
  ...(pkg.optionalDependencies ?? {})
};
const badDirectDeps = Object.keys(directDeps).filter((name) => /^@rollup\/rollup-(win32|linux|darwin)-/.test(name));
if (badDirectDeps.length > 0) {
  console.error('تم العثور على حزم platform-specific معرفة مباشرة في package.json. هذا سيكسر التثبيت على منصات أخرى.');
  console.error(badDirectDeps.join('\n'));
  process.exit(1);
}

try {
  execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
} catch {
  console.warn('تحذير: ffprobe غير متوفر. صور المنتجات ستعمل، لكن التحقق من فيديوهات المنتجات سيفشل حتى تثبيت FFmpeg/ffprobe.');
}
