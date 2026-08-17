# V8.2 Sales Idempotency + Transaction Safety

## الهدف
منع تكرار الفواتير عند ضغط زر البيع أكثر من مرة أو عند حدوث retry من IPC/UI، مع الحفاظ على transaction واحدة لكل عملية بيع فعلية.

## التغييرات
- إضافة `sales.idempotency_key`.
- إضافة unique index جزئي على `idempotency_key`.
- إرسال `idempotencyKey` من شاشة POS مع كل checkout intent.
- إعادة نفس الفاتورة من السيرفر إذا وصل نفس المفتاح مرة أخرى بدل إنشاء فاتورة جديدة.
- استمرار استخدام `BEGIN IMMEDIATE` عبر `withTransaction` لضمان serial execution داخل SQLite.

## قاعدة التشغيل
نفس checkout fingerprint يحتفظ بنفس `idempotencyKey` حتى ينجح البيع أو تتغير السلة/الدفع/السياق.

## النتيجة
- ضغط مزدوج = نفس الفاتورة.
- retry بعد نجاح فعلي = نفس الفاتورة.
- فشل قبل commit = لا توجد فاتورة جزئية.
