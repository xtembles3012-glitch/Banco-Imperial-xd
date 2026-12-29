import type { ChatReportReason } from '../types';

export const CHAT_MESSAGE_MAX_LENGTH = 400;
export const CHAT_COOLDOWN_MS = 3000;
export const CHAT_MAX_PER_MINUTE = 10;

export const CHAT_REPORT_REASON_LABELS: Record<ChatReportReason, string> = {
  acoso: 'Acoso o intimidación',
  lenguaje_ofensivo: 'Lenguaje ofensivo o insultos',
  estafa_o_dinero_real: 'Estafa o solicitud de dinero real',
  datos_personales: 'Solicita o expone datos personales',
  spam: 'Spam o mensajes repetitivos',
  otro: 'Otro problema de seguridad',
};

const BLOCKED_PHRASES = [
  // Threats / violence / self-harm
  'te voy a matar',
  'voy a matarte',
  'matate',
  'suicidate',
  'golpearte',
  'partir la cara',
  'te voy a golpear',
  'te espero afuera',
  'kill yourself',
  'i will kill',
  'gonna hurt you',
  // Profanity / harassment (Spanish & English)
  'puta',
  'puto',
  'mierda',
  'pendejo',
  'pendeja',
  'cabron',
  'cabrona',
  'imbecil',
  'idiota',
  'estupido',
  'estupida',
  'malparido',
  'malparida',
  'hijueputa',
  'hijo de puta',
  'gonorrea',
  'verga',
  'coño',
  'chinga',
  'culero',
  'zorra',
  'perra',
  'maricon',
  'retard',
  'bitch',
  'fuck',
  'shit',
  'asshole',
  'nigger',
  'faggot',
  // Personal info / grooming / off-platform / real money requests
  'manda pack',
  'mandame pack',
  'manda nudes',
  'mandame nudes',
  'pasame tu foto',
  'mandame tu foto',
  'foto intima',
  'dame tu direccion',
  'donde vives',
  'en que calle vives',
  'mi direccion es',
  'dame tu contraseña',
  'dame tu clave',
  'tu password',
  'pasame tu pin',
  'dinero real',
  'plata real',
  'transferencia real',
  'numero de tarjeta',
  'cvv',
  'paypal',
  'western union',
  'nequi',
  'binance',
  'cripto',
  'whatsapp',
  'telegram',
  'snapchat',
  'instagram',
  'discord',
  'tiktok',
];

const URL_PATTERN =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|gg|me|ly|xyz|co|info|edu|app|site|link|club|tv)\b/i;

const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

const PHONE_PATTERN = /(?:\+?\d[\s\-().]*){7,}/;

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SafetyCheckResult {
  ok: boolean;
  reason?: string;
  category?: 'length' | 'link' | 'email' | 'phone' | 'safety' | 'spam';
}

export function checkMessageSafety(rawText: string): SafetyCheckResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      category: 'length',
      reason: 'Escribe un mensaje antes de enviar.',
    };
  }
  if (trimmed.length > CHAT_MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      category: 'length',
      reason: `El mensaje no puede superar ${CHAT_MESSAGE_MAX_LENGTH} caracteres.`,
    };
  }
  if (URL_PATTERN.test(trimmed)) {
    return {
      ok: false,
      category: 'link',
      reason: 'Por seguridad, no se permiten enlaces ni páginas externas en el chat.',
    };
  }
  if (EMAIL_PATTERN.test(trimmed)) {
    return {
      ok: false,
      category: 'email',
      reason: 'Por privacidad, no compartas correos electrónicos en el chat.',
    };
  }
  if (PHONE_PATTERN.test(trimmed)) {
    return {
      ok: false,
      category: 'phone',
      reason: 'Por seguridad, no compartas números de teléfono ni códigos largos en el chat.',
    };
  }

  const normalized = normalizeText(trimmed);
  const padded = ` ${normalized} `;
  for (const phrase of BLOCKED_PHRASES) {
    const cleanPhrase = normalizeText(phrase);
    if (!cleanPhrase) continue;
    if (cleanPhrase.includes(' ')) {
      if (normalized.includes(cleanPhrase)) {
        return {
          ok: false,
          category: 'safety',
          reason:
            'Mensaje bloqueado por el filtro de seguridad. Mantén una conversación respetuosa y sin datos personales, redes externas ni dinero real.',
        };
      }
    } else if (padded.includes(` ${cleanPhrase} `)) {
      return {
        ok: false,
        category: 'safety',
        reason:
          'Mensaje bloqueado por el filtro de seguridad. Mantén una conversación respetuosa y sin datos personales, redes externas ni dinero real.',
      };
    }
  }

  return { ok: true };
}

const chatSendHistory = new Map<string, { timestamps: number[]; lastText: string }>();

export function canSendChatMessage(chatId: string, rawText: string): SafetyCheckResult {
  const now = Date.now();
  const state = chatSendHistory.get(chatId) ?? { timestamps: [], lastText: '' };
  const recent = state.timestamps.filter((t) => now - t < 60_000);

  if (recent.length > 0 && now - recent[recent.length - 1] < CHAT_COOLDOWN_MS) {
    const waitSec = Math.ceil((CHAT_COOLDOWN_MS - (now - recent[recent.length - 1])) / 1000);
    return {
      ok: false,
      category: 'spam',
      reason: `Espera ${waitSec}s antes de enviar otro mensaje.`,
    };
  }
  if (recent.length >= CHAT_MAX_PER_MINUTE) {
    return {
      ok: false,
      category: 'spam',
      reason: 'Enviaste demasiados mensajes en un minuto. Pausa un momento.',
    };
  }
  const normalized = rawText.trim().toLowerCase();
  if (state.lastText && state.lastText === normalized && recent.length > 0 && now - recent[recent.length - 1] < 20_000) {
    return {
      ok: false,
      category: 'spam',
      reason: 'Evita repetir el mismo mensaje seguido.',
    };
  }
  return { ok: true };
}

export function recordChatMessageSent(chatId: string, rawText: string): void {
  const now = Date.now();
  const state = chatSendHistory.get(chatId) ?? { timestamps: [], lastText: '' };
  const recent = state.timestamps.filter((t) => now - t < 60_000);
  recent.push(now);
  chatSendHistory.set(chatId, {
    timestamps: recent,
    lastText: rawText.trim().toLowerCase(),
  });
}

export async function buildChatId(uidA: string, uidB: string, itemId = ''): Promise<string> {
  const [first, second] = [uidA, uidB].sort((a, b) => a.localeCompare(b));
  const raw = `${first}__${second}__${itemId || 'general'}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const buf = new TextEncoder().encode(raw);
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
    return `chat-${hex}`;
  }
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `chat-${safe}`;
}
