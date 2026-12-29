import QRCode from 'qrcode';

/**
 * Generates an ultra-crisp, maximum-contrast QR code data URL encoding the
 * banknote's unique ID. Uses pure black on pure white with error correction 'L'
 * so alphanumeric ED-* IDs fit in Version 1 (21x21 chunky modules) with a clean
 * 2-module quiet zone for instant scanning by any phone camera.
 */
export async function generateBanknoteQrDataUrl(
  code: string,
  size = 600,
): Promise<string> {
  return QRCode.toDataURL(code, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'L',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}

/**
 * Returns the shareable public URL of Imperial Bank so printed QR codes open
 * directly on phones (maps AI Studio dev preview URLs to the public preview host).
 */
export function getPublicSiteUrl(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (origin.includes('://ais-dev-')) {
    return origin.replace('://ais-dev-', '://ais-pre-');
  }
  return origin;
}

/**
 * Generates a high-contrast scannable QR code pointing to the Imperial Bank web app.
 */
export async function generateWebsiteQrDataUrl(
  url: string,
  size = 400,
): Promise<string> {
  return QRCode.toDataURL(url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });
}

/**
 * Normalizes scanned QR text or typed banknote input.
 * Strips whitespace/invisible chars and extracts a valid-looking ED-* token if embedded.
 */
export function normalizeBanknoteInput(raw: string): string {
  const cleaned = raw
    .replace(/[\s\u200B-\u200D\uFEFF]+/g, '')
    .toUpperCase();
  const embedded = cleaned.match(/ED-(?:1|5|10|20|50|100)-[A-Z0-9]{8}-[A-Z0-9]{4}/);
  return embedded ? embedded[0] : cleaned;
}
