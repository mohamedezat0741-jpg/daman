import crypto from 'node:crypto';

const HASH_PREFIX = 'scrypt';
const KEY_LENGTH = 64;

function normalizeSecret(secret: string) {
  return secret.normalize('NFKC');
}

export function hashPassword(secret: string) {
  const normalized = normalizeSecret(secret);
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, KEY_LENGTH).toString('hex');
  return `${HASH_PREFIX}$${salt}$${derived}`;
}

export function isPasswordHash(value: string | null | undefined) {
  return typeof value === 'string' && value.startsWith(`${HASH_PREFIX}$`);
}

export function verifyPassword(secret: string, storedValue: string | null | undefined) {
  if (!storedValue) return false;
  if (!isPasswordHash(storedValue)) {
    const legacyValue = storedValue.startsWith('legacy:') ? storedValue.slice('legacy:'.length) : storedValue;
    return crypto.timingSafeEqual(Buffer.from(normalizeSecret(secret), 'utf8'), Buffer.from(String(legacyValue), 'utf8'));
  }

  const [, salt, expectedHex] = storedValue.split('$');
  if (!salt || !expectedHex) return false;
  const actualHex = crypto.scryptSync(normalizeSecret(secret), salt, KEY_LENGTH).toString('hex');
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = Buffer.from(actualHex, 'hex');
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}
