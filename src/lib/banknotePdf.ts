import { jsPDF } from 'jspdf';
import type { BanknoteDenomination, DigitalBanknote } from '../types';
import {
  BANKNOTE_ARTWORK,
  BANKNOTE_BACK_ARTWORK,
  BANKNOTE_BACK_QR_BOXES,
  BANKNOTE_SERIAL_BOX,
} from './banknotes';
import {
  generateBanknoteQrDataUrl,
  generateWebsiteQrDataUrl,
  getPublicSiteUrl,
} from './qrCode';

export const BILLS_PER_PDF_PAGE = 3; // 1 column x 3 full-size bills on a normal vertical Letter sheet
export const BILL_WIDTH_MM = 156;
export const BILL_HEIGHT_MM = BILL_WIDTH_MM / 1.965; // ~79.39 mm (matches single-bill reference PDF)

async function loadImageAsDataUrl(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 1280;
        canvas.height = img.naturalHeight || 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo preparar el lienzo para generar el PDF.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.92));
      } catch (err) {
        reject(
          err instanceof Error
            ? err
            : new Error('Error al leer imagen del billete.'),
        );
      }
    };
    img.onerror = () =>
      reject(new Error('No se pudo cargar la imagen del billete.'));
    img.src = src;
  });
}

export interface PreparedBanknotesPdf {
  pages: number;
  count: number;
  filename: string;
  save: () => void;
}

/**
 * Builds a standard vertical Letter PDF (normal printing sheet with safe
 * margins) in memory without triggering the browser download yet, allowing
 * callers to atomically lock banknote codes as printed before saving.
 * Every banknote — whether single or multi-bill (up to 3 per sheet) — is
 * rendered at the exact same real size (156 x 79.4 mm), centered horizontally
 * with high-visibility cut guides and corner crop marks.
 * When includeBackSide is true, a matching reverse page follows each front
 * page so double-sided printing aligns cleanly on standard printers.
 */
export async function prepareBanknotesPdf(
  notes: DigitalBanknote[],
  includeBackSide = true,
): Promise<PreparedBanknotesPdf> {
  if (notes.length === 0) {
    throw new Error('No hay billetes seleccionados para incluir en el documento.');
  }

  // Preload only unique denominations used + optional back artwork
  const uniqueDenoms = Array.from(
    new Set(notes.map((n) => n.denomination)),
  ) as BanknoteDenomination[];
  const imageCache = new Map<BanknoteDenomination, string>();
  const qrCache = new Map<string, string>();
  const siteUrl = getPublicSiteUrl();
  const [backDataUrl, siteQrDataUrl] = await Promise.all([
    includeBackSide
      ? loadImageAsDataUrl(BANKNOTE_BACK_ARTWORK)
      : Promise.resolve(''),
    includeBackSide && siteUrl
      ? generateWebsiteQrDataUrl(siteUrl, 360)
      : Promise.resolve(''),
    ...uniqueDenoms.map(async (denom) => {
      const dataUrl = await loadImageAsDataUrl(BANKNOTE_ARTWORK[denom]);
      imageCache.set(denom, dataUrl);
    }),
    ...notes.map(async (bill) => {
      const qrUrl = await generateBanknoteQrDataUrl(bill.code, 360);
      qrCache.set(bill.code, qrUrl);
    }),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter', // 215.9 x 279.4 mm (standard vertical printing sheet)
  });

  const pageWidth = 215.9;
  const isSingle = notes.length === 1;
  const rowGap = 7;
  const billW = BILL_WIDTH_MM;
  const billH = BILL_HEIGHT_MM;
  const marginY = 13.6; // Symmetrical top/bottom margin for 3 full-size bills on Letter
  const startX = (pageWidth - billW) / 2;

  const frontSheetCount = Math.ceil(notes.length / BILLS_PER_PDF_PAGE);
  const dateStamp = new Date().toISOString().slice(0, 10);
  let totalPages = 0;

  const drawCutGuides = (x: number, y: number) => {
    const pad = 0.6;
    const rx = x - pad;
    const ry = y - pad;
    const rw = billW + pad * 2;
    const rh = billH + pad * 2;
    const tick = 2.2;

    // Bold high-contrast dashed perimeter for clear scissors cutting
    doc.setDrawColor(10, 10, 10);
    doc.setLineWidth(0.55);
    doc.setLineDashPattern([3.2, 2.0], 0);
    doc.rect(rx, ry, rw, rh);

    // Solid outer corner crop marks for fast alignment with scissors or ruler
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
  };

  for (let p = 0; p < frontSheetCount; p += 1) {
    if (totalPages > 0) doc.addPage('letter', 'portrait');
    totalPages += 1;

    const slice = notes.slice(
      p * BILLS_PER_PDF_PAGE,
      (p + 1) * BILLS_PER_PDF_PAGE,
    );

    // Front sheet
    slice.forEach((bill, idx) => {
      const x = startX;
      const y = isSingle ? 20 : marginY + idx * (billH + rowGap);

      const imgData = imageCache.get(bill.denomination);
      if (imgData) {
        doc.addImage(imgData, 'JPEG', x, y, billW, billH, undefined, 'FAST');
      }

      // Mathematically center [mini QR + gap + unique ID] inside this denomination's exact white box
      const serialBox = BANKNOTE_SERIAL_BOX[bill.denomination];
      const boxHeightMm = billH * serialBox.height;
      const centerX = x + billW * serialBox.centerX;
      const centerY = y + billH * serialBox.centerY;
      const qrSize = Math.min(7.2, Math.max(5.2, boxHeightMm * 0.76));
      const qrGap = 1.8;
      const fontSizePt = 8.6;
      const capHeightMm = (0.562 * fontSizePt * 25.4) / 72; // Courier Bold uppercase/digit cap height
      const textBaselineY = centerY + capHeightMm / 2;
      const qrData = qrCache.get(bill.code);

      doc.setFont('courier', 'bold');
      doc.setFontSize(fontSizePt);
      doc.setTextColor(11, 36, 22);

      if (qrData) {
        const textW = doc.getTextWidth(bill.code);
        const groupW = qrSize + qrGap + textW;
        const groupStartX = centerX - groupW / 2;
        const qrY = centerY - qrSize / 2;
        doc.addImage(
          qrData,
          'PNG',
          groupStartX,
          qrY,
          qrSize,
          qrSize,
          undefined,
          'FAST',
        );
        doc.text(bill.code, groupStartX + qrSize + qrGap, textBaselineY, {
          align: 'left',
          baseline: 'alphabetic',
        });
      } else {
        doc.text(bill.code, centerX, textBaselineY, {
          align: 'center',
          baseline: 'alphabetic',
        });
      }

      drawCutGuides(x, y);
    });

    // Optional matching reverse sheet (centered identically so duplex aligns cleanly)
    if (includeBackSide && backDataUrl) {
      doc.addPage('letter', 'portrait');
      totalPages += 1;

      slice.forEach((bill, idx) => {
        const x = startX;
        const y = isSingle ? 20 : marginY + idx * (billH + rowGap);

        doc.addImage(backDataUrl, 'JPEG', x, y, billW, billH, undefined, 'FAST');

        const drawBackQrBox = (
          box: { centerX: number; centerY: number; width: number; height: number },
          qrImg: string | undefined,
          label: string,
        ) => {
          const boxW = billW * box.width;
          const boxH = billH * box.height;
          const cx = x + billW * box.centerX;
          const cy = y + billH * box.centerY;
          const labelAreaMm = 3.2;
          const maxQrSize = Math.min(boxW * 0.86, (boxH - labelAreaMm) * 0.9);
          const qrX = cx - maxQrSize / 2;
          const qrY = cy - (maxQrSize + labelAreaMm) / 2;

          if (qrImg) {
            doc.addImage(
              qrImg,
              'PNG',
              qrX,
              qrY,
              maxQrSize,
              maxQrSize,
              undefined,
              'FAST',
            );
          }

          doc.setFont('courier', 'bold');
          doc.setFontSize(6.2);
          doc.setTextColor(11, 36, 22);
          doc.text(label, cx, qrY + maxQrSize + 2.3, {
            align: 'center',
            baseline: 'alphabetic',
          });
        };

        drawBackQrBox(BANKNOTE_BACK_QR_BOXES.bill, qrCache.get(bill.code), 'BILLETE');
        drawBackQrBox(BANKNOTE_BACK_QR_BOXES.site, siteQrDataUrl || undefined, 'PAGINA WEB');

        drawCutGuides(x, y);
      });
    }
  }

  const filename =
    notes.length === 1
      ? `imperial-bank-${notes[0].code}${includeBackSide ? '-doble-cara' : ''}.pdf`
      : `imperial-bank-billetes-${dateStamp}${
          includeBackSide ? '-doble-cara' : ''
        }.pdf`;

  return {
    pages: totalPages,
    count: notes.length,
    filename,
    save: () => {
      doc.save(filename);
    },
  };
}

/**
 * Generates and downloads a standard vertical Letter PDF containing Empire Bank
 * Edólar banknotes.
 */
export async function exportBanknotesPdf(
  notes: DigitalBanknote[],
  includeBackSide = true,
): Promise<{ pages: number; count: number; filename: string }> {
  const prepared = await prepareBanknotesPdf(notes, includeBackSide);
  prepared.save();
  return {
    pages: prepared.pages,
    count: prepared.count,
    filename: prepared.filename,
  };
}
