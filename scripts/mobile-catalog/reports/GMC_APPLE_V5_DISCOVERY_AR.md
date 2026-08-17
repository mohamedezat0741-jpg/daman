# تقرير V5 — اكتشاف كتالوج Apple الرسمي (Discovery-First)

> مرشحات بحثية فقط — لا استيراد إلى DAMAN POS، لا كتابة على Dev DB، لا موافقات بشرية.

## 1. سلطة الاكتشاف

المصدر الرسمي هو سلطة الاكتشاف — لا التكرار الأعمى على بذرة الماستر:
- `apple.com/iphone/` (صفحة النظرة العامة) — سلطة الاكتشاف الأساسية.
- `apple.com/iphone/compare/` — **للاكتشاف فقط**، ولا تُستخدم أبداً كدليل صورة.

## 2. النتيجة الحيّة (Live)

| المصدر | استجابة | محجوب | مُكتشَف | الحالة |
|---|---|---|---|---|
| iphone-overview | نعم | لا | 4 | OK |
| iphone-compare | نعم | لا | 8 | OK (اكتشاف فقط) |

**الأجهزة القانونية المُكتشَفة: 8** (بعد التجميع بمفتاح `APPLE_V1`):

| # | الاسم | المتغيّر | الجيل | حالة الهوية |
|---|---|---|---|---|
| 1 | iPhone 17 | base | 17 | CURRENT_APPLE_MODEL_CONFIRMED |
| 2 | iPhone 17 Pro | Pro | 17 | CURRENT_APPLE_MODEL_CONFIRMED |
| 3 | iPhone 17e | e | 17 | CURRENT_APPLE_MODEL_CONFIRMED |
| 4 | iPhone Air | Air | — | APPLE_IDENTITY_AMBIGUOUS |
| 5 | iPhone 16 Pro | Pro | 16 | APPLE_IDENTITY_AMBIGUOUS |
| 6 | iPhone 16e | e | 16 | APPLE_IDENTITY_AMBIGUOUS |
| 7 | iPhone 15 Pro | Pro | 15 | APPLE_IDENTITY_AMBIGUOUS |
| 8 | iPhone 14 | base | 14 | APPLE_IDENTITY_AMBIGUOUS |

## 3. البيانات المُجمَّعة لكل موديل

لكل جهاز مُكتشَف: الاسم التجاري، الجيل، المتغيّر (base/Plus/Pro/Pro Max/Air/e/mini)، الرابط القانوني،
رابط المتجر، عائلة الموديل، رقم القطعة (مرشَّح)، الألوان، السعات، المنطقة، رابط دليل الاكتشاف + بصمته،
وطريقة الاكتشاف.

## 4. فصل المتغيّرات (لا دمج خاطئ)

مفتاح `APPLE_V1` يمنع دمج: base≠Plus، base≠Pro، Pro≠Pro Max، Air≠base، e≠base، mini≠base، والأجيال المختلفة.
يُجمَّع فقط: ألوان/سعات/أرقام قطع نفس الموديل الدقيق. (تم إثباته بـ 6 اختبارات فصل المتغيّرات.)

## 5. الحوكمة
لا CAPTCHA، لا تخفٍّ، لا بروكسي، لا تسجيل دخول، لا سلة/شراء. المصدر الرسمي فقط. مرشحات بحثية فقط.
