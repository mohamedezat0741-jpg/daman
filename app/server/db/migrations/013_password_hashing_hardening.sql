UPDATE users
SET password_hash = 'legacy:' || password_hash
WHERE password_hash NOT LIKE 'scrypt$%'
  AND password_hash NOT LIKE 'legacy:%';
