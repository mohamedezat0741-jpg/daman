# V8.6.5 — Attendance Scanner Gap Closure

هذه النسخة لا تدعي مرحلة جديدة فارغة؛ هدفها قفل النواقص الفعلية في V8.6.2/V8.6.3/V8.6.4.

## ما تم إغلاقه

### V8.6.2 — Attendance Scanner
- إضافة Scanner Mode داخل Staff / Attendance Identity.
- إدخال QR Token وتنفيذ Auto Check-in / Check-out حسب وجود جلسة مفتوحة للموظف.
- Feedback واضح بعد كل Scan: حضور / انصراف / جهاز غير موثوق / خطأ QR.

### V8.6.3 — WhatsApp Integration
- إرسال QR Card للموظف عبر WhatsApp Queue.
- إرسال تأكيد حضور/انصراف للموظف بعد QR+PIN أو QR Card Scan.
- تنبيه المدير عند scan من جهاز غير موثوق، باستخدام `whatsapp.config.managerAlertPhone` إن وجد، أو `testPhone` كـ fallback.

### V8.6.4 — Anti-Fraud
- إبطال QR Card من الواجهة.
- تجديد QR Card مع rotate/revoke للكارت القديم.
- منع/رصد QR سريع التكرار خلال أقل من دقيقة.
- Device Trust layer عبر جدول `attendance_scanner_devices`.
- أي جهاز Scanner غير موثوق يفتح attendance fraud flag ويتسجل في Fraud Risk العام.

## ملفات مهمة
- `app/server/services/staff.service.ts`
- `app/server/db/migrations/067_attendance_scanner_gap_closure.sql`
- `app/electron/ipc/handlers/register-operations.ts`
- `app/electron/preload.cts`
- `app/shared/types/ipc.ts`
- `app/ui/modules/sales-staff/SalesStaffPage.tsx`

## ملاحظة تشغيل
لو قاعدة البيانات موجودة من نسخة قديمة، لازم migration 067 يتطبق مع bootstrap المعتاد للتطبيق.
