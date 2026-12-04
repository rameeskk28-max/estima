// Drawing Study – A4 landscape drawing sheet: frame, redrawn schematic, legend, pump-set data,
// notes with the verify list, and a Greenland title block (project, title, drawing no., revision,
// scale, date, sheet). One display list → SVG (viewer / export / print) and PDF (pdf-lib).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { CODES, VERIFY, isVerify } from './schema.js';
import { buildSchematic, symbol, INK, textW, wrapText, LAYERS } from './schematic.js';
import { clean } from '../pdf/theme.js';

export const SHEET_W = 841.89;
export const SHEET_H = 595.28;
const M = 14; // frame margin
const TB_Y = 506; // title block top
const COL_X = 600; // right column (legend / notes)

const v = (f, unit = '') => (isVerify(f) ? (f?.value != null && f.value !== '' ? `${f.value}${unit} [VERIFY]` : '[VERIFY]') : `${f.value}${unit}`);
const vColor = (f) => (isVerify(f) ? INK.verify : INK.text);

/** Drawing title lines composed from the pump-set data when the title was not read. */
export function sheetTitle(doc) {
  const m = doc.meta;
  if (m.title?.value) return [m.title.value, m.title2?.value || ''];
  const ps = doc.pumpset;
  const l1 = `${ps.application.value || 'PUMP'} PUMP SET${ps.config.value ? ` (${ps.config.value})` : ''}`;
  const l2 = [ps.kw.value != null ? `${ps.kw.value}KW` : null, ps.phase.value ? `${ps.phase.value}PH` : null, ps.voltage.value, ps.suction.value != null && ps.discharge.value != null ? `${ps.suction.value}"X${ps.discharge.value}"` : null, ps.material.value ? `${ps.material.value} MANIFOLD` : null]
    .filter(Boolean)
    .join(', ');
  return [l1, l2];
}

/**
 * @param {object} doc  study document
 * @param {{ sheetNo?: string, today?: string, client?: string }} opts
 * @returns {{ w:number, h:number, prims:object[], layers:object[] }}
 */
export function buildSheet(doc, opts = {}) {
  const P = [];
  const S = (p) => P.push({ layer: 'sheet', ...p });
  const text = (x, y, s, size, o = {}) => S({ t: 'text', x, y, s: String(s ?? ''), size, color: INK.text, ...o });
  const hl = (x1, x2, y, w = 0.5, stroke = INK.line) => S({ t: 'line', x1, y1: y, x2, y2: y, stroke, w });
  const vl = (x, y1, y2, w = 0.5, stroke = INK.line) => S({ t: 'line', x1: x, y1, x2: x, y2, stroke, w });
  const bar = (x, y, w, s) => {
    S({ t: 'rect', x, y, w, h: 12, fill: INK.navy, stroke: INK.navy, lw: 0.4 });
    text(x + 5, y + 8.7, s, 7, { bold: true, color: '#ffffff' });
    return y + 12;
  };

  /* frame */
  S({ t: 'rect', x: M - 6, y: M - 6, w: SHEET_W - 2 * M + 12, h: SHEET_H - 2 * M + 12, stroke: INK.line, lw: 0.4 });
  S({ t: 'rect', x: M, y: M, w: SHEET_W - 2 * M, h: SHEET_H - 2 * M, stroke: INK.line, lw: 1.2 });
  hl(M, SHEET_W - M, TB_Y, 1);
  vl(COL_X, M, TB_Y, 0.8);

  /* schematic */
  const box = { x: M + 4, y: M + 4, w: COL_X - M - 8, h: TB_Y - M - 8 };
  const sch = buildSchematic(doc, box);
  P.push(...sch.prims);
  text(M + 8, TB_Y - 8, 'SCHEMATIC – NOT TO SCALE. Redrawn from the study of the source drawing; arrangement is typical.', 5.8, { color: INK.muted });

  /* right column */
  const cx = COL_X;
  const cw = SHEET_W - M - COL_X;
  let y = M;
  y = bar(cx, y, cw, 'LEGEND');
  const ps = doc.pumpset;
  const rows = [];
  if (sch.used.includes('SL')) rows.push({ k: 'line', c: INK.suction, code: 'SL', d: 'Suction line / header', val: v(ps.suction, '"') });
  if (sch.used.includes('DL')) rows.push({ k: 'line', c: INK.delivery, code: 'DL', d: 'Delivery line / header', val: v(ps.discharge, '"') });
  rows.push({ k: 'pump', code: 'P', d: 'Pump with motor (M)', val: `${doc.equipment.filter((e) => e.kind === 'pump').length || '?'} no.` });
  for (const code of ['PV', 'CP', 'GV', 'BV', 'BFV', 'NR', 'ST', 'FC', 'DRV', 'PG', 'PS', 'PT', 'FS']) {
    if (!sch.used.includes(code)) continue;
    const f = doc.fittings.find((x) => x.code === code);
    const val = code === 'PV' ? v(ps.vesselL, ' L') : code === 'CP' ? doc.panel.enclosure?.value || '' : f ? `${f.qty} no.` : '';
    rows.push({ k: code, code, d: CODES[code].label, val, ver: f?.verify });
  }
  if (sch.used.includes('CP')) rows.push({ k: 'elec', code: '', d: 'Power / control wiring', val: '' });
  const rh = 13.2;
  for (const r of rows) {
    const sx = cx + 12;
    const sy = y + rh / 2;
    if (r.k === 'line') S({ t: 'line', x1: sx - 8, y1: sy, x2: sx + 8, y2: sy, stroke: r.c, lw: 1.8 });
    else if (r.k === 'elec') S({ t: 'line', x1: sx - 8, y1: sy, x2: sx + 8, y2: sy, stroke: INK.elec, lw: 0.8, dash: [3, 2] });
    else if (r.k === 'pump') {
      S({ t: 'circle', cx: sx, cy: sy, r: 5, stroke: INK.line, fill: '#fff', lw: 0.8 });
      S({ t: 'path', d: `M${sx - 3} ${sy + 2.4} L${sx + 3} ${sy + 2.4} L${sx} ${sy - 3.4} Z`, stroke: INK.line, fill: '#e8eef6', lw: 0.5 });
    } else if (r.k === 'PV') S({ t: 'rect', x: sx - 4, y: sy - 5.5, w: 8, h: 11, rx: 3.5, stroke: INK.line, fill: '#eef7f1', lw: 0.7 });
    else if (r.k === 'CP') S({ t: 'rect', x: sx - 7, y: sy - 4, w: 14, h: 8, stroke: INK.elec, fill: '#fff8ef', lw: 0.8 });
    else for (const p of symbol(r.k, sx, sy, { scale: 0.75 }).p) P.push({ ...p, layer: 'sheet' });
    text(cx + 26, y + 8.8, r.code, 6.4, { bold: true });
    text(cx + 46, y + 8.8, r.d, 6.2);
    if (r.val) text(cx + cw - 4, y + 8.8, r.val, 6.2, { anchor: 'end', bold: true, color: /VERIFY/.test(r.val) || r.ver ? INK.verify : INK.text });
    y += rh;
    hl(cx, cx + cw, y, 0.25, '#c7cfd9');
  }

  /* pump-set data */
  y += 5;
  hl(cx, cx + cw, y - 5, 0.8);
  y = bar(cx, y, cw, 'PUMP SET DATA');
  const data = [
    ['Application', v(ps.application), ps.application],
    ['Configuration', v(ps.config), ps.config],
    ['Motor', [v(ps.kw, ' kW'), ps.phase.value ? `${ps.phase.value}PH` : null, ps.voltage.value, ps.freq.value ? `${ps.freq.value}Hz` : null].filter(Boolean).join(', '), ps.kw],
    ['Suction x delivery', `${v(ps.suction, '"')} x ${v(ps.discharge, '"')}`, isVerify(ps.suction) ? ps.suction : ps.discharge],
    ['Manifold', v(ps.material), ps.material],
  ];
  if (doc.equipment.some((e) => e.kind === 'vessel')) data.push(['Pressure vessel', v(ps.vesselL, ' L'), ps.vesselL]);
  data.push(['Speed control', ps.vfd.value ? 'VFD' : 'Fixed speed (DOL / star-delta)', { value: 1, verify: false }]);
  if (doc.panel.enclosure?.value) data.push(['Panel enclosure', doc.panel.enclosure.value, doc.panel.enclosure]);
  for (const [k, val, f] of data) {
    text(cx + 5, y + 8.6, k, 6.2, { color: INK.muted });
    text(cx + cw - 4, y + 8.6, val, 6.2, { anchor: 'end', bold: true, color: vColor(f) });
    y += 12;
    hl(cx, cx + cw, y, 0.25, '#c7cfd9');
  }

  /* dimensions */
  if (doc.dimensions?.length) {
    y += 5;
    hl(cx, cx + cw, y - 5, 0.8);
    y = bar(cx, y, cw, 'DIMENSIONS (mm)');
    for (const d of doc.dimensions.slice(0, 4)) {
      const lab = d.axis ? `Overall ${d.axis}` : d.label.replace(/^Dimension on GA/, 'GA dim.');
      text(cx + 5, y + 8.6, lab.length > 44 ? `${lab.slice(0, 43)}…` : lab, 6, { color: INK.muted });
      text(cx + cw - 4, y + 8.6, `${d.value ?? '?'}${d.verify ? ' [VERIFY]' : ''}`, 6.2, { anchor: 'end', bold: true, color: d.verify ? INK.verify : INK.text });
      y += 11.5;
    }
    if (doc.dimensions.length > 4) {
      text(cx + 5, y + 8, `+ ${doc.dimensions.length - 4} more in the study data`, 5.8, { color: INK.muted });
      y += 11;
    }
  }

  /* notes + verify list */
  y += 5;
  hl(cx, cx + cw, y - 5, 0.8);
  y = bar(cx, y, cw, 'NOTES');
  const notes = [
    `Redrawn schematic from the study of ${doc.source?.name || 'the source drawing'}${doc.source?.pages ? ` (${doc.source.pages} sheet${doc.source.pages > 1 ? 's' : ''})` : ''}. Not to scale.`,
    ...doc.notes,
    `Items marked ! and values in amber are ${VERIFY}: not read, read with low confidence or assumed from the standard arrangement.`,
  ];
  const issues = doc.issues || [];
  const lineH = 7.4;
  const maxY = TB_Y - 8;
  let ni = 1;
  for (const n of notes) {
    const ls = wrapText(n, 5.9, cw - 18);
    if (y + ls.length * lineH + 3 > maxY) break;
    text(cx + 5, y + 7.5, `${ni++}.`, 5.9, { bold: true });
    ls.forEach((l, i) => text(cx + 14, y + 7.5 + i * lineH, l, 5.9));
    y += ls.length * lineH + 2;
  }
  if (issues.length && y + 20 < maxY) {
    y += 2;
    text(cx + 5, y + 7.5, `TO VERIFY (${issues.length})`, 6.2, { bold: true, color: INK.verify });
    y += 9;
    let shown = 0;
    for (const it of issues) {
      const ls = wrapText(`• ${it.msg.replace(/\s*–\s*\[VERIFY ON SITE \/ DRAFT\]$/, '')}`, 5.5, cw - 12);
      if (y + ls.length * 6.8 + 9 > maxY) break;
      ls.forEach((l, i) => text(cx + 6 + (i ? 5 : 0), y + 6.5 + i * 6.8, l, 5.5, { color: INK.verify }));
      y += ls.length * 6.8 + 0.8;
      shown++;
    }
    if (shown < issues.length) text(cx + 6, y + 7, `+ ${issues.length - shown} more – see the study data`, 5.5, { color: INK.muted });
  }

  /* title block */
  const m = doc.meta;
  const tb = { y0: TB_Y, y1: SHEET_H - M };
  const th = tb.y1 - tb.y0;
  const cols = [M, 190, 420, 640, SHEET_W - M];
  cols.slice(1, -1).forEach((x) => vl(x, tb.y0, tb.y1, 0.8));
  // logo + company
  S({ t: 'image', key: 'logo', x: M + 10, y: tb.y0 + 9, w: 150, h: 32 });
  text(M + 10, tb.y0 + 54, 'GREENLAND EQUIPMENT & MACHINERY EST. L.L.C', 5.6, { bold: true, color: INK.navy });
  text(M + 10, tb.y0 + 63, 'Pumps · Booster Sets · Pressure Vessels', 5.4, { color: INK.muted });
  // project
  const pRows = [
    ['PROJECT', m.project?.value || opts.project || '—'],
    ['CLIENT', opts.client || '—'],
    ['SOURCE', doc.source?.name || '—'],
    ['APPLICATION', [ps.application.value, ps.config.value].filter(Boolean).join(' · ') || '[VERIFY]'],
  ];
  pRows.forEach(([k, val], i) => {
    const ry = tb.y0 + (th / 4) * i;
    if (i) hl(cols[1], cols[2], ry, 0.35);
    text(cols[1] + 5, ry + 7.4, k, 5, { color: INK.muted, bold: true });
    const s = String(val);
    text(cols[1] + 5, ry + 15.3, s.length > 52 ? `${s.slice(0, 51)}…` : s, 6.6, { bold: true });
  });
  // title
  text(cols[2] + 6, tb.y0 + 9, 'DRAWING TITLE', 5, { color: INK.muted, bold: true });
  const [t1, t2] = sheetTitle(doc);
  const tl = [...wrapText(t1, 8.2, cols[3] - cols[2] - 12, true).slice(0, 2)];
  tl.forEach((l, i) => text(cols[2] + 6, tb.y0 + 22 + i * 10, l, 8.2, { bold: true, color: INK.navy }));
  wrapText(t2, 6.6, cols[3] - cols[2] - 12)
    .slice(0, 2)
    .forEach((l, i) => text(cols[2] + 6, tb.y0 + 24 + tl.length * 10 + i * 8.6, l, 6.6, { bold: true }));
  text(cols[2] + 6, tb.y1 - 5, 'GENERAL ARRANGEMENT – SCHEMATIC (REDRAWN)', 5.4, { color: INK.muted });
  // right grid 2 x 4
  const g = [
    ['DRAWING NO.', m.drawingNo],
    ['REVISION', m.revision],
    ['SCALE', m.scale],
    ['DATE', m.date?.value ? m.date : { value: opts.today || '', verify: false }],
    ['DRAWN', m.drawnBy?.value ? m.drawnBy : { value: '—', verify: false }],
    ['CHECKED', m.checkedBy?.value ? m.checkedBy : { value: '—', verify: false }],
    ['SHEET', { value: opts.sheetNo || '1 / 1', verify: false }],
    ['STATUS', { value: (doc.issues || []).length ? 'DRAFT – VERIFY' : 'FOR REVIEW', verify: (doc.issues || []).length > 0 }],
  ];
  const gw = (cols[4] - cols[3]) / 2;
  const gh = th / 4;
  g.forEach(([k, f], i) => {
    const gx = cols[3] + (i % 2) * gw;
    const gy = tb.y0 + Math.floor(i / 2) * gh;
    if (i % 2) vl(gx, gy, gy + gh, 0.35);
    if (i >= 2 && i % 2 === 0) hl(cols[3], cols[4], gy, 0.35);
    text(gx + 4, gy + 7.2, k, 5, { color: INK.muted, bold: true });
    const val = k === 'STATUS' ? f.value : v(f);
    text(gx + 4, gy + 15.6, val.length > 30 ? `${val.slice(0, 29)}…` : val, i === 0 ? 6.8 : 6.6, { bold: true, color: k === 'STATUS' ? (f.verify ? INK.verify : INK.green) : vColor(f) });
  });

  return { w: SHEET_W, h: SHEET_H, prims: P, layers: LAYERS };
}

/* ---------- SVG ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (x) => (Math.round(x * 100) / 100).toString();

function primSvg(p, o) {
  const st = `${p.stroke ? ` stroke="${p.stroke}" stroke-width="${n(p.lw ?? 0.6)}"` : ''}${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}`;
  const fill = ` fill="${p.fill || 'none'}"`;
  switch (p.t) {
    case 'line':
      return `<line x1="${n(p.x1)}" y1="${n(p.y1)}" x2="${n(p.x2)}" y2="${n(p.y2)}"${st} stroke-linecap="square"/>`;
    case 'rect':
      return `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}"${p.rx ? ` rx="${n(p.rx)}"` : ''}${fill}${st}/>`;
    case 'circle':
      return `<circle cx="${n(p.cx)}" cy="${n(p.cy)}" r="${n(p.r)}"${fill}${st}/>`;
    case 'path':
      return `<path d="${p.d}"${fill}${st} stroke-linejoin="round"/>`;
    case 'text':
      return `<text x="${n(p.x)}" y="${n(p.y)}" font-size="${n(p.size)}"${p.bold ? ' font-weight="700"' : ''}${p.anchor && p.anchor !== 'start' ? ` text-anchor="${p.anchor}"` : ''} fill="${p.color || INK.text}">${esc(p.s)}</text>`;
    case 'image':
      return o.images?.[p.key] ? `<image href="${o.images[p.key]}" x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" preserveAspectRatio="xMinYMid meet"/>` : '';
    default:
      return '';
  }
}

/**
 * SVG of the sheet. Primitives are grouped per layer (`<g data-layer="…">`) so the viewer can hide
 * layers with CSS.
 * @param {{ images?: { logo?: string }, hidden?: string[], background?: boolean }} o  logo as data URL
 */
export function sheetToSvg(sheet, o = {}) {
  const hidden = new Set(o.hidden || []);
  const groups = LAYERS.map((L) => {
    if (hidden.has(L.id)) return `<g data-layer="${L.id}" display="none"/>`;
    return `<g data-layer="${L.id}">${sheet.prims.filter((p) => p.layer === L.id).map((p) => primSvg(p, o)).join('')}</g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheet.w} ${sheet.h}" width="${o.width || `${sheet.w}pt`}" height="${o.height || `${sheet.h}pt`}" font-family="Helvetica, Arial, sans-serif">${o.background === false ? '' : `<rect width="${sheet.w}" height="${sheet.h}" fill="#ffffff"/>`}${groups.join('')}</svg>`;
}

/* ---------- PDF ---------- */
const hex = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || '');
  if (!m) return undefined;
  const v2 = parseInt(m[1], 16);
  return rgb(((v2 >> 16) & 255) / 255, ((v2 >> 8) & 255) / 255, (v2 & 255) / 255);
};

/** Rounded rectangle as an SVG path (pdf-lib has no rounded rectangles). */
const roundRect = (x, y, w, h, r) => `M${x + r} ${y} L${x + w - r} ${y} A${r} ${r} 0 0 1 ${x + w} ${y + r} L${x + w} ${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} L${x + r} ${y + h} A${r} ${r} 0 0 1 ${x} ${y + h - r} L${x} ${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;

/** Draw the sheet on a pdf-lib page (A4 landscape). */
export function drawSheetOnPage(page, sheet, fonts, images = {}, hidden = []) {
  const H = sheet.h;
  const skip = new Set(hidden);
  for (const p of sheet.prims) {
    if (skip.has(p.layer)) continue;
    const stroke = hex(p.stroke);
    const fill = p.fill && p.fill !== 'none' ? hex(p.fill) : undefined;
    const dash = p.dash ? { borderDashArray: p.dash } : {};
    switch (p.t) {
      case 'line':
        page.drawLine({ start: { x: p.x1, y: H - p.y1 }, end: { x: p.x2, y: H - p.y2 }, thickness: p.lw ?? 0.6, color: stroke, ...(p.dash ? { dashArray: p.dash } : {}) });
        break;
      case 'rect':
        if (p.rx) page.drawSvgPath(roundRect(p.x, p.y, p.w, p.h, p.rx), { x: 0, y: H, color: fill, borderColor: stroke, borderWidth: stroke ? (p.lw ?? 0.6) : 0 });
        else page.drawRectangle({ x: p.x, y: H - p.y - p.h, width: p.w, height: p.h, color: fill, borderColor: stroke, borderWidth: stroke ? (p.lw ?? 0.6) : 0, ...dash });
        break;
      case 'circle':
        page.drawCircle({ x: p.cx, y: H - p.cy, size: p.r, color: fill, borderColor: stroke, borderWidth: stroke ? (p.lw ?? 0.6) : 0 });
        break;
      case 'path':
        page.drawSvgPath(p.d, { x: 0, y: H, color: fill, borderColor: stroke, borderWidth: stroke ? (p.lw ?? 0.6) : 0, ...dash });
        break;
      case 'text': {
        const font = p.bold ? fonts.bold : fonts.reg;
        const s = clean(p.s.replace(/…/g, '...'));
        const w = font.widthOfTextAtSize(s, p.size);
        const x = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x;
        page.drawText(s, { x, y: H - p.y, size: p.size, font, color: hex(p.color) || hex(INK.text) });
        break;
      }
      case 'image': {
        const img = images[p.key];
        if (img) {
          const sc = Math.min(p.w / img.width, p.h / img.height);
          page.drawImage(img, { x: p.x, y: H - p.y - (p.h + img.height * sc) / 2, width: img.width * sc, height: img.height * sc });
        }
        break;
      }
      default:
    }
  }
}

/**
 * PDF bytes of one or more sheets.
 * @param {object|object[]} sheets
 * @param {{ logo?: { bytes: Uint8Array } , hidden?: string[], title?: string }} o
 */
export async function sheetToPdf(sheets, o = {}) {
  const list = Array.isArray(sheets) ? sheets : [sheets];
  const pdf = await PDFDocument.create();
  pdf.setTitle(o.title || 'Pump set schematic');
  pdf.setProducer('Greenland Pump Engineering Suite');
  const fonts = { reg: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const images = {};
  if (o.logo?.bytes) images.logo = await pdf.embedPng(o.logo.bytes);
  for (const s of list) drawSheetOnPage(pdf.addPage([s.w, s.h]), s, fonts, images, o.hidden);
  return pdf.save();
}
