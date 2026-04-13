# المرحلة 13 — تفكيك صفحة المشتريات داخليًا

## ما الذي تم
- تقسيم `PurchasesPage` إلى أقسام lazy-loaded بدل استمرارها كملف واجهة متضخم.
- إضافة:
  - `app/ui/modules/purchases/shared.tsx`
  - `app/ui/modules/purchases/sections/PurchaseDraftSection.tsx`
  - `app/ui/modules/purchases/sections/PurchasesListSection.tsx`
  - `app/ui/modules/purchases/sections/PurchaseDetailsSidebarSection.tsx`
  - `app/ui/modules/purchases/sections/PurchaseDetailsTablesSection.tsx`
- تعديل:
  - `app/ui/modules/purchases/PurchasesPage.tsx`

## التفكيك المنفذ
- نموذج إنشاء/تعديل فاتورة الشراء + سطور المسودة → `PurchaseDraftSection`
- جدول فواتير الشراء والإجراءات → `PurchasesListSection`
- ملخص الفاتورة + السداد اللاحق + مرتجع المورد → `PurchaseDetailsSidebarSection`
- جداول الأصناف والسداد والمرتجعات → `PurchaseDetailsTablesSection`
- الأنواع والمساعدات المشتركة + fallback → `shared.tsx`

## المكسب الحقيقي
- الصفحة الأم أصبحت orchestration layer أوضح.
- التحميل صار عند الطلب بدل سحب كل واجهة المشتريات دفعة واحدة.
- صيانة الشاشة أصبحت أسهل، خصوصًا مسارات المسودة، السداد اللاحق، ومرتجع المورد.

## التحقق الفعلي
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅

## ملاحظة
- بعد هذه المرحلة، `PurchasesPage` لم تعد نقطة اختناق UI واضحة.
- الأهداف التالية المنطقية أصبحت الصفحات الثقيلة المتبقية مثل `ProductsPage` أو `RepairsPage` مع مراجعة إضافية للـ shared dependencies داخل الواجهة.
