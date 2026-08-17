# GMC-2A — Batch 1 Scaffold (Samsung Galaxy A current-gen 5G)

> **حالة:** بنية تحتية نقية معتمدة كـ checkpoint. **لم يُشغَّل التقاط حي بعد** — بانتظار البذور الرسمية.
> نفس حوكمة GMC-1: كود معزول، مخرجات تحت `data/…` غير المتتبَّعة، **verified_official بحثي فقط** (`production_db_approved=false`)،
> بلا Dev DB / Claims / Provenance / Embeddings، بلا اختلاق، بحث محدود داخل `samsung.com` فقط بلا تسجيل/CAPTCHA/بروكسي/سلة.

## 1) نطاق Batch 1 (معتمد)
| key | canonicalModel | slug | modelCodeHint (عام، يُؤكَّد من الصفحة) |
|---|---|---|---|
| galaxy-a56-5g | Galaxy A56 5G | galaxy-a56-5g | SM-A566B |
| galaxy-a36-5g | Galaxy A36 5G | galaxy-a36-5g | SM-A366B |
| galaxy-a16-5g | Galaxy A16 5G | galaxy-a16-5g | SM-A166B |

`modelCodeHint` تلميح عام للاكتشاف فقط؛ `model_code` الحاكم يُؤخذ من الصفحة الرسمية (أي تعارض يُعلَّم، لا يُكتب فوقه).

## 2) استراتيجية البذور: مزيج
- **exactProductUrls** → تصيير + استخراج مباشر (الأضمن).
- **categorySeeds** → اكتشاف محدود same-host (قد لا يصل لصفحة المواصفات → يُبلَّغ `NOT_LOCATED` بصدق).
- الخانتان **فارغتان** في السجل — لا رابط مُخمَّن (يمنعه الحارس K). تُملأ بروابط رسمية يزوّدها المشغّل.

## 3) المكوّنات النقية
- `gmc-batch1-config.ts` — السجل + `BATCH1_LIMITS` (maxModels 3، maxPageLoadsTotal 18) + `batch1SeedReadiness`.
- `gmc-discovery.ts` — تصنيف URL معمّم بمفتاح slug + **stem موديل** (`sm-a566`) لعبور تباين SKU الإقليمي (levant `E` مقابل global `B`)؛ host-bounded، depth 1، dedup، ترتيب specs/product أولًا؛ صفحة الفئة/المقارنة ليست صفحة منتج أبدًا.
- `gmc-run-batch1.ts` — مشغّل حي: يصيّر رابط المنتج الدقيق وإلا اكتشاف من بذرة الفئة؛ allowlist + رفض redirect + سقف تحميل كلي؛ يسجّل مرشّحات حقول بحثية فقط.

## 4) الحالة الحالية للبذور
الثلاثة `hasSeeds=false` → التشغيل الحي يُبلّغ `SEEDS_REQUIRED` ولا يلتقط شيئًا (سلوك مقصود).

## 5) الاختبارات والحراسة
- 14 اختبار offline لـ Batch 1 (سجل + اكتشاف) — أخضر.
- الحارس K: يمنع تخمين URLs، يثبت host/family bounded، research-only، لا Dev DB/bypass.
- إجمالي اختبارات GMC: **83/83 أخضر**.

## 6) الخطوة التالية (تُفتح بوصول البذور)
ملء `exactProductUrls`/`categorySeeds` بروابط رسمية → `--live` → اعتمادات بحثية لكل موديل → Dataset تحت `data/mobile-catalog-research/batch-01/gmc2a-galaxy-a-current/<key>/` (غير متتبَّع) → تقرير لكل موديل → التحقق من ثبات Dev DB → commit ثانٍ للاستخراج الحي.
