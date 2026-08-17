# GMC — Samsung Galaxy S V1: الفجوات الموثّقة

> سجل بحثي · لا Dev DB. الفجوات تقنية (وصول القيم الحية)، لا اختلاق ولا misattribution.

## ما بُنِي لسدّ الفجوة (المتطلب الأساسي)
**gmc-comparison-extract.ts** — مستخرِج محكوم لصفحات مقارنة Galaxy S:
- ربط كل قيمة بعمود موديل واحد (heading تجاري + عائلة SM مؤكَّدة).
- لا عمود-أول-للكل · لا خلط Ultra/Plus/Base · لا LWW.
- قيمة مشتركة غير منسوبة → `ambiguous_multi_model_value` (productionEligible=false).
- عقد أدلة كامل + hashes حتمية لكل قيمة.
- **8 اختبارات fixtures خضراء** تثبت الحوكمة.

## سبب بقاء الفجوة الحية
`PERMANENTLY_DEFERRED_COMPARISON_ATTRIBUTION_UNAVAILABLE` — قيم مواصفات صفحات المقارنة تُصيَّر client-side/lazy ولا تظهر لكشط headless محدود (attributed_pairs < 8). المستخرِج جاهز؛ ينقص وصول القيم.

## الفجوات (13)
جميع flagship + base/+ (S25/S25+/S25, S24 Ultra/S24+/S24, S23 Ultra/S23+/S23/S23 FE, S22 Ultra/S22+/S22, S21 FE) — الهويات معروفة (identity matrix)، لكن الاستخراج مؤجَّل حتى توفّر بنية الأعمدة الحية.

## المكتمل
- **Galaxy S24 FE (SM-S721B):** 23 spec · 19 اعتماد آمن.
- **Galaxy S24 Ultra (SM-S928B):** هوية مؤكَّدة (identity_only).

## المطلوب لسدّ الفجوات
1. مصدر Samsung يكشف جدول المقارنة بأعمدة منظَّمة (JSON-LD/data-attributes/DOM ثابت) → يُغذّى للمستخرِج الجاهز.
2. أو صفحات منتج per-SKU مفردة حية لكل موديل (كما S24 FE).

## الحوكمة
لا حجب بسبب تعارض هوية أو تلوث — كل الفجوات تقنية (وصول القيم). لا شيء دخل DAMAN POS.
