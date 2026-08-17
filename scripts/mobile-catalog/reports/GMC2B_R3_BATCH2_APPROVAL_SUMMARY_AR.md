# GMC-2B-R3 — ملخص اعتماد Batch 2 + جاهزية Batch 3

> قفل الموافقة البشرية داخل السجل البحثي فقط. `production_db_approved=false` · لا Dev DB/Products/Claims/Provenance/Embeddings/Migration/Network.

## 1) نتيجة الاعتماد
| الجهاز | base code | region | معتمد | evidence-lock | تكرار البطارية | الحالة النهائية |
|---|---|---|---|---|---|---|
| Galaxy A26 5G | SM-A266B | Egypt | 4 | 4 | none | ..._with_camera_review |
| Galaxy A06 5G | SM-A066E | Levant | 4 | 4 | complementary_official_evidence | ..._with_duplicate_evidence_resolution |

**الإجمالي:** 8 اعتماد · 8 evidence-lock · 1 قرار تكرار · 4 camera ambiguous · 4 review-only · 0 conflicts. batchId=`gmc2b_batch2`.

## 2) الحقول المعتمدة (لكل جهاز)
`battery_mah` (5000 mAh, field_label) · `weight_g` (200/191 g, field_label) · `connector_type` (usb_c) · `usb_standard` (usb_2_0) — كلها `human_approved_verified_official`، hashes مقفولة، approvalId حتمي.

## 3) قرار تكرار A06 (canonical = 1)
صفّا البطارية (5000) → `complementary_official_evidence` → **حقيقة واحدة** battery_mah=5000 mAh؛ السلالتان محفوظتان؛ لا conflict ولا حذف ولا Last-Write-Wins. (لو اختلفت القيم/المعنى → `conflicting_evidence`/`duplicate_review_required`، لا دمج تلقائي.)

## 4) الحوكمة المحفوظة
- **الكاميرا:** مصفوفات A26 (50+8+2) وA06 (50+2) **لم تُوزَّع** على عدسات → ambiguous_camera_array (productionEligible=false). لا تدخل rear_camera_main/ultrawide/macro/depth/telephoto.
- **chipset:** review-only/missing (لا تردد CPU، لا T1، لا inference). **charging:** missing؛ لا `min_wattage`.
- **integrity revalidation:** أي انحراف (value/unit/evidence/source/identity/**a06_4g_contamination**) → `stale_human_approval`.

## 5) جاهزية Batch 3 (Audit فقط — بلا شبكة/بذور/أكواد)
| موديل | جيل | tier | صفحة متوقعة | خطر هوية 4G/5G | تداخل | غموض كاميرا | غموض شحن | غموض chipset | عبء المراجعة |
|---|---|---|---|---|---|---|---|---|---|
| Galaxy A35 5G | سابق | upper_mid | high | low | high | high | medium | high | medium |
| Galaxy A25 5G | سابق | mid | high | low | high | high | medium | high | medium |
| Galaxy A15 5G | سابق | entry | medium | **high** (A15 4G مقابل 5G) | high | medium | high | high | high |

## 6) التوصية والترتيب
**A35 5G → A25 5G → A15 5G** — جيل سابق مستقر، فئات متعددة، وA15 يعيد اختبار بوابة فصل 4G/5G (A35/A25 أولًا لأدنى خطر هوية، A15 أخيرًا لأعلى خطر). **القرار النهائي بشري بعد هذا التقرير.**

## القرار البشري المطلوب
اختيار نطاق Batch 3 (المقترح A35+A25+A15 5G أو غيره) لبدء GMC-2C-R1 (Seed Resolution). لا يبدأ أي اكتشاف حتى الاختيار.
