# GMC — سامسونج V1: قرار بشري محافظ (Conservative Human Decision)

الحالة: **إعداد قرار محافظ فقط — لم يُنفَّذ Import فعلي.**

## المصطلحات
الـ**311** سجلًا هي **research approval records with evidence locks** (سجلات اعتماد بحثية مقفولة بالأدلة)، **وليست** اعتمادات بشرية. الاعتماد البشري النهائي يأتي حصريًا من الـManifest المرتبط بالـPreview الحالي.

## تصنيف الحالة (مهم)
- **17 مرشّح قرار بشري** (Conservative apply candidates) — مؤهلة للمراجعة البشرية.
- **0 اعتماد بشري فعلي** (الأعلام `human_*_approved=false`، و`approvedByActorId=null`، و`approvedAtIso=null`).
- **0 استيراد فعلي**.
- الـ311 **research approval records** (مقفولة بالأدلة) **ليست** اعتمادات بشرية ولا تُشتَقّ منها موافقة.

## السياسة المحافظة (أهلية تقنية فقط، لا اعتماد)
1. الأجهزة الجديدة الـ13: `candidate_identity_eligible=true` · `candidate_fields_eligible=true` · `candidate_import_eligible=true` (بعد تطابق Preview الحالي)، لا Review-only/Missing/Ambiguous. الأعلام البشرية تبقى **false**.
2. الأجهزة الأربعة القائمة (A55/A35/A25/A15 5G): مؤهّل فقط `unchanged`(تخطٍّ) و`fill_empty`؛ **يُرفض** `overwrite_existing` و`remove_value`. كل حقل overwrite ⇒ `human_overwrite_approvals[field]=false`.
3. لا تغيير لأي قيمة منسقة قائمة، ولا تحويل arrays لقيمة مفردة، ولا numeric/boolean، ولا `raw_specs_json` الغني، ولا OS تفصيلي إلى عام، ولا تغيير بسبب فرق مسافة/وحدة فقط.

> الأهلية التقنية (`candidate_*_eligible`) **لا تعني** الاعتماد البشري. لا يُشتَقّ الاعتماد من الأهلية، ولا من نجاح الاختبارات، ولا من نجاح تدريب التراجع.

## الإسقاط المحافظ (Conservative Projection) — ليس قلب Boolean
`projectConservativeApplyInput` يُقلّص كل جهاز قائم إلى أعمدة `fill_empty` فقط، ويُسقِط `overwrite/remove/unchanged` وينقل حقولها إلى `excludedFields` (تبقى السلامة دقيقة). جهاز بلا `fill_empty` **يُحذَف** من مدخل التطبيق. ثم يُعاد Preview وتُعاد كل البصمات والـManifest من المحتوى المحافظ (Content Binding غير قابل للالتفاف).

## نتيجة Preview الحالية (عبر الخدمة الحقيقية، Dev DB للقراءة فقط)
- لا انحراف: 17 جهازًا · 13 create_model+insert_profile · 4 update_profile · 3 family creates · 0 blocked · integrity OK · Dev DB zero writes.
- Preview#1 (كامل): 36 حقل overwrite مطلوب.
- **Preview#2 (محافظ): 0 overwrite** — كل جهاز قائم يكتب `display_resolution` فقط (كان فارغًا). 13 إنشاء + 4 fill_empty.

## البصمات (محسوبة داخليًا)
- `computedDatasetFingerprint` (المحافظ) و`targetFingerprint` في:
`data/mobile-catalog-research/samsung-governed-import-v1/samsung_reconciliation_preview.json`.
- **مرشّح القرار** في `samsung_conservative_human_decision_candidate.json`: كل الأعلام البشرية `false`، و`approvedByActorId=null`، و`approvedAtIso=null` — **غير قابل للتنفيذ**. أي محاولة تطبيقه كما هو تُرفض في apply برسالة `human_approval_manifest_unbound`.

كل قيم الاعتماد تظل **false**. Galaxy S24 Ultra يظل مستبعدًا. **التنفيذ محجوب في انتظار قرار بشري صريح** يربط منفّذًا نشطًا مصرَّحًا.
