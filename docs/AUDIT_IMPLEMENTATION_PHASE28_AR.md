# Phase 28 — Drawer Reconciliation Hardening

## ما تم
- إضافة جدول `drawer_reconciliations` لتسجيل كل تسوية درج بشكل صريح.
- تحويل إغلاق الدرج إلى workflow تسوية فعلي:
  - حساب متوقع من `financial_ledger_entries`
  - إلزام سبب عند وجود فرق
  - إنشاء `financial_adjustment` تلقائي عند العجز/الزيادة
  - تسجيل `financial_control_action` من نوع `reconciliation`
  - تسجيل `audit` وربط `correlationId`
- توسيع شاشة `DrawerSettlementPage` لعرض:
  - breakdown حي للحركات
  - الفرق الحالي على العد
  - آخر التسويات المنفذة
- إضافة صلاحيات:
  - `CASHBOX.RECONCILE`
  - `CASHBOX.CLOSE_SESSION`

## النتيجة
قسم تسوية الدرج لم يعد مجرد إغلاق جلسة يدوي، بل صار جزءًا من منظومة الاتساق المالي والرقابي.
