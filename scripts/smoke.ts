import fs from 'node:fs';
import path from 'node:path';

const mustExist = [
  'package.json',
  'app/server/db/migrations/001_init.sql',
  'app/server/db/seed.ts',
  'app/server/services/sales.service.ts',
  'app/ui/app/router.tsx',
  'docs/ARCHITECTURE_AR.md'
];

for (const file of mustExist) {
  const full = path.join(process.cwd(), file);
  if (!fs.existsSync(full)) throw new Error(`Missing required file: ${file}`);
}

console.log('Smoke check passed.');
