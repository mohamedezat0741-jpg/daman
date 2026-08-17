# V8.7.6 — UI Hard Binding

## الهدف
إغلاق تسريب منطق الحضور داخل الواجهة. كل أسطح التشغيل أصبحت تعتمد على نفس حالة الحضور الأساسية بدل حسابات محلية متفرقة.

## ما تم
- إضافة helpers موحدة داخل `SalesStaffPage.tsx`:
  - `coreAttendanceStatus`
  - `hasOpenAttendance`
  - `isCashboxAttendance`
  - `isAttendanceOnly`
  - `attendanceLabel`
  - `attendanceDetail`
- ربط Staff Cards وDrawer وAttendance Desk بنفس التسميات والحالة.
- منع Attendance Desk من حساب الحضور بناءً على `activeShiftId` فقط.
- جعل Live Control يحسب الجلسات المفتوحة من `listActiveStaffSessions()` حتى يشمل شيفتات الخزنة والحضور بدون خزنة معًا.

## قاعدة ممنوعة بعد هذه النسخة
أي UI جديد ممنوع يقرر الحالة من نفسه مثل:

```ts
row.activeShiftId ? 'حاضر' : 'غير حاضر'
```

المسموح فقط هو استخدام الحالة الموحدة القادمة من Staff Core.
