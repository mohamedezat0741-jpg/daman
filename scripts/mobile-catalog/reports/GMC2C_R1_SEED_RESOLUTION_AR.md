# GMC-2C-R1 — تقرير حل البذور الرسمية (Batch 3: A35 5G + A25 5G)

> جولة **حل هوية فقط** — لا استخراج مواصفات، لا Dataset، لا Dev DB/Products/Claims/Provenance/Embeddings. **Galaxy A15 5G محجوب** خارج النطاق النشط.
> كل رابط اكتُشف عبر بحث مقيَّد بـ samsung.com ثم تُحقّق منه حيًا. لا تخمين URL/SKU، ولا متاجر/GSMArena/Snippet كدليل نهائي.

## النطاق
- **نشط:** Galaxy A35 5G · Galaxy A25 5G.
- **محجوب:** Galaxy A15 5G — `HIGH_IDENTITY_COLLISION_RISK_WITH_A15_4G` → `BLOCKED_PENDING_DEDICATED_IDENTITY_RESOLUTION`.

## قرار المنطقة (حاسم)
Samsung **مصر أوقفت صفحات منتج A35/A25 5G** — كل رابط منتج مصري يُحوّل (302) إلى `/eg/smartphones/all-smartphones/` (صُنِّف soft-redirect ورُفِض). وفق أولوية المنطقة (مصر→Levant) وسياسة عدم خلط المناطق: حُسِم الموديلان في **Levant** (product + support كلاهما Levant) بمنطقة متسقة.

---

### Galaxy A35 5G — `resolved`
- **product:** `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/` (product_page, HTTP 200)
- **support:** `https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/` (support_page, HTTP 200)
- **base model code:** `SM-A356E` · **network:** 5G · **region:** Levant · **SKU:** `SM-A356EZYVMEA`
- **identity evidence:** canonical + نص مرئي · **A15 contamination:** false · **fingerprint:** `d29240f868aafa12`
- **readyForExtraction:** ✅

### Galaxy A25 5G — `resolved`
- **product:** `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a25-5g-blue-black-256gb-sm-a256ezkhmea/` (product_page, HTTP 200)
- **support:** `https://www.samsung.com/levant/support/model/SM-A256EZKHMEA/` (support_page, HTTP 200)
- **base model code:** `SM-A256E` · **network:** 5G · **region:** Levant · **SKU:** `SM-A256EZKHMEA`
- **identity evidence:** canonical + نص مرئي · **A15 contamination:** false · **fingerprint:** `03f4c36ad1ce4672`
- **readyForExtraction:** ✅

---

## إثبات عزل A15 (A15 Guard)
- `assertNoA15InActiveScope` على activeSeeds/extractionTargets/acceptedProductUrls/acceptedSupportUrls/readyForExtraction → **clean=true** (صفر انتهاكات).
- `detectA15Contamination` يمسك: `Galaxy A15`, `galaxy-a15-*`, `SM-A155*` (4G), `SM-A156*` (5G), أي slug/URL بهوية A15.
- A15 يظهر فقط داخل: blocked-scope / risk / exclusion / خطة الهوية المستقبلية — **لا** داخل أي بذرة نشطة.
- أي مرشح هوية A15 → `resolveBatch3Seed` يرفضه (`a15_contamination`).

## الفصل والتعارضات
- **4G/5G:** A35=`SM-A356` (5G) · A25=`SM-A256` (5G) — بوابة 5G مطبَّقة؛ لا نسخ 4G في العائلتين.
- **family:** كل كود مقبول يبدأ بـ SM-A356/SM-A256؛ أي عائلة مختلفة → `model_family_conflict`.
- **region:** حُسِمت Levant لكلا الموديلين (لا خلط مناطق صامت).
- **identity conflicts:** 0 (product+support بنفس base code لكل موديل).

## الحتمية
manifest حتمي: fingerprints مُعاد إنتاجها من الهوية (بلا timestamp/UUID/عشوائية)، ترتيب سجلات ثابت.

## الحالة النهائية
- A35 5G: **READY_FOR_GMC2C_R2** · A25 5G: **READY_FOR_GMC2C_R2**
- Batch: **READY_FOR_GMC2C_R2_ALL_ACTIVE_SEEDS**
- A15: **BLOCKED_PENDING_DEDICATED_IDENTITY_RESOLUTION**
- البذور مقفولة في `gmc-batch3-config.ts` (منفصل؛ Batch 1/2 لم يُمسّا).

> مخرجات الحل الكاملة (active/blocked scope، seed-manifest، identity-conflicts، region-decisions…) تحت `data/mobile-catalog-research/…` **غير متتبَّعة**.
