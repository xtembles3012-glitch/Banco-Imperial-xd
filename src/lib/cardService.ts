import {
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { CardConfig, DirectoryEntry, EmpireAccount } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CARD_DEFAULT_MAX_CHARGE_CENTS,
  CARD_MIN_CHARGE_LIMIT_CENTS,
  CODE_PATTERN,
  formatEmpire,
  generateDocId,
  LIMITS,
} from './validation';
import {
  assertActionAllowed,
  withInFlightLock,
} from './antiAbuseGuard';

export const CARD_QR_PREFIX = 'EMP1:';
export const CARD_TOKEN_PATTERN = /^[A-Z0-9]{16,32}$/;
export const CARD_COPY_COOLDOWN_DAYS = 14;
export const CARD_COPY_COOLDOWN_MS = CARD_COPY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export interface ParsedCardInput {
  accountCode: string;
  cardToken: string | null;
  isFullCard: boolean;
}

export interface CardCopyStatus {
  canCopy: boolean;
  remainingMs: number;
  remainingDays: number;
  nextCopyDate: Date | null;
}

export function getCardCopyStatus(cardConfig: CardConfig | null): CardCopyStatus {
  if (!cardConfig || !cardConfig.lastCopyAt) {
    return {
      canCopy: true,
      remainingMs: 0,
      remainingDays: 0,
      nextCopyDate: null,
    };
  }
  const lastMs = cardConfig.lastCopyAt.toMillis();
  const nextMs = lastMs + CARD_COPY_COOLDOWN_MS;
  const remainingMs = Math.max(0, nextMs - Date.now());
  return {
    canCopy: remainingMs === 0,
    remainingMs,
    remainingDays: Math.ceil(remainingMs / (24 * 60 * 60 * 1000)),
    nextCopyDate: remainingMs > 0 ? new Date(nextMs) : null,
  };
}

/**
 * Generates an unguessable 16-character uppercase alphanumeric card token
 * (80 bits of entropy) using Web Crypto when available.
 */
export function generateCardToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let token = '';
  for (let i = 0; i < bytes.length; i += 1) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return token;
}

/**
 * Encodes a payment-enabled Imperial Bank credit card QR payload.
 * Fits compactly in Version 2 (25x25 modules) at error correction 'L'.
 */
export function encodeEmpireCardQr(
  accountCode: string,
  cardToken: string,
): string {
  return `${CARD_QR_PREFIX}${accountCode.trim().toUpperCase()}:${cardToken.trim().toUpperCase()}`;
}

/**
 * Parses either a full card QR string (`EMP1:BE-XXXXXX:<TOKEN>`) or a plain
 * public account code (`BE-XXXXXX`). Tolerates whitespace and lowercase input.
 */
export function parseEmpireCardInput(raw: string): ParsedCardInput | null {
  const cleaned = raw
    .replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
    .toUpperCase();
  if (!cleaned) return null;

  const fullMatch = cleaned.match(
    /EMP1:(BE-[A-Z0-9]{4,12}):([A-Z0-9]{16,32})/,
  );
  if (fullMatch) {
    return {
      accountCode: fullMatch[1],
      cardToken: fullMatch[2],
      isFullCard: true,
    };
  }

  const codeMatch = cleaned.match(/BE-[A-Z0-9]{4,12}/);
  if (codeMatch && CODE_PATTERN.test(codeMatch[0])) {
    return {
      accountCode: codeMatch[0],
      cardToken: null,
      isFullCard: false,
    };
  }

  return null;
}

export function mapCardConfigData(
  fallbackOwnerId: string,
  fallbackAccountCode: string,
  data: Record<string, unknown>,
): CardConfig {
  return {
    ownerId: String(data.ownerId ?? fallbackOwnerId),
    accountCode: String(data.accountCode ?? fallbackAccountCode),
    cardToken: String(data.cardToken ?? ''),
    enabled: data.enabled !== false,
    adminFrozen: data.adminFrozen === true,
    maxChargeCents:
      typeof data.maxChargeCents === 'number' &&
      Number.isFinite(data.maxChargeCents)
        ? data.maxChargeCents
        : CARD_DEFAULT_MAX_CHARGE_CENTS,
    lastCopyAt: (data.lastCopyAt as Timestamp | null) ?? null,
    copyCount:
      typeof data.copyCount === 'number' && Number.isFinite(data.copyCount)
        ? data.copyCount
        : 0,
    updatedAt: (data.updatedAt as Timestamp | null) ?? null,
  };
}

/**
 * Fetches the owner's private QR credit card configuration, or creates one
 * automatically with a fresh secret token and default I$ 500.00 charge limit.
 */
export async function getOrCreateCardConfig(
  account: EmpireAccount,
): Promise<CardConfig> {
  const ref = doc(db, 'cardConfigs', account.ownerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapCardConfigData(account.ownerId, account.accountCode, snap.data());
    }

    const freshToken = generateCardToken();
    await setDoc(ref, {
      ownerId: account.ownerId,
      accountCode: account.accountCode,
      cardToken: freshToken,
      enabled: true,
      adminFrozen: false,
      maxChargeCents: CARD_DEFAULT_MAX_CHARGE_CENTS,
      lastCopyAt: null,
      copyCount: 0,
      updatedAt: serverTimestamp(),
    });

    return {
      ownerId: account.ownerId,
      accountCode: account.accountCode,
      cardToken: freshToken,
      enabled: true,
      adminFrozen: false,
      maxChargeCents: CARD_DEFAULT_MAX_CHARGE_CENTS,
      lastCopyAt: null,
      copyCount: 0,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `cardConfigs/${account.ownerId}`);
  }
}

/**
 * Updates the cardholder's QR credit card controls: pause/resume charges,
 * adjust the per-scan limit, or rotate the secret token to invalidate old cards.
 */
export async function updateCardSettings(
  current: CardConfig,
  updates: {
    enabled?: boolean;
    maxChargeCents?: number;
    rotateToken?: boolean;
  },
): Promise<CardConfig> {
  assertActionAllowed('card_settings');
  return withInFlightLock(`card_cfg:${current.ownerId}`, async () => {
    const nextEnabled =
      typeof updates.enabled === 'boolean' ? updates.enabled : current.enabled;
    const rawLimit =
      typeof updates.maxChargeCents === 'number'
        ? Math.round(updates.maxChargeCents)
        : current.maxChargeCents;
    const nextLimit = Math.min(
      LIMITS.STUDENT_PAYMENT_MAX_CENTS,
      Math.max(CARD_MIN_CHARGE_LIMIT_CENTS, rawLimit),
    );
    const nextToken = updates.rotateToken
      ? generateCardToken()
      : current.cardToken;

    const ref = doc(db, 'cardConfigs', current.ownerId);
    try {
      await updateDoc(ref, {
        ownerId: current.ownerId,
        accountCode: current.accountCode,
        cardToken: nextToken,
        enabled: nextEnabled,
        maxChargeCents: nextLimit,
        updatedAt: serverTimestamp(),
      });
      return {
        ...current,
        enabled: nextEnabled,
        maxChargeCents: nextLimit,
        cardToken: nextToken,
      };
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `cardConfigs/${current.ownerId}`,
      );
    }
  });
}

/**
 * Records a downloadable card copy and enforces the 14-day cooldown for non-admins.
 * Returns the refreshed CardConfig from Firestore so the exact server timestamp is shown.
 */
export async function recordCardCopy(
  current: CardConfig,
  isAdmin = false,
): Promise<CardConfig> {
  if (!isAdmin) {
    const status = getCardCopyStatus(current);
    if (!status.canCopy) {
      throw new Error(
        `Solo puedes hacer una copia de tu tarjeta cada ${CARD_COPY_COOLDOWN_DAYS} días. Podrás descargar otra copia en ${status.remainingDays} día(s).`,
      );
    }
  }
  assertActionAllowed('card_settings');
  return withInFlightLock(`card_copy:${current.ownerId}`, async () => {
    const ref = doc(db, 'cardConfigs', current.ownerId);
    try {
      await updateDoc(ref, {
        lastCopyAt: serverTimestamp(),
        copyCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const fresh = await getDoc(ref);
      if (fresh.exists()) {
        return mapCardConfigData(current.ownerId, current.accountCode, fresh.data());
      }
      return {
        ...current,
        copyCount: (current.copyCount ?? 0) + 1,
      };
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      if (
        raw.includes('Missing or insufficient permissions') ||
        raw.includes('PERMISSION_DENIED')
      ) {
        throw new Error(
          `Aún no han pasado ${CARD_COPY_COOLDOWN_DAYS} días desde tu última copia de la tarjeta.`,
        );
      }
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `cardConfigs/${current.ownerId}`,
      );
    }
  });
}

/**
 * Admin-only action to freeze or unfreeze a user's QR credit card.
 * Creates the card config if the user hasn't opened Mi tarjeta QR yet.
 */
export async function adminSetCardFrozen(
  student: EmpireAccount,
  frozen: boolean,
): Promise<void> {
  assertActionAllowed('admin_write');
  const ref = doc(db, 'cardConfigs', student.ownerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        adminFrozen: frozen,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: student.ownerId,
        accountCode: student.accountCode,
        cardToken: generateCardToken(),
        enabled: true,
        adminFrozen: frozen,
        maxChargeCents: CARD_DEFAULT_MAX_CHARGE_CENTS,
        lastCopyAt: null,
        copyCount: 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `cardConfigs/${student.ownerId}`,
    );
  }
}

/**
 * Executes an atomic card-present QR charge initiated by the receiver (merchant).
 * Uses blind atomic `increment` updates and a write-only `cardCharges/{txId}` proof
 * so the receiver never gains read access to the cardholder's private balance or token.
 */
export async function chargeCardByToken(
  seller: EmpireAccount,
  payer: DirectoryEntry,
  cardToken: string,
  amountCents: number,
  concept: string,
): Promise<string> {
  const cleanToken = cardToken.trim().toUpperCase();
  if (!CARD_TOKEN_PATTERN.test(cleanToken)) {
    throw new Error(
      'El código QR de la tarjeta es inválido o incompleto. Escanea de nuevo la tarjeta oficial.',
    );
  }
  if (payer.ownerId === seller.ownerId) {
    throw new Error('No puedes cobrar tu propia tarjeta.');
  }
  if (seller.frozen) {
    throw new Error('Tu cuenta está congelada y no puede recibir cobros con tarjeta.');
  }
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents < LIMITS.AMOUNT_CENTS_MIN
  ) {
    throw new Error('Ingresa un monto válido mayor a I$ 0.00.');
  }
  if (amountCents > LIMITS.STUDENT_PAYMENT_MAX_CENTS) {
    throw new Error(
      `Por seguridad, el máximo por cobro con tarjeta es ${formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)}.`,
    );
  }

  assertActionAllowed('card_charge');
  return withInFlightLock(`card_charge:${seller.ownerId}`, async () => {
    const cleanConcept = (
      concept.trim() || 'Cobro presencial con tarjeta QR'
    ).slice(0, LIMITS.CONCEPT_MAX);
    const txId = generateDocId('tx');

    const payerAccRef = doc(db, 'empireAccounts', payer.ownerId);
    const sellerAccRef = doc(db, 'empireAccounts', seller.ownerId);
    const ledgerRef = doc(db, 'empireLedger', txId);
    const proofRef = doc(db, 'cardCharges', txId);

    const fromLabel = `${payer.displayName} (${payer.accountCode})`.slice(0, 80);
    const toLabel = `${seller.displayName} (${seller.accountCode})`.slice(0, 80);

    try {
      const batch = writeBatch(db);
      batch.set(proofRef, {
        txId,
        payerId: payer.ownerId,
        payeeId: seller.ownerId,
        amountCents,
        cardToken: cleanToken,
        createdAt: serverTimestamp(),
      });
      batch.set(ledgerRef, {
        kind: 'card_payment',
        fromUserId: payer.ownerId,
        fromLabel,
        toUserId: seller.ownerId,
        toLabel,
        participants: [payer.ownerId, seller.ownerId],
        amountCents,
        concept: cleanConcept,
        createdAt: serverTimestamp(),
      });
      batch.update(payerAccRef, {
        balanceCents: increment(-amountCents),
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      batch.update(sellerAccRef, {
        balanceCents: increment(amountCents),
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return txId;
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      if (
        raw.includes('Missing or insufficient permissions') ||
        raw.includes('PERMISSION_DENIED')
      ) {
        throw new Error(
          'No se pudo autorizar el cobro. Verifica que el comprador tenga saldo suficiente, que su tarjeta esté activa (no pausada ni regenerada), que el monto no supere su límite por cobro y espera 3 segundos antes de reintentar.',
        );
      }
      handleFirestoreError(error, OperationType.WRITE, `cardCharges/${txId}`);
    }
  });
}
