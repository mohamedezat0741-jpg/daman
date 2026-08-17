# تقرير V5.1 — HOTFIX 4: تنزيل الوسائط عبر سياق المتصفّح وإكمال الصورة الأساسية الدقيقة

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا موافقات بشرية.

## 1. لماذا فشل urllib؟

أصول CDN آبل (`store.storeimages.cdn-apple.com`) تتطلّب التنزيل عبر **سياق المتصفّح النشط** (كوكيز/جلسة مرتبطة
بالصفحة الرسمية). `urllib`/HTTP خارج المتصفّح يُرجِع فشلاً (`IMAGE_DOWNLOAD_FAILED`) — كما ظهر في إعادة HOTFIX 3
(64 فشل تنزيل). الحلّ: التنزيل عبر `BrowserContext.request.get` (المُغلَّف بـ `bs.browser_request`).

## 2. تصميم التنزيل عبر سياق المتصفّح (FIX 1)

- المُنزِّل يستخدم طلب سياق المتصفّح (cookie-bound): `page.request` / `context.request.get`.
- **لا يُستخدم urllib** كطريقة أساسية لوسائط آبل المُشرَفة.
- يحفظ: الرابط النهائي، الحالة، نوع المحتوى، الحجم، طريقة المصدر، SHA256، الأبعاد، الصيغة الحقيقية.
- **لا كوكيز/رؤوس تفويض مُخزَّنة**.

## 3. إعادة استخدام أجسام الاستجابات (FIX 2)

أثناء الالتقاط الحيّ، تُقرأ أجسام صور آبل الرسمية **مرّة واحدة** وتُخزَّن بايتاتها في ذاكرة الجلسة مع
`normalized_url → bytes+MIME+status`. عند اختيار الوسائط: **إعادة استخدام الكاش أولاً**، ثم التنزيل عبر
المتصفّح. لا يُنزَّل الأصل المنطقي نفسه مرّتين (`logical_asset_key` يتجاهل ترتيب معاملات الاستعلام).
`browser_asset_cache.json` يحمل **بيانات وصفية فقط** (لا بايتات، لا أسرار).

## 4. الاستئناف للوسائط فقط (FIX 3)

`--resume-media --model "iPhone 17"`:
- يحمّل الإعداد **المُثبَت** من الـ checkpoint (لا إعادة اختيار تشطيب/سعة، لا إعادة تسجيل نقاط الإعداد).
- يفتح صفحة المتجر الدقيقة (headed)، ينتظر ENTER، ثم يُنزِّل فقط مرشّحات الوسائط المؤهّلة المُكتشَفة مسبقاً عبر
  سياق المتصفّح.
- يحفظ صورة أساسية دقيقة واحدة ويحدّث اللقطة. المحاولات السابقة محفوظة.

## 5. اختيار الصورة الأساسية الدقيقة (FIX 4)

فئات مقبولة: FRONT_BACK_COMPOSITION / FRONT / BACK / GALLERY_RENDER / HERO_RENDER.
مرفوض: SWATCH، FEATURE، lifestyle، compare، carrier، payment، trade-in، support، ملحقات، رسوم تخزين عامة، مشوّه.
شروط: تطابق موديل دقيق + تشطيب دقيق + مضيف آبل رسمي + تنزيل ناجح عبر المتصفّح + image/* + أبعاد ≥ الحدّ الأدنى +
بايتات صحيحة + SHA256 + لا تعارض تكرار عبر الموديلات.
**ترتيب حتمي**: تركيبة أمام/خلف → أمام → خلف → معرض/hero خاص بالتشطيب → أكبر رندر دقيق صالح. **صورة أساسية واحدة فقط.**

## 6. الحفظ (FIX 5) + تحديث اللقطة (FIX 6)

- حفظ الأصل بصيغته الحقيقية تحت `official_images/original/`، ومشتق PNG لـ Excel تحت `official_images/excel/`،
  وإعادة تجزئة الأصل المحفوظ وتأكيد `saved hash == evidence hash`.
- بعد النجاح: صف واحد في `primary_images.jsonl`، `selected_as_primary=true` مرّة واحدة، الـ checkpoint يصبح
  `CONFIG_CAPTURED + MEDIA_CAPTURED + CAPTURE_COMPLETED`، iPhone 17 يغادر media-pending،
  `missing_primary` 8→7، `current_with_primary_packshot` 0→1.

## 7. تشخيص الفشل (FIX 7)

أكواد حتمية: `BROWSER_CONTEXT_IMAGE_REQUEST_FAILED` · `IMAGE_RESPONSE_BODY_UNAVAILABLE` ·
`IMAGE_CONTENT_TYPE_INVALID` · `IMAGE_BYTES_INVALID` · `IMAGE_DIMENSIONS_TOO_SMALL` · `IMAGE_HASH_MISMATCH` ·
`NO_ELIGIBLE_EXACT_PRIMARY`. كل صف وسائط يحمل طريقة التنزيل + الحالة + السبب.

## 8. نتيجة الـ Smoke الحتمية

مرشّحات: black GEO_US/AV1 + mist blue + carrier + swatch؛ كاش يحوي بايتات صالحة لمرشّح black:
- **الكاش أُعيد استخدامه** (`download_method=cache`) حتى مع اختلاف ترتيب معاملات الاستعلام.
- **مرشّح black مقبول** (GALLERY_RENDER)، **mist blue مرفوض** (تشطيب خاطئ)، carrier/swatch مرفوضان.
- **صورة أساسية واحدة** (`selected_as_primary` مرّة واحدة)، الأصل + مشتق Excel محفوظان، `saved hash == evidence`.
- الحالة الحقيقية: iPhone 17 مُثبَت الإعداد (MG4E4LL/A/black/512gb)، **158 مرشّح وسائط مؤهّل، منها 14 black بفئة
  أساسية** ستُنزَّل عبر المتصفّح في الإعادة الحقيقية.

## 9. نتائج الاختبارات

- اختبارات HOTFIX 4: **20/20**.
- إجمالي Python: **283/283** (263 سابقة + 20).
- مجموعة GMC (TypeScript): **429/429**.
- Dev DB: models=15، profiles=15 — صفر كتابة. `git diff --check` نظيف.

## 10. الأمر الدقيق لإعادة الوسائط الحقيقية (يُشغّله الإنسان)

```
python -u scripts\mobile-catalog\global-collector\run_apple_supervised_v51.py --headed --resume-media --model "iPhone 17" --debug
```

لا إعادة اختيار إعداد. المتصفّح يُستخدم فقط لجلب وسائط التشطيب الأسود الرسمية. اضغط ENTER بعد تحميل الصفحة.

## 11. الحوكمة
لا سلة/شراء/دخول/CAPTCHA/تخفٍّ/بروكسي. لا كوكيز/رؤوس/بايتات خام مُخزَّنة. لا كتابة Dev DB. مرشحات بحثية فقط.

## 12. الحالة

```
APPLE_SUPERVISED_BROWSER_MEDIA_DOWNLOAD_FIXED_READY_FOR_MEDIA_RETRY
```
