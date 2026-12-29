import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let reconnectTimer: number | null = null;

    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(() => {
        setJustReconnected(false);
      }, 3500);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
    };
  }, []);

  if (isOnline && !justReconnected) return null;

  if (justReconnected) {
    return (
      <div
        role="status"
        className="fixed bottom-3 left-3 z-50 border border-[var(--bios-positive)] bg-[#072b19] text-[var(--bios-positive)] px-3 py-1.5 text-xs font-semibold flex items-center gap-2 shadow-[3px_3px_0_rgba(0,0,0,0.45)]"
      >
        <Wifi className="w-3.5 h-3.5 shrink-0" />
        <span>Conexión restablecida — sincronizando datos</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-50 border border-[var(--bios-accent)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-1.5 text-xs font-semibold flex items-center gap-2 shadow-[3px_3px_0_rgba(0,0,0,0.45)]"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Sin conexión — tus datos siguen guardados en el dispositivo</span>
    </div>
  );
}
