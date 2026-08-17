-- V8.2 Hotfix: backfill legacy/current sales that were created by a user linked to staff
-- but missed sales.staff_id because checkout still used the user/session path.
UPDATE sales
SET staff_id = (
  SELECT st.id
  FROM staff st
  WHERE st.user_id = sales.user_id
    AND st.status = 'active'
  ORDER BY st.created_at DESC
  LIMIT 1
)
WHERE staff_id IS NULL
  AND EXISTS (
    SELECT 1 FROM staff st WHERE st.user_id = sales.user_id AND st.status = 'active'
  );

UPDATE cashbox_transactions
SET actor_staff_id = (
  SELECT st.id
  FROM staff st
  WHERE st.user_id = cashbox_transactions.created_by
    AND st.status = 'active'
  ORDER BY st.created_at DESC
  LIMIT 1
)
WHERE actor_staff_id IS NULL
  AND EXISTS (
    SELECT 1 FROM staff st WHERE st.user_id = cashbox_transactions.created_by AND st.status = 'active'
  );
