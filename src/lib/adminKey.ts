import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export const ADMIN_KEY_MIN_LENGTH = 24;
export const ADMIN_KEY_ITERATIONS = 210000;
export const ADMIN_KEY_TTL_DAYS = 15;
export const ADMIN_KEY_TTL_MS = ADMIN_KEY_TTL_DAYS * 24 * 60 * 60 * 1000;
const CONFIG_PATH = 'adminSecurity/keyConfig';

export interface AdminKeyConfig {
  saltB64: string;
  hashB64: string;
  iterations: number;
  updatedAtMs: number | null;
}

export function normalizeAdminKey(raw: string): string {
  return raw.replace(/[\s\u200B-\u200D\uFEFF]+/g, '').trim();
}

export function isAdminKeyExpired(
  config: AdminKeyConfig,
  nowMs = Date.now(),
): boolean {
  if (config.updatedAtMs === null) return false;
  return nowMs - config.updatedAtMs >= ADMIN_KEY_TTL_MS;
}

export function getAdminKeyDaysRemaining(
  config: AdminKeyConfig,
  nowMs = Date.now(),
): number {
  if (config.updatedAtMs === null) return ADMIN_KEY_TTL_DAYS;
  const remainingMs = config.updatedAtMs + ADMIN_KEY_TTL_MS - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
}

export function getAdminKeyExpirationDate(
  config: AdminKeyConfig,
): string {
  if (config.updatedAtMs === null) return 'Pendiente de sincronizar';
  return new Intl.DateTimeFormat('es-MX', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(config.updatedAtMs + ADMIN_KEY_TTL_MS));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a fresh 115-character high-entropy cryptographic admin key
 * formatted as BEK-XXXXXX-... (16 groups of 6 characters).
 */
export function generateSuperLongAdminKey(): string {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const groupCount = 16;
  const groupLen = 6;
  const total = groupCount * groupLen;
  const randomBytes = new Uint8Array(total);
  window.crypto.getRandomValues(randomBytes);

  const groups: string[] = [];
  for (let g = 0; g < groupCount; g += 1) {
    let chunk = '';
    for (let i = 0; i < groupLen; i += 1) {
      const idx = randomBytes[g * groupLen + i] % alphabet.length;
      chunk += alphabet[idx];
    }
    groups.push(chunk);
  }
  return `BEK-${groups.join('-')}`;
}

export async function deriveAdminKeyHash(
  rawKey: string,
  saltB64?: string,
  iterations = ADMIN_KEY_ITERATIONS,
): Promise<Omit<AdminKeyConfig, 'updatedAtMs'>> {
  const normalized = normalizeAdminKey(rawKey);
  if (normalized.length < ADMIN_KEY_MIN_LENGTH) {
    throw new Error(
      `La llave debe tener al menos ${ADMIN_KEY_MIN_LENGTH} caracteres.`,
    );
  }

  let salt: Uint8Array<ArrayBuffer>;
  if (saltB64) {
    salt = base64ToBytes(saltB64);
  } else {
    const saltBuf = new ArrayBuffer(16);
    salt = new Uint8Array(saltBuf);
    window.crypto.getRandomValues(salt);
  }

  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(normalized),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );

  return {
    saltB64: bytesToBase64(salt),
    hashB64: bytesToBase64(new Uint8Array(derivedBits)),
    iterations,
  };
}

export async function verifyAdminKey(
  rawKey: string,
  config: AdminKeyConfig,
): Promise<boolean> {
  const normalized = normalizeAdminKey(rawKey);
  if (normalized.length < ADMIN_KEY_MIN_LENGTH) return false;
  const derived = await deriveAdminKeyHash(
    normalized,
    config.saltB64,
    config.iterations,
  );
  const a = base64ToBytes(derived.hashB64);
  const b = base64ToBytes(config.hashB64);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function fetchAdminKeyConfig(): Promise<AdminKeyConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'adminSecurity', 'keyConfig'));
    if (!snap.exists()) return null;
    const data = snap.data();
    const saltB64 = String(data.saltB64 ?? '');
    const hashB64 = String(data.hashB64 ?? '');
    const iterations = Number(data.iterations ?? ADMIN_KEY_ITERATIONS);
    const updatedAt = data.updatedAt as Timestamp | undefined;
    const updatedAtMs =
      updatedAt && typeof updatedAt.toMillis === 'function'
        ? updatedAt.toMillis()
        : null;
    if (!saltB64 || !hashB64 || !Number.isInteger(iterations)) {
      return null;
    }
    return { saltB64, hashB64, iterations, updatedAtMs };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, CONFIG_PATH);
  }
}

export async function saveAdminKeyConfig(
  adminUid: string,
  rawKey: string,
): Promise<AdminKeyConfig> {
  const derived = await deriveAdminKeyHash(rawKey);
  try {
    await setDoc(doc(db, 'adminSecurity', 'keyConfig'), {
      saltB64: derived.saltB64,
      hashB64: derived.hashB64,
      iterations: derived.iterations,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    return {
      ...derived,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, CONFIG_PATH);
  }
}
