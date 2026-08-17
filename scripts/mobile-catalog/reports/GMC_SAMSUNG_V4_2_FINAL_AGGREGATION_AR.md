# GMC — V4.2: التجميع النهائي (Samsung)

الحالة: **كل السلاسل لها Source Status نهائي (OK)؛ التجميع والمصالحة مكتملان؛ بوابة الصور < 90% (فجوات موثَّقة).**

## التجميع (بلا إعادة تنزيل)
دُمجت A/S/Z/M/F مع dedupe حسب canonical identity key / SKU / PDP URL / image SHA. نتائج Galaxy A محفوظة (نُسخت، بلا إعادة تنزيل).

| المقياس | القيمة |
|---|---|
| canonical (سلاسل OK) | **20** |
| SKU variants | 14 |
| هوية دقيقة مؤكَّدة | 12 |
| Primary packshot دقيق | **10** |
| النسبة | **50%** |
| بوابة ≥90% | **لم تُجتَز** |
| تكرار صور عبر السلاسل | 0 |
| hash محفوظ = Evidence | 10/10 |
| single primary لكل canonical | نعم |

## لكل سلسلة
A: OK, 9 canon, 8 packshot · S: OK, 5, 0 · Z: OK, 7, 2 · M: OK, 1, 0 · F: OK, 1, 0.

## الأجهزة بلا Primary (بالأسماء والسبب)
- **Galaxy A17 5G**: المعرض الرسمي feature فقط.
- **Galaxy S25/S25 Ultra/S26/S26 Ultra + S25 FE**: قائمة galaxy-s تعرض feature؛ التقاط gallery الخاص بالـPDP المخصّص لا يظهر headless.
- **Galaxy Z (المخصّصة Fold6/Flip6/…)**: نفس فجوة PDP المخصّص.
- **Galaxy M/F**: تغطية رسمية محدودة في eg/levant.
**لم تُقبَل أي صورة feature/خاطئة لرفع النسبة.**

## الآلية مثبَتة
حيثما يعرض المصدر gallery لموديل بـSKU-url: يُجمَع بنجاح (Galaxy A 8/9، Z Fold5/Flip5 2/2؛ صور P6PIM رسمية، EXACT_SKU، محقَّقة). الفجوة في: سلاسل قوائمها feature-only، وPDP المخصّص (التقاط gallery). كلاهما تحسين لاحق، لا تلفيق.

الحالة النهائية: **SAMSUNG_CURRENT_OFFICIAL_CATALOG_COLLECTED_WITH_DOCUMENTED_IMAGE_GAPS**.
