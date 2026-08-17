# GMC — Samsung Galaxy A Complete Wave (تقرير نهائي موحد)

> Wave واحدة موسعة: تدقيق → حل بذور → تحقق هوية → استخراج حي → أدلة → اعتماد بحثي آمن تلقائي → تحقق → اختبارات/builds → commit واحد.
> **سجل بحثي فقط** · `production_db_approved=false` · لا Dev DB/Products/Compatibility/Claims/Provenance/Embeddings/Migration/IPC/UI.

## 1) الحالة
- **Base HEAD:** `8a9cae6d` → سيُحدَّث بعد commit الـWave.
- **الحالة:** `SAMSUNG_GALAXY_A_WAVE_PARTIAL_WITH_BLOCKED_MODELS`.

## 2) الأجهزة المكتملة (11) — verified_ready_for_human_review
A56 5G · A55 5G · A36 5G · A35 5G · A26 5G · A25 5G · A16 5G · **A15 5G** · A06 5G · A05s · A05.
- **253 spec** · **253 evidence** · **200 اعتماد بحثي تلقائي آمن** · **83 review-only** · **0 conflicts** · **22 camera ambiguous**.

## 3) قرار هوية A15 (جولة مغلقة داخل الـWave)
- **A15 5G = عائلة SM-A156** (الاسم يذكر 5G) — أُثبِتت رسميًا (product+support، Levant) → **استُخرِج**: SM-A156E، 24 spec، 19 اعتماد.
- **A15 4G = عائلة SM-A155** (بلا 5G) — جهاز منفصل، **مستبعَد** من خط A15 5G.
- **إثبات:** `separationProven=true` · **صفر SM-A155** في أي spec/evidence/URL للـWave.

## 4) الأجهزة المحجوبة/المؤجَّلة (5)
| الموديل | السبب |
|---|---|
| Galaxy A54 5G | product page (Levant) يُحوّل إلى all-smartphones — صفحة المتغيّر المُختبَر متوقفة |
| Galaxy A34 5G | نفس السبب (redirect عام) |
| Galaxy A24 | نفس السبب (redirect عام) |
| Galaxy A14 5G | لا صفحة منتج حية في Egypt/Levant (US/Gulf-business فقط) — مؤجَّل لحل منطقة متسق |
| Galaxy A14 4G | support-only في Levant — لا صفحة منتج مؤكدة في مناطق الأولوية |

## 5) الاعتماد الآمن التلقائي
17 حقلًا آمنًا فقط اعتُمِد تلقائيًا (battery_mah/weight_g/connector/usb/display×4/storage/ram/dims×3/front_camera/bluetooth/nfc/os) بشرط: T0 · هوية دقيقة · ربط حتمي أو enum · evidence لكل spec · لا conflict · لا ambiguous · hashes مقفولة · `production_db_approved=false`.
**لم يُعتمَد تلقائيًا:** chipset · charging wattage · camera arrays · runtime "Up to N" · body material · update policy — كلها review-only (صفر منها في الاعتمادات).

## 6) الميزانية والمناطق
- **24 تحميل من 40** · depth 1 · retry 1 · concurrency 1 · Samsung-only · لا crawl.
- المناطق: Egypt (A56/A36/A26) · Levant (البقية) — لا خلط منطقتين في variant واحد.

## 7) التحقق
- اختبارات GMC: **327/327 أخضر** (parameterized matrix، لا اختبار لكل موديل).
- build:server + build:ui + build:electron ✅ · **DEV_DB_ZERO_WRITES_CONFIRMED**.

## 8) ما تبقى لإكمال Global Mobile Catalog
- حل بذور منطقة-متسقة لـ A54/A34/A24 (متغيّرات حية بديلة) وA14 5G/4G.
- جولات لعلامات أخرى (Galaxy S/M/F/Z) وموردين آخرين — **لم تبدأ** (خارج نطاق هذه الـWave).
