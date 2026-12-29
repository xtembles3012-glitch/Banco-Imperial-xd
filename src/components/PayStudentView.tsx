import { useState } from 'react';
import { QrCode, Search } from 'lucide-react';
import type { DirectoryEntry, EmpireAccount } from '../types';
import {
  lookupDirectoryByCode,
  payStudentByCode,
} from '../lib/empireService';
import { parseEmpireCardInput } from '../lib/cardService';
import {
  formatEmpire,
  LIMITS,
  parseAmountToCents,
  sanitizeUiError,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';
import { QrCameraScanner } from './QrCameraScanner';
import { AnimatedEmpireAmount } from './AnimatedEmpireAmount';

interface PayStudentViewProps {
  account: EmpireAccount;
  showBalances: boolean;
  confirmThresholdCents: number;
  onGoMovements: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function PayStudentView({
  account,
  showBalances,
  confirmThresholdCents,
  onGoMovements,
  onNotify,
}: PayStudentViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [recipient, setRecipient] = useState<DirectoryEntry | null>(null);
  const [lookupError, setLookupError] = useState('');

  const [amountInput, setAmountInput] = useState('');
  const [concept, setConcept] = useState('');
  const [payError, setPayError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastRef, setLastRef] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAmount, setConfirmAmount] = useState('');
  const [confirmError, setConfirmError] = useState('');

  const [scanOpen, setScanOpen] = useState(false);
  const [scanError, setScanError] = useState('');

  const parsedCents = parseAmountToCents(amountInput);

  const runLookupWithInput = async (raw: string) => {
    setLookupError('');
    setPayError('');
    setLastRef(null);
    setRecipient(null);

    const parsed = parseEmpireCardInput(raw);
    const code = parsed ? parsed.accountCode : raw.trim().toUpperCase();
    if (!code) {
      setLookupError('Ingresa el código del estudiante (ej. BE-A7K2M9) o escanea su tarjeta QR.');
      return;
    }

    setCodeInput(code);
    setSearching(true);
    try {
      const found = await lookupDirectoryByCode(code);
      if (!found) {
        setLookupError(`No se encontró ningún estudiante con el código ${code}.`);
      } else if (found.ownerId === account.ownerId) {
        setLookupError('Ese es tu propio código. Ingresa el código de otro estudiante.');
      } else {
        setRecipient(found);
      }
    } catch (err) {
      setLookupError(sanitizeUiError(err));
    } finally {
      setSearching(false);
    }
  };

  const handleLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runLookupWithInput(codeInput);
  };

  const handleScannedRecipient = (raw: string) => {
    const parsed = parseEmpireCardInput(raw);
    if (!parsed) {
      setScanError('No se reconoció una tarjeta o código BE-XXXXXX válido.');
      return;
    }
    setScanError('');
    setScanOpen(false);
    void runLookupWithInput(parsed.accountCode);
  };

  const executePayment = async (cents: number) => {
    if (!recipient) return;
    setSubmitting(true);
    setPayError('');
    setConfirmError('');
    try {
      const txId = await payStudentByCode(
        account.ownerId,
        recipient,
        cents,
        concept,
      );
      setLastRef(txId);
      setAmountInput('');
      setConcept('');
      setConfirmOpen(false);
      setConfirmAmount('');
      onNotify(
        `Pago de ${formatEmpire(cents)} enviado a ${recipient.displayName}.`,
      );
    } catch (err) {
      const msg = sanitizeUiError(err);
      setPayError(msg);
      setConfirmError(msg);
      onNotify(msg, 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayError('');
    setLastRef(null);

    if (account.frozen) {
      setPayError('Tu cuenta está congelada y no puede enviar pagos.');
      return;
    }
    if (!recipient) {
      setPayError('Primero busca y confirma el código del destinatario.');
      return;
    }
    if (parsedCents === null || parsedCents <= 0) {
      setPayError('Ingresa un monto válido mayor a I$ 0.00.');
      return;
    }
    if (parsedCents > LIMITS.STUDENT_PAYMENT_MAX_CENTS) {
      setPayError(
        `Por seguridad, el máximo por pago es ${formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)}.`,
      );
      return;
    }
    if (parsedCents > account.balanceCents) {
      setPayError('Saldo insuficiente en tu cuenta Empire.');
      return;
    }

    if (parsedCents >= confirmThresholdCents) {
      setConfirmAmount('');
      setConfirmError('');
      setConfirmOpen(true);
      return;
    }
    await executePayment(parsedCents);
  };

  const handleConfirmSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedCents === null) return;
    const typed = parseAmountToCents(confirmAmount);
    if (typed !== parsedCents) {
      setConfirmError(
        `Escribe exactamente ${(parsedCents / 100).toFixed(2)} para autorizar el pago.`,
      );
      return;
    }
    await executePayment(parsedCents);
  };

  const balanceAfter =
    parsedCents !== null && parsedCents > 0
      ? account.balanceCents - parsedCents
      : account.balanceCents;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      <section className="lg:col-span-7 bios-frame-single">
        <div className="bios-bar px-4 py-2">
          <h2 className="text-sm font-semibold">Pagar a otro estudiante</h2>
        </div>

        <div className="p-5 space-y-5">
          {/* Step 1: Lookup by BE-XXXXXX code or card QR */}
          <form onSubmit={handleLookup} className="space-y-2">
            <label htmlFor="pay-code" className="block text-xs font-semibold text-[var(--bios-accent)]">
              1. ID Empire o código QR de la tarjeta
            </label>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                id="pay-code"
                type="text"
                maxLength={80}
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  setRecipient(null);
                  setLookupError('');
                }}
                placeholder="BE-XXXXXX o pega QR"
                className="bios-input flex-1 min-w-[160px] px-3 py-2.5 text-sm uppercase tabular-nums"
              />
              <button
                type="button"
                disabled={searching}
                onClick={() => {
                  setScanError('');
                  setScanOpen(true);
                }}
                className="bios-btn-ghost px-3 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                Escanear QR
              </button>
              <button
                type="submit"
                disabled={searching}
                className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                {searching ? 'Buscando...' : 'Buscar'}
              </button>
            </div>
            {lookupError && (
              <p role="alert" className="text-xs text-[var(--bios-negative)]">
                {lookupError}
              </p>
            )}
            {recipient && (
              <p className="border border-[var(--bios-positive)] px-3 py-2 text-xs text-[var(--bios-positive)]">
                Destinatario encontrado: <strong>{recipient.displayName}</strong> (
                {recipient.accountCode})
              </p>
            )}
          </form>

          {/* Step 2: Payment details */}
          <form
            onSubmit={handlePaySubmit}
            className="space-y-4 border-t border-[var(--bios-border-dim)] pt-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="pay-amount" className="block text-xs font-semibold">
                2. Monto a pagar (Imperial Dollars · I$)
              </label>
              <input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setPayError('');
                }}
                placeholder="0.00"
                className="bios-input w-full px-3 py-2.5 text-base font-semibold tabular-nums"
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {[10, 50, 100].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      const next = (parsedCents ?? 0) + val * 100;
                      setAmountInput((next / 100).toFixed(2));
                      setPayError('');
                    }}
                    className="bios-btn-ghost px-2.5 py-1 text-xs tabular-nums cursor-pointer whitespace-nowrap"
                  >
                    +I$ {val}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pay-concept" className="block text-xs font-semibold">
                Concepto (opcional)
              </label>
              <input
                id="pay-concept"
                type="text"
                maxLength={LIMITS.CONCEPT_MAX}
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="Ej. Proyecto, intercambio, deuda..."
                className="bios-input w-full px-3 py-2.5 text-sm"
              />
            </div>

            {payError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {payError}
              </p>
            )}

            {lastRef && (
              <div className="border border-[var(--bios-positive)] px-3 py-2.5 text-xs space-y-1.5">
                <p className="text-[var(--bios-positive)] font-semibold">
                  Pago enviado correctamente · Ref: {lastRef}
                </p>
                <button
                  type="button"
                  onClick={onGoMovements}
                  className="text-[var(--bios-accent)] underline cursor-pointer"
                >
                  Ver comprobante en Movimientos
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                account.frozen ||
                !recipient ||
                parsedCents === null ||
                parsedCents <= 0 ||
                parsedCents > account.balanceCents
              }
              className="bios-btn px-5 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Enviando...' : 'Enviar pago Empire'}
            </button>
          </form>
        </div>
      </section>

      {/* Right panel: Live preview */}
      <aside className="lg:col-span-5 bios-frame-single flex flex-col">
        <div className="bios-bar px-4 py-2">
          <h2 className="text-sm font-semibold">Resumen del pago</h2>
        </div>

        <div className="p-5 space-y-4 text-sm flex-1">
          <div className="border-b border-[var(--bios-border-dim)] pb-4">
            <p className="text-xs text-[var(--bios-muted)]">Monto</p>
            <p className="font-bios-display text-5xl leading-none text-[var(--bios-accent)] tabular-nums mt-1">
              {formatEmpire(parsedCents ?? 0)}
            </p>
          </div>

          <div className="space-y-2 text-xs tabular-nums">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--bios-muted)]">Tu saldo actual</span>
              <AnimatedEmpireAmount
                cents={account.balanceCents}
                showBalances={showBalances}
                showDelta={false}
                resetKey={account.ownerId}
              />
            </div>
            <div className="flex justify-between gap-2 font-semibold">
              <span className="text-[var(--bios-muted)]">Saldo después</span>
              <span
                className={
                  balanceAfter < 0
                    ? 'text-[var(--bios-negative)]'
                    : 'text-[var(--bios-accent)]'
                }
              >
                <AnimatedEmpireAmount
                  cents={balanceAfter}
                  showBalances={showBalances}
                  durationMs={450}
                  showDelta={false}
                  resetKey={account.ownerId}
                />
              </span>
            </div>
          </div>

          <div className="border-t border-[var(--bios-border-dim)] pt-3 text-xs text-[var(--bios-muted)] space-y-1">
            <p>Tu código propio: {account.accountCode}</p>
            <p>
              Los pagos requieren confirmación doble desde{' '}
              {formatEmpire(confirmThresholdCents)}.
            </p>
            <p>
              Límite de seguridad: máximo{' '}
              {formatEmpire(LIMITS.STUDENT_PAYMENT_MAX_CENTS)} por pago y{' '}
              {formatEmpire(LIMITS.STUDENT_TRANSFER_WINDOW_MAX_CENTS)} cada 10 min.
            </p>
          </div>
        </div>
      </aside>

      <BiosDialog
        open={confirmOpen}
        title="Confirmar pago Empire"
        onClose={() => {
          if (!submitting) setConfirmOpen(false);
        }}
      >
        <form onSubmit={handleConfirmSecurity} className="space-y-4">
          <div className="border border-[var(--bios-border-dim)] p-3 text-xs space-y-1">
            <p>
              <strong>Destinatario:</strong> {recipient?.displayName} (
              {recipient?.accountCode})
            </p>
            <p className="text-[var(--bios-accent)] font-semibold tabular-nums">
              Monto: {formatEmpire(parsedCents ?? 0)}
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-pay-amt" className="block text-xs font-semibold">
              Escribe {((parsedCents ?? 0) / 100).toFixed(2)} para autorizar
            </label>
            <input
              id="confirm-pay-amt"
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={confirmAmount}
              onChange={(e) => {
                setConfirmAmount(e.target.value);
                setConfirmError('');
              }}
              className="bios-input w-full px-3 py-2 text-sm tabular-nums"
            />
          </div>
          {confirmError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {confirmError}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Enviando...' : 'Autorizar pago'}
            </button>
          </div>
        </form>
      </BiosDialog>

      <BiosDialog
        open={scanOpen}
        title="Escanear tarjeta QR para pagar"
        onClose={() => setScanOpen(false)}
      >
        <div className="space-y-3">
          <QrCameraScanner
            active={scanOpen}
            helperText="Apunta la cámara al QR de la tarjeta o toma una foto para cargar automáticamente el ID del destinatario."
            photoButtonLabel="Tomar foto del QR"
            onDetected={handleScannedRecipient}
            onError={(msg) => setScanError(msg)}
          />
          {scanError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {scanError}
            </p>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setScanOpen(false)}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cerrar
            </button>
          </div>
        </div>
      </BiosDialog>
    </div>
  );
}
