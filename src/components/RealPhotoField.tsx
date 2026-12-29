import { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  REAL_PHOTO_SOURCES,
  verifyAndProcessRealImageFile,
  verifyRealImageUrl,
  type VerifiedImageResult,
} from '../lib/realImageVerifier';

export interface RealPhotoDraft {
  imageUrl: string;
  imageDataUrl: string;
  imageSource: 'camera' | 'upload' | 'url' | 'none';
  imageVerified: boolean;
  imageVerificationStatus: 'verified' | 'review' | 'rejected';
  imageVerificationNote: string;
  imageSha256: string;
}

export const EMPTY_PHOTO_DRAFT: RealPhotoDraft = {
  imageUrl: '',
  imageDataUrl: '',
  imageSource: 'none',
  imageVerified: false,
  imageVerificationStatus: 'review',
  imageVerificationNote: '',
  imageSha256: '',
};

interface RealPhotoFieldProps {
  value: RealPhotoDraft;
  onChange: (next: RealPhotoDraft) => void;
  required?: boolean;
}

export function RealPhotoField({
  value,
  onChange,
  required = true,
}: RealPhotoFieldProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState(value.imageUrl);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [checks, setChecks] = useState<string[]>([]);

  const applyVerified = (res: VerifiedImageResult) => {
    onChange({
      imageUrl: res.imageUrl,
      imageDataUrl: res.imageDataUrl,
      imageSource: res.imageSource,
      imageVerified: res.imageVerified,
      imageVerificationStatus: res.imageVerificationStatus,
      imageVerificationNote: res.imageVerificationNote,
      imageSha256: res.imageSha256,
    });
    setChecks(res.checks);
    setError('');
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    source: 'camera' | 'upload',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVerifying(true);
    setError('');
    try {
      const res = await verifyAndProcessRealImageFile(file, source);
      applyVerified(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo verificar la fotografía real.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyUrl = async () => {
    setVerifying(true);
    setError('');
    try {
      const res = await verifyRealImageUrl(urlInput);
      applyVerified(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo verificar el enlace.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const previewSrc = value.imageDataUrl || value.imageUrl || '';

  return (
    <div className="space-y-3 border border-[var(--bios-border-dim)] bg-[var(--bios-bg)]/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold flex items-center gap-1.5 text-[var(--bios-fg)]">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--bios-accent)] shrink-0" />
          Fotografía real del producto {required ? '(obligatoria)' : '(opcional)'}
        </p>
        <span className="text-[10px] text-[var(--bios-muted)]">
          Sin imágenes creadas por IA
        </span>
      </div>

      <p className="text-[11px] text-[var(--bios-muted)] leading-snug">
        Toma una foto real con tu cámara, sube un archivo real JPG/PNG/WebP o
        pega el enlace HTTPS de una fotografía real. Revisamos el formato, la
        resolución y que no tenga etiquetas de IA.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => void handleFileChange(e, 'camera')}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => void handleFileChange(e, 'upload')}
        />

        <button
          type="button"
          disabled={verifying}
          onClick={() => cameraRef.current?.click()}
          className="bios-btn px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
        >
          <Camera className="w-3.5 h-3.5 shrink-0" />
          Tomar foto real
        </button>

        <button
          type="button"
          disabled={verifying}
          onClick={() => fileRef.current?.click()}
          className="bios-btn-ghost px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
        >
          <ImagePlus className="w-3.5 h-3.5 shrink-0" />
          Subir desde archivo
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://upload.wikimedia.org/... (enlace a foto real)"
            aria-label="Enlace HTTPS a fotografía real"
            className="bios-input flex-1 px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={verifying || !urlInput.trim()}
            onClick={() => void handleVerifyUrl()}
            className="bios-btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            {verifying ? 'Verificando...' : 'Verificar enlace'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--bios-muted)]">
          <span>Buscar fotos reales libres:</span>
          {REAL_PHOTO_SOURCES.map((src) => (
            <a
              key={src.href}
              href={src.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-[var(--bios-accent)] hover:underline"
            >
              {src.label.split(' (')[0]}
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
            </a>
          ))}
        </div>
      </div>

      {verifying && (
        <p className="text-xs text-[var(--bios-accent)]">
          Verificando autenticidad, formato y resolución de la imagen...
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-2.5 py-2 text-xs flex items-start gap-1.5"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{error}</span>
        </p>
      )}

      {previewSrc && (
        <div className="border border-[var(--bios-border-dim)] bg-[var(--bios-inset-bg)] p-2.5 space-y-2.5">
          <div className="flex items-start gap-3">
            <img
              src={previewSrc}
              alt="Vista previa verificada del producto"
              className="w-24 h-24 object-cover border border-[var(--bios-border)] shrink-0 bg-black/30"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold border ${
                    value.imageVerificationStatus === 'verified'
                      ? 'border-[var(--bios-positive)] text-[var(--bios-positive)]'
                      : 'border-[var(--bios-accent)] text-[var(--bios-accent)]'
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  {value.imageVerificationStatus === 'verified'
                    ? 'Foto real verificada'
                    : 'Pendiente de revisión'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChange(EMPTY_PHOTO_DRAFT);
                    setUrlInput('');
                    setChecks([]);
                  }}
                  aria-label="Quitar fotografía"
                  className="text-[var(--bios-muted)] hover:text-[var(--bios-negative)] cursor-pointer p-1"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
              {value.imageVerificationNote && (
                <p className="text-[11px] text-[var(--bios-fg)]/90 leading-snug break-words">
                  {value.imageVerificationNote}
                </p>
              )}
              {value.imageSha256 && (
                <p className="text-[10px] font-mono text-[var(--bios-muted)] truncate">
                  Huella SHA-256: {value.imageSha256.slice(0, 20)}...
                </p>
              )}
            </div>
          </div>

          {checks.length > 0 && (
            <ul className="text-[10px] text-[var(--bios-positive)] grid grid-cols-1 sm:grid-cols-2 gap-1 pt-2 border-t border-[var(--bios-border-dim)]/50">
              {checks.map((c) => (
                <li key={c} className="flex items-center gap-1">
                  <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
