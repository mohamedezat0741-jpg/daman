# المرحلة 9 — تفكيك داخلي لصفحة العطور وتحميل تبويباتها عند الطلب

## ما تم
- تقسيم `PerfumesPage.tsx` إلى تبويبات مستقلة lazy-loaded بدل ملف واجهة واحد متضخم.
- إضافة ملف مساعد مشترك:
  - `app/ui/modules/perfumes/shared.tsx`
- إضافة أقسام مستقلة:
  - `app/ui/modules/perfumes/sections/ListSection.tsx`
  - `app/ui/modules/perfumes/sections/FormulaSection.tsx`
  - `app/ui/modules/perfumes/sections/ProductionSection.tsx`
  - `app/ui/modules/perfumes/sections/RawMaterialsSection.tsx`
  - `app/ui/modules/perfumes/sections/StockSection.tsx`
  - `app/ui/modules/perfumes/sections/LabelsSection.tsx`
  - `app/ui/modules/perfumes/sections/ReportsSection.tsx`

## الهدف
- تقليل تضخم صفحة العطور نفسها.
- منع تحميل كل تبويبات العطور مرة واحدة.
- جعل الصيانة أسهل بدل ملف UI ضخم مليء بحالات ونماذج وجداول من مجالات مختلفة.

## النتيجة
- بقيت `PerfumesPage` طبقة orchestration للـ state والـ mutations فقط.
- التبويبات الثقيلة أصبحت chunks منفصلة تُحمّل عند الحاجة.
- سهولة أوضح في متابعة الأخطاء وتطوير كل جزء على حدة.
