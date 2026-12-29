import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import type {
  BanknoteDenomination,
  DigitalBanknote,
  EmpireAccount,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateBanknoteCode } from './banknotes';
import { assertActionAllowed, withInFlightLock } from './antiAbuseGuard';
import { generateDocId, LIMITS } from './validation';

const DESC_DENOMS: readonly BanknoteDenomination[] = [100, 50, 20, 10, 5, 1];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Cap real Firestore banknote doc writes per emission so massive amounts (e.g. E$ 1,000,000)
// never blow the transaction limit or free-tier quota, while still assigning unique IDs to every bill.
export const MAX_REAL_VAULT_BILLS = 100;

export type DenomCounts = Record<BanknoteDenomination, number>;

export interface MintAllocation {
  txId: string;
  amountCents: number;
  totalBills: number;
  reusedCount: number;
  generatedCount: number;
  realBanknoteCodes: string[];
  counts: DenomCounts;
  fractionalCents: number;
  serialSeed: string;
  concept: string;
  verifiedBy: string;
  createdAt: Timestamp | null;
}

export interface SelfEmitPreview {
  counts: DenomCounts;
  totalBills: number;
  fractionalCents: number;
  reusedAvailable: number;
  realVaultWrites: number;
  newGeneratedCount: number;
  certifiedSeedCount: number;
}

export interface AllocatedBillRow {
  index: number;
  denomination: BanknoteDenomination;
  code: string;
  origin: 'vault' | 'generated' | 'certified';
}

export interface AdminSelfEmitResult {
  txId: string;
  allocation: MintAllocation;
  updatedBanknotes: DigitalBanknote[];
  createdBanknotes: DigitalBanknote[];
}

export function computeBanknoteBreakdown(amountCents: number): {
  counts: DenomCounts;
  totalBills: number;
  fractionalCents: number;
} {
  const counts: DenomCounts = { 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
  let remainingWhole = Math.floor(Math.max(0, amountCents) / 100);
  const fractionalCents = Math.max(0, amountCents) % 100;
  let totalBills = 0;

  for (const denom of DESC_DENOMS) {
    const qty = Math.floor(remainingWhole / denom);
    if (qty > 0) {
      counts[denom] = qty;
      remainingWhole -= qty * denom;
      totalBills += qty;
    }
  }

  return { counts, totalBills, fractionalCents };
}

export function previewSelfEmitPlan(
  amountCents: number,
  existingBanknotes: DigitalBanknote[],
): SelfEmitPreview {
  const { counts, totalBills, fractionalCents } =
    computeBanknoteBreakdown(amountCents);

  const activeByDenom: DenomCounts = { 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
  for (const bill of existingBanknotes) {
    if (bill.status === 'active') {
      activeByDenom[bill.denomination] = (activeByDenom[bill.denomination] ?? 0) + 1;
    }
  }

  let budget = Math.min(totalBills, MAX_REAL_VAULT_BILLS);
  let reusedAvailable = 0;

  for (const denom of DESC_DENOMS) {
    const needed = Math.min(counts[denom], budget);
    if (needed <= 0) continue;
    const reuse = Math.min(needed, activeByDenom[denom]);
    reusedAvailable += reuse;
    budget -= needed;
  }

  const realVaultWrites = Math.min(totalBills, MAX_REAL_VAULT_BILLS);
  const newGeneratedCount = Math.max(0, realVaultWrites - reusedAvailable);
  const certifiedSeedCount = Math.max(0, totalBills - realVaultWrites);

  return {
    counts,
    totalBills,
    fractionalCents,
    reusedAvailable,
    realVaultWrites,
    newGeneratedCount,
    certifiedSeedCount,
  };
}

function generateSerialSeed(): string {
  const bytes = new Uint8Array(16);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Deterministic 32-bit FNV-1a mix used to assign a unique, reproducible
 * ED-{denom}-{8}-{4} serial ID to every bill beyond the real vault batch cap.
 */
function hashMix(seed: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function deriveCertifiedBillCode(
  seed: string,
  index: number,
  denomination: BanknoteDenomination,
): string {
  const chars: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const v = hashMix(seed, index * 31 + i * 977 + denomination * 13);
    chars.push(CODE_ALPHABET[v % CODE_ALPHABET.length]);
  }
  return `ED-${denomination}-${chars.slice(0, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function parseDenomFromCode(code: string): BanknoteDenomination {
  const parts = code.split('-');
  const num = Number(parts[1]);
  if (num === 100 || num === 50 || num === 20 || num === 10 || num === 5 || num === 1) {
    return num;
  }
  return 100;
}

/**
 * Expands a MintAllocation into the exact ordered list of individual bills
 * with their unique IDs and origin (vault reused, newly generated, or seed-certified).
 */
export function expandAllocationBills(
  allocation: MintAllocation,
): AllocatedBillRow[] {
  const rows: AllocatedBillRow[] = [];
  const usedCounts: DenomCounts = { 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 1: 0 };
  const realSeen = new Set<string>();

  allocation.realBanknoteCodes.forEach((code, idx) => {
    const denom = parseDenomFromCode(code);
    usedCounts[denom] = (usedCounts[denom] ?? 0) + 1;
    realSeen.add(code);
    rows.push({
      index: idx + 1,
      denomination: denom,
      code,
      origin: idx < allocation.reusedCount ? 'vault' : 'generated',
    });
  });

  // Remaining bills (for huge amounts > 100 bills) receive deterministic unique IDs
  let nextIdx = rows.length + 1;
  for (const denom of DESC_DENOMS) {
    const remainingForDenom = Math.max(
      0,
      (allocation.counts[denom] ?? 0) - (usedCounts[denom] ?? 0),
    );
    for (let k = 0; k < remainingForDenom; k += 1) {
      let code = deriveCertifiedBillCode(allocation.serialSeed, nextIdx, denom);
      let saltBump = 1;
      while (realSeen.has(code)) {
        code = deriveCertifiedBillCode(
          allocation.serialSeed,
          nextIdx * 1000 + saltBump,
          denom,
        );
        saltBump += 1;
      }
      rows.push({
        index: nextIdx,
        denomination: denom,
        code,
        origin: 'certified',
      });
      nextIdx += 1;
    }
  }

  return rows;
}

export async function adminEmitSelfWithBanknotes(params: {
  adminAccount: EmpireAccount;
  amountCents: number;
  concept: string;
  existingBanknotes: DigitalBanknote[];
}): Promise<AdminSelfEmitResult> {
  const { adminAccount, amountCents, concept, existingBanknotes } = params;
  const adminUid = adminAccount.ownerId;

  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents < LIMITS.AMOUNT_CENTS_MIN ||
    amountCents > LIMITS.BALANCE_CENTS_MAX
  ) {
    throw new Error('Ingresa un monto válido mayor a I$ 0.00.');
  }

  assertActionAllowed('admin_write');

  return withInFlightLock(`self-emit:${adminUid}`, async () => {
    const cleanConcept = (concept.trim() || 'Emisión verificada con billetes').slice(
      0,
      LIMITS.CONCEPT_MAX,
    );
    const noteText = cleanConcept.slice(0, 80);
    const { counts, totalBills, fractionalCents } =
      computeBanknoteBreakdown(amountCents);
    const txId = generateDocId('tx');
    const serialSeed = generateSerialSeed();

    // Build plan for up to MAX_REAL_VAULT_BILLS real Firestore banknote docs
    const activeByDenom: Record<BanknoteDenomination, DigitalBanknote[]> = {
      100: [],
      50: [],
      20: [],
      10: [],
      5: [],
      1: [],
    };
    for (const bill of existingBanknotes) {
      if (bill.status === 'active') {
        activeByDenom[bill.denomination].push(bill);
      }
    }

    const reuseCandidates: DigitalBanknote[] = [];
    const newDenomsNeeded: BanknoteDenomination[] = [];
    let realBudget = Math.min(totalBills, MAX_REAL_VAULT_BILLS);

    for (const denom of DESC_DENOMS) {
      const take = Math.min(counts[denom], realBudget);
      if (take <= 0) continue;
      const pool = activeByDenom[denom];
      const reuseSlice = pool.slice(0, take);
      reuseCandidates.push(...reuseSlice);
      const deficit = take - reuseSlice.length;
      for (let i = 0; i < deficit; i += 1) {
        newDenomsNeeded.push(denom);
      }
      realBudget -= take;
    }

    const accRef = doc(db, 'empireAccounts', adminUid);
    const txRef = doc(db, 'empireLedger', txId);
    const allocRef = doc(db, 'empireAccounts', adminUid, 'mintAllocations', txId);

    const usedCodes = new Set<string>(reuseCandidates.map((b) => b.code));
    const genCode = (denom: BanknoteDenomination): string => {
      let c = generateBanknoteCode(denom);
      while (usedCodes.has(c)) {
        c = generateBanknoteCode(denom);
      }
      usedCodes.add(c);
      return c;
    };

    const candidateNewPairs = newDenomsNeeded.map((denom) => ({
      denom,
      code: genCode(denom),
    }));

    try {
      const txResult = await runTransaction(db, async (tx) => {
        // ALL READS FIRST
        const [accSnap, reuseSnaps, newSnaps] = await Promise.all([
          tx.get(accRef),
          Promise.all(
            reuseCandidates.map((b) => tx.get(doc(db, 'banknotes', b.code))),
          ),
          Promise.all(
            candidateNewPairs.map((p) => tx.get(doc(db, 'banknotes', p.code))),
          ),
        ]);

        if (!accSnap.exists()) {
          throw new Error('Tu cuenta de Dirección no existe.');
        }
        const accData = accSnap.data();
        const nextBalance = Number(accData.balanceCents) + amountCents;
        if (nextBalance > LIMITS.BALANCE_CENTS_MAX) {
          throw new Error('El monto supera el límite máximo permitido en la cuenta.');
        }

        // Confirm which reused candidates are still active
        const confirmedReused: DigitalBanknote[] = [];
        const extraNewDenoms: BanknoteDenomination[] = [];
        reuseSnaps.forEach((snap, idx) => {
          const orig = reuseCandidates[idx];
          if (snap.exists() && snap.data().status === 'active') {
            confirmedReused.push(orig);
          } else {
            extraNewDenoms.push(orig.denomination);
          }
        });

        // Confirm generated candidates don't collide
        const confirmedNew: Array<{ denom: BanknoteDenomination; code: string }> = [];
        newSnaps.forEach((snap, idx) => {
          const pair = candidateNewPairs[idx];
          if (!snap.exists()) {
            confirmedNew.push(pair);
          } else {
            extraNewDenoms.push(pair.denom);
          }
        });

        // If any rare collision or stale active bill happened, pick fresh codes
        for (const denom of extraNewDenoms) {
          confirmedNew.push({ denom, code: genCode(denom) });
        }

        const adminLabel = `${String(accData.displayName)} (${String(accData.accountCode)})`.slice(
          0,
          80,
        );
        const realCodes = [
          ...confirmedReused.map((b) => b.code),
          ...confirmedNew.map((p) => p.code),
        ];

        // ALL WRITES
        tx.update(accRef, {
          balanceCents: nextBalance,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });

        tx.set(txRef, {
          kind: 'mint',
          fromUserId: 'BANKEMPIRE',
          fromLabel: 'Banco Central Empire',
          toUserId: adminUid,
          toLabel: adminLabel,
          participants: ['BANKEMPIRE', adminUid],
          amountCents,
          concept: cleanConcept,
          createdAt: serverTimestamp(),
        });

        confirmedReused.forEach((bill) => {
          tx.update(doc(db, 'banknotes', bill.code), {
            status: 'redeemed',
            note: noteText,
            printed: true,
            redeemedBy: adminUid,
            redeemedByName: adminLabel,
            redeemedTxId: txId,
            redeemedAt: serverTimestamp(),
          });
        });

        confirmedNew.forEach(({ denom, code }) => {
          tx.set(doc(db, 'banknotes', code), {
            code,
            denomination: denom,
            denominationCents: denom * 100,
            status: 'redeemed',
            mintedBy: adminUid,
            note: noteText,
            redeemedBy: adminUid,
            redeemedByName: adminLabel,
            redeemedTxId: txId,
            createdAt: serverTimestamp(),
            redeemedAt: serverTimestamp(),
            printed: true,
          });
        });

        tx.set(allocRef, {
          txId,
          amountCents,
          totalBills,
          reusedCount: confirmedReused.length,
          generatedCount: confirmedNew.length,
          realBanknoteCodes: realCodes,
          b100: counts[100],
          b50: counts[50],
          b20: counts[20],
          b10: counts[10],
          b5: counts[5],
          b1: counts[1],
          fractionalCents,
          serialSeed,
          concept: cleanConcept,
          verifiedBy: adminUid,
          createdAt: serverTimestamp(),
        });

        const nowTs = Timestamp.now();
        const updatedBanknotes: DigitalBanknote[] = confirmedReused.map((bill) => ({
          ...bill,
          status: 'redeemed',
          note: noteText,
          printed: true,
          redeemedBy: adminUid,
          redeemedByName: adminLabel,
          redeemedTxId: txId,
          redeemedAt: nowTs,
        }));
        const createdBanknotes: DigitalBanknote[] = confirmedNew.map(
          ({ denom, code }) => ({
            id: code,
            code,
            denomination: denom,
            denominationCents: denom * 100,
            status: 'redeemed',
            mintedBy: adminUid,
            note: noteText,
            redeemedBy: adminUid,
            redeemedByName: adminLabel,
            redeemedTxId: txId,
            createdAt: nowTs,
            redeemedAt: nowTs,
            printed: true,
          }),
        );

        const allocation: MintAllocation = {
          txId,
          amountCents,
          totalBills,
          reusedCount: confirmedReused.length,
          generatedCount: confirmedNew.length,
          realBanknoteCodes: realCodes,
          counts,
          fractionalCents,
          serialSeed,
          concept: cleanConcept,
          verifiedBy: adminUid,
          createdAt: nowTs,
        };

        return { txId, allocation, updatedBanknotes, createdBanknotes };
      });

      return txResult;
    } catch (error) {
      if (
        error instanceof Error &&
        !error.message.includes('Missing or insufficient permissions')
      ) {
        const known = ['Tu cuenta', 'El monto'];
        if (known.some((k) => error.message.startsWith(k))) throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `empireAccounts/${adminUid}/mintAllocations/${txId}`);
    }
  });
}

export async function fetchAdminMintAllocations(
  adminUid: string,
): Promise<MintAllocation[]> {
  try {
    const q = query(
      collection(db, 'empireAccounts', adminUid, 'mintAllocations'),
      orderBy('createdAt', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        txId: String(data.txId ?? d.id),
        amountCents: Number(data.amountCents ?? 0),
        totalBills: Number(data.totalBills ?? 0),
        reusedCount: Number(data.reusedCount ?? 0),
        generatedCount: Number(data.generatedCount ?? 0),
        realBanknoteCodes: Array.isArray(data.realBanknoteCodes)
          ? data.realBanknoteCodes.map(String)
          : [],
        counts: {
          100: Number(data.b100 ?? 0),
          50: Number(data.b50 ?? 0),
          20: Number(data.b20 ?? 0),
          10: Number(data.b10 ?? 0),
          5: Number(data.b5 ?? 0),
          1: Number(data.b1 ?? 0),
        },
        fractionalCents: Number(data.fractionalCents ?? 0),
        serialSeed: String(data.serialSeed ?? ''),
        concept: String(data.concept ?? ''),
        verifiedBy: String(data.verifiedBy ?? ''),
        createdAt:
          data.createdAt && typeof data.createdAt.toDate === 'function'
            ? (data.createdAt as Timestamp)
            : null,
      };
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.LIST,
      `empireAccounts/${adminUid}/mintAllocations`,
    );
  }
}
