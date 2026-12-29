import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type {
  BanknoteDenomination,
  BanknoteStatus,
  DigitalBanknote,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BANKNOTE_CODE_PATTERN,
  BANKNOTE_DENOMINATIONS,
  formatEdolarLabel,
  formatShortDate,
  generateDocId,
  LIMITS,
} from './validation';
import { normalizeBanknoteInput } from './qrCode';
import { assertActionAllowed, withInFlightLock } from './antiAbuseGuard';

export const BANKNOTE_RENEWAL_DAYS = 3;
export const BANKNOTE_RENEWAL_MS = BANKNOTE_RENEWAL_DAYS * 24 * 60 * 60 * 1000;

export function getBanknoteRenewalDate(
  redeemedAt: Date | null | undefined,
): Date | null {
  if (!redeemedAt || Number.isNaN(redeemedAt.getTime())) return null;
  return new Date(redeemedAt.getTime() + BANKNOTE_RENEWAL_MS);
}

export function isBanknoteRenewed(
  redeemedAt: Date | null | undefined,
  nowMs = Date.now(),
): boolean {
  const renewAt = getBanknoteRenewalDate(redeemedAt);
  if (!renewAt) return false;
  return nowMs >= renewAt.getTime();
}

export function formatRemainingRenewalTime(
  renewAt: Date,
  nowMs = Date.now(),
): string {
  const diffMs = Math.max(0, renewAt.getTime() - nowMs);
  const totalMinutes = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${Math.max(1, minutes)}m`;
}

import edolar1Img from '../assets/images/imperial_v4_banknote_1_1798386890294.jpg';
import edolar5Img from '../assets/images/imperial_v6_banknote_5_1798387574798.jpg';
import edolar10Img from '../assets/images/imperial_v4_banknote_10_1798386889546.jpg';
import edolar20Img from '../assets/images/imperial_v4_banknote_20_1798386890983.jpg';
import edolar50Img from '../assets/images/imperial_banknote_50_1798385958824.jpg';
import edolar100Img from '../assets/images/imperial_v4_banknote_100_1798386891156.jpg';
import edolarBackImg from '../assets/images/imperial_banknote_back_1798387925904.jpg';

export const BANKNOTE_BACK_ARTWORK = edolarBackImg;

/**
 * Exact pixel-measured inner coordinates (0..1 fractions of the 1376x768 reverse artwork)
 * for the two blank white square frames (left = banknote QR, right = website QR).
 */
export const BANKNOTE_BACK_QR_BOXES = {
  bill: { centerX: 0.3677, centerY: 0.5007, width: 0.202, height: 0.3685 },
  site: { centerX: 0.6319, centerY: 0.5007, width: 0.2013, height: 0.3685 },
} as const;

export const BANKNOTE_ARTWORK: Record<BanknoteDenomination, string> = {
  1: edolar1Img,
  5: edolar5Img,
  10: edolar10Img,
  20: edolar20Img,
  50: edolar50Img,
  100: edolar100Img,
};

export interface BanknoteSerialBox {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

/**
 * Exact pixel-measured inner coordinates (0..1 fractions of the 1376x768 artwork)
 * for the blank bottom serial strip of each Imperial Bank note (all-green 50 I$ palette).
 */
export const BANKNOTE_SERIAL_BOX: Record<BanknoteDenomination, BanknoteSerialBox> = {
  1: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
  5: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
  10: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
  20: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
  50: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
  100: { centerX: 0.4996, centerY: 0.8841, width: 0.4513, height: 0.0964 },
};

/**
 * Fraction (0..1 from top edge) of the exact vertical center of each bill's blank
 * bottom serial strip across all 6 Imperial Bank templates.
 */
export const BANKNOTE_SERIAL_CENTER_Y: Record<BanknoteDenomination, number> = {
  1: BANKNOTE_SERIAL_BOX[1].centerY,
  5: BANKNOTE_SERIAL_BOX[5].centerY,
  10: BANKNOTE_SERIAL_BOX[10].centerY,
  20: BANKNOTE_SERIAL_BOX[20].centerY,
  50: BANKNOTE_SERIAL_BOX[50].centerY,
  100: BANKNOTE_SERIAL_BOX[100].centerY,
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateBanknoteCode(
  denomination: BanknoteDenomination,
): string {
  return `ED-${denomination}-${randomChars(8)}-${randomChars(4)}`;
}

export function extractBanknoteSuffix(code: string): string {
  const parts = code.trim().toUpperCase().split('-');
  if (parts.length >= 4) {
    return `${parts[2]}-${parts[3]}`;
  }
  return code.trim().toUpperCase();
}

export interface DuplicateCodeEntry {
  code: string;
  count: number;
  denominations: BanknoteDenomination[];
}

export interface DuplicateSuffixEntry {
  suffix: string;
  codes: string[];
}

export interface DuplicateAuditResult {
  totalChecked: number;
  uniqueCodes: number;
  duplicateCodes: DuplicateCodeEntry[];
  duplicateSuffixes: DuplicateSuffixEntry[];
}

export function findDuplicateBanknoteCodes(
  notes: DigitalBanknote[],
): DuplicateAuditResult {
  const byCode = new Map<string, { count: number; denoms: Set<BanknoteDenomination> }>();
  const bySuffix = new Map<string, Set<string>>();

  notes.forEach((bill) => {
    const code = bill.code.trim().toUpperCase();
    const existing = byCode.get(code);
    if (existing) {
      existing.count += 1;
      existing.denoms.add(bill.denomination);
    } else {
      byCode.set(code, { count: 1, denoms: new Set([bill.denomination]) });
    }

    const suffix = extractBanknoteSuffix(code);
    const suffixSet = bySuffix.get(suffix);
    if (suffixSet) {
      suffixSet.add(code);
    } else {
      bySuffix.set(suffix, new Set([code]));
    }
  });

  const duplicateCodes: DuplicateCodeEntry[] = [];
  byCode.forEach((val, code) => {
    if (val.count > 1) {
      duplicateCodes.push({
        code,
        count: val.count,
        denominations: Array.from(val.denoms).sort((a, b) => a - b),
      });
    }
  });

  const duplicateSuffixes: DuplicateSuffixEntry[] = [];
  bySuffix.forEach((codes, suffix) => {
    if (codes.size > 1) {
      duplicateSuffixes.push({
        suffix,
        codes: Array.from(codes).sort(),
      });
    }
  });

  return {
    totalChecked: notes.length,
    uniqueCodes: byCode.size,
    duplicateCodes,
    duplicateSuffixes,
  };
}

export async function adminScanAllBanknotesForDuplicates(
  onProgress?: (scanned: number) => void,
): Promise<DuplicateAuditResult> {
  const PAGE_SIZE = 200;
  const byCode = new Map<string, { count: number; denoms: Set<BanknoteDenomination> }>();
  const bySuffix = new Map<string, Set<string>>();
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let totalChecked = 0;

  try {
    while (true) {
      const q: Query<DocumentData> = cursor
        ? query(
            collection(db, 'banknotes'),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(cursor),
            limit(PAGE_SIZE),
          )
        : query(
            collection(db, 'banknotes'),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            limit(PAGE_SIZE),
          );

      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      if (snap.empty) break;

      snap.docs.forEach((docSnap: QueryDocumentSnapshot<DocumentData>) => {
        const data = docSnap.data();
        const code = String(data.code ?? docSnap.id).trim().toUpperCase();
        const rawDenom = Number(data.denomination ?? 1);
        const denom: BanknoteDenomination =
          rawDenom === 1 ||
          rawDenom === 5 ||
          rawDenom === 10 ||
          rawDenom === 20 ||
          rawDenom === 50 ||
          rawDenom === 100
            ? rawDenom
            : 1;

        const existing = byCode.get(code);
        if (existing) {
          existing.count += 1;
          existing.denoms.add(denom);
        } else {
          byCode.set(code, { count: 1, denoms: new Set([denom]) });
        }

        const suffix = extractBanknoteSuffix(code);
        const suffixSet = bySuffix.get(suffix);
        if (suffixSet) {
          suffixSet.add(code);
        } else {
          bySuffix.set(suffix, new Set([code]));
        }
      });

      totalChecked += snap.docs.length;
      onProgress?.(totalChecked);

      if (snap.docs.length < PAGE_SIZE) break;
      cursor = snap.docs[snap.docs.length - 1];
    }

    const duplicateCodes: DuplicateCodeEntry[] = [];
    byCode.forEach((val, code) => {
      if (val.count > 1) {
        duplicateCodes.push({
          code,
          count: val.count,
          denominations: Array.from(val.denoms).sort((a, b) => a - b),
        });
      }
    });

    const duplicateSuffixes: DuplicateSuffixEntry[] = [];
    bySuffix.forEach((codes, suffix) => {
      if (codes.size > 1) {
        duplicateSuffixes.push({
          suffix,
          codes: Array.from(codes).sort(),
        });
      }
    });

    return {
      totalChecked,
      uniqueCodes: byCode.size,
      duplicateCodes,
      duplicateSuffixes,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'banknotes');
  }
}

export async function adminMintBanknotesBatch(
  adminUid: string,
  denomination: BanknoteDenomination,
  quantity: number,
  note: string,
  excludeCodes?: ReadonlySet<string>,
): Promise<string[]> {
  if (!(BANKNOTE_DENOMINATIONS as readonly number[]).includes(denomination)) {
    throw new Error('Denominación no válida.');
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new Error('Puedes emitir entre 1 y 50 billetes por lote.');
  }
  const cleanNote = note.trim().slice(0, 80);
  const blocked = new Set<string>();
  if (excludeCodes) {
    excludeCodes.forEach((c) => blocked.add(c.toUpperCase()));
  }

  const pickUniqueCode = (batchSet: Set<string>): string => {
    let candidate = generateBanknoteCode(denomination);
    while (batchSet.has(candidate) || blocked.has(candidate)) {
      candidate = generateBanknoteCode(denomination);
    }
    return candidate;
  };

  const denominationCents = denomination * 100;
  const maxAttempts = 8;

  try {
    return await runTransaction(db, async (tx) => {
      let chosenCodes: string[] = [];

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const nextSet = new Set<string>(chosenCodes);
        while (nextSet.size < quantity) {
          nextSet.add(pickUniqueCode(nextSet));
        }
        const candidates = Array.from(nextSet);
        const snaps = await Promise.all(
          candidates.map((code) => tx.get(doc(db, 'banknotes', code))),
        );

        const freeCodes: string[] = [];
        let collided = false;
        snaps.forEach((snap, idx) => {
          if (snap.exists()) {
            blocked.add(candidates[idx]);
            collided = true;
          } else {
            freeCodes.push(candidates[idx]);
          }
        });

        if (!collided && freeCodes.length === quantity) {
          chosenCodes = freeCodes;
          break;
        }
        chosenCodes = freeCodes;
      }

      if (chosenCodes.length !== quantity) {
        throw new Error(
          'No se pudieron generar códigos únicos disponibles. Intenta nuevamente.',
        );
      }

      chosenCodes.forEach((code) => {
        tx.set(doc(db, 'banknotes', code), {
          code,
          denomination,
          denominationCents,
          status: 'active',
          mintedBy: adminUid,
          note: cleanNote,
          redeemedBy: '',
          redeemedByName: '',
          redeemedTxId: '',
          createdAt: serverTimestamp(),
          redeemedAt: null,
          printed: false,
        });
      });

      return chosenCodes;
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('No se pudieron generar')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, 'banknotes');
  }
}

export async function adminDeleteActiveBanknote(
  code: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'banknotes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `banknotes/${code}`);
  }
}

export interface RedeemResult {
  code: string;
  denomination: BanknoteDenomination;
  denominationCents: number;
  txId: string;
}

export async function redeemBanknoteByCode(
  userId: string,
  rawCode: string,
): Promise<RedeemResult> {
  const code = rawCode.replace(/[\s\u200B-\u200D\uFEFF]+/g, '').toUpperCase();
  if (!BANKNOTE_CODE_PATTERN.test(code)) {
    throw new Error(
      'Código de billete inválido. Usa el formato ED-20-XXXXXXXX-XXXX.',
    );
  }
  assertActionAllowed('redeem');

  return withInFlightLock(`redeem:${userId}`, async () => {
  const txId = generateDocId('tx');
  const noteRef = doc(db, 'banknotes', code);
  const claimRef = doc(db, 'banknotes', code, 'claims', userId);
  const accRef = doc(db, 'empireAccounts', userId);
  const txRef = doc(db, 'empireLedger', txId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [noteSnap, accSnap, claimSnap] = await Promise.all([
        tx.get(noteRef),
        tx.get(accRef),
        tx.get(claimRef),
      ]);
      if (!accSnap.exists()) {
        throw new Error('Primero abre tu cuenta Imperial Bank para canjear billetes.');
      }
      if (!noteSnap.exists()) {
        throw new Error('Este código de billete no existe o fue anulado.');
      }

      const acc = accSnap.data();
      const note = noteSnap.data();

      if (acc.frozen === true) {
        throw new Error('Tu cuenta está congelada. No puedes canjear billetes.');
      }
      if (note.status === 'discontinued') {
        throw new Error('Este billete fue descontinuado y ya no es válido.');
      }
      if (note.status === 'damaged') {
        throw new Error('Este billete está marcado como dañado y no puede canjearse.');
      }
      if (note.printed !== true) {
        throw new Error(
          'Este billete aún es digital y no ha sido impreso. No se puede canjear hasta imprimirlo.',
        );
      }
      if (claimSnap.exists() || note.redeemedBy === userId) {
        throw new Error(
          'Ya reclamaste este código en tu cuenta anteriormente. Aunque se renueve cada 3 días, no puedes volver a reclamarlo en la misma cuenta.',
        );
      }
      if (note.status === 'redeemed') {
        const redeemedAt =
          note.redeemedAt && typeof note.redeemedAt.toDate === 'function'
            ? (note.redeemedAt.toDate() as Date)
            : null;
        const renewAt = getBanknoteRenewalDate(redeemedAt);
        if (!renewAt || Date.now() < renewAt.getTime()) {
          throw new Error(
            renewAt
              ? `Este código fue canjeado recientemente. Se renovará para otras cuentas en ${formatRemainingRenewalTime(
                  renewAt,
                )} (${formatShortDate(renewAt)}).`
              : 'Este billete aún está en espera de renovación (3 días).',
          );
        }
      } else if (note.status !== 'active') {
        throw new Error('Este billete no está disponible para canjear.');
      }

      const denom = Number(note.denomination) as BanknoteDenomination;
      const denomCents = Number(note.denominationCents);
      if (acc.balanceCents + denomCents > LIMITS.BALANCE_CENTS_MAX) {
        throw new Error('El canje supera el saldo máximo permitido.');
      }

      const studentName = String(acc.displayName).slice(0, LIMITS.DISPLAY_NAME_MAX);
      const studentLabel = `${studentName} (${String(acc.accountCode)})`.slice(0, 80);

      tx.update(noteRef, {
        status: 'redeemed',
        redeemedBy: userId,
        redeemedByName: studentName,
        redeemedTxId: txId,
        redeemedAt: serverTimestamp(),
      });
      tx.set(claimRef, {
        code,
        userId,
        txId,
        claimedAt: serverTimestamp(),
      });
      tx.update(accRef, {
        balanceCents: acc.balanceCents + denomCents,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        kind: 'redeem',
        fromUserId: code,
        fromLabel: `Billete ${formatEdolarLabel(denom)}`.slice(0, 80),
        toUserId: userId,
        toLabel: studentLabel,
        participants: [code, userId],
        amountCents: denomCents,
        concept: `Canje ${code}`.slice(0, LIMITS.CONCEPT_MAX),
        createdAt: serverTimestamp(),
      });

      return {
        code,
        denomination: denom,
        denominationCents: denomCents,
        txId,
      };
    });
    return result;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      const known = [
        'Primero abre',
        'Este código',
        'Tu cuenta está congelada',
        'Este billete',
        'Ya reclamaste',
        'El canje supera',
      ];
      if (known.some((k) => error.message.startsWith(k))) throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `banknotes/${code}`);
  }
  });
}

export const BANKNOTE_STATUS_LABELS: Record<BanknoteStatus, string> = {
  active: 'Activo',
  redeemed: 'Canjeado',
  discontinued: 'Descontinuado',
  damaged: 'Dañado',
};

export async function adminUpdateBanknoteStatus(
  code: string,
  status: BanknoteStatus,
  note: string,
  printed?: boolean,
): Promise<void> {
  const cleanNote = note.trim().slice(0, 80);
  const payload: { status: BanknoteStatus; note: string; printed?: boolean } = {
    status,
    note: cleanNote,
  };
  if (typeof printed === 'boolean') {
    payload.printed = printed;
  }
  try {
    await updateDoc(doc(db, 'banknotes', code), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `banknotes/${code}`);
  }
}

export async function adminMarkBanknotesPrinted(
  codes: string[],
  printed = true,
): Promise<void> {
  const uniqueCodes = Array.from(new Set(codes.filter(Boolean)));
  if (uniqueCodes.length === 0) return;

  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < uniqueCodes.length; i += CHUNK_SIZE) {
      const chunk = uniqueCodes.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((code) => {
        batch.update(doc(db, 'banknotes', code), { printed });
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      uniqueCodes.length === 1 ? `banknotes/${uniqueCodes[0]}` : 'banknotes',
    );
  }
}

export class BanknoteAlreadyPrintedError extends Error {
  readonly printedCodes: string[];

  constructor(codes: string[]) {
    const label =
      codes.length === 1
        ? `El billete ${codes[0]} ya fue impreso y no se puede volver a imprimir.`
        : `Ya fueron impresos ${codes.length} billete(s) de la selección (${codes
            .slice(0, 3)
            .join(', ')}). No se pueden crear dos copias del mismo código.`;
    super(label);
    this.name = 'BanknoteAlreadyPrintedError';
    this.printedCodes = codes;
  }
}

/**
 * Atomically verifies that none of the requested banknote codes have been
 * printed yet, and marks all of them as `printed: true` inside a single
 * Firestore transaction so two tabs/devices can never print duplicate copies.
 */
export async function adminClaimBanknotesForPrint(
  codes: string[],
): Promise<void> {
  const uniqueCodes = Array.from(new Set(codes.filter(Boolean)));
  if (uniqueCodes.length === 0) {
    throw new Error('No hay billetes seleccionados para imprimir.');
  }
  if (uniqueCodes.length > 200) {
    throw new Error(
      'Para evitar copias repetidas, imprime máximo 200 billetes por documento PDF.',
    );
  }

  try {
    await runTransaction(db, async (tx) => {
      const refs = uniqueCodes.map((code) => doc(db, 'banknotes', code));
      const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));

      const alreadyPrinted: string[] = [];
      const missing: string[] = [];

      snaps.forEach((snap, idx) => {
        if (!snap.exists()) {
          missing.push(uniqueCodes[idx]);
          return;
        }
        if (snap.data().printed === true) {
          alreadyPrinted.push(uniqueCodes[idx]);
        }
      });

      if (missing.length > 0) {
        throw new Error(
          missing.length === 1
            ? `El billete ${missing[0]} ya no existe y no se puede imprimir.`
            : `${missing.length} billete(s) ya no existen en la base de datos.`,
        );
      }

      if (alreadyPrinted.length > 0) {
        throw new BanknoteAlreadyPrintedError(alreadyPrinted);
      }

      refs.forEach((ref) => {
        tx.update(ref, { printed: true });
      });
    });
  } catch (error) {
    if (
      error instanceof BanknoteAlreadyPrintedError ||
      (error instanceof Error &&
        (error.message.includes('ya no existe') ||
          error.message.includes('ya no existen')))
    ) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      uniqueCodes.length === 1 ? `banknotes/${uniqueCodes[0]}` : 'banknotes',
    );
  }
}

export function isBanknoteActive(note: DigitalBanknote): boolean {
  return note.status === 'active';
}

export type BanknoteVerifyStatus =
  | 'active'
  | 'redeemed'
  | 'discontinued'
  | 'damaged'
  | 'not_found'
  | 'invalid';

export interface BanknoteVerifyResult {
  status: BanknoteVerifyStatus;
  code: string;
  denomination?: BanknoteDenomination;
  printed?: boolean;
  isRenewed?: boolean;
  alreadyClaimedByMe?: boolean;
  renewAt?: Date | null;
  note?: string;
  createdAt?: Date | null;
  redeemedAt?: Date | null;
  message: string;
}

/**
 * Verifies a banknote code (from QR scan or manual typing) against Firestore.
 * Checks 3-day renewal status and whether currentUserId has already claimed it.
 */
export async function verifyBanknoteByCode(
  rawInput: string,
  currentUserId?: string,
): Promise<BanknoteVerifyResult> {
  const code = normalizeBanknoteInput(rawInput);

  if (!code || !BANKNOTE_CODE_PATTERN.test(code)) {
    return {
      status: 'invalid',
      code: code || rawInput.trim().slice(0, 40),
      message:
        'El código QR o ID está dañado, incompleto o no pertenece a un billete de Imperial Bank.',
    };
  }

  assertActionAllowed('verify');

  try {
    const [snap, claimSnap] = await Promise.all([
      getDoc(doc(db, 'banknotes', code)),
      currentUserId
        ? getDoc(doc(db, 'banknotes', code, 'claims', currentUserId))
        : Promise.resolve(null),
    ]);
    if (!snap.exists()) {
      return {
        status: 'not_found',
        code,
        message:
          'Este billete no existe, fue borrado o anulado por Dirección, o su código fue alterado.',
      };
    }

    const data = snap.data();
    const denom = Number(data.denomination) as BanknoteDenomination;
    const validDenom = (BANKNOTE_DENOMINATIONS as readonly number[]).includes(denom);
    const createdAt =
      data.createdAt && typeof data.createdAt.toDate === 'function'
        ? (data.createdAt.toDate() as Date)
        : null;
    const redeemedAt =
      data.redeemedAt && typeof data.redeemedAt.toDate === 'function'
        ? (data.redeemedAt.toDate() as Date)
        : null;
    const note = typeof data.note === 'string' && data.note.trim() ? data.note.trim() : undefined;
    const status = String(data.status || '');
    const alreadyClaimedByMe = Boolean(
      currentUserId &&
        ((claimSnap && claimSnap.exists()) || data.redeemedBy === currentUserId),
    );

    if (
      !validDenom ||
      !['active', 'redeemed', 'discontinued', 'damaged'].includes(status)
    ) {
      return {
        status: 'invalid',
        code,
        message: 'El registro de este billete está dañado o alterado.',
      };
    }

    const printed = data.printed === true;
    if (status === 'active') {
      return {
        status: 'active',
        code,
        denomination: denom,
        printed,
        alreadyClaimedByMe,
        note,
        createdAt,
        message: alreadyClaimedByMe
          ? 'Ya reclamaste este código en tu cuenta anteriormente. No puedes volver a reclamarlo.'
          : printed
            ? 'Billete auténtico, IMPRESO y ACTIVO. Está listo para circular o canjearse en una cuenta.'
            : 'Billete auténtico y ACTIVO, pero aún es DIGITAL (no ha sido impreso). No puede canjearse hasta que Dirección lo imprima.',
      };
    }

    if (status === 'discontinued') {
      return {
        status: 'discontinued',
        code,
        denomination: denom,
        note,
        createdAt,
        message:
          'Billete DESCONTINUADO por Dirección. Fue retirado de circulación y ya no es válido.',
      };
    }

    if (status === 'damaged') {
      return {
        status: 'damaged',
        code,
        denomination: denom,
        note,
        createdAt,
        message:
          'Billete marcado como DAÑADO por Dirección. No debe aceptarse ni canjearse.',
      };
    }

    const renewAt = getBanknoteRenewalDate(redeemedAt);
    const renewed = renewAt !== null && Date.now() >= renewAt.getTime();
    return {
      status: 'redeemed',
      code,
      denomination: denom,
      printed,
      isRenewed: renewed,
      alreadyClaimedByMe,
      renewAt,
      note,
      createdAt,
      redeemedAt,
      message: alreadyClaimedByMe
        ? 'Ya reclamaste este código en tu cuenta anteriormente. Aunque se renueve cada 3 días para otras cuentas, no puedes volver a reclamarlo.'
        : renewed && printed
          ? 'Este código ya cumplió 3 días y se renovó automáticamente. Puedes reclamarlo en tu cuenta si aún no lo has usado.'
          : renewed && !printed
            ? 'El plazo de 3 días ya pasó, pero este billete no está marcado como impreso.'
            : renewAt
              ? `Billete canjeado recientemente. Se renovará para otras cuentas en ${formatRemainingRenewalTime(
                  renewAt,
                )} (${formatShortDate(renewAt)}).`
              : 'Billete canjeado anteriormente. Espera la renovación de 3 días para que otra cuenta pueda reclamarlo.',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `banknotes/${code}`);
  }
}
