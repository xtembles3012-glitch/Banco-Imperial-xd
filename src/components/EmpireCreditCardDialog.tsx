import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import type { CardConfig, EmpireAccount } from '../types';
import { generateBanknoteQrDataUrl } from '../lib/qrCode';
import { exportCreditCardPdf } from '../lib/creditCardPdf';
import {
  CARD_COPY_COOLDOWN_DAYS,
  encodeEmpireCardQr,
  getCardCopyStatus,
  getOrCreateCardConfig,
  recordCardCopy,
  updateCardSettings,
} from '../lib/cardService';
import { formatEmpire, sanitizeUiError } from '../lib/validation';
import { BiosDialog } from './BiosDialog';

interface EmpireCreditCardDialogProps {
  open: boolean;
  account: EmpireAccount;
  isAdmin?: boolean;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const CHARGE_LIMIT_PRESETS = [
  5000, // E$ 50
  10000, // E$ 100
  50000, // E$ 500
  100000, // E$ 1,000
  500000, // E$ 5,000
] as const;

export function EmpireCreditCardDialog({
  open,
  account,
  isAdmin = false,
  onClose,
  onNotify,
}: EmpireCreditCardDialogProps) {
  const [cardConfig, setCardConfig] = useState<CardConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [flipped, setFlipped] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFlipped(false);
    setError('');
    setLoadingConfig(true);
    let active = true;

    getOrCreateCardConfig(account)
      .then((cfg) => {
        if (!active) return;
        setCardConfig(cfg);
      })
      .catch((err) => {
        if (!active) return;
        setCardConfig(null);
        setError(sanitizeUiError(err));
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });

    return () => {
      active = false;
    };
  }, [open, account.ownerId, account.accountCode]);

  const qrPayload = cardConfig?.cardToken
    ? encodeEmpireCardQr(account.accountCode, cardConfig.cardToken)
    : account.accountCode;

  useEffect(() => {
    if (!open || loadingConfig) return;
    let active = true;
    generateBanknoteQrDataUrl(qrPayload, 600)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, loadingConfig, qrPayload]);

  const cleanName = (account.fullName || account.displayName || 'TITULAR IMPERIAL')
    .trim()
    .toUpperCase();
  const cvvSuffix =
    account.accountCode.replace(/[^A-Z0-9]/g, '').slice(-3) || '001';

  const cardEnabled = cardConfig ? cardConfig.enabled : true;
  const adminFrozen = cardConfig?.adminFrozen === true;
  const copyStatus = getCardCopyStatus(cardConfig);
  const copyBlocked = !isAdmin && !copyStatus.canCopy;

  const statusText = account.frozen
    ? 'CUENTA CONGELADA'
    : adminFrozen
      ? 'CONGELADA POR ADMIN'
      : cardEnabled
        ? 'ACTIVA'
        : 'PAUSADA';

  const statusClasses =
    account.frozen || adminFrozen
      ? 'bg-[#a81616] border-[#ffa0a0] text-white'
      : !cardEnabled
        ? 'bg-[#94660c] border-[#ffe078] text-white'
        : 'bg-[#125c34] border-[#91ffaf] text-white';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(account.accountCode);
      onNotify(`Código copiado: ${account.accountCode}`);
    } catch {
      onNotify(`Tu código es ${account.accountCode}`);
    }
  };

  const handleCopyQrPayload = async () => {
    try {
      await navigator.clipboard.writeText(qrPayload);
      onNotify('Código QR completo de tu tarjeta copiado.');
    } catch {
      onNotify(`Código de cuenta: ${account.accountCode}`);
    }
  };

  const handleToggleEnabled = async () => {
    if (!cardConfig) return;
    if (adminFrozen && !isAdmin) {
      setError('Tu tarjeta fue congelada por el administrador. Solo Dirección puede reactivarla.');
      return;
    }
    setError('');
    setSavingSettings(true);
    try {
      const next = await updateCardSettings(cardConfig, {
        enabled: !cardConfig.enabled,
      });
      setCardConfig(next);
      onNotify(
        next.enabled
          ? 'Cobros con tarjeta QR activados.'
          : 'Cobros con tarjeta QR pausados por seguridad.',
      );
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangeLimit = async (nextLimit: number) => {
    if (!cardConfig || nextLimit === cardConfig.maxChargeCents) return;
    setError('');
    setSavingSettings(true);
    try {
      const next = await updateCardSettings(cardConfig, {
        maxChargeCents: nextLimit,
      });
      setCardConfig(next);
      onNotify(`Límite por cobro actualizado a ${formatEmpire(next.maxChargeCents)}.`);
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRotateToken = async () => {
    if (!cardConfig) return;
    setError('');
    setSavingSettings(true);
    try {
      const next = await updateCardSettings(cardConfig, { rotateToken: true });
      setCardConfig(next);
      onNotify(
        'Nuevo QR generado. Las tarjetas impresas anteriores ya no permitirán cobros.',
      );
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!cardConfig) return;
    if (copyBlocked) {
      setError(
        `Solo puedes hacer una copia cada ${CARD_COPY_COOLDOWN_DAYS} días. Disponible en ${copyStatus.remainingDays} día(s).`,
      );
      return;
    }
    setError('');
    setDownloading(true);
    try {
      const refreshed = await recordCardCopy(cardConfig, isAdmin);
      setCardConfig(refreshed);
      const { filename } = await exportCreditCardPdf(account, {
        qrPayload,
        cardEnabled,
        adminFrozen,
      });
      onNotify(
        isAdmin
          ? `Tarjeta PDF descargada (Admin): ${filename}`
          : `Copia de tarjeta PDF descargada. Próxima copia en ${CARD_COPY_COOLDOWN_DAYS} días.`,
      );
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <BiosDialog
      open={open}
      title="Mi tarjeta Imperial QR"
      maxWidthClass="max-w-2xl"
      onClose={() => {
        if (!downloading && !savingSettings) onClose();
      }}
    >
      <div className="space-y-4">
        <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
          El código QR de tu tarjeta incluye una llave segura privada para pagar
          incluso <strong className="text-[var(--bios-fg)]">sin llevar celular</strong>.
          Muestra tu tarjeta impresa o en pantalla al vendedor para que la escanee y
          te cobre al instante.
        </p>

        {/* Interactive ISO/IEC 7810 ID-1 credit card with 3D flip */}
        <div className="w-full max-w-[490px] mx-auto [perspective:1200px]">
          <div
            role="button"
            tabIndex={0}
            aria-label={
              flipped
                ? 'Reverso de la tarjeta. Haz clic para ver el frente.'
                : 'Frente de la tarjeta. Haz clic para ver el reverso.'
            }
            onClick={() => setFlipped((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setFlipped((prev) => !prev);
              }
            }}
            className={`relative w-full aspect-[85.6/53.98] cursor-pointer select-none transition-transform duration-500 [transform-style:preserve-3d] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bios-accent)] ${
              flipped ? '[transform:rotateY(180deg)]' : ''
            }`}
          >
            {/* FRONT FACE */}
            <div className="absolute inset-0 overflow-hidden border-2 border-[#ffff55] bg-[linear-gradient(155deg,#00005c_0%,#00194f_52%,#0a2e20_100%)] text-white shadow-xl [backface-visibility:hidden]">
              <div className="absolute inset-1.5 border border-[#ffff55]/55 pointer-events-none" />
              <div className="absolute inset-0 opacity-15 pointer-events-none bg-[repeating-linear-gradient(135deg,#ffff55_0px,#ffff55_1px,transparent_1px,transparent_14px)]" />

              <div className="relative h-full flex flex-col justify-between p-3 sm:p-5">
                {/* Top header */}
                <div className="flex items-center justify-between gap-2 pb-1.5 sm:pb-2 border-b border-[#ffff55]/60">
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    <div className="w-7 h-7 sm:w-9 sm:h-9 bg-[#ffff55] p-0.5 shrink-0 flex items-center justify-center border border-[#000040]">
                      <img
                        src="/favicon.ico"
                        alt="Emblema Imperial Bank"
                        className="w-full h-full object-contain mix-blend-multiply"
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <p className="font-bios-display text-base sm:text-xl text-[#ffff55] tracking-wide truncate">
                        IMPERIAL BANK
                      </p>
                      <p className="text-[9px] sm:text-[11px] font-semibold text-[#dce8ff] tracking-widest truncate">
                        IMPERIAL CARD · IMPERIAL DOLLAR
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold tracking-wider border shrink-0 ${statusClasses}`}
                  >
                    {statusText}
                  </span>
                </div>

                {/* Middle + bottom grid */}
                <div className="flex-1 grid grid-cols-12 gap-2 sm:gap-3 items-center pt-1.5 sm:pt-2 min-h-0">
                  <div className="col-span-7 flex flex-col justify-between h-full py-0.5 sm:py-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <svg
                        viewBox="0 0 42 32"
                        className="w-9 h-7 sm:w-12 sm:h-9 shrink-0"
                        aria-hidden="true"
                      >
                        <rect
                          x="1"
                          y="1"
                          width="40"
                          height="30"
                          rx="4"
                          fill="#e5c76b"
                          stroke="#8a6a14"
                          strokeWidth="1.8"
                        />
                        <line x1="1" y1="11" x2="14" y2="11" stroke="#8a6a14" strokeWidth="1.4" />
                        <line x1="1" y1="21" x2="14" y2="21" stroke="#8a6a14" strokeWidth="1.4" />
                        <line x1="28" y1="11" x2="41" y2="11" stroke="#8a6a14" strokeWidth="1.4" />
                        <line x1="28" y1="21" x2="41" y2="21" stroke="#8a6a14" strokeWidth="1.4" />
                        <line x1="14" y1="1" x2="14" y2="31" stroke="#8a6a14" strokeWidth="1.4" />
                        <line x1="28" y1="1" x2="28" y2="31" stroke="#8a6a14" strokeWidth="1.4" />
                        <rect
                          x="14"
                          y="9"
                          width="14"
                          height="14"
                          rx="2"
                          fill="none"
                          stroke="#8a6a14"
                          strokeWidth="1.4"
                        />
                      </svg>
                      <Wifi
                        className="w-4 h-4 sm:w-5 sm:h-5 text-[#ffff55]/90 rotate-90 shrink-0"
                        aria-hidden="true"
                      />
                    </div>

                    <div className="space-y-1 sm:space-y-1.5 min-w-0">
                      <div>
                        <p className="text-[8px] sm:text-[9px] text-[#b9cceb] tracking-widest">
                          CÓDIGO DE CUENTA
                        </p>
                        <p className="text-sm sm:text-xl font-bold text-white tabular-nums tracking-wider truncate">
                          {account.accountCode}
                        </p>
                      </div>
                      <div>
                        <p className="text-[8px] sm:text-[9px] text-[#b9cceb] tracking-widest">
                          TITULAR
                        </p>
                        <p className="text-[11px] sm:text-sm font-bold text-[#ffff96] truncate">
                          {cleanName}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Large crisp scannable QR badge */}
                  <div className="col-span-5 flex flex-col items-center justify-center gap-1 sm:gap-1.5">
                    <div className="w-full max-w-[116px] sm:max-w-[144px] aspect-square bg-white border-2 border-[#ffff55] p-1 sm:p-1.5 flex items-center justify-center shadow-md">
                      {!loadingConfig && qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`Código QR seguro de la tarjeta ${account.accountCode}`}
                          className="w-full h-full object-contain [image-rendering:pixelated]"
                        />
                      ) : (
                        <span className="text-[10px] font-bold text-black text-center">
                          Generando...
                        </span>
                      )}
                    </div>
                    <span className="text-[9px] sm:text-[10px] font-bold tracking-widest text-[#ffff55] whitespace-nowrap">
                      ESCANEA PARA PAGAR
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* BACK FACE */}
            <div className="absolute inset-0 overflow-hidden border-2 border-[#ffff55] bg-[linear-gradient(155deg,#000048_0%,#061844_100%)] text-white shadow-xl [backface-visibility:hidden] [transform:rotateY(180deg)]">
              <div className="h-full flex flex-col justify-between pt-2.5 sm:pt-4 pb-2 sm:pb-3">
                <div className="w-full h-8 sm:h-11 bg-[#0b0b10] border-y border-[#33334a]" />

                <div className="px-3 sm:px-5 space-y-0.5 sm:space-y-1">
                  <div className="flex items-stretch gap-2">
                    <div className="flex-1 bg-[#f8f8f4] text-[#1c2438] px-2.5 sm:px-3 py-1 sm:py-1.5 flex items-center justify-between min-w-0">
                      <span className="font-serif italic text-[11px] sm:text-sm truncate">
                        {cleanName}
                      </span>
                      <span className="text-[8px] sm:text-[9px] font-bold text-[#0b5c2b] ml-2 shrink-0">
                        IMPERIAL OK
                      </span>
                    </div>
                    <div className="w-12 sm:w-14 bg-[#ffff55] text-[#000048] font-bold text-xs sm:text-sm flex items-center justify-center tabular-nums shrink-0">
                      {cvvSuffix}
                    </div>
                  </div>
                  <div className="flex justify-between text-[8px] sm:text-[9px] text-[#becde6] tracking-wider">
                    <span>FIRMA AUTORIZADA</span>
                    <span>CÓDIGO VERIF.</span>
                  </div>
                </div>

                <div className="px-3 sm:px-5 flex items-end justify-between gap-2.5 sm:gap-3">
                  <div className="space-y-1 sm:space-y-1.5 min-w-0">
                    <p className="text-[9px] sm:text-[11px] leading-snug text-[#e1e8f5]">
                      Tarjeta estudiantil oficial de Imperial Bank. Válida para
                      pagar y recibir pagos en Imperial Dollars. Copia física
                      permitida cada 14 días.
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-[#ffff55] tabular-nums tracking-wider">
                      {account.accountCode}
                    </p>
                    <p className="text-[8px] sm:text-[9px] text-[#b4c6e0] tracking-widest">
                      IMPERIAL BANK · USO ESCOLAR INTERNO
                    </p>
                  </div>

                  <div className="w-16 h-16 sm:w-24 sm:h-24 bg-white border-2 border-[#ffff55] p-1 shrink-0 flex items-center justify-center">
                    {!loadingConfig && qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt={`Código QR respaldo ${account.accountCode}`}
                        className="w-full h-full object-contain [image-rendering:pixelated]"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-[var(--bios-muted)]">
          Haz clic en la tarjeta para voltearla · Tu ID público es{' '}
          <strong className="text-[var(--bios-fg)] tabular-nums">
            {account.accountCode}
          </strong>
        </p>

        {/* Card security controls */}
        {cardConfig && (
          <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--bios-accent)]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                Seguridad de cobros con tarjeta
              </div>
              <button
                type="button"
                disabled={savingSettings || (adminFrozen && !isAdmin)}
                onClick={handleToggleEnabled}
                className={`px-3 py-1 text-xs font-semibold border cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                  adminFrozen
                    ? 'border-[var(--bios-negative)] text-[var(--bios-negative)]'
                    : cardConfig.enabled
                      ? 'border-[var(--bios-positive)] text-[var(--bios-positive)] hover:bg-white/10'
                      : 'border-[var(--bios-accent)] text-[var(--bios-accent)] hover:bg-white/10'
                }`}
              >
                {adminFrozen
                  ? 'CONGELADA POR ADMIN'
                  : cardConfig.enabled
                    ? 'Cobros: ACTIVOS (Pausar)'
                    : 'Cobros: PAUSADOS (Activar)'}
              </button>
            </div>

            {adminFrozen && (
              <p className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs">
                Esta tarjeta fue congelada por el administrador de Imperial Bank. Los
                cobros con QR están bloqueados hasta que Dirección la descongele.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border border-[var(--bios-border-dim)]/70 bg-[var(--bios-surface)] px-3 py-2">
              <span className="text-[var(--bios-muted)]">
                Copias de la tarjeta (límite: 1 cada {CARD_COPY_COOLDOWN_DAYS} días):
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  copyBlocked
                    ? 'text-[var(--bios-accent)]'
                    : 'text-[var(--bios-positive)]'
                }`}
              >
                {copyStatus.canCopy
                  ? 'Copia disponible ahora'
                  : `Próxima copia en ${copyStatus.remainingDays} día(s) · ${copyStatus.nextCopyDate?.toLocaleDateString('es-MX')}`}
                {isAdmin && !copyStatus.canCopy ? ' (Admin sin espera)' : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--bios-muted)]">
                Máximo por cobro escaneado:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {CHARGE_LIMIT_PRESETS.map((limit) => (
                  <button
                    key={limit}
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleChangeLimit(limit)}
                    className={`px-2 py-1 text-[11px] font-semibold border tabular-nums cursor-pointer whitespace-nowrap ${
                      cardConfig.maxChargeCents === limit
                        ? 'bios-selected border-[var(--bios-accent)]'
                        : 'border-[var(--bios-border-dim)] hover:bg-white/10'
                    }`}
                  >
                    {formatEmpire(limit).replace('.00', '')}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--bios-border-dim)]/60">
              <p className="text-[11px] text-[var(--bios-muted)]">
                ¿Perdiste tu tarjeta? Regenera el QR para anular la anterior.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={handleCopyQrPayload}
                  className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3 shrink-0" />
                  Copiar QR
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={handleRotateToken}
                  className="bios-btn-ghost px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3 shrink-0" />
                  Regenerar QR
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setFlipped((prev) => !prev)}
            className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5 shrink-0" />
            {flipped ? 'Ver frente' : 'Ver reverso'}
          </button>
          <button
            type="button"
            onClick={handleCopyCode}
            className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5 shrink-0" />
            Copiar ID
          </button>
          <button
            type="button"
            disabled={downloading || loadingConfig || !cardConfig || copyBlocked}
            onClick={handleDownloadPdf}
            className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            {downloading
              ? 'Generando PDF...'
              : copyBlocked
                ? `Copia disponible en ${copyStatus.remainingDays}d`
                : 'Descargar copia PDF'}
          </button>
        </div>
      </div>
    </BiosDialog>
  );
}
