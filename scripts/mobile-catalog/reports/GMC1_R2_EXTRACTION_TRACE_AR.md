# GMC1-R2 — أثر الاستخراج الرسمي المُصيَّر (A55/A54)

**المُصيِّر:** Chromium محلي عبر Puppeteer (default context) · allowlist=`samsung.com` · بذور مغلقة (لا CLI/discovery/بحث) · بلا login/CAPTCHA/proxy/cart/form.

## البذور والنتائج (4 تحميلات فعلية)
| الجهاز | الدور | HTTP | specNodes | JSON-LD | أزواج | نتيجة |
|---|---|---|---|---|---|---|
| A55 | product | 200 | 296 | 4 | **72** | **25 مواصفة + دليل** |
| A55 | support | 200 | 0 | 2 | 0 | هوية (SM-A556E) |
| A54 | buy | 200 | 3 | 1 | 2 | هوية/SKU |
| A54 | support | 200 | 0 | 2 | 0 | هوية (SM-A546E) |

## مواصفات A55 المُستخرَجة (رسمية، بدليل) — أمثلة
6.6" (من "168.3mm (6.6\")" — لم يُؤخَذ 168.3) · Super AMOLED · 1080×2340 FHD+ · 120Hz · 256GB · 8GB RAM · MicroSD حتى 1TB · USB Type-C (usb_c) · USB 2.0 · Bluetooth v5.3 · NFC نعم · Dual-SIM + eSIM · Android · الأبعاد 161.1×77.4×8.2mm (مُقسَّمة) · الكاميرا الأمامية 32MP · فيديو UHD 4K@30.

## حوكمة الشحن
"25W sold separately" → **charger accessory، ليست حقيقة جهاز** (productionEligible=false). لم يظهر رقم شحن أقصى للجهاز مُوسَّم بوضوح → مراجعة. **بلا min_wattage.**

## طابور المراجعة (لا اختلاق)
- `weight_g=213`: الوحدة في التسمية "(g)" لا في القيمة → قيمة خام محفوظة، تطبيع مؤجَّل للمراجعة.
- `battery_mah`: "Up to 25" (شحن لا سعة) و"5000" (الوحدة في التسمية) → مراجعة، بلا فرض.
- `chipset`: اسم المعالج (Exynos) غير مُوسَّم في جدول Samsung الرسمي ("Processor"=سرعات) → **لم يُنسَب** (مصحَّح في الكود).

## النتيجة
`pilotStatus = verified_ready_for_human_review`. A55: مواصفات رسمية غنية بدليل. A54: هوية فقط (صفحة مواصفاته لم تكن ضمن البذور). **4 تحميلات · 0 اختلاق · 0 كتابة Dev DB.**
