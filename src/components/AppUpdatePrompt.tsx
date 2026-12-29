import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function AppUpdatePrompt() {
  const [remoteUpdateAvailable, setRemoteUpdateAvailable] = useState(false);
  const [latestVersionName, setLatestVersionName] = useState<string | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  const currentVersionName =
    typeof __APP_VERSION_NAME__ === 'string' && __APP_VERSION_NAME__.trim()
      ? __APP_VERSION_NAME__.trim()
      : 'v3.0.6';

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration || import.meta.env.DEV) return;
      window.setInterval(() => {
        if (navigator.onLine) {
          void registration.update();
        }
      }, CHECK_INTERVAL_MS);
    },
    onRegisterError() {
      // Ignore SW registration errors in restricted browser contexts
    },
  });

  const checkVersionManifest = useCallback(async () => {
    if (import.meta.env.DEV || !navigator.onLine) return;
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { version?: string; name?: string };
      const remoteName =
        typeof data.name === 'string' && data.name.trim().length > 0
          ? data.name.trim()
          : null;
      const versionChanged =
        typeof data.version === 'string' &&
        data.version.length > 0 &&
        data.version !== __APP_BUILD_VERSION__;
      const nameChanged =
        remoteName !== null && remoteName !== currentVersionName;

      if (versionChanged || nameChanged) {
        if (remoteName) {
          setLatestVersionName(remoteName);
        }
        setRemoteUpdateAvailable(true);
      }
    } catch {
      // Ignore transient network failures
    }
  }, [currentVersionName]);

  useEffect(() => {
    if (import.meta.env.DEV) return;

    void checkVersionManifest();
    const interval = window.setInterval(() => {
      void checkVersionManifest();
    }, CHECK_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkVersionManifest();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [checkVersionManifest]);

  useEffect(() => {
    if (needRefresh) {
      void checkVersionManifest();
    }
  }, [checkVersionManifest, needRefresh]);

  const activeUpdateKey = latestVersionName ?? (needRefresh ? 'sw-refresh' : null);
  const showPrompt =
    (needRefresh || remoteUpdateAvailable) &&
    activeUpdateKey !== null &&
    dismissedVersion !== activeUpdateKey;

  const handleUpdateNow = async () => {
    setUpdating(true);
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(
          cacheKeys
            .filter(
              (key) =>
                !key.includes('google-fonts') && !key.includes('gstatic-fonts'),
            )
            .map((key) => window.caches.delete(key)),
        );
      }
      if (needRefresh) {
        await updateServiceWorker(true);
        window.setTimeout(() => {
          window.location.reload();
        }, 800);
        return;
      }
    } catch {
      // Fall through to hard reload
    }
    window.location.reload();
  };

  return (
    <>
      {showPrompt && (
        <div
          role="alert"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-1.5rem)] max-w-lg border-2 border-[var(--bios-accent)] bg-[var(--bios-inset-bg)] text-[var(--bios-fg)] shadow-xl px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-[var(--bank-card-radius)]"
        >
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[var(--bios-accent)] leading-tight">
              Versión obsoleta
            </p>
            <p className="text-[11px] sm:text-xs text-[var(--bios-fg)]/90 mt-0.5 leading-snug">
              Estás usando{' '}
              <strong className="font-mono text-[var(--bios-fg)]">
                {currentVersionName}
              </strong>
              .{' '}
              {latestVersionName && latestVersionName !== currentVersionName ? (
                <>
                  Actualiza a la versión{' '}
                  <strong className="font-mono text-[var(--bios-accent)]">
                    {latestVersionName}
                  </strong>{' '}
                  para seguir usando Imperial Bank con los últimos cambios.
                </>
              ) : (
                <>
                  Hay una nueva versión disponible de Imperial Bank
                  {latestVersionName ? (
                    <>
                      {' '}
                      (
                      <strong className="font-mono text-[var(--bios-accent)]">
                        {latestVersionName}
                      </strong>
                      )
                    </>
                  ) : null}
                  . Actualiza para obtener los últimos cambios.
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleUpdateNow()}
              disabled={updating}
              className="bios-btn px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${updating ? 'animate-spin' : ''}`}
              />
              {updating ? 'Actualizando...' : 'Actualizar ahora'}
            </button>
            <button
              type="button"
              onClick={() => setDismissedVersion(activeUpdateKey ?? 'dismissed')}
              aria-label="Ocultar aviso de versión obsoleta por ahora"
              className="bios-btn-ghost p-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle corner version badge */}
      <div
        aria-label={`Versión actual: ${currentVersionName}`}
        title={`Imperial Bank ${currentVersionName}`}
        className="fixed bottom-[74px] lg:bottom-1.5 right-2 z-30 opacity-25 hover:opacity-90 transition-opacity text-[10px] font-mono text-[var(--bios-fg)] select-none"
      >
        {currentVersionName}
      </div>
    </>
  );
}
