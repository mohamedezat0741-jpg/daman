# GMC — Samsung Galaxy Z (Foldables) Wave (تقرير نهائي)

> Wave واحدة موسعة لعائلة Galaxy Z مع **حوكمة form-factor للطي**. سجل بحثي فقط · `production_db_approved=false` · لا Dev DB/Products/Compatibility/Claims/Provenance/Embeddings/Migration/IPC/UI/POS.

## الحالة
- **Base HEAD:** `87a31987` → سيُحدَّث بعد commit.
- **الحالة النهائية:** `SAMSUNG_GALAXY_Z_CATALOG_V1_COMPLETE_WITH_DOCUMENTED_GAPS`.

## المُنجَز الجوهري: حوكمة الطي (gmc-foldable.ts)
بُنِيت حوكمة نقية لحقول Galaxy Z، مُثبَتة بـ **10 اختبارات fixtures**:
- **fold_type** حتمي من الاسم الرسمي (Fold→fold · Flip→flip).
- **cover مقابل main display** يُفصلان **فقط** بـ Label صريح.
- **الأبعاد المطوية/المفرودة** تُربَط **فقط** بـ "folded"/"unfolded" صريح، وتُقسَّم بالمقدار (height>width>thickness).
- **البُعد/الوزن/الشاشة العام** = `ambiguous_generic_dimension` (productionEligible=false) — **لا يُفترَض أنه folded/unfolded بدون Label**.
- توسيع الاعتماد الآمن لحقول الطي فقط عند Binding حتمي (fold_type, cover/main, folded/unfolded, folded_weight).

## عزل Fold/Flip والأجيال
- **Fold = خط SM-F9xx · Flip = خط SM-F7xx** (تحقق آلي) · كل جيل عائلة منفصلة · لا خلط Fold/Flip ولا أجيال.

## نتيجة الاستخراج الحي
- **المكتمل: 0** · **مؤجَّل/محجوب: 12** (كل النطاق).

## سبب التأجيل (تقني موثّق — مطابق لـGalaxy S)
صفحات مواصفات Galaxy Z (`/specs/`) تُصيَّر **قيم المواصفات client-side/lazy** ولا تظهر لكشط headless محدود (pairs < 10 → `identity_unconfirmed`)؛ والأجيال الأقدم (Fold5/Flip5/Fold4/Flip4/Fold2/Flip5G) صفحاتها متوقفة (redirect). **حوكمة الطي جاهزة وتعمل** عند تغذيتها بصفوف مواصفات؛ ينقص وصول القيم الحية. **لا اختلاق، لا misattribution، لا خلط folded/unfolded.**

## الحوكمة والتحقق
- الاعتماد الآمن بنفس القواعد؛ chipset/charging/camera/runtime/الأبعاد العامة = review-only.
- الميزانية: 12 تحميلًا (من 42) · Samsung-only · retry 1 · Levant.
- اختبارات GMC: **383/383 أخضر** · build:server + build:ui + build:electron ✅ · **DEV_DB_ZERO_WRITES_CONFIRMED**.

## ما تبقى
- تغذية حوكمة الطي بصفوف مواصفات حية (صفحة منتج per-SKU مفردة تكشف الجدول، أو مصدر Samsung منظَّم). الحوكمة والعقد والاختبارات جاهزة.
