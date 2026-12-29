import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Banknote,
  Camera,
  CheckCircle2,
  Keyboard,
  QrCode,
  ScanLine,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  verifyBanknoteByCode,
  type BanknoteVerifyResult,
} from '../lib/banknotes';
import {
  formatEdolarLabel,
  formatShortDate,
  sanitizeUiError,
} from '../lib/validation';
import { BiosDialog } from './BiosDialog';
import { DigitalBillCard } from './DigitalBillCard';

interface VerifyBanknoteDialogProps {
  open: boolean;
  currentUserId?: string;
  accountFrozen: boolean;
  onClose: () => void;
  onRedeemCode: (code: string) => void;
}

type VerifyMode = 'scan' | 'manual';

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

function createQrBarcodeDetector(): BarcodeDetectorLike | null {
  if (typeof window === 'undefined') return null;
  const ctor = (
    window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike }
  ).BarcodeDetector;
  if (typeof ctor !== 'function') return null;
  try {
    return new ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

function decodeCanvasWithJsQr(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): string | null {
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
  const text = decoded?.data?.trim();
  return text ? text : null;
}

export function VerifyBanknoteDialog({
  open,
  currentUserId,
  accountFrozen,
  onClose,
  onRedeemCode,
}: VerifyBanknoteDialogProps) {
  const [mode, setMode] = useState<VerifyMode>('scan');
  const [manualCode, setManualCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BanknoteVerifyResult | null>(null);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanAtRef = useRef(0);
  const decodingRef = useRef(false);
  const detectedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [cameraStatus, setCameraStatus] = useState<
    'idle' | 'starting' | 'active' | 'unavailable'
  >('idle');
  const [cameraNote, setCameraNote] = useState('');
  const [detectedFlash, setDetectedFlash] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    decodingRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const runVerification = useCallback(
    async (raw: string) => {
      stopCamera();
      setCameraStatus('idle');
      setDetectedFlash(false);
      setError('');
      setChecking(true);
      try {
        const res = await verifyBanknoteByCode(raw, currentUserId);
        setResult(res);
      } catch (err) {
        setError(sanitizeUiError(err));
      } finally {
        setChecking(false);
      }
    },
    [currentUserId, stopCamera],
  );

  // Reset dialog state when opened/closed
  useEffect(() => {
    if (!open) {
      stopCamera();
      detectedRef.current = false;
      setCameraStatus('idle');
      setCameraNote('');
      setDetectedFlash(false);
      setError('');
      setResult(null);
      setManualCode('');
      setChecking(false);
      setReadingPhoto(false);
      setMode('scan');
    }
  }, [open, stopCamera]);

  // Start/stop instant live camera QR verification (no photo needed)
  useEffect(() => {
    if (!open || mode !== 'scan' || result !== null || checking) {
      stopCamera();
      return;
    }

    let cancelled = false;
    detectedRef.current = false;
    setDetectedFlash(false);
    detectorRef.current = createQrBarcodeDetector();

    const openCameraStream = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch {
          return await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      }
    };

    const handleQrFound = (raw: string) => {
      if (cancelled || detectedRef.current) return;
      detectedRef.current = true;
      setDetectedFlash(true);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(45);
        } catch {
          // Ignore vibration errors
        }
      }
      window.setTimeout(() => {
        if (!cancelled) {
          void runVerification(raw);
        }
      }, 140);
    };

    const decodeCurrentFrame = async (v: HTMLVideoElement): Promise<string | null> => {
      // 1. Hardware-accelerated native BarcodeDetector (handles tiny/tilted QRs fast)
      if (detectorRef.current) {
        try {
          const hits = await detectorRef.current.detect(v);
          const raw = hits.find((h) => h.rawValue && h.rawValue.trim())?.rawValue;
          if (raw) return raw.trim();
        } catch {
          // Disable broken native detector instance and rely on jsQR fallback
          detectorRef.current = null;
        }
      }

      if (cancelled || detectedRef.current) return null;

      // 2. High-resolution center crop pass with jsQR (optimized for tiny banknote QR codes)
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const cropSide = Math.round(Math.min(vw, vh) * 0.56);
      if (cropSide >= 64) {
        const cropCanvas =
          cropCanvasRef.current ?? document.createElement('canvas');
        cropCanvasRef.current = cropCanvas;
        const outSide = Math.min(720, cropSide);
        if (cropCanvas.width !== outSide || cropCanvas.height !== outSide) {
          cropCanvas.width = outSide;
          cropCanvas.height = outSide;
        }
        const cCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
        if (cCtx) {
          const sx = Math.round((vw - cropSide) / 2);
          const sy = Math.round((vh - cropSide) / 2);
          cCtx.drawImage(v, sx, sy, cropSide, cropSide, 0, 0, outSide, outSide);
          const cropHit = decodeCanvasWithJsQr(cropCanvas, cCtx);
          if (cropHit) return cropHit;
        }
      }

      // 3. Full-frame HD pass with jsQR (detects QR anywhere inside the camera view)
      const fullCanvas =
        fullCanvasRef.current ?? document.createElement('canvas');
      fullCanvasRef.current = fullCanvas;
      const targetW = Math.min(1024, vw);
      const scale = targetW / vw;
      const targetH = Math.max(1, Math.round(vh * scale));
      if (fullCanvas.width !== targetW || fullCanvas.height !== targetH) {
        fullCanvas.width = targetW;
        fullCanvas.height = targetH;
      }
      const fCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
      if (fCtx) {
        fCtx.drawImage(v, 0, 0, targetW, targetH);
        const fullHit = decodeCanvasWithJsQr(fullCanvas, fCtx);
        if (fullHit) return fullHit;
      }

      return null;
    };

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraStatus('unavailable');
          setCameraNote(
            'Tu navegador no permite abrir la cámara aquí. Usa "Subir o tomar foto del QR" o escribe el ID.',
          );
        }
        return;
      }

      setCameraStatus('starting');
      setCameraNote('');
      try {
        const stream = await openCameraStream();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        // Request continuous autofocus when supported by the device camera
        const [videoTrack] = stream.getVideoTracks();
        if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
          try {
            const caps =
              typeof videoTrack.getCapabilities === 'function'
                ? (videoTrack.getCapabilities() as { focusMode?: string[] })
                : undefined;
            if (caps?.focusMode?.includes('continuous')) {
              await videoTrack.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              });
            }
          } catch {
            // Focus constraints are optional across browsers/devices
          }
        }

        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          return;
        }
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraStatus('active');

        const scanLoop = (timestamp: number) => {
          if (
            cancelled ||
            detectedRef.current ||
            !videoRef.current ||
            !streamRef.current
          ) {
            return;
          }

          if (
            !decodingRef.current &&
            timestamp - lastScanAtRef.current >= 80
          ) {
            lastScanAtRef.current = timestamp;
            const v = videoRef.current;
            if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
              decodingRef.current = true;
              void decodeCurrentFrame(v)
                .then((found) => {
                  if (found) handleQrFound(found);
                })
                .finally(() => {
                  decodingRef.current = false;
                });
            }
          }

          rafRef.current = window.requestAnimationFrame(scanLoop);
        };

        rafRef.current = window.requestAnimationFrame(scanLoop);
      } catch {
        if (!cancelled) {
          setCameraStatus('unavailable');
          setCameraNote(
            'No se pudo acceder a la cámara. Revisa el permiso de cámara del navegador, o usa "Subir o tomar foto del QR" / escribe el ID.',
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode, result, checking, cameraRetryKey, runVerification, stopCamera]);

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    setReadingPhoto(true);
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const decodedText = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onload = async () => {
            try {
              const nativeDetector = createQrBarcodeDetector();
              if (nativeDetector) {
                try {
                  const hits = await nativeDetector.detect(img);
                  const raw = hits.find((h) => h.rawValue && h.rawValue.trim())?.rawValue;
                  if (raw) {
                    resolve(raw.trim());
                    return;
                  }
                } catch {
                  // Fall through to jsQR
                }
              }

              const maxSide = 1400;
              const ratio = Math.min(
                1,
                maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
              );
              const w = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
              const h = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (!ctx) {
                reject(new Error('No se pudo analizar la imagen.'));
                return;
              }
              ctx.drawImage(img, 0, 0, w, h);
              const found = decodeCanvasWithJsQr(canvas, ctx);
              if (!found) {
                reject(
                  new Error(
                    'No se encontró un código QR legible en esa imagen. Intenta acercarte más al cuadrito blanco o escribe el ID.',
                  ),
                );
                return;
              }
              resolve(found);
            } catch (err) {
              reject(err);
            }
          };
          img.onerror = () =>
            reject(new Error('No se pudo abrir la imagen seleccionada.'));
          img.src = objectUrl;
        });

        await runVerification(decodedText);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setReadingPhoto(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    await runVerification(manualCode);
  };

  const handleReset = () => {
    detectedRef.current = false;
    setDetectedFlash(false);
    setResult(null);
    setError('');
    setManualCode('');
  };

  return (
    <BiosDialog
      open={open}
      title="Verificar billete · QR o ID"
      onClose={() => {
        if (!checking) onClose();
      }}
    >
      {result ? (
        <div className="space-y-4">
          {/* Status banner */}
          {(() => {
            const canRedeemNow =
              result.printed === true &&
              !result.alreadyClaimedByMe &&
              !accountFrozen &&
              (result.status === 'active' ||
                (result.status === 'redeemed' && result.isRenewed === true));

            return (
              <>
                {result.alreadyClaimedByMe &&
                  (result.status === 'active' || result.status === 'redeemed') && (
                    <div className="border-2 border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] p-3.5 flex items-start gap-3">
                      <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold">
                          YA RECLAMADO EN TU CUENTA
                        </p>
                        <p className="text-xs leading-relaxed">
                          {result.message}
                        </p>
                      </div>
                    </div>
                  )}

                {!result.alreadyClaimedByMe &&
                  result.status === 'active' &&
                  result.printed === true && (
                    <div className="border-2 border-[var(--bios-positive)] bg-[var(--bios-bg)] p-3.5 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-[var(--bios-positive)] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-[var(--bios-positive)]">
                          ACTIVO · IMPRESO — Billete válido
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--bios-fg)]">
                          {result.message}
                        </p>
                        {result.denomination && (
                          <p className="text-xs text-[var(--bios-muted)] tabular-nums">
                            Valor:{' '}
                            <strong className="text-[var(--bios-accent)]">
                              {formatEdolarLabel(result.denomination)}
                            </strong>
                            {result.createdAt
                              ? ` · Emitido: ${formatShortDate(result.createdAt)}`
                              : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                {!result.alreadyClaimedByMe &&
                  result.status === 'redeemed' &&
                  result.isRenewed === true &&
                  result.printed === true && (
                    <div className="border-2 border-[var(--bios-positive)] bg-[var(--bios-bg)] p-3.5 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-[var(--bios-positive)] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-[var(--bios-positive)]">
                          RENOVADO (3 días) — Disponible para ti
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--bios-fg)]">
                          {result.message}
                        </p>
                        {result.denomination && (
                          <p className="text-xs text-[var(--bios-muted)] tabular-nums">
                            Valor:{' '}
                            <strong className="text-[var(--bios-accent)]">
                              {formatEdolarLabel(result.denomination)}
                            </strong>
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                {!result.alreadyClaimedByMe &&
                  (result.status === 'active' ||
                    (result.status === 'redeemed' &&
                      result.isRenewed === true)) &&
                  result.printed !== true && (
                    <div className="border-2 border-[var(--bios-accent)] bg-[var(--bios-bg)] p-3.5 flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[var(--bios-accent)] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-[var(--bios-accent)]">
                          DIGITAL — No impreso (no canjeable)
                        </p>
                        <p className="text-xs leading-relaxed text-[var(--bios-fg)]">
                          {result.message}
                        </p>
                        {result.denomination && (
                          <p className="text-xs text-[var(--bios-muted)] tabular-nums">
                            Valor:{' '}
                            <strong className="text-[var(--bios-accent)]">
                              {formatEdolarLabel(result.denomination)}
                            </strong>
                            {result.createdAt
                              ? ` · Emitido: ${formatShortDate(result.createdAt)}`
                              : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                {((result.status === 'redeemed' &&
                  !result.alreadyClaimedByMe &&
                  result.isRenewed !== true) ||
                  result.status === 'discontinued') && (
                  <div className="border-2 border-[var(--bios-accent)] bg-[var(--bios-bg)] p-3.5 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-[var(--bios-accent)] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold text-[var(--bios-accent)]">
                        {result.status === 'discontinued'
                          ? 'DESCONTINUADO — Fuera de circulación'
                          : 'CANJEADO — En espera de renovación (3 días)'}
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--bios-fg)]">
                        {result.message}
                      </p>
                      <p className="text-xs text-[var(--bios-muted)] tabular-nums">
                        {result.denomination
                          ? `Valor original: ${formatEdolarLabel(result.denomination)}`
                          : ''}
                        {result.redeemedAt
                          ? ` · Último canje: ${formatShortDate(result.redeemedAt)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                )}

                {(result.status === 'damaged' ||
                  result.status === 'not_found' ||
                  result.status === 'invalid') && (
                  <div className="border-2 border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] p-3.5 flex items-start gap-3">
                    <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold">
                        {result.status === 'damaged'
                          ? 'DAÑADO — Inválido para circular'
                          : result.status === 'not_found'
                            ? 'BORRADO O INEXISTENTE'
                            : 'CÓDIGO DAÑADO O INVÁLIDO'}
                      </p>
                      <p className="text-xs leading-relaxed">{result.message}</p>
                      {result.code && (
                        <p className="text-xs font-mono break-all pt-1">
                          Leído: <strong>{result.code}</strong>
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Render full visual bill if valid record exists */}
                {result.denomination &&
                  (result.status === 'active' ||
                    result.status === 'redeemed' ||
                    result.status === 'discontinued' ||
                    result.status === 'damaged') && (
                    <DigitalBillCard
                      denomination={result.denomination}
                      code={result.code}
                      status={result.status}
                      note={result.note}
                    />
                  )}

                <div className="flex flex-wrap justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Verificar otro
                  </button>
                  {canRedeemNow && (
                    <button
                      type="button"
                      onClick={() => onRedeemCode(result.code)}
                      className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Banknote className="w-3.5 h-3.5 shrink-0" />
                      Canjear en mi cuenta
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className={
                      canRedeemNow
                        ? 'bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap'
                        : 'bios-btn px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap'
                    }
                  >
                    Cerrar
                  </button>
                </div>
              </>
            );
          })()}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Mode selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('scan');
              }}
              className={`px-3 py-2 text-xs font-semibold border border-[var(--bios-border)] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                mode === 'scan'
                  ? 'bios-selected'
                  : 'hover:bg-white/10 text-[var(--bios-fg)]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              Escanear QR
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setMode('manual');
              }}
              className={`px-3 py-2 text-xs font-semibold border border-[var(--bios-border)] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                mode === 'manual'
                  ? 'bios-selected'
                  : 'hover:bg-white/10 text-[var(--bios-fg)]'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5 shrink-0" />
              Escribir ID
            </button>
          </div>

          {checking ? (
            <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-8 text-center space-y-2">
              <ScanLine className="w-6 h-6 text-[var(--bios-accent)] mx-auto" />
              <p className="text-sm font-semibold text-[var(--bios-accent)]">
                Consultando billete en Imperial Bank...
              </p>
            </div>
          ) : mode === 'scan' ? (
            <div className="space-y-3">
              <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
                Apunta la cámara al código QR pequeño del billete:{' '}
                <strong className="text-[var(--bios-fg)]">
                  se verificará automáticamente en cuanto lo vea
                </strong>
                , sin necesidad de tomar foto.
              </p>

              <div className="relative aspect-video w-full border-2 border-[var(--bios-border)] bg-black overflow-hidden flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${
                    cameraStatus === 'active' ? 'block' : 'hidden'
                  }`}
                />
                {cameraStatus === 'active' && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div
                      className={`relative w-44 h-44 border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)] transition-colors duration-100 ${
                        detectedFlash
                          ? 'border-[var(--bios-positive)] bg-[var(--bios-positive)]/15'
                          : 'border-[var(--bios-accent)]'
                      }`}
                    >
                      {!detectedFlash && (
                        <div className="bios-qr-scanline absolute left-2 right-2 h-0.5 bg-[var(--bios-accent)] shadow-[0_0_8px_rgba(255,255,85,0.8)]" />
                      )}
                      {detectedFlash && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <span className="bg-black/85 border border-[var(--bios-positive)] text-[var(--bios-positive)] px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase">
                            QR detectado
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {cameraStatus === 'starting' && (
                  <div className="text-center p-4 space-y-1.5 text-xs text-[var(--bios-muted)]">
                    <Camera className="w-6 h-6 mx-auto text-[var(--bios-accent)]" />
                    <p>Iniciando cámara...</p>
                  </div>
                )}
                {cameraStatus === 'unavailable' && (
                  <div className="text-center p-5 space-y-3 text-xs text-[var(--bios-muted)] max-w-sm">
                    <Camera className="w-6 h-6 mx-auto text-[var(--bios-accent)]" />
                    <p>{cameraNote}</p>
                    <button
                      type="button"
                      onClick={() => setCameraRetryKey((k) => k + 1)}
                      className="bios-btn px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Reintentar cámara
                    </button>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />

              <button
                type="button"
                disabled={readingPhoto}
                onClick={() => fileInputRef.current?.click()}
                className="bios-btn-ghost w-full px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" />
                {readingPhoto
                  ? 'Leyendo código QR de la foto...'
                  : 'O subir una imagen del QR'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
                Escribe el ID que aparece en el recuadro blanco del billete (ej.{' '}
                <strong className="text-[var(--bios-fg)]">
                  ED-20-XXXXXXXX-XXXX
                </strong>
                ) para verificar si está activo, descontinuado, dañado o borrado.
              </p>
              <div className="space-y-1.5">
                <label
                  htmlFor="verify-banknote-id"
                  className="block text-xs font-semibold"
                >
                  ID del billete
                </label>
                <input
                  id="verify-banknote-id"
                  type="text"
                  required
                  autoFocus
                  maxLength={40}
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value.toUpperCase());
                    setError('');
                  }}
                  placeholder="ED-20-XXXXXXXX-XXXX"
                  className="bios-input w-full px-3 py-2.5 text-sm uppercase tabular-nums tracking-wider"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="bios-btn px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ScanLine className="w-3.5 h-3.5 shrink-0" />
                  Verificar billete
                </button>
              </div>
            </form>
          )}

          {error && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {error}
            </p>
          )}

          {mode === 'scan' && !checking && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Cerrar
              </button>
            </div>
          )}
        </div>
      )}
    </BiosDialog>
  );
}
