import type { Worker as TessWorker } from 'tesseract.js';

// Absolute URLs, because the worker resolves relative paths against its own location.
const BASE = new URL(import.meta.env.BASE_URL, document.baseURI).href;
let worker: Promise<TessWorker> | null = null;
let onProgress: ((p: number, label: string) => void) | null = null;

/** The engine loads once, from files served by your own Finance Pro server. Nothing leaves the device. */
async function getWorker(): Promise<TessWorker> {
  if (!worker) {
    worker = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng', 1, {
        workerPath: BASE + 'ocr/worker.min.js', corePath: BASE + 'ocr', langPath: BASE + 'ocr', workerBlobURL: false, gzip: true,
        logger: (m: { status: string; progress: number }) => onProgress?.(m.progress, m.status),
      });
    })();
    worker.catch(() => { worker = null; });
  }
  return worker;
}

/** Bank banners are often light text on a dark card. Upscale, flatten to grey, and flip dark images so the engine sees dark on light. */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(2.5, Math.max(1, 1600 / Math.max(bmp.width, bmp.height) * 1.5));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = g; sum += g; }
  const invert = sum / (d.length / 4) < 120;
  for (let i = 0; i < d.length; i += 4) {
    let g = d[i];
    if (invert) g = 255 - g;
    g = Math.max(0, Math.min(255, (g - 128) * 1.35 + 128));
    d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function readScreenshot(file: Blob, progress?: (p: number, label: string) => void): Promise<string> {
  onProgress = progress ?? null;
  const w = await getWorker();
  const canvas = await prepare(file);
  const { data } = await w.recognize(canvas);
  onProgress = null;
  return data.text.trim();
}
