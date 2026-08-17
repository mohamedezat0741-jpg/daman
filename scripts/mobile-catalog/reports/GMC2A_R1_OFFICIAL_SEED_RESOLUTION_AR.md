# GMC-2A-R1 — تقرير حل البذور الرسمية (Official Seed Resolution)

> هذه الجولة **لا تستخرج مواصفات ولا تعدّل Dataset**. المخرجات: بذور رسمية مؤكدة + هوية + SKU + دور الصفحة + المنطقة + الأدلة.
> كل رابط اكتُشف عبر بحث **مقيَّد بـ samsung.com** ثم **تُحقّق منه حيًا** (HTTP + هوية من الصفحة نفسها). لا تخمين URL/SKU، ولا Wikipedia/GSMArena/متجر كبذرة، ولا Snippet كدليل نهائي.

## طريقة القبول (Acceptance Contract)
`accepted=true` فقط إذا: المضيف داخل `samsung.com` · HTTP 200 · الاسم التجاري ظاهر · **كود الموديل ظاهر في دليل رسمي من الصفحة (canonical + نص مرئي)، لا من اسم الملف وحده** · دور صفحة مقبول (specs/product/buy/support) · مطابقة العائلة. تشغيل حي: **6 مرشّحات، 6 تحميلات، 6/6 مقبولة**.

---

### Galaxy A56 5G
- **accepted product URL:** `https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/`
- **accepted support URL:** `https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/`
- **base model code:** `SM-A566B`
- **full SKU:** `SM-A566BZKWMEA` (product) · `SM-A566BZKVMEA` (support)
- **region:** Egypt
- **page role:** product_page (HTTP 200، renderable) + support_page (HTTP 200)
- **identity evidence:** canonical + نص مرئي على الصفحة (الكود ليس من اسم الملف فقط)
- **rejected candidates:** لا شيء — قُبِل المرشّحان الرسميان مباشرةً.

### Galaxy A36 5G
- **accepted product URL:** `https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-awesome-lime-128gb-sm-a366blgpmea/`
- **accepted support URL:** `https://www.samsung.com/eg/support/model/SM-A366BLVPMEA/`
- **base model code:** `SM-A366B`
- **full SKU:** `SM-A366BLGPMEA` (product) · `SM-A366BLVPMEA` (support)
- **region:** Egypt
- **page role:** product_page (HTTP 200، renderable) + support_page (HTTP 200)
- **identity evidence:** canonical + نص مرئي
- **rejected candidates:** لا شيء.

### Galaxy A16 5G
- **accepted product URL:** `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a16-5g-light-green-256gb-sm-a166elgimea/`
- **accepted support URL:** `https://www.samsung.com/levant/support/model/SM-A166ELGIMEA/`
- **base model code:** `SM-A166E`
- **full SKU:** `SM-A166ELGIMEA` (product + support)
- **region:** Levant (**لا توجد صفحة A16 5G مصرية** — قائمة مصر تعرض A16 **4G** `SM-A165F` فقط، فاعتُمدت صفحة Levant الرسمية المؤكدة مع تسجيل المنطقة بدقة)
- **page role:** product_page (HTTP 200، renderable) + support_page (HTTP 200)
- **identity evidence:** canonical + نص مرئي
- **rejected candidates (على مستوى المنطقة):**
  - صفحات مصر `sm-a165f…` → **موديل مختلف (A16 4G)**، لا A16 5G → مرفوضة كبذرة 5G.
  - نطاقات أخرى (UAE/KSA/UK/US/CA) لـ `SM-A166E/B/U/W…` → صالحة رسميًا لكنها **أدنى في أولوية المنطقة** بعد Levant.

---

## تصحيح هوية مهم
كان `modelCodeHint` لـ A16 في الـ scaffold تخمينًا عالميًا `SM-A166B`؛ الكود الإقليمي **المؤكَّد من الصفحة الرسمية** لمنطقة MEA/Levant هو **`SM-A166E`**، وهو ما اعتُمد. (A56=`SM-A566B`، A36=`SM-A366B` مطابقان لما في الصفحة المصرية.)

## بوابات الهوية (من الصفحة نفسها)
لكل موديل رُبِط الاسم التجاري بكود الموديل من **نفس الصفحة الرسمية** (عنوان الصفحة + canonical + كود مرئي في محتوى الصفحة)، لا من علاقة خارجية.

## الحدود المطبَّقة
3 أجهزة · ≤ 8 مرشّحات/جهاز (استُخدم 2) · **6 تحميلات ≤ 20** · depth 1 · concurrency 1 · same-host `samsung.com` فقط · لا crawl متكرر · لا login/CAPTCHA/بروكسي/سلة.

## إثبات عدم المساس
- لا استخراج مواصفات · لا تعديل Dataset البحثية · لا كتابة Dev DB · لا Claims/Provenance/Embeddings.
- `DEV_DB_ZERO_WRITES` (يُتحقق في مرحلة التحقق قبل الالتزام).

## الحالة النهائية
**بذور مؤكدة للموديلات الثلاثة (product + support).** لا حالة `OFFICIAL_SEED_NOT_RESOLVED`.
تم قفل البذور في `gmc-batch1-config.ts` (exactProductUrls) وحُفظت البذور الكاملة في `gmc-batch1-seeds.preview.json`.

> السجلات الحية الكاملة (`seed_candidates.json`) تبقى تحت `data/mobile-catalog-research/…` **غير متتبَّعة**.
