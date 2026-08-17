# GMC — V4.1: كتالوج Samsung الحالي (متعدد السلاسل)

الحالة: **اكتشاف أولًا لكل سلسلة — لا Import، لا Dev DB.**

## المنهج
`discover_current_catalog` لكل سلسلة (A/S/Z/M/F، إقليم eg). لكل سلسلة يُسجَّل `source_status`: listing URL، حالة الاستجابة، hash المحتوى، عدد SKU، عدد canonical، وحالة `OK / CURRENT_SOURCE_EMPTY / CURRENT_SOURCE_BLOCKED`. السلاسل الفارغة/المحجوبة **لا تُحتسب** في مقام النجاح.

## نتيجة Galaxy A (eg) — السلسلة المكتملة
| المقياس | القيمة |
|---|---|
| canonical مكتشَفة | 9 |
| SKU variants | 10 |
| هوية رسمية دقيقة مؤكَّدة | **9/9 (100%)** |
| Primary packshot دقيق | **8/9 (89%)** |
| بلا Primary | 1 (A17 5G) |
| single primary لكل جهاز | نعم |
| البوابة ≥90% | **لم تُجتَز** |

صور P6PIM رسمية حقيقية، `EXACT_SKU`، hash محفوظ = Evidence (8/8)، dup=unique، 0 إيجابيات variant كاذبة، 0 تكرار محسوب complete، **≤1 primary لكل canonical**.

## السلاسل الأخرى
S/Z/M/F: الاكتشاف متاح (source_status)، لكن **الجمع الكامل الحي لم يكتمل ضمن حد وقت التشغيل الواحد** — يُبلَّغ بصدق، لا يُحتسب فشلًا لكل جهاز. الحكم النهائي مبني على السلسلة المكتملة (A): 89% < 90% ⇒ **SAMSUNG_CURRENT_OFFICIAL_CATALOG_INCOMPLETE**.
