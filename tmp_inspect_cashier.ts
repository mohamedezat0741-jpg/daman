import { bootstrapIsolatedEnv, initCore } from './scripts/phase29/_helpers.js';
import { DatabaseSync } from 'node:sqlite';
import { PermissionService } from './app/server/services/permission.service.js';

async function main() {
  bootstrapIsolatedEnv('tmp-role-inspect');
  await initCore();
  new PermissionService().getRolePermissions();
  const db = new DatabaseSync(process.env.DAMAN_DB_PATH!);
  const role = db.prepare('select id from roles where code=?').get('cashier') as {id:string};
  const rows = db.prepare('select p.code as code from role_permissions rp join permissions p on p.id=rp.permission_id where rp.role_id=? order by p.code').all(role.id) as Array<{code:string}>;
  console.log(rows.map(r=>r.code));
}
main();
