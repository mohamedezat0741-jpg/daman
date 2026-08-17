# GMC — Global Collector V2: التكرار المستمر واستئناف التشغيل

## 1. فهرس التكرار المستمر (Issue 4)
`load_persistent_image_index(out_dir)` يُعيد بناء الفهرس من كل الأدلة السابقة (`image_evidence.csv` + `device_records.jsonl`) قبل كل تشغيل:
- `sha256 → device` · `perceptual hash → device` · `source URL → device` · `SKU → image hash`.
يُكتشف التكرار: داخل التشغيل، **بين التشغيلات**، بعد `--resume`، بعد `--retry-failed`، وبين العلامات. صورة مقبولة سابقًا لجهاز مختلف ⇒ `DUPLICATE_IMAGE_REVIEW_REQUIRED`. إعادة الجهاز نفسه لصورته ليست تكرارًا.

## 2. مصالحة الاستئناف والتقارير (Issue 5)
كل نتيجة تُلحَق بـ`collection_attempts.jsonl` (append-only). `reconcile_all(out_dir)` يطوي التاريخ إلى **سجل حالي واحد لكل `catalog_row_id`** (أحدث محاولة تفوز) ويكتب:
`current_device_records.jsonl` · `current_image_evidence.csv` · `current_field_evidence.csv` · `reconciliation_report.json`.
- `--resume` لا يحذف نتائج سابقة.
- `--retry-failed` يغيّر الأجهزة المعاد تشغيلها فقط، بلا صفوف مكررة.
- Dashboard/Excel يعكسان **كل** الدفعة (من السجل المُصالَح)، لا جلسة اليوم فقط.

## 3. تخزين الصور (Issue 6)
لا امتداد `.img`. يُكتشف التنسيق الحقيقي من bytes: `original/<sha>.<ext>` + مشتقة `excel/<sha>.png`. WebP/AVIF: يُحتفظ بالأصل وتُنشأ PNG للتضمين مع `derived_from_sha256`. لا تحميل مزدوج (تُعاد bytes المُتحقَّقة). تحقق: hash الملف المحفوظ = Evidence، الأبعاد = Evidence، والصورة المضمَّنة هي المقبولة. أي فشل حفظ يمنع READY.

## 4. ربط جلسة التحميل (Issue 7)
التحميل عبر **سياق المتصفح نفسه** (Cookies/UA/Referer)، مع fallback لجلسة عادية. لا تُقبل bytes إلا إذا كان `content-type` صورة **و** فكّها Pillow؛ يُرفض جسم HTML/403 المتنكر كصورة.

## 5. أوضاع Xiaomi الآمنة (Issue 9)
`DIRECT_OFFICIAL` · `BROWSER_OFFICIAL` · `USER_SUPERVISED_BROWSER` · `BLOCKED_BY_OFFICIAL_SOURCE`. الوضع المُشرَف: متصفح headed ينتظر أطول ليتعامل الإنسان يدويًا مع أي Consent مسموح، والـCollector يقرأ الأصول فقط بعد الفتح الرسمي. **لا CAPTCHA bypass، لا proxy rotation، لا stealth.** إن ظل الحجب ⇒ `BLOCKED_BY_OFFICIAL_SOURCE` والمتابعة.

## 6. الاختبارات
تشمل: تكرار sha/pHash مستمر بين تشغيلات، الاستئناف يحفظ السابق، إعادة المحاولة تستبدل بلا تكرار، عدد Excel = السجل المُصالَح، كشف الامتداد الحقيقي، WebP أصل + PNG مشتقة، hash الملف = Evidence، تحميل بسياق المتصفح، رفض HTML كصورة، الوضع المُشرَف بلا bypass.
