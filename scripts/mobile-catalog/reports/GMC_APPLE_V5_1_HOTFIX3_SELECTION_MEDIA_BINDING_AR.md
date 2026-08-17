# تقرير V5.1 — HOTFIX 3: انتشار اختيار DOM، الثقة بالإعداد، وربط وسائط التشطيب الدقيق

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا موافقات بشرية.

## 1. السبب الجذري لعدم انتشار finish/storage

`bind_configuration` كانت تأخذ `finish`/`storage` كوسيطين مصدرهما `args.finish`/`args.storage` (فارغان في التشغيل
الحيّ لأن المستخدم لم يمرّرهما). قيم DOM المُستخرَجة (black/512gb) استُخدمت في **تسجيل النقاط فقط** داخل
`assemble_capture`، ولم تُنتشَر إلى `SupervisedSelection` المحفوظ → `finish=""`، `storage=""`.

## 2. السبب الجذري لربط رقم قطعة مرفوض

الصفحة تحتوي رقم قطعة **لكل** تشطيب/سعة. التسجيل القديم قبل 10 مرشّحات (كلها iPhone 17 باسم يحوي التشطيب/السعة
داخله مثل "iPhone 17 256GB Mist Blue")، جميعها score 6، و`best = max(by score)` اختار **MG484LL/A = 256GB Mist
Blue** — بينما اختار المستخدم **black/512gb**. لا شيء يربط الرقم المحفوظ بمرشّح مقبول.

## 3. الإصلاح

- **تحليل سلسلة الموديل**: "iPhone 17 256GB Mist Blue" → (model=iPhone 17، finish=Mist Blue، storage=256GB).
- **قبول صارم (FIX 4)**: عند وجود تشطيب+سعة مختارين، يجب أن يطابق المرشّح **كليهما بدقة**. لا اختيار من regex عام.
- **الهوية من مرشّح مقبول فقط (FIX 2)**: `accepted_config` وحيد؛ إن اختلفت أرقام القطع المقبولة → **غموض**
  (`CONFIGURATION_CANDIDATE_AMBIGUOUS`)؛ إن لا مرشّح مقبول → `CONFIGURATION_IDENTITY_NOT_PROVEN` (يبقى config-pending).
  السجل يحمل `accepted_candidate_id/source_url/path/score/evidence`.
- **انتشار DOM (FIX 1)**: `finish`/`storage` تأتيان من DOM (مُطبّعتين: black→black، 512GB/512 GB/512gb→512gb)؛
  إن أبلغ DOM قيمة ولم تنتشر → `DOM_SELECTION_PROPAGATION_FAILED` ولا يُكتَب CONFIG_CAPTURED.
- **تطبيع الوسائط (FIX 5)**: فكّ `&amp;`، إزالة اقتباس/شرطة خلفية زائدة، رفض الروابط المشوّهة.
- **ربط وسائط التشطيب (FIX 6)**: رندر معرض/أمام/خلف رسمي مطابق للموديل+التشطيب المختار ومقدَّم من الاختيار
  يُقبَل كـ packshot دقيق حتى بلا SKU في الرابط — مع رفض swatch/feature/compare/carrier/payment/trade-in/support،
  واشتراط أبعاد ≥ الحدّ الأدنى + image/* + تجزئة بايتات.
- **قرار الجرد (FIX 7)**: كل صف وسائط يحمل normalized_url/model_match/finish_match/candidate_class/dimensions/mime/
  downloaded/sha256/accepted/rejection_reasons/selected_as_primary.
- **دلالات الحالة (FIX 8)**: `CAPTURE_COMPLETED` فقط عند التقاط الوسائط؛ خلاف ذلك `CONFIG_CAPTURED_MEDIA_MISSING`.

## 4. تخفيض الـ checkpoint غير الصالح (FIX 3)

`--audit-existing-checkpoints` فحص checkpoint iPhone 17 الحقيقي (finish/storage فارغان، part من مرشّح مرفوض) →
وسمه **`CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND`**، أعاده إلى **config-pending**، وحفظ السجل الأصلي في
`checkpoint_audit.jsonl` (لا حذف).

## 5. نتيجة الإعادة الحتمية (Replay — بلا متصفّح)

`--replay-run-id latest` استهلك الجرد المحفوظ (190 مرشّح إعداد، 197 وسائط):

```
model=iPhone 17  dom_finish=black  dom_storage=512gb
rescored_candidates=190  newly_accepted=1
accepted_part_number=MG4E4LL/A            (512GB Black — الاختيار الصحيح، لا MG484LL/A)
config_outcome=EXACT_CONFIG_PROVEN
status=config_captured_media_missing
```

الإعداد المحفوظ الآن: **part=MG4E4LL/A، finish=black، storage=512gb، accepted_candidate_id مرتبط، score 8**.

## 6. تفصيل قرارات الوسائط (197 مرشّح)

| الفئة | العدد |
|---|---|
| GALLERY | 156 |
| GALLERY_RENDER | 33 |
| FRONT | 2 |
| FEATURE | 6 (مرفوضة) |

أسباب الرفض الأعلى: `IMAGE_DOWNLOAD_FAILED` 64 (urllib محجوب على CDN آبل خارج سياق المتصفّح)،
`asset path lacks generation 17` 60، `canonical-model asset alone` 44، feature 6، تشطيب خاطئ (blue) 5.
لم تُقبَل وسائط في الإعادة لأن تنزيل urllib محجوب؛ منطق FIX 6 مُثبَت بالاختبارات (رندر black يُقبَل عند توفّر
البايتات).

## 7. نتائج الاختبارات

- اختبارات HOTFIX 3: **27/27**.
- إجمالي Python: **263/263** (236 سابقة + 27).
- مجموعة GMC (TypeScript): **429/429**.
- Dev DB: models=15، profiles=15 — صفر كتابة. `git diff --check` نظيف.

## 8. هل نحتاج اختياراً بشرياً جديداً؟

**لا لإثبات الإعداد.** الإعادة أثبتت الإعداد الدقيق (MG4E4LL/A/black/512gb) من الجرد المحفوظ دون متصفّح أو إنسان.
الوسائط الدقيقة تحتاج بايتات: إمّا إعادة تشغيل مُشرَفة يعمل فيها تنزيل سياق المتصفّح (cookie-bound)، أو إعادة
بتنزيل رسمي يعمل. منطق قبول رندر التشطيب الأسود جاهز ومُختبَر. لا يُحفَظ MG484LL/A أبداً لمجرّد وجوده في HTML.

## 9. الحوكمة
لا سلة/شراء/دخول/CAPTCHA/تخفٍّ/بروكسي. لا أسرار/كوكيز/رؤوس/أجسام مُخزَّنة. لا كتابة Dev DB. مرشحات بحثية فقط.

## 10. الحالة

```
APPLE_SUPERVISED_EXACT_BINDING_FIXED_READY_FOR_REPLAY
```
