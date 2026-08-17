# GMC — سامسونج V1: تدقيق هوية الهدف (Target Identity Audit)

تدقيق من الـschema والكود الحقيقيين (قراءة فقط).

## 1. سلسلة المفاتيح الأجنبية (Foreign Keys)
```
device_brands (id UUID)
   └─ device_families (id UUID, brand_id → device_brands.id)
        └─ device_models (id UUID, brand_id → device_brands.id, family_id → device_families.id)
             └─ mobile_device_profiles (id UUID, device_model_id → device_models.id, ON DELETE CASCADE)
```
- `mobile_device_profiles.device_model_id` **مفتاح أجنبي إلزامي** إلى `device_models(id)`.
- فهرس **فريد** `idx_mobile_device_profiles_model_unique` على `device_model_id` ⇒ علاقة **1:1** بين الموديل والملف.

## 2. تعريف الجدول الأب
- الجدول الأب لـ`device_model_id` هو **`device_models`** (وليس `products`). إنشاء موديل جهاز = كيان **كتالوج مستقل**، ليس إنشاء منتج/مخزون/سعر.
- خدمة الإنشاء الحالية: `device-intelligence.service.ts` (`createBrand`/`createFamily`/`createModel`) والمستودع المحوكَم `mobile-knowledge.repository.ts` (`findOrCreateBrand/Family/Model` + `persistDevice`).

## 3. نوع المعرّف
- **كل المعرّفات UUID** (`crypto.randomUUID()`)، لا نص حر.
- لذلك **`samsung-sm-a566b` غير صالح** كـ`device_model_id`. يجب حل الهوية القانونية (canonical) من الجدول الأب، لا إدخال slug.

## 4. قيود التفرّد (Unique Constraints)
- `device_brands(normalized_name)` فريد.
- `device_families(brand_id, normalized_name)` فريد.
- `device_models(brand_id, normalized_name)` فريد ⇒ **المطابقة القانونية حتمية** على (العلامة + الاسم المُطبَّع).
- `mobile_device_profiles(device_model_id)` فريد.

## 5. الوضع الحالي للسجلات
- العلامات: 6 (**Samsung موجودة** `eb6187c1…`).
- العائلات: 7 (**Galaxy A موجودة فقط**؛ لا S/M/F/Z).
- الموديلات: 15، منها 5 سامسونج: **Galaxy A15، A15 5G، A25 5G، A35 5G، A55 5G**.
- الملفات: 15 (كل موديل له ملف — 1:1).

## 6. صلاحيات/تدقيق الإنشاء
- الكتابة المحكومة تتطلب `actorUserId` + `approve=true` + معاملة واحدة، وتُسجَّل في `mk_knowledge_audit_events` (INSERT-only، `entity_kind='platform'`).

## 7. الخلاصة الحاسمة
منهج الـslug السابق كان خاطئًا. الحل القانوني الصحيح للـ17 (قراءة فقط):
- **4 MATCH_EXISTING_DEVICE_MODEL** ولها ملفات قائمة ⇒ **update_profile** (A55 5G، A35 5G، A25 5G، A15 5G).
- **13 CREATE_DEVICE_MODEL_REQUIRED** ⇒ إنشاء موديل + إدراج ملف (منها 3 تحتاج إنشاء عائلة: Galaxy S / M / F).
- 0 AMBIGUOUS، 0 BLOCKED_IDENTITY_COLLISION.
