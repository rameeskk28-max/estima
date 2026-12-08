// Browser: duty schedule PDF → duty rows.
// Scanned / plotted schedules (one embedded image per table) are rendered table by table and read
// with OCR (ocrTableImage); PDFs with a text layer use their text placed in the vector table grid.
import { imageBoxes, ocrTableImage, checkDecimals, tableGrids, fillTable, dutiesFromGrid, dutiesFromWords } from './schedule.js';
import { findRules, grayFromRgba } from '../study/ocr.js';
import { pagePaths } from '../selector/vector.js';

/**
 * @param {Uint8Array} bytes
 * @param {object} pdfjs   pdfjs-dist module (worker configured)
 * @param {(msg: string, frac?: number) => void} [onProgress]
 */
export async function readSchedulePdf(bytes, pdfjs, onProgress = () => {}) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(0), verbosity: 0, isEvalSupported: false }).promise;
  const duties = [];
  let worker = null;
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      // 1) text layer + vector grid
      const tc = await page.getTextContent();
      const words = tc.items
        .filter((t) => t.str && t.str.trim())
        .map((t) => {
          const [x, y] = vp1.convertToViewportPoint(t.transform[4], t.transform[5]);
          const hgt = Math.hypot(t.transform[2], t.transform[3]) || 6;
          return { text: t.str.trim(), x0: x, y0: y - hgt, x1: x + (t.width || hgt * t.str.length * 0.5), y1: y };
        });
      if (words.length > 30) {
        const paths = await pagePaths(page, pdfjs.OPS);
        // pagePaths gives unrotated page coordinates from the top; map to the viewport when the page is turned
        const map = (x, yTop) => vp1.convertToViewportPoint(x, vp1.viewBox[3] - yTop);
        const turned = page.rotate % 360 !== 0;
        const ps = turned ? paths.map((q) => ({ ...q, pts: q.pts.map((sub) => sub.map(([x, y]) => map(x, y))) })) : paths;
        for (const t of tableGrids(ps)) duties.push(...dutiesFromGrid(fillTable(t, words)).map((d) => ({ ...checkDecimals(d), page: p, source: 'text' })));
        if (duties.length) continue;
      }
      // 2) one image per table → OCR
      const boxes = (await imageBoxes(page, pdfjs.OPS)).filter((b) => Math.max(...b.px) >= 300);
      for (const [i, b] of boxes.entries()) {
        const bw = b.box[2] - b.box[0];
        const bh = b.box[3] - b.box[1];
        const native = Math.max(...b.px) / Math.max(bw, bh);
        const sc = Math.min(native * 2, 5000 / Math.max(bw, bh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(bw * sc);
        canvas.height = Math.ceil(bh * sc);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: sc }), transform: [1, 0, 0, 1, -b.box[0] * sc, -b.box[1] * sc] }).promise;
        const gray = grayFromRgba(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (!worker) {
          onProgress('Loading the OCR engine…', 0);
          const { createWorker } = await import('tesseract.js');
          worker = await createWorker('eng');
        }
        const label = `Page ${p}, table ${i + 1} of ${boxes.length}`;
        onProgress(`${label}…`, i / boxes.length);
        const r = await ocrTableImage(worker, canvas, gray, findRules, (k, n) => onProgress(`${label} – cell ${k} of ${n}`, (i + k / n) / boxes.length));
        duties.push(...r.duties.map((d) => ({ ...checkDecimals(d), page: p, source: 'ocr' })));
      }
    }
  } finally {
    if (worker) await worker.terminate();
    doc.destroy();
  }
  return duties;
}


/**
 * Screenshot / photo of a duty table (PNG, JPG… as a Blob or File). Tries the ruled-table reader
 * with dark lines, then with light grid lines (Excel), then reads the words and lines them up under
 * the header.
 */
export async function readScheduleImage(blob, onProgress = () => {}) {
  const bmp = await createImageBitmap(blob);
  // screen text is small: scale up so text is ~25–35 px high (width 2400–3600 px), at most 5000 px
  const sc = Math.min(Math.max(1, 2600 / bmp.width), 3, 5000 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * sc);
  canvas.height = Math.round(bmp.height * sc);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const gray = grayFromRgba(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  onProgress('Loading the OCR engine…', 0);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    for (const dark of [140, 225]) {
      onProgress(dark === 140 ? 'Reading the table…' : 'Reading the table (light grid lines)…', 0.05);
      const r = await ocrTableImage(worker, canvas, gray, findRules, (k, n) => onProgress(`Reading cell ${k} of ${n}`, k / n), { dark });
      if (r.duties.length) return r.duties.map((d) => ({ ...checkDecimals(d), source: 'image' }));
    }
    onProgress('Reading the text layout…', 0.9);
    await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
    const res = await worker.recognize(canvas);
    const words = (res.data.words || []).filter((w) => w.confidence > 30).map((w) => ({ text: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
    return dutiesFromWords(words).map((d) => ({ ...checkDecimals(d), source: 'image' }));
  } finally {
    await worker.terminate();
  }
}
