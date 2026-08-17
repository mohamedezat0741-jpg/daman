# تقرير V6.2 — محلّل الوسائط الرسمية متعدّد المصادر (Multi-Source Official Media Resolver)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا التقاط مُشرَف، لا متصفّح رأسي/يدوي، لا إنسان.

## 1. الهدف

حلّ صور موديل رسمية لكل موديلات Apple الباقية (Air، 16 Pro، 16e، 15 Pro، 14) في **دفعة واحدة** عبر البحث في
مصادر Apple الرسمية المتعدّدة بترتيب حتمي، **بلا رأس بشري ولا متصفّح يدوي**.

## 2. استراتيجية المصادر (ترتيب حتمي، مصادر Apple الرسمية فقط)

1) أدلة V5/V5.1/V6 المحفوظة · 2) صفحة المنتج الرسمية · 3) صفحة المواصفات · 4) صفحة المقارنة ·
5) صفحة تعريف المنتج بالدعم (support.apple.com "Identify your iPhone") · 6) فهرس أخبار Apple · 7) بيانات JS/SSR
العامة التي تحوي CDN · 8) أصول Apple CDN المُشار إليها.

**مستبعَد**: التجّار، الأسواق، وسائل التواصل، المدوّنات، رفع المستخدمين، المرايا غير الرسمية.

## 3. قواعد الوسائط

الربط عند **الموديل التجاري (+ لون اختياري)** فقط. لا سعة/رقم قطعة/معرّف إعداد/اختيار يدوي.
يُقبَل: FRONT/BACK/FRONT_BACK_COMPOSITION/HERO_RENDER/GALLERY_RENDER.
يُرفَض: feature/lifestyle، أيقونات الدعم، trade-in، شعارات المشغّلين، رسوم الدفع، الملحقات، أيقونات المقارنة،
الرسوم العائلية العامة، **أصول جيل خاطئ**، **أصول موديل خاطئ**.

### دقّة الموديل الصارمة (منع تسرّب المتغيّر)
تسجيل `score_model_exactness` يتطلّب رمز الجيل الدقيق ويرفض المتغيّر الخاطئ:
Pro Max لا يُقبَل لـ Pro، والعكس؛ الأساسي يرفض أي رمز Pro/Plus/Max/Air/e؛ الجيل المجاور مرفوض.

## 4. النتيجة الحيّة (headless، صفر تفاعل بشري)

**4 من 5 مُحلَّلة** عبر صفحة تعريف الدعم (`support.apple.com/en-us/108044`):

| الموديل | قبل | بعد | المصدر | الأبعاد | SHA (مختصر) |
|---|---|---|---|---|---|
| **iPhone 14** | REVIEW_REQUIRED | **CATALOG_READY_WITH_OPTIONAL_GAPS** | APPLE_SUPPORT | 1074×656 | a73b1f8a… |
| **iPhone 15 Pro** | REVIEW_REQUIRED | **CATALOG_READY_WITH_OPTIONAL_GAPS** | APPLE_SUPPORT | 900×659 | e91c699f… |
| **iPhone 16 Pro** | REVIEW_REQUIRED | **CATALOG_READY_WITH_OPTIONAL_GAPS** | APPLE_SUPPORT | 900×659 | 88d15adf… |
| **iPhone 16e** | REVIEW_REQUIRED | **CATALOG_READY_WITH_OPTIONAL_GAPS** | APPLE_SUPPORT | 570×656 | 632b9158… |
| iPhone Air | REVIEW_REQUIRED | REVIEW_REQUIRED | — | — | `NO_ELIGIBLE_OFFICIAL_IMAGE` عبر 6 مصادر |

**محفوظ (لم يُخفَّض)**: iPhone 17 (5120×2880، مُتحقَّق)، iPhone 17e (1260×680، مُتحقَّق من V6.1).

### الجاهزية النهائية (8 قانونية)
CATALOG_READY = 1 · CATALOG_READY_WITH_OPTIONAL_GAPS = 6 · REVIEW_REQUIRED = 1 (iPhone Air فقط) ·
موديلات بصورة مُتحقَّقة = 6.

**iPhone Air** الوحيد الباقي: أحدث موديل ولم يظهر بعد في صفحة تعريف الدعم، ولا CDN packshot قابل للاستخراج عبر
المصادر الستة headless. صادق وموثّق؛ قابل للحلّ لاحقاً بمصدر أغنى دون تفاعل بشري.

## 5. الثوابت (fail-closed) — كلّها ناجحة

لا فقدان canonical · صورة أساسية واحدة كحدّ أقصى · الصور المُتحقَّقة لا تُخفَّض · مصدر رسمي مطلوب · hash محفوظ ==
الدليل · أصول الموديل الخاطئ مرفوضة · السعة/SKU لا تؤثّر على القبول · التكرار عبر الموديلات → مراجعة · استيراد معاينة
فقط · صفر كتابة Dev DB · إعادة التشغيل حتمية (idempotent).

## 6. المخرجات

`multisource_attempts.jsonl · multisource_failures.jsonl · multisource_candidates.jsonl · primary_images.jsonl ·
additional_gallery_images.jsonl · source_provenance.jsonl · canonical_devices.jsonl · review_required.jsonl ·
collection_report.json · aggregate_invariant_report.json · DAMAN_Global_Mobile_Catalog_V6.xlsx`.
المحاولات/الفشل/المرشّحات **append-only**؛ ملفات التجميع تُعاد بناؤها ذرّياً.

## 7. التحقّق

- اختبارات V6.2: **19/19**. إجمالي Python: **356/356** (337 سابقة + 19). GMC (TypeScript): **429/429**.
- `git diff --check` نظيف. Dev DB: device_models=15، mobile_device_profiles=15 — **صفر كتابة**.
- **صفر تفاعل بشري**: الجلسة headless مؤتمتة بالكامل؛ لا طلب متصفّح، لا اختيار يدوي.

## 8. الحوكمة
مصادر Apple الرسمية فقط. وسائط على مستوى الموديل. أرقام قطع/سعات اختيارية. المُكتشَف تلقائياً بحثي فقط. استيراد
معاينة فقط. لا كتابة Dev DB.

## 9. الحالة

```
GMC_V6_2_MULTISOURCE_MEDIA_RESOLVER_COMPLETE
```
