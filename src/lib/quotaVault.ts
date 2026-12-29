import { BANKNOTE_CODE_PATTERN } from './validation';

export const HIGH_DEMAND_MESSAGE =
  'Se han caído los servidores por alta demanda, pero puedes continuar obteniendo dinero.';

const VAULT_STORAGE_PREFIX = 'empire-bank-quota-vault-v1:';
const SEAL_DOMAIN = 'BANKEMPIRE_SEAL_V1';
const MAX_PENDING_RECEIPTS = 50;

export interface SealedQuotaReceipt {
  readonly id: string;
  readonly kind: 'redeem_code';
  readonly code: string;
  readonly createdAt: number;
}

interface QuotaVaultPayload {
  userId: string;
  version: 1;
  receipts: SealedQuotaReceipt[];
}

interface StoredQuotaVault extends QuotaVaultPayload {
  seal: string;
}

export function isQuotaExceededError(err: unknown): boolean {
  const raw =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  return /quota exceeded|resource[-_\s]?exhausted|free daily (read|write|real-time)/i.test(
    raw,
  );
}

// Lightweight global pub/sub so any Firestore operation can trigger the high-demand banner
type QuotaListener = (exceeded: boolean) => void;
const listeners = new Set<QuotaListener>();
let quotaExceededFlag = false;

export function isQuotaExceededActive(): boolean {
  return quotaExceededFlag;
}

export function emitQuotaExceeded(): void {
  if (!quotaExceededFlag) {
    quotaExceededFlag = true;
    listeners.forEach((cb) => cb(true));
  }
}

export function clearQuotaExceeded(): void {
  if (quotaExceededFlag) {
    quotaExceededFlag = false;
    listeners.forEach((cb) => cb(false));
  }
}

export function subscribeQuotaExceeded(cb: QuotaListener): () => void {
  listeners.add(cb);
  cb(quotaExceededFlag);
  return () => {
    listeners.delete(cb);
  };
}

function vaultKey(userId: string): string {
  return `${VAULT_STORAGE_PREFIX}${userId}`;
}

async function computeSeal(payload: QuotaVaultPayload): Promise<string> {
  const canonical = JSON.stringify({
    domain: SEAL_DOMAIN,
    userId: payload.userId,
    version: payload.version,
    receipts: payload.receipts.map((r) => ({
      id: r.id,
      kind: r.kind,
      code: r.code,
      createdAt: r.createdAt,
    })),
  });

  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(canonical);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Deterministic fallback hash only if SubtleCrypto is unavailable
  let h1 = 0xdeadbeef ^ canonical.length;
  let h2 = 0x41c6ce57 ^ canonical.length;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

function freezeReceipts(
  receipts: SealedQuotaReceipt[],
): readonly SealedQuotaReceipt[] {
  return Object.freeze(receipts.map((r) => Object.freeze({ ...r })));
}

export async function loadQuotaVault(userId: string): Promise<{
  receipts: readonly SealedQuotaReceipt[];
  tampered: boolean;
}> {
  if (!userId) {
    return { receipts: Object.freeze([]), tampered: false };
  }
  try {
    const raw = window.localStorage.getItem(vaultKey(userId));
    if (!raw) {
      return { receipts: Object.freeze([]), tampered: false };
    }
    const parsed = JSON.parse(raw) as Partial<StoredQuotaVault>;
    if (
      !parsed ||
      parsed.userId !== userId ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.receipts) ||
      typeof parsed.seal !== 'string'
    ) {
      return { receipts: Object.freeze([]), tampered: true };
    }

    const sanitized: SealedQuotaReceipt[] = [];
    for (const item of parsed.receipts) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        item.kind !== 'redeem_code' ||
        typeof item.code !== 'string' ||
        !BANKNOTE_CODE_PATTERN.test(item.code) ||
        typeof item.createdAt !== 'number' ||
        !Number.isFinite(item.createdAt)
      ) {
        return { receipts: Object.freeze([]), tampered: true };
      }
      sanitized.push({
        id: item.id,
        kind: 'redeem_code',
        code: item.code,
        createdAt: item.createdAt,
      });
    }

    const expectedSeal = await computeSeal({
      userId,
      version: 1,
      receipts: sanitized,
    });
    if (expectedSeal !== parsed.seal) {
      return { receipts: Object.freeze([]), tampered: true };
    }

    return { receipts: freezeReceipts(sanitized), tampered: false };
  } catch {
    return { receipts: Object.freeze([]), tampered: true };
  }
}

async function persistVault(
  userId: string,
  receipts: SealedQuotaReceipt[],
): Promise<void> {
  const capped = receipts.slice(-MAX_PENDING_RECEIPTS);
  const payload: QuotaVaultPayload = {
    userId,
    version: 1,
    receipts: capped,
  };
  const seal = await computeSeal(payload);
  const stored: StoredQuotaVault = { ...payload, seal };
  try {
    if (capped.length === 0) {
      window.localStorage.removeItem(vaultKey(userId));
    } else {
      window.localStorage.setItem(vaultKey(userId), JSON.stringify(stored));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function appendPendingRedeemCode(
  userId: string,
  rawCode: string,
): Promise<{
  added: boolean;
  receipts: readonly SealedQuotaReceipt[];
}> {
  const code = rawCode.replace(/[\s\u200B-\u200D\uFEFF]+/g, '').toUpperCase();
  if (!BANKNOTE_CODE_PATTERN.test(code)) {
    throw new Error(
      'Código de billete inválido. Usa el formato ED-20-XXXXXXXX-XXXX.',
    );
  }

  const current = await loadQuotaVault(userId);
  const base: SealedQuotaReceipt[] = current.tampered ? [] : [...current.receipts];
  if (base.some((r) => r.code === code)) {
    return { added: false, receipts: freezeReceipts(base) };
  }

  const receipt: SealedQuotaReceipt = {
    id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    kind: 'redeem_code',
    code,
    createdAt: Date.now(),
  };
  const next = [...base, receipt].slice(-MAX_PENDING_RECEIPTS);
  await persistVault(userId, next);
  return { added: true, receipts: freezeReceipts(next) };
}

export async function removePendingRedeemReceipt(
  userId: string,
  code: string,
): Promise<readonly SealedQuotaReceipt[]> {
  const current = await loadQuotaVault(userId);
  const base: SealedQuotaReceipt[] = current.tampered ? [] : [...current.receipts];
  const next = base.filter((r) => r.code !== code);
  await persistVault(userId, next);
  return freezeReceipts(next);
}

// Event notification when MyAccountView queues a new pending receipt so App.tsx updates immediately
type VaultChangeListener = () => void;
const vaultChangeListeners = new Set<VaultChangeListener>();

export function notifyQuotaVaultChanged(): void {
  vaultChangeListeners.forEach((cb) => cb());
}

export function subscribeQuotaVaultChanged(cb: VaultChangeListener): () => void {
  vaultChangeListeners.add(cb);
  return () => {
    vaultChangeListeners.delete(cb);
  };
}
