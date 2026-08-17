# GMC-1-R3 — اكتشاف صفحة Galaxy A54 5G الرسمية (بحث محدود داخل samsung.com)

> بحث رسمي محدود (bounded) داخل نطاق `samsung.com` فقط، عمق 1، بلا زحف متكرر، بلا مصدر خارجي، بلا تخمين.
> الهدف: تحديد **صفحة منتج/مواصفات A54 5G الرسمية القابلة للتصيير** ثم استخراج المواصفات إن وُجدت.

## 1) النتيجة النهائية

```
A54_OFFICIAL_PRODUCT_PAGE_NOT_LOCATED_WITHIN_BUDGET
```

- روابط A54 مكتشَفة داخل النطاق: **9** (كلها buy/support — لا صفحة منتج/مواصفات قابلة للتصيير).
- صفحات محمّلة: 4 (ضمن الحد `maxPageLoads = 12`).
- مواصفات A54 مستخرَجة: **0** — لا نخترع مواصفات لجهاز لم تُلتقط صفحته الرسمية.

## 2) حدود الاكتشاف المطبَّقة

| الحد | القيمة |
|---|---|
| maxStartingPages | 3 |
| maxDiscoveredUrls | 10 |
| maxPageLoads | 12 |
| maxDepth | 1 |
| concurrency | 1 |
| host allowlist | `^(www\.)?samsung\.com$` |
| model family | `SM-A546E` / `galaxy-a54-5g` |

## 3) بذور البدء (closed seeds)

1. `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a54-5g/buy/` → `exact_buy_page` (HTTP 200)
2. `https://www.samsung.com/eg/support/model/SM-A546ELGCMEA/` → `exact_support_page` (HTTP 200)
3. `https://www.samsung.com/levant/support/model/SM-A546EZWDMEA/` → `exact_support_page` (HTTP 200)

## 4) قراءة النتيجة

الروابط المكتشفة اقتصرت على أدوار **buy** و **support** (وأجزاء داخلية `#content/#tips/#link`). لم يُعثر ضمن الحد على رابط دوره `exact_product_page` أو `exact_specifications_page` لعائلة A54 — لذا لم تُصيَّر صفحة مواصفات ولم يُستخرَج أي حقل.

هذا سلوك حوكمي مقصود: **الغياب يبقى غيابًا**. لا يُعاد استخدام مواصفات A55، ولا يُشتق من صفحة الفئة/المقارنة، ولا يُجلب من مصدر غير رسمي.

## 5) حوكمة تنويعات A54

عند توفّر صفحة المنتج لاحقًا: تنويعات اللون/السعة (مثل SM-A546E بألوان/سعات مختلفة) **ليست أجهزة منفصلة** — هي `variant` تحت هوية جهاز واحدة (`SM-A546E`)، وتُربط عبر `variantId` لا عبر `deviceId` جديد.

## 6) الخطوة التالية المقترحة (خارج نطاق R3)

تزويد بذرة صفحة منتج/مواصفات A54 رسمية دقيقة (بصيغة `.../galaxy-a54-5g-<color>-<storage>-sm-a546e…/` أو `.../galaxy-a54-5g/specs/`) لتفعيل التصيير والاستخراج بنفس مسار A55 — دون توسيع النطاق أو المصادر.

> أثر الاكتشاف الكامل في `a54_url_discovery_trace.csv` تحت `data/mobile-catalog-research/…` **غير المتتبَّعة**.
