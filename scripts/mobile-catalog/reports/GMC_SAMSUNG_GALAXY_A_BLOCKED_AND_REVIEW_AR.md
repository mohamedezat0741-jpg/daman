# GMC — Samsung Galaxy A: المحجوب والمراجعة البشرية

> سجل بحثي · لا Dev DB. هذا التقرير يجمع ما يحتاج قرارًا بشريًا وما تعذّر جمعه.

## 1) الموديلات المحجوبة/المؤجَّلة (5)
| الموديل | العائلة | السبب | الإجراء المقترح |
|---|---|---|---|
| Galaxy A54 5G | SM-A546 | صفحة منتج Levant المُختبَرة تُحوّل إلى all-smartphones | تزويد متغيّر لون/سعة حي (مثل graphite/white 256GB) لإعادة الحل |
| Galaxy A34 5G | SM-A346 | redirect عام | متغيّر حي بديل |
| Galaxy A24 | SM-A245 | redirect عام | متغيّر حي بديل |
| Galaxy A14 5G | SM-A146 | لا صفحة منتج حية في Egypt/Levant (US/Gulf-business فقط) | جولة حل منطقة-متسقة (UAE product + UAE support) |
| Galaxy A14 4G | SM-A145 | support-only في Levant | تأكيد صفحة منتج رسمية قبل الاستخراج |

**ملاحظة:** لا يوجد أي حجب بسبب تعارض هوية أو تلوث A15 — الحجب كله بسبب توقّف صفحات المنتج أو غياب صفحة منطقة-متسقة.

## 2) حقول review-only (لا تُعتمَد تلقائيًا) — 83 عبر 11 جهازًا
تدخل جميعها المراجعة البشرية، لكل منها evidence:
- **chipset:** غير معنون رسميًا / معنون-لكن-يحتاج تأكيد بشري (لا يُعتمَد من تردد CPU/تسويق).
- **device_maximum_charging_wattage:** missing (لا `min_wattage`؛ أي W لشاحن = ملحق لا جهاز).
- **rear_camera_array:** 22 مصفوفة متعددة العدسات (مثل 50+8+5 MP) — `ambiguous_camera_array`، **لم تُوزَّع** على main/ultrawide/macro/depth/telephoto.
- **battery runtime "Up to N":** صفوف زمن التشغيل — `ambiguous_runtime_value`، لا تتحول لأي Fact.
- صفوف متفرقة بوحدة/دلالة غير حتمية.

## 3) القرارات البشرية المطلوبة
1. اعتماد review-only chipset لكل جهاز عند توفّر شاهد رسمي موسوم (وإلا يبقى missing).
2. ربط عدسات الكاميرا الخلفية يدويًا لكل جهاز (22 مصفوفة).
3. حسم صفوف البطارية "Up to N" (إسقاطها؛ ليست سعة).
4. تزويد بذور منتج حية لـ A54/A34/A24/A14 لإكمال التغطية.

## 4) ما هو **مُعتمَد بحثيًا** بالفعل (200)
17 حقلًا آمنًا لكل جهاز مكتمل (battery_mah, weight_g, connector_type, usb_standard, display×4, storage_gb, ram_gb, dims×3, front_camera_mp, bluetooth_version, nfc_supported, operating_system) — `human`-safe deterministic، evidence-locked، `production_db_approved=false`. لا شيء منها دخل DAMAN POS.
