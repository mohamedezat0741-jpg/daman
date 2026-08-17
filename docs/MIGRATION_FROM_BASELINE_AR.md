# Migration from current baseline

## الهدف
الحفاظ على منطق DAMAN الحالي، لكن قتل التشابك القديم.

## الجداول الحالية المهمة في baseline
- users
- categories
- products
- customers / customer_ledger
- sales / sale_items
- suppliers / supplier_ledger
- wallet_accounts / wallet_ops
- terminals / terminal_ops
- perfume_recipes / perfume_recipe_items
- expenses
- shift_sessions
- stock_movements
- whatsapp_templates / whatsapp_logs

## التحويل المقترح
- `wallet_accounts` -> `wallets`
- `wallet_ops` -> `wallet_transactions`
- `shift_sessions` -> `drawer_sessions`
- `stock_movements` -> `inventory_movements`
- `perfume_recipes` -> `perfume_formulas`
- `cash_reconciliations` -> `drawer_sessions` + `drawer_movements`

## منطق يجب الحفاظ عليه
- عدم بيع كمية غير متاحة إلا بسياسة محددة
- تسجيل كل بيع بعناصره ومدفوعاته
- وجود أرشفة لتغييرات السعر والمنتج
- وجود دعم محافظ وماكينات دفع
- وجود منطق عطور وصيانة وتقارير

## الخطأ الذي يجب عدم تكراره
تكديس منطق النظام في ملف Electron أو Renderer واحد. هذا يقتل الاختبار، ويجعل أي تعديل بسيط عالي المخاطر.
