# GMC — Global Collector V4: مصالحة Master

الحالة: **مصالحة اكتشاف رسمي ضد بذرة Master — بلا حذف/تعديل صامت، بلا اعتماد آلي.**

## المنهج
لكل صف Samsung في Master (698 إجمالًا؛ Samsung ~122) يُطابَق ضد الكتالوج الحالي المكتشَف + الأدلة التاريخية:
- **current_exact** ⇒ `KEEP_CURRENT_CONFIRMED`
- **historical** مؤكَّد ⇒ `KEEP_HISTORICAL_CONFIRMED`
- **family/variant** قريب ⇒ `CORRECT_NAME_REVIEW_REQUIRED`
- **duplicate seed** (هوية مكرَّرة) ⇒ `MERGE_DUPLICATE_SEED_REVIEW_REQUIRED`
- **regional** ⇒ `REGION_REVIEW_REQUIRED`
- **not_found / future** ⇒ `UNVERIFIED_SEED_REVIEW_REQUIRED`

## نتيجة التشغيل الحالي (Galaxy A، eg)
- صفوف Samsung في Master: من الملف.
- مطابقات current_exact: **3** (ضمن سلسلة A المكتشَفة جزئيًا).
- historical_identity_only: **119**.
المخرَج الكامل عمودًا-بصف في `master_reconciliation.csv` (غير متتبَّع). الاكتشاف سلطة؛ البذرة طلب تغطية. لا تُعدَّل البذرة صامتًا؛ كل عدم-تطابق يحصل على توصية review بشرية.

> ملاحظة: التشغيل الحالي غطّى سلسلة A فقط؛ توسيع الاكتشاف لكل السلاسل يرفع مطابقات current_exact. يُبلَّغ بصدق دون احتساب النجاح على أجهزة متوقّفة غائبة عن الكتالوج الحالي.
