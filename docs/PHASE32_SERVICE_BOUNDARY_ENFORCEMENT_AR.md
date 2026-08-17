# Phase 32 — Service Boundary Intelligence Enforcement

## الهدف

نقل الرقابة من IPC فقط إلى حدود الخدمات نفسها. الاعتماد على IPC وحده تصميم ضعيف لأن أي service call داخلي أو job أو replay ممكن يتجاوز الحماية.

## ما تم إضافته

- `intelligence-service-guards.ts`
- التفاف آمن حول methods المالية الحساسة
- منع duplicate enforcement باستخدام non-enumerable flag: `__intelligenceChecked`
- بقاء IPC enforcement موجود كـ outer boundary، مع service boundary كخط الدفاع الحقيقي

## الخدمات المغطاة

- Sales
- Returns
- Expenses
- Cashbox / Drawer
- Wallet transfer / adjustment
- Machine operations / reconciliation
- Ledger manual posting / adjustments
- Purchase posting/payment
- Repair payment collection

## السبب

لو المنع موجود في IPC فقط، فالنظام شكله محمي لكنه فعليًا قابل للتجاوز من الداخل. ده لا ينفع في POS مالي.

## ملاحظة تنفيذ

`attachIntelligenceServiceGuards(registry, intelligenceRuntimeService)` يتم استدعاؤها داخل `createServiceRegistry()` بعد إنشاء الخدمات وقبل إرجاعها.
