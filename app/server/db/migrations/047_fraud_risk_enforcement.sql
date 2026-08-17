ALTER TABLE fraud_flags ADD COLUMN risk_score INTEGER NULL;
ALTER TABLE fraud_flags ADD COLUMN enforcement_action TEXT NULL CHECK (enforcement_action IS NULL OR enforcement_action IN ('allow', 'review', 'approval_required', 'block'));

UPDATE fraud_flags
SET risk_score = CASE severity WHEN 'critical' THEN 100 WHEN 'high' THEN 60 WHEN 'medium' THEN 30 ELSE 10 END
WHERE risk_score IS NULL;

UPDATE fraud_flags
SET enforcement_action = CASE
  WHEN risk_score >= 90 THEN 'block'
  WHEN risk_score >= 60 THEN 'approval_required'
  WHEN risk_score >= 30 THEN 'review'
  ELSE 'allow'
END
WHERE enforcement_action IS NULL;

CREATE INDEX IF NOT EXISTS idx_fraud_flags_risk_status
  ON fraud_flags(status, risk_score DESC, created_at DESC);
