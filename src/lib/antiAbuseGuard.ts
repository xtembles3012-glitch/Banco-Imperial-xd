import { formatEmpire, LIMITS } from './validation';
import { triggerSecurityLockout } from './reloadGuard';

export type GuardedAction =
  | 'lookup'
  | 'verify'
  | 'transfer'
  | 'card_charge'
  | 'card_settings'
  | 'purchase'
  | 'redeem'
  | 'profile'
  | 'account_open'
  | 'admin_write';

interface ActionRule {
  label: string;
  minIntervalMs: number;
  burstWindowMs: number;
  burstLimit: number;
  sustainedWindowMs: number;
  sustainedLimit: number;
  countsTowardGlobalBurst: boolean;
}

const ACTION_RULES: Record<GuardedAction, ActionRule> = {
  lookup: {
    label: 'búsquedas de códigos',
    minIntervalMs: 500,
    burstWindowMs: 20_000,
    burstLimit: 12,
    sustainedWindowMs: 120_000,
    sustainedLimit: 30,
    countsTowardGlobalBurst: true,
  },
  verify: {
    label: 'verificaciones de billetes',
    minIntervalMs: 500,
    burstWindowMs: 20_000,
    burstLimit: 15,
    sustainedWindowMs: 120_000,
    sustainedLimit: 35,
    countsTowardGlobalBurst: true,
  },
  transfer: {
    label: 'pagos entre cuentas',
    minIntervalMs: 4_000,
    burstWindowMs: 30_000,
    burstLimit: 3,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 8,
    countsTowardGlobalBurst: true,
  },
  card_charge: {
    label: 'cobros con tarjeta QR',
    minIntervalMs: 4_000,
    burstWindowMs: 30_000,
    burstLimit: 3,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 10,
    countsTowardGlobalBurst: true,
  },
  card_settings: {
    label: 'cambios de tarjeta',
    minIntervalMs: 1_000,
    burstWindowMs: 60_000,
    burstLimit: 8,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 20,
    countsTowardGlobalBurst: true,
  },
  purchase: {
    label: 'compras en tienda',
    minIntervalMs: 4_000,
    burstWindowMs: 30_000,
    burstLimit: 3,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 8,
    countsTowardGlobalBurst: true,
  },
  redeem: {
    label: 'canjes de billetes',
    minIntervalMs: 3_000,
    burstWindowMs: 30_000,
    burstLimit: 4,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 10,
    countsTowardGlobalBurst: true,
  },
  profile: {
    label: 'cambios de perfil',
    minIntervalMs: 5_000,
    burstWindowMs: 60_000,
    burstLimit: 3,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 6,
    countsTowardGlobalBurst: true,
  },
  account_open: {
    label: 'aperturas de cuenta',
    minIntervalMs: 5_000,
    burstWindowMs: 60_000,
    burstLimit: 2,
    sustainedWindowMs: 5 * 60_000,
    sustainedLimit: 4,
    countsTowardGlobalBurst: true,
  },
  admin_write: {
    label: 'operaciones administrativas',
    minIntervalMs: 500,
    burstWindowMs: 30_000,
    burstLimit: 12,
    sustainedWindowMs: 2 * 60_000,
    sustainedLimit: 35,
    countsTowardGlobalBurst: false,
  },
};

const ABUSE_STORAGE_KEY = 'empire_anti_abuse_v1';
const GLOBAL_BURST_WINDOW_MS = 15_000;
const GLOBAL_BURST_LIMIT = 30;
const TRANSFER_VOLUME_WINDOW_MS = 10 * 60_000;
const VIOLATION_WINDOW_MS = 2 * 60_000;
const VIOLATION_LOCK_THRESHOLD = 5;

interface TransferVolumeEntry {
  at: number;
  cents: number;
}

interface StoredAbuseState {
  actions: Partial<Record<GuardedAction, number[]>>;
  globalOps: number[];
  transferVolume: TransferVolumeEntry[];
  violations: number[];
}

const DEFAULT_ABUSE_STATE: StoredAbuseState = {
  actions: {},
  globalOps: [],
  transferVolume: [],
  violations: [],
};

const inFlightActions = new Set<string>();
let adminBypassEnabled = false;

export function setAntiAbuseAdminBypass(enabled: boolean): void {
  adminBypassEnabled = enabled;
}

function readAbuseState(): StoredAbuseState {
  try {
    const raw = localStorage.getItem(ABUSE_STORAGE_KEY);
    if (!raw) return { actions: {}, globalOps: [], transferVolume: [], violations: [] };
    const parsed = JSON.parse(raw) as Partial<StoredAbuseState>;
    return {
      actions:
        parsed.actions && typeof parsed.actions === 'object'
          ? parsed.actions
          : {},
      globalOps: Array.isArray(parsed.globalOps)
        ? parsed.globalOps.filter((n) => typeof n === 'number' && Number.isFinite(n))
        : [],
      transferVolume: Array.isArray(parsed.transferVolume)
        ? parsed.transferVolume.filter(
            (e) =>
              e &&
              typeof e.at === 'number' &&
              Number.isFinite(e.at) &&
              typeof e.cents === 'number' &&
              Number.isFinite(e.cents) &&
              e.cents > 0,
          )
        : [],
      violations: Array.isArray(parsed.violations)
        ? parsed.violations.filter((n) => typeof n === 'number' && Number.isFinite(n))
        : [],
    };
  } catch {
    return { ...DEFAULT_ABUSE_STATE, actions: {}, globalOps: [], transferVolume: [], violations: [] };
  }
}

function writeAbuseState(state: StoredAbuseState): void {
  try {
    localStorage.setItem(ABUSE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function registerViolation(
  state: StoredAbuseState,
  now: number,
  reason: 'traffic_flood' | 'high_volume_abuse',
): boolean {
  if (adminBypassEnabled) {
    return false;
  }
  const recent = [
    ...state.violations.filter((t) => now - t <= VIOLATION_WINDOW_MS && t <= now),
    now,
  ];
  state.violations = recent;
  writeAbuseState(state);
  if (recent.length >= VIOLATION_LOCK_THRESHOLD) {
    state.violations = [];
    writeAbuseState(state);
    triggerSecurityLockout(reason);
    return true;
  }
  return false;
}

/**
 * Enforces sliding-window per-action rate limits, minimum cooldowns, and a
 * global burst circuit breaker to protect Firestore from flood / DoS loops.
 */
export function assertActionAllowed(action: GuardedAction): void {
  const rule = ACTION_RULES[action];
  const now = Date.now();
  const state = readAbuseState();

  const existing = Array.isArray(state.actions[action])
    ? state.actions[action]!.filter(
        (t) => typeof t === 'number' && now - t <= rule.sustainedWindowMs && t <= now,
      )
    : [];

  // 1. Minimum spacing between repeated identical requests
  const lastAt = existing.length > 0 ? Math.max(...existing) : 0;
  if (lastAt > 0 && now - lastAt < rule.minIntervalMs) {
    const waitSec = Math.max(1, Math.ceil((rule.minIntervalMs - (now - lastAt)) / 1000));
    const locked = registerViolation(state, now, 'traffic_flood');
    if (locked) {
      throw new Error(
        'Bloqueo de seguridad activado por intentos continuos de saturación.',
      );
    }
    throw new Error(
      `Demasiadas ${rule.label} seguidas. Espera ${waitSec}s antes de reintentar.`,
    );
  }

  // 2. Per-action burst limit
  const burstCount = existing.filter((t) => now - t <= rule.burstWindowMs).length;
  if (burstCount >= rule.burstLimit) {
    const locked = registerViolation(state, now, 'traffic_flood');
    if (locked) {
      throw new Error(
        'Bloqueo de seguridad activado por actividad excesiva hacia el servidor.',
      );
    }
    throw new Error(
      `Límite temporal alcanzado para ${rule.label}. Espera unos segundos.`,
    );
  }

  // 3. Per-action sustained limit
  if (existing.length >= rule.sustainedLimit) {
    const locked = registerViolation(state, now, 'traffic_flood');
    if (locked) {
      throw new Error(
        'Bloqueo de seguridad activado por saturación sostenida de solicitudes.',
      );
    }
    throw new Error(
      `Superaste el límite seguro de ${rule.label}. Intenta de nuevo en unos minutos.`,
    );
  }

  // 4. Global client request burst circuit breaker (immediate lockout on spam floods)
  const recentGlobal = state.globalOps.filter(
    (t) => now - t <= GLOBAL_BURST_WINDOW_MS && t <= now,
  );
  if (
    !adminBypassEnabled &&
    rule.countsTowardGlobalBurst &&
    recentGlobal.length >= GLOBAL_BURST_LIMIT
  ) {
    state.globalOps = [];
    writeAbuseState(state);
    triggerSecurityLockout('traffic_flood');
    throw new Error(
      'Protección anti-saturación activada: acceso suspendido temporalmente.',
    );
  }

  state.actions[action] = [...existing, now];
  state.globalOps = rule.countsTowardGlobalBurst
    ? [...recentGlobal, now]
    : recentGlobal;
  writeAbuseState(state);
}

/**
 * Prevents continuous drains of massive sums within a rolling 10-minute window.
 */
export function assertTransferVolumeAllowed(amountCents: number): void {
  if (amountCents > LIMITS.STUDENT_PAYMENT_MAX_CENTS) {
    throw new Error(
      `Por seguridad, el máximo por pago entre estudiantes es ${formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)}.`,
    );
  }

  const now = Date.now();
  const state = readAbuseState();
  const recent = state.transferVolume.filter(
    (e) => now - e.at <= TRANSFER_VOLUME_WINDOW_MS && e.at <= now,
  );
  const usedCents = recent.reduce((acc, e) => acc + e.cents, 0);

  if (usedCents + amountCents > LIMITS.STUDENT_TRANSFER_WINDOW_MAX_CENTS) {
    const locked = registerViolation(state, now, 'high_volume_abuse');
    if (locked) {
      throw new Error(
        'Bloqueo de seguridad activado por envíos masivos continuos.',
      );
    }
    const remaining = Math.max(
      0,
      LIMITS.STUDENT_TRANSFER_WINDOW_MAX_CENTS - usedCents,
    );
    throw new Error(
      `Límite de seguridad de ${formatEmpire(LIMITS.STUDENT_TRANSFER_WINDOW_MAX_CENTS)} cada 10 minutos alcanzado (disponible ahora: ${formatEmpire(remaining)}).`,
    );
  }
}

export function recordTransferVolume(amountCents: number): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return;
  const now = Date.now();
  const state = readAbuseState();
  const recent = state.transferVolume.filter(
    (e) => now - e.at <= TRANSFER_VOLUME_WINDOW_MS && e.at <= now,
  );
  state.transferVolume = [...recent, { at: now, cents: amountCents }];
  writeAbuseState(state);
}

export function getRemainingTransferWindowCents(): number {
  const now = Date.now();
  const state = readAbuseState();
  const usedCents = state.transferVolume
    .filter((e) => now - e.at <= TRANSFER_VOLUME_WINDOW_MS && e.at <= now)
    .reduce((acc, e) => acc + e.cents, 0);
  return Math.max(0, LIMITS.STUDENT_TRANSFER_WINDOW_MAX_CENTS - usedCents);
}

/**
 * Guarantees only one identical mutation runs at a time per client session,
 * blocking rapid double-click / race-condition floods.
 */
export async function withInFlightLock<T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  if (inFlightActions.has(key)) {
    throw new Error('Ya hay una operación igual en curso. Espera un momento.');
  }
  inFlightActions.add(key);
  try {
    return await task();
  } finally {
    inFlightActions.delete(key);
  }
}
