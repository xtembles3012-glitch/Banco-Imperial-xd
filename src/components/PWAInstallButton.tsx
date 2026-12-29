import { useState } from 'react';
import { Check, Copy, Download, QrCode, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';
import { SiteQrDialog } from './SiteQrDialog';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [showSiteQr, setShowSiteQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setCopied(false);
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const isInIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  return (
    <>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {!isInstalled && (
          <button
            type="button"
            onClick={handleClick}
            className="bios-btn px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {isIOS ? (
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Download className="w-3.5 h-3.5 shrink-0" />
            )}
            {isIOS ? 'Instalar en iPhone' : 'Instalar en celular'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowSiteQr(true)}
          className="bios-btn-ghost px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <QrCode className="w-3.5 h-3.5 shrink-0" />
          QR de la web
        </button>
      </div>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="bios-frame-single max-w-sm w-full text-left shadow-[6px_6px_0_rgba(0,0,0,0.55)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bios-bar px-4 py-2 flex items-center justify-between gap-2">
              <h2 id="pwa-install-title" className="text-xs font-bold">
                {isIOS
                  ? 'Instalar Imperial Bank en iPhone'
                  : 'Instalar Imperial Bank en celular'}
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar instrucciones"
                className="p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs leading-relaxed text-[var(--bios-fg)]">
              {isInIframe && (
                <p className="border border-[var(--bios-accent)] bg-[var(--bios-bg)] text-[var(--bios-accent)] px-3 py-2 text-[11px] leading-snug">
                  Estás viendo la app dentro de una vista previa. Para ver la
                  instalación directa, ábrela directamente en Chrome o Safari.
                </p>
              )}

              {isIOS ? (
                <>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      1.
                    </span>
                    <span>
                      Abre este enlace en <strong>Safari</strong> y pulsa{' '}
                      <strong className="inline-flex items-center gap-1">
                        Compartir <Share className="w-3 h-3 inline" />
                      </strong>
                      .
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      2.
                    </span>
                    <span>
                      Desplázate y elige{' '}
                      <strong>Agregar a pantalla de inicio</strong>.
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      3.
                    </span>
                    <span>
                      Pulsa <strong>Agregar</strong> para usarla como app.
                    </span>
                  </p>
                </>
              ) : (
                <>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      1.
                    </span>
                    <span>
                      En <strong>Android (Chrome)</strong>, toca el menú{' '}
                      <strong>⋮</strong> arriba a la derecha.
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      2.
                    </span>
                    <span>
                      Selecciona <strong>Instalar aplicación</strong> o{' '}
                      <strong>Agregar a la pantalla principal</strong>.
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="text-[var(--bios-accent)] font-bold">
                      3.
                    </span>
                    <span>
                      En <strong>iPhone (Safari)</strong>, pulsa{' '}
                      <strong className="inline-flex items-center gap-1">
                        Compartir <Share className="w-3 h-3 inline" />
                      </strong>{' '}
                      → <strong>Agregar a pantalla de inicio</strong>.
                    </span>
                  </p>
                </>
              )}

              <div className="pt-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
                  onClick={() => setShowGuide(false)}
                  className="bios-btn px-4 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <SiteQrDialog open={showSiteQr} onClose={() => setShowSiteQr(false)} />
    </>
  );
}
