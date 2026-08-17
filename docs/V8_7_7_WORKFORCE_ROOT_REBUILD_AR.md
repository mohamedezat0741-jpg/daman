# V8.7.7 — Workforce Root Rebuild

## الهدف
إغلاق مشكلة تعدد مصادر الحضور داخل شاشة الموظفين. المرحلة السابقة وحدت جزء كبير من الـ Core، لكن بقيت واجهات قديمة تعرض حضور/انصراف منفصل وتسبب تضارب بصري وتشغيلي.

## ما تم
- إزالة Attendance Desk المنفصل من الشاشة الرئيسية حتى لا يوجد مكان ثاني يدير حضور يدوي.
- نقل حضور/انصراف بدون خزنة إلى Drawer الموظف نفسه داخل Live Staff Operations.
- Staff Card أصبح هو سطح القرار الوحيد للموظف.
- QR/Scanner/Biometric بقيت أدوات هوية فقط، لكنها تمر من نفس Attendance Core.
- إخفاء عرض QR token الخام داخل الواجهة لمنع ظهور حروف وأرقام للموظف أو المستخدم.
- تصحيح Anti-Fraud: جهاز Scanner لم يعد يتم تقييمه كجهاز بصمة.
- تسجيل أحداث حضور/انصراف manual داخل attendance_events_log حتى Live Control لا يظهر صفر كذب.
- Biometric Sync أصبح يمر عبر executeAttendanceAction بدل استدعاء checkIn/checkOut منفصل.

## القاعدة الجديدة
لا يوجد إلا مصدر حقيقة واحد:
- listStaff/read model للحالة المعروضة
- executeAttendanceAction لكل حركة حضور
- attendance_events_log لكل live control

أي UI جديد ممنوع يحسب الحضور من flags أو logs أو last action.
