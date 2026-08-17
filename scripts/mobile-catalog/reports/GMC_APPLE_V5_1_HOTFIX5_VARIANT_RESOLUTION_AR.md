# تقرير V5.1 — HOTFIX 5: تحديد المتغيّر المختار (iPhone 17 Pro مقابل Pro Max)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا موافقات بشرية، لا حفظ أدلة Pro Max تحت Pro.

## 1. دليل التشغيل الحقيقي

تشغيل مُشرَف حقيقي لـ **iPhone 17 Pro**؛ مُستخرِج DOM أعاد:
```
model=iPhone 17 Pro   finish=deepblue   storage=2tb
```
لا يوجد مرشّح مطابق لـ iPhone 17 Pro / Deep Blue / 2TB. لكن حالة تحليلات Apple الرسمية تُثبِت الاختيار الفعلي:
```
iphone_17_pro_6_9inch > deepblue > 2tb
```
ومرشّحات الإعداد تحوي: `model=iPhone 17 Pro Max, finish=Deep Blue, storage=2TB, part_number=MFXU4LL/A`
— وقد **رُفِض بحقّ** كـ "different variant" لأننا حلّلنا الموديل كـ iPhone 17 Pro العام.

## 2. لماذا كان العنوان (heading) غير كافٍ؟

صفحة متجر Apple تُوحّد **iPhone 17 Pro** و**iPhone 17 Pro Max** خلف عنوان عائلة عام واحد. الإشارة الفاصلة هي
**حجم الشاشة المختار**: 6.3-inch = Pro، **6.9-inch = Pro Max**. لذلك العنوان وحده ليس هوية دقيقة.

- استخراج التشطيب صحيح (deepblue). استخراج السعة صحيح (2tb). المُحلِّل صحيح. الرفض الآمن صحيح.
- **الناقص فقط**: تحديد المتغيّر المختار.

## 3. الإصلاحات

- **FIX 1 — حجم الجهاز المختار**: يُلتقَط من DOM (`checked/aria-checked/aria-selected/data-autom/label/"6.9-inch"`)
  ويُحفَظ `dom_selection.device_size` + `selected_variant_label` + `variant_source`. العنوان العام لا يُستخدم كهوية.
- **FIX 2 — تحليلات Apple الرسمية**: تُستخرَج الحالة المُطبَّعة فقط (`family/device_size/finish/storage`) بمصدر
  `APPLE_SELECTION_ANALYTICS`. **لا** تُحفَظ fid/معرّفات تتبّع/جلسة/الرابط الكامل/بيانات شخصية.
- **FIX 3 — جدول تحديد المتغيّر (مُصدَّر `APPLE_VARIANT_V1`)**: `iPhone 17 Pro`: 6.3→Pro، 6.9→Pro Max. **صريح**
  ولا يُعمَّم للأجيال المستقبلية بلا اختبارات/بيانات. لا استدلال من 2TB وحده / بادئة رقم القطعة / رابط صورة / العنوان.
- **FIX 4 — إجماع عبر المصادر**: أدلّة مرتّبة: (1) وسم متغيّر DOM، (2) حجم DOM المختار، (3) تحليلات الاختيار
  الرسمية، (4) إجماع مرشّح إعداد دقيق. يتطلّب **مصدر حالة مختارة واحداً على الأقل + تعزيز بمرشّح**. المرشّح يُطابَق
  على المتغيّر **و**التشطيب **و**السعة (فـ MFXU4=Deep Blue/2TB يُنتقى، لا MFXR4=Silver/2TB).
- **FIX 5 — عدم تطابق الهدف**: المطلوب Pro لكن المختار Pro Max → `SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL`.
  الوضع الصارم (افتراضي): **فشل دون حفظ تحت الموديل المطلوب**. الإعادة الصريحة تتطلّب `--accept-selected-variant`.
- **FIX 6 — فحص نطاق الكتالوج**: iPhone 17 Pro Max **خارج** مجموعة الإثبات الحالية → `DISCOVERED_VARIANT_OUTSIDE_
  CURRENT_PROOF_SET` + مرشّح بحثي، **دون توسيع نطاق canonical تلقائياً** ودون إجبار أدلة Pro Max في Pro.
- **FIX 7 — إعادة التشغيل** (`--replay-run-id run-20260723T120558`، بلا متصفّح).

## 4. نتيجة الإعادة (مطابِقة للمتوقّع تماماً)

```
requested_model = iPhone 17 Pro
selected_model  = iPhone 17 Pro Max
selected_size   = 6.9inch
finish          = deepblue
storage         = 2tb
accepted_candidate = MFXU4LL/A
variant_resolution = EXACT
scope           = DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET
result          = SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL
```

تأكيدات: MFXU4LL/A **لم يُحفَظ** تحت iPhone 17 Pro؛ iPhone 17 Pro Max **ليس** في canonical؛ نطاق canonical **لم
يُوسَّع**؛ أُنشئ مرشّح بحثي فقط (`production_db_approved=False`).

## 5. هل يلزم اختيار بشري جديد؟

**لا لإثبات المتغيّر.** الإعادة حسمت المتغيّر الدقيق (iPhone 17 Pro Max / Deep Blue / 2TB / MFXU4LL/A) من الأدلة
المحفوظة بلا متصفّح. إن أراد المستخدم ربط الجلسة رسمياً بـ Pro Max، يُعيد التشغيل بـ `--accept-selected-variant`؛
ولإكمال الوسائط لاحقاً يلزم أن يكون Pro Max ضمن نطاق canonical (قرار بشري، خارج هذا الإصلاح).

## 6. نتائج الاختبارات

- اختبارات HOTFIX 5: **19/19**.
- إجمالي Python: **302/302** (283 سابقة + 19).
- مجموعة GMC (TypeScript): **429/429**.
- `git diff --check` نظيف. Dev DB: device_models=15، mobile_device_profiles=15 — صفر كتابة.

## 7. الحوكمة
لا تتبّع/كوكيز/روابط تحليلات مُخزَّنة. لا توسيع canonical تلقائي. لا حفظ Pro Max تحت Pro. لا استيراد. لا كتابة Dev DB.
مرشحات بحثية فقط.

## 8. الحالة

```
APPLE_SUPERVISED_VARIANT_RESOLUTION_FIXED_READY_FOR_REPLAY
```
