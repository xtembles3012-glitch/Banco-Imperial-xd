import { useEffect, useState } from 'react';
import { Ban, ShieldAlert } from 'lucide-react';
import { BOT_REASON_LABELS, type BotShieldReason } from '../lib/botShield';
import { formatLockCountdown } from '../lib/reloadGuard';

interface BotShieldLockScreenProps {
  mode: 'temp_lock' | 'permanent_block';
  reason: BotShieldReason;
  lockUntil: number;
  isAdminPreview?: boolean;
  onTempLockExpired: () => void;
  onExitAdminPreview?: () => void;
}

export function BotShieldLockScreen({
  mode,
  reason,
  lockUntil,
  isAdminPreview = false,
  onTempLockExpired,
  onExitAdminPreview,
}: BotShieldLockScreenProps) {
  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, lockUntil - Date.now()),
  );

  useEffect(() => {
    if (mode !== 'temp_lock') return;
    const tick = () => {
      const left = Math.max(0, lockUntil - Date.now());
      setRemainingMs(left);
      if (left <= 0 && !isAdminPreview) {
        onTempLockExpired();
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [isAdminPreview, lockUntil, mode, onTempLockExpired]);

  const isPermanent = mode === 'permanent_block';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-[100] bg-[var(--bios-outer)] text-[var(--bios-fg)] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bios-frame-single bg-[var(--bios-bg)] p-6 space-y-5 shadow-2xl">
        <div className="flex items-start gap-3">
          {isPermanent ? (
            <Ban className="w-7 h-7 text-[var(--bios-negative)] shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-7 h-7 text-[var(--bios-accent)] shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <h1
              className={`text-lg font-bold leading-tight ${
                isPermanent
                  ? 'text-[var(--bios-negative)]'
                  : 'text-[var(--bios-accent)]'
              }`}
            >
              {isPermanent
                ? 'Acceso bloqueado permanentemente'
                : 'Acceso pausado temporalmente (5 minutos)'}
            </h1>
            <p className="text-xs text-[var(--bios-muted)]">
              Protección automática anti-saturación de Imperial Bank
            </p>
          </div>
        </div>

        <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-4 space-y-2 text-xs leading-relaxed">
          <p>
            <strong>Motivo detectado:</strong> {BOT_REASON_LABELS[reason]}
          </p>
          {isPermanent ? (
            <p className="text-[var(--bios-danger-fg)]">
              Se volvió a detectar el mismo comportamiento después de un bloqueo
              temporal previo de 5 minutos. Por seguridad del servidor y de la
              comunidad, el acceso desde esta cuenta y navegador ha sido
              deshabilitado.
            </p>
          ) : (
            <p>
              Para evitar saturar la tienda o el servidor, tu acceso quedó
              pausado durante <strong>5 minutos</strong>.{' '}
              <strong className="text-[var(--bios-accent)]">
                Si vuelves a repetir esta conducta al terminar el conteo, la
                página bloqueará el acceso de forma permanente.
              </strong>
            </p>
          )}
        </div>

        {!isPermanent && (
          <div className="text-center border border-[var(--bios-accent)] py-4 bg-[var(--bios-inset-bg)]">
            <p className="text-[11px] text-[var(--bios-muted)] uppercase tracking-wider">
              Tiempo restante
            </p>
            <p className="font-bios-display text-4xl text-[var(--bios-accent)] tabular-nums mt-1">
              {formatLockCountdown(remainingMs)}
            </p>
          </div>
        )}

        {isAdminPreview && (
          <div className="border border-[var(--bios-positive)] bg-[var(--bios-positive-bg)] p-3 text-xs text-[var(--bios-positive)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span>
              <strong>Vista previa Admin:</strong> tu cuenta está exenta y no
              sufre ningún bloqueo real.
            </span>
            <button
              type="button"
              onClick={onExitAdminPreview}
              className="bios-btn px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Salir de la prueba
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
