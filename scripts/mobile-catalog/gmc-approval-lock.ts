// GMC — approval / evidence-lock integrity (PURE). Never trusts approvalCount == lockCount. Every approval must match
// EXACTLY ONE lock on (approvalId, deviceId, fieldKey, evidenceHash) AND an evidence row on (deviceId, fieldKey) whose
// evidenceHash + fieldValueHash equal the approval's — with no orphan lock, no approval without a lock, no duplicate
// approval, and production_db_approved=false. Any failure => BLOCKED_APPROVAL_LOCK_INTEGRITY.

export interface ApprovalRow { approvalId: string; deviceId: string; fieldKey: string; evidenceHash: string; fieldValueHash: string; productionDbApproved: string }
export interface LockRow { approvalId: string; deviceId: string; fieldKey: string; evidenceHash: string }
export interface EvidenceRow { evidenceId: string; deviceId: string; fieldKey: string; evidenceHash: string; fieldValueHash: string }

export interface IntegrityResult { ok: boolean; violations: Array<{ approvalId: string; deviceId: string; fieldKey: string; reason: string }>; matched: number }

export function checkApprovalLockIntegrity(approvals: readonly ApprovalRow[], locks: readonly LockRow[], evidence: readonly EvidenceRow[]): IntegrityResult {
  const violations: IntegrityResult['violations'] = [];
  const seenApproval = new Set<string>();
  const lockByApproval = new Map<string, LockRow[]>();
  for (const l of locks) { const arr = lockByApproval.get(l.approvalId) ?? []; arr.push(l); lockByApproval.set(l.approvalId, arr); }
  const evByKey = new Map<string, EvidenceRow[]>();
  for (const e of evidence) { const k = e.deviceId + '|' + e.fieldKey; const arr = evByKey.get(k) ?? []; arr.push(e); evByKey.set(k, arr); }
  const usedLocks = new Set<string>();
  let matched = 0;

  for (const a of approvals) {
    const v = (reason: string) => violations.push({ approvalId: a.approvalId, deviceId: a.deviceId, fieldKey: a.fieldKey, reason });
    if (seenApproval.has(a.approvalId)) { v('duplicate_approval'); continue; }
    seenApproval.add(a.approvalId);
    if (String(a.productionDbApproved).toLowerCase() !== 'false') v('production_db_approved_not_false');
    const locksFor = lockByApproval.get(a.approvalId) ?? [];
    const exact = locksFor.filter((l) => l.deviceId === a.deviceId && l.fieldKey === a.fieldKey && l.evidenceHash === a.evidenceHash);
    if (exact.length === 0) { v('approval_without_matching_lock'); }
    else if (exact.length > 1) { v('multiple_locks_for_approval'); }
    else usedLocks.add(a.approvalId);
    const evs = evByKey.get(a.deviceId + '|' + a.fieldKey) ?? [];
    const evMatch = evs.find((e) => e.evidenceHash === a.evidenceHash && e.fieldValueHash === a.fieldValueHash);
    if (!evMatch) { if (!evs.length) v('no_evidence_row'); else if (!evs.some((e) => e.evidenceHash === a.evidenceHash)) v('evidence_hash_mismatch'); else v('field_value_hash_mismatch'); }
    if (exact.length === 1 && evMatch) matched++;
  }
  // orphan locks: a lock whose approvalId is not a known approval
  const approvalIds = new Set(approvals.map((a) => a.approvalId));
  for (const l of locks) if (!approvalIds.has(l.approvalId)) violations.push({ approvalId: l.approvalId, deviceId: l.deviceId, fieldKey: l.fieldKey, reason: 'orphan_lock' });
  void usedLocks;
  return { ok: violations.length === 0, violations, matched };
}
