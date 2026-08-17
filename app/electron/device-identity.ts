import { app } from './electron-shim.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type StoredDeviceIdentity = {
  deviceId: string;
};

const DEVICE_IDENTITY_FILE = 'device.json';

function getDeviceIdentityPath() {
  return path.join(app.getPath('userData'), DEVICE_IDENTITY_FILE);
}

function isStoredDeviceIdentity(value: unknown): value is StoredDeviceIdentity {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as StoredDeviceIdentity).deviceId === 'string' &&
      (value as StoredDeviceIdentity).deviceId.trim()
  );
}

function readStoredDeviceIdentity(): StoredDeviceIdentity | null {
  try {
    const filePath = getDeviceIdentityPath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return isStoredDeviceIdentity(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredDeviceIdentity(identity: StoredDeviceIdentity) {
  const filePath = getDeviceIdentityPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(identity, null, 2), 'utf8');
}

export function getOrCreateDeviceId() {
  const existing = readStoredDeviceIdentity();
  const storedIdentity = existing ?? { deviceId: crypto.randomUUID() };
  if (!existing) writeStoredDeviceIdentity(storedIdentity);
  return storedIdentity.deviceId;
}

export function getCanonicalDeviceKey() {
  return `daman-device-${getOrCreateDeviceId()}`.trim().toLowerCase();
}
