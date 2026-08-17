# DAMAN POS V5 — Controlled Execution + Approval Replay

هذه النسخة مدمج بها تعديلات V5 داخل المشروع نفسه وليست باتش منفصل.

## ما تم تعديله

- إغلاق التنفيذ المباشر من UI عند رفض Intelligence Runtime للعملية قبل التنفيذ.
- تعطيل خيار "اعتماد الفرق وتعديل رصيد النظام" بعد ظهور قرار approval_required.
- إضافة Approval Queue داخل Dashboard المخاطر.
- إضافة أزرار اعتماد / رفض لطلبات Intelligence pending.
- إضافة Replay للطلبات المعتمدة فقط.
- ربط Replay بتسوية الماكينات `service-machines:reconcile`.
- منع إعادة تشغيل الطلب بعد replay عبر تحديث `approval_status = replayed`.
- دعم `approvedIntelligenceLogId` داخل `createReconciliation` لتجاوز enforcement فقط بعد approval صحيح.

## مسار الاختبار

1. افتح خدمات الماكينات > تسوية الماكينات.
2. جرّب فرق كبير مع "اعتماد الفرق".
3. المفروض تظهر رسالة approval_required ويتقفل زر الاعتماد المباشر.
4. افتح لوحة المخاطر.
5. ستجد الطلب في Approval Queue.
6. اعتمده.
7. شغل Replay.
8. ارجع لتسوية الماكينات وتأكد أن Journal والتسوية اتسجلوا.

## ملاحظة

لم يتم استخدام npm audit fix --force لأن ذلك قد يكسر dependencies بدون داعي.
