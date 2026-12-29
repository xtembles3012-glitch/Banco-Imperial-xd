import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera } from 'lucide-react';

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

interface QrCameraScannerProps {
  active: boolean;
  helperText?: string;
  photoButtonLabel?: string;
  onDetected: (rawText: string) => void;
  onError?: (message: string) => void;
}

export function QrCameraScanner({
  active,
  helperText = 'Apunta la cámara al código QR de la tarjeta o toma una foto.',
  photoButtonLabel = 'Tomar foto de la tarjeta',
  onDetected,
  onError,
}: QrCameraScannerProps) {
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

  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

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

  useEffect(() => {
    if (!active) {
      stopCamera();
      detectedRef.current = false;
      setDetectedFlash(false);
      setCameraStatus('idle');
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
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        try {
          navigator.vibrate(45);
        } catch {
          // Ignore vibration errors
        }
      }
      window.setTimeout(() => {
        if (!cancelled) {
          stopCamera();
          onDetectedRef.current(raw);
        }
      }, 150);
    };

    const decodeCurrentFrame = async (
      v: HTMLVideoElement,
    ): Promise<string | null> => {
      if (detectorRef.current) {
        try {
          const hits = await detectorRef.current.detect(v);
          const raw = hits.find((h) => h.rawValue && h.rawValue.trim())?.rawValue;
          if (raw) return raw.trim();
        } catch {
          detectorRef.current = null;
        }
      }

      if (cancelled || detectedRef.current) return null;

      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const cropSide = Math.round(Math.min(vw, vh) * 0.62);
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
            'Tu navegador no permite video en vivo aquí. Presiona "Tomar foto de la tarjeta" abajo.',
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
            // Optional camera focus constraint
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
            timestamp - lastScanAtRef.current >= 90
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
            'No se pudo abrir la cámara en vivo. Revisa el permiso o presiona "Tomar foto de la tarjeta".',
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [active, cameraRetryKey, stopCamera]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    onErrorRef.current?.('');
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
                  const raw = hits.find(
                    (h) => h.rawValue && h.rawValue.trim(),
                  )?.rawValue;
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
                    'No se encontró un código QR legible en la foto. Acércate al cuadro blanco de la tarjeta e intenta de nuevo.',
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
            reject(new Error('No se pudo abrir la foto seleccionada.'));
          img.src = objectUrl;
        });

        stopCamera();
        onDetectedRef.current(decodedText);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo leer el código QR de la foto.';
      onErrorRef.current?.(msg);
    } finally {
      setReadingPhoto(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--bios-muted)] leading-relaxed">
        {helperText}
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
                    Tarjeta leída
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
              className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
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
        className="bios-btn w-full px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
      >
        <Camera className="w-4 h-4 shrink-0" />
        {readingPhoto ? 'Leyendo QR de la foto...' : photoButtonLabel}
      </button>
    </div>
  );
}
