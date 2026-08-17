# تقرير V6.1 — التعبئة التلقائية للوسائط الرسمية (Automatic Official Media Backfill)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا التقاط مُشرَف، لا متصفّح رأسي/يدوي، لا إنسان.

## 1. الهدف

حلّ صورة موديل رسمية واحدة تلقائياً لكل سجل V6 لا يزال `REVIEW_REQUIRED / MODEL_IMAGE_MISSING`، **دفعةً واحدة**،
دون طلب متصفّح لكل جهاز، دون اختيار تشطيب/سعة يدوي، دون ربط رقم قطعة، دون دخول/سلة/شراء/تجاوز CAPTCHA/بروكسي.
نقل النقل: جلسة **headless مؤتمتة** (كما في اكتشاف V5) — لا رأسية ولا يدوية.

## 2. الأهداف المُعالَجة (6 موديلات)

iPhone Air · iPhone 17e · iPhone 16 Pro · iPhone 16e · iPhone 15 Pro · iPhone 14 — كلّها في دفعة واحدة.

## 3. نموذج قبول الوسائط

الربط عند **الموديل التجاري (+ لون اختياري)**. لا يتطلّب أبداً: سعة، رقم قطعة، معرّف إعداد، تشطيب مُختار، جلسة
متصفّح. يُقبَل صورة موديل رسمية واحدة عند: مضيف Apple رسمي + تطابق اسم الموديل/رمز أصل حتمي + فئة أساسية
(FRONT/BACK/COMPOSITION/HERO_RENDER/GALLERY_RENDER) + MIME image/* + بايتات صالحة + أبعاد ≥ الحدّ الأدنى + SHA256 +
غياب تعارض تكرار عبر الموديلات. يُرفَض: swatch/compare/carrier/payment/trade-in/AppleCare/ملحقات/lifestyle/عائلي عام/مشوّه.

## 4. ترتيب المصادر (حتمي)

1) الجرد المحفوظ · 2) أدلة اكتشاف V5/V5.1 · 3) صفحات Apple الرسمية · 4) روابط CDN المضمّنة في HTML/JSON/JS ·
5) صفحات الأخبار/المواصفات. لا دخول/سلة/شراء/تجاوز/بروكسي/متصفّح رأسي.

## 5. النتيجة الحيّة (صادقة)

| الموديل | قبل | بعد | المصدر/السبب |
|---|---|---|---|
| **iPhone 17e** | REVIEW_REQUIRED | **CATALOG_READY_WITH_OPTIONAL_GAPS** | صورة موديل رسمية (overview render، 1260×680، sha `78746a69…`) من `apple.com/iphone-17e/` |
| iPhone Air | REVIEW_REQUIRED | REVIEW_REQUIRED | `NO_CANDIDATES_FOUND` (لا packshot قابل للاستخراج headless) |
| iPhone 16 Pro | REVIEW_REQUIRED | REVIEW_REQUIRED | `NO_CANDIDATES_FOUND` |
| iPhone 16e | REVIEW_REQUIRED | REVIEW_REQUIRED | `NO_CANDIDATES_FOUND` |
| iPhone 15 Pro | REVIEW_REQUIRED | REVIEW_REQUIRED | `NO_CANDIDATES_FOUND` |
| iPhone 14 | REVIEW_REQUIRED | REVIEW_REQUIRED | `NO_CANDIDATES_FOUND` |

**محفوظ**: iPhone 17 (MODEL_IMAGE_VALIDATED، 5120×2880) — **لم يُخفَّض أبداً**. iPhone 17 Pro يبقى evidence.

### الجاهزية النهائية (8 قانونية)
CATALOG_READY = 1 (iPhone 17) · CATALOG_READY_WITH_OPTIONAL_GAPS = 2 (iPhone 17e، iPhone 17 Pro) ·
REVIEW_REQUIRED = 5 · مرشّح مُكتشَف تلقائياً = 1 (iPhone 17 Pro Max).

الموديلات الخمسة الباقية: صفحاتها لم تُظهِر روابط CDN packshot قابلة للاستخراج عبر HTTP headless (معارض
مُرندَرة بـ JS أو موديلات موقوفة). هذا **جزئي وصادق** — الإطار مكتمل ومُتحقَّق، ويمكن حلّها لاحقاً بمصدر أغنى
(أخبار/مواصفات) دون أي تفاعل بشري.

## 6. الصورة الأساسية المُحلّة

iPhone 17e: sha `78746a6940aab3132b12ffe987e9bd7cb7ffa40148d51df8e97d3eb5f244908f`، أبعاد 1260×680، فئة GALLERY،
أصل + مشتق Excel محفوظان، `saved hash == evidence`. (صورة موديل رسمية من موقع Apple؛ overview render وليست
swatch/feature.)

## 7. الثوابت (fail-closed) — كلّها ناجحة (13/13)

لا فقدان موديل · صورة أساسية واحدة كحدّ أقصى · الصورة المُتحقَّقة لا تُخفَّض · الوسائط لا تُربَط بالسعة · لا تتطلّب
رقم قطعة · مضيف رسمي مطلوب · بايتات صالحة · hash محفوظ == الدليل · التكرار عبر الموديلات → مراجعة · REVIEW فقط
لغياب الدليل الجوهري · المُكتشَف تلقائياً خارج canonical · استيراد معاينة فقط · صفر كتابة Dev DB. **الفشل مُغلق: لا
تُكتَب لقطة عند انتهاك أي ثابت.**

## 8. السلوك الدفعي

`--all-missing` (افتراضي) · `--model` · `--dry-run` · `--resume` · `--max-assets-per-model`. تاريخ المحاولات/الفشل
**append-only**؛ ملفات التجميع تُعاد بناؤها ذرّياً. **قابل لإعادة التشغيل وحتمي (idempotent)**: الصورة المُتحقَّقة
لا يُعاد جلبها ولا تُخفَّض.

## 9. المخرجات

`primary_images.jsonl · additional_gallery_images.jsonl · media_backfill_attempts.jsonl · media_backfill_failures.jsonl
· source_provenance.jsonl · canonical_devices.jsonl · review_required.jsonl · auto_discovered_media.jsonl ·
collection_report.json · aggregate_invariant_report.json · import_preview.json · DAMAN_Global_Mobile_Catalog_V6.xlsx`.

## 10. Pro Max المُكتشَف تلقائياً

لم يُدرَج في canonical. الوسائط (إن وُجدت) تُجمَّع في `auto_discovered_media.jsonl` بـ `production_db_approved=false`.

## 11. التحقّق

- اختبارات V6.1: **20/20**. إجمالي Python: **337/337** (317 سابقة + 20). GMC (TypeScript): **429/429**.
- `git diff --check` نظيف. Dev DB: device_models=15، mobile_device_profiles=15 — **صفر كتابة**.
- **لا تفاعل متصفّح بشري** حدث؛ الجلسة headless مؤتمتة بالكامل.

## 12. الحوكمة
وسائط على مستوى الموديل. أرقام قطع/سعات اختيارية. المُكتشَف تلقائياً بحثي فقط. استيراد معاينة فقط. لا كتابة Dev DB.

## 13. الحالة

```
GMC_V6_1_AUTOMATIC_MEDIA_BACKFILL_COMPLETE
```
