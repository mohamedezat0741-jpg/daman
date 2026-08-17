# V8.4 Workforce Intelligence Automated Actions

## الهدف
تحويل Workforce Intelligence من أرقام وتقارير إلى قرارات تشغيلية قابلة للتنفيذ.

## ما تم تنفيذه

- إضافة `staff_intelligence_snapshots` كـ snapshot ثابت للتحليل.
- إضافة `staff_intelligence_actions` كسجل قرارات نشطة.
- Service جديد: `staff-intelligence.service.ts`.
- توليد قرارات تلقائية من بيانات:
  - المبيعات
  - الشيفتات
  - تكلفة المرتب
  - حالة الموظف
  - ربط الخزنة والشيفت
- مستويات القرار:
  - `alert`
  - `approval_required`
  - `block`
- منع اعتماد Payroll Run لو فيه قرارات high/critical نشطة على موظفين داخل المسيرة.
- UI داخل Workforce:
  - زر توليد قرارات الذكاء
  - تبويب ذكاء داخل Drawer
  - حل / اعتماد / رفض القرار مع audit

## قواعد حالية

- `STAFF_NOT_ACTIVE`: يمنع التشغيل على موظف غير نشط.
- `CASHBOX_WITHOUT_SHIFT`: خزنة بلا شيفت = block.
- `NO_SHIFT_ACTIVE_STAFF`: موظف نشط بلا شيفت = approval required.
- `LOSS_MAKER`: تكلفة أعلى من الإيراد = approval required.
- `UNDERUTILIZED_HIGH_PERFORMER`: موظف إنتاجيته عالية وساعاته قليلة = alert.
- `SALES_WITH_LOW_HOURS`: مبيعات مع ساعات شبه معدومة = approval required.

## مبدأ مهم
هذه المرحلة ليست Dashboard. القرارات الناتجة تدخل lifecycle:

`generated -> active -> approved / rejected / resolved`

والقرارات الحرجة توقف اعتماد المرتبات حتى يتم التعامل معها.
