# Phase 29 — قائمة التسليم النهائية

## البوابة الإلزامية
- [ ] `npm run lint`
- [ ] `npm run regression`
- [ ] `npm run e2e:critical`
- [ ] `npm run e2e:backup-restore`
- [ ] `npm run audit:data-consistency`
- [ ] `npm run e2e:first-run-migration`
- [ ] `npm run smoke`
- [ ] `npm run build`
- [ ] `npm run phase29:gate`

## تحقق تشغيلي
- [ ] البيع/المرتجع/سداد العميل مر بدون mismatch
- [ ] الشراء/الترحيل/السداد مر بدون mismatch
- [ ] المحافظ والتحويل والعكس مروا بدون mismatch
- [ ] ماكينات الخدمات والتسوية والعكس مرت بدون mismatch
- [ ] backup bundle تم إنشاؤه واستيراده واسترجاعه بنجاح
- [ ] data consistency audit رجع `issueCount = 0`
- [ ] first run أنشأ DB والبيانات الافتراضية بدون كسر
- [ ] migration على DB قديمة مر بنجاح

## قبل التسليم للعميل
- [ ] مراجعة متطلبات البيئة في `PHASE29_RUNTIME_REQUIREMENTS_AR.md`
- [ ] تنفيذ UAT من `PHASE29_UAT_SCRIPTS_AR.md`
- [ ] مراجعة القيود المعروفة في `PHASE29_KNOWN_LIMITATIONS_AR.md`
- [ ] تجهيز rollback plan في `PHASE29_ROLLBACK_PLAN_AR.md`

## الحكم النهائي
لا تعتبر المرحلة مغلقة إلا إذا كانت كل البنود أعلاه مكتملة. أي بند ساقط يعني أن الادعاء بالجاهزية كذب.
