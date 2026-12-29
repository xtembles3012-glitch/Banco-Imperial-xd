import { useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Camera,
  Copy,
  CreditCard,
  Pencil,
  QrCode,
  ShoppingBag,
} from 'lucide-react';
import type { EmpireAccount, EmpireLedgerEntry } from '../types';
import { updateMyDisplayName } from '../lib/empireService';
import { redeemBanknoteByCode, type RedeemResult } from '../lib/banknotes';
import {
  formatEdolarLabel,
  formatShortDate,
  LEDGER_KIND_LABELS,
  LIMITS,
  maskEmpire,
  sanitizeUiError,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';
import { DigitalBillCard } from './DigitalBillCard';
import { VerifyBanknoteDialog } from './VerifyBanknoteDialog';
import { EmpireCreditCardDialog } from './EmpireCreditCardDialog';
import { ChargeCardDialog } from './ChargeCardDialog';
import { AnimatedEmpireAmount } from './AnimatedEmpireAmount';
import {
  appendPendingRedeemCode,
  HIGH_DEMAND_MESSAGE,
  isQuotaExceededError,
  notifyQuotaVaultChanged,
} from '../lib/quotaVault';

interface MyAccountViewProps {
  account: EmpireAccount;
  ledger: EmpireLedgerEntry[];
  showBalances: boolean;
  isAdmin?: boolean;
  onGoStore: () => void;
  onGoPay: () => void;
  onGoMovements: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function MyAccountView({
  account,
  ledger,
  showBalances,
  isAdmin = false,
  onGoStore,
  onGoPay,
  onGoMovements,
  onNotify,
}: MyAccountViewProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState(account.displayName);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');

  // Redeem digital Edólar banknote dialog
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const [redeemResult, setRedeemResult] = useState<RedeemResult | null>(null);

  // Verify digital Edólar banknote (QR / ID) dialog
  const [verifyOpen, setVerifyOpen] = useState(false);

  // Empire Bank Imperial Credit Card with QR dialog
  const [cardOpen, setCardOpen] = useState(false);

  // Card-present receiver modal (charge a buyer's QR card with camera/photo)
  const [chargeOpen, setChargeOpen] = useState(false);

  const recent = ledger.slice(0, 5);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(account.accountCode);
      onNotify(`Código copiado: ${account.accountCode}`);
    } catch {
      onNotify(`Tu código es ${account.accountCode}`);
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError('');
    const clean = editName.trim();
    if (!clean) {
      setEditError('Ingresa un nombre visible válido.');
      return;
    }
    setSaving(true);
    try {
      await updateMyDisplayName(account.ownerId, account.accountCode, clean);
      setEditOpen(false);
      onNotify('Nombre actualizado.');
    } catch (err) {
      setEditError(sanitizeUiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRedeemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRedeemError('');
    setRedeemResult(null);
    setRedeeming(true);
    try {
      const res = await redeemBanknoteByCode(account.ownerId, redeemCode);
      setRedeemResult(res);
      setRedeemCode('');
      onNotify(
        `¡Canjeado! Se sumaron ${formatEdolarLabel(res.denomination)} a tu cuenta.`,
      );
    } catch (err) {
      if (isQuotaExceededError(err)) {
        try {
          const saved = await appendPendingRedeemCode(account.ownerId, redeemCode);
          notifyQuotaVaultChanged();
          setRedeemCode('');
          const msg = saved.added
            ? `${HIGH_DEMAND_MESSAGE} Tu código quedó guardado en el registro sellado de tu cuenta para acreditarse al volver el servicio.`
            : `${HIGH_DEMAND_MESSAGE} Ese código ya está guardado en el registro sellado de tu cuenta.`;
          setRedeemError(msg);
          onNotify(HIGH_DEMAND_MESSAGE, 'err');
        } catch (vaultErr) {
          setRedeemError(sanitizeUiError(vaultErr));
        }
        return;
      }
      setRedeemError(sanitizeUiError(err));
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
      {/* Left panel: Account summary & actions */}
      <section className="lg:col-span-6 bios-frame-single flex flex-col">
        <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2">
          <h2 className="text-sm font-semibold">Mi cuenta Imperial</h2>
          <span className="text-xs font-medium">
            {account.frozen ? 'Congelada' : 'Activa'}
          </span>
        </div>

        <div className="p-5 flex-1 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[var(--bios-muted)]">Titular</p>
                <p className="text-lg font-semibold break-words">
                  {account.displayName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditName(account.displayName);
                  setEditError('');
                  setEditOpen(true);
                }}
                className="bios-btn-ghost px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5 shrink-0" />
                Editar
              </button>
            </div>

            <div className="border-y border-[var(--bios-border-dim)] py-4">
              <p className="text-xs text-[var(--bios-muted)]">Saldo disponible</p>
              <p className="font-bios-display text-5xl sm:text-6xl leading-none text-[var(--bios-accent)] tabular-nums mt-1">
                <AnimatedEmpireAmount
                  cents={account.balanceCents}
                  showBalances={showBalances}
                  resetKey={account.ownerId}
                />
              </p>
            </div>

            <div className="border border-[var(--bios-border-dim)] px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[var(--bios-muted)]">
                  Tu código para recibir pagos
                </p>
                <p className="text-base font-bold text-[var(--bios-fg)] tabular-nums tracking-wider">
                  {account.accountCode}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                Copiar
              </button>
            </div>

            {account.frozen && (
              <p className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs">
                Tu cuenta está congelada temporalmente. No puedes comprar ni enviar
                pagos hasta que el administrador la reactive.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCardOpen(true)}
                className="bios-btn px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                Mi tarjeta QR
              </button>
              <button
                type="button"
                disabled={account.frozen}
                onClick={() => setChargeOpen(true)}
                className="bios-btn px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4 shrink-0" />
                Cobrar con tarjeta
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={account.frozen}
                onClick={() => {
                  setRedeemCode('');
                  setRedeemError('');
                  setRedeemResult(null);
                  setRedeemOpen(true);
                }}
                className="bios-btn px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Banknote className="w-4 h-4 shrink-0" />
                Canjear billete
              </button>
              <button
                type="button"
                onClick={() => setVerifyOpen(true)}
                className="bios-btn-ghost px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 shrink-0" />
                Verificar QR / ID
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onGoStore}
                className="bios-btn-ghost px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                Ir a la Tienda
              </button>
              <button
                type="button"
                onClick={onGoPay}
                disabled={account.frozen || account.balanceCents === 0}
                className="bios-btn-ghost px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight className="w-4 h-4 shrink-0" />
                Pagar a estudiante
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Right panel: Recent movements */}
      <aside className="lg:col-span-6 bios-frame-single flex flex-col">
        <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2">
          <h2 className="text-sm font-semibold">Movimientos recientes</h2>
          <button
            type="button"
            onClick={onGoMovements}
            className="text-xs font-semibold underline cursor-pointer whitespace-nowrap"
          >
            Ver todos
          </button>
        </div>

        <div className="p-5 flex-1">
          {recent.length === 0 ? (
            <div className="py-6 text-sm text-[var(--bios-muted)] space-y-2">
              <p>Aún no tienes movimientos registrados en Imperial Bank.</p>
              <p className="text-xs">
                Cuando recibas fondos del banco, pagues a un compañero o compres en la
                tienda, aparecerán aquí automáticamente.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--bios-border-dim)]/50">
              {recent.map((tx) => {
                const isCredit = tx.toUserId === account.ownerId;
                return (
                  <li
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-4 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--bios-fg)] truncate">
                        {LEDGER_KIND_LABELS[tx.kind]}
                      </p>
                      <p className="text-xs text-[var(--bios-muted)] truncate">
                        {isCredit ? `De: ${tx.fromLabel}` : `Para: ${tx.toLabel}`}
                        {tx.concept ? ` · ${tx.concept}` : ''}
                      </p>
                      <p className="text-xs text-[var(--bios-muted)] tabular-nums">
                        {formatShortDate(tx.createdAt ? tx.createdAt.toDate() : null)}
                      </p>
                    </div>
                    <span
                      className={`font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        isCredit
                          ? 'text-[var(--bios-positive)]'
                          : 'text-[var(--bios-negative)]'
                      }`}
                    >
                      {showBalances
                        ? `${isCredit ? '+' : '-'}${maskEmpire(true, tx.amountCents)}`
                        : 'I$ ••••••'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      <BiosDialog
        open={editOpen}
        title="Editar nombre visible"
        onClose={() => {
          if (!saving) setEditOpen(false);
        }}
      >
        <form onSubmit={handleSaveName} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="my-name" className="block text-xs font-semibold">
              Nombre que verán otros estudiantes al pagarte
            </label>
            <input
              id="my-name"
              type="text"
              required
              maxLength={LIMITS.DISPLAY_NAME_MAX}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="bios-input w-full px-3 py-2 text-sm"
            />
          </div>
          {editError && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {editError}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              disabled={saving}
              className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </form>
      </BiosDialog>

      <BiosDialog
        open={redeemOpen}
        title="Canjear billete impreso Imperial Dollar"
        onClose={() => {
          if (!redeeming) setRedeemOpen(false);
        }}
      >
        {redeemResult ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-[var(--bios-positive)]">
              ¡Canje exitoso! +{formatEdolarLabel(redeemResult.denomination)} agregados
              a tu cuenta.
            </p>
            <DigitalBillCard
              denomination={redeemResult.denomination}
              code={redeemResult.code}
              status="redeemed"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setRedeemResult(null);
                  setRedeemCode('');
                }}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Canjear otro
              </button>
              <button
                type="button"
                onClick={() => setRedeemOpen(false)}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Listo
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRedeemSubmit} className="space-y-4">
            <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
              Ingresa el código único del billete de Imperial Dollar impreso que te
              entregó Dirección (ej.{' '}
              <strong className="text-[var(--bios-fg)]">ED-20-XXXXXXXX-XXXX</strong>).
              Los códigos se renuevan cada 3 días para otras cuentas, pero solo
              puedes reclamar cada código una vez por cuenta.
            </p>
            <div className="space-y-1.5">
              <label htmlFor="redeem-code" className="block text-xs font-semibold">
                Código del billete
              </label>
              <input
                id="redeem-code"
                type="text"
                required
                autoFocus
                maxLength={32}
                value={redeemCode}
                onChange={(e) => {
                  setRedeemCode(e.target.value.toUpperCase());
                  setRedeemError('');
                }}
                placeholder="ED-20-XXXXXXXX-XXXX"
                className="bios-input w-full px-3 py-2.5 text-sm uppercase tabular-nums tracking-wider"
              />
            </div>
            {redeemError && (
              <p
                role="alert"
                className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
              >
                {redeemError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={redeeming}
                onClick={() => setRedeemOpen(false)}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={redeeming || !redeemCode.trim()}
                className="bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {redeeming ? 'Verificando...' : 'Canjear Imperial Dollar'}
              </button>
            </div>
          </form>
        )}
      </BiosDialog>

      <VerifyBanknoteDialog
        open={verifyOpen}
        currentUserId={account.ownerId}
        accountFrozen={account.frozen}
        onClose={() => setVerifyOpen(false)}
        onRedeemCode={(verifiedCode) => {
          setVerifyOpen(false);
          setRedeemCode(verifiedCode);
          setRedeemError('');
          setRedeemResult(null);
          setRedeemOpen(true);
        }}
      />

      <EmpireCreditCardDialog
        open={cardOpen}
        account={account}
        isAdmin={isAdmin}
        onClose={() => setCardOpen(false)}
        onNotify={onNotify}
      />

      <ChargeCardDialog
        open={chargeOpen}
        account={account}
        onClose={() => setChargeOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
