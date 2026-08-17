# V8.7.1 — WhatsApp QR Image Fix

## المشكلة
كان إرسال كارت حضور الموظف عبر واتساب يرسل token خام كنص حروف وأرقام. هذا سيئ تشغيليًا وأمنيًا لأن الموظف لا يستلم QR قابل للمسح.

## الإصلاح
- طباعة كارت الحضور أصبحت تعرض QR image داخل HTML بدل عرض token نصي.
- إرسال واتساب لكارت الحضور أصبح يرفق PNG QR حقيقي.
- `whatsapp_queue` يدعم الآن `attachment_path` و `attachment_caption`.
- معالجة طابور واتساب ترسل المرفق كصورة إذا كان PNG/JPG/WebP، وكملف للمرفقات الأخرى.
- تم منع إدراج token الخام داخل رسالة واتساب الأساسية.

## التشغيل
```bash
npm install
npm run build:server
npm run dev
```
