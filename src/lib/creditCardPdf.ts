import { jsPDF } from 'jspdf';
import type { EmpireAccount } from '../types';
import { generateBanknoteQrDataUrl } from './qrCode';

// ISO/IEC 7810 ID-1 standard credit card dimensions (mm)
export const CREDIT_CARD_WIDTH_MM = 85.6;
export const CREDIT_CARD_HEIGHT_MM = 53.98;

async function loadEmblemOnYellowDataUrl(): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffff55';
        ctx.fillRect(0, 0, size, size);
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(img, 10, 10, size - 20, size - 20);
        ctx.globalCompositeOperation = 'source-over';
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = '/favicon.ico';
  });
}

function drawRoundedRectClipBorder(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  doc.roundedRect(x, y, w, h, r, r, 'S');
}

function drawCutGuides(doc: jsPDF, x: number, y: number, w: number, h: number) {
  const pad = 1.0;
  const rx = x - pad;
  const ry = y - pad;
  const rw = w + pad * 2;
  const rh = h + pad * 2;
  const tick = 3.0;

  doc.setDrawColor(15, 15, 15);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([3.0, 2.0], 0);
  doc.rect(rx, ry, rw, rh);

  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.65);
  // Top-left
  doc.line(rx - tick, ry, rx, ry);
  doc.line(rx, ry - tick, rx, ry);
  // Top-right
  doc.line(rx + rw, ry, rx + rw + tick, ry);
  doc.line(rx + rw, ry - tick, rx + rw, ry);
  // Bottom-left
  doc.line(rx - tick, ry + rh, rx, ry + rh);
  doc.line(rx, ry + rh, rx, ry + rh + tick);
  // Bottom-right
  doc.line(rx + rw, ry + rh, rx + rw + tick, ry + rh);
  doc.line(rx + rw, ry + rh, rx + rw, ry + rh + tick);
}

function drawEmvChip(doc: jsPDF, x: number, y: number) {
  const w = 10.5;
  const h = 8.0;
  doc.setFillColor(229, 199, 107);
  doc.setDrawColor(138, 106, 20);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, 1.2, 1.2, 'FD');

  doc.setLineWidth(0.2);
  // Horizontal contact lines
  doc.line(x, y + h * 0.35, x + w * 0.34, y + h * 0.35);
  doc.line(x, y + h * 0.65, x + w * 0.34, y + h * 0.65);
  doc.line(x + w * 0.66, y + h * 0.35, x + w, y + h * 0.35);
  doc.line(x + w * 0.66, y + h * 0.65, x + w, y + h * 0.65);
  // Center vertical pad
  doc.line(x + w * 0.34, y, x + w * 0.34, y + h);
  doc.line(x + w * 0.66, y, x + w * 0.66, y + h);
  doc.roundedRect(x + w * 0.34, y + h * 0.28, w * 0.32, h * 0.44, 0.5, 0.5, 'S');
}

function drawContactlessIcon(doc: jsPDF, cx: number, cy: number) {
  doc.setDrawColor(255, 255, 130);
  doc.setLineWidth(0.35);
  const radii = [1.4, 2.5, 3.6];
  for (const r of radii) {
    // Draw a subtle right-facing arc using small line segments
    const steps = 10;
    const startAngle = -0.68;
    const endAngle = 0.68;
    for (let i = 0; i < steps; i += 1) {
      const a1 = startAngle + ((endAngle - startAngle) * i) / steps;
      const a2 = startAngle + ((endAngle - startAngle) * (i + 1)) / steps;
      doc.line(
        cx + Math.cos(a1) * r,
        cy + Math.sin(a1) * r,
        cx + Math.cos(a2) * r,
        cy + Math.sin(a2) * r,
      );
    }
  }
}

function fitTextToWidth(doc: jsPDF, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 3 && doc.getTextWidth(`${trimmed}...`) > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

/**
 * Generates and downloads a real-size (85.6 × 53.98 mm, ISO/IEC 7810 ID-1)
 * double-sided Empire Bank Imperial Credit Card PDF with a large scannable QR
 * code encoding the account's payment code, centered for clean duplex printing.
 */
export interface CreditCardPdfOptions {
  qrPayload?: string;
  cardEnabled?: boolean;
  adminFrozen?: boolean;
}

export async function exportCreditCardPdf(
  account: EmpireAccount,
  options: CreditCardPdfOptions = {},
): Promise<{ filename: string }> {
  const qrPayload = options.qrPayload?.trim() || account.accountCode;
  const cardEnabled = options.cardEnabled !== false;
  const adminFrozen = options.adminFrozen === true;
  const [qrDataUrl, emblemDataUrl] = await Promise.all([
    generateBanknoteQrDataUrl(qrPayload, 600),
    loadEmblemOnYellowDataUrl(),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const pageWidth = 215.9;
  const cardW = CREDIT_CARD_WIDTH_MM;
  const cardH = CREDIT_CARD_HEIGHT_MM;
  const startX = (pageWidth - cardW) / 2;
  const startY = 48;

  const statusLabel = account.frozen || adminFrozen
    ? 'CONGELADA'
    : cardEnabled
      ? 'ACTIVA'
      : 'PAUSADA';
  const cleanName = (account.fullName || account.displayName || 'TITULAR IMPERIAL')
    .trim()
    .toUpperCase();
  const cvvSuffix = account.accountCode.replace(/[^A-Z0-9]/g, '').slice(-3) || '001';

  // ---------------- PAGE 1: FRONT ----------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(20, 20, 40);
  doc.text(
    'IMPERIAL BANK · TARJETA IMPERIAL QR — FRENTE',
    pageWidth / 2,
    startY - 11,
    { align: 'center' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 100);
  doc.text(
    'Tamaño real ISO 85.6 × 53.98 mm · Imprime al 100% (sin ajustar página)',
    pageWidth / 2,
    startY - 6,
    { align: 'center' },
  );

  // Card base gradient bands (deep navy to subtle emerald-navy)
  const bands = 18;
  for (let i = 0; i < bands; i += 1) {
    const t = i / (bands - 1);
    const r = Math.round(0 + t * 10);
    const g = Math.round(0 + t * 38);
    const b = Math.round(88 - t * 38);
    doc.setFillColor(r, g, b);
    doc.rect(
      startX,
      startY + (cardH / bands) * i,
      cardW,
      cardH / bands + 0.15,
      'F',
    );
  }

  // Subtle decorative horizontal stripes matching retro Empire engraved feel
  doc.setDrawColor(255, 255, 85);
  doc.setLineWidth(0.18);
  doc.line(startX + 3, startY + 13.5, startX + cardW - 3, startY + 13.5);

  // Double gold inner frame
  doc.setDrawColor(255, 255, 85);
  doc.setLineWidth(0.65);
  doc.rect(startX + 1.4, startY + 1.4, cardW - 2.8, cardH - 2.8);
  doc.setLineWidth(0.2);
  drawRoundedRectClipBorder(
    doc,
    startX + 2.3,
    startY + 2.3,
    cardW - 4.6,
    cardH - 4.6,
    0.8,
  );

  // Top-left Lady Justice emblem badge
  const emblemX = startX + 4.2;
  const emblemY = startY + 3.6;
  const emblemSize = 8.4;
  doc.setFillColor(255, 255, 85);
  doc.rect(emblemX, emblemY, emblemSize, emblemSize, 'F');
  if (emblemDataUrl) {
    doc.addImage(
      emblemDataUrl,
      'PNG',
      emblemX,
      emblemY,
      emblemSize,
      emblemSize,
      undefined,
      'FAST',
    );
  } else {
    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 70);
    doc.text('I$', emblemX + emblemSize / 2, emblemY + 5.6, { align: 'center' });
  }

  // Bank title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 85);
  doc.text('IMPERIAL BANK', startX + 14.5, startY + 7.2);
  doc.setFont('courier', 'bold');
  doc.setFontSize(5.5);
  doc.setTextColor(220, 232, 255);
  doc.text('IMPERIAL CARD · IMPERIAL DOLLAR', startX + 14.5, startY + 10.6);

  // Status badge (top right)
  const badgeW = 19;
  const badgeH = 5;
  const badgeX = startX + cardW - 4.2 - badgeW;
  const badgeY = startY + 5.2;
  if (account.frozen || adminFrozen) {
    doc.setFillColor(168, 22, 22);
    doc.setDrawColor(255, 160, 160);
  } else if (!cardEnabled) {
    doc.setFillColor(148, 102, 12);
    doc.setDrawColor(255, 224, 120);
  } else {
    doc.setFillColor(18, 92, 52);
    doc.setDrawColor(145, 255, 175);
  }
  doc.setLineWidth(0.25);
  doc.rect(badgeX, badgeY, badgeW, badgeH, 'FD');
  doc.setFont('courier', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(255, 255, 255);
  doc.text(statusLabel, badgeX + badgeW / 2, badgeY + 3.4, { align: 'center' });

  // Chip + contactless on left side
  drawEmvChip(doc, startX + 5.2, startY + 18.2);
  drawContactlessIcon(doc, startX + 17.5, startY + 22.2);

  // Member code & name on bottom-left
  doc.setFont('courier', 'bold');
  doc.setFontSize(5.2);
  doc.setTextColor(185, 204, 235);
  doc.text('CODIGO DE CUENTA', startX + 5.2, startY + 32.0);

  doc.setFont('courier', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(account.accountCode, startX + 5.2, startY + 36.6);

  doc.setFont('courier', 'normal');
  doc.setFontSize(5.0);
  doc.setTextColor(185, 204, 235);
  doc.text('TITULAR', startX + 5.2, startY + 42.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 150);
  doc.text(fitTextToWidth(doc, cleanName, 44), startX + 5.2, startY + 46.8);

  doc.setFont('courier', 'normal');
  doc.setFontSize(4.7);
  doc.setTextColor(190, 210, 225);
  doc.text('RED ESTUDIANTIL IMPERIAL', startX + 5.2, startY + 50.0);

  // Large crisp QR code box on the right side (26 × 26 mm pure black on white)
  const qrBoxSize = 27.6;
  const qrPad = 1.1;
  const qrImgSize = qrBoxSize - qrPad * 2;
  const qrBoxX = startX + cardW - 4.5 - qrBoxSize;
  const qrBoxY = startY + 17.2;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(255, 255, 85);
  doc.setLineWidth(0.35);
  doc.rect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 'FD');
  doc.addImage(
    qrDataUrl,
    'PNG',
    qrBoxX + qrPad,
    qrBoxY + qrPad,
    qrImgSize,
    qrImgSize,
    undefined,
    'FAST',
  );

  doc.setFont('courier', 'bold');
  doc.setFontSize(4.9);
  doc.setTextColor(255, 255, 85);
  doc.text('ESCANEA PARA PAGAR', qrBoxX + qrBoxSize / 2, qrBoxY + qrBoxSize + 3.6, {
    align: 'center',
  });

  drawCutGuides(doc, startX, startY, cardW, cardH);

  // ---------------- PAGE 2: BACK ----------------
  doc.addPage('letter', 'portrait');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(20, 20, 40);
  doc.text(
    'IMPERIAL BANK · TARJETA IMPERIAL QR — REVERSO',
    pageWidth / 2,
    startY - 11,
    { align: 'center' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 100);
  doc.text(
    'Alineada exactamente con el frente para impresión doble cara',
    pageWidth / 2,
    startY - 6,
    { align: 'center' },
  );

  // Base dark navy
  doc.setFillColor(0, 0, 72);
  doc.rect(startX, startY, cardW, cardH, 'F');
  doc.setDrawColor(255, 255, 85);
  doc.setLineWidth(0.6);
  doc.rect(startX + 1.4, startY + 1.4, cardW - 2.8, cardH - 2.8);

  // Magnetic stripe
  doc.setFillColor(12, 12, 16);
  doc.rect(startX + 1.4, startY + 6.2, cardW - 2.8, 9.6, 'F');

  // Signature strip + ID suffix box
  const sigX = startX + 5.2;
  const sigY = startY + 19.2;
  const sigW = 56;
  const sigH = 7.4;
  doc.setFillColor(248, 248, 244);
  doc.rect(sigX, sigY, sigW, sigH, 'F');
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(28, 36, 56);
  doc.text(fitTextToWidth(doc, cleanName, sigW - 4), sigX + 2.5, sigY + 4.9);

  doc.setFillColor(255, 255, 85);
  doc.rect(sigX + sigW + 2.2, sigY, 15.8, sigH, 'F');
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(0, 0, 70);
  doc.text(cvvSuffix, sigX + sigW + 2.2 + 7.9, sigY + 5.0, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(4.4);
  doc.setTextColor(190, 205, 230);
  doc.text('FIRMA AUTORIZADA', sigX, sigY + sigH + 2.6);
  doc.text('VERIF.', sigX + sigW + 2.2 + 7.9, sigY + sigH + 2.6, {
    align: 'center',
  });

  // Back info text + backup QR
  const backQrBox = 18.6;
  const backQrX = startX + cardW - 5.2 - backQrBox;
  const backQrY = startY + 31.2;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(255, 255, 85);
  doc.setLineWidth(0.3);
  doc.rect(backQrX, backQrY, backQrBox, backQrBox, 'FD');
  doc.addImage(
    qrDataUrl,
    'PNG',
    backQrX + 0.8,
    backQrY + 0.8,
    backQrBox - 1.6,
    backQrBox - 1.6,
    undefined,
    'FAST',
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.4);
  doc.setTextColor(225, 232, 245);
  const infoLines = doc.splitTextToSize(
    'Tarjeta estudiantil oficial de Imperial Bank. Muestra el código QR para que otros usuarios te paguen al instante en Imperial Dollars. Copia física permitida cada 14 días.',
    52,
  );
  doc.text(infoLines, startX + 5.2, startY + 34.4);

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 85);
  doc.text(account.accountCode, startX + 5.2, startY + 46.8);

  doc.setFont('courier', 'normal');
  doc.setFontSize(4.7);
  doc.setTextColor(180, 198, 224);
  doc.text('IMPERIAL BANK · USO ESCOLAR INTERNO', startX + 5.2, startY + 49.8);

  drawCutGuides(doc, startX, startY, cardW, cardH);

  // Save PDF
  const filename = `imperial-bank-tarjeta-${account.accountCode}.pdf`;
  doc.save(filename);
  return { filename };
}
