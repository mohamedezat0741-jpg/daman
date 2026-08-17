# V8.3.5 — Payroll Production Safety Layer

تم قفل طبقة أمان المرتبات للإنتاج:

- Payroll locking بعد الاعتماد.
- Snapshot audit ثابت لمسيرة المرتبات وعناصرها.
- منع تعديل إعدادات المرتب أو خصومات/غرامات داخل فترة مقفلة.
- دعم الدفع الجزئي مع outstanding amount.
- سجل دفعات مستقل لكل مسيرة مرتبات.
- كل دفعة تمر عبر الخزنة والـ ledger بنفس transaction boundary.
- منع دفع مسيرة غير معتمدة أو مدفوعة بالكامل.

ملاحظة: `status` يظل `approved` أثناء الدفع الجزئي، و`payment_status = partial` يوضح حالة الدفع. عند اكتمال السداد يتحول `status = paid`.
