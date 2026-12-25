import type { createWorker } from 'tesseract.js';
import { parseTableImageText, type ImageTableResult } from './imageTable';
import type { MappingEntry } from './types';

export type OcrProgress = (label: string, progress: number) => void;
export type OcrWorker = Awaited<ReturnType<typeof createWorker>>;

function assetUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

// Prepare the picture for OCR: enlarge it, make it grayscale, and turn red status cells white
// so the black "DOWN" text stays readable.
async function preprocessImage(file: File): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  const scale = bitmap.width < 1200 ? 4 : bitmap.width < 2000 ? 2 : 1;
  let width = Math.max(1, Math.round(bitmap.width * scale));
  let height = Math.max(1, Math.round(bitmap.height * scale));
  if (width > 4000) {
    height = Math.round((height * 4000) / width);
    width = 4000;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is not available.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  const gray = new Uint8Array(width * height);
  const white = new Uint8Array(width * height);
  let min = 255;
  let max = 0;

  for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
    const alpha = pixels[index + 3] / 255;
    const r = pixels[index] * alpha + 255 * (1 - alpha);
    const g = pixels[index + 1] * alpha + 255 * (1 - alpha);
    const b = pixels[index + 2] * alpha + 255 * (1 - alpha);
    const reddish = r > 110 && r > g * 1.7 && r > b * 1.7;
    if (reddish) {
      white[pixel] = 1;
      gray[pixel] = 255;
      continue;
    }
    const value = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[pixel] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const span = Math.max(1, max - min);
  for (let pixel = 0, index = 0; pixel < gray.length; pixel += 1, index += 4) {
    const value = white[pixel] ? 255 : (Math.max(0, gray[pixel] - min) / span) * 255;
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
    pixels[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// Create the local OCR worker, run the task, then close the worker.
export async function withTesseractWorker<T>(onProgress: OcrProgress, run: (worker: OcrWorker) => Promise<T>): Promise<T> {
  onProgress('Loading OCR engine…', 0);
  const { createWorker } = await import('tesseract.js');

  // Pass the exact core file (ending in ".js") so tesseract loads our single local SIMD LSTM build.
  const coreUrl = assetUrl('tesseract/tesseract-core-simd-lstm.wasm.js');

  let worker: OcrWorker | null = null;
  try {
    worker = await createWorker('eng', 1, {
      workerPath: assetUrl('tesseract/worker.min.js'),
      corePath: coreUrl,
      langPath: assetUrl('tesseract/lang').replace(/\/$/, ''),
      workerBlobURL: false,
      logger: (message: { status?: string; progress?: number }) => {
        if (!message.status) return;
        const progress = typeof message.progress === 'number' ? message.progress : 0;
        if (message.status === 'loading tesseract core') onProgress('Loading OCR engine…', progress);
        else if (message.status === 'loading language traineddata') onProgress('Loading OCR language…', progress);
        else if (message.status === 'initializing api') onProgress('Starting OCR…', progress);
        else if (message.status === 'recognizing text') onProgress('Reading picture…', progress);
      },
    });
    return await run(worker);
  } finally {
    if (worker) await worker.terminate();
  }
}

export async function recognizeTableImage(
  file: File,
  mappings: MappingEntry[],
  onProgress: OcrProgress,
  now: Date = new Date()
): Promise<ImageTableResult> {
  onProgress('Preparing picture…', 0);
  const canvas = await preprocessImage(file);
  return withTesseractWorker(onProgress, async (worker) => {
    onProgress('Reading picture…', 0);
    const { data } = await worker.recognize(canvas);
    return parseTableImageText(data.text, mappings, now);
  });
}
