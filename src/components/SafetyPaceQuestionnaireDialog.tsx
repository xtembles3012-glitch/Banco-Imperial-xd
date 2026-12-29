import { useEffect, useState } from 'react';
import { Clock, ShieldCheck } from 'lucide-react';
import {
  AGE_RANGE_LABELS,
  DEVICE_LABELS,
  PACE_LABELS,
  READING_COMFORT_LABELS,
  type DeclaredAgeRange,
  type DeviceChoice,
  type InteractionPaceProfile,
  type ReadingComfort,
} from '../lib/interactionSafety';
import { BiosDialog } from './BiosDialog';

interface SafetyPaceQuestionnaireDialogProps {
  open: boolean;
  profile: InteractionPaceProfile;
  onClose: (dismissed: boolean) => void;
  onSubmit: (updates: {
    declaredAgeRange: DeclaredAgeRange;
    deviceType: DeviceChoice;
    readingComfort: ReadingComfort;
    extraConfirmations: boolean;
    readingSeconds: number;
  }) => void;
}

export function SafetyPaceQuestionnaireDialog({
  open,
  profile,
  onClose,
  onSubmit,
}: SafetyPaceQuestionnaireDialogProps) {
  const [readingSeconds, setReadingSeconds] = useState(0);
  const [declaredAgeRange, setDeclaredAgeRange] = useState<DeclaredAgeRange>(
    profile.declaredAgeRange,
  );
  const [deviceType, setDeviceType] = useState<DeviceChoice>(profile.deviceType);
  const [readingComfort, setReadingComfort] = useState<ReadingComfort>(
    profile.readingComfort,
  );
  const [extraConfirmations, setExtraConfirmations] = useState(
    profile.extraConfirmations,
  );
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setReadingSeconds(0);
    setDeclaredAgeRange(profile.declaredAgeRange);
    setDeviceType(profile.deviceType);
    setReadingComfort(profile.readingComfort);
    setExtraConfirmations(profile.extraConfirmations);
    setError('');

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setReadingSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    open,
    profile.declaredAgeRange,
    profile.deviceType,
    profile.extraConfirmations,
    profile.readingComfort,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!declaredAgeRange || !deviceType || !readingComfort) {
      setError('Completa las opciones para guardar tu ajuste de seguridad.');
      return;
    }
    onSubmit({
      declaredAgeRange,
      deviceType,
      readingComfort,
      extraConfirmations,
      readingSeconds,
    });
  };

  return (
    <BiosDialog
      open={open}
      title="Aviso de verificación de seguridad"
      onClose={() => onClose(true)}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="border border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] p-3 text-xs space-y-2 leading-relaxed">
          <p className="font-bold text-[var(--bios-accent)] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Cometimos un error al calcular tu ritmo de uso
          </p>
          <p className="text-[var(--bios-fg)]/90">
            Puedes cerrar esta ventana o la pestaña en cualquier momento. Si
            deseas, responde este breve cuestionario voluntario para ayudarnos a
            ajustar las confirmaciones y avisos de seguridad según cómo usas la
            plataforma.
          </p>
          <p className="text-[11px] text-[var(--bios-muted)]">
            Transparencia: la velocidad de tus movimientos y lectura depende de
            tu dispositivo y <strong>no determina tu edad real</strong>. Todo se
            guarda solo en este dispositivo y puedes pausarlo o borrarlo en
            Seguridad.
          </p>
        </div>

        {/* Live Reading Timer & Current Pace Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs tabular-nums">
          <div className="border border-[var(--bios-border-dim)] p-2.5">
            <p className="text-[10px] text-[var(--bios-muted)] flex items-center gap-1">
              <Clock className="w-3 h-3 shrink-0" />
              Tiempo leyendo
            </p>
            <p className="font-bold text-[var(--bios-accent)] mt-0.5">
              {readingSeconds} s
            </p>
          </div>
          <div className="border border-[var(--bios-border-dim)] p-2.5">
            <p className="text-[10px] text-[var(--bios-muted)]">
              Velocidad media
            </p>
            <p className="font-bold mt-0.5">
              {Math.round(profile.avgSpeedPxPerSec)} px/s
            </p>
          </div>
          <div className="border border-[var(--bios-border-dim)] p-2.5">
            <p className="text-[10px] text-[var(--bios-muted)]">Ritmo actual</p>
            <p className="font-bold mt-0.5">{PACE_LABELS[profile.paceLabel]}</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="sq-age" className="block text-xs font-semibold">
            Rango de edad (declaración voluntaria)
          </label>
          <select
            id="sq-age"
            value={declaredAgeRange}
            onChange={(e) => {
              setDeclaredAgeRange(e.target.value as DeclaredAgeRange);
              setError('');
            }}
            className="bios-input w-full px-3 py-2 text-xs"
          >
            <option value="">Selecciona una opción...</option>
            {Object.entries(AGE_RANGE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="sq-device" className="block text-xs font-semibold">
            ¿Qué dispositivo usas ahora?
          </label>
          <select
            id="sq-device"
            value={deviceType}
            onChange={(e) => {
              setDeviceType(e.target.value as DeviceChoice);
              setError('');
            }}
            className="bios-input w-full px-3 py-2 text-xs"
          >
            <option value="">Selecciona una opción...</option>
            {Object.entries(DEVICE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="sq-reading" className="block text-xs font-semibold">
            ¿Cómo prefieres leer los avisos de seguridad?
          </label>
          <select
            id="sq-reading"
            value={readingComfort}
            onChange={(e) => {
              setReadingComfort(e.target.value as ReadingComfort);
              setError('');
            }}
            className="bios-input w-full px-3 py-2 text-xs"
          >
            <option value="">Selecciona una opción...</option>
            {Object.entries(READING_COMFORT_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-start gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={extraConfirmations}
            onChange={(e) => setExtraConfirmations(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            Activar confirmación extra antes de realizar cualquier pago o compra
            en Imperial Bank.
          </span>
        </label>

        {error && (
          <p
            role="alert"
            className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onClose(true)}
            className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Cerrar por ahora
          </button>
          <button
            type="submit"
            className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Guardar preferencias
          </button>
        </div>
      </form>
    </BiosDialog>
  );
}
