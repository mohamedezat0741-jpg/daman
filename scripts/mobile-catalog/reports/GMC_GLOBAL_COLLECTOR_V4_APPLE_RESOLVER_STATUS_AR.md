# GMC — Global Collector V4: حالة محلّل Apple

الحالة: **بحث مستمر — لا صور Apple دقيقة مجموعة headless بعد. لا تلفيق.**

## القاعدة
لا تُقبَل أصول overview/Compare/عائلية/مشتركة/feature/lifestyle/camera. الهوية تُؤكَّد فقط عبر صفحة خاصة بالموديل (canonical/og:url يربط الموديل بدقة).

## أنواع الربط الجديدة (Apple)
`EXACT_APPLE_PART_NUMBER` · `EXACT_APPLE_PRODUCT_CONFIG` · `EXACT_APPLE_MEDIA_MANIFEST` — كلٌّ يتطلّب سلسلة provenance رسمية خاصة بالصفحة على مضيف Apple رسمي. `apple_media_binding` يرفض غير الرسمي وoverview/compare، ويقبل فقط عند وجود part number/config/manifest دقيق. **لم يُضعَّف** `EXACT_CONFIRMED_PDP_ASSET`.

## الوضع المُشرَف
`USER_SUPERVISED_APPLE_STORE`: متصفح رسمي headed، يتفاعل الإنسان مع اختيار المنتج طبيعيًا، والـCollector يلتقط الطلبات الرسمية بعدها فقط. **لا CAPTCHA bypass، لا stealth، لا proxy rotation، لا شراء/سلة آلي.**

## النتيجة الحقيقية (proof-10)
0/10 صور دقيقة headless. Apple دمجت الصفحات وتُحمِّل الوسائط عبر تدفّق الشراء (store.storeimages) خارج التقاط الشبكة headless. الهوية تُؤكَّد لعدة موديلات (canonical) لكن التقاط الأصل الدقيق يتطلّب تفاعل JS أعمق / manifest رسمي / الوضع المُشرَف. **يُبلَّغ منفصلًا: Apple غير محلول headless.**
