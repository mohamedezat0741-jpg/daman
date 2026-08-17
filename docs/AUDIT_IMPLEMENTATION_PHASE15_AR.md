# المرحلة 15 — تأسيس النواة المالية Ledger Foundation

في هذه المرحلة تم تنفيذ أول طبقة حقيقية لتوحيد الحركات المالية بدل الاعتماد الكامل على جداول متفرقة فقط.

## ما تم تنفيذه

- إضافة migration جديدة:
  - `app/server/db/migrations/014_financial_ledger.sql`
- إضافة خدمة جديدة:
  - `app/server/services/financial-ledger.service.ts`
- ربط التسجيل المالي المركزي مع:
  - `app/server/repositories/cashbox.repository.ts`
  - `app/server/repositories/wallet.repository.ts`
  - `app/server/services/wallet-transfer.service.ts`
  - `app/server/services/cash-management.service.ts`
  - `app/server/services/service-registry.ts`

## ما الذي تغير فعليًا

### 1) جدول ledger مركزي جديد
تم إنشاء جدول `financial_ledger_entries` ليكون بداية مصدر موحد لتسجيل الحركات المالية النقدية والمرتبطة بالمحافظ والخزن.

كل قيد يسجل:
- نوع الحساب (`cashbox` / `main_cashbox` / `wallet`)
- الحساب نفسه
- الاتجاه (`in` / `out`)
- القيمة
- الصافي والعمولة عند الحاجة
- نوع العملية والمرجع
- الحساب المقابل عند توفره
- metadata JSON

### 2) الخزنة والمحفظة لم تعدا تكتفيان بالجداول القديمة فقط
أي `cashbox transaction` أو `wallet transaction` جديدة يتم تسجيلها أيضًا داخل الـ ledger المركزي.

### 3) التحويلات الثنائية أصبحت تُسجل كتحويلات مترابطة
في حال:
- تحويل خزنة → خزنة رئيسية
- خزنة ↔ محفظة

يتم تسجيل طرفي الحركة داخل الـ ledger مع ربط الطرف المقابل بدل تركها مجرد سطور متفرقة بدون ربط واضح.

## ما لم يتم بعد

هذا **ليس** تحويلًا كاملًا للنظام إلى ledger-only architecture بعد.

ما زال هناك شغل لاحق مطلوب:
- سحب تقارير الاتساق المالي تدريجيًا من الجداول القديمة إلى الـ ledger الجديد
- إدخال `supplier/customer account effects` ضمن نموذج مالي موحد أوسع
- منع أي مسار جديد من الكتابة خارج الـ ledger المركزي
- إضافة مراجعات واختبارات مخصصة لتوازن القيود

## نتيجة المرحلة

تم تنفيذ **foundation حقيقي** بدل الكلام النظري:
- build ✅
- lint ✅
- smoke ✅
- regression ✅

هذه المرحلة تمنع استمرار الفوضى السابقة، لكنها ليست نهاية إعادة بناء القلب المالي.
