import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { BanknoteDenomination, BanknoteStatus } from '../types';
import {
  BANKNOTE_ARTWORK,
  BANKNOTE_BACK_ARTWORK,
  BANKNOTE_BACK_QR_BOXES,
  BANKNOTE_SERIAL_BOX,
} from '../lib/banknotes';
import {
  generateBanknoteQrDataUrl,
  generateWebsiteQrDataUrl,
  getPublicSiteUrl,
} from '../lib/qrCode';
import { formatEdolarLabel, formatImperialEnglish } from '../lib/validation';

interface DigitalBillCardProps {
  denomination: BanknoteDenomination;
  code: string;
  status?: BanknoteStatus;
  note?: string;
}

export function DigitalBillCard({
  denomination,
  code,
  status = 'active',
  note,
}: DigitalBillCardProps) {
  const [showBack, setShowBack] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [siteQrDataUrl, setSiteQrDataUrl] = useState('');
  const artwork = showBack ? BANKNOTE_BACK_ARTWORK : BANKNOTE_ARTWORK[denomination];
  const serialBox = BANKNOTE_SERIAL_BOX[denomination];
  const isInactive = status !== 'active';
  const stampLabel =
    status === 'redeemed'
      ? 'CANJEADO'
      : status === 'discontinued'
        ? 'DESCONTINUADO'
        : status === 'damaged'
          ? 'DAÑADO'
          : '';
  const stampColorClass =
    status === 'discontinued'
      ? 'border-[var(--bios-accent)] text-[var(--bios-accent)]'
      : 'border-[var(--bios-negative)] text-[var(--bios-negative)]';

  useEffect(() => {
    let active = true;
    generateBanknoteQrDataUrl(code, 300)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [code]);

  useEffect(() => {
    const siteUrl = getPublicSiteUrl();
    if (!siteUrl) return;
    let active = true;
    generateWebsiteQrDataUrl(siteUrl, 300)
      .then((url) => {
        if (active) setSiteQrDataUrl(url);
      })
      .catch(() => {
        if (active) setSiteQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="border-2 border-[var(--bios-border)] bg-[var(--bios-input-bg)] shadow-[4px_4px_0_rgba(0,0,0,0.45)] overflow-hidden">
      <div className="relative aspect-[1376/768] w-full bg-[#ffffff]">
        <img
          src={artwork}
          alt={
            showBack
              ? `Parte trasera del billete de ${formatEdolarLabel(denomination)}`
              : `Billete digital de ${formatEdolarLabel(denomination)} (${formatImperialEnglish(denomination)})`
          }
          className={`w-full h-full object-fill select-none ${
            isInactive ? 'opacity-55 grayscale-[35%]' : ''
          }`}
        />

        {/* Mini QR code + Serial ID mathematically centered inside each bill's exact inner box */}
        {!showBack && (
          <div
            style={{
              left: `${(serialBox.centerX * 100).toFixed(3)}%`,
              top: `${(serialBox.centerY * 100).toFixed(3)}%`,
              width: `${(serialBox.width * 100).toFixed(2)}%`,
              height: `${(serialBox.height * 100).toFixed(2)}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center gap-[2.2%] px-[2%] pointer-events-none"
          >
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`QR del billete ${code}`}
                className="h-[72%] aspect-square bg-white shrink-0 [image-rendering:pixelated]"
              />
            )}
            <span className="font-bold tracking-[0.02em] tabular-nums text-[#0b2416] text-[7px] sm:text-[9px] leading-none whitespace-nowrap">
              {code}
            </span>
          </div>
        )}

        {/* Reverse dual QR codes: Left = Banknote QR, Right = Website QR */}
        {showBack && (
          <>
            <div
              style={{
                left: `${(BANKNOTE_BACK_QR_BOXES.bill.centerX * 100).toFixed(3)}%`,
                top: `${(BANKNOTE_BACK_QR_BOXES.bill.centerY * 100).toFixed(3)}%`,
                width: `${(BANKNOTE_BACK_QR_BOXES.bill.width * 100).toFixed(2)}%`,
                height: `${(BANKNOTE_BACK_QR_BOXES.bill.height * 100).toFixed(2)}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center p-[1%] gap-[3%] pointer-events-none"
            >
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR del billete ${code}`}
                  className="w-[82%] max-h-[82%] aspect-square bg-white object-contain [image-rendering:pixelated]"
                />
              )}
              <span className="font-bold tracking-[0.06em] uppercase text-[#0b2416] text-[6px] sm:text-[8px] leading-none whitespace-nowrap">
                Billete
              </span>
            </div>

            <div
              style={{
                left: `${(BANKNOTE_BACK_QR_BOXES.site.centerX * 100).toFixed(3)}%`,
                top: `${(BANKNOTE_BACK_QR_BOXES.site.centerY * 100).toFixed(3)}%`,
                width: `${(BANKNOTE_BACK_QR_BOXES.site.width * 100).toFixed(2)}%`,
                height: `${(BANKNOTE_BACK_QR_BOXES.site.height * 100).toFixed(2)}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center p-[1%] gap-[3%] pointer-events-none"
            >
              {siteQrDataUrl && (
                <img
                  src={siteQrDataUrl}
                  alt="QR de la página web Imperial Bank"
                  className="w-[82%] max-h-[82%] aspect-square bg-white object-contain [image-rendering:pixelated]"
                />
              )}
              <span className="font-bold tracking-[0.06em] uppercase text-[#0b2416] text-[6px] sm:text-[8px] leading-none whitespace-nowrap">
                Página web
              </span>
            </div>
          </>
        )}

        {isInactive && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span
              className={`border-2 bg-black/80 px-4 py-1 text-sm sm:text-base font-bold tracking-[0.18em] uppercase -rotate-6 ${stampColorClass}`}
            >
              {stampLabel}
            </span>
          </div>
        )}
      </div>

      {/* Crisp accessible footer strip + flip button */}
      <div className="bg-[#000058] border-t border-[var(--bios-border)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <p className="font-semibold text-[var(--bios-accent)] leading-tight">
            {showBack ? 'Reverso · ' : 'Frente · '}
            {formatEdolarLabel(denomination)}
          </p>
          {note && (
            <p className="text-[var(--bios-muted)] truncate max-w-[220px]">
              {note}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowBack((v) => !v)}
            className="bios-btn-ghost px-2 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3 shrink-0" />
            {showBack ? 'Ver frente' : 'Ver atrás'}
          </button>
          <span className="font-bold tracking-wider tabular-nums text-[var(--bios-fg)] bg-black/45 border border-[var(--bios-border-dim)] px-2 py-1 whitespace-nowrap">
            {code}
          </span>
        </div>
      </div>
    </div>
  );
}
