# V8.7.3 — Unified Attendance Surface Fix

## المشكلة
كان في أكتر من مكان بيعرض حضور وانصراف:
- كروت التشغيل الرئيسية.
- Attendance Desk.
- QR + PIN.
- Scanner.
- Fingerprint Sync.
- Live Control.

المشكلة لم تكن أن الأزرار كثيرة فقط، بل أن الواجهة كانت تعرض الحالات كأنها عوالم منفصلة. نفس الموظف ممكن يظهر "غير حاضر" في كارت التشغيل بينما هو حاضر فعليًا في Attendance Desk.

## التصحيح
تم تحويل العرض إلى حالة موحدة:

- `activeShiftId` = حاضر كشيفت تشغيل/خزنة.
- `activeAttendanceOnlyId` = حاضر بدون خزنة.
- لا يوجد أي منهم = غائب.
- وجود خزنة بدون شيفت أو شيفت بدون خزنة = خطر تشغيلي.

## تعديلات UI
- كروت الموظفين لم تعد تقول "غير حاضر" عندما يوجد `activeAttendanceOnlyId`.
- تمت إضافة فلتر واضح: **حضور فقط**.
- تمت إعادة تسمية "بلا تشغيل" إلى **غائب** عندما لا يوجد شيفت ولا جلسة حضور.
- كل عمليات الحضور من QR/PIN/Scanner/Biometric/Manual تعمل invalidate لنفس أسطح العرض:
  - `sales-staff`
  - `sales-staff-report`
  - `attendance-identity-overview`
  - `attendance-live-control`
  - `attendance-payroll-risks`

## Migration
تمت إضافة view:

```sql
attendance_unified_live_state
```

الهدف منها تثبيت مصدر قراءة واحد لحالة الحضور الحالية بدل الاعتماد على تفسير كل شاشة لوحدها.

## ملاحظة مهمة
هذا ليس حذفًا لكل الشاشات. الشاشات ما زالت موجودة لأنها تخدم أغراض مختلفة:
- Dashboard للمراقبة.
- Desk للحضور اليدوي.
- Identity للـ QR/Scanner/Biometric.

لكن كلهم الآن ينعكسوا على نفس الحالة بدل التناقض.
