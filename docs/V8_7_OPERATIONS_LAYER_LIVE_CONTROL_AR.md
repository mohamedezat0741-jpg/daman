# V8.7 — Operations Layer + Live Control

هذه المرحلة لا تضيف زرار جديد وخلاص؛ هي طبقة تشغيل فوق Attendance/Fraud/Payroll.

## ما تم تنفيذه

- Live Control API لعرض الحضور المفتوح، آخر الأحداث، تنبيهات الاحتيال، أجهزة Scanner، وطلبات Override.
- Manager Override Workflow: طلب، اعتماد، رفض، وتسجيل كامل في audit/event log.
- Payroll Risk Binding: كشف موظفين لديهم fraud أو override مفتوح داخل فترة المرتبات قبل الاعتماد.
- Migration: 069_attendance_operations_live_control.sql

## IPC/Preload

- sales-staff:attendance-live-control
- sales-staff:attendance-request-override
- sales-staff:attendance-resolve-override
- sales-staff:attendance-payroll-risks

## الحقيقة

V8.7 تقفل عين المدير والتحكم. المتبقي بعد ذلك: offline queue حقيقي + stress tests + locking/idempotency أعمق على SQLite تحت ضغط أجهزة متعددة.
