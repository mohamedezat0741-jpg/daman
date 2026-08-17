# GMC-2B-R1 — تقرير حل البذور الرسمية (Batch 2: A26 5G + A06 5G)

> جولة **حل هوية فقط** — لا استخراج مواصفات، لا تعديل Dataset، لا Dev DB/Products/Claims/Provenance/Embeddings.
> كل رابط اكتُشف عبر بحث **مقيَّد بـ samsung.com** ثم **تُحقّق منه حيًا** (HTTP + هوية من الصفحة). لا تخمين URL/SKU، ولا GSMArena/Wikipedia/متجر/Amazon/Noon/Jumia، ولا Snippet كدليل نهائي.

## طريقة القبول
`accepted=true` فقط إذا: host داخل samsung.com · HTTP 200 · هوية تجارية (slug العائلة في canonical + كود موديل مرئي، لا من اسم الملف) · **الجيل 5G مُثبَت** (رفض 4G) · دور صفحة مقبول. تشغيل حي: **5 مرشّحات، 5 تحميلات ≤ 18، 4 مقبولة، 1 مرفوض (إثبات 4G)**.

---

### Galaxy A26 5G
- **accepted product URL:** `https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/`
- **accepted support URL:** `https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/`
- **base model code:** `SM-A266B` · **network:** 5G · **region:** Egypt
- **full SKUs:** `SM-A266BZKJMEA` (product) · `SM-A266BZIJMEA` (support)
- **identity evidence:** canonical + نص مرئي (الصفحة عربية؛ الهوية أُثبِتت من slug الرسمي `galaxy-a26-5g` + الكود المرئي، لا من الاسم الإنجليزي)
- **page roles:** product_page (HTTP 200) + support_page (HTTP 200)
- **rejected candidates:** لا شيء.

### Galaxy A06 5G
- **accepted product URL:** `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-5g-light-green-128gb-sm-a066elgvmea/`
- **accepted support URL:** `https://www.samsung.com/levant/support/model/SM-A066EZAVMEA/`
- **base model code:** `SM-A066E` · **network:** 5G · **region:** Levant (**لا صفحة A06 5G مصرية** — قائمة مصر تعرض A06 **4G** فقط)
- **full SKUs:** `SM-A066ELGVMEA` (product) · `SM-A066EZAVMEA` (support)
- **identity evidence:** canonical + نص مرئي
- **page roles:** product_page (HTTP 200) + support_page (HTTP 200)
- **rejected candidate (إثبات فصل 4G/5G):**
  - `.../galaxy-a06-black-128gb-sm-a065fzkgmea/` → **`SM-A065F` = Galaxy A06 4G** → blockers `4g_variant`, `model_code_not_officially_present` → **مرفوض**.

---

## إثبات فصل 4G/5G (بوابة حرجة)
- **A06 5G** = عائلة `SM-A066` (name يحوي "5G") → مقبول.
- **A06 4G** = عائلة `SM-A065` → مرفوض حيًا بـ `4g_variant`.
- **A26 5G** = `SM-A266` (5G) → مقبول؛ لا نسخة 4G في النطاق.
البوابة تعتمد على: اسم تجاري "5G" + stem كود الجيل الخامس، مع رفض stem الجيل الرابع.

## بوابات التحقق (PHASE J)
كل base code جاء من **canonical + نص الصفحة المرئي** (لا filename، لا snippet، لا scaffold). لا تعارض هوية بين product وsupport (نفس base code لكل موديل).

## الحدود المطبَّقة
2 أجهزة · 5 تحميلات ≤ 18 · depth 1 · concurrency 1 · same-host samsung.com فقط · لا crawl متكرر · لا login/CAPTCHA/بروكسي/سلة.

## الحالة النهائية
- **A26 5G:** `fully_seeded` (product + support).
- **A06 5G:** `fully_seeded` (product + support).
- **لا identity_conflict.** البذور مقفولة في `gmc-batch2-config.ts` (config منفصل؛ Batch 1 لم يُمَس)، وبصمات القفل: A26 `f81a9bc6f379c2a2` · A06 `126a8f572fff334d`.

> السجلات الحية الكاملة (`seed_candidates.json`) تبقى تحت `data/mobile-catalog-research/…` **غير متتبَّعة**.
