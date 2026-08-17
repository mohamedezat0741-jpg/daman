-- V8.7 Mobile Knowledge — Source Acquisition Supplier Onboarding (MKI-11A). SCHEMA ONLY.
-- Persists supplier source PROFILES and reusable field-MAPPING TEMPLATES for the Source Acquisition pipeline
-- (MKI-10B). These store ONLY source-onboarding metadata: who the supplier is, and how their file columns map to
-- SAFE canonical accessory-intelligence fields. They store NO money/stock/price/POS/inventory/business data.
-- supplier_sku is an external reference only and is NEVER a product id. Persistence of actual facts still flows
-- through the approve-gated MKI-9D importer; these tables never approve compatibility and never touch products/
-- stock/price/sales/cashbox/ledger/WhatsApp. This migration is schema only (CREATE TABLE / CREATE INDEX).

-- 1) Supplier source profiles (identity + trust kind only — no financial or balance fields).
CREATE TABLE IF NOT EXISTS mobile_knowledge_source_suppliers (
  id TEXT PRIMARY KEY,
  supplier_name TEXT NOT NULL,
  supplier_code TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('official','supplier','technician','imported_csv','imported_json','saved_html','user_verified','other')),
  default_locale TEXT NULL,
  notes TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mkss_code_unique ON mobile_knowledge_source_suppliers(supplier_code) WHERE supplier_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mkss_active ON mobile_knowledge_source_suppliers(is_active);
CREATE INDEX IF NOT EXISTS idx_mkss_kind ON mobile_knowledge_source_suppliers(source_kind);

-- 2) Reusable field-mapping templates per supplier. mapping_json maps supplier headers -> SAFE canonical fields.
--    route_type is limited to non-business routes; 'reject' is not a persistable template route. No product/stock/
--    price/POS route exists. mapping_json content is validated at the service layer to forbid business targets.
CREATE TABLE IF NOT EXISTS mobile_knowledge_source_mapping_templates (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NULL,
  template_name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('csv','json','xlsx','txt','saved_html')),
  route_type TEXT NOT NULL CHECK (route_type IN ('accessory_facts','mobile_profile_facts','compatibility_studio_review','needs_review_only')),
  mapping_json TEXT NOT NULL,
  safety_rules_json TEXT NULL,
  sample_headers_json TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_by TEXT NULL,
  updated_by TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (supplier_id) REFERENCES mobile_knowledge_source_suppliers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mksmt_supplier ON mobile_knowledge_source_mapping_templates(supplier_id);
CREATE INDEX IF NOT EXISTS idx_mksmt_active ON mobile_knowledge_source_mapping_templates(is_active);
CREATE INDEX IF NOT EXISTS idx_mksmt_route ON mobile_knowledge_source_mapping_templates(route_type);
CREATE INDEX IF NOT EXISTS idx_mksmt_type ON mobile_knowledge_source_mapping_templates(source_type);

-- 3) Audit trail for template lifecycle + use.
CREATE TABLE IF NOT EXISTS mobile_knowledge_source_template_audit (
  id TEXT PRIMARY KEY,
  template_id TEXT NULL,
  action TEXT NOT NULL CHECK (action IN ('created','updated','deactivated','used')),
  actor_id TEXT NULL,
  details_json TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (template_id) REFERENCES mobile_knowledge_source_mapping_templates(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mksta_template ON mobile_knowledge_source_template_audit(template_id);
CREATE INDEX IF NOT EXISTS idx_mksta_action ON mobile_knowledge_source_template_audit(action);
CREATE INDEX IF NOT EXISTS idx_mksta_created ON mobile_knowledge_source_template_audit(created_at);
