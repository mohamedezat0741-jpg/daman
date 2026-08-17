# GMC — V4.1: تصحيح دلالات الحالة التاريخية

## المشكلة
كان يُصنَّف كل صف Master غير مكتشَف تلقائيًا `HISTORICAL_IDENTITY_ONLY` — وهذا خطأ (وجود الاسم في Master ليس هوية تاريخية).

## التصحيح
- حالة افتراضية جديدة: **`HISTORICAL_EVIDENCE_NOT_YET_CHECKED`** لكل صف لم يُفحَص رسميًا بعد.
- `HISTORICAL_IDENTITY_ONLY` يتطلب الآن: **official evidence URL + نوع + hash + ربط قوي** (SKU/modelCode/variant على مضيف رسمي). دليل غير رسمي أو غياب دليل ⇒ ليست IDENTITY_ONLY.
- `HISTORICAL_CONFIRMED` (مجموعة) تستثني NOT_YET_CHECKED و NOT_FOUND و REVIEW.
- المصالحة لا تصنّف صفًا `HISTORICAL_OFFICIAL_MATCH` إلا بدليل مؤكَّد.

## نتيجة التشغيل
119 صف Samsung غير مطابق للكتالوج الحالي صُنِّف **`HISTORICAL_EVIDENCE_NOT_YET_CHECKED`** (لا تلفيق هوية). حُدِّثت: historical.py، run_v4.py، master_reconcile، Excel (Historical_Pending)، Dashboard، والاختبارات (test_v41 03/04/11).
