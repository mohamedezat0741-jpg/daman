# GMC-2A-R2 — ملخص الدُفعة (Batch 1 Live Official Extraction)

> استخراج حي محكوم من البذور الرسمية المقفولة فقط. **لا Dev DB / Products / Claims / Provenance / Embeddings / Migration.** جميع القيم `production_db_approved=false` بانتظار موافقة بشرية.

## النطاق والميزانية
- 3 موديلات (A56/A36/A16 5G) · بذرتان مقفولتان/موديل (product + support) · **6 تحميلات من 12** · depth 1 · retry 1 · concurrency 1 · same-host samsung.com فقط.
- لا CLI/env/renderer URL · لا بحث · لا T1/T2 · لا موديلات إضافية · لا login/CAPTCHA/بروكسي/سلة.

## النتائج لكل جهاز
| الجهاز | base code | region | حقول | evidence | missing | conflicts | review | الجاهزية |
|---|---|---|---|---|---|---|---|---|
| Galaxy A56 5G | SM-A566B | Egypt | 21 | 21 | 2 | 0 | 4 | verified_ready_for_human_review |
| Galaxy A36 5G | SM-A366B | Egypt | 21 | 21 | 2 | 0 | 4 | verified_ready_for_human_review |
| Galaxy A16 5G | SM-A166E | Levant | 24 | 24 | 2 | 0 | 5 | verified_ready_for_human_review |

**الإجمالي:** 3 أجهزة · 3 variants · 66 evidence rows · 0 conflicts · 6 missing (chipset + charging لكل جهاز) · 13 review queue.

## اتفاقات وفروق رسمية
- **agreement:** الثلاثة يتّفقون على 5000 mAh (بطارية)، Super AMOLED، USB Type-C (usb_c)، USB 2.0، 1080×2340 FHD+.
- **regional/sku difference:** A56 (256GB, 120Hz, BT 5.3) مقابل A36 (128GB variant, BT 5.4) مقابل A16 (90Hz, front 13MP, FHD video) — فروق **موديل**، ليست تعارضات.
- **conflicts:** لا شيء (0).

## الحقول الحرجة المفقودة (بصدق)
- `chipset`: A56 = official_marketing_candidate · A36/A16 = missing (لا اسم معالج موسوم؛ لا misattribution من ترددات CPU).
- `device_maximum_charging_wattage`: missing للثلاثة (لا قدرة شحن مؤهَّلة بالجهاز؛ لا `min_wattage`).

## الحوكمة المُثبَتة
- **الأبعاد:** مُسنَدة بالمقدار (height>width>thickness) — عالجت انعكاس ترتيب القيمة في صفحة مصر العربية دون misattribution.
- **البطارية/الوزن:** الوحدة من Field Label الرسمي (عربي/إنجليزي) حتميًا؛ صف "Up to 15" في A16 مُيِّز ambiguous لا مُختلق.
- **الأدلة:** كل قيمة لها evidence row كامل (hashes + quote + DOM location + region + identity/unit/semantic match).

## التحقق
- اختبارات GMC: **131/131 أخضر** · build:server + build:ui + build:electron ✅
- **DEV_DB_ZERO_WRITES_CONFIRMED** (تُعرض في التقرير النهائي).

## المطلوب من المراجع البشري
اعتماد battery_mah + weight_g (unit-from-label) لكل جهاز، حسم صف A16 "Up to 15"، وقرار chipset لـ A56 — قبل أي إدخال إلى DAMAN POS.

## نطاق Batch 2 المقترح
موديلات Galaxy A إضافية (A26/A06 5G) أو أجيال سابقة (A35/A25/A15)، بنفس مسار R1 (حل بذور) ثم R2 (استخراج) — بعد اعتماد Batch 1.
