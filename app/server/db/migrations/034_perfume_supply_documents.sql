CREATE TABLE IF NOT EXISTS perfume_supply_documents (
  id TEXT PRIMARY KEY,
  supplier_name TEXT,
  purchase_date TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  posted_at TEXT
);

CREATE TABLE IF NOT EXISTS perfume_supply_document_lines (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  line_type TEXT NOT NULL CHECK(line_type IN ('raw_material','packaging')),
  existing_material_id TEXT,
  raw_name TEXT,
  material_type TEXT CHECK(material_type IN ('oil','alcohol','fixative','other')),
  internal_code TEXT,
  origin_country TEXT,
  batch_no TEXT,
  raw_cost_per_ml REAL,
  raw_quantity_ml REAL,
  raw_min_stock_ml REAL,
  size_id TEXT,
  component_type TEXT CHECK(component_type IN ('bottle','sprayer','cap','box','label')),
  packaging_unit_cost REAL,
  packaging_quantity_units REAL,
  make_default INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (document_id) REFERENCES perfume_supply_documents(id) ON DELETE CASCADE,
  FOREIGN KEY (existing_material_id) REFERENCES perfume_raw_materials_v2(id) ON DELETE SET NULL,
  FOREIGN KEY (size_id) REFERENCES perfume_sizes(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_perfume_supply_documents_status ON perfume_supply_documents(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_perfume_supply_document_lines_doc ON perfume_supply_document_lines(document_id, line_type);
