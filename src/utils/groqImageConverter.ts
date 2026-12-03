import heic2any from 'heic2any';

export interface GroqJpegResult {
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
  sizeKB: number;
  mimeType: 'image/jpeg';
}

const MAX_DATA_URL_LENGTH = 2_500_000;
const PRIMARY_MAX_EDGE = 1600;
const FALLBACK_MAX_EDGE = 1200;
const QUALITY_STEPS = [0.82, 0.72, 0.62];

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

const isHeicOrHeif = (file: File): boolean => {
  const lowerType = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();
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
        reject(new Error('Image has zero dimensions and cannot be decoded.'));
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
      reject(new Error('Browser could not decode the image file.'));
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
      // Fall back to HTMLImageElement + object URL decoding below
    }
  }
  return decodeWithImageElement(blob);
};

const renderScaledJpegDataUrl = (
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
  quality: number
): { dataUrl: string; width: number; height: number } => {
  const longestEdge = Math.max(srcWidth, srcHeight);
  const scale = longestEdge > maxEdge ? maxEdge / longestEdge : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context for JPEG conversion.');
  }

  // Paint crisp white canvas behind image to eliminate transparent/alpha black artifacts
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
    throw new Error('Failed to encode image as JPEG.');
  }

  return { dataUrl, width: targetWidth, height: targetHeight };
};

const dataUrlToJpegBlob = (dataUrl: string): Blob => {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Generated JPEG data URL is malformed.');
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
};

/**
 * Converts any mobile camera photo or uploaded image (including HEIC/HEIF)
 * into a Groq Vision-safe, white-backed JPEG under 2.5M base64 characters.
 * Throws a descriptive user-facing error on failure (never falls back to raw File).
 */
export const convertToGroqJpeg = async (file: File): Promise<GroqJpegResult> => {
  if (!file || file.size === 0) {
    throw new Error('Selected image file is empty or unreadable.');
  }

  let workingBlob: Blob = file;

  // Step A: HEIC / HEIF conversion for iPhone & Android High-Efficiency photos
  if (isHeicOrHeif(file)) {
    try {
      const converted = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.85,
      });
      const resolvedBlob = Array.isArray(converted) ? converted[0] : converted;
      if (!resolvedBlob || resolvedBlob.size === 0) {
        throw new Error('HEIC conversion produced an empty image.');
      }
      workingBlob = resolvedBlob;
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unknown HEIC conversion error';
      throw new Error(
        `Could not convert HEIC/HEIF photo "${file.name}" to JPEG (${detail}). Please try another photo or switch camera format to Most Compatible (JPEG).`
      );
    }
  }

  // Step B: Safe decode & downscale
  let decoded: DecodedImage;
  try {
    decoded = await decodeImageBlob(workingBlob);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unsupported or corrupted image format';
    throw new Error(
      `Could not process "${file.name}" (${detail}). Please capture a clearer JPEG or PNG photo and try again.`
    );
  }

  try {
    // Step C: Adaptive JPEG quality loop at max 1600px
    let bestResult: { dataUrl: string; width: number; height: number } | null = null;

    for (const quality of QUALITY_STEPS) {
      const attempt = renderScaledJpegDataUrl(
        decoded.source,
        decoded.width,
        decoded.height,
        PRIMARY_MAX_EDGE,
        quality
      );
      bestResult = attempt;
      if (attempt.dataUrl.length < MAX_DATA_URL_LENGTH) {
        break;
      }
    }

    // Fallback scale pass at 1200px @ 0.70 if still >= 2,500,000 chars
    if (!bestResult || bestResult.dataUrl.length >= MAX_DATA_URL_LENGTH) {
      bestResult = renderScaledJpegDataUrl(
        decoded.source,
        decoded.width,
        decoded.height,
        FALLBACK_MAX_EDGE,
        0.7
      );
    }

    if (bestResult.dataUrl.length >= MAX_DATA_URL_LENGTH) {
      throw new Error(
        `Image "${file.name}" remains too large after compression (${Math.round(
          bestResult.dataUrl.length / 1024
        )} KB). Please crop closer to the bill and retry.`
      );
    }

    const blob = dataUrlToJpegBlob(bestResult.dataUrl);
    const sizeKB = Math.max(1, Math.round(blob.size / 1024));

    return {
      dataUrl: bestResult.dataUrl,
      blob,
      width: bestResult.width,
      height: bestResult.height,
      sizeKB,
      mimeType: 'image/jpeg',
    };
  } finally {
    decoded.cleanup();
  }
};
