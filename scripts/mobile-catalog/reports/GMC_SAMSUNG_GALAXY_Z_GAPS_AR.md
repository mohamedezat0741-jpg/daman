# GMC — Samsung Galaxy Z: الفجوات الموثّقة

> سجل بحثي · لا Dev DB. الفجوات تقنية (وصول القيم الحية)، لا اختلاق ولا misattribution ولا خلط folded/unfolded.

## ما بُنِي (المتطلب الأساسي)
**gmc-foldable.ts** — حوكمة form-factor للطي:
- fold_type حتمي (fold/flip) من الاسم الرسمي.
- cover/main display بـ Label صريح فقط.
- folded/unfolded dimensions بـ Label صريح فقط + تقسيم بالمقدار.
- البُعد/الوزن/الشاشة العام → `ambiguous_generic_dimension` (لا يُفترَض folded/unfolded).
- **10 اختبارات fixtures خضراء** تثبت الحوكمة والعزل.

## سبب بقاء الفجوة الحية
صفحات `/specs/` لـGalaxy Z (مثل Galaxy S) تُصيَّر قيم المواصفات client-side/lazy ولا تظهر لكشط headless محدود (pairs < 10 → identity_unconfirmed)؛ والأجيال الأقدم صفحاتها متوقفة (redirect).

## الفجوات (12)
كل النطاق: Fold7/Flip7/Fold6/Flip6/Fold5/Flip5/Fold4/Flip4/Fold3/Flip3/Fold2/Flip5G — الهويات معروفة (families + fold_type + generation)، والاستخراج مؤجَّل حتى توفّر صفوف مواصفات حية.

## المطلوب لسدّ الفجوات
1. صفحة منتج per-SKU مفردة تكشف جدول المواصفات (كما نجح مع Galaxy A/M/F/S24 FE)، أو
2. مصدر Samsung منظَّم (JSON-LD/data-attributes) يُغذّى لحوكمة الطي الجاهزة.

## الحوكمة
لا حجب بسبب تعارض هوية أو خلط Fold/Flip أو 4G/5G — كل الفجوات تقنية (وصول القيم). لا شيء دخل DAMAN POS.
