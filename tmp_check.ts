import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-regression-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');
await import('./scripts/regression.ts').catch(async (e)=>{
  const { getAccountingMapSnapshot } = await import('./app/server/services/query/ledger-overview.ts');
  console.log(JSON.stringify(getAccountingMapSnapshot(), null, 2));
  throw e;
});
