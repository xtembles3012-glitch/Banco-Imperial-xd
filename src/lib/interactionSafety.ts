export type PaceLabel = 'rapido' | 'normal' | 'pausado' | 'sin_datos';
export type DeclaredAgeRange = 'menor_13' | '13_a_17' | '18_mas' | 'no_indicar' | '';
export type DeviceChoice = 'telefono' | 'mouse' | 'trackpad' | 'tablet' | '';
export type ReadingComfort = 'rapido' | 'normal' | 'mas_tiempo' | '';

export interface InteractionPaceProfile {
  enabled: boolean;
  avgSpeedPxPerSec: number;
  speedSamples: number;
  avgClickIntervalMs: number;
  clickSamples: number;
  totalReadingSeconds: number;
  lastReadingSeconds: number;
  paceLabel: PaceLabel;
  declaredAgeRange: DeclaredAgeRange;
  deviceType: DeviceChoice;
  readingComfort: ReadingComfort;
  extraConfirmations: boolean;
  questionnaireCompletedAt: string | null;
  reviewNoticeDismissed: boolean;
  updatedAt: string;
}

export const PACE_LABELS: Record<PaceLabel, string> = {
  rapido: 'Rápido',
  normal: 'Normal',
  pausado: 'Pausado',
  sin_datos: 'Sin datos aún',
};

export const AGE_RANGE_LABELS: Record<Exclude<DeclaredAgeRange, ''>, string> = {
  menor_13: 'Menor de 13 años',
  '13_a_17': '13 a 17 años',
  '18_mas': '18 años o más',
  no_indicar: 'Prefiero no decir',
};

export const DEVICE_LABELS: Record<Exclude<DeviceChoice, ''>, string> = {
  telefono: 'Teléfono táctil',
  mouse: 'Computadora con mouse',
  trackpad: 'Laptop con trackpad',
  tablet: 'Tablet',
};

export const READING_COMFORT_LABELS: Record<Exclude<ReadingComfort, ''>, string> = {
  rapido: 'Leo rápido en pantalla',
  normal: 'Ritmo normal',
  mas_tiempo: 'Prefiero más tiempo para leer',
};

const STORAGE_PREFIX = 'imperial_pace_v1_';

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

export function createEmptyPaceProfile(): InteractionPaceProfile {
  return {
    enabled: true,
    avgSpeedPxPerSec: 0,
    speedSamples: 0,
    avgClickIntervalMs: 0,
    clickSamples: 0,
    totalReadingSeconds: 0,
    lastReadingSeconds: 0,
    paceLabel: 'sin_datos',
    declaredAgeRange: '',
    deviceType: '',
    readingComfort: '',
    extraConfirmations: false,
    questionnaireCompletedAt: null,
    reviewNoticeDismissed: false,
    updatedAt: new Date().toISOString(),
  };
}

export function computePaceLabel(
  avgSpeedPxPerSec: number,
  avgClickIntervalMs: number,
  samples: number,
): PaceLabel {
  if (samples < 3) return 'sin_datos';
  const fastMove = avgSpeedPxPerSec >= 650;
  const slowMove = avgSpeedPxPerSec > 0 && avgSpeedPxPerSec < 220;
  const fastClick = avgClickIntervalMs > 0 && avgClickIntervalMs < 1100;
  const slowClick = avgClickIntervalMs >= 3200;

  if (fastMove || fastClick) return 'rapido';
  if (slowMove && (slowClick || avgClickIntervalMs === 0)) return 'pausado';
  return 'normal';
}

export function loadPaceProfile(uid: string): InteractionPaceProfile {
  if (typeof window === 'undefined' || !uid) return createEmptyPaceProfile();
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return createEmptyPaceProfile();
    const parsed = JSON.parse(raw) as Partial<InteractionPaceProfile>;
    const base = createEmptyPaceProfile();
    const merged: InteractionPaceProfile = {
      enabled: parsed.enabled !== false,
      avgSpeedPxPerSec: Math.max(0, Number(parsed.avgSpeedPxPerSec) || 0),
      speedSamples: Math.max(0, Math.trunc(Number(parsed.speedSamples) || 0)),
      avgClickIntervalMs: Math.max(0, Number(parsed.avgClickIntervalMs) || 0),
      clickSamples: Math.max(0, Math.trunc(Number(parsed.clickSamples) || 0)),
      totalReadingSeconds: Math.max(0, Number(parsed.totalReadingSeconds) || 0),
      lastReadingSeconds: Math.max(0, Number(parsed.lastReadingSeconds) || 0),
      paceLabel: base.paceLabel,
      declaredAgeRange:
        parsed.declaredAgeRange === 'menor_13' ||
        parsed.declaredAgeRange === '13_a_17' ||
        parsed.declaredAgeRange === '18_mas' ||
        parsed.declaredAgeRange === 'no_indicar'
          ? parsed.declaredAgeRange
          : '',
      deviceType:
        parsed.deviceType === 'telefono' ||
        parsed.deviceType === 'mouse' ||
        parsed.deviceType === 'trackpad' ||
        parsed.deviceType === 'tablet'
          ? parsed.deviceType
          : '',
      readingComfort:
        parsed.readingComfort === 'rapido' ||
        parsed.readingComfort === 'normal' ||
        parsed.readingComfort === 'mas_tiempo'
          ? parsed.readingComfort
          : '',
      extraConfirmations: parsed.extraConfirmations === true,
      questionnaireCompletedAt:
        typeof parsed.questionnaireCompletedAt === 'string'
          ? parsed.questionnaireCompletedAt
          : null,
      reviewNoticeDismissed: parsed.reviewNoticeDismissed === true,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
    merged.paceLabel = computePaceLabel(
      merged.avgSpeedPxPerSec,
      merged.avgClickIntervalMs,
      merged.speedSamples + merged.clickSamples,
    );
    return merged;
  } catch {
    return createEmptyPaceProfile();
  }
}

export function savePaceProfile(
  uid: string,
  profile: InteractionPaceProfile,
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const next: InteractionPaceProfile = {
      ...profile,
      paceLabel: computePaceLabel(
        profile.avgSpeedPxPerSec,
        profile.avgClickIntervalMs,
        profile.speedSamples + profile.clickSamples,
      ),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey(uid), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetPaceProfile(uid: string): InteractionPaceProfile {
  const empty = createEmptyPaceProfile();
  savePaceProfile(uid, empty);
  return empty;
}

export function attachInteractionPaceTracker(
  uid: string,
  onSnapshot?: (profile: InteractionPaceProfile) => void,
): () => void {
  if (typeof window === 'undefined' || !uid) return () => {};

  let profile = loadPaceProfile(uid);
  let lastMove: { x: number; y: number; t: number } | null = null;
  let lastClickAt = 0;
  let saveTimer: number | null = null;

  const scheduleSave = () => {
    if (saveTimer !== null) return;
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      profile.paceLabel = computePaceLabel(
        profile.avgSpeedPxPerSec,
        profile.avgClickIntervalMs,
        profile.speedSamples + profile.clickSamples,
      );
      savePaceProfile(uid, profile);
      onSnapshot?.({ ...profile });
    }, 2500);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!profile.enabled) return;
    const now = performance.now();
    if (!lastMove) {
      lastMove = { x: e.clientX, y: e.clientY, t: now };
      return;
    }
    const dtMs = now - lastMove.t;
    if (dtMs < 140) return;

    const dx = e.clientX - lastMove.x;
    const dy = e.clientY - lastMove.y;
    const dist = Math.hypot(dx, dy);
    lastMove = { x: e.clientX, y: e.clientY, t: now };

    if (dist < 4 || dtMs > 4000) return;
    const speed = Math.min(4000, dist / (dtMs / 1000));
    const n = Math.min(profile.speedSamples, 199);
    profile.avgSpeedPxPerSec =
      n === 0 ? speed : (profile.avgSpeedPxPerSec * n + speed) / (n + 1);
    profile.speedSamples = Math.min(9999, profile.speedSamples + 1);
    scheduleSave();
  };

  const onPointerDown = () => {
    if (!profile.enabled) return;
    const now = performance.now();
    if (lastClickAt > 0) {
      const intervalMs = now - lastClickAt;
      if (intervalMs >= 150 && intervalMs <= 15000) {
        const n = Math.min(profile.clickSamples, 199);
        profile.avgClickIntervalMs =
          n === 0
            ? intervalMs
            : (profile.avgClickIntervalMs * n + intervalMs) / (n + 1);
        profile.clickSamples = Math.min(9999, profile.clickSamples + 1);
        scheduleSave();
      }
    }
    lastClickAt = now;
  };

  const flush = () => {
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    savePaceProfile(uid, profile);
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pagehide', flush);

  return () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pagehide', flush);
    flush();
  };
}
