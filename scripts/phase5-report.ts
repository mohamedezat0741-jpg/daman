import { db } from '../app/server/db/database.js';

console.log('Recent compatibility_change_history (10):');
try {
  const rows = db.prepare('SELECT id, entity_type as entityType, entity_id as entityId, action_type as actionType, created_at as createdAt FROM compatibility_change_history ORDER BY created_at DESC LIMIT 10').all();
  console.log(rows);
} catch (e) {
  console.error('compatibility_change_history query failed:', e?.message ?? e);
}

console.log('Sample product_graph_edges (10):');
try {
  const edges = db.prepare('SELECT id, source_product_id as sourceProductId, target_product_id as targetProductId, edge_type as edgeType, confidence FROM product_graph_edges ORDER BY updated_at DESC LIMIT 10').all();
  console.log(edges);
} catch (e) {
  console.error('product_graph_edges query failed:', e?.message ?? e);
}

console.log('compatibility_confidence_events exists?');
try {
  const c = db.prepare("SELECT COUNT(*) as c FROM compatibility_confidence_events").get();
  console.log('count:', c?.c);
} catch (e) {
  console.error('compatibility_confidence_events query failed:', e?.message ?? e);
}

process.exit(0);
