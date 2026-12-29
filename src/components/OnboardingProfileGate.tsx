import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, FileText, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import type { EmpireAccount } from '../types';
import {
  PRIVACY_POLICY_NOTICE,
  PRIVACY_POLICY_SECTIONS,
  PRIVACY_POLICY_VERSION,
} from '../lib/privacyPolicy';
import { completeOnboardingProfile, openEmpireAccount } from '../lib/empireService';
import { LIMITS, sanitizeUiError } from '../lib/validation';

const GENDER_OPTIONS = [
  'Masculino',
  'Femenino',
  'No binario',
  'Prefiero no decirlo',
  'Otro',
] as const;

interface OnboardingProfileGateProps {
  user: User;
  existingAccount: EmpireAccount | null;
  onCompleted: () => void;
  onSignOut: () => void;
}

export function OnboardingProfileGate({
  user,
  existingAccount,
  onCompleted,
  onSignOut,
}: OnboardingProfileGateProps) {
  const [fullName, setFullName] = useState(
    existingAccount?.fullName ||
      existingAccount?.displayName ||
      user.displayName ||
      '',
  );
  const [age, setAge] = useState(
    existingAccount?.age ? String(existingAccount.age) : '',
  );
  const [gender, setGender] = useState(existingAccount?.gender || '');
  const [hasReadPolicy, setHasReadPolicy] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const policyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = policyRef.current;
    if (!el) return;
    const checkFit = () => {
      if (el.scrollHeight <= el.clientHeight + 24) {
        setHasReadPolicy(true);
      }
    };
    checkFit();
    window.addEventListener('resize', checkFit);
    return () => window.removeEventListener('resize', checkFit);
  }, []);

  const handlePolicyScroll = () => {
    const el = policyRef.current;
    if (!el || hasReadPolicy) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setHasReadPolicy(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setError('Ingresa tu nombre completo (mínimo 2 caracteres).');
      return;
    }

    const parsedAge = Number.parseInt(age, 10);
    if (!Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      setError('Ingresa una edad válida entre 1 y 120 años (no importa si eres mayor o menor de edad).');
      return;
    }

    if (!gender) {
      setError('Selecciona tu género para continuar.');
      return;
    }

    if (!hasReadPolicy) {
      setError('Desliza y lee hasta el final las Políticas de Privacidad para continuar.');
      return;
    }

    if (!acceptedPrivacy) {
      setError('Debes marcar la casilla de aceptación de las Políticas de Privacidad.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        fullName: cleanName,
        age: parsedAge,
        gender,
        privacyAccepted: true,
        privacyVersion: PRIVACY_POLICY_VERSION,
      };
      if (existingAccount) {
        await completeOnboardingProfile(existingAccount, payload);
      } else {
        await openEmpireAccount(user, payload);
      }
      onCompleted();
    } catch (err) {
      setError(sanitizeUiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bios-frame-single max-w-3xl mx-auto">
      <div className="bios-bar flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <UserCheck className="w-4 h-4 shrink-0" />
          <h2 className="text-sm font-semibold truncate">
            {existingAccount
              ? 'Actualización obligatoria de perfil y privacidad'
              : 'Completa tu registro · Imperial Bank'}
          </h2>
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wider shrink-0">
          Paso obligatorio
        </span>
      </div>

      <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <p className="text-sm text-[var(--bios-fg)] leading-relaxed">
            Antes de usar tu cuenta de <strong>Imperial Bank</strong>, completa tus
            datos básicos y lee las <strong>Políticas de Privacidad</strong> hasta el
            final. Sin completar este paso no podrás acceder a la cuenta.
          </p>
          <p className="text-xs text-[var(--bios-muted)]">
            Sesión iniciada como:{' '}
            <strong className="text-[var(--bios-fg)]">{user.email}</strong>
          </p>
        </div>

        {/* User profile fields */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4">
          <div className="sm:col-span-6 space-y-1.5">
            <label htmlFor="onboard-name" className="block text-xs font-semibold">
              Nombre completo
            </label>
            <input
              id="onboard-name"
              type="text"
              required
              maxLength={LIMITS.DISPLAY_NAME_MAX}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej. María González"
              className="bios-input w-full px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-3 space-y-1.5">
            <label htmlFor="onboard-age" className="block text-xs font-semibold">
              Edad (cualquiera)
            </label>
            <input
              id="onboard-age"
              type="number"
              required
              min={1}
              max={120}
              step={1}
              inputMode="numeric"
              value={age}
              onChange={(e) => setAge(e.target.value)}
              placeholder="Ej. 16"
              className="bios-input w-full px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div className="sm:col-span-3 space-y-1.5">
            <label htmlFor="onboard-gender" className="block text-xs font-semibold">
              Género
            </label>
            <select
              id="onboard-gender"
              required
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="bios-input w-full px-3 py-2 text-sm"
            >
              <option value="">Seleccionar...</option>
              {GENDER_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <p className="sm:col-span-12 text-[11px] text-[var(--bios-muted)]">
            No importa si eres mayor o menor de edad. Tu nombre se usará en tu cuenta y
            tarjeta QR de Imperial Bank.
          </p>
        </div>

        {/* Scroll-to-read mandatory Privacy Policy box */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--bios-accent)] uppercase tracking-wider">
              <FileText className="w-4 h-4 shrink-0" />
              Políticas de Privacidad (lectura obligatoria)
            </div>
            <span
              className={`text-[11px] font-semibold flex items-center gap-1 ${
                hasReadPolicy
                  ? 'text-[var(--bios-positive)]'
                  : 'text-[var(--bios-accent)]'
              }`}
            >
              {hasReadPolicy ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  Lectura completada
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  Desliza hasta el final para desbloquear
                </>
              )}
            </span>
          </div>

          <div
            ref={policyRef}
            onScroll={handlePolicyScroll}
            tabIndex={0}
            aria-label="Documento de Políticas de Privacidad"
            className="h-56 overflow-y-auto border-2 border-[var(--bios-border-dim)] bg-[var(--bios-bg)] p-4 space-y-4 text-xs sm:text-sm leading-relaxed focus:outline-none focus:border-[var(--bios-accent)]"
          >
            <p className="border border-[var(--bios-accent)]/60 bg-[var(--bios-surface)] px-3 py-2 text-[11px] text-[var(--bios-accent)]">
              {PRIVACY_POLICY_NOTICE}
            </p>
            {PRIVACY_POLICY_SECTIONS.map((section) => (
              <div key={section.heading} className="space-y-1.5">
                <h3 className="font-bold text-[var(--bios-fg)] text-xs sm:text-sm">
                  {section.heading}
                </h3>
                {section.body.map((paragraph, idx) => (
                  <p key={idx} className="text-[var(--bios-muted)]">
                    {paragraph}
                  </p>
                ))}
              </div>
            ))}
            <div className="pt-2 border-t border-[var(--bios-border-dim)] text-[11px] text-[var(--bios-muted)] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--bios-positive)] shrink-0" />
              Fin del documento · Versión {PRIVACY_POLICY_VERSION}
            </div>
          </div>

          <label
            className={`flex items-start gap-2.5 border p-3 text-xs sm:text-sm transition-colors ${
              hasReadPolicy
                ? 'border-[var(--bios-border-dim)] bg-[var(--bios-surface)] cursor-pointer text-[var(--bios-fg)]'
                : 'border-[var(--bios-border-dim)]/50 bg-[var(--bios-bg)]/60 cursor-not-allowed text-[var(--bios-muted)]'
            }`}
          >
            <input
              type="checkbox"
              disabled={!hasReadPolicy}
              checked={acceptedPrivacy}
              onChange={(e) => setAcceptedPrivacy(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--bios-accent)] shrink-0"
            />
            <span>
              Confirmo que leí completamente las{' '}
              <strong>Políticas de Privacidad</strong> de Imperial Bank y acepto sus
              condiciones para poder utilizar mi cuenta.
            </span>
          </label>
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
            type="button"
            disabled={submitting}
            onClick={onSignOut}
            className="bios-btn-ghost px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Cerrar sesión
          </button>
          <button
            type="submit"
            disabled={submitting || !hasReadPolicy || !acceptedPrivacy}
            className="bios-btn px-5 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {submitting
              ? 'Guardando y abriendo cuenta...'
              : existingAccount
                ? 'Aceptar y continuar a mi cuenta'
                : 'Aceptar y crear mi cuenta'}
          </button>
        </div>
      </form>
    </section>
  );
}
