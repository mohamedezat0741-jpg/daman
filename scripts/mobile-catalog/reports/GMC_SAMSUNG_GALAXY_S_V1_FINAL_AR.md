# GMC — Samsung Galaxy S Catalog V1 (تقرير نهائي)

> مرحلة الاسترداد النهائية: بناء **مستخرِج محكوم لصفحات المقارنة** + محاولة استخراج حية. سجل بحثي فقط · `production_db_approved=false` · لا Dev DB/Products/Compatibility/Claims/Provenance/Embeddings/Migration/IPC/UI/POS.

## الحالة
- **Base HEAD:** `993e222a` → سيُحدَّث بعد commit.
- **الحالة النهائية:** `SAMSUNG_GALAXY_S_CATALOG_V1_COMPLETE_WITH_DOCUMENTED_GAPS`.

## المُنجَز الجوهري: مستخرِج المقارنة المحكوم (gmc-comparison-extract.ts)
بُنِي مستخرِج نقي لصفحات مواصفات Galaxy S متعددة الموديلات، يضمن حوكميًا:
- **ربط كل قيمة بعمود موديل واحد فقط** (عبر عنوان العمود التجاري + عائلة SM المؤكَّدة).
- **لا استخدام العمود الأول لكل الموديلات** · **لا خلط Ultra/Plus/Base** · **لا Last-Write-Wins**.
- أي قيمة مشتركة لا تُنسب لعمود واحد → `ambiguous_multi_model_value` (productionEligible=false).
- عقد أدلة كامل لكل قيمة: commercial model · SM family · tab/column · visible heading · label · value · DOM path · evidence quote · source/evidence/field-value hashes.
- **مُثبَت بـ 8 اختبارات fixtures** (per-column attribution, isolation, ambiguous rejection, mobile/desktop dedup, per-model pairs).

## نتيجة الاستخراج الحي
- **المكتمل (1):** Galaxy S24 FE — `SM-S721B` — 23 spec · 19 اعتماد آمن (صفحة منتج مفردة نظيفة).
- **هوية مؤكَّدة (1):** Galaxy S24 Ultra — `SM-S928B` (identity_only).
- **مؤجَّل نهائيًا (13):** بقية Galaxy S — `PERMANENTLY_DEFERRED_COMPARISON_ATTRIBUTION_UNAVAILABLE`.

## سبب التأجيل (تقني موثّق)
صفحات مقارنة Galaxy S تُصيَّر **قيم المواصفات من جانب العميل/بتحميل كسول** لا تظهر لكشط headless محدود (attributed_pairs < 8 لكل موديل). المستخرِج المحكوم **جاهز ويعمل** عند تغذيته ببنية أعمدة منظَّمة، لكن الصفحات الحية لا تكشف تلك البنية للكشط ضمن المحاولة المحدودة. **لا اختلاق، لا misattribution.**

## الحوكمة
- الاعتماد الآمن التلقائي بنفس القواعد المغلقة؛ chipset/charging/camera/runtime = review-only دائمًا.
- **دمج idempotent:** S24 FE و S24 Ultra الحاليان لم يُضاعَفا (deviceId حتمي).
- الميزانية: 7 تحميلات (من 40) · Samsung-only · retry 1 · Levant.

## التحقق
- اختبارات GMC: **353/353 أخضر** · builds server+ui+electron ✅ · **DEV_DB_ZERO_WRITES_CONFIRMED**.

## ما تبقى لإكمال Galaxy S
- تغذية مستخرِج المقارنة ببنية أعمدة حية (عبر مصدر Samsung يكشف الجدول، أو صفحات منتج per-SKU مفردة لكل موديل). المستخرِج والعقد جاهزان — ينقص فقط وصول القيم الحية.
