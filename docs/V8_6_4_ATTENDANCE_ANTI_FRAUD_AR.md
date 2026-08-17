# V8.6.4 — Attendance Anti-Fraud Hardening

## الهدف
ربط طبقة الحضور والانصراف داخل Workforce بطبقة المخاطر العامة بدل وجود إنذارات حضور معزولة لا تظهر في Fraud Risk Dashboard.

## ما تم تنفيذه

### 1) Risk Scoring للحضور
تمت إضافة `risk_score` و `enforcement_action` إلى `attendance_fraud_flags` عبر migration جديدة:

- `066_attendance_anti_fraud_hardening.sql`

القيم المدعومة:

- `allow`
- `review`
- `approval_required`
- `block`

### 2) ربط Attendance Fraud مع Fraud Engine العام
أي flag يتم إنشاؤه في `attendance_fraud_flags` يتم تسجيله أيضًا في `fraud_flags` كـ:

- `entityType = staff_attendance_session`
- `ruleKey = attendance_<code>`
- metadata تحتوي على `staffId`, `attendanceSessionId`, `biometricLogId`, `riskScore`, `enforcementAction`

هذا يجعل إنذارات الحضور تظهر في Risk Dashboard العام بدل دفنها في شاشة Workforce فقط.

### 3) قواعد Anti-Fraud مضافة/محسنة

- `weak_identity_source`: تسجيل يدوي للحضور مصدره ضعيف ويحتاج مراجعة.
- `fallback_identity_method`: استخدام QR/PIN أو QR Card بدل البصمة.
- `rapid_repeated_attendance`: تكرار تسجيل الحضور خلال فترة قصيرة.
- `too_short_session`: جلسة حضور قصيرة جدًا.
- `biometric_device_mismatch`: تمرير جهاز حضور غير معروف أو غير نشط.
- `qr_card_staff_mismatch`: بيانات QR لا تطابق الموظف المسجل على الكارت، ويتم رفض العملية.
- `qr_card_rapid_reuse`: إعادة استخدام كارت QR خلال أقل من دقيقة.

### 4) QR Card Safety
تم تشديد `scanAttendanceQrCard`:

- التحقق من `cardId` و `tokenHash`.
- التحقق من أن `staffId` داخل التوكن مطابق للموظف المرتبط بالكارت.
- تسجيل خطر عند إعادة استخدام الكارت بسرعة غير طبيعية.

## الملفات المعدلة

- `app/server/services/staff.service.ts`
- `app/server/services/fraud-detection.service.ts`
- `app/server/db/migrations/066_attendance_anti_fraud_hardening.sql`

## ملاحظات تشغيل
الفحص الكامل يحتاج تثبيت dependencies لأن النسخة المرفوعة لا تحتوي على `node_modules`.
