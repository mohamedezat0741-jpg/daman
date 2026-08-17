# GMC — V4.1: مصالحة Master (حالات مصحَّحة)

## الحالات
`CURRENT_EXACT_MATCH` · `CURRENT_VARIANT_MATCH` · `HISTORICAL_EVIDENCE_NOT_YET_CHECKED` · `HISTORICAL_OFFICIAL_MATCH` · `AMBIGUOUS_MATCH` · `UNVERIFIED_SEED` · `DUPLICATE_SEED_REVIEW_REQUIRED` · `NAME_CORRECTION_REVIEW_REQUIRED` · `REGION_REVIEW_REQUIRED`.

**لا يُصنَّف صف Historical Confirmed بدون Evidence رسمي** (يُستخدَم `HISTORICAL_CONFIRMED` set). صف غير مكتشَف حاليًا وبلا دليل تاريخي مؤكَّد ⇒ `HISTORICAL_EVIDENCE_NOT_YET_CHECKED` (توصية review)، وليس historical مؤكَّد.

## نتيجة التشغيل (Galaxy A، eg)
- CURRENT_EXACT_MATCH: ضمن السلسلة A المكتشَفة.
- HISTORICAL_EVIDENCE_NOT_YET_CHECKED: **119** (لم تُفحَص رسميًا بعد؛ ستنخفض عند توسيع الاكتشاف للسلاسل الأخرى وإجراء فحص تاريخي per-device).
- المخرَج الكامل في `master_reconciliation.csv`. البذرة لا تُعدَّل صامتًا؛ كل عدم-تطابق يحصل على توصية review بشرية. لا اعتماد آلي.

> يُعاد تشغيل المصالحة الكاملة بعد اكتمال A/S/Z/M/F؛ التشغيل الحالي غطّى A، وباقي السلاسل مُكتشَفة لكن جمعها لم يكتمل ضمن حد الوقت.
