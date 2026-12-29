import { useState } from 'react';
import { CheckCircle2, MonitorSmartphone, TerminalSquare } from 'lucide-react';
import type { UiMode } from '../lib/uiMode';

interface AdminInterfacePanelProps {
  uiMode: UiMode;
  onChangeUiMode: (mode: UiMode) => Promise<void>;
}

export function AdminInterfacePanel({
  uiMode,
  onChangeUiMode,
}: AdminInterfacePanelProps) {
  const [savingMode, setSavingMode] = useState<UiMode | null>(null);

  const handleSelect = async (mode: UiMode) => {
    if (mode === uiMode || savingMode !== null) return;
    setSavingMode(mode);
    try {
      await onChangeUiMode(mode);
    } finally {
      setSavingMode(null);
    }
  };

  const options: {
    id: UiMode;
    title: string;
    subtitle: string;
    description: string;
    icon: typeof MonitorSmartphone;
    details: string[];
  }[] = [
    {
      id: 'bank_v3',
      title: 'Interfaz nueva · App de banco',
      subtitle: 'Versión 3.0.0 (recomendada)',
      description:
        'Diseño limpio y sencillo adaptado a celular y computadora, con menú lateral en PC y barra inferior táctil en teléfono.',
      icon: MonitorSmartphone,
      details: [
        'Tarjeta principal de saldo con acciones rápidas',
        'Navegación cómoda con una mano en celular',
        'Mantiene intactas todas las cuentas, tienda, Yappy y seguridad',
      ],
    },
    {
      id: 'bios_classic',
      title: 'Interfaz antigua · BIOS clásica',
      subtitle: 'Terminal retro guardada',
      description:
        'Conserva por completo la apariencia azul retro original de Imperial Bank con navegación por teclas F1–F10.',
      icon: TerminalSquare,
      details: [
        'Estética clásica azul y tipografía monoespaciada',
        'Compatible con todos los datos y funciones actuales',
        'Puedes volver a la versión 3.0.0 cuando quieras',
      ],
    },
  ];

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="space-y-1">
        <h3 className="text-sm sm:text-base font-bold text-[var(--bios-fg)]">
          Selector global de interfaz
        </h3>
        <p className="text-xs sm:text-sm text-[var(--bios-muted)] leading-relaxed max-w-2xl">
          Como administrador puedes cambiar la apariencia de Imperial Bank para
          todos los usuarios al instante. Ambas interfaces comparten las mismas
          cuentas, saldos, tienda y medidas de seguridad.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = uiMode === opt.id;
          const loading = savingMode === opt.id;
          return (
            <div
              key={opt.id}
              className={`border p-5 flex flex-col justify-between gap-4 rounded-[var(--bank-card-radius)] transition-colors ${
                active
                  ? 'border-[var(--bios-accent)] bg-[var(--bios-positive-bg)]'
                  : 'border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)]'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 border border-[var(--bios-border)] bg-[var(--bios-surface)] flex items-center justify-center shrink-0 rounded-lg">
                      <Icon className="w-5 h-5 text-[var(--bios-accent)]" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-[var(--bios-fg)]">
                        {opt.title}
                      </p>
                      <p className="text-xs text-[var(--bios-muted)]">
                        {opt.subtitle}
                      </p>
                    </div>
                  </div>
                  {active && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bios-positive)] shrink-0 whitespace-nowrap">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      Activa
                    </span>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[var(--bios-fg)]/90">
                  {opt.description}
                </p>

                <ul className="space-y-1 text-xs text-[var(--bios-muted)]">
                  {opt.details.map((line) => (
                    <li key={line}>• {line}</li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={active || savingMode !== null}
                onClick={() => void handleSelect(opt.id)}
                className={
                  active
                    ? 'bios-btn-ghost w-full min-h-[42px] px-4 py-2 text-xs font-semibold cursor-default opacity-80'
                    : 'bios-btn w-full min-h-[42px] px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50'
                }
              >
                {active
                  ? 'Interfaz actualmente activa'
                  : loading
                    ? 'Aplicando cambio...'
                    : `Activar ${opt.id === 'bank_v3' ? 'interfaz v3.0.0' : 'interfaz antigua'}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
