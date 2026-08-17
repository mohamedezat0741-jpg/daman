# GMC-1 — Global Mobile Catalog (Research Workspace)

مساحة بحثية لبناء كتالوج عالمي محكوم للهواتف، **منفصلة تمامًا عن Dev DB**. لا تُدخَل أي بيانات هنا إلى قاعدة التشغيل
إلا عبر مسار المعرفة المحكوم (MKI-16A..P) بعد مراجعة بشرية واعتماد صريح.

## البنية

- `schema/` — تعريفات الأعمدة (7 ملفات CSV) + عيّنات توضيحية `*.example.csv` (ليست دليلًا، لا تُستورَد أبدًا).
- `reports/` — تقارير عربية (تُتابَع في Git).
- `batch-01/ sources/ evidence/ conflicts/ rejected/ checkpoints/` — مخرجات بحثية **غير متتبَّعة في Git** (`.gitignore`).

## الكود (متتبَّع)

- `scripts/mobile-catalog/gmc-schema.ts` — المخططات + سجل الحقول البحثي (8 مجموعات).
- `scripts/mobile-catalog/gmc-normalize.ts` — تطبيع القيم + تصنيف دلالة الشحن (نقي، حتمي).
- `scripts/mobile-catalog/gmc-validate.ts` — المدقّقات + هوية الجهاز + تصنيف التكرار.
- `scripts/mobile-catalog/gmc-collect.ts` — جامع بيانات المصدر (محدود، يحترم robots، **بيانات وصفية فقط، لا استخراج مواصفات**).
- `scripts/mobile-catalog/__tests__/` — اختبارات القبول + حارس الأمان.

## مساحة المخرجات (غير متتبَّعة)

مخرجات الجمع الفعلية (datasets، صفحات، أدلة، checkpoints) تُكتب محليًا إلى `data/mobile-catalog-research/`
وهي **غير متتبَّعة في Git** (شجرة `data/` كلها مُتجاهَلة). المتتبَّع فقط: الكود + `schema/` + `reports/` + هذا الـREADME.

## الحدود الصارمة

لا كتابة في Dev DB · لا Claims/Provenance · لا Embeddings · لا ترقية tier · لا اختلاق بيانات · لا نسخ محتوى محمي ·
احترام robots/rate-limits · min_wattage ليس حقلًا محكومًا.

## الحالة الحالية

انظر `reports/GMC1_IMPORT_READINESS_AR.md`. **لم تُجمَع قيم مواصفات محكومة** بعد: صفحات المصنّع الرسمية (T0) تُحمِّل
المواصفات عبر JavaScript (غائبة عن HTML الثابت)، وقواعد T1 المستقلة محمية بحقوق نشر، والاختلاق ممنوع. جُمعت فقط بيانات
وصفية حقيقية لمصادر T0 (URL/حالة/بصمة محتوى).
