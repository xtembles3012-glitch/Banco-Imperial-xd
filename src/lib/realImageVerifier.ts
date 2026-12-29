import type { ImageSourceType, ImageVerificationStatus, StoreItem } from '../types';

export const MAX_IMAGE_DATA_URL_LENGTH = 135_000;
export const MAX_IMAGE_URL_LENGTH = 500;
export const MIN_IMAGE_DIM_PX = 240;

const MAX_OUTPUT_DIM = 640;

const AI_METADATA_MARKERS = [
  'midjourney',
  'dall-e',
  'dalle',
  'stable diffusion',
  'stablediffusion',
  'automatic1111',
  'comfyui',
  'adobe firefly',
  'firefly',
  'imagen',
  'gemini',
  'ai generated',
  'ai-generated',
  'bing image creator',
  'leonardo.ai',
  'ideogram',
  'flux.1',
  'c2pa',
  'dreamstudio',
  'nightcafe',
  'craiyon',
  'novelai',
];

const AI_URL_MARKERS = [
  'midjourney',
  'dalle',
  'dall-e',
  'stablediffusion',
  'stable-diffusion',
  'firefly',
  'ideogram',
  'leonardo.ai',
  'craiyon',
  'nightcafe',
  'oaidalleapiprodscus',
  'replicate.delivery',
  'fal.media',
  'generated-by-ai',
  'ai-generated',
];

const CAMERA_EXIF_MARKERS = ['exif', 'canon', 'nikon', 'sony', 'samsung', 'apple', 'iphone', 'pixel', 'xiaomi', 'motorola', 'huawei', 'fujifilm'];

export const REAL_PHOTO_SOURCES = [
  {
    label: 'Wikimedia Commons (fotos reales libres)',
    href: 'https://commons.wikimedia.org/wiki/Main_Page',
  },
  {
    label: 'Unsplash (fotografía real)',
    href: 'https://unsplash.com/es',
  },
  {
    label: 'Pexels (fotografía real)',
    href: 'https://www.pexels.com/es-es/',
  },
] as const;

export interface VerifiedImageResult {
  imageUrl: string;
  imageDataUrl: string;
  imageSource: ImageSourceType;
  imageVerified: boolean;
  imageVerificationStatus: ImageVerificationStatus;
  imageVerificationNote: string;
  imageSha256: string;
  width: number;
  height: number;
  checks: string[];
}

export function getStoreItemImageSrc(item: Pick<StoreItem, 'imageDataUrl' | 'imageUrl'>): string | null {
  const dataUrl = item.imageDataUrl?.trim() ?? '';
  if (dataUrl && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    return dataUrl;
  }
  const url = item.imageUrl?.trim() ?? '';
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' && !isPrivateHost(parsed.hostname)) {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) {
    return true;
  }
  const match172 = h.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const oct = Number(match172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

function detectImageMagicMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function decodeAsciiHeader(bytes: Uint8Array, maxBytes = 65536): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  let out = '';
  for (let i = 0; i < slice.length; i += 1) {
    const b = slice[i];
    out += b >= 32 && b <= 126 ? String.fromCharCode(b) : ' ';
  }
  return out.toLowerCase();
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const hash = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return '';
}

function loadImageElement(src: string, crossOrigin?: 'anonymous'): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    const timer = window.setTimeout(() => {
      reject(new Error('Tiempo de espera agotado al cargar la imagen.'));
    }, 10_000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('No se pudo cargar la imagen. Verifica que sea una foto real accesible.'));
    };
    img.src = src;
  });
}

function hasRealVisualVariance(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(4, Math.floor((w * h) / 400) * 4);
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += step) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      count += 1;
    }
    if (count < 10) return false;
    const mean = sum / count;
    const variance = sumSq / count - mean * mean;
    return variance >= 45;
  } catch {
    return true;
  }
}

export async function verifyAndProcessRealImageFile(
  file: File,
  source: 'camera' | 'upload',
): Promise<VerifiedImageResult> {
  if (!file) {
    throw new Error('Selecciona una fotografía real para tu producto.');
  }
  if (file.size < 1024) {
    throw new Error('El archivo es demasiado pequeño para ser una fotografía real.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('La fotografía supera el límite de 12 MB.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const magicMime = detectImageMagicMime(bytes);
  if (!magicMime) {
    throw new Error('Formato no válido. Usa una foto real JPG, PNG o WebP.');
  }

  const headerText = decodeAsciiHeader(bytes, 65536);
  const matchedAiMarker = AI_METADATA_MARKERS.find((m) => headerText.includes(m));
  if (matchedAiMarker) {
    throw new Error(
      `Imagen rechazada: se detectó metadato de generación por IA (${matchedAiMarker}). Sube una foto real.`,
    );
  }

  const hasCameraExif =
    source === 'camera' || CAMERA_EXIF_MARKERS.some((m) => headerText.includes(m));
  const sha256 = await computeSha256Hex(buffer);

  const blob = new Blob([buffer], { type: magicMime });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(objectUrl);
    if (img.naturalWidth < MIN_IMAGE_DIM_PX || img.naturalHeight < MIN_IMAGE_DIM_PX) {
      throw new Error(
        `La foto debe medir al menos ${MIN_IMAGE_DIM_PX}×${MIN_IMAGE_DIM_PX} píxeles (recibida: ${img.naturalWidth}×${img.naturalHeight}).`,
      );
    }

    const scale = Math.min(1, MAX_OUTPUT_DIM / Math.max(img.naturalWidth, img.naturalHeight));
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tu navegador no pudo procesar la fotografía.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (!hasRealVisualVariance(ctx, targetW, targetH)) {
      throw new Error(
        'Imagen rechazada: parece una pantalla en blanco o color sólido sin foto real.',
      );
    }

    // Compress adaptively to keep Firestore document compact & fast
    let quality = 0.74;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH && quality > 0.34) {
      quality -= 0.08;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
      const tinyScale = 0.72;
      const smallCanvas = document.createElement('canvas');
      smallCanvas.width = Math.max(1, Math.round(targetW * tinyScale));
      smallCanvas.height = Math.max(1, Math.round(targetH * tinyScale));
      const smallCtx = smallCanvas.getContext('2d');
      if (!smallCtx) {
        throw new Error('No se pudo optimizar la fotografía.');
      }
      smallCtx.fillStyle = '#ffffff';
      smallCtx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
      smallCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = smallCanvas.toDataURL('image/jpeg', 0.62);
    }
    if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
      throw new Error('La fotografía es demasiado compleja. Intenta recortarla un poco.');
    }

    const checks = [
      `Formato binario real (${magicMime.replace('image/', '').toUpperCase()})`,
      `Resolución original ${img.naturalWidth}×${img.naturalHeight} px`,
      'Sin etiquetas de IA detectadas',
      'Contenido visual real verificado',
      hasCameraExif
        ? source === 'camera'
          ? 'Capturada desde cámara del dispositivo'
          : 'Metadatos de cámara detectados'
        : 'Foto subida desde archivo',
    ];

    const shortHash = sha256 ? `#${sha256.slice(0, 10)}` : '';
    const note = (
      source === 'camera'
        ? `Cámara real ${img.naturalWidth}×${img.naturalHeight} · sin etiquetas IA ${shortHash}`
        : `Foto real ${img.naturalWidth}×${img.naturalHeight} · sin etiquetas IA ${shortHash}`
    )
      .trim()
      .slice(0, 180);

    return {
      imageUrl: '',
      imageDataUrl: dataUrl,
      imageSource: source,
      imageVerified: true,
      imageVerificationStatus: 'verified',
      imageVerificationNote: note,
      imageSha256: sha256,
      width: img.naturalWidth,
      height: img.naturalHeight,
      checks,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function verifyRealImageUrl(rawUrl: string): Promise<VerifiedImageResult> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Pega el enlace HTTPS directo de una fotografía real.');
  }
  if (trimmed.length > MAX_IMAGE_URL_LENGTH) {
    throw new Error('El enlace de la imagen es demasiado largo.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('El enlace no es una URL válida.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Solo se permiten enlaces HTTPS seguros a fotos reales.');
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error('Ese enlace no apunta a una fotografía pública válida.');
  }

  const lower = trimmed.toLowerCase();
  const matchedAi = AI_URL_MARKERS.find((m) => lower.includes(m));
  if (matchedAi) {
    throw new Error(
      `Enlace rechazado: parece provenir de una herramienta de IA (${matchedAi}). Usa una foto real.`,
    );
  }

  const img = await loadImageElement(parsed.toString());
  if (img.naturalWidth < MIN_IMAGE_DIM_PX || img.naturalHeight < MIN_IMAGE_DIM_PX) {
    throw new Error(
      `La imagen enlazada debe medir al menos ${MIN_IMAGE_DIM_PX}×${MIN_IMAGE_DIM_PX} píxeles.`,
    );
  }

  const hostLabel = parsed.hostname.replace(/^www\./, '');
  const isTrustedCommons =
    hostLabel.includes('wikimedia.org') ||
    hostLabel.includes('unsplash.com') ||
    hostLabel.includes('pexels.com');

  const checks = [
    `Enlace HTTPS válido (${hostLabel})`,
    `Resolución verificada ${img.naturalWidth}×${img.naturalHeight} px`,
    'Sin indicadores de IA en el enlace',
    isTrustedCommons
      ? 'Fuente fotográfica real reconocida'
      : 'Enlace externo pendiente de revisión visual',
  ];

  const note = `Foto web (${hostLabel}) ${img.naturalWidth}×${img.naturalHeight}`.slice(0, 180);

  return {
    imageUrl: parsed.toString(),
    imageDataUrl: '',
    imageSource: 'url',
    imageVerified: isTrustedCommons,
    imageVerificationStatus: isTrustedCommons ? 'verified' : 'review',
    imageVerificationNote: note,
    imageSha256: '',
    width: img.naturalWidth,
    height: img.naturalHeight,
    checks,
  };
}
