import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  clearExpiredLockout,
  evaluatePageLoadGuard,
  formatLockCountdown,
  LOCKOUT_EVENT_NAME,
  markEntryVerified,
  type EntryGateState,
  type LockoutReason,
} from '../lib/reloadGuard';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';
import { LegalTrustFooter } from './LegalTrustFooter';

const LazyApp = lazy(() => import('../App.tsx'));

const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CAPTCHA_LENGTH = 7;
const MAX_CAPTCHA_ATTEMPTS = 5;
const CAPTCHA_TTL_MS = 5 * 60_000; // Code lasts 5 minutes so it doesn't keep rotating
const MIN_HUMAN_MS = 1_200; // Instant submits (< 1.2s) are rejected as automated

interface CaptchaChallenge {
  id: number;
  issuedAt: number;
  expiresAt: number;
  visualCode: string;
  salt: string;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
}

function randomInt(min: number, max: number): number {
  const span = max - min + 1;
  const b = randomBytes(2);
  const val = (b[0] << 8) | b[1];
  return min + (val % span);
}

function generateChallenge(prevId = 0): CaptchaChallenge {
  const codeBytes = randomBytes(CAPTCHA_LENGTH);
  let visualCode = '';
  for (let i = 0; i < CAPTCHA_LENGTH; i += 1) {
    visualCode += CAPTCHA_ALPHABET[codeBytes[i] % CAPTCHA_ALPHABET.length];
  }

  const saltBytes = randomBytes(8);
  const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();

  return {
    id: prevId + 1,
    issuedAt: now,
    expiresAt: now + CAPTCHA_TTL_MS,
    visualCode,
    salt,
  };
}

async function digestAnswer(salt: string, visual: string): Promise<string> {
  const payload = `${salt}:${visual}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const buf = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Simple non-subtle fallback hash
  let h = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fb-${(h >>> 0).toString(16)}`;
}

/**
 * Applies a subtle pixel-level wave warp across the canvas to defeat straight-line
 * OCR segmentation while keeping characters readable for human eyes.
 */
function applyWaveWarp(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const src = ctx.getImageData(0, 0, w, h);
  const dst = ctx.createImageData(w, h);
  const s = src.data;
  const d = dst.data;

  const phaseX = Math.random() * Math.PI * 2;
  const phaseY = Math.random() * Math.PI * 2;
  const ampY = 2.0 + Math.random() * 1.4;
  const ampX = 1.4 + Math.random() * 1.1;

  for (let y = 0; y < h; y += 1) {
    const shiftX = Math.sin(y * 0.11 + phaseX) * ampX;
    for (let x = 0; x < w; x += 1) {
      const shiftY = Math.sin(x * 0.055 + phaseY) * ampY;
      const sx = Math.min(w - 1, Math.max(0, Math.round(x + shiftX)));
      const sy = Math.min(h - 1, Math.max(0, Math.round(y + shiftY)));
      const si = (sy * w + sx) * 4;
      const di = (y * w + x) * 4;
      d[di] = s[si];
      d[di + 1] = s[si + 1];
      d[di + 2] = s[si + 2];
      d[di + 3] = s[si + 3];
    }
  }
  ctx.putImageData(dst, 0, 0);
}

function drawHardenedCaptchaCanvas(canvas: HTMLCanvasElement, code: string): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;

  // Textured warm ivory-slate gradient matching Imperial Bank aesthetic
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#eef1e6');
  bg.addColorStop(0.5, '#f6f7f0');
  bg.addColorStop(1, '#e6ece4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal micro-grid lines
  ctx.strokeStyle = 'rgba(11, 36, 22, 0.11)';
  ctx.lineWidth = 1;
  for (let x = -h; x < w + h; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h * 0.7, h);
    ctx.stroke();
  }
  for (let y = 10; y < h; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Faded decoy ghost characters (breaks naive OCR character clustering)
  for (let i = 0; i < 12; i += 1) {
    const decoy = CAPTCHA_ALPHABET[randomInt(0, CAPTCHA_ALPHABET.length - 1)];
    ctx.save();
    ctx.translate(randomInt(12, w - 12), randomInt(16, h - 10));
    ctx.rotate((Math.random() - 0.5) * 1.4);
    ctx.font = `700 ${randomInt(14, 24)}px "IBM Plex Mono", serif`;
    ctx.fillStyle =
      i % 2 === 0 ? 'rgba(0, 0, 96, 0.11)' : 'rgba(12, 68, 42, 0.11)';
    ctx.fillText(decoy, 0, 0);
    ctx.restore();
  }

  // Background Bezier interference curves
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath();
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(0, 0, 128, 0.28)' : 'rgba(11, 68, 42, 0.3)';
    ctx.lineWidth = 1.4 + Math.random() * 0.8;
    ctx.moveTo(0, randomInt(8, h - 8));
    ctx.bezierCurveTo(
      w * 0.3,
      randomInt(0, h),
      w * 0.7,
      randomInt(0, h),
      w,
      randomInt(8, h - 8),
    );
    ctx.stroke();
  }

  // Render the 7 real characters with varied fonts, shear, angle, and dark high-contrast fills
  const fontFamilies = [
    '"IBM Plex Mono", ui-monospace, monospace',
    'Georgia, "Times New Roman", serif',
    'system-ui, -apple-system, sans-serif',
  ];
  const darkPalette = ['#00004d', '#09341e', '#1a1147', '#0c2c3d'];
  const step = w / (code.length + 0.9);

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const x = step * (i + 0.95) + (Math.random() - 0.5) * 7;
    const y = h / 2 + 10 + (Math.random() - 0.5) * 14;
    const angle = (Math.random() - 0.5) * 0.58;
    const skewX = (Math.random() - 0.5) * 0.34;
    const size = randomInt(29, 36);
    const font = fontFamilies[randomInt(0, fontFamilies.length - 1)];
    const color = darkPalette[randomInt(0, darkPalette.length - 1)];

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.transform(1, 0, skewX, 1, 0, 0);
    ctx.font = `900 ${size}px ${font}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';

    // Subtle crisp outline on alternating chars for depth
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.strokeText(ch, 0, 0);

    ctx.fillStyle = color;
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }

  // Foreground strikethrough curves cutting across glyphs (defeats OCR contour tracing)
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.strokeStyle =
      i === 0
        ? 'rgba(0, 0, 77, 0.52)'
        : i === 1
          ? 'rgba(9, 52, 30, 0.48)'
          : 'rgba(100, 20, 20, 0.34)';
    ctx.lineWidth = 1.2 + Math.random() * 0.9;
    const startY = randomInt(14, h - 14);
    ctx.moveTo(0, startY);
    for (let x = 18; x <= w; x += 22) {
      const waveY =
        startY + Math.sin(x * 0.06 + i * 2.2) * (9 + Math.random() * 7);
      ctx.lineTo(x, waveY);
    }
    ctx.stroke();
  }

  // Pixel-level sinusoidal wave warp
  applyWaveWarp(ctx, w, h);

  // Foreground speckle noise + micro-arcs
  for (let i = 0; i < 160; i += 1) {
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(0, 0, 96, 0.38)'
        : i % 3 === 1
          ? 'rgba(11, 36, 22, 0.32)'
          : 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
  for (let i = 0; i < 8; i += 1) {
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(0, 0, 80, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.arc(
      randomInt(10, w - 10),
      randomInt(10, h - 10),
      randomInt(4, 10),
      Math.random() * Math.PI,
      Math.random() * Math.PI * 2,
    );
    ctx.stroke();
  }
}

function readBootUiMode(): 'bank_v3' | 'bios_classic' {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-ui-mode');
    if (attr === 'bios_classic') return 'bios_classic';
    if (attr === 'bank_v3') return 'bank_v3';
  }
  try {
    if (window.localStorage.getItem('imperial_ui_mode_v3') === 'bios_classic') {
      return 'bios_classic';
    }
  } catch {
    // Ignore storage access errors
  }
  return 'bank_v3';
}

function BrandBanner({ isBankV3 }: { isBankV3: boolean }) {
  if (isBankV3) {
    return (
      <header className="w-full flex items-center justify-between gap-4 py-1">
        <span className="inline-flex items-center gap-2.5 shrink-0 select-none">
          <span className="w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center p-1 bg-slate-100 ring-1 ring-slate-200">
            <img
              src="/favicon.ico"
              alt="Logo de Imperial Bank"
              className="w-full h-full object-contain mix-blend-multiply"
            />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="font-bank-display text-lg font-bold tracking-tight text-[#0b2545]">
              Imperial Bank
            </span>
            <span className="text-[11px] text-slate-500">
              Banca estudiantil · Imperial Dollars (I$)
            </span>
          </span>
        </span>
        <PWAInstallButton />
      </header>
    );
  }

  return (
    <header className="bios-frame-double text-center px-4 py-4 sm:py-5">
      <div className="inline-flex items-center justify-center gap-3 sm:gap-4">
        <span className="w-11 h-11 sm:w-14 sm:h-14 shrink-0 bg-[var(--bios-accent)] border-2 border-[var(--bios-border)] shadow-[3px_3px_0_rgba(0,0,0,0.45)] p-1 flex items-center justify-center">
          <img
            src="/favicon.ico"
            alt="Icono de Imperial Bank"
            className="w-full h-full object-contain mix-blend-multiply [image-rendering:pixelated]"
          />
        </span>
        <h1 className="font-bios-display text-5xl sm:text-6xl leading-none tracking-[0.08em] text-[var(--bios-accent)]">
          Imperial Bank
        </h1>
      </div>
      <p className="text-xs sm:text-sm text-[var(--bios-muted)] mt-2">
        Centro de datos bancario estudiantil · Imperial Dollar (Imperial Dollars · I$, sin dinero real)
      </p>
      <PWAInstallButton />
    </header>
  );
}

export function SecurityEntryGate() {
  const [isBankV3] = useState<boolean>(() => readBootUiMode() === 'bank_v3');
  const [gate, setGate] = useState<EntryGateState>(() => evaluatePageLoadGuard());
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    gate.status === 'locked' ? Math.max(0, gate.lockUntil - Date.now()) : 0,
  );
  const [shortcutNotice, setShortcutNotice] = useState(false);

  // Hardened CAPTCHA state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const challengeRef = useRef<CaptchaChallenge | null>(null);
  const expectedHashRef = useRef<string>('');
  const [challengeMeta, setChallengeMeta] = useState<{
    id: number;
    expiresAt: number;
  }>({ id: 0, expiresAt: Date.now() + CAPTCHA_TTL_MS });
  const [ttlSeconds, setTtlSeconds] = useState<number>(
    Math.round(CAPTCHA_TTL_MS / 1000),
  );
  const [input, setInput] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [error, setError] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [cooldownLevel, setCooldownLevel] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [verifying, setVerifying] = useState(false);

  const issueNewChallenge = useCallback(async () => {
    const prevId = challengeRef.current?.id ?? 0;
    const next = generateChallenge(prevId);
    challengeRef.current = next;
    const digest = await digestAnswer(next.salt, next.visualCode);
    if (challengeRef.current?.id !== next.id) return;
    expectedHashRef.current = digest;
    if (canvasRef.current) {
      drawHardenedCaptchaCanvas(canvasRef.current, next.visualCode);
    }
    // Clear plaintext from memory after painting canvas
    next.visualCode = '';
    setChallengeMeta({ id: next.id, expiresAt: next.expiresAt });
    setTtlSeconds(Math.round(CAPTCHA_TTL_MS / 1000));
    setInput('');
    setHoneypot('');
  }, []);

  // Issue challenge whenever entering the CAPTCHA view
  useEffect(() => {
    if (gate.status !== 'captcha') return;
    void issueNewChallenge();
  }, [gate.status, issueNewChallenge]);

  // Countdown timer for challenge expiration (auto-rotates every 90s)
  useEffect(() => {
    if (gate.status !== 'captcha') return;
    const interval = window.setInterval(() => {
      const leftMs = Math.max(0, challengeMeta.expiresAt - Date.now());
      const secs = Math.ceil(leftMs / 1000);
      setTtlSeconds(secs);
      if (leftMs <= 0) {
        setError('El código expiró por seguridad. Generamos un nuevo reto.');
        void issueNewChallenge();
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [challengeMeta.expiresAt, gate.status, issueNewChallenge]);

  // Progressive cooldown countdown after repeated failed attempts
  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setCooldownLeft(0);
      return;
    }
    const tick = () => {
      const left = Math.ceil(Math.max(0, cooldownUntil - Date.now()) / 1000);
      setCooldownLeft(left);
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [cooldownUntil]);

  // Listen for runtime anti-DDoS / high-volume lockouts triggered inside the app
  useEffect(() => {
    const handleSecurityLockout = (event: Event) => {
      const detail = (event as CustomEvent<{
        lockUntil: number;
        lockLevel: number;
        reason: LockoutReason;
      }>).detail;
      if (!detail || typeof detail.lockUntil !== 'number') return;
      setRemainingMs(Math.max(0, detail.lockUntil - Date.now()));
      setShortcutNotice(false);
      setGate({
        status: 'locked',
        lockUntil: detail.lockUntil,
        lockLevel: detail.lockLevel ?? 0,
        extended: false,
        reason: detail.reason ?? 'traffic_flood',
      });
    };

    window.addEventListener(LOCKOUT_EVENT_NAME, handleSecurityLockout);
    return () => {
      window.removeEventListener(LOCKOUT_EVENT_NAME, handleSecurityLockout);
    };
  }, []);

  // Countdown + reload blocking while locked out
  useEffect(() => {
    if (gate.status !== 'locked') return;

    const updateTick = () => {
      const left = Math.max(0, gate.lockUntil - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        clearExpiredLockout();
        setError('');
        setAttempts(0);
        setCooldownLevel(0);
        setCooldownUntil(0);
        setGate({ status: 'captcha', reason: 'post_lock' });
      }
    };

    updateTick();
    const interval = window.setInterval(updateTick, 1000);

    const blockReloadShortcut = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isF5 = event.key === 'F5';
      const isCtrlR = (event.ctrlKey || event.metaKey) && key === 'r';
      if (isF5 || isCtrlR) {
        event.preventDefault();
        event.stopPropagation();
        setShortcutNotice(true);
      }
    };

    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('keydown', blockReloadShortcut, { capture: true });
    window.addEventListener('beforeunload', warnBeforeUnload);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('keydown', blockReloadShortcut, { capture: true });
      window.removeEventListener('beforeunload', warnBeforeUnload);
    };
  }, [gate]);

  const triggerFailure = useCallback(
    (baseMsg: string) => {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= MAX_CAPTCHA_ATTEMPTS) {
        const nextLevel = cooldownLevel + 1;
        const pauseSeconds = Math.min(60, 15 * 2 ** (nextLevel - 1));
        setCooldownLevel(nextLevel);
        setCooldownUntil(Date.now() + pauseSeconds * 1000);
        setAttempts(0);
        void issueNewChallenge();
        setError(
          `Demasiados intentos fallidos. Espera ${pauseSeconds} segundos antes de intentar el nuevo reto.`,
        );
        return;
      }
      setAttempts(nextAttempts);
      setError(`${baseMsg} (${nextAttempts}/${MAX_CAPTCHA_ATTEMPTS})`);
    },
    [attempts, cooldownLevel, issueNewChallenge],
  );

  const handleCaptchaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    if (cooldownLeft > 0) {
      setError(`Espera ${cooldownLeft}s antes de volver a verificar.`);
      return;
    }

    const active = challengeRef.current;
    if (!active) {
      void issueNewChallenge();
      return;
    }

    // Invisible honeypot check against automated form fillers
    if (honeypot.trim().length > 0) {
      triggerFailure('Verificación rechazada por actividad automatizada.');
      return;
    }

    // Expiration check
    if (Date.now() > active.expiresAt) {
      setError('El código expiró. Generamos uno nuevo.');
      void issueNewChallenge();
      return;
    }

    // Minimum human reaction time check
    if (Date.now() - active.issuedAt < MIN_HUMAN_MS) {
      setError('Respuesta demasiado rápida. Revisa la imagen con calma e inténtalo de nuevo.');
      return;
    }

    const normalizedCode = input.replace(/\s+/g, '').toUpperCase();

    if (normalizedCode.length !== CAPTCHA_LENGTH) {
      setError(`Escribe los ${CAPTCHA_LENGTH} caracteres de la imagen.`);
      return;
    }

    setVerifying(true);
    try {
      const candidateHash = await digestAnswer(active.salt, normalizedCode);
      if (candidateHash === expectedHashRef.current) {
        expectedHashRef.current = '';
        setError('');
        markEntryVerified();
        setGate({ status: 'allowed' });
        return;
      }
      triggerFailure('El código ingresado es incorrecto.');
    } finally {
      setVerifying(false);
    }
  };

  if (gate.status === 'allowed') {
    return (
      <Suspense
        fallback={
          isBankV3 ? (
            <div
              role="status"
              aria-live="polite"
              className="min-h-screen bg-[#f4f6f8] flex flex-col items-center justify-center gap-5 p-6"
            >
              <span className="inline-flex items-center gap-2.5 select-none">
                <span className="w-10 h-10 rounded-xl overflow-hidden shrink-0 flex items-center justify-center p-1 bg-slate-100 ring-1 ring-slate-200">
                  <img
                    src="/favicon.ico"
                    alt="Logo de Imperial Bank"
                    className="w-full h-full object-contain mix-blend-multiply"
                  />
                </span>
                <span className="font-bank-display text-xl font-bold tracking-tight text-[#0b2545]">
                  Imperial Bank
                </span>
              </span>
              <span
                aria-hidden="true"
                className="w-10 h-10 rounded-full border-[3.5px] border-slate-300 border-t-[#0b2545] animate-spin"
              />
              <p className="text-sm font-medium text-slate-600">
                Cargando Imperial Bank...
              </p>
            </div>
          ) : (
            <div className="min-h-screen relative flex flex-col">
              <div className="bios-scanlines fixed inset-0 z-10" aria-hidden="true" />
              <div className="relative z-20 flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4">
                <BrandBanner isBankV3={false} />
                <main className="bios-frame-single p-8 flex flex-col items-center justify-center gap-3 text-sm text-[var(--bios-muted)]">
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-full border-[3px] border-[var(--bios-border-dim)] border-t-[var(--bios-accent)] animate-spin"
                  />
                  <span>Iniciando terminal segura...</span>
                </main>
              </div>
            </div>
          )
        }
      >
        <LazyApp />
      </Suspense>
    );
  }

  return (
    <div
      className={`min-h-screen relative flex flex-col ${
        isBankV3 ? 'bg-[#f4f6f8] text-[#0f172a]' : ''
      }`}
    >
      {!isBankV3 && (
        <div className="bios-scanlines fixed inset-0 z-10" aria-hidden="true" />
      )}
      <div className="relative z-20 flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-5 sm:py-7 flex flex-col gap-5">
        <BrandBanner isBankV3={isBankV3} />

        {gate.status === 'locked' ? (
          <main
            role="alert"
            className={
              isBankV3
                ? 'bank-pop-in border border-red-200 bg-white rounded-2xl max-w-xl w-full mx-auto shadow-sm overflow-hidden'
                : 'border-2 border-[var(--bios-negative)] bg-[var(--bios-surface)] max-w-xl w-full mx-auto shadow-[6px_6px_0_rgba(0,0,0,0.45)]'
            }
          >
            <div className="bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] border-b border-[var(--bios-negative)] px-5 py-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">
                {gate.reason === 'traffic_flood'
                  ? 'Bloqueo de seguridad por saturación'
                  : gate.reason === 'high_volume_abuse'
                    ? 'Bloqueo por envíos masivos continuos'
                    : 'Acceso bloqueado por recargas excesivas'}
              </h2>
              <Lock className="w-4 h-4 shrink-0" />
            </div>
            <div className="p-6 space-y-5 text-sm">
              <p className="leading-relaxed text-[var(--bios-fg)]">
                {gate.reason === 'traffic_flood'
                  ? 'Detectamos un flujo continuo y excesivo de solicitudes hacia los servidores. Para proteger el servicio contra saturación, suspendimos temporalmente la sesión y las conexiones.'
                  : gate.reason === 'high_volume_abuse'
                    ? 'Detectamos intentos continuos de mover cantidades muy altas en poco tiempo. Suspendimos temporalmente las operaciones para proteger tu cuenta y el sistema.'
                    : 'Detectamos una recarga masiva de la página en este navegador o cuenta. Por protección de los servidores y para evitar bloqueos de servicio, el acceso y las recargas quedaron suspendidos temporalmente.'}
              </p>

              <div className="border-2 border-[var(--bios-negative)] bg-[var(--bios-inset-bg)] rounded-xl p-4 text-center space-y-1">
                <p className="text-xs uppercase tracking-wider text-[var(--bios-muted)]">
                  Tiempo restante de bloqueo
                </p>
                <p className="font-bios-display text-5xl text-[var(--bios-negative)] tabular-nums leading-none">
                  {formatLockCountdown(remainingMs)}
                </p>
              </div>

              {gate.extended && (
                <p className="border border-[var(--bios-accent)] bg-[var(--bios-bg)] text-[var(--bios-accent)] px-3 py-2 text-xs">
                  Se detectaron nuevos intentos de recarga durante el bloqueo; el tiempo
                  de espera fue extendido automáticamente.
                </p>
              )}

              {shortcutNotice && (
                <p className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs">
                  La recarga está deshabilitada mientras dure el bloqueo de seguridad.
                </p>
              )}

              <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
                No cierres ni fuerces la recarga de la página. Al llegar a{' '}
                <strong className="text-[var(--bios-fg)]">00:00</strong>, deberás
                completar una verificación de seguridad (CAPTCHA) para volver a entrar.
              </p>
            </div>
          </main>
        ) : (
          <main className="bios-frame-single max-w-xl w-full mx-auto">
            <div className="bios-bar px-4 py-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                {gate.reason === 'post_lock'
                  ? 'Verificación posterior al descanso'
                  : 'Verificación de seguridad reforzada'}
              </h2>
              <div className="flex items-center gap-2 shrink-0 text-xs font-semibold tabular-nums">
                <span className="inline-flex items-center gap-1" title="Tiempo antes de renovar el reto">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  {ttlSeconds}s
                </span>
                <ShieldCheck className="w-4 h-4 shrink-0" />
              </div>
            </div>

            <form onSubmit={(e) => void handleCaptchaSubmit(e)} className="p-6 space-y-4">
              <p className="text-xs sm:text-sm leading-relaxed text-[var(--bios-muted)]">
                {gate.reason === 'post_lock'
                  ? 'El tiempo de espera terminó. Escribe el código de la imagen para regresar a Imperial Bank.'
                  : 'Este es un proyecto educativo escolar: no es un banco de dinero americano, solo maneja Imperial Dollars (I$) que funcionan dentro de su ecosistema. Escribe el código distorsionado para confirmar que eres una persona.'}
              </p>

              {/* Hardened visual canvas */}
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <canvas
                    ref={canvasRef}
                    width={310}
                    height={76}
                    aria-label="Imagen de código de verificación CAPTCHA reforzado"
                    className="border-2 border-[var(--bios-border)] bg-[#f3f5ec] w-full sm:w-[310px] h-[76px] select-none shrink-0"
                  />
                  <button
                    type="button"
                    disabled={cooldownLeft > 0}
                    onClick={() => {
                      void issueNewChallenge();
                      setError('');
                    }}
                    className="bios-btn-ghost px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    Otro reto
                  </button>
                </div>

                <label
                  htmlFor="entry-captcha-input"
                  className="block text-xs font-semibold"
                >
                  Escribe los {CAPTCHA_LENGTH} caracteres de la imagen
                </label>
                <input
                  id="entry-captcha-input"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={CAPTCHA_LENGTH}
                  value={input}
                  onPaste={(e) => {
                    e.preventDefault();
                    setError('Por seguridad, escribe el código manualmente.');
                  }}
                  onChange={(e) => {
                    setInput(e.target.value.toUpperCase());
                    setError('');
                  }}
                  placeholder="Ej. A7K2M9P"
                  autoFocus
                  className="bios-input w-full px-3 py-2.5 text-base tracking-[0.22em] uppercase tabular-nums"
                />
              </div>

              {/* Invisible anti-bot honeypot field */}
              <div
                aria-hidden="true"
                className="absolute -left-[9999px] top-auto w-px h-px overflow-hidden"
              >
                <label htmlFor="entry-website-field">Dejar vacío</label>
                <input
                  id="entry-website-field"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
                >
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[var(--bios-muted)] tabular-nums">
                  {cooldownLeft > 0
                    ? `Pausa de seguridad: ${cooldownLeft}s`
                    : `Intentos disponibles: ${MAX_CAPTCHA_ATTEMPTS - attempts}`}
                </span>
                <button
                  type="submit"
                  disabled={cooldownLeft > 0 || verifying}
                  className="bios-btn w-full sm:w-auto px-6 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {cooldownLeft > 0
                    ? `Espera ${cooldownLeft}s`
                    : verifying
                      ? 'Verificando...'
                      : 'Verificar y entrar'}
                </button>
              </div>
            </form>
          </main>
        )}

        <div className="mt-auto pt-2">
          <LegalTrustFooter />
        </div>
      </div>
      <OfflineIndicator />
    </div>
  );
}
