# V8.6.6 — Attendance Enforcement + Sessions + Production Hardening

هذه المرحلة لا تضيف شكل جديد فقط. الهدف هو تحويل Attendance Scanner و QR و Anti-Fraud من features تسجل ملاحظات إلى نظام يقرر ويمنع ويسجل أثر كل قرار.

## ما تم تنفيذه

### 1) Enforcement Engine
- إضافة قرار موحد لكل محاولة حضور/انصراف:
  - `allow`
  - `review`
  - `approval_required`
  - `block`
- القرار يعتمد على أعلى `risk_score` داخل flags.
- محاولات `block` لا تنشئ session حضور.
- يتم تسجيل القرار في:
  - `attendance_enforcement_decisions`
  - `attendance_events_log`

### 2) Attendance Session Awareness
- منع فتح حضور جديد إذا كان هناك attendance session مفتوحة.
- منع خلط حضور عادي مع شيفت خزنة مفتوح.
- كشف الجلسات القصيرة جدًا عند الانصراف.
- كشف التكرار السريع خلال نافذة زمنية قصيرة.

### 3) QR Scanner Hardening
- QR غير صالح أو token معدل يتم تسجيله في audit log قبل الرفض.
- QR revoked/rotated لا ينفذ حضور.
- QR staff mismatch يتم رفضه وتسجيله كـ critical fraud.
- QR rapid reuse خلال أقل من دقيقة يتم رفضه، مع alert للمدير.

### 4) Device Trust
- Scanner بدون device id يتم رفضه.
- Scanner غير معتمد يتم وضعه pending ثم رفض العملية.
- الجهاز المعتمد فقط يستطيع تنفيذ scan.
- دعم أعمدة إضافية للجهاز:
  - `fingerprint_json`
  - `blocked_by`
  - `blocked_at`
  - `block_reason`

### 5) Audit Trail
- جدول `attendance_events_log` يسجل:
  - raw scan/attempt
  - direction
  - source
  - risk score
  - enforcement action
  - blocked/allowed
  - device/card/credential

### 6) WhatsApp Queue Hardening
- إضافة:
  - `next_attempt_at`
  - `max_attempts`
  - `dedupe_key`
- دعم حالة `retrying`.
- retry بتأخير تصاعدي بدل إعادة عشوائية.
- منع الرسائل المكررة النشطة لنفس entity/message type في queueMessageRow.

## ملفات مهمة

- `app/server/services/staff.service.ts`
- `app/server/services/whatsapp/store.ts`
- `app/server/db/migrations/068_attendance_enforcement_sessions_production.sql`

## ملاحظات تشغيل

بعد فك النسخة شغل:

```bash
npm install
npm run build:server
npm run build:electron
npm run build:ui
npm run dev
```

لو قاعدة بيانات قديمة شغالة، اترك bootstrap يشغل migration رقم 068 قبل التجربة.

## اختبارات لازم تتعمل يدويًا

1. Scan QR من جهاز غير معتمد → لازم يترفض ويتسجل pending device + manager alert.
2. اعتماد الجهاز ثم scan → لازم يعمل check-in أو check-out.
3. إعادة scan لنفس QR خلال أقل من دقيقة → لازم يترفض.
4. QR revoked/rotated → لازم يترفض.
5. biometric device disabled → لازم القرار يظهر blocked ولا ينشئ session.
6. WhatsApp queue failure → لازم يتحول retrying ومعاه next_attempt_at.
