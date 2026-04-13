# مرحلة 17 — توسيع تغطية الدفتر المالي المركزي

## الهدف
ربط تحصيلات البيع ومدفوعات الشراء والمصروفات ومدفوعات الصيانة بالدفتر المالي المركزي بطريقة تسمح بقياس التغطية ومقارنتها بالدفاتر التشغيلية بدل الاكتفاء بأرصدة الخزن والمحافظ فقط.

## ما تم تنفيذه
- توسيع `CashboxRepository` و `WalletRepository` لدعم:
  - `ledgerEntityType`
  - `ledgerEntityId`
  - `ledgerMetadata`
- ربط المسارات التالية بقيود ledger تشغيلية واضحة:
  - `sale_payment`
  - `purchase_payment`
  - `repair_payment`
  - `expense`
- تعديل `SalesRepository` لإرجاع معرفات دفعات البيع أثناء الإدراج بدل الإدخال الأعمى.
- تعديل `SalesService` لاستخدام معرفات دفعات البيع عند تسجيل القيود المالية.
- تعديل `PurchaseService` و `RepairService` و `ExpenseService` لتمرير هوية الكيان التشغيلي للدفتر المالي المركزي.
- إضافة قراءة تغطية تشغيلية جديدة في:
  - `app/server/services/query/ledger-overview.ts`
- تحديث:
  - `app/server/services/query/finance-overview.ts`
  - `app/server/services/query/financial-consistency.ts`
  لتشخيص اتساق التحصيلات/المدفوعات/المصروفات مع الدفتر المالي المركزي.

## النتيجة
- لم يعد الدفتر المركزي مقتصرًا على أرصدة الخزن والمحافظ فقط.
- صار بالإمكان مقارنة:
  - تحصيلات البيع
  - تحصيلات الصيانة
  - مدفوعات الشراء
  - المصروفات
  مع القيود المسجلة في ledger.
- التقارير المالية صارت تستخدم totals مفضلة من ledger عند تحقق الاتساق، مع fallback آمن عند الحاجة.

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅

## ملاحظة صريحة
المرحلة دي قوية، لكنها ما زالت لا تجعل النظام ledger-only بالكامل.
الذي ما زال ناقصًا:
- تعميم القراءة المالية بالكامل من ledger بدل جداول التشغيل القديمة
- توحيد customer/supplier side مع treasury side في دفتر واحد أشد صرامة
- بناء قواعد posting مركزية بدل الاعتماد على خدمات متعددة تسجل آثارًا متوازية
