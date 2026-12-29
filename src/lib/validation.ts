import type { LedgerKind, OrderStatus } from '../types';

export const ADMIN_EMAILS = [
  'xtemblezx@gmail.com',
  'lesviemperatriz@gmail.com',
  'xtembles3012@gmail.com',
] as const;

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return (ADMIN_EMAILS as readonly string[]).includes(email.toLowerCase());
}

// Limits synced verbatim with firebase-blueprint.json and firestore.rules
export const LIMITS = {
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 80,
  EMAIL_MIN: 3,
  EMAIL_MAX: 120,
  ITEM_TITLE_MIN: 2,
  ITEM_TITLE_MAX: 60,
  ITEM_DESC_MAX: 180,
  ITEM_CATEGORY_MAX: 40,
  STOCK_MAX: 100000,
  QTY_MAX: 99,
  CONCEPT_MAX: 120,
  NOTE_MAX: 120,
  AMOUNT_CENTS_MIN: 1,
  BALANCE_CENTS_MAX: 100000000000,
  STUDENT_PAYMENT_MAX_CENTS: 500000, // I$ 5,000.00 max per single student payment
  STUDENT_TRANSFER_WINDOW_MAX_CENTS: 2000000, // I$ 20,000.00 max per 10-min rolling window
  STUDENT_PURCHASE_MAX_CENTS: 5000000, // I$ 50,000.00 max per single store order
} as const;

export const CODE_PATTERN = /^BE-[A-Z0-9]{4,12}$/;
export const BANKNOTE_CODE_PATTERN = /^ED-(1|5|10|20|50|100)-[A-Z0-9]{8}-[A-Z0-9]{4}$/;
export const BANKNOTE_DENOMINATIONS = [1, 5, 10, 20, 50, 100] as const;

export const CARD_DEFAULT_MAX_CHARGE_CENTS = 50000; // I$ 500.00 default limit per card scan
export const CARD_MIN_CHARGE_LIMIT_CENTS = 100; // I$ 1.00 minimum card limit

export const LEDGER_KIND_LABELS: Record<LedgerKind, string> = {
  mint: 'Emisión Imperial',
  debit: 'Descuento Admin',
  payment: 'Pago entre cuentas',
  card_payment: 'Cobro con tarjeta QR',
  purchase: 'Compra en Tienda',
  redeem: 'Canje de Imperial Dollar',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  delivered: 'Entregado',
};

export function formatEdolarLabel(denomination: number): string {
  return denomination === 1
    ? '1 Imperial Dollar'
    : `${denomination} Imperial Dollars`;
}

export function formatImperialEnglish(denomination: number): string {
  return denomination === 1
    ? '1 Imperial Dollar'
    : `${denomination} Imperial Dollars`;
}

export function formatEmpire(cents: number): string {
  const value = cents / 100;
  const formatted = new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `I$ ${formatted}`;
}

export function maskEmpire(showBalances: boolean, cents: number): string {
  if (!showBalances) return 'I$ ••••••';
  return formatEmpire(cents);
}

/**
 * Parses a decimal string (e.g. "25.50" or "25,50") into exact integer cents.
 */
export function parseAmountToCents(raw: string): number | null {
  const normalized = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!normalized) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [wholePart, fracPart = ''] = normalized.split('.');
  const cents = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > LIMITS.BALANCE_CENTS_MAX) {
    return null;
  }
  return cents;
}

export function generateEmpireCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < bytes.length; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `BE-${suffix}`;
}

export function generateDocId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${prefix}-${time}-${random}`.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
}

export function formatShortDate(date: Date | null): string {
  if (!date) return 'Sincronizando...';
  return new Intl.DateTimeFormat('es-MX', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function sanitizeUiError(
  err: unknown,
  fallback = 'No se pudo completar la operación.',
): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message;
  if (raw.startsWith('{') && raw.includes('authInfo')) {
    if (/quota exceeded|resource[-_\s]?exhausted|free daily (read|write|real-time)/i.test(raw)) {
      return 'Se han caído los servidores por alta demanda, pero puedes continuar obteniendo dinero.';
    }
    if (raw.includes('Missing or insufficient permissions')) {
      return 'Operación bloqueada por las reglas de seguridad.';
    }
    return fallback;
  }
  if (/quota exceeded|resource[-_\s]?exhausted|free daily (read|write|real-time)/i.test(raw)) {
    return 'Se han caído los servidores por alta demanda, pero puedes continuar obteniendo dinero.';
  }
  if (raw.includes('Missing or insufficient permissions')) {
    return 'Operación bloqueada por las reglas de seguridad.';
  }
  return raw.length <= 160 ? raw : fallback;
}

export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
