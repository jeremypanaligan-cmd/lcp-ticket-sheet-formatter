import type { PSM } from 'tesseract.js';
import { parseNapText, type NapScanInfo } from './nap';
import { withTesseractWorker, type OcrProgress, type OcrWorker } from './ocr';
import type { MappingEntry } from './types';

async function loadBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

function grayscaleCanvas(width: number, height: number, source: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available.');
  const image = context.createImageData(width, height);
  const target = image.data;
  const pixels = source.data;

  let min = 255;
  let max = 0;
  const gray = new Uint8Array(width * height);
  for (let index = 0, pixel = 0; pixel < gray.length; index += 4, pixel += 1) {
    const alpha = pixels[index + 3] / 255;
    const r = pixels[index] * alpha + 255 * (1 - alpha);
    const g = pixels[index + 1] * alpha + 255 * (1 - alpha);
    const b = pixels[index + 2] * alpha + 255 * (1 - alpha);
    const value = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[pixel] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const span = Math.max(1, max - min);
  for (let pixel = 0, index = 0; pixel < gray.length; pixel += 1, index += 4) {
    const value = ((gray[pixel] - min) / span) * 255;
    target[index] = value;
    target[index + 1] = value;
    target[index + 2] = value;
    target[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

interface CropRegion {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

// Turn bright painted text on the dark NAP box into black text on white, so OCR can read it.
function thresholdCanvas(base: HTMLCanvasElement, region: CropRegion, threshold: number, blur = true): HTMLCanvasElement {
  const startX = Math.max(0, Math.round(base.width * region.x0));
  const startY = Math.max(0, Math.round(base.height * region.y0));
  const width = Math.max(1, Math.round(base.width * region.x1) - startX);
  const height = Math.max(1, Math.round(base.height * region.y1) - startY);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available.');
  context.drawImage(base, startX, startY, width, height, 0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;

  // Light 3x3 blur to smooth paint edges, glare, and small scratches before thresholding.
  const gray = new Uint8Array(width * height);
  for (let index = 0, pixel = 0; pixel < gray.length; index += 4, pixel += 1) gray[pixel] = pixels[index];
  const processed = new Uint8Array(width * height);
  if (!blur) {
    processed.set(gray);
  } else {
    for (let y = 0; y < height; y += 1) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x += 1) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < width - 1 ? x + 1 : width - 1;
        const sum =
          gray[y0 * width + x0] + gray[y0 * width + x] + gray[y0 * width + x1] +
          gray[y * width + x0] + gray[y * width + x] + gray[y * width + x1] +
          gray[y1 * width + x0] + gray[y1 * width + x] + gray[y1 * width + x1];
        processed[y * width + x] = sum / 9;
      }
    }
  }

  for (let pixel = 0, index = 0; pixel < processed.length; pixel += 1, index += 4) {
    const dark = processed[pixel] > threshold ? 0 : 255;
    pixels[index] = dark;
    pixels[index + 1] = dark;
    pixels[index + 2] = dark;
    pixels[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

interface NapCanvases {
  full: HTMLCanvasElement;
  labelLow: HTMLCanvasElement;
  labelMid: HTMLCanvasElement;
  labelHigh: HTMLCanvasElement;
  codeTight: HTMLCanvasElement;
  dateBottom: HTMLCanvasElement;
}

async function preprocessNapImage(file: File): Promise<NapCanvases> {
  const bitmap = await loadBitmap(file);
  const scale = bitmap.width < 1200 ? 4 : bitmap.width < 2000 ? 2 : 1;
  let width = Math.max(1, Math.round(bitmap.width * scale));
  let height = Math.max(1, Math.round(bitmap.height * scale));
  if (width > 2400) {
    height = Math.round((height * 2400) / width);
    width = 2400;
  }

  const base = document.createElement('canvas');
  base.width = width;
  base.height = height;
  const context = base.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is not available.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const source = context.getImageData(0, 0, width, height);
  const full = grayscaleCanvas(width, height, source);
  const labelRegion: CropRegion = { x0: 0, x1: 1, y0: 0, y1: 0.62 };
  return {
    full,
    labelLow: thresholdCanvas(full, labelRegion, 140),
    labelMid: thresholdCanvas(full, labelRegion, 158),
    labelHigh: thresholdCanvas(full, labelRegion, 175),
    // Tighter crop around the painted code line; stylized paint reads best without blur at a lower threshold.
    codeTight: thresholdCanvas(full, { x0: 0.16, x1: 0.74, y0: 0.2, y1: 0.32 }, 130, false),
    // White date stamp near the bottom of the photo.
    dateBottom: thresholdCanvas(full, { x0: 0, x1: 1, y0: 0.7, y1: 1 }, 165),
  };
}

async function readPass(worker: OcrWorker, canvas: HTMLCanvasElement, psm: '11' | '6' | '3' | '7'): Promise<string> {
  await worker.setParameters({ tessedit_pageseg_mode: psm as PSM });
  const { data } = await worker.recognize(canvas);
  return data.text;
}

export async function recognizeNapImage(
  file: File,
  mappings: MappingEntry[],
  onProgress: OcrProgress,
  now: Date = new Date()
): Promise<NapScanInfo> {
  onProgress('Preparing picture…', 0);
  const canvases = await preprocessNapImage(file);

  return withTesseractWorker(onProgress, async (worker) => {
    // The painted NAP code, LP and NP are on the top part of the box. Read several thresholds and modes to handle glare and shadow.
    onProgress('Reading NAP code…', 0.1);
    const labelLow = await readPass(worker, canvases.labelLow, '11');
    onProgress('Reading NAP labels…', 0.35);
    const labelHigh = await readPass(worker, canvases.labelHigh, '11');
    onProgress('Reading NAP labels…', 0.5);
    const labelMid = await readPass(worker, canvases.labelMid, '6');
    onProgress('Reading NAP code…', 0.62);
    const codeText = await readPass(worker, canvases.codeTight, '7');
    // The date and location stamp is near the bottom and on the full photo.
    onProgress('Reading date stamp…', 0.78);
    const dateText = await readPass(worker, canvases.dateBottom, '11');
    const fullText = await readPass(worker, canvases.full, '3');
    const combined = `${labelLow}\n${labelHigh}\n${labelMid}\n${codeText}\n${dateText}\n${fullText}`;
    return parseNapText(combined, mappings, now);
  });
}
