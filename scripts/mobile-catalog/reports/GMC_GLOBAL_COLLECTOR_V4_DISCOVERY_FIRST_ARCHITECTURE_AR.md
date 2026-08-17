# GMC — Global Collector V4: معمارية الاكتشاف أولًا

الحالة: **إطار + تشغيل حقيقي محدود — لا Import، لا كتابة Dev DB. مرشّحات بحثية فقط.**

## التحوّل الجوهري
من **seed-row-first** (التكرار على صفوف Master) إلى **official-discovery-first**: الموقع الرسمي هو **سلطة الاكتشاف**؛ ملف Master مجرّد **بذرة تغطية + مصدر مصالحة**، وليس دليلًا على أن الجهاز حالي أو موجود رسميًا.

## المساران
1. **CURRENT_OFFICIAL_CATALOG** — يُكتشَف من قوائم السلاسل الرسمية.
2. **HISTORICAL_OFFICIAL_EVIDENCE** — لأجهزة Master غير الموجودة في الكتالوج الحي.

## Lane 1 — الاكتشاف والتجميع القانوني
`discover_current_catalog`: يتصفّح قائمة السلسلة الرسمية، ويستخرج لكل PDP: الاسم التجاري، السلسلة، PDP URL، SKU، modelCode، الإقليم، اللون، سعة التخزين، دليل القائمة + هاشه، والطابع الزمني. حالات: `CURRENT_OFFICIAL_MODEL` / `CURRENT_OFFICIAL_VARIANT` / `CURRENT_FAMILY_LISTING_ONLY` / `CURRENT_IDENTITY_AMBIGUOUS` / `CURRENT_SOURCE_BLOCKED`. فقط أول اثنين يتقدّمان لجمع الصور.

**التجميع القانوني (evidence-based)**: عدة ألوان/سعات SKU تُجمَع في **جهاز قانوني واحد** مع حفظ الـSKU variants منفصلة. المفتاح = modelCode stem + الهوية التجارية المُطبَّعة (الأرقام + العلامات + الشبكة). **لا يُدمَج**: 4G≠5G، FE≠أساسي، Plus≠Ultra≠أساسي، أجيال Fold مختلفة. (مثبَت بالاختبار: A26 5G بثلاثة SKU → جهاز واحد؛ A15 4G/5G منفصلان؛ S24/S24 FE/Plus/Ultra منفصلة؛ Fold6/Fold5 منفصلان.)

## Lane 2 — الأدلة التاريخية الرسمية
صفوف Master غير المكتشَفة تُصنَّف (PDP/دعم/دليل/إقليمي/هوية-فقط/صورة-مفقودة/غير-موجود/مراجعة). مصادر رسمية فقط (لا متاجر/مراجعات/أسواق/قواعد معجبين/مصغّرات بحث). جهاز تاريخي يُقبَل كسجل هوية/مواصفات **بلا صورة**، ولا يُعتبر image-complete إلا بصورة رسمية دقيقة الربط.

## مصالحة Master
لكل صف: current_exact / historical / family-only / ambiguous / not_found / future-unverified / duplicate_seed / incorrect_variant / regional_only، مع توصية review (KEEP_CURRENT / KEEP_HISTORICAL / CORRECT_NAME / MERGE_DUPLICATE / REGION / UNVERIFIED). لا حذف/تعديل صامت للبذرة، ولا اعتماد بشري آلي.

## الحوكمة
كل السجلات مرشّحات بحثية؛ `human_*`/`production_db_approved=false` دائمًا. لا Dev DB. المخرجات gitignored تحت `data/…/global-collector-v4/`.
