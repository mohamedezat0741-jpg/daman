import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const mode = process.argv[2] ?? 'all';

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function syncTarget(distRoot) {
  copyDir(path.join(projectRoot, 'app/server/db/migrations'), path.join(projectRoot, distRoot, 'app/server/db/migrations'));
  copyDir(path.join(projectRoot, 'app/print'), path.join(projectRoot, distRoot, 'app/print'));
}

if (mode === 'server' || mode === 'all') syncTarget('dist/server');
if (mode === 'electron' || mode === 'all') syncTarget('dist/electron');

console.log(`Asset sync complete for: ${mode}`);
