import type { BanknoteDenomination } from '../types';
import { BANKNOTE_DENOMINATIONS } from './validation';

export type AutoMintSpeedId = 'slow' | 'normal' | 'fast' | 'turbo';

export interface AutoMintSpeed {
  id: AutoMintSpeedId;
  label: string;
  detail: string;
  batchSize: number;
  intervalMs: number;
}

export const AUTO_MINT_SPEEDS: readonly AutoMintSpeed[] = [
  { id: 'slow', label: 'Lenta', detail: '1 / 3s', batchSize: 1, intervalMs: 3000 },
  { id: 'normal', label: 'Normal', detail: '1 / 1.5s', batchSize: 1, intervalMs: 1500 },
  { id: 'fast', label: 'Rápida', detail: '1 / 0.7s', batchSize: 1, intervalMs: 700 },
  { id: 'turbo', label: 'Turbo', detail: '5 / 0.5s', batchSize: 5, intervalMs: 500 },
];

export interface AutoMintJob {
  adminUid: string;
  denomination: BanknoteDenomination;
  note: string;
  speedId: AutoMintSpeedId;
  target: number;
  done: number;
  running: boolean;
  lastBatchCodes: string[];
  error: string;
  startedAt: number;
}

export interface AutoMintController {
  running: boolean;
  denomination: BanknoteDenomination | null;
  speedId: AutoMintSpeedId;
  done: number;
  target: number;
  error: string;
  lastBatchCodes: string[];
  lastCompletedCode: string | null;
  start: (params: {
    denomination: BanknoteDenomination;
    note: string;
    speedId: AutoMintSpeedId;
    target: number;
  }) => void;
  stop: () => void;
  clearError: () => void;
}

const STORAGE_KEY = 'empire-bank-auto-mint-job-v1';
const MAX_STORED_CODES = 200;

export function getAutoMintSpeed(speedId: AutoMintSpeedId): AutoMintSpeed {
  return AUTO_MINT_SPEEDS.find((s) => s.id === speedId) ?? AUTO_MINT_SPEEDS[1];
}

export function loadAutoMintJob(adminUid: string): AutoMintJob | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoMintJob>;
    if (!parsed || parsed.adminUid !== adminUid) return null;

    const denom = Number(parsed.denomination);
    if (!(BANKNOTE_DENOMINATIONS as readonly number[]).includes(denom)) {
      return null;
    }

    const speedId: AutoMintSpeedId =
      parsed.speedId === 'slow' ||
      parsed.speedId === 'normal' ||
      parsed.speedId === 'fast' ||
      parsed.speedId === 'turbo'
        ? parsed.speedId
        : 'normal';

    const target = Math.floor(Number(parsed.target));
    const done = Math.max(0, Math.floor(Number(parsed.done) || 0));
    if (!Number.isSafeInteger(target) || target < 1) return null;
    if (done >= target || parsed.running !== true) return null;

    const codes = Array.isArray(parsed.lastBatchCodes)
      ? parsed.lastBatchCodes
          .filter((c): c is string => typeof c === 'string' && c.length > 0)
          .slice(-MAX_STORED_CODES)
      : [];

    return {
      adminUid,
      denomination: denom as BanknoteDenomination,
      note: typeof parsed.note === 'string' ? parsed.note.slice(0, 80) : '',
      speedId,
      target,
      done,
      running: true,
      lastBatchCodes: codes,
      error: '',
      startedAt: Number(parsed.startedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveAutoMintJob(job: AutoMintJob): void {
  try {
    const trimmed: AutoMintJob = {
      ...job,
      lastBatchCodes: job.lastBatchCodes.slice(-MAX_STORED_CODES),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAutoMintJob(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
