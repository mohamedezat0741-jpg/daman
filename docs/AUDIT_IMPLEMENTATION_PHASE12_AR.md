# المرحلة 12 — تفكيك ReportsPage داخليًا

## ما تم
- تقسيم `ReportsPage` إلى وحدات lazy-loaded أصغر.
- إنشاء ملف مشترك للمساعدات والأنواع في `app/ui/modules/reports/shared.tsx`.
- نقل العرض إلى أقسام مستقلة:
  - `OverviewSection`
  - `ConsistencySection`
  - `IssuesSection`
  - `DrilldownsSection`

## الهدف
- تقليل تضخم صفحة التقارير.
- جعل الصفحة الرئيسية طبقة orchestration بدل خلط العرض والمنطق في ملف واحد.
- تحسين قابلية الصيانة والتحميل المرحلي.

## ملاحظة
- هذا التقسيم يستهدف تقليل التشابك داخل الواجهة بدون تغيير contract أو سلوك IPC.
