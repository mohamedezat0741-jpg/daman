# GMC-2C-R2 — ملخص الدُفعة (Batch 3 Live Official Extraction)

> استخراج حي محكوم من البذور الرسمية المقفولة فقط (A35 5G + A25 5G). **لا Dev DB/Products/Claims/Provenance/Embeddings/Migration.** كل القيم `production_db_approved=false`. Galaxy A15 5G يظل **محجوبًا** ولم يُفتَح/يُستخرَج.

## النطاق والميزانية
- 2 موديل · بذرتان مقفولتان/موديل · **4 تحميلات من 10** · depth 1 · retry 1 · concurrency 1 · same-host samsung.com فقط · لا login/CAPTCHA/بروكسي/سلة.

## النتائج لكل جهاز
| الجهاز | base code | region | net | حقول | evidence | missing | ambiguous | conflicts | الجاهزية |
|---|---|---|---|---|---|---|---|---|---|
| Galaxy A35 5G | SM-A356E | Levant | 5G | 25 | 25 | 2 | 2 | 0 | verified_ready_for_human_review |
| Galaxy A25 5G | SM-A256E | Levant | 5G | 25 | 25 | 2 | 2 | 0 | verified_ready_for_human_review |

**الإجمالي:** 2 أجهزة · 2 variants · 50 evidence rows · 0 conflicts · 4 missing · 4 ambiguous · 16 review queue.

## إثبات عزل A15 (A15 Guard)
- الحارس `detectA15Contamination` يرفض فتح أي URL بهوية A15 (`a15_url_blocked`) ويحجب الاستخراج على أي هوية A15 (`BLOCKED_GMC2C_R2_A15_CONTAMINATION`).
- التشغيل: **صفر هوية A15** (اسم/SM-A155/SM-A156/slug) في أي URL/كود/spec/evidence — لا حجب حدث لأن البذور نظيفة أصلًا.

## اتفاقات وفروق رسمية
- **agreement:** الاثنان: 5000 mAh (typical)، Super AMOLED، USB Type-C (usb_c)، USB 2.0، 120Hz.
- **regional/model difference:** A35 (6.6"، 209g) مقابل A25 (6.5"، 197g) — فروق موديل، ليست تعارضات.
- **conflicts:** 0.

## الحوكمة المُثبَتة
- **الأبعاد:** مُسنَدة بالمقدار (height>width>thickness).
- **البطارية:** typical من Field Label؛ فصل typical/rated؛ صفوف "Up to N" (زمن تشغيل) مُيِّزت ambiguous لا مُختلقة.
- **الكاميرا:** المصفوفات متعددة العدسات **لم تُقسَّم** → ambiguous_camera_array.
- **الشحن/المعالج:** missing/review بلا `min_wattage` ولا misattribution من ترددات CPU.
- **الأدلة:** كل قيمة لها evidence row كامل (hashes + quote + DOM + region + identity/unit/semantic).

## التحقق
- اختبارات GMC: **308/308 أخضر** · build:server + build:ui + build:electron ✅
- **DEV_DB_ZERO_WRITES_CONFIRMED**.

## المطلوب من المراجع البشري
اعتماد battery_mah + weight_g (unit-from-label)، حسم صفوف البطارية "Up to N"، ربط عدسات الكاميرا الخلفية، قرار chipset — قبل أي إدخال إلى DAMAN POS.

## نطاق Batch التالي المقترح
- **جولة عزل هوية A15 المستقلة** (فصل SM-A156 5G عن SM-A155 4G) لفكّ حجب A15، أو
- توسيع الكتالوج لموديلات/علامات أخرى — بنفس مسار R1 (حل بذور) ثم R2 (استخراج).
