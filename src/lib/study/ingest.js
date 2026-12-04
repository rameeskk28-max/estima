// Drawing Study – browser ingestion: PDF / image → upright A4-landscape sheet images → OCR
// (ocr.js, tesseract.js) → study document (extract.js). Lazy-loaded by the Drawing Study tab.
import { ocrSheet, grayFromRgba } from './ocr.js';
import { extractStudy } from './extract.js';
import { LW, LH } from './upright.js';

/** Render resolution for OCR (px per pt ≈ 288 dpi – the drawing text is small). */
export const PX_PER_PT = 4;

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

/**
 * Clockwise rotation (pdf.js convention) that puts a sheet upright. Greenland library sheets are
 * portrait pages with the drawing turned counter-clockwise → 270.
 */
const autoRot = (w, h) => (w < h ? 270 : 0);

/** Draw `src` (canvas/image) on an A4-landscape canvas at PX_PER_PT, rotated clockwise by `rot`. */
function toSheetCanvas(src, sw, sh, rot) {
  const W = Math.round(LW * PX_PER_PT);
  const H = Math.round(LH * PX_PER_PT);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  const turned = rot === 90 || rot === 270;
  const rw = turned ? sh : sw;
  const rh = turned ? sw : sh;
  const k = Math.min(W / rw, H / rh);
  g.translate(W / 2, H / 2);
  g.rotate((rot * Math.PI) / 180);
  g.scale(k, k);
  g.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  return c;
}

/** Small JPEG of a sheet canvas for the on-screen overlay (not stored). */
function previewUrl(canvas, width = 1400) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((canvas.height / canvas.width) * width);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

/** Upright sheet canvases of a PDF or image file. */
async function* sheets(bytes, name, rotation, onProgress) {
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (isPdf) {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ data: bytes.slice(0), verbosity: 0, isEvalSupported: false }).promise;
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        onProgress(`Rendering sheet ${i} of ${doc.numPages}…`, (i - 1) / doc.numPages);
        const page = await doc.getPage(i);
        const vp0 = page.getViewport({ scale: 1 });
        const rot = rotation === 'auto' ? autoRot(vp0.width, vp0.height) : Number(rotation) || 0;
        const turned = rot === 90 || rot === 270;
        const scale = (PX_PER_PT * LW) / (turned ? vp0.height : vp0.width);
        const vp = page.getViewport({ scale, rotation: (page.rotate + rot) % 360 });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        yield { page: i, total: doc.numPages, canvas: toSheetCanvas(c, c.width, c.height, 0) };
        page.cleanup();
      }
    } finally {
      await doc.destroy();
    }
  } else {
    const blob = new Blob([bytes], { type: /\.png$/i.test(name) ? 'image/png' : 'image/jpeg' });
    const img = await createImageBitmap(blob);
    const rot = rotation === 'auto' ? autoRot(img.width, img.height) : Number(rotation) || 0;
    yield { page: 1, total: 1, canvas: toSheetCanvas(img, img.width, img.height, rot) };
    img.close?.();
  }
}

/**
 * Study a drawing file.
 * @param {{ bytes: Uint8Array, name: string }} file
 * @param {{ rotation?: 'auto'|0|90|180|270, onProgress?: (msg:string, frac:number) => void, template?: boolean }} o
 * @returns {Promise<{ doc: object, pages: Array<{page, words, cells, size, preview}> }>}
 */
export async function studyDrawing(file, o = {}) {
  const onProgress = o.onProgress || (() => {});
  onProgress('Loading text recognition (OCR)…', 0);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  const pages = [];
  try {
    for await (const s of sheets(file.bytes, file.name, o.rotation ?? 'auto', onProgress)) {
      onProgress(`Reading sheet ${s.page} of ${s.total} (OCR)…`, (s.page - 0.6) / s.total);
      const { width, height } = s.canvas;
      const gray = grayFromRgba(s.canvas.getContext('2d').getImageData(0, 0, width, height).data, width, height);
      const r = await ocrSheet(worker, s.canvas, { pxPerPt: PX_PER_PT, width, height, gray, template: o.template });
      pages.push({ page: s.page, ...r, preview: previewUrl(s.canvas) });
      s.canvas.width = 0;
    }
  } finally {
    await worker.terminate();
  }
  onProgress('Extracting the pump-set data…', 0.98);
  const isPdf = file.bytes[0] === 0x25;
  const doc = extractStudy(pages, { name: file.name, kind: isPdf ? 'pdf' : 'image' });
  return { doc, pages };
}
