import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  History,
  Home,
  Lock,
  LogOut,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  SlidersHorizontal,
} from 'lucide-react';
import type { AppTab, EmpireAccount } from '../types';
import { AnimatedEmpireAmount } from './AnimatedEmpireAmount';
import { PWAInstallButton } from './PWAInstallButton';

export interface BankNavItem {
  id: AppTab;
  keyLabel: string;
  label: string;
}

export function BankV3Logo({ inverted = false }: { inverted?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <span
        className={`w-9 h-9 rounded-xl overflow-hidden shrink-0 flex items-center justify-center p-1 ${
          inverted
            ? 'bg-white/95 ring-1 ring-white/30'
            : 'bg-slate-100 ring-1 ring-slate-200'
        }`}
      >
        {!imgFailed ? (
          <img
            src="/favicon.ico"
            alt="Logo de Imperial Bank"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain mix-blend-multiply"
          />
        ) : (
          <ShieldCheck className="w-5 h-5 text-[#0b2545]" aria-hidden="true" />
        )}
      </span>
      <span
        className={`font-bank-display text-[17px] font-bold tracking-tight whitespace-nowrap ${
          inverted ? 'text-white' : 'text-[#0b2545]'
        }`}
      >
        Imperial Bank
      </span>
    </span>
  );
}

export function BankV3LoadingView({
  label = 'Cargando Imperial Bank...',
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen bg-[#f4f6f8] flex flex-col items-center justify-center gap-5 p-6 bank-fade-up"
    >
      <BankV3Logo />
      <span
        aria-hidden="true"
        className="w-10 h-10 rounded-full border-[3.5px] border-slate-300 border-t-[#0b2545] animate-spin"
      />
      <p className="text-sm font-medium text-slate-600">{label}</p>
    </div>
  );
}

function getTabIcon(tab: AppTab) {
  switch (tab) {
    case 'account':
      return Home;
    case 'store':
      return ShoppingBag;
    case 'pay':
      return ArrowLeftRight;
    case 'yappy':
      return Smartphone;
    case 'movements':
      return History;
    case 'admin':
      return SlidersHorizontal;
    case 'security':
      return ShieldCheck;
  }
}

function getShortLabel(tab: AppTab): string {
  switch (tab) {
    case 'account':
      return 'Inicio';
    case 'store':
      return 'Tienda';
    case 'pay':
      return 'Pagar';
    case 'yappy':
      return 'Yappy';
    case 'movements':
      return 'Historial';
    case 'admin':
      return 'Admin';
    case 'security':
      return 'Seguridad';
  }
}

interface BankV3SignInProps {
  authError: string;
  signingIn: boolean;
  onSignIn: () => void;
}

export function BankV3SignInView({
  authError,
  signingIn,
  onSignIn,
}: BankV3SignInProps) {
  return (
    <div className="min-h-screen bg-[#f4f6f8] flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-4">
        <BankV3Logo />
        <PWAInstallButton />
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 pb-12 pt-4 lg:pt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <section className="lg:col-span-7 bank-hero-card bank-fade-up p-8 sm:p-10 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <h1 className="font-bank-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1] max-w-xl text-balance">
              Tu cuenta escolar, clara en celular y computadora.
            </h1>
            <p className="text-sm sm:text-base text-slate-200 max-w-lg leading-relaxed">
              Consulta tu saldo en Imperial Dollars (I$), envía pagos a compañeros,
              usa Imperial Yappy y compra en la tienda estudiantil desde un solo
              lugar.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t border-white/15 text-sm">
            <div>
              <p className="font-semibold text-white">Pagos rápidos</p>
              <p className="text-xs text-slate-300 mt-1">
                Transferencias directas por código o QR.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Tienda segura</p>
              <p className="text-xs text-slate-300 mt-1">
                Fotos reales verificadas y chat protegido.
              </p>
            </div>
            <div>
              <p className="font-semibold text-white">Sin dinero real</p>
              <p className="text-xs text-slate-300 mt-1">
                Solo puntos virtuales educativos (I$).
              </p>
            </div>
          </div>
        </section>

        <section
          style={{ animationDelay: '70ms' }}
          className="lg:col-span-5 bank-fade-up bg-white border border-slate-200 rounded-[20px] p-7 sm:p-9 shadow-sm flex flex-col justify-center gap-6"
        >
          <div className="space-y-2">
            <h2 className="font-bank-display text-2xl font-bold text-[#0f172a]">
              Iniciar sesión
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Usa tu cuenta oficial de Google para entrar de forma segura a tu
              billetera estudiantil.
            </p>
          </div>

          {authError && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 text-red-800 px-4 py-3 text-xs leading-relaxed"
            >
              {authError}
            </p>
          )}

          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#0b2545] hover:bg-[#133863] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2.5"
          >
            <span>{signingIn ? 'Conectando...' : 'Entrar con Google'}</span>
          </button>

          <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-5">
            Aviso importante: este es un proyecto educativo escolar. No es un
            banco real ni maneja dinero real. Nunca te pediremos contraseñas ni
            tarjetas bancarias reales.
          </p>
        </section>
      </main>
    </div>
  );
}

interface BankV3LockedProps {
  userEmail: string;
  authError: string;
  unlocking: boolean;
  onUnlock: () => void;
  onSignOut: () => void;
}

export function BankV3LockedView({
  userEmail,
  authError,
  unlocking,
  onUnlock,
  onSignOut,
}: BankV3LockedProps) {
  return (
    <div className="min-h-screen bg-[#f4f6f8] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md bank-pop-in bg-white border border-slate-200 rounded-[20px] p-7 sm:p-8 shadow-sm space-y-5">
        <BankV3Logo />
        <div className="space-y-2 pt-2">
          <h1 className="font-bank-display text-2xl font-bold text-[#0f172a]">
            Sesión bloqueada
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Por seguridad pausamos el acceso a la cuenta{' '}
            <strong className="text-slate-900">{userEmail}</strong>.
          </p>
        </div>

        {authError && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 text-red-800 px-4 py-3 text-xs"
          >
            {authError}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            onClick={onUnlock}
            disabled={unlocking}
            className="flex-1 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0b2545] hover:bg-[#133863] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {unlocking ? 'Verificando...' : 'Desbloquear'}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold cursor-pointer"
          >
            Salir
          </button>
        </div>
      </div>
    </div>
  );
}

interface BankV3BalanceHeroProps {
  account: EmpireAccount | null;
  isAdmin: boolean;
  studentsCount: number;
  storeCount: number;
  pendingOrdersCount: number;
  showBalances: boolean;
  onToggleBalances: () => void;
  onGoPay: () => void;
  onGoYappy: () => void;
  onGoStore: () => void;
  onGoMovements: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function BankV3BalanceHero({
  account,
  isAdmin,
  studentsCount,
  storeCount,
  pendingOrdersCount,
  showBalances,
  onToggleBalances,
  onGoPay,
  onGoYappy,
  onGoStore,
  onGoMovements,
  onNotify,
}: BankV3BalanceHeroProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account.accountCode);
      setCopied(true);
      onNotify(`Código ${account.accountCode} copiado.`);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('No se pudo copiar automáticamente.', 'err');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bank-hero-card p-6 sm:p-7 flex flex-col justify-between gap-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-medium text-slate-200">
              {account ? 'Saldo disponible' : 'Resumen del sistema'}
            </p>
            <div className="mt-1.5 font-bank-display text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums leading-none">
              {account ? (
                <AnimatedEmpireAmount
                  cents={account.balanceCents}
                  showBalances={showBalances}
                  resetKey={account.ownerId}
                />
              ) : isAdmin ? (
                `${studentsCount} cuentas`
              ) : (
                'Sin cuenta'
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleBalances}
            aria-label={showBalances ? 'Ocultar saldos' : 'Mostrar saldos'}
            title={showBalances ? 'Ocultar saldos (F8)' : 'Mostrar saldos (F8)'}
            className="min-h-[44px] min-w-[44px] rounded-xl bg-white/12 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            {showBalances ? (
              <EyeOff className="w-5 h-5" />
            ) : (
              <Eye className="w-5 h-5" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/15 text-xs sm:text-sm">
          {account ? (
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-2 text-slate-100 hover:text-white font-mono tabular-nums cursor-pointer min-h-[36px]"
            >
              <span>Código: {account.accountCode}</span>
              {copied ? (
                <Check className="w-4 h-4 text-emerald-300 shrink-0" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              )}
            </button>
          ) : (
            <span className="text-slate-200">
              Tienda: {storeCount} producto(s)
            </span>
          )}
          <span className="text-slate-200 tabular-nums">
            {isAdmin
              ? `Pedidos pendientes: ${pendingOrdersCount}`
              : 'Imperial Dollars (I$)'}
          </span>
        </div>
      </div>

      {/* Quick Banking Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={onGoPay}
          className="bank-card-hover bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl p-4 min-h-[76px] flex flex-col items-start justify-between gap-2 text-left cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <span className="w-9 h-9 rounded-xl bg-[#0b2545]/8 text-[#0b2545] flex items-center justify-center">
            <ArrowLeftRight className="w-4 h-4" />
          </span>
          <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            Enviar pago
          </span>
        </button>

        <button
          type="button"
          onClick={onGoYappy}
          className="bank-card-hover bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl p-4 min-h-[76px] flex flex-col items-start justify-between gap-2 text-left cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <span className="w-9 h-9 rounded-xl bg-[#0b5d46]/10 text-[#0b5d46] flex items-center justify-center">
            <Smartphone className="w-4 h-4" />
          </span>
          <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            Yappy
          </span>
        </button>

        <button
          type="button"
          onClick={onGoStore}
          className="bank-card-hover bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl p-4 min-h-[76px] flex flex-col items-start justify-between gap-2 text-left cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center">
            <ShoppingBag className="w-4 h-4" />
          </span>
          <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            Tienda
          </span>
        </button>

        <button
          type="button"
          onClick={onGoMovements}
          className="bank-card-hover bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl p-4 min-h-[76px] flex flex-col items-start justify-between gap-2 text-left cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <History className="w-4 h-4" />
          </span>
          <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
            Movimientos
          </span>
        </button>
      </div>
    </div>
  );
}

interface BankV3LayoutProps {
  navItems: BankNavItem[];
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  userEmail: string;
  userName: string;
  isAdmin: boolean;
  showBalances: boolean;
  onToggleBalances: () => void;
  onLock: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

const MOBILE_PRIMARY_ORDER: AppTab[] = ['account', 'store', 'pay', 'yappy'];

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-modal="true"], canvas, video, [data-no-swipe]',
    )
  ) {
    return true;
  }
  // Ignore swipes starting inside a horizontally scrollable container (e.g. tables)
  let el: Element | null = target;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 6) {
      const style = window.getComputedStyle(el);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function BankV3Shell({
  navItems,
  activeTab,
  onSelectTab,
  userEmail,
  userName,
  isAdmin,
  showBalances,
  onToggleBalances,
  onLock,
  onSignOut,
  children,
}: BankV3LayoutProps) {
  const [moreHubOpen, setMoreHubOpen] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [slideDir, setSlideDir] = useState<'none' | 'left' | 'right'>('none');
  const [animKey, setAnimKey] = useState(0);

  const mobilePrimary = useMemo(
    () =>
      MOBILE_PRIMARY_ORDER.map((id) => navItems.find((n) => n.id === id)).filter(
        (n): n is BankNavItem => Boolean(n),
      ),
    [navItems],
  );
  const extraItems = useMemo(
    () => navItems.filter((n) => !MOBILE_PRIMARY_ORDER.includes(n.id)),
    [navItems],
  );

  // Ordered slots matching the Clash Royale–style bottom bar:
  // [Inicio, Tienda, Pagar, Yappy, Más]
  const totalSlots = mobilePrimary.length + 1;
  const moreSlotIndex = mobilePrimary.length;

  const activeSlotIndex = useMemo(() => {
    if (moreHubOpen) return moreSlotIndex;
    const idx = mobilePrimary.findIndex((item) => item.id === activeTab);
    return idx >= 0 ? idx : moreSlotIndex;
  }, [activeTab, mobilePrimary, moreHubOpen, moreSlotIndex]);

  const activeSlotRef = useRef(activeSlotIndex);
  activeSlotRef.current = activeSlotIndex;

  const activeTabRef = useRef<AppTab>(activeTab);
  activeTabRef.current = activeTab;
  const navItemsRef = useRef(navItems);
  navItemsRef.current = navItems;

  const prevDesktopTabRef = useRef<AppTab>(activeTab);
  useEffect(() => {
    if (prevDesktopTabRef.current !== activeTab) {
      prevDesktopTabRef.current = activeTab;
      if (MOBILE_PRIMARY_ORDER.includes(activeTab)) {
        setMoreHubOpen(false);
      }
    }
  }, [activeTab]);

  const goToSlot = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(totalSlots - 1, nextIndex));
      const prev = activeSlotRef.current;
      if (clamped === prev && !(clamped === moreSlotIndex && !moreHubOpen)) {
        return;
      }

      setSlideDir(clamped > prev ? 'right' : clamped < prev ? 'left' : 'none');
      setAnimKey((k) => k + 1);

      if (clamped === moreSlotIndex) {
        setMoreHubOpen(true);
      } else {
        setMoreHubOpen(false);
        const targetItem = mobilePrimary[clamped];
        if (targetItem) {
          onSelectTab(targetItem.id);
        }
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [mobilePrimary, moreHubOpen, moreSlotIndex, onSelectTab, totalSlots],
  );

  const selectSidebarTab = useCallback(
    (tabId: AppTab) => {
      const prevIdx = navItems.findIndex((n) => n.id === activeTab);
      const nextIdx = navItems.findIndex((n) => n.id === tabId);
      setMoreHubOpen(false);
      setSlideDir(
        nextIdx > prevIdx ? 'right' : nextIdx < prevIdx ? 'left' : 'none',
      );
      setAnimKey((k) => k + 1);
      onSelectTab(tabId);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [activeTab, navItems, onSelectTab],
  );

  // Unified pointer press-and-drag tracking (mouse on PC, touch on mobile, stylus)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const gestureRef = useRef<{
    active: boolean;
    pointerId: number;
    pointerType: string;
    isDesktop: boolean;
    locked: 'none' | 'horizontal' | 'vertical';
    startX: number;
    startY: number;
    startTime: number;
    width: number;
    lastDx: number;
  }>({
    active: false,
    pointerId: -1,
    pointerType: 'mouse',
    isDesktop: false,
    locked: 'none',
    startX: 0,
    startY: 0,
    startTime: 0,
    width: 360,
    lastDx: 0,
  });

  const stepRelativeTab = useCallback(
    (delta: -1 | 1, isDesktop: boolean) => {
      if (isDesktop) {
        const items = navItemsRef.current;
        const currIdx = items.findIndex((n) => n.id === activeTabRef.current);
        const nextIdx = Math.max(0, Math.min(items.length - 1, currIdx + delta));
        if (nextIdx !== currIdx && items[nextIdx]) {
          selectSidebarTab(items[nextIdx].id);
        }
      } else {
        const currSlot = activeSlotRef.current;
        const nextSlot = Math.max(0, Math.min(moreSlotIndex, currSlot + delta));
        if (nextSlot !== currSlot) {
          goToSlot(nextSlot);
        }
      }
    },
    [goToSlot, moreSlotIndex, selectSidebarTab],
  );

  const isAtEdge = useCallback(
    (dx: number, isDesktop: boolean): boolean => {
      if (isDesktop) {
        const items = navItemsRef.current;
        const currIdx = items.findIndex((n) => n.id === activeTabRef.current);
        return (currIdx <= 0 && dx > 0) || (currIdx >= items.length - 1 && dx < 0);
      }
      const idx = activeSlotRef.current;
      return (idx <= 0 && dx > 0) || (idx >= moreSlotIndex && dx < 0);
    },
    [moreSlotIndex],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g.active || e.pointerId !== g.pointerId) return;

      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;

      if (g.locked === 'none') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
          g.locked = 'horizontal';
          setIsDragging(true);
        } else {
          g.locked = 'vertical';
          g.active = false;
          return;
        }
      }

      if (g.locked !== 'horizontal') return;

      if (e.cancelable) e.preventDefault();
      g.lastDx = dx;
      const resisted = isAtEdge(dx, g.isDesktop) ? dx * 0.25 : dx * 0.85;
      const clamped = Math.max(-g.width * 0.45, Math.min(g.width * 0.45, resisted));
      setDragX(clamped);
    };

    const finishPointer = (e: PointerEvent) => {
      const g = gestureRef.current;
      if (!g.active || e.pointerId !== g.pointerId) return;

      const wasHorizontal = g.locked === 'horizontal';
      const dx = g.lastDx;
      const dt = Math.max(1, Date.now() - g.startTime);
      const velocity = dx / dt;
      const isDesktop = g.isDesktop;

      g.active = false;
      g.pointerId = -1;
      g.locked = 'none';
      g.lastDx = 0;

      setIsDragging(false);
      setDragX(0);

      if (!wasHorizontal) return;

      // Prevent the release of a horizontal drag from triggering a button click
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);

      const threshold = isDesktop ? 75 : 58;
      const passedDistance = Math.abs(dx) > threshold;
      const passedVelocity = Math.abs(dx) > 28 && Math.abs(velocity) > 0.34;

      if (passedDistance || passedVelocity) {
        if (dx < 0) {
          stepRelativeTab(1, isDesktop);
        } else if (dx > 0) {
          stepRelativeTab(-1, isDesktop);
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishPointer);
      window.removeEventListener('pointercancel', finishPointer);
    };
  }, [isAtEdge, stepRelativeTab]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (shouldIgnoreSwipeTarget(e.target)) return;
      suppressClickRef.current = false;
      gestureRef.current = {
        active: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        isDesktop: window.matchMedia('(min-width: 1024px)').matches,
        locked: 'none',
        startX: e.clientX,
        startY: e.clientY,
        startTime: Date.now(),
        width: viewportRef.current?.clientWidth || window.innerWidth || 360,
        lastDx: 0,
      };
    },
    [],
  );

  const handleClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  }, []);

  const handleDragStartCapture = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (gestureRef.current.active) {
        e.preventDefault();
      }
    },
    [],
  );

  const activeItem = navItems.find((n) => n.id === activeTab);
  const headerTitle = moreHubOpen
    ? 'Más'
    : activeItem
      ? getShortLabel(activeItem.id)
      : 'Imperial Bank';

  const initials = (userName || userEmail || 'IB')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  // Progress shift for the sliding bottom-bar indicator while dragging
  const dragRatio =
    isDragging && gestureRef.current.width > 0
      ? Math.max(-0.85, Math.min(0.85, -dragX / gestureRef.current.width))
      : 0;
  const indicatorSlot = Math.max(
    0,
    Math.min(totalSlots - 1, activeSlotIndex + dragRatio),
  );

  const slideAnimClass =
    isDragging || slideDir === 'none'
      ? ''
      : slideDir === 'right'
        ? 'bank-slide-from-right'
        : 'bank-slide-from-left';

  return (
    <div className="min-h-screen bg-[#f4f6f8] text-[#0f172a] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white border-r border-slate-200">
        <div className="px-6 h-16 flex items-center border-b border-slate-100">
          <BankV3Logo />
        </div>

        <nav
          aria-label="Navegación principal"
          className="flex-1 p-3 space-y-1 overflow-y-auto"
        >
          {navItems.map((item) => {
            const Icon = getTabIcon(item.id);
            const active = !moreHubOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSidebarTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0b2545] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 hover:translate-x-0.5'
                }`}
              >
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 transition-transform duration-150 ${
                    active ? 'scale-105' : ''
                  }`}
                />
                <span className="truncate">{getShortLabel(item.id)}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-3 px-1">
            <span className="w-9 h-9 rounded-full bg-[#0b2545] text-white text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {userName || userEmail}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {isAdmin ? 'Administrador' : 'Estudiante'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onLock}
              className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              Bloquear
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        {/* Compact Sticky Top App Bar (Mobile + Desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BankV3Logo />
            </div>
            <h1 className="hidden lg:block font-bank-display text-lg font-bold text-slate-900 truncate">
              {headerTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>
            <button
              type="button"
              onClick={onToggleBalances}
              aria-label={showBalances ? 'Ocultar saldos' : 'Mostrar saldos'}
              title={showBalances ? 'Ocultar saldos' : 'Mostrar saldos'}
              className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              {showBalances ? (
                <EyeOff className="w-[18px] h-[18px]" />
              ) : (
                <Eye className="w-[18px] h-[18px]" />
              )}
            </button>
            <button
              type="button"
              onClick={onLock}
              aria-label="Bloquear sesión"
              title="Bloquear sesión"
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <Lock className="w-[18px] h-[18px]" />
            </button>
          </div>
        </header>

        {/* Swipeable Full-Width Page Viewport (Press & drag left/right with mouse or finger) */}
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onClickCapture={handleClickCapture}
          onDragStart={handleDragStartCapture}
          className={`flex-1 w-full touch-pan-y ${
            isDragging ? 'select-none cursor-grabbing' : ''
          }`}
        >
          <div className="w-full max-w-6xl mx-auto px-4 lg:px-8 py-5 lg:py-7 pb-24 lg:pb-10">
          {/* Compact mobile swipe position dots */}
          <div
            aria-hidden="true"
            className="lg:hidden flex items-center justify-center gap-1.5 mb-3"
          >
            {Array.from({ length: totalSlots }).map((_, idx) => {
              const active = idx === activeSlotIndex;
              return (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all duration-200 ${
                    active ? 'w-5 bg-[#0b2545]' : 'w-1.5 bg-slate-300'
                  }`}
                />
              );
            })}
          </div>

          <div
            key={moreHubOpen ? `more-${animKey}` : `${activeTab}-${animKey}`}
            style={{
              transform:
                isDragging && dragX !== 0
                  ? `translate3d(${dragX}px, 0, 0)`
                  : undefined,
              opacity:
                isDragging && dragX !== 0
                  ? Math.max(0.62, 1 - Math.abs(dragX) / 420)
                  : undefined,
              transition: isDragging
                ? 'none'
                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
            }}
            className={`flex flex-col gap-5 will-change-transform ${slideAnimClass}`}
          >
            {moreHubOpen ? (
              <section
                aria-label="Más opciones"
                className="space-y-4 select-auto"
              >
                {/* Account Summary Header */}
                <div className="bank-hero-card p-5 flex items-center gap-4">
                  <span className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 text-white text-base font-bold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-bank-display text-xl font-bold text-white truncate">
                      {userName || userEmail}
                    </h2>
                    <p className="text-xs text-slate-200 truncate">
                      {userEmail} · {isAdmin ? 'Administrador' : 'Estudiante'}
                    </p>
                  </div>
                </div>

                {/* Extra Navigation Cards */}
                <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden shadow-sm">
                  {extraItems.map((item) => {
                    const Icon = getTabIcon(item.id);
                    const isCurrent = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setMoreHubOpen(false);
                          setSlideDir('right');
                          setAnimKey((k) => k + 1);
                          onSelectTab(item.id);
                          window.scrollTo({ top: 0, behavior: 'auto' });
                        }}
                        className="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              isCurrent
                                ? 'bg-[#0b2545] text-white'
                                : 'bg-slate-100 text-[#0b2545]'
                            }`}
                          >
                            <Icon className="w-5 h-5" />
                          </span>
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {getShortLabel(item.id)}
                          </span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>

                <div className="sm:hidden">
                  <PWAInstallButton />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onLock}
                    className="bank-card-hover min-h-[48px] rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    Bloquear
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="bank-card-hover min-h-[48px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Cerrar sesión
                  </button>
                </div>

                <p className="text-center text-xs text-slate-400 pt-1">
                  Desliza a la derecha para volver a Yappy
                </p>
              </section>
            ) : (
              <div className="flex flex-col gap-5">{children}</div>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* Clash Royale–Style Mobile Bottom Navigation Bar with Sliding Highlight */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[70px] bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 shadow-[0_-4px_20px_rgba(11,37,69,0.08)]"
      >
        <div
          style={{ gridTemplateColumns: `repeat(${totalSlots}, minmax(0, 1fr))` }}
          className="relative grid h-full items-center"
        >
          {/* Sliding Active Pill Indicator */}
          <span
            aria-hidden="true"
            style={{
              width: `${100 / totalSlots}%`,
              transform: `translate3d(${indicatorSlot * 100}%, 0, 0)`,
              transition: isDragging
                ? 'none'
                : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 px-1"
          >
            <span className="block w-full h-full rounded-2xl bg-[#0b2545] shadow-md" />
          </span>

          {mobilePrimary.map((item, idx) => {
            const Icon = getTabIcon(item.id);
            const active = activeSlotIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goToSlot(idx)}
                className={`relative z-10 min-h-[54px] flex flex-col items-center justify-center gap-0.5 rounded-2xl cursor-pointer transition-colors duration-200 ${
                  active ? 'text-white font-bold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon
                  className={`w-5 h-5 transition-transform duration-200 ${
                    active ? 'stroke-[2.3] -translate-y-0.5 scale-110' : 'stroke-[1.9]'
                  }`}
                />
                <span className="text-[11px] leading-tight whitespace-nowrap">
                  {getShortLabel(item.id)}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => goToSlot(moreSlotIndex)}
            className={`relative z-10 min-h-[54px] flex flex-col items-center justify-center gap-0.5 rounded-2xl cursor-pointer transition-colors duration-200 ${
              activeSlotIndex === moreSlotIndex
                ? 'text-white font-bold'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Menu
              className={`w-5 h-5 transition-transform duration-200 ${
                activeSlotIndex === moreSlotIndex
                  ? 'stroke-[2.3] -translate-y-0.5 scale-110'
                  : 'stroke-[1.9]'
              }`}
            />
            <span className="text-[11px] leading-tight whitespace-nowrap">
              Más
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
