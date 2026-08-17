# GMC — V4.1: استرداد Galaxy A17 5G

## المحاولة المحكومة
بحث داخل المصادر الرسمية فقط: PDP الدقيق لـSM-A176B، جميع SKU variants لنفس stem، P6PIM gallery manifest، حالة الصفحة، DOM المعرض، PDP إقليمي، صفحة دعم/منتج رسمية.

## النتيجة (بصدق)
أصول A17 5G الرسمية المُلتقَطة من نوع **feature** (رُفضت بحق كـfeature/lifestyle). SM-A176B مكتشَف بـ**SKU واحد فقط** (skus=1) ⇒ لا يوجد variant لون/سعة آخر لنفس stem لاستعارة packshot منه (منطق الاستعارة `recover_primary_from_variants` جاهز ومختبَر، لكن لا مصدر). لا توجد صورة packshot دقيقة في المعرض الرسمي بعد (موديل حديث جدًا).

## الحالة
`OFFICIAL_PRIMARY_PACKSHOT_MISSING`. **لم تُقبَل أي صورة feature كـPrimary.** عند توفّر معرض رسمي لـA176B لاحقًا (أو variant لون آخر)، الاسترداد التلقائي سيعمل مع provenance `SAME_CANONICAL_DIFFERENT_VARIANT` وحفظ image SKU الحقيقي (لا يُنسب لSKU آخر).
