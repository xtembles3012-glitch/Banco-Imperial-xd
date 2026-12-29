import QRCode from 'qrcode';
import {
  CODE_PATTERN,
  LIMITS,
} from './validation';

const QUEUE_STORAGE_PREFIX = 'imperial_yappy_queue_v1:';
const RECEIPTS_STORAGE_PREFIX = 'imperial_yappy_receipts_v1:';
const VOUCHER_PREFIX = 'IYAP1:';
const SEAL_DOMAIN = 'IMPERIAL_YAPPY_V1';
const MAX_QUEUE_ITEMS = 60;

export type YappyChannel = 'online' | 'offline_queue' | 'qr_voucher' | 'bluetooth';
export type YappyStatus = 'pending' | 'syncing' | 'sent' | 'failed';

export interface YappyQueuedPayment {
  id: string;
  senderUid: string;
  senderCode: string;
  senderName: string;
  recipientCode: string;
  recipientUid?: string;
  recipientName?: string;
  amountCents: number;
  concept: string;
  channel: YappyChannel;
  status: YappyStatus;
  error?: string;
  txId?: string;
  createdAt: number;
  nonce: string;
}

export interface YappyReceivedVoucher {
  id: string;
  senderUid: string;
  senderCode: string;
  senderName: string;
  recipientCode: string;
  amountCents: number;
  concept: string;
  createdAt: number;
  scannedAt: number;
  nonce: string;
}

interface VoucherPayload {
  v: 1;
  id: string;
  su: string; // senderUid
  sc: string; // senderCode
  sn: string; // senderName
  rc: string; // recipientCode
  ac: number; // amountCents
  cp: string; // concept
  ts: number; // createdAt
  n: string;  // nonce
}

interface SignedVoucher extends VoucherPayload {
  ck: string; // truncated SHA-256 integrity checksum
}

interface StoredQueuePayload {
  userId: string;
  version: 1;
  items: YappyQueuedPayment[];
}

interface StoredQueueEnvelope extends StoredQueuePayload {
  seal: string;
}

function makeNonce(): string {
  const bytes = new Uint8Array(6);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const bytes = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash only when SubtleCrypto is unavailable
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function computeVoucherCheck(payload: VoucherPayload): Promise<string> {
  const canonical = JSON.stringify({
    domain: SEAL_DOMAIN,
    v: payload.v,
    id: payload.id,
    su: payload.su,
    sc: payload.sc,
    sn: payload.sn,
    rc: payload.rc,
    ac: payload.ac,
    cp: payload.cp,
    ts: payload.ts,
    n: payload.n,
  });
  const full = await sha256Hex(canonical);
  return full.slice(0, 16);
}

export async function createSignedYappyPayment(params: {
  senderUid: string;
  senderCode: string;
  senderName: string;
  recipientCode: string;
  recipientUid?: string;
  recipientName?: string;
  amountCents: number;
  concept: string;
  channel: YappyChannel;
}): Promise<{ payment: YappyQueuedPayment; voucherText: string }> {
  const now = Date.now();
  const nonce = makeNonce();
  const id = `yp-${now.toString(36)}-${nonce.slice(0, 6)}`;
  const cleanRecipient = params.recipientCode.trim().toUpperCase();
  const cleanConcept = params.concept.trim().slice(0, LIMITS.CONCEPT_MAX);
  const cleanSenderName = params.senderName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);

  const payload: VoucherPayload = {
    v: 1,
    id,
    su: params.senderUid,
    sc: params.senderCode.trim().toUpperCase(),
    sn: cleanSenderName,
    rc: cleanRecipient,
    ac: params.amountCents,
    cp: cleanConcept,
    ts: now,
    n: nonce,
  };
  const ck = await computeVoucherCheck(payload);
  const signed: SignedVoucher = { ...payload, ck };
  const voucherText = `${VOUCHER_PREFIX}${toBase64Url(JSON.stringify(signed))}`;

  const payment: YappyQueuedPayment = {
    id,
    senderUid: params.senderUid,
    senderCode: payload.sc,
    senderName: cleanSenderName,
    recipientCode: cleanRecipient,
    recipientUid: params.recipientUid,
    recipientName: params.recipientName,
    amountCents: params.amountCents,
    concept: cleanConcept,
    channel: params.channel,
    status: 'pending',
    createdAt: now,
    nonce,
  };

  return { payment, voucherText };
}

export async function generateYappyQrDataUrl(
  voucherText: string,
  size = 420,
): Promise<string> {
  return QRCode.toDataURL(voucherText, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}

export async function decodeAndVerifyYappyVoucher(
  rawText: string,
): Promise<YappyReceivedVoucher> {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith(VOUCHER_PREFIX)) {
    throw new Error('Este QR no es un comprobante Yappy de Imperial Bank.');
  }
  const encoded = trimmed.slice(VOUCHER_PREFIX.length);
  let parsed: Partial<SignedVoucher>;
  try {
    parsed = JSON.parse(fromBase64Url(encoded)) as Partial<SignedVoucher>;
  } catch {
    throw new Error('El comprobante QR está dañado o incompleto.');
  }

  if (
    parsed.v !== 1 ||
    typeof parsed.id !== 'string' ||
    typeof parsed.su !== 'string' ||
    typeof parsed.sc !== 'string' ||
    typeof parsed.sn !== 'string' ||
    typeof parsed.rc !== 'string' ||
    typeof parsed.ac !== 'number' ||
    !Number.isSafeInteger(parsed.ac) ||
    parsed.ac < LIMITS.AMOUNT_CENTS_MIN ||
    parsed.ac > LIMITS.BALANCE_CENTS_MAX ||
    typeof parsed.cp !== 'string' ||
    typeof parsed.ts !== 'number' ||
    !Number.isFinite(parsed.ts) ||
    typeof parsed.n !== 'string' ||
    typeof parsed.ck !== 'string'
  ) {
    throw new Error('El comprobante Yappy tiene datos inválidos.');
  }

  if (!CODE_PATTERN.test(parsed.sc) || !CODE_PATTERN.test(parsed.rc)) {
    throw new Error('Los códigos de cuenta del comprobante no son válidos.');
  }

  const expected = await computeVoucherCheck({
    v: 1,
    id: parsed.id,
    su: parsed.su,
    sc: parsed.sc,
    sn: parsed.sn,
    rc: parsed.rc,
    ac: parsed.ac,
    cp: parsed.cp,
    ts: parsed.ts,
    n: parsed.n,
  });
  if (expected !== parsed.ck) {
    throw new Error(
      'La firma de seguridad del comprobante no coincide. Posible alteración.',
    );
  }

  return {
    id: parsed.id,
    senderUid: parsed.su,
    senderCode: parsed.sc,
    senderName: parsed.sn,
    recipientCode: parsed.rc,
    amountCents: parsed.ac,
    concept: parsed.cp,
    createdAt: parsed.ts,
    scannedAt: Date.now(),
    nonce: parsed.n,
  };
}

function queueKey(userId: string): string {
  return `${QUEUE_STORAGE_PREFIX}${userId}`;
}

function receiptsKey(userId: string): string {
  return `${RECEIPTS_STORAGE_PREFIX}${userId}`;
}

async function computeQueueSeal(payload: StoredQueuePayload): Promise<string> {
  return sha256Hex(
    JSON.stringify({
      domain: SEAL_DOMAIN,
      userId: payload.userId,
      version: payload.version,
      items: payload.items,
    }),
  );
}

export async function loadYappyQueue(
  userId: string,
): Promise<YappyQueuedPayment[]> {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(queueKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredQueueEnvelope>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      parsed.userId !== userId ||
      !Array.isArray(parsed.items) ||
      typeof parsed.seal !== 'string'
    ) {
      return [];
    }
    const expected = await computeQueueSeal({
      userId,
      version: 1,
      items: parsed.items,
    });
    if (expected !== parsed.seal) {
      return [];
    }
    return parsed.items;
  } catch {
    return [];
  }
}

export async function saveYappyQueue(
  userId: string,
  items: YappyQueuedPayment[],
): Promise<YappyQueuedPayment[]> {
  const capped = items.slice(-MAX_QUEUE_ITEMS);
  if (typeof window === 'undefined' || !userId) return capped;
  const payload: StoredQueuePayload = {
    userId,
    version: 1,
    items: capped,
  };
  const seal = await computeQueueSeal(payload);
  const envelope: StoredQueueEnvelope = { ...payload, seal };
  try {
    if (capped.length === 0) {
      window.localStorage.removeItem(queueKey(userId));
    } else {
      window.localStorage.setItem(queueKey(userId), JSON.stringify(envelope));
    }
  } catch {
    // Ignore storage quota errors
  }
  notifyYappyQueueChanged();
  return capped;
}

export function loadYappyReceipts(userId: string): YappyReceivedVoucher[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(receiptsKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as YappyReceivedVoucher[]) : [];
  } catch {
    return [];
  }
}

export function saveYappyReceipt(
  userId: string,
  voucher: YappyReceivedVoucher,
): YappyReceivedVoucher[] {
  const existing = loadYappyReceipts(userId);
  if (existing.some((r) => r.nonce === voucher.nonce)) {
    return existing;
  }
  const next = [voucher, ...existing].slice(0, MAX_QUEUE_ITEMS);
  try {
    window.localStorage.setItem(receiptsKey(userId), JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

// Pub/sub so App.tsx auto-syncs pending Yappy queue immediately on reconnect
type QueueChangeCb = () => void;
const queueListeners = new Set<QueueChangeCb>();

export function notifyYappyQueueChanged(): void {
  queueListeners.forEach((cb) => cb());
}

export function subscribeYappyQueueChanged(cb: QueueChangeCb): () => void {
  queueListeners.add(cb);
  return () => {
    queueListeners.delete(cb);
  };
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return 'bluetooth' in navigator && typeof (navigator as Navigator & { bluetooth?: { requestDevice?: unknown } }).bluetooth?.requestDevice === 'function';
}

export interface BluetoothPeerResult {
  name: string;
  id: string;
}

/**
 * Opens the browser's real Web Bluetooth device picker to check/pair with a nearby
 * compatible device. Actual peer-to-peer voucher transport requires a GATT receiver;
 * when none is present, the app cleanly guides the user to the instant QR voucher mode.
 */
export async function pairNearbyBluetoothDevice(): Promise<BluetoothPeerResult> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Este navegador no admite Bluetooth directo desde la web (p. ej. iPhone Safari). Usa el modo QR directo sin internet.',
    );
  }
  const bt = (
    navigator as Navigator & {
      bluetooth: {
        requestDevice: (opts: {
          acceptAllDevices: boolean;
          optionalServices?: string[];
        }) => Promise<{ name?: string; id: string }>;
      };
    }
  ).bluetooth;
  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: ['battery_service', 'device_information'],
  });
  return {
    name: device.name || 'Dispositivo cercano',
    id: device.id,
  };
}
