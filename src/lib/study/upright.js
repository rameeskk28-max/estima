// Library sheets are A4 portrait pages with the drawing turned 90°. For reading (OCR) and display
// they are put on A4 landscape pages, drawing upright – the same transform as the GA drawing tool.
import { PDFDocument, degrees } from 'pdf-lib';

export const LW = 841.89;
export const LH = 595.28;

/** Rotation (degrees, counter-clockwise) that makes a sheet upright: portrait Greenland sheets → 90. */
export const autoRotation = (w, h) => (w < h ? 90 : 0);

/** New PDF with every page on A4 landscape, upright. */
export async function uprightPdf(bytes, rotation = 'auto') {
  const src = await PDFDocument.load(bytes);
  const doc = await PDFDocument.create();
  const pages = src.getPages();
  const emb = await doc.embedPages(pages);
  emb.forEach((e) => {
    const rot = rotation === 'auto' ? autoRotation(e.width, e.height) : Number(rotation) || 0;
    const page = doc.addPage([LW, LH]);
    if (rot === 90) page.drawPage(e, { x: LW, y: 0, rotate: degrees(90), xScale: LH / e.width, yScale: LW / e.height });
    else if (rot === 270) page.drawPage(e, { x: 0, y: LH, rotate: degrees(-90), xScale: LH / e.width, yScale: LW / e.height });
    else page.drawPage(e, { x: 0, y: 0, xScale: LW / e.width, yScale: LH / e.height });
  });
  return doc.save();
}
