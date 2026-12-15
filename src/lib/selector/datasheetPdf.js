// Pump datasheet (3 pages, layout of the Franklin Electric / Spaix sample):
// 1 Technical data · 2 Performance curves · 3 Types of installation (dimensions).
// Greenland logo + details in the Supplier block, make "Franklin Electric", Times.
import { PDFDocument, rgb } from 'pdf-lib';
import { A4, A4L, C, clean, drawText, fitWrap, loadFonts, rect, hline, vline, truncate } from '../pdf/theme.js';
import { curveSummary, dutyValues, fmt, interp, rangeOf, water } from './select.js';

const GREY = rgb(0.86, 0.88, 0.9);
const LINE = rgb(0.55, 0.58, 0.62);
const GRID = rgb(0.86, 0.88, 0.91);
const GRID2 = rgb(0.93, 0.94, 0.95);
const CURVE = rgb(0.16, 0.42, 0.7);
const DUTY = rgb(0.06, 0.6, 0.2);
const RED = rgb(0.85, 0.1, 0.1);
const FOOT = C.navy;

export const SUPPLIER = {
  company: 'Greenland Equipment & Machinery Est. L.L.C',
  dept: 'Pumps Division',
  phone: '+9714 333 4515',
  fax: '',
  email: 'info@greenland.ae',
};

/**
 * @param {object} o
 * @param {object} o.sel     selection row from selectPumps (model, op, eff, p2, npsh…)
 * @param {object} o.duty    {flow, head, hgeo, temp, fluid, npsha, pin, altitude}
 * @param {object} o.cat     catalogue meta {series, type, freq}
 * @param {object} [o.customer] {company, dept, editor, phone, fax, email}
 * @param {object} [o.supplier] overrides of SUPPLIER (+ editor)
 * @param {string} [o.project] project name
 * @param {string} [o.ref]   selection reference
 * @param {{bytes:Uint8Array,type:string}} [o.logo] header logo (Greenland)
 * @param {{bytes:Uint8Array,type:string}} [o.drawing] dimensional drawing image (catalogue page render)
 */
export async function buildDatasheetPdf(o) {
  const doc = await PDFDocument.create();
  const f = await loadFonts(doc);
  const sans = await loadFonts(doc, 'sans');
  let logo = null;
  try {
    const lb = o.logo;
    if (lb?.bytes) logo = /png/i.test(lb.type) ? await doc.embedPng(lb.bytes) : await doc.embedJpg(lb.bytes);
  } catch {
    /* no logo */
  }
  const m = o.sel.model;
  const fluid = { name: o.duty.fluid || 'Water', temp: Number(o.duty.temp ?? 20), ...water(Number(o.duty.temp ?? 20)) };
  const ctx = {
    f,
    sans,
    logo,
    model: m.name,
    customer: o.customer || {},
    supplier: { ...SUPPLIER, ...(o.supplier || {}) },
    project: o.project || '',
    ref: o.ref || '',
    date: o.date || new Date().toISOString().slice(0, 10),
    rev: o.rev || '',
  };
  doc.setTitle(`Datasheet ${m.name}`);
  doc.setAuthor(SUPPLIER.company);
  doc.setCreator('Greenland Pump Selector');

  techPage(doc, ctx, o, fluid);
  curvesPage(doc, ctx, o, fluid);
  await installPage(doc, ctx, o);
  return doc.save();
}

/* ------------------------------------------------------------------ */
/* Frame: header, customer/supplier block, footer                      */
/* ------------------------------------------------------------------ */
function frame(doc, ctx, title, pageNo, size = A4) {
  const page = doc.addPage(size);
  const [PW, PH] = size;
  // Header geometry measured from the Franklin Electric / Spaix datasheet (A4 portrait, pt).
  const L = 53.9;
  const R = PW - 31.2;
  const sx = (x) => L + ((x - 53.9) * (R - L)) / 510.2; // portrait x → this page
  const Y = (yTop) => PH - yTop; // distance from the top → pdf-lib y
  const { sans } = ctx;
  const T = 0.5;
  const K = rgb(0, 0, 0);
  const line = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: Y(y1) }, end: { x: x2, y: Y(y2) }, thickness: T, color: K });
  // frame lines
  line(L, 28.6, R, 28.6);
  line(L, 28.6, L, 142);
  line(R, 28.6, R, 142);
  line(sx(172.9), 28.6, sx(172.9), 142);
  line(sx(428), 28.6, sx(428), 68.3);
  line(sx(524.4), 28.6, sx(524.4), 68.3);
  line(sx(172.9), 68.3, R, 68.3);
  line(L, 82.5, R, 82.5);
  line(sx(368.5), 68.3, sx(368.5), 142);
  line(L, 142, R, 142);
  // logo
  if (ctx.logo) page.drawImage(ctx.logo, { x: sx(55.67), y: PH - 841.89 + 773.4, width: 116.14, height: 25.54 });
  // title + model, centred between the logo and revision cells
  const cx = (sx(172.9) + sx(428)) / 2;
  drawText(page, title, { x: cx, y: Y(841.89 - 797.57), size: 10, font: sans.bold, align: 'center', color: K });
  drawText(page, ctx.model, { x: cx, y: Y(841.89 - 781.97), size: 10, font: sans.reg, align: 'center', color: K, maxWidth: sx(428) - sx(172.9) - 8 });
  drawText(page, 'Revision number', { x: sx(430.87), y: Y(841.89 - 805.32), size: 7, font: sans.reg, color: K });
  if (ctx.rev) drawText(page, ctx.rev, { x: sx(430.87), y: Y(841.89 - 795.97), size: 7, font: sans.reg, color: K });
  drawText(page, 'Page', { x: sx(527.24), y: Y(841.89 - 805.32), size: 7, font: sans.reg, color: K });
  drawText(page, String(pageNo), { x: sx(527.24), y: Y(841.89 - 795.97), size: 7, font: sans.reg, color: K });
  // customer / supplier
  drawText(page, 'Customer', { x: sx(175.75), y: Y(841.89 - 764.36), size: 7, font: sans.reg, color: K });
  drawText(page, 'Supplier', { x: sx(371.34), y: Y(841.89 - 764.36), size: 7, font: sans.bold, color: K });
  const fields = [
    ['Company name', 'company', 751.46],
    ['Dept.', 'dept', 742.11],
    ['Editor', 'editor', 732.89],
    ['Phone number', 'phone', 722.97],
    ['Fax no.', 'fax', 713.05],
    ['E-mail', 'email', 703.13],
  ];
  for (const [lab, k, by] of fields) {
    const y = Y(841.89 - by);
    drawText(page, lab, { x: sx(56.69), y, size: 7, font: sans.reg, color: K });
    drawText(page, ctx.customer[k] || '', { x: sx(175.75), y, size: 7, font: sans.reg, color: K, maxWidth: sx(365.7) - sx(175.75) });
    drawText(page, ctx.supplier[k] || '', { x: sx(371.34), y, size: 7, font: sans.reg, color: K, maxWidth: R - 3 - sx(371.34) });
  }
  const f = ctx.f;
  const by = Y(142);

  // footer bar
  const fy = 18;
  const fh = 26;
  rect(page, L, fy, R - L, fh, { fill: FOOT });
  const cols = [
    ['Selection ref', ctx.ref, 0.17],
    ['Project', ctx.project, 0.33],
    ['Creation software', 'Greenland Pump Selector', 0.24],
    ['Issue date', ctx.date, 0.13],
    ['Last update', ctx.date, 0.13],
  ];
  let x = L;
  cols.forEach(([lab, val, w], i) => {
    const cw = (R - L) * w;
    if (i) vline(page, x, fy, fy + fh, rgb(0.35, 0.47, 0.62), 0.5);
    drawText(page, lab, { x: x + 4, y: fy + 16, size: 7.5, font: f.reg, color: rgb(0.8, 0.86, 0.93) });
    drawText(page, val || '', { x: x + 4, y: fy + 5, size: 8.2, font: f.bold, color: C.white, maxWidth: cw - 8 });
    x += cw;
  });
  return { page, L, R, PW, PH, y: by - 8, bottom: fy + fh + 8 };
}

/** Centered grey section bar (sample style). */
function bar(fr, f, title, align = 'center') {
  const { page, L, R } = fr;
  rect(page, L, fr.y - 13, R - L, 13, { fill: GREY });
  drawText(page, title, { x: align === 'center' ? (L + R) / 2 : L + 4, y: fr.y - 9.6, size: 9.2, font: f.bold, align });
  fr.y -= 13;
}

/**
 * Two-column key/value grid: each row [[label, unit, value], [label, unit, value]].
 * A cell may be null. Labels may be [group, label] to print a group name on the first row.
 */
function grid(fr, f, rows, rowH = 12.6) {
  const { page, L, R } = fr;
  const half = (R - L) / 2;
  const cell = (x0, c, y) => {
    if (!c) return;
    const [lab, unit, val] = c;
    const labW = half * 0.44;
    drawText(page, lab, { x: x0 + 3, y: y + 3.4, size: 8.6, font: f.reg, maxWidth: labW - 4 });
    if (unit) drawText(page, unit, { x: x0 + half * 0.58, y: y + 3.4, size: 8.2, font: f.reg, align: 'right', color: C.muted });
    drawText(page, val == null ? '' : String(val), { x: x0 + half * 0.61, y: y + 3.4, size: 8.8, font: f.reg, maxWidth: half * 0.38 });
  };
  const y0 = fr.y;
  rows.forEach((r, i) => {
    const y = fr.y - rowH;
    if (i % 2 === 1) rect(page, L, y, R - L, rowH, { fill: C.zebra });
    hline(page, L, R, y, GRID, 0.4);
    cell(L, r[0], y);
    cell(L + half, r[1], y);
    fr.y = y;
  });
  vline(page, L, y0, fr.y, LINE, 0.5);
  vline(page, R, y0, fr.y, LINE, 0.5);
  vline(page, L + half, y0, fr.y, LINE, 0.5);
  hline(page, L, R, fr.y, LINE, 0.5);
  fr.y -= 6;
}

const v = (x, d = 2) => (x == null || x === '' ? '' : typeof x === 'number' ? fmt(x, d) : String(x));

/* ------------------------------------------------------------------ */
/* Page 1 – Technical data                                             */
/* ------------------------------------------------------------------ */
function techPage(doc, ctx, o, fluid) {
  const { f } = ctx;
  const { sel, duty, cat } = o;
  const m = sel.model;
  const s = curveSummary(m, fluid);
  const fr = frame(doc, ctx, 'Technical data', 1);
  const dims = m.dims || {};
  const dn = (k) => (dims[k] != null ? `DN${dims[k]}` : '');

  bar(fr, f, 'Operating data specification');
  grid(fr, f, [
    [['Pumped fluid', '', fluid.name], ['Rated flow', 'm³/h', v(Number(duty.flow), 3)]],
    [['Temperature', '°C', v(fluid.temp, 1)], ['Nominal head', 'm', v(Number(duty.head), 2)]],
    [['Density', 'kg/m³', v(fluid.density, 1)], ['Geodetic head', 'm', v(Number(duty.hgeo) || 0, 2)]],
    [['Kin. viscosity', 'mm²/s', v(fluid.viscosity, 3)], ['Available system NPSH', 'm', duty.npsha ? v(Number(duty.npsha), 2) : '']],
    [['Vapour pressure', 'bar', v(fluid.vapour, 4)], ['Inlet pressure (pin)', 'bar', v(Number(duty.pin) || 0, 2)]],
    [['Frequency', 'Hz', v(cat?.freq || 50, 0)], ['Altitude above sea level', 'm', v(Number(duty.altitude) || 0, 0)]],
  ]);

  bar(fr, f, 'Pump');
  grid(fr, f, [
    [['Make', '', 'Franklin Electric'], ['Flow – nominal', 'm³/h', v(sel.op.q, 2)]],
    [['Pump type', '', m.name], ['Flow – min.', 'm³/h', v(s.qMin, 2)]],
    [['Series', '', cat?.series || ''], ['Flow – max.', 'm³/h', v(s.qMax, 2)]],
    [['Design', '', titleCase(cat?.type || '')], ['Head – nominal', 'm', v(sel.op.h, 2)]],
    [['Speed', '1/min', v(m.rpm, 0)], ['Head – max.', 'm', v(s.hMax, 2)]],
    [['Phase / frequency', '', m.dc ? 'DC' : `${m.phase === 1 ? '1~' : '3~'} ${cat?.freq || 50} Hz`], ['Head – min.', 'm', v(s.hMin, 2)]],
    [['Suction port', '', dn('DNA')], ['Shut off head', 'm', v(s.shutOff, 2)]],
    [['Discharge port', '', dn('DNM')], ['NPSH3 (NPSHr)', 'm', v(sel.npsh, 2)]],
    [['Head at rated flow H(Q)', 'm', v(sel.hq, 2)], ['Shaft power P2', 'kW', v(sel.p2, 2)]],
    [['Head margin', '%', v(sel.excess, 1)], ['Efficiency', '%', v(sel.eff, 1)]],
  ]);

  // materials
  const mats = m.materials || [];
  if (mats.length) {
    bar(fr, f, 'MATERIALS', 'left');
    const { page, L, R } = fr;
    const two = mats.length > 11;
    const per = two ? Math.ceil(mats.length / 2) : mats.length;
    const colW = two ? (R - L) / 2 : R - L;
    const rowH = 12;
    const y0 = fr.y;
    mats.forEach((x, i) => {
      const col = two ? Math.floor(i / per) : 0;
      const row = i - col * per;
      const y = y0 - rowH * (row + 1);
      const x0 = L + col * colW;
      if (row % 2 === 1) rect(page, x0, y, colW, rowH, { fill: C.zebra });
      const part = `${x.ref ? `${x.ref} - ` : ''}${x.part}`;
      drawText(page, part, { x: x0 + 3, y: y + 3, size: 8.2, font: f.reg, maxWidth: colW * 0.56 });
      drawText(page, x.material, { x: x0 + colW * 0.58, y: y + 3, size: 8.2, font: f.reg, maxWidth: colW * 0.41 });
    });
    fr.y = y0 - rowH * per;
    rect(page, L, fr.y, R - L, y0 - fr.y, { stroke: LINE, width: 0.5 });
    if (two) vline(page, L + colW, y0, fr.y, LINE, 0.5);
    fr.y -= 6;
  }

  // motor
  bar(fr, f, 'MOTOR', 'left');
  grid(fr, f, [
    [['Rated power', 'kW', v(m.kw, 2)], ['Speed', '1/min', v(m.rpm, 0)]],
    [['Electric voltage', '', m.voltage || (m.phase === 1 ? '1~ 230 V' : '3~ 400 V')], ['Electric current', 'A', v(m.current, 2)]],
    [['Motor efficiency', '%', v(m.motorEff, 1)], ['Power factor cos φ'.replace('φ', 'phi'), '', v(m.cosPhi, 2)]],
    [['Motor size', '', v(m.motorSize, 0)], ['Input power P1 (duty)', 'kW', v(sel.p1, 2)]],
  ]);
  const { page, L } = fr;
  const note =
    'Selection from the Franklin Electric catalogue performance data (tolerances ISO 9906). Efficiency, NPSH and power at the duty point are read from the catalogue curves.';
  const w = fitWrap(f.ital, note, 7.8, fr.R - L);
  w.lines.slice(0, 2).forEach((ln, i) => drawText(page, ln, { x: L, y: fr.y - 4 - i * 9.5, size: w.size, font: f.ital, color: C.muted }));
}

const titleCase = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bEn(\d)/, 'EN$1');

/* ------------------------------------------------------------------ */
/* Page 2 – Performance curves                                         */
/* ------------------------------------------------------------------ */
function niceStep(range, n) {
  const raw = range / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const r = raw / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}
function axis(max, n) {
  const step = niceStep(max || 1, n);
  return { max: Math.ceil((max || 1) / step - 1e-9) * step, step };
}

function curvesPage(doc, ctx, o, fluid) {
  const { f } = ctx;
  const { sel, duty, cat } = o;
  const m = sel.model;
  const s = curveSummary(m, fluid);
  const fr = frame(doc, ctx, 'Performance curves', 2);
  const { page, L, R } = fr;

  // summary table (left) + info (right)
  const top = fr.y;
  const tw = (R - L) * 0.52;
  const head = [
    ['Flow', 'Min.', 'm³/h', s.qMin],
    ['', 'Max.', 'm³/h', s.qMax],
    ['', 'Duty', 'm³/h', sel.op.q],
    ['Head', 'H(Q=0)', 'm', s.shutOff],
    ['', 'Duty', 'm', sel.op.h],
    ['Shaft power P2', 'Duty', 'kW', sel.p2],
    ['', 'Max.', 'kW', s.p2Max],
    ['', 'Motor', 'kW', m.kw],
  ];
  const cw = tw / head.length;
  rect(page, L, top - 44, tw, 44, { stroke: LINE, width: 0.5 });
  drawText(page, `Series ${cat?.series || ''}`, { x: L + 3, y: top - 9, size: 8.4, font: f.bold });
  head.forEach(([g, sub, unit, val], i) => {
    const x = L + cw * i + cw / 2;
    if (g) drawText(page, g, { x: L + cw * i + 3, y: top - 19, size: 7.8, font: f.bold });
    drawText(page, sub, { x, y: top - 28, size: 7.4, font: f.reg, align: 'center', color: C.muted });
    drawText(page, unit, { x, y: top - 35, size: 7.2, font: f.reg, align: 'center', color: C.muted });
    drawText(page, v(val, 2), { x, y: top - 42.5, size: 8.2, font: f.bold, align: 'center' });
  });
  hline(page, L, L + tw, top - 12, GRID, 0.4);
  const info = [
    ['Pump type', m.name],
    ['Design', titleCase(cat?.type || '')],
    ['Frequency', `${cat?.freq || 50} Hz`],
    ['Speed', `${v(m.rpm, 0)} 1/min`],
  ];
  const ix = L + tw + 8;
  info.forEach(([a, b], i) => {
    const y = top - 10 - i * 11;
    drawText(page, a, { x: ix, y, size: 8.2, font: f.reg });
    drawText(page, b, { x: ix + 86, y, size: 8.2, font: f.reg, maxWidth: R - ix - 90 });
    hline(page, ix, R, y - 3, GRID, 0.4);
  });

  // chart area
  const cTop = top - 56;
  const cBot = fr.bottom + 22;
  const x0 = L + 36;
  const x1 = R - 36;
  const pts = [...m.pts].sort((a, b) => a[0] - b[0]);
  const qAll = [...pts.map((p) => p[0]), ...(m.eff || []).map((p) => p[0]), ...(m.power || []).map((p) => p[0]), sel.op.q * 1.15];
  const X = axis(Math.max(...qAll), 10);
  const sx = (q) => x0 + (q / X.max) * (x1 - x0);
  const [rmin, rmax] = rangeOf(m);

  const panels = [{ key: 'head', title: 'Head', unit: 'H / m', w: 0.44 }];
  if (m.npsh?.length || sel.npsh != null) panels.push({ key: 'npsh', title: 'NPSH-values', unit: 'NPSH / m', w: 0.15 });
  panels.push({ key: 'eff', title: 'Hydraulic efficiency', unit: 'η / %'.replace('η', 'Eff'), w: 0.19 });
  panels.push({ key: 'power', title: 'Shaft power P2', unit: 'P2 / kW', w: 0.19 });
  const gap = 8;
  const totW = panels.reduce((a, p) => a + p.w, 0);
  const avail = cTop - cBot - gap * (panels.length - 1);
  let y = cTop;

  // derived series
  const effPts = m.eff?.length ? m.eff : m.power?.length ? derive(m, 'eff', fluid) : [];
  const powPts = m.power?.length ? m.power : derive(m, 'power', fluid);
  const series = { head: pts, npsh: m.npsh || [], eff: effPts, power: powPts };
  const dutyY = { head: sel.op.h, npsh: sel.npsh, eff: sel.eff, power: sel.p2 };

  panels.forEach((p, idx) => {
    const h = (avail * p.w) / totW;
    const yb = y - h;
    const data = series[p.key].filter((q) => q[1] != null && Number.isFinite(q[1]));
    let maxY = Math.max(...data.map((d) => d[1]), dutyY[p.key] || 0, p.key === 'head' ? Number(duty.head) : 0) * 1.08;
    let minY = 0;
    const lo = p.key === 'power' && data.length ? Math.min(...data.map((d) => d[1])) * 0.8 : 0;
    let Y = axis(maxY - lo, p.key === 'head' ? 10 : 4);
    if (lo > 0) {
      minY = Math.floor(lo / Y.step) * Y.step;
      Y = { step: Y.step, max: Math.ceil((maxY - minY) / Y.step - 1e-9) * Y.step };
    }
    const ymax = minY + Y.max;
    const sy = (val) => yb + ((val - minY) / (ymax - minY)) * h;

    // grid
    rect(page, x0, yb, x1 - x0, h, { stroke: LINE, width: 0.6 });
    for (let q = X.step / 2; q < X.max - 1e-9; q += X.step / 2) vline(page, sx(q), yb, yb + h, Math.abs((q / X.step) % 1) < 1e-6 ? GRID : GRID2, 0.4);
    for (let t = minY; t <= ymax + 1e-9; t += Y.step) {
      if (t > minY && t < ymax - 1e-9) hline(page, x0, x1, sy(t), GRID, 0.4);
      drawText(page, v(t, 2), { x: x0 - 3, y: sy(t) - 2.6, size: 7, font: f.reg, align: 'right' });
      if (p.key === 'head') drawText(page, v((t * fluid.density * 9.80665) / 1e5, 2), { x: x1 + 3, y: sy(t) - 2.6, size: 7, font: f.reg });
    }
    const tw0 = f.bold.widthOfTextAtSize(clean(p.title), 8);
    rect(page, x0 + 1, yb + h - 12, tw0 + f.ital.widthOfTextAtSize(clean(p.unit), 7.6) + 14, 11, { fill: C.white });
    drawText(page, p.title, { x: x0 + 4, y: yb + h - 9, size: 8, font: f.bold });
    drawText(page, p.unit, { x: x0 + 10 + tw0, y: yb + h - 9, size: 7.6, font: f.ital, color: C.muted });
    if (p.key === 'head') {
      rect(page, x1 - 44, yb + h - 12, 43, 11, { fill: C.white });
      drawText(page, 'dp / bar', { x: x1 - 4, y: yb + h - 9, size: 7.6, font: f.ital, color: C.muted, align: 'right' });
    }

    // system curve on the head panel
    if (p.key === 'head') {
      const hg = Number(duty.hgeo) || 0;
      const k = (Number(duty.head) - hg) / Number(duty.flow) ** 2;
      const sys = [];
      for (let i = 0; i <= 40; i++) {
        const q = (X.max * i) / 40;
        const hv = hg + k * q * q;
        if (hv > ymax) break;
        sys.push([q, hv]);
      }
      polyline(page, sys.map(([q, hv]) => [sx(q), sy(hv)]), rgb(0.15, 0.15, 0.15), 0.6);
    }

    // curve: solid inside the application range, dashed outside
    const inR = data.filter((d) => d[0] >= rmin - 1e-6 && d[0] <= rmax + 1e-6);
    const yAt = (x) => interp(data, x);
    const left = data.filter((d) => d[0] < rmin);
    const right = data.filter((d) => d[0] > rmax);
    if (left.length && yAt(rmin) != null) left.push([rmin, yAt(rmin)]);
    if (right.length && yAt(rmax) != null) right.unshift([rmax, yAt(rmax)]);
    const map = (arr) => arr.map(([q, val]) => [sx(q), sy(Math.max(minY, Math.min(ymax, val)))]);
    polyline(page, map(withEnds(inR, data, rmin, rmax)), CURVE, 1.6);
    polyline(page, map(left), CURVE, 0.8, [3, 2]);
    polyline(page, map(right), CURVE, 0.8, [3, 2]);

    // duty point
    const dv = dutyY[p.key];
    if (dv != null && Number.isFinite(dv)) {
      const px = sx(sel.op.q);
      const py = sy(Math.max(minY, Math.min(ymax, dv)));
      hline(page, x0, x1, py, DUTY, 0.7);
      page.drawCircle({ x: px, y: py, size: 2.4, color: C.white, borderColor: rgb(0.1, 0.1, 0.1), borderWidth: 0.8 });
      tag(page, f, v(dv, 2), x0 - 1, py, 'left');
      if (p.key === 'head') {
        tag(page, f, v((dv * fluid.density * 9.80665) / 1e5, 3), x1 + 1, py, 'right');
        drawText(page, `Eff. ${v(sel.eff, 1)}%`, { x: px + 6, y: py + 5, size: 7.6, font: f.reg, color: CURVE });
        // requested duty
        const rx = sx(Number(duty.flow));
        const ry = sy(Number(duty.head));
        page.drawLine({ start: { x: rx - 3, y: ry - 3 }, end: { x: rx + 3, y: ry + 3 }, color: RED, thickness: 0.9 });
        page.drawLine({ start: { x: rx - 3, y: ry + 3 }, end: { x: rx + 3, y: ry - 3 }, color: RED, thickness: 0.9 });
        drawText(page, 'A1', { x: rx + 2, y: ry - 11, size: 7.2, font: f.bold });
        // application range
        const ax0 = sx(rmin);
        const ax1 = sx(rmax);
        const ay = yb + 5;
        hline(page, ax0, ax1, ay + 3, RED, 0.6);
        vline(page, ax0, ay, ay + 6, RED, 0.9);
        vline(page, ax1, ay, ay + 6, RED, 0.9);
        const lab = 'Application range';
        const lw = f.reg.widthOfTextAtSize(lab, 7.4);
        if (ax1 - ax0 > lw + 8) {
          rect(page, (ax0 + ax1) / 2 - lw / 2 - 2, ay - 1, lw + 4, 9, { fill: C.white });
          drawText(page, lab, { x: (ax0 + ax1) / 2, y: ay + 0.6, size: 7.4, font: f.reg, align: 'center', color: RED });
        }
      }
      vline(page, px, yb, yb + h, rgb(0.2, 0.2, 0.2), 0.5);
    }
    y = yb - gap;
    if (idx === panels.length - 1) {
      for (let q = 0; q <= X.max + 1e-9; q += X.step) drawText(page, v(q, 2), { x: sx(q), y: yb - 9, size: 7, font: f.reg, align: 'center' });
      drawText(page, 'Q / m³/h', { x: x1, y: yb - 18, size: 7.6, font: f.ital, align: 'right' });
      tag(page, f, v(sel.op.q, 2), sx(sel.op.q), yb - 10, 'bottom');
    }
  });
  drawText(page, 'Hydraulic characteristics according to the Franklin Electric catalogue; tolerances to ISO 9906.', {
    x: L,
    y: fr.bottom - 2,
    size: 7.4,
    font: f.ital,
    color: C.muted,
  });
}

function withEnds(inR, data, rmin, rmax) {
  const a = [...inR];
  const yAt = (x) => interp(data, x);
  if (a.length && a[0][0] > rmin && yAt(rmin) != null) a.unshift([rmin, yAt(rmin)]);
  if (a.length && a[a.length - 1][0] < rmax && yAt(rmax) != null) a.push([rmax, yAt(rmax)]);
  return a;
}

function derive(m, what, fluid) {
  const src = what === 'eff' ? m.power : m.eff;
  return (src || [])
    .map(([q]) => {
      const h = interp(m.pts, q);
      if (h == null || q <= 0) return null;
      const d = dutyValues(m, q, h, fluid);
      return [q, what === 'eff' ? d.eff : d.p2];
    })
    .filter((p) => p && p[1] != null && Number.isFinite(p[1]));
}

function polyline(page, pts, color, thickness, dashArray) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (a.some((n) => !Number.isFinite(n)) || b.some((n) => !Number.isFinite(n))) continue;
    page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, color, thickness, dashArray });
  }
}

/** Green value tag on an axis (sample style). */
function tag(page, f, text, x, y, side) {
  const size = 7.2;
  const w = f.reg.widthOfTextAtSize(clean(text), size) + 5;
  const h = 9.5;
  let bx = side === 'left' ? x - w : side === 'right' ? x : x - w / 2;
  let by = side === 'bottom' ? y - h + 7 : y - h / 2;
  rect(page, bx, by, w, h, { fill: C.white, stroke: DUTY, width: 0.8 });
  drawText(page, text, { x: bx + w / 2, y: by + 2.6, size, font: f.reg, align: 'center' });
}

/* ------------------------------------------------------------------ */
/* Page 3 – Types of installation (dimensions)                         */
/* ------------------------------------------------------------------ */
async function installPage(doc, ctx, o) {
  const { f } = ctx;
  const m = o.sel.model;
  const fr = frame(doc, ctx, 'Types of installation', 3, A4L);
  const { page, L, R } = fr;
  const top = fr.y;
  const bot = fr.bottom;
  const pw = 230;
  const px = R - pw;
  rect(page, L, bot, R - L, top - bot, { stroke: LINE, width: 0.6 });
  vline(page, px, top, bot, LINE, 0.6);

  // drawing
  const box = { x: L + 8, y: bot + 18, w: px - L - 16, h: top - bot - 26 };
  let drawn = false;
  if (o.drawing?.bytes) {
    try {
      const img = /png/i.test(o.drawing.type) ? await doc.embedPng(o.drawing.bytes) : await doc.embedJpg(o.drawing.bytes);
      const sc = Math.min(box.w / img.width, box.h / img.height);
      page.drawImage(img, { x: box.x + (box.w - img.width * sc) / 2, y: box.y + (box.h - img.height * sc) / 2, width: img.width * sc, height: img.height * sc });
      drawn = true;
    } catch {
      /* ignore */
    }
  }
  if (!drawn) {
    drawText(page, 'Dimensional drawing: see the Franklin Electric catalogue', { x: box.x + box.w / 2, y: box.y + box.h / 2 + 6, size: 10, font: f.ital, align: 'center', color: C.muted });
    if (m.dimsPage) drawText(page, `(catalogue page ${m.dimsPage})`, { x: box.x + box.w / 2, y: box.y + box.h / 2 - 8, size: 9, font: f.ital, align: 'center', color: C.muted });
  }
  drawText(page, drawn && m.dimsPage ? `not to scale – catalogue page ${m.dimsPage}` : 'not to scale', { x: L + 6, y: bot + 6, size: 7.6, font: f.reg });

  // right panel
  let y = top;
  const head = (t) => {
    rect(page, px, y - 14, pw, 14, { fill: C.navy });
    drawText(page, t, { x: px + 6, y: y - 10.2, size: 9, font: f.bold, color: C.white });
    y -= 14;
  };
  const dims = { ...(m.dims || {}) };
  head('Inlet / outlet');
  const ports = [
    ['Suction port', dims.DNA != null ? `DN${dims.DNA}` : '–'],
    ['Discharge port', dims.DNM != null ? `DN${dims.DNM}` : '–'],
  ];
  y -= 4;
  drawText(page, ports[0][0], { x: px + 10, y: y - 9, size: 8.4, font: f.reg });
  drawText(page, ports[1][0], { x: px + pw / 2 + 4, y: y - 9, size: 8.4, font: f.reg });
  drawText(page, ports[0][1], { x: px + 10, y: y - 20, size: 8.4, font: f.reg });
  drawText(page, ports[1][1], { x: px + pw / 2 + 4, y: y - 20, size: 8.4, font: f.reg });
  y -= 28;
  head('Dimensions                [mm] / [kg]');
  y -= 6;
  delete dims.DNA;
  delete dims.DNM;
  const rows = Object.entries(dims).map(([k, val]) => [k, val]);
  if (m.weight != null) rows.push(['Electric pump weight', m.weight]);
  const rowH = Math.min(11.5, (y - bot - 10) / Math.max(rows.length, 1));
  rows.forEach(([k, val], i) => {
    const ry = y - rowH * (i + 1);
    if (i % 2 === 1) rect(page, px + 1, ry - 2.5, pw - 2, rowH, { fill: C.zebra });
    drawText(page, truncate(f.reg, k, 8.4, pw - 70), { x: px + 10, y: ry, size: 8.4, font: f.reg });
    drawText(page, v(val, 1), { x: R - 10, y: ry, size: 8.4, font: f.reg, align: 'right' });
  });
}
