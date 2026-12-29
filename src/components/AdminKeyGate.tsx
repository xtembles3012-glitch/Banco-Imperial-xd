import { useEffect, useState } from 'react';
import { reauthenticateWithPopup } from 'firebase/auth';
import { Copy, Eye, EyeOff, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import {
  ADMIN_KEY_MIN_LENGTH,
  ADMIN_KEY_TTL_DAYS,
  fetchAdminKeyConfig,
  generateSuperLongAdminKey,
  getAdminKeyDaysRemaining,
  getAdminKeyExpirationDate,
  isAdminKeyExpired,
  normalizeAdminKey,
  saveAdminKeyConfig,
  verifyAdminKey,
  type AdminKeyConfig,
} from '../lib/adminKey';
import { sanitizeUiError } from '../lib/validation';

interface AdminKeyGateProps {
  adminUid: string;
  adminEmail: string;
  onUnlocked: (config: AdminKeyConfig) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;

export function AdminKeyGate({
  adminUid,
  adminEmail,
  onUnlocked,
  onNotify,
}: AdminKeyGateProps) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AdminKeyConfig | null>(null);
  const [expired, setExpired] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Setup / 15-day renewal state
  const [draftKey, setDraftKey] = useState('');
  const [pasteConfirm, setPasteConfirm] = useState('');
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);

  // Unlock state
  const [inputKey, setInputKey] = useState('');
  const [showInputKey, setShowInputKey] = useState(false);
  const [showPasteConfirm, setShowPasteConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    fetchAdminKeyConfig()
      .then((found) => {
        if (cancelled) return;
        setConfig(found);
        const keyExpired = found ? isAdminKeyExpired(found) : false;
        setExpired(keyExpired);
        if (!found || keyExpired) {
          setDraftKey(keyExpired ? generateSuperLongAdminKey() : '');
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(sanitizeUiError(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setCooldownRemaining(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownRemaining(rem);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const handleGenerate = () => {
    setDraftKey(generateSuperLongAdminKey());
    setPasteConfirm('');
    setSavedConfirmed(false);
    setError('');
  };

  const handleCopyDraft = async () => {
    if (!draftKey.trim()) return;
    try {
      await navigator.clipboard.writeText(draftKey.trim());
      onNotify('Llave de Dirección copiada al portapapeles.');
    } catch {
      onNotify('No se pudo copiar automáticamente. Selecciónala manualmente.', 'err');
    }
  };

  const handleActivateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalizedDraft = normalizeAdminKey(draftKey);
    if (normalizedDraft.length < ADMIN_KEY_MIN_LENGTH) {
      setError(`La llave debe tener al menos ${ADMIN_KEY_MIN_LENGTH} caracteres.`);
      return;
    }
    if (expired && normalizeAdminKey(pasteConfirm) !== normalizedDraft) {
      setError('Pega exactamente la nueva llave en el campo de confirmación para continuar.');
      return;
    }
    if (!savedConfirmed) {
      setError('Confirma que guardaste la llave en un lugar seguro.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveAdminKeyConfig(adminUid, draftKey);
      onNotify(
        expired
          ? `Llave renovada por ${ADMIN_KEY_TTL_DAYS} días.`
          : `Llave activada. Se renovará automáticamente en ${ADMIN_KEY_TTL_DAYS} días.`,
      );
      onUnlocked(saved);
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    if (isAdminKeyExpired(config)) {
      setExpired(true);
      setDraftKey(generateSuperLongAdminKey());
      setPasteConfirm('');
      setSavedConfirmed(false);
      setError(`Tu llave cumplió ${ADMIN_KEY_TTL_DAYS} días. Genera y pega una nueva llave.`);
      return;
    }
    if (Date.now() < cooldownUntil) {
      setError(`Espera ${cooldownRemaining}s antes de volver a intentar.`);
      return;
    }
    setError('');
    setVerifying(true);
    try {
      const ok = await verifyAdminKey(inputKey, config);
      if (ok) {
        setFailedAttempts(0);
        setInputKey('');
        onNotify('Panel de Dirección desbloqueado.');
        onUnlocked(config);
      } else {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        if (nextAttempts >= MAX_ATTEMPTS) {
          setCooldownUntil(Date.now() + COOLDOWN_SECONDS * 1000);
          setFailedAttempts(0);
          setError(
            `Demasiados intentos incorrectos. Espera ${COOLDOWN_SECONDS} segundos.`,
          );
        } else {
          setError(
            `Llave incorrecta. Intento ${nextAttempts} de ${MAX_ATTEMPTS}.`,
          );
        }
      }
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleResetWithGoogle = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setError('');
    setResetting(true);
    try {
      await reauthenticateWithPopup(currentUser, googleProvider);
      setConfig(null);
      setExpired(false);
      setDraftKey('');
      setPasteConfirm('');
      setSavedConfirmed(false);
      setInputKey('');
      setFailedAttempts(0);
      setCooldownUntil(0);
      onNotify('Google verificado. Ahora puedes pegar tu nueva llave o generar una.');
    } catch (err) {
      setError(
        sanitizeUiError(
          err,
          'No se pudo verificar tu cuenta de Google para restablecer la llave.',
        ),
      );
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <section className="bios-frame-single max-w-2xl mx-auto p-8 text-center text-sm text-[var(--bios-muted)]">
        Verificando seguridad de Dirección...
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="bios-frame-single max-w-2xl mx-auto">
        <div className="bios-bar px-4 py-2">
          <h2 className="text-sm font-semibold">Error de seguridad Admin</h2>
        </div>
        <div className="p-6">
          <p
            role="alert"
            className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
          >
            {loadError}
          </p>
        </div>
      </section>
    );
  }

  // Setup (first time) OR Mandatory 15-day renewal
  if (!config || expired) {
    return (
      <section className="bios-frame-single max-w-2xl mx-auto">
        <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2">
          <h2 className="text-sm font-semibold">
            {expired
              ? `Renovación obligatoria (${ADMIN_KEY_TTL_DAYS} días)`
              : 'Configurar Llave de Dirección — Panel Admin'}
          </h2>
          <KeyRound className="w-4 h-4 shrink-0" />
        </div>

        <form onSubmit={handleActivateKey} className="p-6 space-y-5">
          <div className="space-y-2 text-xs sm:text-sm text-[var(--bios-muted)] leading-relaxed">
            {expired ? (
              <p className="border border-[var(--bios-accent)] px-3 py-2 text-[var(--bios-accent)] text-xs">
                Han pasado <strong>{ADMIN_KEY_TTL_DAYS} días</strong> desde tu última
                llave. La anterior expiró: copia la nueva llave de abajo (o genera
                otra) y pégala para desbloquear el Panel Admin.
              </p>
            ) : (
              <p>
                Tu cuenta verificada (
                <strong className="text-[var(--bios-fg)]">{adminEmail}</strong>)
                tiene acceso de Dirección. Pega aquí tu llave larga o genera una
                nueva; se actualizará obligatoriamente cada{' '}
                <strong className="text-[var(--bios-accent)]">
                  {ADMIN_KEY_TTL_DAYS} días
                </strong>
                .
              </p>
            )}
            <p className="text-xs">
              Solo se guarda una huella cifrada (PBKDF2-SHA256 con sal) en el
              servidor; la llave real nunca queda escrita en el código.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="admin-draft-key"
                className="text-xs font-semibold text-[var(--bios-accent)]"
              >
                {expired ? 'Nueva llave generada' : 'Llave de Dirección'} (
                {normalizeAdminKey(draftKey).length} caracteres)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerate}
                  className="bios-btn-ghost px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  {draftKey ? 'Generar otra' : 'Generar llave'}
                </button>
                <button
                  type="button"
                  disabled={!draftKey.trim()}
                  onClick={handleCopyDraft}
                  className="bios-btn px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  Copiar
                </button>
              </div>
            </div>
            <textarea
              id="admin-draft-key"
              rows={3}
              required
              value={draftKey}
              onChange={(e) => {
                setDraftKey(e.target.value);
                setError('');
              }}
              placeholder="Pega aquí tu código BEK-... o presiona Generar llave"
              className="bios-input w-full px-3 py-2.5 text-xs sm:text-sm font-semibold tracking-wide break-all resize-none"
            />
          </div>

          {expired && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-paste-confirm"
                className="block text-xs font-semibold"
              >
                Pega aquí la nueva llave para confirmar y entrar
              </label>
              <div className="flex gap-2">
                <input
                  id="admin-paste-confirm"
                  type={showPasteConfirm ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  value={pasteConfirm}
                  onChange={(e) => {
                    setPasteConfirm(e.target.value);
                    setError('');
                  }}
                  placeholder="Pega la nueva llave exacta..."
                  className="bios-input flex-1 px-3 py-2.5 text-sm tracking-wider"
                />
                <button
                  type="button"
                  onClick={() => setShowPasteConfirm((v) => !v)}
                  aria-label={showPasteConfirm ? 'Ocultar llave' : 'Mostrar llave'}
                  className="bios-btn-ghost px-3 py-2 cursor-pointer shrink-0"
                >
                  {showPasteConfirm ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          <label className="flex items-start gap-2.5 text-xs cursor-pointer leading-relaxed">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="mt-0.5 shrink-0"
            />
            <span>
              Confirmo que copié y guardé esta llave en un lugar seguro. Se pedirá
              de nuevo y vencerá en {ADMIN_KEY_TTL_DAYS} días.
            </span>
          </label>

          {error && (
            <p
              role="alert"
              className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || !savedConfirmed || !draftKey.trim()}
            className="bios-btn px-5 py-2.5 text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {saving
              ? 'Guardando huella segura...'
              : expired
                ? 'Renovar llave y abrir Panel Admin'
                : 'Activar llave y abrir Panel Admin'}
          </button>
        </form>
      </section>
    );
  }

  const daysRemaining = getAdminKeyDaysRemaining(config);
  const expDate = getAdminKeyExpirationDate(config);

  // Subsequent unlocks (valid within 15-day window)
  return (
    <section className="bios-frame-single max-w-2xl mx-auto">
      <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2">
        <h2 className="text-sm font-semibold">Panel de Dirección bloqueado</h2>
        <Lock className="w-4 h-4 shrink-0" />
      </div>

      <form onSubmit={handleUnlockSubmit} className="p-6 space-y-5">
        <div className="space-y-2">
          <p className="text-sm leading-relaxed text-[var(--bios-muted)]">
            Sesión verificada como{' '}
            <strong className="text-[var(--bios-fg)]">{adminEmail}</strong>. Pega
            tu <strong className="text-[var(--bios-accent)]">Llave de Dirección</strong>{' '}
            para abrir los controles de emisión de fondos, cuentas y tienda.
          </p>
          <p className="text-xs text-[var(--bios-muted)]">
            Próxima renovación obligatoria en{' '}
            <strong className="text-[var(--bios-fg)]">
              {daysRemaining} {daysRemaining === 1 ? 'día' : 'días'}
            </strong>{' '}
            ({expDate}).
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="admin-unlock-key" className="block text-xs font-semibold">
            Llave de Dirección
          </label>
          <div className="flex gap-2">
            <input
              id="admin-unlock-key"
              type={showInputKey ? 'text' : 'password'}
              required
              autoFocus
              autoComplete="off"
              value={inputKey}
              onChange={(e) => {
                setInputKey(e.target.value);
                setError('');
              }}
              placeholder="BEK-XXXXXX-XXXXXX-..."
              className="bios-input flex-1 px-3 py-2.5 text-sm tracking-wider"
            />
            <button
              type="button"
              onClick={() => setShowInputKey((v) => !v)}
              aria-label={showInputKey ? 'Ocultar llave' : 'Mostrar llave'}
              className="bios-btn-ghost px-3 py-2 cursor-pointer shrink-0"
            >
              {showInputKey ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="submit"
            disabled={verifying || cooldownRemaining > 0 || !inputKey.trim()}
            className="bios-btn px-5 py-2.5 text-sm font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            {verifying
              ? 'Verificando llave...'
              : cooldownRemaining > 0
                ? `Espera ${cooldownRemaining}s...`
                : 'Desbloquear Panel Admin'}
          </button>

          <button
            type="button"
            disabled={resetting}
            onClick={handleResetWithGoogle}
            className="bios-btn-ghost px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {resetting
              ? 'Verificando Google...'
              : '¿No coincide? Restablecer llave con Google'}
          </button>
        </div>
      </form>
    </section>
  );
}
