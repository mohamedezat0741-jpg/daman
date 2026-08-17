# تقرير V4.3 — تدقيق مفتاح الهوية القانونية (Canonical Key Audit)

> مرشحات بحثية فقط — لا كتابة على Dev DB.

## 1. الخلل في المفتاح القديم

`_canon_key(name, stem, region)` كان يُرجِع:
```
(stem or "", numbers, markers, network, region)
```
عند صفحات PDP المخصّصة يكون `stem = ""`، فيصبح المفتاح `("", numbers, markers, ...)` — ما يجعل جهازين
مختلفين قد ينهاران في مفتاح واحد لمجرّد غياب الـ modelCode. هذا خطر دمج صامت.

**القاعدة الحاسمة:** غياب الـ modelCode stem لا يجوز أبداً أن يكون سبباً لدمج جهازين.

## 2. المفتاح الجديد `canonical_key_v2` (الإصدار V2)

```
canonical_key_v2(name, series, region, model_code_stem, pdp_url):
  sig = variant_signature(name)
  if model_code_stem:  ident = ("mc:" + STEM)                 # مرتبط بـ SKU/modelCode
  else:                ident = ("pdp:" + آخر مقطع من رابط PDP)  # هوية حتمية من رابط PDP الرسمي
  return (series, region, أرقام, علامات, شبكة) + ident
```

الخصائص:
- **واعٍ بالسلسلة والمنطقة (series + region aware).**
- عند وجود modelCode → المفتاح مبني عليه (المتغيّرات لون/سعة تشترك في نفس المفتاح لجهاز واحد).
- عند غياب modelCode (PDP مخصّص) → مفتاح حتمي من مسار PDP الرسمي المُحلّل + الاسم المُطبَّع + السلسلة + المنطقة.
- **لا انهيار على stem فارغ**: `Galaxy S25` و`Galaxy S25 Ultra` لهما مفتاحان مختلفان (`pdp:galaxy-s25` مقابل `pdp:galaxy-s25-ultra`).

## 3. نتيجة التدقيق على البيانات الفعلية (`canonical_key_audit.jsonl`)

20 مفتاحاً مميّزاً، موزّعة:

| مصدر المفتاح | العدد | أمثلة |
|---|---|---|
| `EXACT_MODEL_CODE_STEM` | 12 | Galaxy A26 5G (SM-A266B)، Galaxy S25 FE (SM-S731B)، Z Fold5 (SM-F946B) |
| `DEDICATED_PDP_PATH_IDENTITY` | 8 | Galaxy S25، S25 Ultra، S26، S26 Ultra، Z Fold6/7، Z Flip6/7 |

- عدد المفاتيح المميّزة = عدد الأجهزة القانونية = **20** (الثابت I1 ناجح).
- لا تصادم بين أي جهازين مخصّصين (تم التحقّق: S25≠S25 Ultra≠S26≠S26 Ultra).
- كل مفتاح يُنتج `row_id` حتمياً فريداً (SHA256 مقتطع) — لا `"disc:"` مجرّد.

## 4. اختبارات المفتاح (ضمن 26 اختبار V4.3)

- `test_01` أجهزة PDP مخصّصة مختلفة لا تتصادم.
- `test_02` stem فارغ لا يدمج جهازين.
- `test_03` متغيّرات اللون/السعة تشترك في المفتاح.
- `test_04` واعٍ بالمنطقة.
- `test_05`–`test_07` السلسلة داخل المفتاح، ووسم مصدر المفتاح (mc/pdp).

جميعها ناجحة.

## 5. الحوكمة
لا كتابة على Dev DB. مرشحات بحثية فقط. المصدر الوحيد هو الموقع الرسمي لسامسونج.
