import { Timestamp } from 'firebase/firestore';
import type {
  EmpireAccount,
  EmpireLedgerEntry,
  StoreItem,
  StoreOrder,
} from '../types';

const OFFLINE_CACHE_PREFIX = 'imperial_offline_data_v1:';
const CACHE_VERSION = 1;

function tsToMs(ts: Timestamp | null | undefined): number | null {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') {
    const ms = ts.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function msToTs(ms: number | null | undefined): Timestamp | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  return Timestamp.fromMillis(ms);
}

interface SerializedAccount {
  id: string;
  ownerId: string;
  displayName: string;
  email: string;
  accountCode: string;
  balanceCents: number;
  lastTxId: string;
  frozen: boolean;
  fullName?: string;
  age?: number;
  gender?: string;
  privacyAccepted?: boolean;
  privacyAcceptedAtMs?: number | null;
  privacyVersion?: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

interface SerializedStoreItem {
  id: string;
  title: string;
  description: string;
  category: string;
  priceCents: number;
  stock: number;
  available: boolean;
  lastOrderId: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

interface SerializedOrder {
  id: string;
  buyerId: string;
  buyerName: string;
  buyerAccountCode: string;
  itemId: string;
  itemTitle: string;
  quantity: number;
  totalCents: number;
  note: string;
  status: 'pending' | 'delivered';
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

interface SerializedLedgerEntry {
  id: string;
  kind: EmpireLedgerEntry['kind'];
  fromUserId: string;
  fromLabel: string;
  toUserId: string;
  toLabel: string;
  participants: string[];
  amountCents: number;
  concept: string;
  createdAtMs: number | null;
}

interface StoredOfflineSnapshot {
  version: number;
  userId: string;
  savedAt: number;
  account: SerializedAccount | null;
  storeItems: SerializedStoreItem[];
  orders: SerializedOrder[];
  ledger: SerializedLedgerEntry[];
}

export interface OfflineUserSnapshot {
  savedAt: number;
  account: EmpireAccount | null;
  storeItems: StoreItem[];
  orders: StoreOrder[];
  ledger: EmpireLedgerEntry[];
}

function cacheKey(userId: string): string {
  return `${OFFLINE_CACHE_PREFIX}${userId}`;
}

function readRawSnapshot(userId: string): StoredOfflineSnapshot | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOfflineSnapshot>;
    if (!parsed || parsed.version !== CACHE_VERSION || parsed.userId !== userId) {
      return null;
    }
    return {
      version: CACHE_VERSION,
      userId,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      account: parsed.account ?? null,
      storeItems: Array.isArray(parsed.storeItems) ? parsed.storeItems : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
    };
  } catch {
    return null;
  }
}

function writeRawSnapshot(snapshot: StoredOfflineSnapshot): void {
  if (typeof window === 'undefined' || !snapshot.userId) return;
  try {
    window.localStorage.setItem(cacheKey(snapshot.userId), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadOfflineUserSnapshot(userId: string): OfflineUserSnapshot | null {
  const raw = readRawSnapshot(userId);
  if (!raw) return null;

  const account: EmpireAccount | null = raw.account
    ? {
        id: raw.account.id,
        ownerId: raw.account.ownerId,
        displayName: raw.account.displayName,
        email: raw.account.email,
        accountCode: raw.account.accountCode,
        balanceCents: raw.account.balanceCents,
        lastTxId: raw.account.lastTxId,
        frozen: raw.account.frozen,
        fullName: raw.account.fullName,
        age: raw.account.age,
        gender: raw.account.gender,
        privacyAccepted: raw.account.privacyAccepted,
        privacyAcceptedAt: msToTs(raw.account.privacyAcceptedAtMs),
        privacyVersion: raw.account.privacyVersion,
        createdAt: msToTs(raw.account.createdAtMs),
        updatedAt: msToTs(raw.account.updatedAtMs),
      }
    : null;

  const storeItems: StoreItem[] = raw.storeItems.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    category: item.category,
    priceCents: item.priceCents,
    stock: item.stock,
    available: item.available,
    lastOrderId: item.lastOrderId,
    createdAt: msToTs(item.createdAtMs),
    updatedAt: msToTs(item.updatedAtMs),
  }));

  const orders: StoreOrder[] = raw.orders.map((order) => ({
    id: order.id,
    buyerId: order.buyerId,
    buyerName: order.buyerName,
    buyerAccountCode: order.buyerAccountCode,
    itemId: order.itemId,
    itemTitle: order.itemTitle,
    quantity: order.quantity,
    totalCents: order.totalCents,
    note: order.note,
    status: order.status === 'delivered' ? 'delivered' : 'pending',
    createdAt: msToTs(order.createdAtMs),
    updatedAt: msToTs(order.updatedAtMs),
  }));

  const ledger: EmpireLedgerEntry[] = raw.ledger.map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    fromUserId: entry.fromUserId,
    fromLabel: entry.fromLabel,
    toUserId: entry.toUserId,
    toLabel: entry.toLabel,
    participants: Array.isArray(entry.participants) ? entry.participants : [],
    amountCents: entry.amountCents,
    concept: entry.concept,
    createdAt: msToTs(entry.createdAtMs),
  }));

  return {
    savedAt: raw.savedAt,
    account,
    storeItems,
    orders,
    ledger,
  };
}

export function saveOfflineAccount(userId: string, account: EmpireAccount): void {
  const existing = readRawSnapshot(userId);
  writeRawSnapshot({
    version: CACHE_VERSION,
    userId,
    savedAt: Date.now(),
    account: {
      id: account.id,
      ownerId: account.ownerId,
      displayName: account.displayName,
      email: account.email,
      accountCode: account.accountCode,
      balanceCents: account.balanceCents,
      lastTxId: account.lastTxId,
      frozen: account.frozen,
      fullName: account.fullName,
      age: account.age,
      gender: account.gender,
      privacyAccepted: account.privacyAccepted,
      privacyAcceptedAtMs: tsToMs(account.privacyAcceptedAt),
      privacyVersion: account.privacyVersion,
      createdAtMs: tsToMs(account.createdAt),
      updatedAtMs: tsToMs(account.updatedAt),
    },
    storeItems: existing?.storeItems ?? [],
    orders: existing?.orders ?? [],
    ledger: existing?.ledger ?? [],
  });
}

export function saveOfflineStoreItems(userId: string, storeItems: StoreItem[]): void {
  const existing = readRawSnapshot(userId);
  writeRawSnapshot({
    version: CACHE_VERSION,
    userId,
    savedAt: Date.now(),
    account: existing?.account ?? null,
    storeItems: storeItems.slice(0, 100).map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      category: item.category,
      priceCents: item.priceCents,
      stock: item.stock,
      available: item.available,
      lastOrderId: item.lastOrderId,
      createdAtMs: tsToMs(item.createdAt),
      updatedAtMs: tsToMs(item.updatedAt),
    })),
    orders: existing?.orders ?? [],
    ledger: existing?.ledger ?? [],
  });
}

export function saveOfflineOrders(userId: string, orders: StoreOrder[]): void {
  const existing = readRawSnapshot(userId);
  writeRawSnapshot({
    version: CACHE_VERSION,
    userId,
    savedAt: Date.now(),
    account: existing?.account ?? null,
    storeItems: existing?.storeItems ?? [],
    orders: orders.slice(0, 100).map((order) => ({
      id: order.id,
      buyerId: order.buyerId,
      buyerName: order.buyerName,
      buyerAccountCode: order.buyerAccountCode,
      itemId: order.itemId,
      itemTitle: order.itemTitle,
      quantity: order.quantity,
      totalCents: order.totalCents,
      note: order.note,
      status: order.status,
      createdAtMs: tsToMs(order.createdAt),
      updatedAtMs: tsToMs(order.updatedAt),
    })),
    ledger: existing?.ledger ?? [],
  });
}

export function saveOfflineLedger(userId: string, ledger: EmpireLedgerEntry[]): void {
  const existing = readRawSnapshot(userId);
  writeRawSnapshot({
    version: CACHE_VERSION,
    userId,
    savedAt: Date.now(),
    account: existing?.account ?? null,
    storeItems: existing?.storeItems ?? [],
    orders: existing?.orders ?? [],
    ledger: ledger.slice(0, 100).map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      fromUserId: entry.fromUserId,
      fromLabel: entry.fromLabel,
      toUserId: entry.toUserId,
      toLabel: entry.toLabel,
      participants: entry.participants,
      amountCents: entry.amountCents,
      concept: entry.concept,
      createdAtMs: tsToMs(entry.createdAt),
    })),
  });
}
