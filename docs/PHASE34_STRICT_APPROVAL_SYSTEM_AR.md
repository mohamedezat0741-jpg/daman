# Phase 34 — Strict Approval System

تم تحويل Approval إلى مسار رقابي صارم:

- منع self-approval لطلبات Intelligence.
- منع self-approval لتسويات الماكينات اليدوية.
- اعتماد Intelligence لا ينفذ العملية مباشرة.
- Replay منفصل ومؤمن بقفل idempotency لمنع التشغيل المكرر.
- Replay يستخدم نفس reconciliationId الأصلي حتى لا تتولد عملية بديلة غير قابلة للتتبع.
- في حالة فشل Replay يتم فك القفل حتى يمكن معالجة السبب وإعادة التشغيل.

القاعدة الأساسية: creator لا يوافق على نفسه. أي override لاحق يجب أن يكون مسارًا مستقلًا بصلاحية وتدقيق واضحين.
