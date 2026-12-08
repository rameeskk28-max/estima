// Proforma invoice PDF in the site's report template (A4, Times, Greenland header grid, green title
// bar, section bars with the green strip, zebra table, footer line with page numbers).
import { PDFDocument } from 'pdf-lib';
import { A4, C, TYPE, clean, drawText, fitWrap, hline, loadFonts, rect, vline, wrap } from '../pdf/theme.js';
import { amountInWords, lineTotal, money, piTotals } from './pi.js';

const [PW, PH] = A4;
const L = 40;
const R = PW - 40;
const W = R - L;
const TOP = PH - 30;
const HEAD_BOX = 48;
const TITLE_BAR = 24;
const BOTTOM = 62;

export const SUPPLIER_NAME = 'Greenland Equipment & Machinery Est. L.L.C';
export const OFFICE_LINE = 'Head Office - Dubai (M.A.H.Y. Khoory Compound), P.O.Box: 29482, Near Abu Hail Metro Station | Phone: +9714 333 4515 | Email: info@greenland.ae';

/**
 * @param {object} pi       invoice (see pi.js)
 * @param {{bytes:Uint8Array,type:string}} [logo]
 * @param {{officeLine?:string}} [opt]
 */
export async function buildProformaPdf(pi, logo, opt = {}) {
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
  doc.setTitle(clean(`Proforma Invoice ${pi.piNo || ''}`));
  doc.setAuthor(SUPPLIER_NAME);
  doc.setCreator('Greenland Pump Engineering Suite');

  const pages = [];
  let page;
  let y;
  const newPage = () => {
    page = doc.addPage(A4);
    pages.push(page);
    y = TOP - HEAD_BOX - TITLE_BAR - 12;
  };
  const ensure = (h) => {
    if (y - h < BOTTOM) {
      newPage();
      return true;
    }
    return false;
  };
  const bar = (title) => {
    ensure(40);
    rect(page, L, y - 16, W, 16, { fill: C.light });
    rect(page, L, y - 16, 4, 16, { fill: C.sky });
    drawText(page, title, { x: L + 10, y: y - 11.5, size: TYPE.section, font: f.bold, color: C.navy });
    y -= 22;
  };

  newPage();
  const t = piTotals(pi);
  const cur = pi.currency || 'AED';

  /* ---------- parties ---------- */
  const colW = (W - 10) / 2;
  const block = (x, title, rows) => {
    const lines = [];
    for (const [k, v] of rows) {
      if (!String(v || '').trim()) continue;
      const w = wrap(f.reg, v, 9, colW - 78);
      w.forEach((ln, i) => lines.push({ k: i ? '' : k, v: ln, bold: k === 'Name' && i === 0 }));
    }
    return { x, title, lines };
  };
  const c = pi.customer || {};
  const left = block(L, 'BILL TO', [
    ['Name', c.name],
    ['Attention', c.contact],
    ['Address', c.address],
    ['Tel', c.tel],
    ['E-mail', c.email],
    ['Customer code', c.code],
    ['Customer TRN', c.trn],
  ]);
  const right = block(L + colW + 10, 'INVOICE DETAILS', [
    ['PI No.', pi.piNo],
    ['PI date', fmtDate(pi.date)],
    ['Quotation ref', pi.quoteNo],
    ['Quotation date', pi.quoteDate],
    ['Project', pi.project],
    ['Salesperson', [pi.salesperson, pi.salesContact].filter(Boolean).join(' – ')],
    ['Currency', cur === 'AED' ? 'AED (UAE Dirham)' : cur],
  ]);
  const rowsN = Math.max(left.lines.length, right.lines.length, 4);
  const bh = 18 + rowsN * 11.5 + 6;
  for (const b of [left, right]) {
    rect(page, b.x, y - bh, colW, bh, { stroke: C.border, width: 0.7 });
    rect(page, b.x, y - 16, colW, 16, { fill: C.navy });
    drawText(page, b.title, { x: b.x + 8, y: y - 11.5, size: 9, font: f.bold, color: C.white });
    b.lines.forEach((ln, i) => {
      const yy = y - 16 - 12 - i * 11.5;
      if (ln.k) drawText(page, ln.k, { x: b.x + 8, y: yy, size: 8.4, font: f.reg, color: C.muted });
      drawText(page, ln.v, { x: b.x + 76, y: yy, size: 9, font: ln.bold ? f.bold : f.reg, color: C.text });
    });
  }
  y -= bh + 14;

  /* ---------- items ---------- */
  const cols = [
    { k: 'no', label: 'S.No', w: 30, align: 'center' },
    { k: 'desc', label: 'DESCRIPTION', w: W - 30 - 34 - 34 - 72 - 84 },
    { k: 'qty', label: 'QTY', w: 34, align: 'center' },
    { k: 'uom', label: 'UOM', w: 34, align: 'center' },
    { k: 'unit', label: `UNIT PRICE (${cur})`, w: 72, align: 'right' },
    { k: 'amt', label: `AMOUNT (${cur})`, w: 84, align: 'right' },
  ];
  const xs = [];
  cols.reduce((x, col) => (xs.push(x), x + col.w), L);
  const labels = cols.map((col) => fitWrap(f.bold, col.label, 8.2, col.w - 8));
  const headH = 8 + Math.max(...labels.map((l) => l.lines.length)) * 9;
  const head = () => {
    const h = headH;
    rect(page, L, y - h, W, h, { fill: C.navy });
    cols.forEach((col, i) => {
      const fw = labels[i];
      const top = y - (h - fw.lines.length * 9) / 2 - 7;
      fw.lines.forEach((ln, j) =>
        drawText(page, ln, {
          x: col.align === 'right' ? xs[i] + col.w - 4 : col.align === 'center' ? xs[i] + col.w / 2 : xs[i] + 5,
          y: top - j * 9,
          size: fw.size,
          font: f.bold,
          color: C.white,
          align: col.align || 'left',
        }),
      );
    });
    y -= h;
  };
  bar('ITEMS');
  head();
  const LH = 10.6;
  const descW = cols[1].w - 10;
  pi.items.forEach((it, idx) => {
    const raw = String(it.desc || '').split('\n');
    const lines = [];
    raw.forEach((ln, i) => {
      const bold = i === 0;
      const bullet = /^•\s*/.test(ln);
      const text = bullet ? ln.replace(/^•\s*/, '') : ln;
      wrap(bold ? f.bold : f.reg, text, 8.8, descW - (bullet ? 9 : 0)).forEach((w, j) => lines.push({ text: w, bold, bullet: bullet && j === 0, indent: bullet }));
    });
    let first = true;
    let li = 0;
    while (li < lines.length || first) {
      const room = Math.floor((y - BOTTOM - 8) / LH);
      const fresh = Math.floor((TOP - HEAD_BOX - TITLE_BAR - 12 - headH - BOTTOM - 8) / LH);
      const keepTogether = first && lines.length + 1 > room && lines.length + 1 <= fresh;
      if (keepTogether || (room < 3 && !(first && lines.length <= room))) {
        newPage();
        head();
        continue;
      }
      const take = Math.max(1, Math.min(lines.length - li, room - 1));
      const h = take * LH + 8;
      if (idx % 2 === 1) rect(page, L, y - h, W, h, { fill: C.zebra });
      lines.slice(li, li + take).forEach((ln, j) => {
        const yy = y - 11 - j * LH;
        if (ln.bullet) drawText(page, '•', { x: xs[1] + 6, y: yy, size: 8.8, font: f.reg });
        drawText(page, ln.text, { x: xs[1] + 5 + (ln.indent ? 9 : 0), y: yy, size: 8.8, font: ln.bold ? f.bold : f.reg, color: C.text });
      });
      if (first) {
        const yy = y - 11;
        drawText(page, String(it.no ?? idx + 1), { x: xs[0] + cols[0].w / 2, y: yy, size: 9, font: f.bold, align: 'center' });
        drawText(page, fmtQty(it.qty), { x: xs[2] + cols[2].w / 2, y: yy, size: 9, font: f.reg, align: 'center' });
        drawText(page, it.uom || '', { x: xs[3] + cols[3].w / 2, y: yy, size: 8.6, font: f.reg, align: 'center' });
        drawText(page, money(it.unit), { x: xs[4] + cols[4].w - 4, y: yy, size: 9, font: f.reg, align: 'right' });
        drawText(page, money(lineTotal(it)), { x: xs[5] + cols[5].w - 4, y: yy, size: 9, font: f.bold, align: 'right' });
      } else drawText(page, '(continued)', { x: xs[0] + cols[0].w / 2, y: y - 11, size: 6.8, font: f.ital, color: C.muted, align: 'center' });
      // grid
      xs.slice(1).forEach((x) => vline(page, x, y, y - h, C.border, 0.4));
      vline(page, L, y, y - h, C.border, 0.5);
      vline(page, R, y, y - h, C.border, 0.5);
      hline(page, L, R, y - h, C.border, 0.5);
      y -= h;
      li += take;
      first = false;
    }
  });

  /* ---------- totals ---------- */
  const rows = [['Sub total', t.subTotal]];
  if (t.discount) rows.push(['Discount', -t.discount], ['Net amount', t.net]);
  rows.push([`VAT ${Number(pi.vatRate) || 0}%`, t.vat]);
  const th = rows.length * 16 + 22 + 30;
  ensure(th + 10);
  y -= 8;
  const tx = L + W * 0.5;
  const tw = R - tx;
  rows.forEach(([k, v], i) => {
    const yy = y - i * 16;
    if (i % 2 === 0) rect(page, tx, yy - 16, tw, 16, { fill: C.zebra });
    drawText(page, k, { x: tx + 8, y: yy - 11.5, size: 9.4, font: f.reg });
    drawText(page, money(v), { x: R - 6, y: yy - 11.5, size: 9.4, font: f.bold, align: 'right' });
  });
  y -= rows.length * 16;
  rect(page, tx, y - 22, tw, 22, { fill: C.sky });
  drawText(page, `GRAND TOTAL (${cur})`, { x: tx + 8, y: y - 15, size: 10.5, font: f.bold, color: C.white });
  drawText(page, money(t.total), { x: R - 6, y: y - 15, size: 11.5, font: f.bold, color: C.white, align: 'right' });
  rect(page, tx, y - 22, tw, rows.length * 16 + 22, { stroke: C.border, width: 0.6 });
  y -= 30;
  const words = fitWrap(f.ital, `Amount in words: ${amountInWords(t.total, cur)}`, 9, W);
  ensure(words.lines.length * 11 + 6);
  words.lines.forEach((ln, i) => drawText(page, ln, { x: L, y: y - i * 11, size: words.size, font: f.ital, color: C.text }));
  y -= words.lines.length * 11 + 10;

  /* ---------- terms ---------- */
  const terms = [
    ['Payment terms', pi.terms?.payment],
    ['Delivery', pi.terms?.delivery],
    ['Price basis', pi.terms?.priceBasis],
    ['Validity', pi.terms?.validity],
    ['Warranty', pi.terms?.warranty],
  ].filter(([, v]) => String(v || '').trim());
  if (terms.length) {
    bar('TERMS & CONDITIONS');
    terms.forEach(([k, v]) => {
      const w = wrap(f.reg, v, 9.2, W - 120);
      ensure(w.length * 11.5 + 4);
      drawText(page, k, { x: L + 8, y: y - 9, size: 9.2, font: f.bold, color: C.navy });
      w.forEach((ln, i) => drawText(page, ln, { x: L + 112, y: y - 9 - i * 11.5, size: 9.2, font: f.reg }));
      y -= w.length * 11.5 + 4;
    });
    y -= 6;
  }
  if (String(pi.notes || '').trim()) {
    bar('NOTES');
    for (const para of String(pi.notes).split('\n')) {
      for (const ln of wrap(f.reg, para, 9.2, W - 16)) {
        ensure(12);
        drawText(page, ln, { x: L + 8, y: y - 9, size: 9.2, font: f.reg });
        y -= 11.5;
      }
    }
    y -= 6;
  }

  /* ---------- signature ---------- */
  ensure(78);
  y -= 6;
  const sw = 230;
  const forLines = wrap(f.bold, `For ${SUPPLIER_NAME}`, 9.2, sw);
  forLines.forEach((ln, i) => drawText(page, ln, { x: R - sw, y: y - 8 - i * 11, size: 9.2, font: f.bold, color: C.navy }));
  hline(page, R - sw, R, y - 52, C.text, 0.6);
  drawText(page, 'Authorized signatory', { x: R - sw, y: y - 63, size: 8.6, font: f.reg, color: C.muted });
  drawText(page, 'This is a proforma invoice and not a tax invoice.', { x: L, y: y - 63, size: 8.4, font: f.ital, color: C.muted });

  /* ---------- header + footer on every page ---------- */
  pages.forEach((pg, i) => drawHeader(pg, f, pi, i + 1, pages.length, logoImg, opt));
  return doc.save();
}

function drawHeader(page, f, pi, n, total, logoImg, opt) {
  const yTop = TOP;
  const h1 = HEAD_BOX;
  rect(page, L, yTop - h1, W, h1, { stroke: C.navy, width: 0.8 });
  const leftW = W * 0.36;
  vline(page, L + leftW, yTop, yTop - h1, C.navy, 0.8);
  if (logoImg) {
    const sc = Math.min(27 / logoImg.height, (leftW - 16) / logoImg.width);
    page.drawImage(logoImg, { x: L + 8, y: yTop - 5 - logoImg.height * sc, width: logoImg.width * sc, height: logoImg.height * sc });
  } else drawText(page, SUPPLIER_NAME, { x: L + 8, y: yTop - 20, size: 11, font: f.bold, color: C.navy, maxWidth: leftW - 14 });
  drawText(page, pi.supplierTrn ? `TRN ${pi.supplierTrn}` : 'PROFORMA INVOICE', { x: L + 8, y: yTop - h1 + 6, size: TYPE.small, font: f.bold, color: C.blue, maxWidth: leftW - 14 });
  const gx = L + leftW;
  const gw = W - leftW;
  const cells = [
    ['PI No.', pi.piNo || '–', 'Date', fmtDate(pi.date) || '–'],
    ['Quotation', pi.quoteNo || '–', 'Currency', pi.currency || 'AED'],
    ['Project', pi.project || '–', 'Sheet', `${n} of ${total}`],
  ];
  const rh = h1 / 3;
  cells.forEach((row, r) => {
    const yy = yTop - rh * (r + 1);
    if (r > 0) hline(page, gx, R, yy + rh, C.border, 0.5);
    const c1 = gw * 0.66;
    vline(page, gx + c1, yy, yy + rh, C.border, 0.5);
    if (r % 2 === 0) rect(page, gx + 0.4, yy + 0.3, gw - 0.8, rh - 0.6, { fill: C.light });
    drawText(page, `${row[0]}:`, { x: gx + 6, y: yy + 5, size: TYPE.small, font: f.reg, color: C.muted });
    drawText(page, row[1], { x: gx + 52, y: yy + 5, size: 8.8, font: f.bold, color: C.text, maxWidth: c1 - 56 });
    drawText(page, `${row[2]}:`, { x: gx + c1 + 6, y: yy + 5, size: TYPE.small, font: f.reg, color: C.muted });
    drawText(page, row[3], { x: gx + c1 + 46, y: yy + 5, size: 8.8, font: f.bold, color: C.text, maxWidth: gw - c1 - 50 });
  });
  const tb = yTop - h1;
  rect(page, L, tb - TITLE_BAR, W, TITLE_BAR, { fill: C.sky });
  drawText(page, 'PROFORMA INVOICE', { x: L + W / 2, y: tb - 16, size: TYPE.docTitle + 1, font: f.bold, color: C.white, align: 'center' });

  hline(page, L, R, 52, C.border, 0.5);
  drawText(page, opt.officeLine || OFFICE_LINE, { x: L, y: 42, size: 7.2, font: f.ital, color: C.muted, maxWidth: W - 70 });
  drawText(page, `Page ${n} of ${total}`, { x: R, y: 42, size: TYPE.small, font: f.bold, color: C.muted, align: 'right' });
}

const fmtQty = (q) => (q == null || q === '' ? '' : String(+Number(q).toFixed(2)));
function fmtDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d || '');
}
