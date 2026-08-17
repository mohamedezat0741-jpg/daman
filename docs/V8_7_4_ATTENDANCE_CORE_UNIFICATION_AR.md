# V8.7.4 — Attendance Core Unification

## المشكلة التي تم إغلاقها
كان عندنا أكثر من سطح يتحكم في الحضور:
- Staff Cards / Live Staff Operations
- Attendance Desk
- QR + PIN
- QR Card Scanner
- Biometric Sync
- Live Control

كل سطح كان يقرأ أو يكتب بطريقة مختلفة، فكان الموظف يظهر حاضر في مكان وغائب في مكان آخر.

## القرار المعماري
تم اعتماد مصدر حقيقة واحد للحضور:

1. `drawer_sessions + staff_shift_assignments` عندما يكون الموظف داخل شيفت خزنة.
2. `staff_attendance_sessions` عندما يكون الموظف حاضر بدون خزنة.

أي شاشة لا يجوز لها استنتاج الحالة من آخر log أو fraud flag.

## ما تم تنفيذه
- إضافة `getCurrentAttendanceState(staffId)` داخل `staff.service.ts`.
- إضافة `executeAttendanceAction(...)` كمدخل موحد لكل عمليات الحضور.
- تحويل QR+PIN إلى نفس المدخل الموحد.
- تحويل QR Card Scanner إلى نفس المدخل الموحد.
- جعل Attendance Desk يقرأ نفس read model الخاص بـ Staff Cards.
- منع QR/Attendance Desk من قفل شيفت خزنة مفتوح؛ يجب قفله من مسار التشغيل حتى لا تتكسر الخزنة.
- إضافة read model SQL:
  - `v_staff_current_attendance_state`
- إضافة fields موحدة للواجهة:
  - `attendanceStatus`
  - `currentAttendanceSessionId`
  - `currentAttendanceMode`

## السلوك بعد التعديل
- الموظف الحاضر بدون خزنة يظهر حاضر في كل الأماكن.
- الموظف داخل شيفت خزنة يظهر كـ `SHIFT_OPEN` في كل الأماكن.
- QR Scanner يعمل Auto IN/OUT بناءً على الحالة الحالية فقط.
- أي ضغط مكرر على حضور/انصراف يتحول إلى idempotent event بدل كسر الحالة.

## ملاحظة صارمة
أي تعديل مستقبلي على الحضور يجب أن يمر عبر `executeAttendanceAction` أو `getCurrentAttendanceState`.
لو رجعنا نخلي UI يقرر الحالة بنفسه، نفس الفوضى سترجع.
