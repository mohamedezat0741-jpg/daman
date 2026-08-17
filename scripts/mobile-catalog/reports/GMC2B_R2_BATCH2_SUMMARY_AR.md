# GMC-2B-R2 — ملخص الدُفعة (Batch 2 Live Official Extraction)

> استخراج حي محكوم من البذور الرسمية المقفولة فقط (A26 5G + A06 5G). **لا Dev DB/Products/Claims/Provenance/Embeddings/Migration.** كل القيم `production_db_approved=false`.

## النطاق والميزانية
- 2 موديل · بذرتان مقفولتان/موديل · **4 تحميلات من 10** · depth 1 · retry 1 · concurrency 1 · same-host samsung.com فقط · لا login/CAPTCHA/بروكسي/سلة.

## النتائج لكل جهاز
| الجهاز | base code | region | net | حقول | evidence | missing | ambiguous | conflicts | الجاهزية |
|---|---|---|---|---|---|---|---|---|---|
| Galaxy A26 5G | SM-A266B | Egypt | 5G | 21 | 21 | 2 | 2 | 0 | verified_ready_for_human_review |
| Galaxy A06 5G | SM-A066E | Levant | 5G | 24 | 24 | 2 | 2 | 0 | verified_ready_for_human_review |

**الإجمالي:** 2 أجهزة · 2 variants · 45 evidence rows · 0 conflicts · 4 missing · 4 ambiguous · 15 review queue.

## إثبات فصل A06 4G (PHASE N)
- لا `SM-A065F` في أي URL/كود/spec/evidence/variant مستخدَم — تحقق شامل: **صفر تطابق `a065`**.
- كل صف هوية A06 network_generation = **5G** (عائلة `SM-A066`). لا `BLOCKED_GMC2B_R2_4G_CONTAMINATION`.

## اتفاقات وفروق رسمية
- **agreement:** الاثنان: 5000 mAh، Super AMOLED/عرض 6.7"، USB Type-C (usb_c)، USB 2.0، 1080×2340.
- **regional/sku difference:** A26 (120Hz، front 13MP، Egypt) مقابل A06 (90Hz، front 8MP، Levant) — فروق موديل/منطقة، ليست تعارضات.
- **conflicts:** 0.

## الحوكمة المُثبَتة
- **الأبعاد:** مُسنَدة بالمقدار (height>width>thickness).
- **البطارية:** typical من Field Label؛ فصل typical/rated؛ صف A06 غير المربوط مُيِّز ambiguous لا مُختلق.
- **الكاميرا:** المصفوفات متعددة العدسات **لم تُقسَّم** → ambiguous_camera_array (productionEligible=false).
- **الشحن/المعالج:** missing/review بلا `min_wattage` ولا misattribution من ترددات CPU.
- **الأدلة:** كل قيمة لها evidence row كامل (hashes + quote + DOM + region + identity/unit/semantic).

## التحقق
- اختبارات GMC: **217/217 أخضر** · build:server + build:ui + build:electron ✅
- **DEV_DB_ZERO_WRITES_CONFIRMED**.

## المطلوب من المراجع البشري
اعتماد battery_mah + weight_g (unit-from-label)، حسم صف A06 غير المربوط، ربط عدسات الكاميرا الخلفية، قرار chipset — قبل أي إدخال إلى DAMAN POS.

## نطاق Batch 3 المقترح
جيل A3x/A1x السابق (A35/A25/A15 5G) لإثبات ثبات القواعد عبر جيل أقدم، أو فئة أعلى (A55 مُغطّى) — بنفس مسار R1 (حل بذور) ثم R2 (استخراج)، بعد اعتماد Batch 2.
