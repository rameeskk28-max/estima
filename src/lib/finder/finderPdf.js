// Model Finder output: A4 landscape selection schedule in the site report template.
import { PDFDocument } from 'pdf-lib';
import { A4L, C, TYPE, clean, drawText, fitWrap, hline, loadFonts, rect, vline } from '../pdf/theme.js';

const [PW, PH] = A4L;
const L = 28;
const R = PW - 28;
const W = R - L;
const TOP = PH - 24;
const HEAD = 44;
const BAR = 22;
const BOTTOM = 50;

export const OUT_COLS = [
  { k: 'no', label: 'S.No', w: 26, align: 'center' },
  { k: 'tag', label: 'TAG', w: 62 },
  { k: 'service', label: 'LOCATION / SERVICE', w: 112 },
  { k: 'type', label: 'SPECIFIED TYPE', w: 72 },
  { k: 'flow', label: 'FLOW / PUMP (L/s)', w: 46, align: 'center' },
  { k: 'head', label: 'HEAD (m)', w: 40, align: 'center' },
  { k: 'arr', label: 'CONFIG.', w: 42, align: 'center' },
  { k: 'model', label: 'SELECTED FRANKLIN MODEL', w: 134 },
  { k: 'series', label: 'PUMP TYPE', w: 66 },
  { k: 'kw', label: 'MOTOR (kW)', w: 38, align: 'center' },
  { k: 'hq', label: 'HEAD AT DUTY (m)', w: 40, align: 'center' },
  { k: 'remarks', label: 'REMARKS', w: 0 },
];

/**
 * @param {Array<object>} rows   output rows (see FinderTab: {no, tag, service, type, flow, head, arr, model, series, kw, hq, remarks})
 * @param {{project?:string, ref?:string, date?:string, source?:string}} meta
 * @param {{bytes:Uint8Array,type:string}} [logo]
 */
export async function buildFinderPdf(rows, meta = {}, logo = null) {
  const doc = await PDFDocument.create();
  const f = await loadFonts(doc);
  let logoImg = null;
  if (logo?.bytes) {
    try {
      logoImg = /png/i.test(logo.type) ? await doc.embedPng(logo.bytes) : await doc.embedJpg(logo.bytes);
    } catch {
      /* no logo */
    }
  }
  doc.setTitle(clean(`Pump selection schedule ${meta.project || ''}`));
  doc.setCreator('Greenland Pump Engineering Suite');
  const cols = OUT_COLS.map((c) => ({ ...c }));
  cols[cols.length - 1].w = W - cols.slice(0, -1).reduce((s, c) => s + c.w, 0);
  const xs = [];
  cols.reduce((x, c) => (xs.push(x), x + c.w), L);

  const pages = [];
  let page;
  let y;
  const labels = cols.map((c) => fitWrap(f.bold, c.label, 7.6, c.w - 6));
  const headH = 8 + Math.max(...labels.map((l) => l.lines.length)) * 8.6;
  const head = () => {
    rect(page, L, y - headH, W, headH, { fill: C.navy });
    cols.forEach((c, i) => {
      const fw = labels[i];
      const top = y - (headH - fw.lines.length * 8.6) / 2 - 6.6;
      fw.lines.forEach((ln, j) => drawText(page, ln, { x: c.align === 'center' ? xs[i] + c.w / 2 : xs[i] + 4, y: top - j * 8.6, size: fw.size, font: f.bold, color: C.white, align: c.align || 'left' }));
    });
    y -= headH;
  };
  const newPage = () => {
    page = doc.addPage(A4L);
    pages.push(page);
    y = TOP - HEAD - BAR - 10;
    head();
  };
  newPage();
  const size = 8;
  const lh = 9.4;
  rows.forEach((r, idx) => {
    const cells = cols.map((c) => fitWrap(c.k === 'model' || c.k === 'tag' ? f.bold : f.reg, String(r[c.k] ?? ''), size, c.w - 7));
    const n = Math.max(1, ...cells.map((c) => c.lines.length));
    const h = n * lh + 7;
    if (y - h < BOTTOM) newPage();
    if (idx % 2 === 1) rect(page, L, y - h, W, h, { fill: C.zebra });
    if (r.warn) rect(page, xs[7], y - h, cols[7].w, h, { fill: C.redBg });
    cells.forEach((cell, i) => {
      const c = cols[i];
      cell.lines.forEach((ln, j) =>
        drawText(page, ln, {
          x: c.align === 'center' ? xs[i] + c.w / 2 : xs[i] + 4,
          y: y - 10 - j * lh,
          size: cell.size,
          font: c.k === 'model' || c.k === 'tag' ? f.bold : f.reg,
          color: c.k === 'model' ? (r.warn ? C.red : C.navy) : C.text,
          align: c.align || 'left',
        }),
      );
    });
    xs.slice(1).forEach((x) => vline(page, x, y, y - h, C.border, 0.35));
    vline(page, L, y, y - h, C.border, 0.5);
    vline(page, R, y, y - h, C.border, 0.5);
    hline(page, L, R, y - h, C.border, 0.4);
    y -= h;
  });
  // notes
  const notes = [
    'Flow is per pump (total flow divided by the duty pumps where the schedule gives the total). Head converted to metres (1 bar = 10.2 m).',
    'Selection from the Franklin Electric price list / catalogues at 50 Hz: model of the specified type with the smallest motor meeting the duty inside its application range, then the closest head.',
    'Duty points read from the schedule – heads to be verified against the final system layout.',
  ];
  if (y - notes.length * 10 - 14 < BOTTOM) newPage();
  y -= 12;
  drawText(page, 'NOTES', { x: L, y, size: 8.4, font: f.bold, color: C.navy });
  notes.forEach((t, i) => drawText(page, `${i + 1}. ${t}`, { x: L, y: y - 11 - i * 10, size: 7.8, font: f.ital, color: C.muted, maxWidth: W }));

  pages.forEach((pg, i) => header(pg, f, meta, i + 1, pages.length, logoImg));
  return doc.save();
}

function header(page, f, meta, n, total, logoImg) {
  rect(page, L, TOP - HEAD, W, HEAD, { stroke: C.navy, width: 0.8 });
  const lw = W * 0.28;
  vline(page, L + lw, TOP, TOP - HEAD, C.navy, 0.8);
  if (logoImg) {
    const sc = Math.min((HEAD - 12) / logoImg.height, (lw - 16) / logoImg.width);
    page.drawImage(logoImg, { x: L + 8, y: TOP - 6 - logoImg.height * sc, width: logoImg.width * sc, height: logoImg.height * sc });
  }
  const gx = L + lw;
  const gw = W - lw;
  const cells = [
    ['Project', meta.project || '–', 'Date', meta.date || '–'],
    ['Schedule', meta.source || '–', 'Ref', meta.ref || '–'],
    ['Prepared by', meta.by || '–', 'Sheet', `${n} of ${total}`],
  ];
  const rh = HEAD / 3;
  cells.forEach((row, r) => {
    const yy = TOP - rh * (r + 1);
    if (r) hline(page, gx, R, yy + rh, C.border, 0.5);
    const c1 = gw * 0.7;
    vline(page, gx + c1, yy, yy + rh, C.border, 0.5);
    if (r % 2 === 0) rect(page, gx + 0.4, yy + 0.3, gw - 0.8, rh - 0.6, { fill: C.light });
    drawText(page, `${row[0]}:`, { x: gx + 6, y: yy + 4.5, size: TYPE.small, font: f.reg, color: C.muted });
    drawText(page, row[1], { x: gx + 62, y: yy + 4.5, size: 8.6, font: f.bold, maxWidth: c1 - 66 });
    drawText(page, `${row[2]}:`, { x: gx + c1 + 6, y: yy + 4.5, size: TYPE.small, font: f.reg, color: C.muted });
    drawText(page, row[3], { x: gx + c1 + 40, y: yy + 4.5, size: 8.6, font: f.bold, maxWidth: gw - c1 - 44 });
  });
  rect(page, L, TOP - HEAD - BAR, W, BAR, { fill: C.sky });
  drawText(page, 'PUMP SELECTION SCHEDULE – FRANKLIN ELECTRIC', { x: L + W / 2, y: TOP - HEAD - 15, size: TYPE.docTitle, font: f.bold, color: C.white, align: 'center' });
  hline(page, L, R, 40, C.border, 0.5);
  drawText(page, 'Greenland Equipment & Machinery Est. L.L.C', { x: L, y: 30, size: 7.6, font: f.ital, color: C.muted });
  drawText(page, `Page ${n} of ${total}`, { x: R, y: 30, size: 7.6, font: f.bold, color: C.muted, align: 'right' });
}
