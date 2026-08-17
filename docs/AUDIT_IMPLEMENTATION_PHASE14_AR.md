# مرحلة 14 — تفكيك صفحة المنتجات داخليًا

## الهدف
تقليل تضخم `ProductsPage` عبر فصل الأقسام الثقيلة إلى وحدات lazy-loaded مستقلة، مع الحفاظ على نفس السلوك الوظيفي واستقرار البناء والاختبارات.

## التعديلات المنفذة
- إضافة `app/ui/modules/products/shared.tsx`
- إضافة `app/ui/modules/products/sections/ProductsToolbarSection.tsx`
- إضافة `app/ui/modules/products/sections/ProductsAnalysisSection.tsx`
- إضافة `app/ui/modules/products/sections/ProductsListSection.tsx`
- تعديل `app/ui/modules/products/ProductsPage.tsx`

## ما الذي انفصل
- الرأس والإحصاءات وأدوات الاستيراد/التصدير والصور والبحث → `ProductsToolbarSection`
- نتائج تحليل ملفات الاستيراد وتعارضاتها → `ProductsAnalysisSection`
- جدول المنتجات الرئيسي → `ProductsListSection`
- المساعدات المشتركة والفورماترز وfallback → `shared.tsx`

## النتيجة
- `ProductsPage` أصبحت طبقة orchestration فقط
- تقليل حجم الكود داخل الصفحة الأساسية
- تحميل الأقسام الثقيلة عند الحاجة بدلًا من تكديسها داخل ملف واحد

## التحقق
- `npm run lint` ✅
- `npm run build` ✅
- `npm run smoke` ✅
- `npm run regression` ✅
