# GMC — Global Collector V4: الأدلة التاريخية الرسمية (Lane 2)

الحالة: **تدقيق تصنيف — لا صور مُلفَّقة، لا Dev DB.**

## المبدأ
أجهزة Master غير الموجودة في الكتالوج الحي تُصنَّف عبر مصادر **رسمية فقط**:
PDP قديم لا يزال متاحًا · صفحات دعم رسمية · أدلة/PDF مواصفات رسمية · مواقع Samsung الإقليمية · CDN صور Samsung عند ربط SKU/model دقيق.
**ممنوع**: متاجر، مواقع مراجعات، أسواق، قواعد معجبين، مصغّرات نتائج البحث.

## الحالات
`HISTORICAL_OFFICIAL_PDP_FOUND` · `HISTORICAL_SUPPORT_PAGE_FOUND` · `HISTORICAL_MANUAL_FOUND` · `HISTORICAL_REGIONAL_PAGE_FOUND` · `HISTORICAL_IDENTITY_ONLY` · `HISTORICAL_OFFICIAL_IMAGE_MISSING` · `HISTORICAL_NOT_FOUND_OFFICIALLY` · `HISTORICAL_REVIEW_REQUIRED`.

## قاعدة الصورة
جهاز تاريخي يُقبَل كسجل **هوية/مواصفات بلا صورة**. لا يُعلَّم image-complete إلا بصورة رسمية دقيقة الربط (`historical_image_complete` يتطلب مضيفًا رسميًا + ربط SKU/modelCode/variant). مثبَت بالاختبار: صورة غير رسمية أو غائبة ⇒ ليست complete؛ صورة P6PIM دقيقة ⇒ complete.

## نتيجة التشغيل الحالي
صفوف Samsung في Master غير المطابِقة للكتالوج الحالي: **119** صُنِّفت `HISTORICAL_IDENTITY_ONLY` (سجلات هوية بحثية بلا صورة حية)، بلا تلفيق. لا بوابة نسبة مئوية للتغطية التاريخية — تُبلَّغ بصدق. (البحث التاريخي العميق per-device عبر صفحات الدعم/الأدلة إطارٌ جاهز؛ لم يُشغَّل حيًّا لكل جهاز ضمن حدود الوقت.)
