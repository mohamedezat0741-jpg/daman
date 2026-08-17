import { serviceRegistry } from '../app/server/services/service-registry.js';
import { db } from '../app/server/db/database.js';

(async function main() {
  console.log('-> Ensuring database migrations are applied via system service');
  serviceRegistry.systemService.ensureCoreInitialized();
  const svc = serviceRegistry.compatibilityService;
  console.log('-> Rebuilding product graph (DB-level) via service.rebuildProductGraph()');
  try {
    const rebuild = svc.rebuildProductGraph({ actorUserId: 'user-admin' });
    console.log('rebuild result', rebuild);
  } catch (err) {
    console.error('rebuildProductGraph failed:', err?.message ?? err);
  }

  console.log('-> Building compatibility graph cache snapshot');
  try {
    const cache = svc.rebuildCompatibilityGraphCache({ actorUserId: 'user-admin', maxTraversalDepth: 3 });
    console.log('cache built', cache);
  } catch (err) {
    console.error('rebuildCompatibilityGraphCache failed:', err?.message ?? err);
  }

  // sample product ids
  const sample = db.prepare('SELECT id FROM products LIMIT 2').all() as Array<{ id: string }>;
  if (!sample.length) {
    console.log('No products in DB, skipping product-specific smoke tests');
    process.exit(0);
  }
  const [p1, p2] = sample.map((r) => r.id);
  console.log('sample products', p1, p2);

  console.log('-> Getting cached compatibility graph for product', p1);
  const cached = svc.getCachedCompatibilityGraph(p1);
  console.log('cached snapshot:', { nodes: cached?.nodes?.length ?? 0, edges: cached?.edges?.length ?? 0, rebuiltAt: cached?.rebuiltAt });

  console.log('-> Recording a confidence event (+0.05) between the two sample products (if edge exists)');
  try {
    svc.recordConfidenceEvent({ sourceProductId: p1, targetProductId: p2, eventType: 'successful_sale_pair', delta: 0.05, reason: 'smoke test sale', actorUserId: 'user-admin' });
    const history = svc.getConfidenceHistory(p1, p2);
    console.log('confidence history sample rows:', history.slice(0, 3));
  } catch (err) {
    console.error('recordConfidenceEvent failed:', err?.message ?? err);
  }

  console.log('-> Running graph health checks');
  try {
    const health = svc.runGraphHealthChecks();
    console.log('health issues count:', health.issues.length);
    console.log('health sample:', health.issues.slice(0, 5));
  } catch (err) {
    console.error('runGraphHealthChecks failed:', err?.message ?? err);
  }

  console.log('-> Validating sale runtime for pair', [p1, p2]);
  try {
    const check = svc.validateSaleRuntime([p1, p2]);
    console.log('sale validation allowed:', check.allowed, 'blocking:', check.blocking.length, 'warnings:', check.warnings.length);
  } catch (err) {
    console.error('validateSaleRuntime failed:', err?.message ?? err);
  }

  console.log('-> Graph stats:', svc.getGraphStats());
  console.log('-> Done smoke test');
  process.exit(0);
})();
