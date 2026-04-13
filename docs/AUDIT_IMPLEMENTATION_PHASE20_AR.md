# المرحلة 20 — Accounting Map + Reversal Rules

## ما الذي تم
- إضافة خريطة قيود مالية declarative أوسع في `financial-posting-rules.ts`.
- تعريف نوع التأثير على الخزنة/المحفظة/دفاتر العملاء والموردين بشكل أوضح.
- تعريف سياسة العكس لكل عملية: بدون عكس، قيد مقابل، أو عكس مخصص.
- توسيع التغطية لتشمل أيضًا:
  - الأرصدة الافتتاحية
  - تحويلات الخزنة الرئيسية
  - أرجل التحويلات القديمة المسجلة كـ `cashbox_transaction` و `wallet_transaction`
- حقن معلومات خريطة القيود داخل metadata الخاصة بقيود الدفتر المالي المركزي.
- إضافة `AccountingMapSnapshot` في طبقة الاستعلامات المالية.
- إضافة bucket جديد في مراجعة الاتساق المالي يرصد أي قيود غير مغطاة بالخريطة.

## النتيجة
- صار عند النظام تعريف أوضح لكل عملية مالية وما يقابلها من:
  - source document
  - treasury effect
  - partner effect
  - reversal mode
- لم تعد مراجعة الاتساق المالي عمياء تجاه القيود غير المعرفة في الخريطة.
- الريجريشن عاد يمر بعد توسيع الخريطة لتغطية القيود التشغيلية والقيود الافتتاحية والتحويلية.

## الملفات الأساسية
- `app/server/services/financial-posting-rules.ts`
- `app/server/services/financial-posting.service.ts`
- `app/server/services/wallet-transfer.service.ts`
- `app/server/services/query/ledger-overview.ts`
- `app/server/services/query/finance-overview.ts`
- `app/server/services/query/financial-consistency.ts`
