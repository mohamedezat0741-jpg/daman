# GMC — Global Collector V2: ربط الهوية الدقيق (Identity Binding)

الحالة: **تحصين فقط — لا Import، لا كتابة Dev DB، مرشّحات بحثية فقط.**

## 1. بوابة الهوية الرسمية (Issue 1)
الـMaster Catalog **Seed** وليس دليلًا. قبل أي صورة/مواصفات يمر كل جهاز عبر `resolve_identity` بحالات:
`OFFICIAL_MODEL_CONFIRMED` · `OFFICIAL_MODEL_AND_SKU_CONFIRMED` · `OFFICIAL_FAMILY_ONLY` · `MODEL_NOT_FOUND_OFFICIALLY` · `FUTURE_OR_UNVERIFIED_MODEL` · `REGIONAL_VARIANT_REVIEW_REQUIRED` · `AMBIGUOUS_OFFICIAL_MATCH` · `SOURCE_BLOCKED`.
**لا تبدأ جمع الصور** إلا عند `OFFICIAL_MODEL_CONFIRMED` أو `..._AND_SKU_CONFIRMED`. وجود الاسم في Excel ليس إثباتًا، وصفحة الفئة (`/all-smartphones/`) لا تُثبت هوية.

## 2. الربط الدقيق للـVariant (Issue 2)
استُبدل قبول «Numeric token» بمنطق `identity_match_strength` بقوى:
`EXACT_SKU` · `EXACT_MODEL_CODE` · `EXACT_CANONICAL_VARIANT` · `FAMILY_ONLY` · `NUMERIC_ONLY` · `NO_MATCH`.
**الثلاث الأولى فقط** تسمح بصورة مقبولة؛ `FAMILY_ONLY`/`NUMERIC_ONLY` ⇒ `WEAK_MATCH_REVIEW_REQUIRED` (review، ليست COLLECTED).
التطابق **متماثل**: أصل `iPhone 17` لا يُقبل لـ`iPhone 17 Pro`، وأصل `Pro` لا يُقبل لـ`Pro Max`، و`S24` لا يُقبل لـ`S24 FE`، و`A15 4G` معزول عن `A15 5G`، و`Redmi Note 13` معزول عن `Pro/Pro+`. أصل صفحة المقارنة (بلا رقم موديل) ⇒ `FAMILY_ONLY` ⇒ review.

## 3. حالات الجودة المنفصلة
Identity Status · Image Status · Specification Status · Collection Status منفصلة. `COLLECTED` تتطلب: هوية رسمية مؤكَّدة + صورة رسمية دقيقة مقبولة + bytes مُتحقَّقة + hashes + لا تكرار غير محلول + لا غموض variant. المواصفات لا تُشترَط لقبول الصورة (تُسجَّل منفصلة).

## 4. Samsung Product Page Resolver (Issue 3)
`resolve_product_page` يستخرج من حالة الصفحة الرسمية (JSON/hrefs) رابط المنتج الدقيق + modelCode، ولا يخترع URL من slug. لا مطابقة دقيقة ⇒ `MODEL_NOT_FOUND_OFFICIALLY` أو `REGIONAL_VARIANT_REVIEW_REQUIRED`.

## 5. تصحيح Apple (Issue 8)
أي أصل مشترك بين أكثر من variant (صفحة compare بلا رقم/variant) ⇒ لا يُقبل كـExact Packshot ⇒ `review_required`. هذا صحّح إيجابيات V1 الكاذبة.

## 6. الاختبارات
45 اختبارًا (25 تحصين + 20 محدَّثة) تشمل: 17 vs 17Pro، Pro vs ProMax، compare asset review، S24 vs S24FE، A15 4G/5G، Redmi Note 13 عزل، EXACT_SKU، family/numeric ليست ready، صفحة الفئة لا تُثبت، Samsung resolver + modelCode/P6PIM. كلها ناجحة.
