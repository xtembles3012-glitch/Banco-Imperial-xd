import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CreditCard,
  Eye,
  Keyboard,
  Loader2,
  ScanLine,
} from 'lucide-react';
import type { DirectoryEntry, EmpireAccount } from '../types';
import { lookupDirectoryByCode } from '../lib/empireService';
import { chargeCardByToken, parseEmpireCardInput } from '../lib/cardService';
import {
  formatEmpire,
  LIMITS,
  parseAmountToCents,
  sanitizeUiError,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';
import { QrCameraScanner } from './QrCameraScanner';

interface ChargeCardDialogProps {
  open: boolean;
  account: EmpireAccount;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

type ChargeStep = 'amount' | 'show_price' | 'scan' | 'manual' | 'done';

const STEP_ITEMS: { num: number; label: string }[] = [
  { num: 1, label: 'Precio' },
  { num: 2, label: 'Mostrar' },
  { num: 3, label: 'Escanear' },
  { num: 4, label: 'Listo' },
];

function getStepIndex(step: ChargeStep): number {
  switch (step) {
    case 'amount':
      return 1;
    case 'show_price':
      return 2;
    case 'scan':
    case 'manual':
      return 3;
    case 'done':
      return 4;
  }
}

export function ChargeCardDialog({
  open,
  account,
  onClose,
  onNotify,
}: ChargeCardDialogProps) {
  const [step, setStep] = useState<ChargeStep>('amount');
  const [amountInput, setAmountInput] = useState('');
  const [concept, setConcept] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [processingStage, setProcessingStage] = useState<
    'idle' | 'verifying' | 'charging'
  >('idle');
  const [payer, setPayer] = useState<DirectoryEntry | null>(null);
  const [error, setError] = useState('');
  const [txId, setTxId] = useState('');
  const [chargedCents, setChargedCents] = useState(0);
  const [chargedConcept, setChargedConcept] = useState('');
  const busyRef = useRef(false);

  const isBusy = processingStage !== 'idle';

  useEffect(() => {
    if (!open) {
      busyRef.current = false;
      setStep('amount');
      setAmountInput('');
      setConcept('');
      setManualInput('');
      setProcessingStage('idle');
      setPayer(null);
      setError('');
      setTxId('');
      setChargedCents(0);
      setChargedConcept('');
    }
  }, [open]);

  const parsedCents = parseAmountToCents(amountInput);
  const currentStepIndex = getStepIndex(step);
  const cleanConcept = concept.trim();

  const validateAmount = (): number | null => {
    if (account.frozen) {
      setError('Tu cuenta está congelada y no puede recibir cobros.');
      return null;
    }
    if (parsedCents === null || parsedCents <= 0) {
      setError('Ingresa un monto válido mayor a I$ 0.00.');
      return null;
    }
    if (parsedCents > LIMITS.STUDENT_PAYMENT_MAX_CENTS) {
      setError(
        `Por seguridad, el máximo por cobro es ${formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)}.`,
      );
      return null;
    }
    return parsedCents;
  };

  const handleShowPriceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const validCents = validateAmount();
    if (validCents === null) return;
    setStep('show_price');
  };

  const handleCardPayloadAndCharge = async (raw: string) => {
    if (busyRef.current) return;
    setError('');

    const validCents = validateAmount();
    if (validCents === null) {
      setStep('amount');
      return;
    }

    const parsed = parseEmpireCardInput(raw);
    if (!parsed) {
      setError(
        'No se reconoció una tarjeta Empire válida. Escanea el código QR oficial de la tarjeta del cliente.',
      );
      return;
    }
    if (!parsed.isFullCard || !parsed.cardToken) {
      setError(
        `Se leyó el ID público (${parsed.accountCode}), pero para cobrar debes escanear el código QR seguro de la tarjeta oficial del cliente.`,
      );
      return;
    }

    busyRef.current = true;
    setProcessingStage('verifying');
    try {
      const found = await lookupDirectoryByCode(parsed.accountCode);
      if (!found) {
        setError(
          `No existe ninguna cuenta activa asociada al código ${parsed.accountCode}.`,
        );
        return;
      }
      if (found.ownerId === account.ownerId) {
        setError('Esa es tu propia tarjeta. Escanea la tarjeta del cliente.');
        return;
      }

      setPayer(found);
      setProcessingStage('charging');

      const refId = await chargeCardByToken(
        account,
        found,
        parsed.cardToken,
        validCents,
        cleanConcept,
      );

      setTxId(refId);
      setChargedCents(validCents);
      setChargedConcept(cleanConcept);
      setStep('done');
      onNotify(
        `¡Pago realizado! +${formatEmpire(validCents)} de ${found.displayName}.`,
      );
    } catch (err) {
      const msg = sanitizeUiError(err);
      setError(msg);
      onNotify(msg, 'err');
    } finally {
      setProcessingStage('idle');
      busyRef.current = false;
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await handleCardPayloadAndCharge(manualInput);
  };

  const resetForNext = () => {
    busyRef.current = false;
    setStep('amount');
    setAmountInput('');
    setConcept('');
    setManualInput('');
    setProcessingStage('idle');
    setPayer(null);
    setError('');
    setTxId('');
    setChargedCents(0);
    setChargedConcept('');
  };

  return (
    <BiosDialog
      open={open}
      title="Cobrar con tarjeta QR"
      maxWidthClass="max-w-lg"
      onClose={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="space-y-4">
        {/* Compact 4-step POS progress bar */}
        <ol
          aria-label="Pasos del cobro"
          className="grid grid-cols-4 gap-1.5 border-b border-[var(--bios-border-dim)] pb-3"
        >
          {STEP_ITEMS.map((item) => {
            const isActive = currentStepIndex === item.num;
            const isDone = currentStepIndex > item.num;
            return (
              <li
                key={item.num}
                className="flex flex-col items-center gap-1 text-center min-w-0"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border transition-all duration-200 ${
                    isDone
                      ? 'bg-[var(--bios-positive)] border-[var(--bios-positive)] text-white'
                      : isActive
                        ? 'bg-[var(--bios-accent)] border-[var(--bios-accent)] text-[var(--bios-accent-ink)] scale-105'
                        : 'bg-[var(--bios-inset-bg)] border-[var(--bios-border-dim)] text-[var(--bios-muted)]'
                  }`}
                >
                  {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : item.num}
                </span>
                <span
                  className={`text-[11px] leading-tight truncate max-w-full ${
                    isActive
                      ? 'font-bold text-[var(--bios-fg)]'
                      : isDone
                        ? 'font-semibold text-[var(--bios-positive)]'
                        : 'text-[var(--bios-muted)]'
                  }`}
                >
                  {item.label}
                </span>
              </li>
            );
          })}
        </ol>

        {/* STEP 1: Vendedor pone precio */}
        {step === 'amount' && (
          <form
            key="step-amount"
            onSubmit={handleShowPriceSubmit}
            className="space-y-4 bank-step-in"
          >
            <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
              Ingresa el precio a cobrar. Luego se mostrará en pantalla grande
              para que el cliente lo confirme antes de mostrar su tarjeta.
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="charge-amount"
                className="block text-xs font-semibold"
              >
                Precio a cobrar (Imperial Dollars · I$)
              </label>
              <div className="relative">
                <input
                  id="charge-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  autoFocus
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setError('');
                  }}
                  placeholder="0.00"
                  className="bios-input w-full px-3.5 py-3 text-2xl font-bold tabular-nums tracking-tight"
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {[10, 25, 50, 100].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      const next = (parsedCents ?? 0) + val * 100;
                      setAmountInput((next / 100).toFixed(2));
                      setError('');
                    }}
                    className="bios-btn-ghost px-2.5 py-1.5 text-xs tabular-nums cursor-pointer whitespace-nowrap"
                  >
                    +I$ {val}
                  </button>
                ))}
                {parsedCents !== null && parsedCents > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountInput('');
                      setError('');
                    }}
                    className="bios-btn-ghost px-2.5 py-1.5 text-xs cursor-pointer whitespace-nowrap text-[var(--bios-muted)]"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="charge-concept"
                className="block text-xs font-semibold"
              >
                Producto o concepto (opcional)
              </label>
              <input
                id="charge-concept"
                type="text"
                maxLength={LIMITS.CONCEPT_MAX}
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="Ej. Almuerzo, bebida, cuaderno..."
                className="bios-input w-full px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs rounded-lg"
              >
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="bios-btn-ghost px-4 py-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={parsedCents === null || parsedCents <= 0}
                className="bios-btn px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Eye className="w-4 h-4 shrink-0" />
                Mostrar precio al cliente
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: Vendedor muestra el precio al cliente */}
        {step === 'show_price' && parsedCents !== null && parsedCents > 0 && (
          <div key="step-show" className="space-y-4 bank-step-in">
            <div className="bank-pop-in border-2 border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] rounded-2xl p-6 text-center space-y-3">
              <div className="relative inline-flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className="bank-pos-pulse absolute inset-0 rounded-full border-2 border-[var(--bios-accent)]"
                />
                <span className="relative w-12 h-12 rounded-full bg-[var(--bios-accent)] text-[var(--bios-accent-ink)] flex items-center justify-center">
                  <CreditCard className="w-6 h-6" />
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--bios-muted)]">
                  Total a pagar
                </p>
                <p className="font-bios-display text-5xl sm:text-6xl font-bold text-[var(--bios-fg)] tabular-nums leading-none">
                  {formatEmpire(parsedCents)}
                </p>
                {cleanConcept && (
                  <p className="text-sm font-medium text-[var(--bios-fg)] pt-1">
                    {cleanConcept}
                  </p>
                )}
              </div>

              <div className="border-t border-[var(--bios-border-dim)] pt-3 space-y-1">
                <p className="text-xs text-[var(--bios-muted)]">
                  Para:{' '}
                  <strong className="text-[var(--bios-fg)]">
                    {account.displayName}
                  </strong>{' '}
                  <span className="tabular-nums">({account.accountCode})</span>
                </p>
                <p className="text-xs font-semibold text-[var(--bios-accent)]">
                  Cliente: revisa el precio y prepara tu tarjeta QR
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('amount');
                }}
                className="bios-btn-ghost px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                Editar monto
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('scan');
                }}
                className="bios-btn px-5 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <ScanLine className="w-4 h-4 shrink-0" />
                Cliente listo · Escanear tarjeta
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Cliente muestra tarjeta, vendedor escanea */}
        {(step === 'scan' || step === 'manual') &&
          parsedCents !== null &&
          parsedCents > 0 && (
            <div key="step-scan" className="space-y-3.5 bank-step-in">
              {/* Pinned high-contrast price summary above scanner */}
              <div className="border-2 border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--bios-muted)]">
                    Cobrando ahora
                  </p>
                  <p className="text-xl font-bold text-[var(--bios-fg)] tabular-nums leading-tight">
                    {formatEmpire(parsedCents)}
                  </p>
                  {cleanConcept && (
                    <p className="text-xs text-[var(--bios-muted)] truncate">
                      {cleanConcept}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setError('');
                    setStep('amount');
                  }}
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Cambiar
                </button>
              </div>

              {isBusy ? (
                <div className="bank-pop-in border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] rounded-xl p-8 text-center space-y-3">
                  <Loader2 className="w-8 h-8 text-[var(--bios-accent)] animate-spin mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[var(--bios-fg)]">
                      {processingStage === 'charging'
                        ? `Realizando cobro de ${formatEmpire(parsedCents)}...`
                        : 'Verificando tarjeta del cliente...'}
                    </p>
                    <p className="text-xs text-[var(--bios-muted)]">
                      No cierres esta ventana hasta terminar.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setStep('scan');
                      }}
                      className={`px-3 py-2 text-xs font-semibold border border-[var(--bios-border)] rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        step === 'scan'
                          ? 'bios-selected'
                          : 'hover:bg-[var(--bios-inset-bg)] text-[var(--bios-fg)]'
                      }`}
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      Cámara / foto
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setStep('manual');
                      }}
                      className={`px-3 py-2 text-xs font-semibold border border-[var(--bios-border)] rounded-lg flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        step === 'manual'
                          ? 'bios-selected'
                          : 'hover:bg-[var(--bios-inset-bg)] text-[var(--bios-fg)]'
                      }`}
                    >
                      <Keyboard className="w-3.5 h-3.5 shrink-0" />
                      Pegar código QR
                    </button>
                  </div>

                  {step === 'scan' ? (
                    <QrCameraScanner
                      active={open && step === 'scan' && !isBusy}
                      helperText="Cliente: muestra el QR de tu tarjeta. Al detectarlo, el pago se realiza automáticamente al instante."
                      photoButtonLabel="Tomar foto de la tarjeta"
                      onDetected={(raw) => void handleCardPayloadAndCharge(raw)}
                      onError={(msg) => setError(msg)}
                    />
                  ) : (
                    <form onSubmit={handleManualSubmit} className="space-y-3.5">
                      <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
                        Pega el código completo leído del QR de la tarjeta (empieza
                        por{' '}
                        <strong className="text-[var(--bios-fg)]">
                          EMP1:BE-...
                        </strong>
                        ) para completar el cobro de{' '}
                        <strong className="text-[var(--bios-fg)] tabular-nums">
                          {formatEmpire(parsedCents)}
                        </strong>
                        .
                      </p>
                      <input
                        type="text"
                        required
                        autoFocus
                        maxLength={80}
                        value={manualInput}
                        onChange={(e) => {
                          setManualInput(e.target.value.toUpperCase());
                          setError('');
                        }}
                        placeholder="EMP1:BE-XXXXXX:..."
                        className="bios-input w-full px-3 py-2.5 text-xs uppercase tabular-nums tracking-wider"
                      />
                      <div className="flex justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setError('');
                            setStep('show_price');
                          }}
                          className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Ver precio
                        </button>
                        <button
                          type="submit"
                          disabled={!manualInput.trim()}
                          className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          Cobrar {formatEmpire(parsedCents)}
                        </button>
                      </div>
                    </form>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs rounded-lg"
                    >
                      {error}
                    </p>
                  )}

                  {step === 'scan' && (
                    <div className="flex justify-between gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setStep('show_price');
                        }}
                        className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                        Mostrar precio
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

        {/* STEP 4: Pago realizado */}
        {step === 'done' && payer && (
          <div key="step-done" className="space-y-4 bank-step-in">
            <div className="bank-pop-in border-2 border-[var(--bios-positive)] bg-[var(--bios-positive-bg)] rounded-2xl p-6 text-center space-y-3">
              <div className="w-16 h-16 rounded-full bg-[var(--bios-positive)] text-white flex items-center justify-center mx-auto shadow-md">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-9 h-9"
                  aria-hidden="true"
                >
                  <path d="M5 13l4 4L19 7" className="bank-check-draw" />
                </svg>
              </div>

              <div className="space-y-1">
                <p className="text-base font-bold text-[var(--bios-positive)]">
                  ¡Pago realizado!
                </p>
                <p className="font-bios-display text-4xl sm:text-5xl font-bold text-[var(--bios-fg)] tabular-nums leading-tight">
                  +{formatEmpire(chargedCents)}
                </p>
                {chargedConcept && (
                  <p className="text-xs font-medium text-[var(--bios-fg)]">
                    {chargedConcept}
                  </p>
                )}
              </div>

              <div className="border-t border-[var(--bios-positive)]/25 pt-3 text-xs text-[var(--bios-fg)] space-y-1">
                <p>
                  Pagado por <strong>{payer.displayName}</strong> (
                  <span className="tabular-nums">{payer.accountCode}</span>)
                </p>
                <p className="text-[11px] text-[var(--bios-muted)] tabular-nums">
                  Ref: {txId}
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={resetForNext}
                className="bios-btn-ghost px-4 py-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Nuevo cobro
              </button>
              <button
                type="button"
                onClick={onClose}
                className="bios-btn px-5 py-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Listo
              </button>
            </div>
          </div>
        )}
      </div>
    </BiosDialog>
  );
}
