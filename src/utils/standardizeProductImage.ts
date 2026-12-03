import heic2any from 'heic2any';

export interface StandardizedProductImageResult {
  blob: Blob;
  dataUrl: string;
  width: 1000;
  height: 1000;
  sizeKB: number;
  mimeType: string;
}

const CANVAS_SIZE = 1000;
const PADDING_PX = 48;
const INNER_BOX_SIZE = CANVAS_SIZE - PADDING_PX * 2; // 904 x 904
const EXPORT_QUALITY = 0.85;

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

const isHeicOrHeif = (input: File | Blob): boolean => {
  const lowerType = (input.type || '').toLowerCase();
  const lowerName = input instanceof File ? (input.name || '').toLowerCase() : '';
  return (
    lowerType.includes('heic') ||
    lowerType.includes('heif') ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif')
  );
};

const decodeWithImageElement = (blob: Blob): Promise<DecodedImage> => {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Product image has zero dimensions and cannot be decoded.'));
        return;
      }
      resolve({
        source: img,
        width,
        height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Browser could not decode the product image.'));
    };
    img.src = objectUrl;
  });
};

const decodeImageBlob = async (blob: Blob): Promise<DecodedImage> => {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fallback to HTMLImageElement + object URL decoding
    }
  }
  return decodeWithImageElement(blob);
};

const dataUrlToBlob = (dataUrl: string, mimeType: string): Blob => {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Generated product image data URL is malformed.');
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
};

/**
 * Converts HEIC/HEIF mobile photos into browser-decodable JPEG Blobs;
 * passes all other image Blobs through unchanged.
 */
export const ensureWebDecodableImage = async (input: File | Blob): Promise<Blob> => {
  if (!input || input.size === 0) {
    throw new Error('Selected product image is empty or unreadable.');
  }

  if (!isHeicOrHeif(input)) {
    return input;
  }

  try {
    const converted = await heic2any({
      blob: input,
      toType: 'image/jpeg',
      quality: 0.9,
    });
    const resolvedBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!resolvedBlob || resolvedBlob.size === 0) {
      throw new Error('HEIC conversion produced an empty image.');
    }
    return resolvedBlob;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unknown HEIC conversion error';
    throw new Error(`Could not convert HEIC/HEIF image (${detail}). Please try a JPEG/PNG photo.`);
  }
};

/**
 * Standardizes any manually uploaded photo (including HEIC/HEIF) or web-fetched
 * product image into an exact 1000x1000px #FFFFFF square WebP (or JPEG fallback)
 * using contain fit inside a centered 904x904px inner box (48px padding all around).
 */
export const standardizeProductImage = async (
  input: File | Blob
): Promise<StandardizedProductImageResult> => {
  const workingBlob = await ensureWebDecodableImage(input);

  const decoded = await decodeImageBlob(workingBlob);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to initialize 2D canvas context for product image standardization.');
    }

    // Fill 1000x1000 background with crisp white
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Contain fit inside centered 904x904 inner box (48px margin on all four sides)
    const scale = Math.min(INNER_BOX_SIZE / decoded.width, INNER_BOX_SIZE / decoded.height);
    const drawWidth = Math.max(1, Math.round(decoded.width * scale));
    const drawHeight = Math.max(1, Math.round(decoded.height * scale));
    const offsetX = Math.round((CANVAS_SIZE - drawWidth) / 2);
    const offsetY = Math.round((CANVAS_SIZE - drawHeight) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, offsetX, offsetY, drawWidth, drawHeight);

    // Export as WebP at 0.85 quality, falling back to JPEG at 0.85 only if WebP is unsupported
    let mimeType = 'image/webp';
    let dataUrl = canvas.toDataURL('image/webp', EXPORT_QUALITY);

    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      mimeType = 'image/jpeg';
      dataUrl = canvas.toDataURL('image/jpeg', EXPORT_QUALITY);
      if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
        throw new Error('Failed to encode standardized 1000x1000 product image.');
      }
    }

    const blob = dataUrlToBlob(dataUrl, mimeType);
    const sizeKB = Math.max(1, Math.round(blob.size / 1024));

    return {
      blob,
      dataUrl,
      width: 1000,
      height: 1000,
      sizeKB,
      mimeType,
    };
  } finally {
    decoded.cleanup();
  }
};
