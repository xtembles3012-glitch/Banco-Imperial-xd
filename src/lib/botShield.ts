export type BotShieldReason =
  | 'rapid_clicks'
  | 'tab_switch_flood'
  | 'server_burst'
  | 'none';

export interface BotShieldState {
  strikes: number;
  tempLockUntil: number;
  permanentlyBlocked: boolean;
  lastReason: BotShieldReason;
  lastTriggeredAt: string | null;
}

export interface ShieldViolationResult {
  mode: 'temp_lock' | 'permanent_block' | 'admin_exempt';
  reason: BotShieldReason;
  state: BotShieldState;
  simulatedMode: 'temp_lock' | 'permanent_block';
}

export const TEMP_LOCK_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const CLICK_BURST_WINDOW_MS = 2500;
const CLICK_BURST_LIMIT = 28;
const TAB_BURST_WINDOW_MS = 8000;
const TAB_BURST_LIMIT = 18;

export const BOT_REASON_LABELS: Record<BotShieldReason, string> = {
  rapid_clicks: 'Demasiados clics seguidos en poco tiempo',
  tab_switch_flood: 'Cambios de pestaña anormales o demasiado rápidos',
  server_burst: 'Intentos de saturar la tienda o el servidor',
  none: 'Ninguna infracción registrada',
};

const STORAGE_PREFIX = 'imperial_bot_shield_v1_';

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function createCleanBotShieldState(): BotShieldState {
  return {
    strikes: 0,
    tempLockUntil: 0,
    permanentlyBlocked: false,
    lastReason: 'none',
    lastTriggeredAt: null,
  };
}

export function loadBotShieldState(uid: string): BotShieldState {
  if (typeof window === 'undefined') return createCleanBotShieldState();
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return createCleanBotShieldState();
    const parsed = JSON.parse(raw) as Partial<BotShieldState>;
    const rawReason = String(parsed.lastReason ?? 'none');
    const lastReason: BotShieldReason =
      rawReason === 'rapid_clicks' ||
      rawReason === 'tab_switch_flood' ||
      rawReason === 'server_burst'
        ? rawReason
        : 'none';
    return {
      strikes:
        typeof parsed.strikes === 'number' && Number.isFinite(parsed.strikes)
          ? Math.max(0, Math.trunc(parsed.strikes))
          : 0,
      tempLockUntil:
        typeof parsed.tempLockUntil === 'number' &&
        Number.isFinite(parsed.tempLockUntil)
          ? parsed.tempLockUntil
          : 0,
      permanentlyBlocked: parsed.permanentlyBlocked === true,
      lastReason,
      lastTriggeredAt:
        typeof parsed.lastTriggeredAt === 'string'
          ? parsed.lastTriggeredAt
          : null,
    };
  } catch {
    return createCleanBotShieldState();
  }
}

export function saveBotShieldState(uid: string, state: BotShieldState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetBotShieldState(uid: string): BotShieldState {
  const clean = createCleanBotShieldState();
  saveBotShieldState(uid, clean);
  return clean;
}

export function registerShieldViolation(
  uid: string,
  reason: BotShieldReason,
  isAdmin: boolean,
): ShieldViolationResult {
  const current = loadBotShieldState(uid);
  const simulatedMode: 'temp_lock' | 'permanent_block' =
    current.strikes >= 1 ? 'permanent_block' : 'temp_lock';

  if (isAdmin) {
    return {
      mode: 'admin_exempt',
      reason,
      state: current,
      simulatedMode,
    };
  }

  const now = Date.now();
  // Do not stack strike 2 while already inside the very same active 5-minute lock window
  if (current.permanentlyBlocked) {
    return {
      mode: 'permanent_block',
      reason,
      state: current,
      simulatedMode: 'permanent_block',
    };
  }
  if (current.tempLockUntil > now) {
    return {
      mode: 'temp_lock',
      reason,
      state: current,
      simulatedMode: 'temp_lock',
    };
  }

  if (current.strikes === 0) {
    const next: BotShieldState = {
      strikes: 1,
      tempLockUntil: now + TEMP_LOCK_DURATION_MS,
      permanentlyBlocked: false,
      lastReason: reason,
      lastTriggeredAt: new Date(now).toISOString(),
    };
    saveBotShieldState(uid, next);
    return {
      mode: 'temp_lock',
      reason,
      state: next,
      simulatedMode: 'temp_lock',
    };
  }

  // Repeat violation after prior 5-minute lock -> permanent access denial
  const next: BotShieldState = {
    strikes: current.strikes + 1,
    tempLockUntil: 0,
    permanentlyBlocked: true,
    lastReason: reason,
    lastTriggeredAt: new Date(now).toISOString(),
  };
  saveBotShieldState(uid, next);
  return {
    mode: 'permanent_block',
    reason,
    state: next,
    simulatedMode: 'permanent_block',
  };
}

let inAppTabTimestamps: number[] = [];
let activeTabMonitorCallback: ((reason: BotShieldReason) => void) | null = null;

export function recordInAppTabSwitch(): void {
  if (!activeTabMonitorCallback) return;
  const now = Date.now();
  inAppTabTimestamps = [
    ...inAppTabTimestamps.filter((t) => now - t <= TAB_BURST_WINDOW_MS),
    now,
  ];
  if (inAppTabTimestamps.length >= TAB_BURST_LIMIT) {
    inAppTabTimestamps = [];
    activeTabMonitorCallback('tab_switch_flood');
  }
}

export function attachBotBehaviorMonitor(options: {
  uid: string;
  isAdmin: boolean;
  onViolation: (result: ShieldViolationResult) => void;
}): () => void {
  if (typeof window === 'undefined') return () => {};

  let clickTimes: number[] = [];
  let visibilityTimes: number[] = [];
  let lastTriggerAt = 0;

  const fire = (reason: BotShieldReason) => {
    const now = Date.now();
    // Avoid double-firing within 2 seconds during rapid test/spam bursts
    if (now - lastTriggerAt < 2000) return;
    lastTriggerAt = now;
    const result = registerShieldViolation(options.uid, reason, options.isAdmin);
    options.onViolation(result);
  };

  activeTabMonitorCallback = (reason) => fire(reason);

  const onClick = () => {
    const now = Date.now();
    clickTimes = [
      ...clickTimes.filter((t) => now - t <= CLICK_BURST_WINDOW_MS),
      now,
    ];
    if (clickTimes.length >= CLICK_BURST_LIMIT) {
      clickTimes = [];
      fire('rapid_clicks');
    }
  };

  const onVisibilityChange = () => {
    const now = Date.now();
    visibilityTimes = [
      ...visibilityTimes.filter((t) => now - t <= TAB_BURST_WINDOW_MS),
      now,
    ];
    if (visibilityTimes.length >= TAB_BURST_LIMIT) {
      visibilityTimes = [];
      fire('tab_switch_flood');
    }
  };

  window.addEventListener('click', onClick, { passive: true, capture: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    if (activeTabMonitorCallback) {
      activeTabMonitorCallback = null;
    }
    inAppTabTimestamps = [];
    window.removeEventListener('click', onClick, { capture: true });
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
