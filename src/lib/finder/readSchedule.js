// Browser: duty schedule PDF → duty rows.
// Scanned / plotted schedules (one embedded image per table) are rendered table by table and read
// with OCR (ocrTableImage); PDFs with a text layer use their text placed in the vector table grid.
import { imageBoxes, ocrTableImage, checkDecimals, tableGrids, fillTable, dutiesFromGrid } from './schedule.js';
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
