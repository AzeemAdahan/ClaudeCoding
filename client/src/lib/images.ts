/** Shrink a photo before it is stored, so a receipt takes about 100 to 250 KB instead of several MB. */
async function load(file: Blob): Promise<{ w: number; h: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { w: bmp.width, h: bmp.height, draw: (c, w, h) => c.drawImage(bmp, 0, 0, w, h) };
    } catch { /* fall back to an <img> below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('That file is not a picture Finance Pro can read')); i.src = url; });
    return { w: img.naturalWidth, h: img.naturalHeight, draw: (c, w, h) => c.drawImage(img, 0, 0, w, h) };
  } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
}

function encode(src: Awaited<ReturnType<typeof load>>, max: number, quality: number): string {
  const scale = Math.min(1, max / Math.max(src.w, src.h));
  const w = Math.max(1, Math.round(src.w * scale)), h = Math.max(1, Math.round(src.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  src.draw(ctx, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

/** A readable picture (long side 1400px) plus a small thumbnail for lists. */
export async function prepareReceipt(file: Blob): Promise<{ data: string; thumb: string }> {
  const src = await load(file);
  let data = encode(src, 1400, 0.72);
  if (data.length > 700_000) data = encode(src, 1100, 0.6);
  return { data, thumb: encode(src, 180, 0.6) };
}
