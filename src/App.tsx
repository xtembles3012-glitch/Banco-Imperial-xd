import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { Eye, EyeOff, Loader2, Lock, LogOut, ShieldCheck, Square } from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LegalTrustFooter } from './components/LegalTrustFooter';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { adminMintBanknotesBatch, redeemBanknoteByCode } from './lib/banknotes';
import {
  clearQuotaExceeded,
  HIGH_DEMAND_MESSAGE,
  isQuotaExceededError,
  loadQuotaVault,
  removePendingRedeemReceipt,
  subscribeQuotaExceeded,
  subscribeQuotaVaultChanged,
} from './lib/quotaVault';
import {
  loadOfflineUserSnapshot,
  saveOfflineAccount,
  saveOfflineLedger,
  saveOfflineOrders,
  saveOfflineStoreItems,
} from './lib/offlineCache';
import {
  clearAutoMintJob,
  getAutoMintSpeed,
  loadAutoMintJob,
  saveAutoMintJob,
  type AutoMintController,
  type AutoMintJob,
  type AutoMintSpeedId,
} from './lib/autoMint';
import {
  formatEdolarLabel,
  formatEmpire,
  isAdminEmail,
  sanitizeUiError,
} from './lib/validation';
import { OnboardingProfileGate } from './components/OnboardingProfileGate';
import { mapCardConfigData } from './lib/cardService';
import type {
  AppTab,
  BanknoteDenomination,
  BanknoteStatus,
  CardConfig,
  DigitalBanknote,
  EmpireAccount,
  EmpireLedgerEntry,
  StoreItem,
  StoreOrder,
} from './types';
import { MyAccountView } from './components/MyAccountView';
import { StoreView } from './components/StoreView';
import { PayStudentView } from './components/PayStudentView';
import { YappyView } from './components/YappyView';
import { lookupDirectoryByCode, payStudentByCode } from './lib/empireService';
import { loadYappyQueue, saveYappyQueue } from './lib/yappyOffline';
import { MovementsView } from './components/MovementsView';
import { AdminView } from './components/AdminView';
import { AdminKeyGate } from './components/AdminKeyGate';
import { SecurityView } from './components/SecurityView';
import { SafetyPaceQuestionnaireDialog } from './components/SafetyPaceQuestionnaireDialog';
import { BotShieldLockScreen } from './components/BotShieldLockScreen';
import {
  attachBotBehaviorMonitor,
  BOT_REASON_LABELS,
  createCleanBotShieldState,
  loadBotShieldState,
  recordInAppTabSwitch,
  registerShieldViolation,
  resetBotShieldState,
  saveBotShieldState,
  TEMP_LOCK_DURATION_MS,
  type BotShieldReason,
  type BotShieldState,
} from './lib/botShield';
import { setAntiAbuseAdminBypass } from './lib/antiAbuseGuard';
import { LOCKOUT_EVENT_NAME } from './lib/reloadGuard';
import {
  attachInteractionPaceTracker,
  createEmptyPaceProfile,
  loadPaceProfile,
  resetPaceProfile,
  savePaceProfile,
  type InteractionPaceProfile,
} from './lib/interactionSafety';
import { AnimatedEmpireAmount } from './components/AnimatedEmpireAmount';
import {
  BankV3BalanceHero,
  BankV3LoadingView,
  BankV3LockedView,
  BankV3Shell,
  BankV3SignInView,
} from './components/BankV3Chrome';
import {
  applyUiModeToDocument,
  getCachedUiMode,
  setGlobalUiMode,
  subscribeGlobalUiMode,
  type UiMode,
} from './lib/uiMode';
import type { AdminKeyConfig } from './lib/adminKey';

interface Notice {
  text: string;
  tone: 'ok' | 'err';
}

const PREF_SHOW_BALANCES = 'bankempire_show_balances';
const PREF_AUTOLOCK_MIN = 'bankempire_autolock_min';
const PREF_CONFIRM_CENTS = 'bankempire_confirm_cents';

function readNumberPref(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function toAccount(id: string, data: Record<string, unknown>): EmpireAccount {
  return {
    id,
    ownerId: String(data.ownerId ?? id),
    displayName: String(data.displayName ?? ''),
    email: String(data.email ?? ''),
    accountCode: String(data.accountCode ?? ''),
    balanceCents: Number(data.balanceCents ?? 0),
    lastTxId: String(data.lastTxId ?? ''),
    frozen: data.frozen === true,
    fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
    age:
      typeof data.age === 'number' && Number.isFinite(data.age)
        ? data.age
        : undefined,
    gender: typeof data.gender === 'string' ? data.gender : undefined,
    privacyAccepted: data.privacyAccepted === true,
    privacyAcceptedAt: (data.privacyAcceptedAt as Timestamp | null) ?? null,
    privacyVersion:
      typeof data.privacyVersion === 'string' ? data.privacyVersion : undefined,
    createdAt: (data.createdAt as Timestamp | null) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null) ?? null,
  };
}

function toBanknote(id: string, data: Record<string, unknown>): DigitalBanknote {
  const rawDenom = Number(data.denomination ?? 1);
  const denomination: BanknoteDenomination =
    rawDenom === 1 ||
    rawDenom === 5 ||
    rawDenom === 10 ||
    rawDenom === 20 ||
    rawDenom === 50 ||
    rawDenom === 100
      ? rawDenom
      : 1;
  const rawStatus = data.status;
  const status: BanknoteStatus =
    rawStatus === 'redeemed' ||
    rawStatus === 'discontinued' ||
    rawStatus === 'damaged'
      ? rawStatus
      : 'active';
  return {
    id,
    code: String(data.code ?? id),
    denomination,
    denominationCents: Number(data.denominationCents ?? denomination * 100),
    status,
    mintedBy: String(data.mintedBy ?? ''),
    note: String(data.note ?? ''),
    redeemedBy: String(data.redeemedBy ?? ''),
    redeemedByName: String(data.redeemedByName ?? ''),
    redeemedTxId: String(data.redeemedTxId ?? ''),
    createdAt: (data.createdAt as Timestamp | null) ?? null,
    redeemedAt: (data.redeemedAt as Timestamp | null) ?? null,
    printed: data.printed === true,
  };
}

function sortByCreatedDesc<T extends { createdAt: Timestamp | null }>(
  rows: T[],
): T[] {
  return [...rows].sort((a, b) => {
    const ta = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    const tb = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
    return tb - ta;
  });
}

const BANKNOTE_FETCH_BATCH = 200;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [adminKeyConfig, setAdminKeyConfig] = useState<AdminKeyConfig | null>(
    null,
  );
  const [locked, setLocked] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState<AppTab>('account');
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeTimer = useRef<number | null>(null);

  // Security prefs
  const [showBalances, setShowBalances] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_SHOW_BALANCES) !== '0';
    } catch {
      return true;
    }
  });
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(() =>
    readNumberPref(PREF_AUTOLOCK_MIN, 5),
  );
  const [confirmThresholdCents, setConfirmThresholdCents] = useState<number>(
    () => readNumberPref(PREF_CONFIRM_CENTS, 5000),
  );
  const [paceProfile, setPaceProfile] = useState<InteractionPaceProfile>(() =>
    createEmptyPaceProfile(),
  );
  const [paceDialogOpen, setPaceDialogOpen] = useState(false);
  const [botShieldState, setBotShieldState] = useState<BotShieldState>(() =>
    createCleanBotShieldState(),
  );
  const [adminShieldPreview, setAdminShieldPreview] = useState<{
    mode: 'temp_lock' | 'permanent_block';
    reason: BotShieldReason;
    lockUntil: number;
  } | null>(null);
  const [uiMode, setUiMode] = useState<UiMode>(() => getCachedUiMode());

  // Live data
  const [myAccount, setMyAccount] = useState<EmpireAccount | null>(null);
  const [myAccountLoading, setMyAccountLoading] = useState(false);
  const [storeItems, setStoreItems] = useState<StoreItem[]>([]);
  const [storeLoading, setStoreLoading] = useState(false);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [sellerOrders, setSellerOrders] = useState<StoreOrder[]>([]);
  const [ledger, setLedger] = useState<EmpireLedgerEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [students, setStudents] = useState<EmpireAccount[]>([]);
  const [cardConfigs, setCardConfigs] = useState<Record<string, CardConfig>>({});
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [recentBanknotes, setRecentBanknotes] = useState<DigitalBanknote[]>([]);
  const [olderBanknotes, setOlderBanknotes] = useState<DigitalBanknote[]>([]);
  const [totalBanknotesCount, setTotalBanknotesCount] = useState(0);
  const [hasMoreBanknotes, setHasMoreBanknotes] = useState(false);
  const [loadingMoreBanknotes, setLoadingMoreBanknotes] = useState(false);
  const recentCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const olderCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const banknotes = useMemo(() => {
    const byCode = new Map<string, DigitalBanknote>();
    olderBanknotes.forEach((b) => byCode.set(b.code, b));
    recentBanknotes.forEach((b) => byCode.set(b.code, b));
    return sortByCreatedDesc(Array.from(byCode.values()));
  }, [olderBanknotes, recentBanknotes]);
  const banknoteCodesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    banknoteCodesRef.current = new Set(banknotes.map((b) => b.code));
  }, [banknotes]);

  // Global persistent automatic banknote minting controller (survives tab switches & reloads)
  const [autoMintState, setAutoMintState] = useState<{
    running: boolean;
    denomination: BanknoteDenomination | null;
    speedId: AutoMintSpeedId;
    done: number;
    target: number;
    error: string;
    lastBatchCodes: string[];
    lastCompletedCode: string | null;
  }>({
    running: false,
    denomination: null,
    speedId: 'normal',
    done: 0,
    target: 0,
    error: '',
    lastBatchCodes: [],
    lastCompletedCode: null,
  });
  const autoMintJobRef = useRef<AutoMintJob | null>(null);
  const autoMintLoopActiveRef = useRef(false);
  const autoMintStopRef = useRef(false);
  const autoMintTimerRef = useRef<number | null>(null);
  const resumedAutoMintKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      autoMintStopRef.current = true;
      autoMintLoopActiveRef.current = false;
      if (autoMintTimerRef.current !== null) {
        window.clearTimeout(autoMintTimerRef.current);
        autoMintTimerRef.current = null;
      }
    };
  }, []);

  // Account onboarding helper state is handled inside OnboardingProfileGate

  // High-demand / quota-exceeded fallback state & sealed account receipts
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [pendingVaultCount, setPendingVaultCount] = useState(0);
  const [vaultTampered, setVaultTampered] = useState(false);
  const [syncingVault, setSyncingVault] = useState(false);

  useEffect(() => subscribeQuotaExceeded(setQuotaExceeded), []);

  const refreshVaultState = useCallback(async (uid: string | undefined) => {
    if (!uid) {
      setPendingVaultCount(0);
      setVaultTampered(false);
      return;
    }
    const vault = await loadQuotaVault(uid);
    setPendingVaultCount(vault.receipts.length);
    setVaultTampered(vault.tampered);
  }, []);

  useEffect(() => {
    if (!user) {
      setPendingVaultCount(0);
      setVaultTampered(false);
      return;
    }
    void refreshVaultState(user.uid);
    return subscribeQuotaVaultChanged(() => {
      void refreshVaultState(user.uid);
    });
  }, [refreshVaultState, user]);

  const notify = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    setNotice({ text, tone });
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
    }
    noticeTimer.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimer.current = null;
    }, 4500);
  }, []);

  const reportListenerError = useCallback(
    (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        notify(sanitizeUiError(wrapped), 'err');
      }
    },
    [notify],
  );

  const toggleBalances = useCallback(() => {
    setShowBalances((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PREF_SHOW_BALANCES, next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleChangeAutoLock = useCallback((minutes: number) => {
    setAutoLockMinutes(minutes);
    try {
      localStorage.setItem(PREF_AUTOLOCK_MIN, String(minutes));
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handleChangeThreshold = useCallback((cents: number) => {
    setConfirmThresholdCents(cents);
    try {
      localStorage.setItem(PREF_CONFIRM_CENTS, String(cents));
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const clearSessionData = useCallback(() => {
    setMyAccount(null);
    setStoreItems([]);
    setOrders([]);
    setSellerOrders([]);
    setLedger([]);
    setStudents([]);
    setCardConfigs({});
    setRecentBanknotes([]);
    setOlderBanknotes([]);
    setTotalBanknotesCount(0);
    setHasMoreBanknotes(false);
    setPaceDialogOpen(false);
    setPaceProfile(createEmptyPaceProfile());
    recentCursorRef.current = null;
    olderCursorRef.current = null;
  }, []);

  const lockSession = useCallback(() => {
    setLocked(true);
    setAdminUnlocked(false);
    setAdminKeyConfig(null);
    setAuthError('');
    clearSessionData();
  }, [clearSessionData]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setLocked(false);
      setAdminUnlocked(false);
      setAdminKeyConfig(null);
      setAuthError('');
      setAuthReady(true);
      if (!nextUser) {
        setIsAdmin(false);
        clearSessionData();
        setTab('account');
      }
    });
    return unsub;
  }, [clearSessionData]);

  // Admin role detection (bootstrapped verified email OR /admins/{uid} doc)
  useEffect(() => {
    if (!authReady || !user) {
      setIsAdmin(false);
      return;
    }
    const bootstrapped = Boolean(
      user.emailVerified && isAdminEmail(user.email),
    );
    if (bootstrapped) {
      setIsAdmin(true);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (!cancelled) setIsAdmin(snap.exists());
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Ensure non-admin never stays on admin tab
  useEffect(() => {
    if (!isAdmin && tab === 'admin') {
      setTab('account');
    }
  }, [isAdmin, tab]);

  // Auto-lock inactivity monitor
  useEffect(() => {
    if (!user || locked || autoLockMinutes <= 0) return;
    let timer = window.setTimeout(lockSession, autoLockMinutes * 60 * 1000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lockSession, autoLockMinutes * 60 * 1000);
    };
    const events = ['mousemove', 'keydown', 'pointerdown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [autoLockMinutes, lockSession, locked, user]);

  // Live subscription: my account (hydrated instantly from local offline snapshot)
  useEffect(() => {
    if (!authReady || !user || locked) return;
    const cached = loadOfflineUserSnapshot(user.uid);
    if (cached?.account) {
      setMyAccount(cached.account);
      setMyAccountLoading(false);
    } else {
      setMyAccountLoading(true);
    }
    const path = `empireAccounts/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'empireAccounts', user.uid),
      (snap) => {
        if (snap.exists()) {
          const nextAccount = toAccount(snap.id, snap.data());
          setMyAccount(nextAccount);
          saveOfflineAccount(user.uid, nextAccount);
        } else if (!snap.metadata.fromCache || !cached?.account) {
          setMyAccount(null);
        }
        setMyAccountLoading(false);
      },
      (err) => {
        setMyAccountLoading(false);
        reportListenerError(err, OperationType.GET, path);
      },
    );
    return unsub;
  }, [authReady, locked, reportListenerError, user]);

  // Keep anti-abuse engine exempt for Admin testing
  useEffect(() => {
    setAntiAbuseAdminBypass(isAdmin);
    return () => setAntiAbuseAdminBypass(false);
  }, [isAdmin]);

  // Global interface mode controlled by Admin Console (bank_v3 default vs bios_classic)
  useEffect(() => {
    applyUiModeToDocument(getCachedUiMode());
    const unsub = subscribeGlobalUiMode((mode) => {
      setUiMode(mode);
    });
    return unsub;
  }, []);

  const handleChangeUiMode = useCallback(
    async (nextMode: UiMode) => {
      if (!user || !isAdmin) return;
      try {
        await setGlobalUiMode(nextMode, user.uid);
        setUiMode(nextMode);
        notify(
          nextMode === 'bank_v3'
            ? 'Interfaz cambiada a App de banco (v3.0.0) para todos los usuarios.'
            : 'Interfaz cambiada a BIOS clásica (antigua) para todos los usuarios.',
        );
      } catch (err) {
        notify(sanitizeUiError(err), 'err');
      }
    },
    [isAdmin, notify, user],
  );

  // Monitor rapid clicks, frantic tab switches, and server burst lockouts
  useEffect(() => {
    if (!authReady) return;
    const shieldUid = user?.uid ?? 'guest';
    setBotShieldState(loadBotShieldState(shieldUid));

    let lastAdminToastAt = 0;
    const handleViolation = (result: ReturnType<typeof registerShieldViolation>) => {
      if (result.mode === 'admin_exempt') {
        const now = Date.now();
        if (now - lastAdminToastAt >= 30_000) {
          lastAdminToastAt = now;
          notify(
            `Prueba Admin detectada: ${BOT_REASON_LABELS[result.reason]} (sin bloqueo aplicado a Admin).`,
          );
        }
        return;
      }
      setBotShieldState(result.state);
    };

    const detach = attachBotBehaviorMonitor({
      uid: shieldUid,
      isAdmin,
      onViolation: handleViolation,
    });

    const onServerLockout = () => {
      const res = registerShieldViolation(shieldUid, 'server_burst', isAdmin);
      handleViolation(res);
    };

    window.addEventListener(LOCKOUT_EVENT_NAME, onServerLockout);
    return () => {
      detach();
      window.removeEventListener(LOCKOUT_EVENT_NAME, onServerLockout);
    };
  }, [authReady, isAdmin, notify, user?.uid]);

  // Detect frantic in-app tab switching (button clicks or F1-F7 hotkeys)
  const prevTabRef = useRef(tab);
  useEffect(() => {
    if (prevTabRef.current !== tab) {
      prevTabRef.current = tab;
      recordInAppTabSwitch();
    }
  }, [tab]);

  // Passive, local-only interaction pace tracker (pausable & deletable in Security)
  useEffect(() => {
    if (!authReady || !user || locked) return;
    const loaded = loadPaceProfile(user.uid);
    setPaceProfile(loaded);
    const detach = attachInteractionPaceTracker(user.uid, (next) => {
      setPaceProfile(next);
    });
    return detach;
  }, [authReady, locked, user]);

  // The optional safety pace questionnaire is no longer popped up automatically;
  // users can open it anytime from Seguridad.

  // Live subscription: store items (hydrated from local offline snapshot)
  useEffect(() => {
    if (!authReady || !user || locked) return;
    const cached = loadOfflineUserSnapshot(user.uid);
    if (cached && cached.storeItems.length > 0) {
      setStoreItems(cached.storeItems);
      setStoreLoading(false);
    } else {
      setStoreLoading(true);
    }
    const unsub = onSnapshot(
      query(collection(db, 'storeItems'), limit(100)),
      (snap) => {
        const list: StoreItem[] = snap.docs.map((d) => {
          const data = d.data();
          const rawSource = String(data.imageSource ?? 'none');
          const imageSource =
            rawSource === 'camera' ||
            rawSource === 'upload' ||
            rawSource === 'url'
              ? rawSource
              : 'none';
          const rawVerStatus = String(data.imageVerificationStatus ?? 'review');
          const imageVerificationStatus =
            rawVerStatus === 'verified' || rawVerStatus === 'rejected'
              ? rawVerStatus
              : 'review';
          return {
            id: d.id,
            title: String(data.title ?? ''),
            description: String(data.description ?? ''),
            category: String(data.category ?? 'General'),
            priceCents: Number(data.priceCents ?? 0),
            stock: Number(data.stock ?? 0),
            available: data.available === true,
            lastOrderId: String(data.lastOrderId ?? ''),
            sellerId: data.sellerId ? String(data.sellerId) : undefined,
            sellerName: data.sellerName ? String(data.sellerName) : undefined,
            sellerAccountCode: data.sellerAccountCode
              ? String(data.sellerAccountCode)
              : undefined,
            imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
            imageDataUrl: data.imageDataUrl
              ? String(data.imageDataUrl)
              : undefined,
            imageSource,
            imageVerified: data.imageVerified === true,
            imageVerificationStatus,
            imageVerificationNote: data.imageVerificationNote
              ? String(data.imageVerificationNote)
              : undefined,
            imageSha256: data.imageSha256 ? String(data.imageSha256) : undefined,
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        list.sort((a, b) => a.title.localeCompare(b.title, 'es'));
        if (list.length > 0 || !snap.metadata.fromCache) {
          setStoreItems(list);
          saveOfflineStoreItems(user.uid, list);
        }
        setStoreLoading(false);
      },
      (err) => {
        setStoreLoading(false);
        reportListenerError(err, OperationType.LIST, 'storeItems');
      },
    );
    return unsub;
  }, [authReady, locked, reportListenerError, user]);

  // Live subscriptions: orders & ledger (hydrated from local offline snapshot)
  useEffect(() => {
    if (!authReady || !user || locked) return;
    const cached = loadOfflineUserSnapshot(user.uid);
    if (cached && (cached.orders.length > 0 || cached.ledger.length > 0)) {
      if (cached.orders.length > 0) setOrders(cached.orders);
      if (cached.ledger.length > 0) setLedger(cached.ledger);
      setHistoryLoading(false);
    } else {
      setHistoryLoading(true);
    }
    const ordersQ = isAdmin
      ? query(collection(db, 'orders'), limit(100))
      : query(
          collection(db, 'orders'),
          where('buyerId', '==', user.uid),
          limit(100),
        );
    const ledgerQ = isAdmin
      ? query(collection(db, 'empireLedger'), limit(100))
      : query(
          collection(db, 'empireLedger'),
          where('participants', 'array-contains', user.uid),
          limit(100),
        );

    let ordersDone = false;
    let ledgerDone = false;
    const markDone = () => {
      if (ordersDone && ledgerDone) setHistoryLoading(false);
    };

    const unsubOrders = onSnapshot(
      ordersQ,
      (snap) => {
        const rows: StoreOrder[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            buyerId: String(data.buyerId ?? ''),
            buyerName: String(data.buyerName ?? ''),
            buyerAccountCode: String(data.buyerAccountCode ?? ''),
            sellerId: data.sellerId ? String(data.sellerId) : undefined,
            sellerName: data.sellerName ? String(data.sellerName) : undefined,
            itemId: String(data.itemId ?? ''),
            itemTitle: String(data.itemTitle ?? ''),
            quantity: Number(data.quantity ?? 1),
            totalCents: Number(data.totalCents ?? 0),
            note: String(data.note ?? ''),
            status: data.status === 'delivered' ? 'delivered' : 'pending',
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        const sorted = sortByCreatedDesc(rows);
        if (sorted.length > 0 || !snap.metadata.fromCache) {
          setOrders(sorted);
          saveOfflineOrders(user.uid, sorted);
        }
        ordersDone = true;
        markDone();
      },
      (err) => {
        ordersDone = true;
        markDone();
        reportListenerError(err, OperationType.LIST, 'orders');
      },
    );

    const sellerOrdersQ = query(
      collection(db, 'orders'),
      where('sellerId', '==', user.uid),
      limit(100),
    );
    const unsubSellerOrders = onSnapshot(
      sellerOrdersQ,
      (snap) => {
        const rows: StoreOrder[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            buyerId: String(data.buyerId ?? ''),
            buyerName: String(data.buyerName ?? ''),
            buyerAccountCode: String(data.buyerAccountCode ?? ''),
            sellerId: data.sellerId ? String(data.sellerId) : undefined,
            sellerName: data.sellerName ? String(data.sellerName) : undefined,
            itemId: String(data.itemId ?? ''),
            itemTitle: String(data.itemTitle ?? ''),
            quantity: Number(data.quantity ?? 1),
            totalCents: Number(data.totalCents ?? 0),
            note: String(data.note ?? ''),
            status: data.status === 'delivered' ? 'delivered' : 'pending',
            createdAt: (data.createdAt as Timestamp | null) ?? null,
            updatedAt: (data.updatedAt as Timestamp | null) ?? null,
          };
        });
        setSellerOrders(sortByCreatedDesc(rows));
      },
      () => {
        // Ignore transient seller orders read errors
      },
    );

    const unsubLedger = onSnapshot(
      ledgerQ,
      (snap) => {
        const rows: EmpireLedgerEntry[] = snap.docs.map((d) => {
          const data = d.data();
          const kind = data.kind;
          const validKind =
            kind === 'mint' ||
            kind === 'debit' ||
            kind === 'payment' ||
            kind === 'card_payment' ||
            kind === 'purchase' ||
            kind === 'redeem'
              ? kind
              : 'payment';
          return {
            id: d.id,
            kind: validKind,
            fromUserId: String(data.fromUserId ?? ''),
            fromLabel: String(data.fromLabel ?? ''),
            toUserId: String(data.toUserId ?? ''),
            toLabel: String(data.toLabel ?? ''),
            participants: Array.isArray(data.participants)
              ? data.participants.map(String)
              : [],
            amountCents: Number(data.amountCents ?? 0),
            concept: String(data.concept ?? ''),
            createdAt: (data.createdAt as Timestamp | null) ?? null,
          };
        });
        const sorted = sortByCreatedDesc(rows);
        if (sorted.length > 0 || !snap.metadata.fromCache) {
          setLedger(sorted);
          saveOfflineLedger(user.uid, sorted);
        }
        ledgerDone = true;
        markDone();
      },
      (err) => {
        ledgerDone = true;
        markDone();
        reportListenerError(err, OperationType.LIST, 'empireLedger');
      },
    );

    return () => {
      unsubOrders();
      unsubSellerOrders();
      unsubLedger();
    };
  }, [authReady, isAdmin, locked, reportListenerError, user]);

  const refreshBanknotesCount = useCallback(() => {
    if (!authReady || !user || locked || !isAdmin || !adminUnlocked) return;
    getCountFromServer(collection(db, 'banknotes'))
      .then((snap) => {
        setTotalBanknotesCount(snap.data().count);
      })
      .catch(() => {
        // Keep current count fallback
      });
  }, [adminUnlocked, authReady, isAdmin, locked, user]);

  const refreshBanknotesCountRef = useRef(refreshBanknotesCount);
  useEffect(() => {
    refreshBanknotesCountRef.current = refreshBanknotesCount;
  }, [refreshBanknotesCount]);

  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);

  const runAutoMintLoop = useCallback((initialJob: AutoMintJob) => {
    if (autoMintLoopActiveRef.current) return;
    autoMintLoopActiveRef.current = true;
    autoMintStopRef.current = false;
    autoMintJobRef.current = { ...initialJob, running: true, error: '' };
    saveAutoMintJob(autoMintJobRef.current);

    setAutoMintState({
      running: true,
      denomination: initialJob.denomination,
      speedId: initialJob.speedId,
      done: initialJob.done,
      target: initialJob.target,
      error: '',
      lastBatchCodes: [...initialJob.lastBatchCodes],
      lastCompletedCode: initialJob.lastBatchCodes[0] ?? null,
    });

    const speed = getAutoMintSpeed(initialJob.speedId);

    const step = async () => {
      const job = autoMintJobRef.current;
      if (!job || autoMintStopRef.current || !mountedRef.current) {
        autoMintLoopActiveRef.current = false;
        return;
      }

      const remaining = job.target - job.done;
      if (remaining <= 0) {
        autoMintLoopActiveRef.current = false;
        autoMintJobRef.current = null;
        clearAutoMintJob();
        if (mountedRef.current) {
          setAutoMintState((prev) => ({ ...prev, running: false }));
          refreshBanknotesCountRef.current();
          notifyRef.current(
            `Emisión automática completada: ${job.done} billete(s) de ${formatEdolarLabel(
              job.denomination,
            )} (${formatEmpire(job.done * job.denomination * 100)}).`,
          );
        }
        return;
      }

      const chunk = Math.min(speed.batchSize, remaining);
      try {
        const excludeSet = new Set<string>(job.lastBatchCodes);
        banknoteCodesRef.current.forEach((c) => excludeSet.add(c));

        const codes = await adminMintBanknotesBatch(
          job.adminUid,
          job.denomination,
          chunk,
          job.note,
          excludeSet,
        );
        if (!mountedRef.current) {
          autoMintLoopActiveRef.current = false;
          return;
        }

        const latestJob = autoMintJobRef.current;
        if (!latestJob) {
          autoMintLoopActiveRef.current = false;
          return;
        }

        const nextDone = latestJob.done + codes.length;
        const nextCodes = [...latestJob.lastBatchCodes, ...codes].slice(-200);
        const updatedJob: AutoMintJob = {
          ...latestJob,
          done: nextDone,
          lastBatchCodes: nextCodes,
          error: '',
        };
        autoMintJobRef.current = updatedJob;

        if (nextDone >= updatedJob.target) {
          autoMintLoopActiveRef.current = false;
          autoMintJobRef.current = null;
          clearAutoMintJob();
          setAutoMintState({
            running: false,
            denomination: updatedJob.denomination,
            speedId: updatedJob.speedId,
            done: nextDone,
            target: updatedJob.target,
            error: '',
            lastBatchCodes: nextCodes,
            lastCompletedCode: codes[0] ?? null,
          });
          refreshBanknotesCountRef.current();
          notifyRef.current(
            `Emisión automática completada: ${nextDone} billete(s) de ${formatEdolarLabel(
              updatedJob.denomination,
            )} (${formatEmpire(nextDone * updatedJob.denomination * 100)}).`,
          );
          return;
        }

        if (autoMintStopRef.current) {
          autoMintLoopActiveRef.current = false;
          autoMintJobRef.current = null;
          clearAutoMintJob();
          setAutoMintState({
            running: false,
            denomination: updatedJob.denomination,
            speedId: updatedJob.speedId,
            done: nextDone,
            target: updatedJob.target,
            error: '',
            lastBatchCodes: nextCodes,
            lastCompletedCode: codes[0] ?? null,
          });
          refreshBanknotesCountRef.current();
          notifyRef.current(
            `Emisión automática detenida: ${nextDone} billete(s) guardados.`,
          );
          return;
        }

        saveAutoMintJob(updatedJob);
        setAutoMintState({
          running: true,
          denomination: updatedJob.denomination,
          speedId: updatedJob.speedId,
          done: nextDone,
          target: updatedJob.target,
          error: '',
          lastBatchCodes: nextCodes,
          lastCompletedCode: codes[0] ?? null,
        });

        autoMintTimerRef.current = window.setTimeout(() => {
          autoMintTimerRef.current = null;
          void step();
        }, speed.intervalMs);
      } catch (err) {
        autoMintLoopActiveRef.current = false;
        const msg = sanitizeUiError(err);
        const failedJob = autoMintJobRef.current;
        if (isQuotaExceededError(err) && failedJob) {
          // Preserve progress in localStorage so auto-mint resumes once servers recover
          saveAutoMintJob({ ...failedJob, running: true, error: '' });
          if (mountedRef.current) {
            setAutoMintState((prev) => ({
              ...prev,
              running: false,
              error: `${HIGH_DEMAND_MESSAGE} Progreso guardado (${failedJob.done}/${failedJob.target}) para reanudar automáticamente.`,
            }));
            notifyRef.current(HIGH_DEMAND_MESSAGE, 'err');
          }
          return;
        }
        autoMintJobRef.current = null;
        clearAutoMintJob();
        if (mountedRef.current) {
          setAutoMintState((prev) => ({
            ...prev,
            running: false,
            error: msg,
          }));
          if (failedJob && failedJob.done > 0) {
            refreshBanknotesCountRef.current();
          }
          notifyRef.current(`Emisión automática interrumpida: ${msg}`, 'err');
        }
      }
    };

    void step();
  }, []);

  const startAutoMint = useCallback(
    (params: {
      denomination: BanknoteDenomination;
      note: string;
      speedId: AutoMintSpeedId;
      target: number;
    }) => {
      if (!user || !isAdmin || locked) return;
      if (autoMintLoopActiveRef.current) return;
      const target = Math.floor(params.target);
      if (!Number.isSafeInteger(target) || target < 1) return;

      const job: AutoMintJob = {
        adminUid: user.uid,
        denomination: params.denomination,
        note: params.note.trim().slice(0, 80),
        speedId: params.speedId,
        target,
        done: 0,
        running: true,
        lastBatchCodes: [],
        error: '',
        startedAt: Date.now(),
      };
      runAutoMintLoop(job);
    },
    [isAdmin, locked, runAutoMintLoop, user],
  );

  const stopAutoMint = useCallback(() => {
    autoMintStopRef.current = true;
    if (autoMintTimerRef.current !== null) {
      window.clearTimeout(autoMintTimerRef.current);
      autoMintTimerRef.current = null;
    }
    const job = autoMintJobRef.current;
    autoMintJobRef.current = null;
    autoMintLoopActiveRef.current = false;
    clearAutoMintJob();
    setAutoMintState((prev) => ({ ...prev, running: false }));
    if (job && job.done > 0) {
      refreshBanknotesCountRef.current();
      notifyRef.current(
        `Emisión automática detenida: ${job.done} billete(s) guardados.`,
      );
    }
  }, []);

  const clearAutoMintError = useCallback(() => {
    setAutoMintState((prev) => (prev.error ? { ...prev, error: '' } : prev));
  }, []);

  const handleSyncQuotaVault = useCallback(async () => {
    if (!user || locked || syncingVault) return;
    setSyncingVault(true);
    try {
      const vault = await loadQuotaVault(user.uid);
      if (vault.tampered) {
        setVaultTampered(true);
        notifyRef.current(
          'Se detectó una alteración en el registro local pendiente y fue bloqueado por seguridad.',
          'err',
        );
        return;
      }

      let synced = 0;
      let rejected = 0;
      let stillDown = false;

      for (const receipt of vault.receipts) {
        try {
          await redeemBanknoteByCode(user.uid, receipt.code);
          await removePendingRedeemReceipt(user.uid, receipt.code);
          synced += 1;
        } catch (err) {
          if (isQuotaExceededError(err)) {
            stillDown = true;
            break;
          }
          await removePendingRedeemReceipt(user.uid, receipt.code);
          rejected += 1;
        }
      }

      await refreshVaultState(user.uid);

      if (stillDown) {
        notifyRef.current(HIGH_DEMAND_MESSAGE, 'err');
        return;
      }

      clearQuotaExceeded();

      if (isAdmin && !autoMintLoopActiveRef.current) {
        const saved = loadAutoMintJob(user.uid);
        if (saved && saved.running && saved.done < saved.target) {
          runAutoMintLoop(saved);
        }
      }

      if (synced > 0 || rejected > 0) {
        notifyRef.current(
          synced > 0
            ? `Sincronizado: ${synced} código(s) acreditado(s)${
                rejected > 0 ? ` (${rejected} no válido(s) omitido(s))` : ''
              }.`
            : `${rejected} código(s) pendiente(s) ya no eran válidos y se omitieron.`,
          synced > 0 ? 'ok' : 'err',
        );
      } else {
        notifyRef.current('Servidores disponibles y cuenta sincronizada.');
      }
    } finally {
      setSyncingVault(false);
    }
  }, [isAdmin, locked, refreshVaultState, runAutoMintLoop, syncingVault, user]);

  // Automatically resume a persisted auto-mint job after page reload or unlock,
  // and pause timer safely while locked/signed out without deleting progress.
  useEffect(() => {
    if (!authReady || !user || !isAdmin || locked) {
      // Pause active timer cleanly while keeping localStorage job intact so it resumes on return
      if (autoMintTimerRef.current !== null) {
        window.clearTimeout(autoMintTimerRef.current);
        autoMintTimerRef.current = null;
      }
      if (autoMintLoopActiveRef.current) {
        autoMintStopRef.current = true;
        autoMintLoopActiveRef.current = false;
      }
      resumedAutoMintKeyRef.current = null;
      return;
    }

    const sessionKey = `${user.uid}:active`;
    if (resumedAutoMintKeyRef.current === sessionKey) return;
    resumedAutoMintKeyRef.current = sessionKey;

    if (autoMintLoopActiveRef.current) return;
    const saved = loadAutoMintJob(user.uid);
    if (saved && saved.running && saved.done < saved.target) {
      notifyRef.current(
        `Reanudando emisión automática: ${saved.done}/${saved.target} billetes de ${formatEdolarLabel(
          saved.denomination,
        )}.`,
      );
      runAutoMintLoop(saved);
    }
  }, [authReady, isAdmin, locked, runAutoMintLoop, user]);

  const autoMintController = useMemo<AutoMintController>(
    () => ({
      running: autoMintState.running,
      denomination: autoMintState.denomination,
      speedId: autoMintState.speedId,
      done: autoMintState.done,
      target: autoMintState.target,
      error: autoMintState.error,
      lastBatchCodes: autoMintState.lastBatchCodes,
      lastCompletedCode: autoMintState.lastCompletedCode,
      start: startAutoMint,
      stop: stopAutoMint,
      clearError: clearAutoMintError,
    }),
    [autoMintState, clearAutoMintError, startAutoMint, stopAutoMint],
  );

  const handleLoadMoreBanknotes = useCallback(async (): Promise<boolean> => {
    if (!authReady || !user || locked || !isAdmin || !adminUnlocked) return false;
    if (loadingMoreBanknotes) return false;
    const cursor = olderCursorRef.current ?? recentCursorRef.current;
    if (!cursor) return false;

    setLoadingMoreBanknotes(true);
    try {
      const nextQ = query(
        collection(db, 'banknotes'),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        startAfter(cursor),
        limit(BANKNOTE_FETCH_BATCH),
      );
      const snap = await getDocs(nextQ);
      if (snap.docs.length > 0) {
        const fetched = snap.docs.map((d) => toBanknote(d.id, d.data()));
        setOlderBanknotes((prev) => {
          const map = new Map<string, DigitalBanknote>();
          prev.forEach((b) => map.set(b.code, b));
          fetched.forEach((b) => map.set(b.code, b));
          return Array.from(map.values());
        });
        olderCursorRef.current = snap.docs[snap.docs.length - 1];
      }
      setHasMoreBanknotes(snap.docs.length === BANKNOTE_FETCH_BATCH);
      return snap.docs.length > 0;
    } catch (err) {
      reportListenerError(err, OperationType.LIST, 'banknotes');
      return false;
    } finally {
      setLoadingMoreBanknotes(false);
    }
  }, [
    adminUnlocked,
    authReady,
    isAdmin,
    loadingMoreBanknotes,
    locked,
    reportListenerError,
    user,
  ]);

  const handleBanknoteUpdatedLocal = useCallback((updated: DigitalBanknote) => {
    setOlderBanknotes((prev) =>
      prev.some((b) => b.code === updated.code)
        ? prev.map((b) => (b.code === updated.code ? updated : b))
        : prev,
    );
  }, []);

  const handleBanknoteDeletedLocal = useCallback((code: string) => {
    setOlderBanknotes((prev) => prev.filter((b) => b.code !== code));
    setTotalBanknotesCount((prev) => Math.max(0, prev - 1));
  }, []);

  // Live subscription: all student accounts & digital banknotes (admin unlocked only)
  useEffect(() => {
    if (!authReady || !user || locked || !isAdmin || !adminUnlocked) {
      setStudents([]);
      setCardConfigs({});
      setRecentBanknotes([]);
      setOlderBanknotes([]);
      setTotalBanknotesCount(0);
      setHasMoreBanknotes(false);
      recentCursorRef.current = null;
      olderCursorRef.current = null;
      setStudentsLoading(false);
      return;
    }
    setStudentsLoading(true);
    const unsubStudents = onSnapshot(
      query(collection(db, 'empireAccounts'), limit(100)),
      (snap) => {
        const rows = snap.docs.map((d) => toAccount(d.id, d.data()));
        rows.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
        setStudents(rows);
        setStudentsLoading(false);
      },
      (err) => {
        setStudentsLoading(false);
        reportListenerError(err, OperationType.LIST, 'empireAccounts');
      },
    );
    const unsubCardConfigs = onSnapshot(
      query(collection(db, 'cardConfigs'), limit(100)),
      (snap) => {
        const map: Record<string, CardConfig> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          map[d.id] = mapCardConfigData(d.id, String(data.accountCode ?? ''), data);
        });
        setCardConfigs(map);
      },
      (err) => {
        reportListenerError(err, OperationType.LIST, 'cardConfigs');
      },
    );
    const unsubBanknotes = onSnapshot(
      query(
        collection(db, 'banknotes'),
        orderBy('createdAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(BANKNOTE_FETCH_BATCH),
      ),
      (snap) => {
        const rows = snap.docs.map((d) => toBanknote(d.id, d.data()));
        setRecentBanknotes(rows);
        recentCursorRef.current = snap.docs[snap.docs.length - 1] ?? null;
        if (!olderCursorRef.current) {
          setHasMoreBanknotes(snap.docs.length === BANKNOTE_FETCH_BATCH);
        }
        getCountFromServer(collection(db, 'banknotes'))
          .then((countSnap) => setTotalBanknotesCount(countSnap.data().count))
          .catch(() => {
            setTotalBanknotesCount((prev) => Math.max(prev, rows.length));
          });
      },
      (err) => {
        reportListenerError(err, OperationType.LIST, 'banknotes');
      },
    );
    return () => {
      unsubStudents();
      unsubCardConfigs();
      unsubBanknotes();
    };
  }, [adminUnlocked, authReady, isAdmin, locked, reportListenerError, user]);

  // Function-key shortcuts
  useEffect(() => {
    if (!user || locked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        setTab('account');
      } else if (event.key === 'F2') {
        event.preventDefault();
        setTab('store');
      } else if (event.key === 'F3') {
        event.preventDefault();
        setTab('pay');
      } else if (event.key === 'F4') {
        event.preventDefault();
        setTab('movements');
      } else if (event.key === 'F5' && isAdmin) {
        event.preventDefault();
        setTab('admin');
      } else if (event.key === 'F6') {
        event.preventDefault();
        setTab('security');
      } else if (event.key === 'F7') {
        event.preventDefault();
        setTab('yappy');
      } else if (event.key === 'F8') {
        event.preventDefault();
        toggleBalances();
      } else if (event.key === 'F10') {
        event.preventDefault();
        lockSession();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAdmin, lockSession, locked, toggleBalances, user]);

  // Clean timer on unmount
  useEffect(() => {
    return () => {
      if (noticeTimer.current !== null) {
        window.clearTimeout(noticeTimer.current);
      }
    };
  }, []);

  const handleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        sanitizeUiError(
          err,
          'No se pudo iniciar sesión con Google. Intenta de nuevo.',
        ),
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleUnlock = async () => {
    if (!user) return;
    setAuthError('');
    setUnlocking(true);
    try {
      await reauthenticateWithPopup(user, googleProvider);
      setLocked(false);
      notify('Sesión desbloqueada.');
    } catch (err) {
      setAuthError(
        sanitizeUiError(err, 'No se pudo verificar tu sesión de Google.'),
      );
    } finally {
      setUnlocking(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      notify('Sesión cerrada.');
    } catch (err) {
      notify(sanitizeUiError(err), 'err');
    }
  };

  const needsOnboarding =
    !myAccountLoading &&
    Boolean(
      user &&
        !locked &&
        (!myAccount ||
          myAccount.privacyAccepted !== true ||
          !myAccount.age ||
          !myAccount.gender),
    );

  const yappySyncingRef = useRef(false);

  const syncYappyQueueNow = useCallback(async () => {
    if (!user || !myAccount || yappySyncingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    yappySyncingRef.current = true;
    try {
      let queue = await loadYappyQueue(user.uid);
      const pendingList = queue.filter((item) => item.status === 'pending');
      if (pendingList.length === 0) return;

      let sentCount = 0;
      for (const item of pendingList) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        queue = queue.map((q) =>
          q.id === item.id ? { ...q, status: 'syncing' as const, error: undefined } : q,
        );
        await saveYappyQueue(user.uid, queue);

        try {
          const recipient = await lookupDirectoryByCode(item.recipientCode);
          if (!recipient) {
            queue = queue.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'failed' as const,
                    error: `La cuenta ${item.recipientCode} no existe.`,
                  }
                : q,
            );
            await saveYappyQueue(user.uid, queue);
            continue;
          }
          const txId = await payStudentByCode(
            user.uid,
            recipient,
            item.amountCents,
            item.concept || 'Pago rápido Yappy',
          );
          queue = queue.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'sent' as const,
                  recipientUid: recipient.ownerId,
                  recipientName: recipient.displayName,
                  txId,
                  error: undefined,
                }
              : q,
          );
          await saveYappyQueue(user.uid, queue);
          sentCount += 1;
        } catch (err) {
          const raw = err instanceof Error ? err.message : String(err ?? '');
          const isNetErr =
            /offline|unavailable|network|fetch/i.test(raw) ||
            (typeof navigator !== 'undefined' && !navigator.onLine);
          queue = queue.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: isNetErr ? ('pending' as const) : ('failed' as const),
                  error: isNetErr
                    ? undefined
                    : sanitizeUiError(err, 'No se pudo enviar el Yappy.'),
                }
              : q,
          );
          await saveYappyQueue(user.uid, queue);
          if (isNetErr) break;
        }
      }

      if (sentCount > 0) {
        notify(
          sentCount === 1
            ? '1 pago Yappy pendiente fue sincronizado correctamente.'
            : `${sentCount} pagos Yappy pendientes fueron sincronizados.`,
        );
      }
    } finally {
      yappySyncingRef.current = false;
    }
  }, [myAccount, notify, user]);

  useEffect(() => {
    if (!authReady || !user || !myAccount || locked) return;
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void syncYappyQueueNow();
    }
    const handleOnline = () => {
      void syncYappyQueueNow();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [authReady, locked, myAccount, syncYappyQueueNow, user]);

  const navItems = useMemo(() => {
    const base: { id: AppTab; keyLabel: string; label: string }[] = [
      { id: 'account', keyLabel: 'F1', label: 'Mi Cuenta' },
      { id: 'store', keyLabel: 'F2', label: 'Tienda' },
      { id: 'pay', keyLabel: 'F3', label: 'Pagar' },
      { id: 'yappy', keyLabel: 'F7', label: 'Yappy' },
      { id: 'movements', keyLabel: 'F4', label: 'Movimientos' },
    ];
    if (isAdmin) {
      base.push({ id: 'admin', keyLabel: 'F5', label: 'Admin' });
    }
    base.push({ id: 'security', keyLabel: 'F6', label: 'Seguridad' });
    return base;
  }, [isAdmin]);

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending').length,
    [orders],
  );

  const renderOpenAccountCard = () =>
    user ? (
      <OnboardingProfileGate
        user={user}
        existingAccount={myAccount}
        onCompleted={() => {
          notify('Perfil y Políticas de Privacidad aceptados. ¡Bienvenido a Imperial Bank!');
          setTab('account');
        }}
        onSignOut={() => void handleSignOut()}
      />
    ) : null;

  const renderStatusBanners = () => (
    <>
      {isAdmin &&
        autoMintState.running &&
        autoMintState.denomination !== null &&
        tab !== 'admin' && (
          <div
            role="status"
            aria-live="polite"
            className="bios-frame-single border-[var(--bios-accent)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="flex-1 min-w-[200px] space-y-1">
              <div className="flex items-center justify-between gap-2 tabular-nums">
                <span className="font-semibold text-[var(--bios-accent)]">
                  Emisión automática activa ·{' '}
                  {formatEdolarLabel(autoMintState.denomination)}
                </span>
                <span className="text-[var(--bios-positive)] font-bold">
                  {autoMintState.done} / {autoMintState.target}
                </span>
              </div>
              <progress
                value={autoMintState.done}
                max={Math.max(1, autoMintState.target)}
                className="w-full h-2 accent-[var(--bios-accent)]"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTab('admin')}
                className="bios-btn-ghost px-2.5 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Ver en Admin
              </button>
              <button
                type="button"
                onClick={stopAutoMint}
                className="bios-btn-danger px-2.5 py-1.5 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3 h-3 shrink-0" />
                Parar
              </button>
            </div>
          </div>
        )}

      {(quotaExceeded || pendingVaultCount > 0 || vaultTampered) && (
        <div
          role="alert"
          className="border-2 border-[var(--bios-accent)] bg-[var(--bios-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs rounded-[var(--bank-card-radius)]"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-bold text-[var(--bios-accent)]">
              {HIGH_DEMAND_MESSAGE}
            </p>
            <p className="text-[var(--bios-muted)] leading-relaxed">
              {vaultTampered
                ? 'Se detectó una alteración en el registro local sellado y fue bloqueado.'
                : pendingVaultCount > 0
                  ? `Tienes ${pendingVaultCount} código(s) guardado(s) en un registro local sellado e inmodificable de tu cuenta; se acreditarán automáticamente al volver el servicio.`
                  : 'Las operaciones de canje se guardan en un registro local sellado e inmodificable de tu cuenta hasta que vuelvan los servidores.'}
            </p>
          </div>
          <button
            type="button"
            disabled={syncingVault}
            onClick={() => {
              void handleSyncQuotaVault();
            }}
            className="bios-btn px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {syncingVault ? 'Sincronizando...' : 'Reintentar sincronización'}
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`px-4 py-2.5 text-xs sm:text-sm border rounded-[var(--bank-card-radius)] ${
            notice.tone === 'err'
              ? 'border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)]'
              : 'border-[var(--bios-positive)] bg-[var(--bios-positive-bg)] text-[var(--bios-positive)]'
          }`}
        >
          {notice.text}
        </div>
      )}
    </>
  );

  const renderActiveView = () => {
    if (!user) return null;
    if (needsOnboarding) return renderOpenAccountCard();
    return (
      <>
        {tab === 'account' &&
          (myAccountLoading ? (
            <div className="bios-frame-single p-8 flex flex-col items-center justify-center gap-3 text-sm text-[var(--bios-muted)]">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--bios-accent)]" />
              <span>Cargando tu cuenta Imperial...</span>
            </div>
          ) : myAccount ? (
            <MyAccountView
              account={myAccount}
              ledger={ledger}
              showBalances={showBalances}
              isAdmin={isAdmin}
              onGoStore={() => setTab('store')}
              onGoPay={() => setTab('pay')}
              onGoMovements={() => setTab('movements')}
              onNotify={notify}
            />
          ) : (
            renderOpenAccountCard()
          ))}

        {tab === 'store' && (
          <StoreView
            account={myAccount}
            items={storeItems}
            orders={
              isAdmin ? orders.filter((o) => o.buyerId === user.uid) : orders
            }
            sellerOrders={sellerOrders}
            loading={storeLoading}
            showBalances={showBalances}
            isAdmin={isAdmin}
            onGoAdmin={() => setTab('admin')}
            onGoOpenAccount={() => setTab('account')}
            onNotify={notify}
          />
        )}

        {tab === 'pay' &&
          (myAccountLoading ? (
            <div className="bios-frame-single p-8 flex flex-col items-center justify-center gap-3 text-sm text-[var(--bios-muted)]">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--bios-accent)]" />
              <span>Cargando cuenta...</span>
            </div>
          ) : myAccount ? (
            <PayStudentView
              account={myAccount}
              showBalances={showBalances}
              confirmThresholdCents={confirmThresholdCents}
              onGoMovements={() => setTab('movements')}
              onNotify={notify}
            />
          ) : (
            renderOpenAccountCard()
          ))}

        {tab === 'yappy' &&
          (myAccountLoading ? (
            <div className="bios-frame-single p-8 flex flex-col items-center justify-center gap-3 text-sm text-[var(--bios-muted)]">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--bios-accent)]" />
              <span>Cargando Imperial Yappy...</span>
            </div>
          ) : myAccount ? (
            <YappyView
              account={myAccount}
              showBalances={showBalances}
              onSyncQueueNow={syncYappyQueueNow}
              onGoMovements={() => setTab('movements')}
              onNotify={notify}
            />
          ) : (
            renderOpenAccountCard()
          ))}

        {tab === 'movements' && (
          <MovementsView
            currentUserId={user.uid}
            ledger={ledger}
            orders={orders}
            loading={historyLoading}
            showBalances={showBalances}
            isAdmin={isAdmin}
          />
        )}

        {tab === 'admin' &&
          isAdmin &&
          (adminUnlocked ? (
            <AdminView
              adminUid={user.uid}
              keyConfig={adminKeyConfig}
              onKeyConfigChange={setAdminKeyConfig}
              students={students}
              cardConfigs={cardConfigs}
              items={storeItems}
              orders={orders}
              banknotes={banknotes}
              totalBanknotesCount={totalBanknotesCount}
              hasMoreBanknotes={hasMoreBanknotes}
              loadingMoreBanknotes={loadingMoreBanknotes}
              onLoadMoreBanknotes={handleLoadMoreBanknotes}
              onRefreshBanknotesCount={refreshBanknotesCount}
              onBanknoteUpdatedLocal={handleBanknoteUpdatedLocal}
              onBanknoteDeletedLocal={handleBanknoteDeletedLocal}
              autoMint={autoMintController}
              loading={studentsLoading || storeLoading || historyLoading}
              showBalances={showBalances}
              onLockAdmin={() => {
                setAdminUnlocked(false);
                setAdminKeyConfig(null);
                setStudents([]);
                setCardConfigs({});
                setRecentBanknotes([]);
                setOlderBanknotes([]);
                setTotalBanknotesCount(0);
                setHasMoreBanknotes(false);
                recentCursorRef.current = null;
                olderCursorRef.current = null;
                notify('Panel de Dirección bloqueado.');
              }}
              onNotify={notify}
              uiMode={uiMode}
              onChangeUiMode={handleChangeUiMode}
            />
          ) : (
            <AdminKeyGate
              adminUid={user.uid}
              adminEmail={user.email ?? ''}
              onUnlocked={(cfg) => {
                setAdminKeyConfig(cfg);
                setAdminUnlocked(true);
              }}
              onNotify={notify}
            />
          ))}

        {tab === 'security' && (
          <SecurityView
            userEmail={user.email ?? ''}
            emailVerified={user.emailVerified}
            isAdmin={isAdmin}
            account={myAccount}
            showBalances={showBalances}
            onToggleBalances={toggleBalances}
            autoLockMinutes={autoLockMinutes}
            onChangeAutoLockMinutes={handleChangeAutoLock}
            confirmThresholdCents={confirmThresholdCents}
            onChangeConfirmThresholdCents={handleChangeThreshold}
            paceProfile={paceProfile}
            onTogglePaceTracking={() => {
              if (!user) return;
              const next = {
                ...paceProfile,
                enabled: !paceProfile.enabled,
              };
              savePaceProfile(user.uid, next);
              setPaceProfile(next);
              notify(
                next.enabled
                  ? 'Medición local de ritmo reanudada.'
                  : 'Medición local de ritmo pausada.',
              );
            }}
            onResetPaceProfile={() => {
              if (!user) return;
              const cleared = resetPaceProfile(user.uid);
              setPaceProfile(cleared);
              notify('Datos locales de ritmo y lectura borrados.');
            }}
            onOpenPaceQuestionnaire={() => setPaceDialogOpen(true)}
            botShieldState={botShieldState}
            onAdminSimulateShield={(mode, reason) => {
              if (!isAdmin) return;
              setAdminShieldPreview({
                mode,
                reason,
                lockUntil:
                  mode === 'temp_lock'
                    ? Date.now() + TEMP_LOCK_DURATION_MS
                    : 0,
              });
            }}
            onResetBotShield={() => {
              const shieldUid = user?.uid ?? 'guest';
              const clean = resetBotShieldState(shieldUid);
              setBotShieldState(clean);
              setAdminShieldPreview(null);
              notify('Estado local del escudo anti-bots reiniciado.');
            }}
            onLockNow={lockSession}
          />
        )}
      </>
    );
  };

  const renderGlobalOverlays = () => (
    <>
      <SafetyPaceQuestionnaireDialog
        open={paceDialogOpen}
        profile={paceProfile}
        onClose={(dismissed) => {
          setPaceDialogOpen(false);
          if (user && dismissed && !paceProfile.reviewNoticeDismissed) {
            const next = { ...paceProfile, reviewNoticeDismissed: true };
            savePaceProfile(user.uid, next);
            setPaceProfile(next);
          }
        }}
        onSubmit={(updates) => {
          if (!user) return;
          const next: InteractionPaceProfile = {
            ...paceProfile,
            declaredAgeRange: updates.declaredAgeRange,
            deviceType: updates.deviceType,
            readingComfort: updates.readingComfort,
            extraConfirmations: updates.extraConfirmations,
            lastReadingSeconds: updates.readingSeconds,
            totalReadingSeconds:
              paceProfile.totalReadingSeconds + updates.readingSeconds,
            questionnaireCompletedAt: new Date().toISOString(),
            reviewNoticeDismissed: true,
          };
          savePaceProfile(user.uid, next);
          setPaceProfile(next);
          if (
            updates.extraConfirmations ||
            updates.declaredAgeRange === 'menor_13' ||
            updates.declaredAgeRange === '13_a_17'
          ) {
            handleChangeThreshold(1);
          }
          setPaceDialogOpen(false);
          notify(
            `Preferencias guardadas (${updates.readingSeconds} s de lectura).`,
          );
        }}
      />
      {!isAdmin &&
        (botShieldState.permanentlyBlocked ||
          botShieldState.tempLockUntil > Date.now()) && (
          <BotShieldLockScreen
            mode={
              botShieldState.permanentlyBlocked
                ? 'permanent_block'
                : 'temp_lock'
            }
            reason={botShieldState.lastReason}
            lockUntil={botShieldState.tempLockUntil}
            onTempLockExpired={() => {
              const shieldUid = user?.uid ?? 'guest';
              const next: BotShieldState = {
                ...botShieldState,
                tempLockUntil: 0,
              };
              saveBotShieldState(shieldUid, next);
              setBotShieldState(next);
              notify(
                'Pausa de 5 minutos finalizada. Evita repetir la misma conducta para mantener tu acceso.',
              );
            }}
          />
        )}
      {isAdmin && adminShieldPreview && (
        <BotShieldLockScreen
          mode={adminShieldPreview.mode}
          reason={adminShieldPreview.reason}
          lockUntil={adminShieldPreview.lockUntil}
          isAdminPreview
          onTempLockExpired={() => setAdminShieldPreview(null)}
          onExitAdminPreview={() => setAdminShieldPreview(null)}
        />
      )}
      <OfflineIndicator />
    </>
  );

  // =========================================================================
  // NEW INTERACTIVE BANKING INTERFACE (Imperial Bank v3.0.0 — Mobile & PC)
  // =========================================================================
  if (uiMode === 'bank_v3') {
    if (!authReady) {
      return (
        <>
          <BankV3LoadingView label="Verificando sesión segura..." />
          {renderGlobalOverlays()}
        </>
      );
    }

    if (!user) {
      return (
        <>
          <BankV3SignInView
            authError={authError}
            signingIn={signingIn}
            onSignIn={() => void handleSignIn()}
          />
          {renderGlobalOverlays()}
        </>
      );
    }

    if (locked) {
      return (
        <>
          <BankV3LockedView
            userEmail={user.email ?? ''}
            authError={authError}
            unlocking={unlocking}
            onUnlock={() => void handleUnlock()}
            onSignOut={() => void handleSignOut()}
          />
          {renderGlobalOverlays()}
        </>
      );
    }

    return (
      <>
        <BankV3Shell
          navItems={navItems}
          activeTab={tab}
          onSelectTab={setTab}
          userEmail={user.email ?? ''}
          userName={myAccount?.displayName || user.displayName || ''}
          isAdmin={isAdmin}
          showBalances={showBalances}
          onToggleBalances={toggleBalances}
          onLock={lockSession}
          onSignOut={() => void handleSignOut()}
        >
          {tab === 'account' && !needsOnboarding && (
            <BankV3BalanceHero
              account={myAccount}
              isAdmin={isAdmin}
              studentsCount={students.length}
              storeCount={storeItems.length}
              pendingOrdersCount={pendingOrdersCount}
              showBalances={showBalances}
              onToggleBalances={toggleBalances}
              onGoPay={() => setTab('pay')}
              onGoYappy={() => setTab('yappy')}
              onGoStore={() => setTab('store')}
              onGoMovements={() => setTab('movements')}
              onNotify={notify}
            />
          )}

          {renderStatusBanners()}

          <main className="flex-1 min-w-0">{renderActiveView()}</main>

          <div className="pt-2">
            <LegalTrustFooter />
          </div>
        </BankV3Shell>
        {renderGlobalOverlays()}
      </>
    );
  }

  // =========================================================================
  // SAVED CLASSIC RETRO BIOS INTERFACE (data-ui-mode="bios_classic")
  // =========================================================================
  return (
    <div className="min-h-screen relative flex flex-col">
      <div className="bios-scanlines fixed inset-0 z-10" aria-hidden="true" />

      <div className="relative z-20 flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4">
        {/* Permanent Imperial Bank Header Banner — ALWAYS FIRST */}
        <header className="bios-frame-double text-center px-4 py-4 sm:py-5">
          <div className="inline-flex items-center justify-center gap-3 sm:gap-4">
            <span className="w-11 h-11 sm:w-14 sm:h-14 shrink-0 bg-[var(--bios-accent)] border-2 border-[var(--bios-border)] shadow-[3px_3px_0_rgba(0,0,0,0.45)] p-1 flex items-center justify-center">
              <img
                src="/favicon.ico"
                alt="Icono de Imperial Bank"
                className="w-full h-full object-contain mix-blend-multiply [image-rendering:pixelated]"
              />
            </span>
            <h1 className="font-bios-display text-5xl sm:text-6xl leading-none tracking-[0.08em] text-[var(--bios-accent)]">
              Imperial Bank
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--bios-muted)] mt-2">
            Centro de datos bancario estudiantil · Imperial Dollar (Imperial Dollars · I$, sin dinero real)
          </p>
          <PWAInstallButton />
        </header>

        {/* Auth loading */}
        {!authReady ? (
          <main className="bios-frame-single p-8 flex flex-col items-center justify-center gap-3 text-sm text-[var(--bios-muted)]">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--bios-accent)]" />
            <span>Verificando sesión segura...</span>
          </main>
        ) : !user ? (
          /* Signed-out Gate */
          <main className="bios-frame-single max-w-xl w-full mx-auto">
            <div className="bios-bar px-4 py-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Acceso al sistema</h2>
              <ShieldCheck className="w-4 h-4 shrink-0" />
            </div>
            <div className="p-6 space-y-5">
              <p className="text-sm leading-relaxed text-[var(--bios-muted)]">
                Inicia sesión con tu cuenta de Google para usar tus puntos virtuales
                (Imperial Dollars · I$) en la tienda interna o entre compañeros de clase.
              </p>
              <p className="border border-[var(--bios-border-dim)] bg-[var(--bios-bg)] px-3 py-2 text-xs text-[var(--bios-muted)] leading-relaxed">
                <strong className="text-[var(--bios-accent)]">Aviso:</strong> Este
                es un proyecto educativo escolar. No es un banco de dinero americano:
                solo maneja <strong className="text-[var(--bios-fg)]">Imperial Dollars (I$)</strong>{' '}
                que funcionan dentro de su ecosistema.{' '}
                <strong className="text-[var(--bios-fg)]">Nunca</strong> te pediremos
                tu contraseña, tarjetas bancarias reales ni dinero real. El acceso usa
                únicamente Google Sign-In oficial.
              </p>
              {authError && (
                <p
                  role="alert"
                  className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
                >
                  {authError}
                </p>
              )}
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="bios-btn w-full sm:w-auto px-6 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                {signingIn ? 'Conectando...' : 'Entrar con Google'}
              </button>
            </div>
          </main>
        ) : locked ? (
          /* Locked Screen */
          <main className="bios-frame-single max-w-xl w-full mx-auto">
            <div className="bios-bar px-4 py-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Sesión bloqueada</h2>
              <Lock className="w-4 h-4 shrink-0" />
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm leading-relaxed text-[var(--bios-muted)]">
                Tu terminal se bloqueó por seguridad y se pausó el acceso a los
                datos de <strong>{user.email}</strong>.
              </p>
              {authError && (
                <p
                  role="alert"
                  className="border border-[var(--bios-negative)] bg-[var(--bios-danger-bg)] text-[var(--bios-danger-fg)] px-3 py-2 text-xs"
                >
                  {authError}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleUnlock}
                  disabled={unlocking}
                  className="bios-btn px-5 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  {unlocking ? 'Verificando...' : 'Desbloquear con Google'}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="bios-btn-ghost px-4 py-2.5 text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  Cerrar sesión
                </button>
              </div>
            </div>
          </main>
        ) : (
          /* Main Authenticated Hub */
          <>
            {/* Compact Overview Bar */}
            <div className="bios-frame-single grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-5 px-5 py-3.5 border-b md:border-b-0 md:border-r border-[var(--bios-border-dim)]/60">
                <p className="text-xs text-[var(--bios-muted)]">Mi saldo Imperial</p>
                <p className="font-bios-display text-4xl leading-none text-[var(--bios-accent)] tabular-nums mt-1">
                  {myAccount ? (
                    <AnimatedEmpireAmount
                      cents={myAccount.balanceCents}
                      showBalances={showBalances}
                      resetKey={myAccount.ownerId}
                    />
                  ) : isAdmin ? (
                    `${students.length} cuentas`
                  ) : (
                    'Sin cuenta'
                  )}
                </p>
              </div>
              <div className="md:col-span-3 px-5 py-3.5 border-b md:border-b-0 md:border-r border-[var(--bios-border-dim)]/60">
                <p className="text-xs text-[var(--bios-muted)]">
                  {myAccount ? 'Mi código de pago' : 'Artículos en tienda'}
                </p>
                <p className="text-lg font-bold tabular-nums mt-1">
                  {myAccount ? myAccount.accountCode : storeItems.length}
                </p>
              </div>
              <div className="md:col-span-4 px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[var(--bios-muted)]">
                    {isAdmin ? 'Pedidos pendientes' : 'Mis pedidos'}
                  </p>
                  <p className="text-lg font-bold tabular-nums mt-1">
                    {isAdmin ? pendingOrdersCount : orders.length}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={toggleBalances}
                    title={showBalances ? 'Ocultar saldos (F8)' : 'Mostrar saldos (F8)'}
                    aria-label={showBalances ? 'Ocultar saldos' : 'Mostrar saldos'}
                    className="bios-btn-ghost p-2 cursor-pointer"
                  >
                    {showBalances ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={lockSession}
                    title="Bloquear sesión (F10)"
                    aria-label="Bloquear sesión"
                    className="bios-btn-ghost p-2 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title="Cerrar sesión"
                    aria-label="Cerrar sesión"
                    className="bios-btn-ghost p-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Function-Key Navigation */}
            <nav
              aria-label="Menú principal"
              className="bios-bar border border-[var(--bios-border)] flex flex-wrap"
            >
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    tab === item.id
                      ? 'bios-selected'
                      : 'hover:bg-black/15 text-black'
                  }`}
                >
                  [{item.keyLabel}] {item.label}
                </button>
              ))}
            </nav>

            {renderStatusBanners()}

            {/* Active View */}
            <main className="flex-1">{renderActiveView()}</main>

            {/* Footer hotkey strip */}
            <footer className="bios-bar border border-[var(--bios-border)] px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="truncate">
                {user.email} · {isAdmin ? 'Director Admin' : 'Estudiante'}
              </span>
              <span className="whitespace-nowrap">
                {isAdmin ? 'F1–F6 Menú' : 'F1–F4, F6 Menú'} · F8 Ocultar · F10 Bloquear
              </span>
            </footer>
          </>
        )}

        <div className="mt-auto pt-2">
          <LegalTrustFooter />
        </div>
      </div>
      {renderGlobalOverlays()}
    </div>
  );
}
