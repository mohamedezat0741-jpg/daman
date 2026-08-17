import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db as rawDb } from '../app/server/db/database.js';
import { createServiceRegistry } from '../dist/server/app/server/services/service-registry.js';

function tableExists(table) {
  return Boolean(rawDb.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(table));
}

function count(table) {
  if (!tableExists(table)) return null;
  const row = rawDb.prepare(`SELECT COUNT(1) as value FROM ${table}`).get();
  return row?.value ?? 0;
}

function query(sql, params = []) {
  return rawDb.prepare(sql).all(...params);
}

function getExamples() {
  const criticalHigh = query(
    `SELECT product_id as productId, sku, name, current_qty as currentQty, min_stock as minStock, stockout_risk as stockoutRisk, stock_days_remaining as daysRemaining
     FROM business_product_memory
     WHERE stockout_risk IN ('critical','high')
     ORDER BY CASE stockout_risk WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, current_qty ASC
     LIMIT 5`
  );
  const deadSlow = query(
    `SELECT product_id as productId, sku, name, movement_class as movementClass, last_sale_at as lastSaleAt, current_qty as currentQty
     FROM business_product_memory
     WHERE movement_class IN ('dead','slow')
     ORDER BY CASE movement_class WHEN 'dead' THEN 0 WHEN 'slow' THEN 1 ELSE 2 END, last_sale_at ASC
     LIMIT 5`
  );
  const dormantCustomers = query(
    `SELECT customer_id as customerId, code, name, phone, last_purchase_at as lastPurchaseAt, dormant_days as dormantDays, total_sales as totalSales
     FROM business_customer_memory
     WHERE status = 'dormant'
     ORDER BY dormant_days DESC
     LIMIT 5`
  );
  const supplierRisks = query(
    `SELECT supplier_id as supplierId, code, name, phone, balance, risk_level as riskLevel, pending_purchases as pendingPurchases, risk_score as riskScore
     FROM business_supplier_memory
     WHERE risk_level IN ('critical','high')
     ORDER BY risk_score DESC, balance DESC
     LIMIT 5`
  );
  return { criticalHigh, deadSlow, dormantCustomers, supplierRisks };
}

function printCounts(prefix, counts) {
  console.log(`${prefix}:`);
  for (const [key, value] of Object.entries(counts)) {
    console.log(`  ${key}: ${value}`);
  }
}

async function run() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const dataDir = path.resolve(scriptDir, '../data');
  console.log('dataDir=' + dataDir);
  console.log('dbPath=' + rawDb.prepare('PRAGMA database_list').all()[0].file);

  const registry = createServiceRegistry();
  const businessMemoryService = registry.businessMemoryService;
  const assistantRouterService = registry.assistantRouterService;
  const telegramRouter = registry.telegramCommandRouterService;
  const telegramSecurity = registry.telegramSecurityService;

  const immutableTables = [
    'purchases',
    'sales',
    'marketing_campaigns',
    'whatsapp_queue',
    'inventory_balances',
    'product_locations',
    'approval_action_executions'
  ];

  const beforeCounts = {};
  for (const table of immutableTables) {
    beforeCounts[table] = count(table);
  }
  beforeCounts.business_product_memory = count('business_product_memory');
  beforeCounts.business_supplier_memory = count('business_supplier_memory');
  beforeCounts.business_customer_memory = count('business_customer_memory');
  beforeCounts.business_staff_memory = count('business_staff_memory');
  beforeCounts.business_memory_snapshots = count('business_memory_snapshots');

  console.log('BEFORE COUNTS');
  printCounts('before', beforeCounts);

  const rebuildResult = businessMemoryService.rebuildAllMemory();
  console.log('REBUILD RESULT', JSON.stringify(rebuildResult, null, 2));

  const afterCounts = {};
  for (const table of immutableTables) {
    afterCounts[table] = count(table);
  }
  afterCounts.business_product_memory = count('business_product_memory');
  afterCounts.business_supplier_memory = count('business_supplier_memory');
  afterCounts.business_customer_memory = count('business_customer_memory');
  afterCounts.business_staff_memory = count('business_staff_memory');
  afterCounts.business_memory_snapshots = count('business_memory_snapshots');

  console.log('AFTER COUNTS');
  printCounts('after', afterCounts);

  const examples = getExamples();
  console.log('EXAMPLES', JSON.stringify(examples, null, 2));

  const assistantQuestions = [
    'اعطني ملخص ذاكرة الشركة',
    'ما المنتجات المهددة بالنفاد',
    'ما المنتجات الراكدة',
    'اعرض العملاء الخاملين'
  ];
  const assistantResponses = [];
  for (const question of assistantQuestions) {
    const response = await assistantRouterService.processRequest({ channel: 'in_app', chatId: 'validation-assistant', text: question });
    assistantResponses.push({ question, response: response.responseText, intent: response.intent || null, handled: response.handled, error: response.error || null });
  }
  console.log('ASSISTANT RESPONSES', JSON.stringify(assistantResponses, null, 2));

  const telegramChatId = 'validation-chat';
  telegramSecurity.upsertAuthorizedChat({ chatId: telegramChatId, role: 'viewer', enabled: true });
  telegramRouter.sendReply = async () => {};

  const telegramCommands = ['/memory', '/stockrisk', '/deadstock', '/dormant_customers'];
  const telegramResponses = [];
  for (const command of telegramCommands) {
    const result = await telegramRouter['processCommand']({
      chatId: telegramChatId,
      command,
      args: [],
      rawInput: command,
      replyToMessageId: 0,
      senderUsername: 'validation',
      senderFirstName: 'Validation'
    });
    telegramResponses.push(result);
  }
  console.log('TELEGRAM RESPONSES', JSON.stringify(telegramResponses, null, 2));

  const runtimeEvents = query(
    `SELECT id, event_type as eventType, source_module as sourceModule, severity, payload_json as payloadJson, created_at as createdAt
    FROM runtime_events
    WHERE created_at >= datetime('now','-5 minutes')
    ORDER BY created_at DESC
    LIMIT 20`
  );
  console.log('RUNTIME_EVENTS', JSON.stringify(runtimeEvents, null, 2));

  const immutabilityOk = immutableTables.every((table) => beforeCounts[table] === afterCounts[table]);
  console.log('IMMUTABILITY_OK', immutabilityOk);
  if (!immutabilityOk) {
    console.error('One or more business tables changed during rebuild.');
    process.exit(1);
  }
}

run().catch((error) => {
  console.error('ERROR', error);
  process.exit(1);
});
