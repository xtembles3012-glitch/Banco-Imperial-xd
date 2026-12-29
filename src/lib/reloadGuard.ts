const RELOAD_GUARD_KEY = 'empire_reload_guard_v1';

// Thresholds tuned so normal navigation never triggers a lockout, while rapid spam does
const RELOAD_BURST_WINDOW_MS = 20_000;
const RELOAD_BURST_LIMIT = 10;
const RELOAD_SUSTAINED_WINDOW_MS = 60_000;
const RELOAD_SUSTAINED_LIMIT = 20;
const CAPTCHA_TRUST_TTL_MS = 24 * 60 * 60 * 1000; // Remember verification for 24 hours

// Progressive cooldown steps when a user repeatedly abuses page reloads
const LOCK_STEPS_MS = [
  5 * 60_000,
  10 * 60_000,
  20 * 60_000,
  30 * 60_000,
] as const;

export type LockoutReason =
  | 'reload_flood'
  | 'traffic_flood'
  | 'high_volume_abuse';

export const LOCKOUT_EVENT_NAME = 'empire:security-lockout';

interface StoredReloadState {
  loads: number[];
  lockUntil: number;
  lockLevel: number;
  lockedAttempts: number;
  lockReason?: LockoutReason;
  verifiedAt?: number;
}

export type EntryGateState =
  | {
      status: 'locked';
      lockUntil: number;
      lockLevel: number;
      extended: boolean;
      reason: LockoutReason;
    }
  | { status: 'captcha'; reason: 'entry' | 'post_lock' }
  | { status: 'allowed' };

const DEFAULT_STATE: StoredReloadState = {
  loads: [],
  lockUntil: 0,
  lockLevel: 0,
  lockedAttempts: 0,
};

function readState(): StoredReloadState {
  try {
    const raw = localStorage.getItem(RELOAD_GUARD_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<StoredReloadState>;
    return {
      loads: Array.isArray(parsed.loads)
        ? parsed.loads.filter((n) => typeof n === 'number' && Number.isFinite(n))
        : [],
      lockUntil:
        typeof parsed.lockUntil === 'number' && Number.isFinite(parsed.lockUntil)
          ? parsed.lockUntil
          : 0,
      lockLevel:
        typeof parsed.lockLevel === 'number' && Number.isInteger(parsed.lockLevel)
          ? Math.max(0, parsed.lockLevel)
          : 0,
      lockedAttempts:
        typeof parsed.lockedAttempts === 'number' &&
        Number.isInteger(parsed.lockedAttempts)
          ? Math.max(0, parsed.lockedAttempts)
          : 0,
      lockReason:
        parsed.lockReason === 'traffic_flood' ||
        parsed.lockReason === 'high_volume_abuse' ||
        parsed.lockReason === 'reload_flood'
          ? parsed.lockReason
          : 'reload_flood',
      verifiedAt:
        typeof parsed.verifiedAt === 'number' && Number.isFinite(parsed.verifiedAt)
          ? parsed.verifiedAt
          : 0,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function writeState(state: StoredReloadState): void {
  try {
    localStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function clearExpiredLockout(): void {
  const state = readState();
  if (state.lockUntil > 0 && Date.now() >= state.lockUntil) {
    writeState({
      loads: [],
      lockUntil: 0,
      lockLevel: state.lockLevel,
      lockedAttempts: 0,
      lockReason: 'reload_flood',
      verifiedAt: 0,
    });
  }
}

export function markEntryVerified(): void {
  const state = readState();
  writeState({
    ...state,
    verifiedAt: Date.now(),
  });
}

export function triggerSecurityLockout(
  reason: LockoutReason = 'traffic_flood',
): { lockUntil: number; lockLevel: number; reason: LockoutReason } {
  const now = Date.now();
  const state = readState();
  const nextLevel =
    state.lockUntil > 0
      ? Math.min(LOCK_STEPS_MS.length - 1, state.lockLevel + 1)
      : 0;
  const lockUntil = Math.max(state.lockUntil, now + LOCK_STEPS_MS[nextLevel]);

  writeState({
    loads: [],
    lockUntil,
    lockLevel: nextLevel,
    lockedAttempts: 0,
    lockReason: reason,
    verifiedAt: 0,
  });

  evaluatedResult = {
    status: 'locked',
    lockUntil,
    lockLevel: nextLevel,
    extended: state.lockUntil > now,
    reason,
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(LOCKOUT_EVENT_NAME, {
        detail: { lockUntil, lockLevel: nextLevel, reason },
      }),
    );
  }

  return { lockUntil, lockLevel: nextLevel, reason };
}

export function formatLockCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

let evaluatedResult: EntryGateState | null = null;

/**
 * Evaluates page reload velocity once per actual browser load (immune to
 * React StrictMode double-mounts). Triggers a persistent cooldown lockout
 * when rapid reload abuse is detected so Firestore quota stays protected.
 */
export function evaluatePageLoadGuard(): EntryGateState {
  if (evaluatedResult) return evaluatedResult;

  const now = Date.now();
  const state = readState();

  // Already locked out: keep blocked and escalate if user keeps forcing reloads
  if (state.lockUntil > now) {
    const nextLockedAttempts = state.lockedAttempts + 1;
    let nextLevel = state.lockLevel;
    let nextLockUntil = state.lockUntil;
    let extended = false;

    if (nextLockedAttempts >= 3) {
      nextLevel = Math.min(LOCK_STEPS_MS.length - 1, state.lockLevel + 1);
      nextLockUntil = Math.max(state.lockUntil, now + LOCK_STEPS_MS[nextLevel]);
      extended = true;
    }

    const reason: LockoutReason = state.lockReason ?? 'reload_flood';
    writeState({
      loads: [],
      lockUntil: nextLockUntil,
      lockLevel: nextLevel,
      lockedAttempts: extended ? 0 : nextLockedAttempts,
      lockReason: reason,
    });

    evaluatedResult = {
      status: 'locked',
      lockUntil: nextLockUntil,
      lockLevel: nextLevel,
      extended,
      reason,
    };
    return evaluatedResult;
  }

  // Track recent loads inside the sustained sliding window
  const recentLoads = [
    ...state.loads.filter((t) => now - t <= RELOAD_SUSTAINED_WINDOW_MS && t <= now),
    now,
  ];
  const burstCount = recentLoads.filter(
    (t) => now - t <= RELOAD_BURST_WINDOW_MS,
  ).length;
  const sustainedCount = recentLoads.length;

  if (burstCount >= RELOAD_BURST_LIMIT || sustainedCount >= RELOAD_SUSTAINED_LIMIT) {
    const nextLevel =
      state.lockUntil > 0
        ? Math.min(LOCK_STEPS_MS.length - 1, state.lockLevel + 1)
        : 0;
    const lockUntil = now + LOCK_STEPS_MS[nextLevel];

    writeState({
      loads: [],
      lockUntil,
      lockLevel: nextLevel,
      lockedAttempts: 0,
      lockReason: 'reload_flood',
    });

    evaluatedResult = {
      status: 'locked',
      lockUntil,
      lockLevel: nextLevel,
      extended: false,
      reason: 'reload_flood',
    };
    return evaluatedResult;
  }

  const hadPreviousLock = state.lockUntil > 0;
  const trustedRecently =
    !hadPreviousLock &&
    typeof state.verifiedAt === 'number' &&
    state.verifiedAt > 0 &&
    now - state.verifiedAt < CAPTCHA_TRUST_TTL_MS;

  writeState({
    loads: recentLoads,
    lockUntil: 0,
    lockLevel: hadPreviousLock ? state.lockLevel : 0,
    lockedAttempts: 0,
    verifiedAt: trustedRecently ? state.verifiedAt : 0,
  });

  if (trustedRecently) {
    evaluatedResult = { status: 'allowed' };
    return evaluatedResult;
  }

  evaluatedResult = {
    status: 'captcha',
    reason: hadPreviousLock ? 'post_lock' : 'entry',
  };
  return evaluatedResult;
}
