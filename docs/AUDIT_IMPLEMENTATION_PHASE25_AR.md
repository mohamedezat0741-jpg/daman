# Phase 25 — Financial Control History + Drilldown

## ماذا تم
- إضافة history query مستقل لعمليات التحكم المالي مع pagination وفلاتر بحث وحالة ونوع العملية.
- إضافة drilldown query لقراءة تفاصيل عملية تحكم مالي واحدة مع metadata و adjustment metadata.
- ربط الاستعلامات الجديدة عبر IPC و preload و types المشتركة.
- توسيع لوحة الإدارة لتشمل:
  - فلاتر بحث
  - تنقل بين الصفحات
  - فتح تفاصيل كل عملية
  - عرض metadata بشكل صريح بدل الاكتفاء بآخر 20 صفًا.

## الملفات المعدلة
- `app/server/services/query.service.ts`
- `app/shared/types/ipc.ts`
- `app/electron/preload.ts`
- `app/electron/ipc/handlers/register-admin-whatsapp.ts`
- `app/ui/modules/admin/AdminPage.tsx`

## النتيجة
- Financial Control Console لم تعد مجرد snapshot مختصر.
- صار عندك history فعلي قابل للمراجعة والبحث.
- صار عندك drilldown واضح لكل عملية تحكم مالي من واجهة الإدارة نفسها.

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅
