import {
  Activity,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { EmpireAccount } from '../types';
import { formatEmpire } from '../lib/validation';
import {
  BOT_REASON_LABELS,
  type BotShieldReason,
  type BotShieldState,
} from '../lib/botShield';
import {
  AGE_RANGE_LABELS,
  DEVICE_LABELS,
  PACE_LABELS,
  READING_COMFORT_LABELS,
  type InteractionPaceProfile,
} from '../lib/interactionSafety';

interface SecurityViewProps {
  userEmail: string;
  emailVerified: boolean;
  isAdmin: boolean;
  account: EmpireAccount | null;
  showBalances: boolean;
  onToggleBalances: () => void;
  autoLockMinutes: number;
  onChangeAutoLockMinutes: (minutes: number) => void;
  confirmThresholdCents: number;
  onChangeConfirmThresholdCents: (cents: number) => void;
  paceProfile: InteractionPaceProfile;
  onTogglePaceTracking: () => void;
  onResetPaceProfile: () => void;
  onOpenPaceQuestionnaire: () => void;
  botShieldState: BotShieldState;
  onAdminSimulateShield?: (
    mode: 'temp_lock' | 'permanent_block',
    reason: BotShieldReason,
  ) => void;
  onResetBotShield?: () => void;
  onLockNow: () => void;
}

const TIMEOUT_OPTIONS = [
  { label: '2 minutos', value: 2 },
  { label: '5 minutos', value: 5 },
  { label: '10 minutos', value: 10 },
  { label: 'Desactivado', value: 0 },
];

const THRESHOLD_OPTIONS = [
  { label: 'Siempre confirmar', value: 1 },
  { label: 'I$ 10', value: 1000 },
  { label: 'I$ 50', value: 5000 },
  { label: 'I$ 100', value: 10000 },
  { label: 'I$ 500', value: 50000 },
];

export function SecurityView({
  userEmail,
  emailVerified,
  isAdmin,
  account,
  showBalances,
  onToggleBalances,
  autoLockMinutes,
  onChangeAutoLockMinutes,
  confirmThresholdCents,
  onChangeConfirmThresholdCents,
  paceProfile,
  onTogglePaceTracking,
  onResetPaceProfile,
  onOpenPaceQuestionnaire,
  botShieldState,
  onAdminSimulateShield,
  onResetBotShield,
  onLockNow,
}: SecurityViewProps) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-7 bios-frame-single">
          <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2">
            <h2 className="text-sm font-semibold">Controles de seguridad</h2>
            <span className="text-xs font-medium">
              {isAdmin ? 'Director Admin' : 'Estudiante'}
            </span>
          </div>

          <div className="p-5 space-y-5">
            {/* Privacy mask */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--bios-border-dim)] pb-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Privacidad de saldos (F8)</p>
                <p className="text-xs text-[var(--bios-muted)]">
                  Oculta los montos en pantalla cuando otras personas estén cerca.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleBalances}
                className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {showBalances ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    Ocultar saldos
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    Mostrar saldos
                  </>
                )}
              </button>
            </div>

            {/* Auto-lock */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--bios-border-dim)] pb-4">
              <div className="space-y-1">
                <label
                  htmlFor="sec-autolock"
                  className="block text-sm font-semibold"
                >
                  Bloqueo automático por inactividad
                </label>
                <p className="text-xs text-[var(--bios-muted)]">
                  Pausa los datos y exige verificar tu sesión de Google tras
                  inactividad.
                </p>
              </div>
              <select
                id="sec-autolock"
                value={autoLockMinutes}
                onChange={(e) => onChangeAutoLockMinutes(Number(e.target.value))}
                className="bios-input px-3 py-2 text-xs w-full sm:w-44 shrink-0"
              >
                {TIMEOUT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Double confirmation threshold */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--bios-border-dim)] pb-4">
              <div className="space-y-1">
                <label
                  htmlFor="sec-threshold"
                  className="block text-sm font-semibold"
                >
                  Confirmación doble en pagos
                </label>
                <p className="text-xs text-[var(--bios-muted)]">
                  Exige escribir el monto exacto antes de enviar pagos desde{' '}
                  {formatEmpire(confirmThresholdCents)}.
                </p>
              </div>
              <select
                id="sec-threshold"
                value={confirmThresholdCents}
                onChange={(e) =>
                  onChangeConfirmThresholdCents(Number(e.target.value))
                }
                className="bios-input px-3 py-2 text-xs w-full sm:w-44 shrink-0"
              >
                {THRESHOLD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Session lock */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Bloquear ahora (F10)</p>
                <p className="text-xs text-[var(--bios-muted)]">
                  Cierra inmediatamente la vista de cuentas y limpia los datos en
                  memoria.
                </p>
              </div>
              <button
                type="button"
                onClick={onLockNow}
                className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                Bloquear sesión
              </button>
            </div>
          </div>
        </section>

        <aside className="lg:col-span-5 bios-frame-single flex flex-col">
          <div className="bios-bar flex items-center gap-2 px-4 py-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">Estado y protecciones</h2>
          </div>

          <div className="p-5 space-y-4 text-xs flex-1">
            <div className="border border-[var(--bios-border-dim)] p-3.5 space-y-1.5">
              <p>
                <span className="text-[var(--bios-muted)]">Correo:</span>{' '}
                <strong className="break-all">{userEmail || 'No disponible'}</strong>
              </p>
              <p>
                <span className="text-[var(--bios-muted)]">Verificación:</span>{' '}
                <strong
                  className={
                    emailVerified
                      ? 'text-[var(--bios-positive)]'
                      : 'text-[var(--bios-negative)]'
                  }
                >
                  {emailVerified ? 'Google verificado' : 'Sin verificar'}
                </strong>
              </p>
              <p>
                <span className="text-[var(--bios-muted)]">Rol:</span>{' '}
                <strong className="text-[var(--bios-accent)]">
                  {isAdmin ? 'Director Admin' : 'Estudiante'}
                </strong>
              </p>
              {account && (
                <p>
                  <span className="text-[var(--bios-muted)]">Código Imperial:</span>{' '}
                  <strong className="tabular-nums">{account.accountCode}</strong>
                </p>
              )}
            </div>

            <div className="space-y-2 text-[var(--bios-muted)] leading-relaxed">
              <p className="text-[var(--bios-fg)] font-semibold">
                Protecciones activas en el servidor
              </p>
              <p>
                • Las cuentas nuevas inician en I$ 0.00; nadie puede crear saldo
                propio.
              </p>
              <p>
                • Solo la Dirección verificada puede emitir o descontar fondos.
              </p>
              <p>
                • Pagos y compras son atómicos: se impiden sobregiros y cambios sin
                registro.
              </p>
              <p>
                • El historial de movimientos es inmutable y la exportación CSV
                neutraliza fórmulas.
              </p>
              <p>
                • El directorio de pagos solo permite buscar por código exacto sin
                exponer correos ni saldos.
              </p>
              <p>
                • Protección anti-saturación: verificación recordada por 24
                horas, bloqueo por recargas masivas y pausa automática solo ante
                ráfagas anormales de solicitudes.
              </p>
              <p>
                • Control de montos y ritmo: máximo I$ 5,000 por pago estudiantil,
                I$ 20,000 cada 10 minutos y espera mínima verificada en servidor.
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Transparent Interaction Pace & Reading Time Safety Card */}
      <section className="bios-frame-single">
        <div className="bios-bar flex flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              Ritmo de uso y tiempo de lectura (local y opcional)
            </h2>
          </div>
          <span
            className={`text-[11px] font-semibold ${
              paceProfile.enabled
                ? 'text-[var(--bios-positive)]'
                : 'text-[var(--bios-muted)]'
            }`}
          >
            {paceProfile.enabled ? 'Medición activa' : 'En pausa'}
          </span>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
            Guardamos únicamente en este dispositivo tu velocidad promedio de
            movimiento y los segundos de lectura de avisos para ajustar la
            seguridad y las confirmaciones.{' '}
            <strong className="text-[var(--bios-fg)]">
              La velocidad no determina tu edad verdadera
            </strong>
            ; puedes pausar o borrar estos datos cuando quieras.
          </p>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">Ritmo actual</p>
              <p className="text-sm font-bold text-[var(--bios-accent)] mt-0.5">
                {PACE_LABELS[paceProfile.paceLabel]}
              </p>
            </div>
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">
                Velocidad promedio
              </p>
              <p className="text-sm font-bold mt-0.5">
                {Math.round(paceProfile.avgSpeedPxPerSec)} px/s
              </p>
            </div>
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">
                Intervalo entre clics
              </p>
              <p className="text-sm font-bold mt-0.5">
                {paceProfile.avgClickIntervalMs > 0
                  ? `${(paceProfile.avgClickIntervalMs / 1000).toFixed(1)} s`
                  : '—'}
              </p>
            </div>
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)] flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0" />
                Lectura registrada
              </p>
              <p className="text-sm font-bold mt-0.5">
                {Math.round(paceProfile.totalReadingSeconds)} s
                {paceProfile.lastReadingSeconds > 0 && (
                  <span className="text-[10px] font-normal text-[var(--bios-muted)] ml-1">
                    (último: {Math.round(paceProfile.lastReadingSeconds)} s)
                  </span>
                )}
              </p>
            </div>
          </div>

          {paceProfile.questionnaireCompletedAt && (
            <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-3 text-xs flex flex-wrap gap-x-5 gap-y-1">
              {paceProfile.declaredAgeRange && (
                <span>
                  <span className="text-[var(--bios-muted)]">
                    Rango declarado:
                  </span>{' '}
                  <strong>{AGE_RANGE_LABELS[paceProfile.declaredAgeRange]}</strong>
                </span>
              )}
              {paceProfile.deviceType && (
                <span>
                  <span className="text-[var(--bios-muted)]">Dispositivo:</span>{' '}
                  <strong>{DEVICE_LABELS[paceProfile.deviceType]}</strong>
                </span>
              )}
              {paceProfile.readingComfort && (
                <span>
                  <span className="text-[var(--bios-muted)]">Lectura:</span>{' '}
                  <strong>
                    {READING_COMFORT_LABELS[paceProfile.readingComfort]}
                  </strong>
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenPaceQuestionnaire}
              className="bios-btn px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Responder cuestionario de seguridad
            </button>
            <button
              type="button"
              onClick={onTogglePaceTracking}
              className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {paceProfile.enabled ? (
                <>
                  <Pause className="w-3.5 h-3.5 shrink-0" />
                  Pausar medición
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 shrink-0" />
                  Reanudar medición
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onResetPaceProfile}
              className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap text-[var(--bios-negative)]"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              Borrar datos locales
            </button>
          </div>
        </div>
      </section>

      {/* Anti-bot & Anti-saturation Shield Card */}
      <section className="bios-frame-single">
        <div className="bios-bar flex flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              Escudo anti-bots y anti-saturación
            </h2>
          </div>
          <span
            className={`text-[11px] font-semibold ${
              isAdmin
                ? 'text-[var(--bios-accent)]'
                : botShieldState.permanentlyBlocked
                  ? 'text-[var(--bios-negative)]'
                  : 'text-[var(--bios-positive)]'
            }`}
          >
            {isAdmin
              ? 'Exento (Admin)'
              : botShieldState.permanentlyBlocked
                ? 'Bloqueado'
                : botShieldState.tempLockUntil > Date.now()
                  ? 'Pausa 5 min'
                  : 'Protegido'}
          </span>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-[var(--bios-muted)] leading-relaxed">
            Detecta automáticamente clics demasiado rápidos, cambios frenéticos
            de pestaña o intentos de saturar la tienda y el servidor. La primera
            infracción aplica una pausa de{' '}
            <strong className="text-[var(--bios-fg)]">5 minutos</strong>; si se
            repite la misma conducta después, se bloquea el acceso de forma
            permanente.{' '}
            <strong className="text-[var(--bios-accent)]">
              Solo las cuentas Admin pueden probarlo sin consecuencias.
            </strong>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">
                Infracciones registradas
              </p>
              <p className="text-sm font-bold mt-0.5">
                {botShieldState.strikes} / 2
              </p>
            </div>
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">
                Último motivo
              </p>
              <p className="font-semibold mt-0.5 break-words">
                {BOT_REASON_LABELS[botShieldState.lastReason]}
              </p>
            </div>
            <div className="border border-[var(--bios-border-dim)] p-3">
              <p className="text-[10px] text-[var(--bios-muted)]">
                Estado de cuenta
              </p>
              <p className="font-bold text-[var(--bios-accent)] mt-0.5">
                {isAdmin ? 'Admin protegido (sin bloqueos)' : 'Protección activa'}
              </p>
            </div>
          </div>

          {isAdmin && onAdminSimulateShield && (
            <div className="border border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] p-4 space-y-3">
              <p className="font-bold text-[var(--bios-accent)]">
                Laboratorio de pruebas (Solo Admin — sin consecuencias)
              </p>
              <p className="text-[11px] text-[var(--bios-muted)] leading-snug">
                Simula cómo reacciona el sistema ante cada ataque sin bloquear
                tu cuenta ni sumar infracciones reales.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onAdminSimulateShield('temp_lock', 'rapid_clicks')
                  }
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Probar clics rápidos (5 min)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAdminSimulateShield('temp_lock', 'tab_switch_flood')
                  }
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Probar cambio frenético de pestañas
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAdminSimulateShield('temp_lock', 'server_burst')
                  }
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Probar saturación de tienda/servidor
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAdminSimulateShield('permanent_block', 'server_burst')
                  }
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap text-[var(--bios-negative)]"
                >
                  Probar bloqueo permanente
                </button>
                {onResetBotShield && (
                  <button
                    type="button"
                    onClick={onResetBotShield}
                    className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Reiniciar estado local
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
