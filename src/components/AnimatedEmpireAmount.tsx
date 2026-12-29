import { useEffect, useRef, useState } from 'react';
import { formatEmpire, maskEmpire } from '../lib/validation';

interface AnimatedEmpireAmountProps {
  cents: number;
  showBalances?: boolean;
  className?: string;
  durationMs?: number;
  showDelta?: boolean;
  resetKey?: string;
}

type Direction = 'up' | 'down' | null;

export function AnimatedEmpireAmount({
  cents,
  showBalances = true,
  className = '',
  durationMs = 850,
  showDelta = true,
  resetKey,
}: AnimatedEmpireAmountProps) {
  const [displayCents, setDisplayCents] = useState(cents);
  const [direction, setDirection] = useState<Direction>(null);
  const [deltaCents, setDeltaCents] = useState<number | null>(null);
  const [pulseKey, setPulseKey] = useState(0);

  const prevCentsRef = useRef(cents);
  const displayedRef = useRef(cents);
  const prevResetKeyRef = useRef(resetKey);
  const rafRef = useRef<number | null>(null);
  const directionTimerRef = useRef<number | null>(null);
  const deltaTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimers = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (directionTimerRef.current !== null) {
        window.clearTimeout(directionTimerRef.current);
        directionTimerRef.current = null;
      }
      if (deltaTimerRef.current !== null) {
        window.clearTimeout(deltaTimerRef.current);
        deltaTimerRef.current = null;
      }
    };

    // Reset immediately when switching accounts/entities without animating between them
    if (prevResetKeyRef.current !== resetKey) {
      clearTimers();
      prevResetKeyRef.current = resetKey;
      prevCentsRef.current = cents;
      displayedRef.current = cents;
      setDisplayCents(cents);
      setDirection(null);
      setDeltaCents(null);
      return;
    }

    const from = prevCentsRef.current;
    if (from === cents) {
      return;
    }

    const diff = cents - from;
    const nextDirection: Direction = diff > 0 ? 'up' : 'down';
    prevCentsRef.current = cents;

    if (!showBalances) {
      clearTimers();
      displayedRef.current = cents;
      setDisplayCents(cents);
      setDirection(null);
      setDeltaCents(null);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    clearTimers();
    setDirection(nextDirection);
    setDeltaCents(diff);
    setPulseKey((k) => k + 1);

    directionTimerRef.current = window.setTimeout(() => {
      directionTimerRef.current = null;
      setDirection(null);
    }, Math.max(durationMs + 450, 1200));

    deltaTimerRef.current = window.setTimeout(() => {
      deltaTimerRef.current = null;
      setDeltaCents(null);
    }, 2400);

    if (prefersReducedMotion || durationMs <= 0) {
      displayedRef.current = cents;
      setDisplayCents(cents);
      return;
    }

    const startValue = displayedRef.current;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth ease-out cubic so numbers race fast and land crisply on the exact target
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startValue + (cents - startValue) * eased);
      displayedRef.current = current;
      setDisplayCents(current);

      if (progress < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        displayedRef.current = cents;
        setDisplayCents(cents);
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    return clearTimers;
  }, [cents, durationMs, resetKey, showBalances]);

  const animClass =
    direction === 'up'
      ? 'bios-amount-up'
      : direction === 'down'
        ? 'bios-amount-down'
        : '';

  if (!showBalances) {
    return (
      <span className={`inline-flex items-baseline gap-2 tabular-nums ${className}`}>
        <span>{maskEmpire(false, cents)}</span>
      </span>
    );
  }

  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 tabular-nums ${className}`}>
      <span
        key={direction ? `amt-${pulseKey}` : 'amt-idle'}
        className={`inline-block transition-colors duration-300 ${animClass}`}
      >
        {formatEmpire(displayCents)}
      </span>
      {showDelta && deltaCents !== null && deltaCents !== 0 && (
        <span
          key={`delta-${pulseKey}`}
          aria-live="polite"
          className={`bios-delta-pop font-mono text-xs font-bold whitespace-nowrap tracking-normal ${
            deltaCents > 0
              ? 'text-[var(--bios-positive)]'
              : 'text-[var(--bios-negative)]'
          }`}
        >
          {deltaCents > 0 ? '▲ +' : '▼ -'}
          {formatEmpire(Math.abs(deltaCents))}
        </span>
      )}
    </span>
  );
}
