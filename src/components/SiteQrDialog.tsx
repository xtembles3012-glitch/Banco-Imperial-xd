import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download } from 'lucide-react';
import { BiosDialog } from './BiosDialog';

interface SiteQrDialogProps {
  open: boolean;
  onClose: () => void;
}

function getDefaultShareUrl(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  // In AI Studio dev preview, prefer the public shared preview URL so phones can open it directly
  if (origin.includes('://ais-dev-')) {
    return origin.replace('://ais-dev-', '://ais-pre-');
  }
  return origin;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function SiteQrDialog({ open, onClose }: SiteQrDialogProps) {
  const [url, setUrl] = useState<string>(() => getDefaultShareUrl());
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const trimmedUrl = url.trim();
  const validUrl = isSafeHttpUrl(trimmedUrl);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    if (!url.trim()) {
      setUrl(getDefaultShareUrl());
    }
  }, [open, url]);

  useEffect(() => {
    if (!open || !validUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(trimmedUrl, {
      width: 600,
      margin: 3,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, trimmedUrl, validUrl]);

  const handleCopy = async () => {
    if (!validUrl) return;
    try {
      await navigator.clipboard.writeText(trimmedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!validUrl || !qrDataUrl) return;
    setDownloading(true);
    try {
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('No se pudo generar la imagen QR.'));
        img.src = qrDataUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crisp printable poster background
      ctx.fillStyle = '#000070';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Gold double frame
      ctx.strokeStyle = '#ffff55';
      ctx.lineWidth = 10;
      ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
      ctx.lineWidth = 3;
      ctx.strokeRect(38, 38, canvas.width - 76, canvas.height - 76);

      // Header text
      ctx.fillStyle = '#ffff55';
      ctx.textAlign = 'center';
      ctx.font = 'bold 54px "IBM Plex Mono", monospace';
      ctx.fillText('IMPERIAL BANK', canvas.width / 2, 118);

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 22px "IBM Plex Mono", monospace';
      ctx.fillText('ESCANEA PARA ENTRAR', canvas.width / 2, 160);

      // White QR container
      const qrBox = 560;
      const qrX = (canvas.width - qrBox) / 2;
      const qrY = 198;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qrX, qrY, qrBox, qrBox);
      ctx.strokeStyle = '#ffff55';
      ctx.lineWidth = 6;
      ctx.strokeRect(qrX, qrY, qrBox, qrBox);
      ctx.drawImage(qrImg, qrX + 16, qrY + 16, qrBox - 32, qrBox - 32);

      // Footer URL caption (wrapped nicely if long)
      ctx.fillStyle = '#ffff55';
      ctx.font = '600 18px "IBM Plex Mono", monospace';
      const display =
        trimmedUrl.length > 52 ? `${trimmedUrl.slice(0, 52)}...` : trimmedUrl;
      ctx.fillText(display, canvas.width / 2, 822);

      ctx.fillStyle = '#c8d8f8';
      ctx.font = 'normal 18px "IBM Plex Mono", monospace';
      ctx.fillText('Abre la cámara de tu celular y apunta al QR', canvas.width / 2, 860);

      const link = document.createElement('a');
      link.download = 'imperial-bank-qr-web.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <BiosDialog
      open={open}
      title="Código QR de la página web"
      maxWidthClass="max-w-sm"
      onClose={onClose}
    >
      <div className="space-y-4 text-center">
        <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
          Escanea este código QR con la cámara de cualquier celular para abrir{' '}
          <strong className="text-[var(--bios-fg)]">Imperial Bank</strong> al instante.
        </p>

        <div className="mx-auto w-56 h-56 sm:w-64 sm:h-64 bg-white border-4 border-[var(--bios-accent)] p-2 flex items-center justify-center shadow-[5px_5px_0_rgba(0,0,0,0.45)]">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="Código QR para abrir Imperial Bank"
              className="w-full h-full object-contain [image-rendering:pixelated]"
            />
          ) : (
            <span className="text-xs font-semibold text-black px-2">
              {validUrl ? 'Generando QR...' : 'Escribe un enlace http/https válido'}
            </span>
          )}
        </div>

        <div className="space-y-1.5 text-left">
          <label
            htmlFor="site-qr-url"
            className="block text-[11px] font-semibold text-[var(--bios-muted)]"
          >
            Enlace de la web
          </label>
          <input
            id="site-qr-url"
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setCopied(false);
            }}
            placeholder="https://..."
            className="bios-input w-full px-2.5 py-2 text-xs tabular-nums"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            disabled={!validUrl}
            onClick={() => void handleCopy()}
            className="bios-btn-ghost px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0 text-[var(--bios-positive)]" />
                Copiado
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                Copiar enlace
              </>
            )}
          </button>
          <button
            type="button"
            disabled={!validUrl || !qrDataUrl || downloading}
            onClick={() => void handleDownloadPng()}
            className="bios-btn px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            {downloading ? 'Guardando...' : 'Descargar PNG'}
          </button>
        </div>
      </div>
    </BiosDialog>
  );
}
