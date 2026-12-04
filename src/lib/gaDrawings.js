// GA Drawings: Greenland's standard pump-set drawing sets (bundled in public/ga-drawings) are
// picked from the user's inputs and re-titled for the project.
//
// The drawings are CAD exports where all text is outlined vector paths, so nothing can be edited
// in place: every field is covered with a white box and the new text printed on top. The sheets
// are A4 portrait pages with the drawing turned 90° (landscape A4 content). All positions below
// are in landscape points measured from the TOP-LEFT of the turned drawing: [x0, y0, x1, y1].
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix } from 'pdf-lib';
import { clean } from './pdf/theme.js';

export const APPS = {
  booster: { label: 'Booster pump set', word: 'BOOSTER' },
  transfer: { label: 'Transfer pump set', word: 'TRANSFER' },
  sump: { label: 'Sump pump set', word: 'SUMP' },
  submersible: { label: 'Submersible pump set', word: 'SUBMERSIBLE' },
};
export const PANELS = { normal: 'Normal control panel (DOL)', vfd: 'VFD control panel (PLC)' };
export const CONFIGS = ['1D+1S', '2D+1S', '3D+1S', '1D+1S/A', '2D', '1D'];

/* ---------- Library (page ranges of the original DRAWING_LIBRARY.pdf) ---------- */
// Legend boxes: text of the GA legend line, e.g. SUCTION LINE 2" (sl), DELIVERY LINE 1.5" (dl),
// PRESSURE VESSEL 60LTR (pv). dims: existing dimension labels on the GA (L = front length,
// W = side width, H = overall height).
export const DRAWING_SETS = [
  { id: 'bst-075-1p-24', app: 'booster', panel: 'normal', config: '1D+1S', kw: 0.75, phase: 1, suction: 1.25, discharge: 1, pv: 24, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [72, 36, 203, 43], sl: [70.5, 69.5, 170.5, 76], dl: [70.5, 89.5, 156.5, 96] } },
  { id: 'bst-075-1p-60', app: 'booster', panel: 'normal', config: '1D+1S', kw: 0.75, phase: 1, suction: 1.25, discharge: 1, pv: 60, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [76.5, 43, 224, 51.5], sl: [75, 81.5, 190, 89.5], dl: [75, 101, 174, 109] } },
  { id: 'bst-3-3p-200', app: 'booster', panel: 'normal', config: '1D+1S', kw: 3, phase: 3, suction: 2, discharge: 1.5, pv: 200, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [76, 40, 223, 48.5], sl: [74.5, 78, 170.5, 86], dl: [74.5, 97.5, 182, 105] } },
  { id: 'bst-4-3p-500', app: 'booster', panel: 'normal', config: '1D+1S', kw: 4, phase: 3, suction: 2, discharge: 1.5, pv: 500, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [73.5, 31.5, 212, 39.5], sl: [72, 67.5, 162.5, 74.5], dl: [72, 85.5, 173, 92.5] } },
  { id: 'bstv-22-3p-24', app: 'booster', panel: 'vfd', config: '1D+1S', kw: 2.2, phase: 3, suction: 2, discharge: 2, pv: 24, material: 'SS', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [80.5, 46, 173.5, 53.5], dl: [80.5, 66, 175, 73], pv: [81, 170.5, 221.5, 178.3] } },
  { id: 'bstv-4-3p-60', app: 'booster', panel: 'vfd', config: '1D+1S', kw: 4, phase: 3, suction: 2, discharge: 2, pv: 60, material: 'SS 316', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [68, 43.5, 165, 51], dl: [68, 62.5, 164, 70], pv: [69, 169.2, 211.5, 177.3] },
    dims: { L: [613.5, 510.5, 632.5, 515], W: [330, 510.5, 347, 515], H: [476, 394.5, 494, 399.5] } },
  { id: 'trf-3-3p-2x15', app: 'transfer', panel: 'normal', config: '1D+1S', kw: 3, phase: 3, suction: 2, discharge: 1.5, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [66.5, 56, 152.5, 63], dl: [66.5, 74.5, 162.5, 81.5] } },
  { id: 'trf-55-3p-2x15', app: 'transfer', panel: 'normal', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 1.5, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [79.5, 67.5, 183.5, 76], dl: [79.5, 89, 195.5, 97.5] } },
  { id: 'trf-55-3p-2x2', app: 'transfer', panel: 'normal', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 2, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [81, 78, 175, 85.5], dl: [81, 101.5, 176, 109] } },
  { id: 'trf-55-3p-2x2-316', app: 'transfer', panel: 'normal', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 2, material: 'SS 316', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [74.5, 79, 169, 87], dl: [74.5, 103, 170, 110.5] },
    dims: { L: [619.5, 499.3, 636.5, 504], W: [375.5, 499.3, 394, 504] } },
  { id: 'smp-037-1p', app: 'sump', panel: 'normal', config: '1D+1S', kw: 0.37, phase: 1, pages: ['panel', 'wiring'] },
  { id: 'smp-15-1p', app: 'sump', panel: 'normal', config: '1D+1S', kw: 1.5, phase: 1, pages: ['panel', 'wiring'] },
  { id: 'sub-16-3p', app: 'submersible', panel: 'normal', config: '1D+1S/A', kw: 1.6, phase: 3, pages: ['panel', 'wiring'] },
].map((s) => ({ ...s, file: `ga-drawings/${s.id}.pdf` }));

export const PAGE_LABEL = { ga: 'General arrangement', panel: 'Control panel layout', wiring: 'Wiring diagram', power: 'Power diagram', control: 'Control circuit', plc: 'PLC wiring' };

export const setLabel = (s) =>
  `${APPS[s.app].word} ${s.config} · ${s.kw} kW ${s.phase === 1 ? '1Ph' : '3Ph'}${s.suction ? ` · ${inch(s.suction)}×${inch(s.discharge)}` : ''}${s.pv ? ` · ${s.pv} L PV` : ''}${s.material === 'SS 316' ? ' · SS316' : ''} · ${s.panel === 'vfd' ? 'VFD' : 'DOL'} (${s.pages.length} pp)`;

/* ---------- Inputs ---------- */
export const defaultGaInputs = () => ({
  app: 'booster',
  panel: 'normal',
  config: '1D+1S',
  pumpName: '',
  kw: '',
  phase: '3',
  suction: '',
  discharge: '',
  pv: '',
  material: 'SS',
  L: '',
  W: '',
  H: '',
  weight: '',
  projectName: '',
  client: '',
  refNo: '',
  jobNo: '',
  qty: '01',
  date: new Date().toISOString().slice(0, 10),
  drawnBy: '',
  checkedBy: '',
  approvedBy: '',
  setId: '', // '' = automatic
  titleOverride: '',
});

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const inch = (v) => `${Number(v)}"`;
const fmtInch = (v) => {
  const n = num(v);
  return n == null ? String(v || '').trim() : `${+n.toFixed(2)}"`;
};

/** Parse '2D+1S', '1D+1S/A' … into words for the title. */
export function configWords(cfg) {
  const m = /^(\d+)D(?:\+(\d+)S(\/A)?)?$/i.exec(String(cfg || '').replace(/\s+/g, ''));
  if (!m) return String(cfg || '').toUpperCase();
  const d = `${m[1]}DUTY`;
  if (!m[2]) return d;
  return `${d}+${m[2]}STANDBY${m[3] ? '/ASSIST' : ''}`;
}

/** Rank the library sets for the inputs: application and panel first, then configuration, phase, kW, sizes, vessel. */
export function rankSets(inp, sets = DRAWING_SETS) {
  const kw = num(inp.kw);
  const sx = num(inp.suction);
  const dx = num(inp.discharge);
  const pv = num(inp.pv);
  const ph = Number(inp.phase) || 3;
  return sets
    .map((s) => {
      const notes = [];
      let score = 0;
      if (s.app !== inp.app) {
        const near = (s.app === 'sump' && inp.app === 'submersible') || (s.app === 'submersible' && inp.app === 'sump');
        score += near ? 400 : 5000;
        notes.push(`drawn as ${APPS[s.app].label.toLowerCase()}`);
      }
      if (s.panel !== inp.panel) {
        score += 1000;
        notes.push(s.panel === 'vfd' ? 'drawing has a VFD panel' : 'drawing has a normal (DOL) panel');
      }
      if (s.config !== inp.config) {
        score += 200;
        notes.push(`graphics show ${s.config}`);
      }
      if (s.phase !== ph) score += 60;
      if (kw != null) score += Math.abs(Math.log((kw + 0.1) / (s.kw + 0.1))) * 40;
      if (sx != null && s.suction) score += Math.abs(sx - s.suction) * 20;
      if (dx != null && s.discharge) score += Math.abs(dx - s.discharge) * 20;
      if (inp.app === 'booster' && pv != null && s.pv) score += Math.abs(Math.log(pv / s.pv)) * 8;
      if (inp.material && s.material && inp.material !== s.material) score += 2;
      return { set: s, score, notes, exact: notes.length === 0 };
    })
    .sort((a, b) => a.score - b.score);
}

export function pickSet(inp) {
  const ranked = rankSets(inp);
  if (inp.setId) {
    const r = ranked.find((x) => x.set.id === inp.setId);
    if (r) return { ...r, manual: true, ranked };
  }
  return { ...ranked[0], manual: false, ranked };
}

/** Title lines for the title block (line 1: application + configuration; line 2: pump / electrical; line 3: manifolds). */
export function titleLines(inp) {
  if (String(inp.titleOverride || '').trim()) return inp.titleOverride.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
  const app = APPS[inp.app]?.word || 'PUMP';
  const l1 = `${app} PUMPSET(${configWords(inp.config)})${inp.panel === 'vfd' ? ' WITH VFD' : ''}`;
  const kw = num(inp.kw);
  const elec = [kw != null ? `${+kw.toFixed(2)}KW` : '', Number(inp.phase) === 1 ? '1PH,220/240V' : '3PH,380/415V', '50Hz'].filter(Boolean).join(', ');
  const l2 = [String(inp.pumpName || '').trim().toUpperCase(), elec].filter(Boolean).join(' - ');
  const s = fmtInch(inp.suction);
  const d = fmtInch(inp.discharge);
  const pv = num(inp.pv);
  let l3 = '';
  if (s || d) l3 = `${s || '-'}X${d || '-'} ${inp.material || 'SS'} MANIFOLDS`;
  if (inp.app === 'booster' && pv) l3 = `${l3 ? `${l3} ` : ''}WITH ${pv} LTR P.V`;
  return [l1, l2, l3].filter(Boolean);
}

const fmtDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${+m[3]}.${+m[2]}.${m[1]}` : String(iso || '');
};

/* ---------- Title block (same template on every sheet) ---------- */
const TB = {
  ref: [366, 530, 462, 538.2],
  job: [508.3, 530, 535, 538.2],
  qty: [573.8, 530, 601.5, 538.2],
  rows: [538.5, 547.5, 557, 566, 575, 584], // top of rows 2..6 (row bottoms = next top; last ends 584)
  rowEnd: 584,
  labelX: [272.5, 358.5],
  valueX: [366, 601.5],
  title: [[630, 527.8, 835.6, 556.6], [605, 537, 630.2, 556.6]],
  titleX: [606, 835],
  date: [712.3, 575.8, 767.2, 583.4],
  page: [795.8, 584.8, 835.7, 592.4],
  names: { drawnBy: [649.8, 566.8, 710.8, 574.4], checkedBy: [649.8, 575.8, 710.8, 583.4], approvedBy: [649.8, 584.8, 710.8, 592.4] },
};

/* ---------- PDF ---------- */
const PH = 595; // landscape height (portrait page width)
const PW = 842;

function sheetWriter(page, fonts) {
  // Landscape drawing space: x right, y up, origin bottom-left of the turned drawing.
  const ops = [];
  const begin = () => page.pushOperators(pushGraphicsState(), concatTransformationMatrix(0, -1, 1, 0, 0, PW));
  const end = () => page.pushOperators(popGraphicsState());
  const white = ([x0, y0, x1, y1]) => page.drawRectangle({ x: x0, y: PH - y1, width: x1 - x0, height: y1 - y0, color: rgb(1, 1, 1) });
  /** Text with its baseline at y (top-down) – shrinks to fit maxW. */
  const text = (s, x, y, { size = 7, bold = true, maxW, align = 'left', color = rgb(0, 0, 0) } = {}) => {
    const str = clean(String(s ?? ''));
    if (!str) return;
    const f = bold ? fonts.bold : fonts.reg;
    let sz = size;
    if (maxW) while (sz > 3.5 && f.widthOfTextAtSize(str, sz) > maxW) sz -= 0.2;
    const w = f.widthOfTextAtSize(str, sz);
    const xx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    page.drawText(str, { x: xx, y: PH - y, size: sz, font: f, color });
  };
  const line = (x0, y0, x1, y1, t = 0.6) => page.drawLine({ start: { x: x0, y: PH - y0 }, end: { x: x1, y: PH - y1 }, thickness: t, color: rgb(0, 0, 0) });
  /** Replace a text box: white out, then write in the same height. */
  const replace = (box, s, { pad = 0.8, size, align = 'left', maxW } = {}) => {
    const [x0, y0, x1, y1] = box;
    white([x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
    const cap = y1 - y0;
    const sz = size || cap / 0.72;
    const x = align === 'center' ? (x0 + x1) / 2 : x0;
    text(s, x, y1, { size: sz, align, maxW });
  };
  return { begin, end, white, text, line, replace, ops };
}

/**
 * Build the drawing set PDF.
 * @param {Uint8Array|ArrayBuffer} srcBytes – the library set PDF
 * @param {object} set – entry of DRAWING_SETS
 * @param {object} inp – inputs (defaultGaInputs shape)
 */
export async function buildGaDrawing(srcBytes, set, inp) {
  const doc = await PDFDocument.load(srcBytes);
  const fonts = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const pages = doc.getPages();
  const n = pages.length;
  const lines = titleLines(inp);
  const dimL = num(inp.L);
  const dimW = num(inp.W);
  const dimH = num(inp.H);
  const wt = num(inp.weight);
  const hasDims = [dimL, dimW, dimH, wt].some((v) => v != null);

  pages.forEach((page, i) => {
    const w = sheetWriter(page, fonts);
    w.begin();

    /* title block */
    w.white(TB.ref);
    w.text(inp.refNo, TB.ref[0] + 2, TB.ref[3] - 0.8, { size: 6.6, maxW: TB.ref[2] - TB.ref[0] - 3 });
    w.white(TB.job);
    w.text(inp.jobNo, TB.job[0] + 1.5, TB.job[3] - 0.8, { size: 6.2, maxW: TB.job[2] - TB.job[0] - 2.5 });
    if (String(inp.qty || '').trim()) {
      w.white(TB.qty);
      w.text(inp.qty, TB.qty[0] + 4, TB.qty[3] - 0.8, { size: 6.6, maxW: TB.qty[2] - TB.qty[0] - 5 });
    }
    const rows = [
      ['PROJECT', inp.projectName],
      ['CLIENT', inp.client],
      ['PUMP MODEL', inp.pumpName],
      ['CONFIGURATION', `${configWords(inp.config)}${inp.panel === 'vfd' ? ' - VFD PANEL' : ''}`],
      ['SUCTION / DISCHARGE', inp.suction || inp.discharge ? `${fmtInch(inp.suction) || '-'} / ${fmtInch(inp.discharge) || '-'}` : ''],
    ];
    rows.forEach(([label, value], r) => {
      if (!String(value || '').trim()) return;
      const top = TB.rows[r];
      const bot = TB.rows[r + 1] ?? TB.rowEnd;
      w.white([TB.labelX[0], top + 0.8, TB.labelX[1], bot - 0.8]);
      w.white([TB.valueX[0], top + 0.8, TB.valueX[1], bot - 0.8]);
      w.text(label, TB.labelX[0] + 2, bot - 2.4, { size: 6.4, maxW: TB.labelX[1] - TB.labelX[0] - 4 });
      w.text(String(value).toUpperCase(), TB.valueX[0] + 2, bot - 2.4, { size: 6.4, maxW: TB.valueX[1] - TB.valueX[0] - 4 });
    });

    TB.title.forEach((b) => w.white(b));
    const tw = TB.titleX[1] - TB.titleX[0];
    if (lines.length <= 2) {
      w.text(lines[0], 733, 536.2, { size: 7, align: 'center', maxW: 200 });
      if (lines[1]) w.text(lines[1], (TB.titleX[0] + TB.titleX[1]) / 2, 548.8, { size: 7, align: 'center', maxW: tw - 4 });
    } else {
      w.text(lines[0], 733, 535.4, { size: 6.4, align: 'center', maxW: 200 });
      w.text(lines[1], (TB.titleX[0] + TB.titleX[1]) / 2, 545, { size: 6.2, align: 'center', maxW: tw - 4 });
      w.text(lines[2], (TB.titleX[0] + TB.titleX[1]) / 2, 554, { size: 6.2, align: 'center', maxW: tw - 4 });
    }

    if (inp.date) {
      w.white(TB.date);
      w.text(fmtDate(inp.date), (TB.date[0] + TB.date[2]) / 2, TB.date[3] - 0.6, { size: 6.4, align: 'center' });
    }
    for (const k of ['drawnBy', 'checkedBy', 'approvedBy']) {
      if (!String(inp[k] || '').trim()) continue;
      const b = TB.names[k];
      w.white(b);
      w.text(String(inp[k]).toUpperCase(), (b[0] + b[2]) / 2, b[3] - 0.6, { size: 6.2, align: 'center', maxW: b[2] - b[0] - 2 });
    }
    w.white(TB.page);
    w.text(`${i + 1}/${n}`, (TB.page[0] + TB.page[2]) / 2, TB.page[3] - 0.6, { size: 6.4, align: 'center' });

    /* general arrangement: legend sizes + dimensions */
    if (set.pages[i] === 'ga') {
      const lg = set.legend || {};
      if (lg.sl && String(inp.suction || '').trim()) w.replace(lg.sl, `SUCTION LINE  ${fmtInch(inp.suction)}`);
      if (lg.dl && String(inp.discharge || '').trim()) w.replace(lg.dl, `DELIVERY LINE ${fmtInch(inp.discharge)}`);
      if (lg.pv && num(inp.pv)) w.replace(lg.pv, `PRESSURE VESSEL ${num(inp.pv)}LTR`);
      const dm = set.dims || {};
      const put = (box, v) => box && v != null && w.replace(box, `${v}MM`, { pad: 0.6, align: 'center', size: (box[3] - box[1]) / 0.7 });
      put(dm.L, dimL);
      put(dm.W, dimW);
      put(dm.H, dimH);
      if (hasDims) {
        // Dimension table in the free area under the legend / notes (left side of every GA sheet).
        const x0 = 24;
        const x1 = 148;
        const rowsD = [
          ['LENGTH (L)', dimL != null ? `${dimL} mm` : ''],
          ['WIDTH (W)', dimW != null ? `${dimW} mm` : ''],
          ['HEIGHT (H)', dimH != null ? `${dimH} mm` : ''],
          ['WEIGHT (approx.)', wt != null ? `${wt} kg` : ''],
        ].filter(([, v]) => v);
        const rh = 10;
        const y0 = 300;
        const y1 = y0 + rh * (rowsD.length + 1);
        w.white([x0, y0, x1, y1]);
        w.line(x0, y0, x1, y0);
        w.line(x0, y1, x1, y1);
        w.line(x0, y0, x0, y1);
        w.line(x1, y0, x1, y1);
        w.text('OVERALL DIMENSIONS', (x0 + x1) / 2, y0 + 7.2, { size: 6.4, align: 'center' });
        rowsD.forEach(([k, v], r) => {
          const top = y0 + rh * (r + 1);
          w.line(x0, top, x1, top, 0.4);
          w.text(k, x0 + 3, top + 7.2, { size: 6, bold: false });
          w.text(v, x1 - 3, top + 7.2, { size: 6.2, align: 'right' });
        });
        w.line(x0 + 72, y0 + rh, x0 + 72, y1, 0.4);
      }
    }
    w.end();
  });
  doc.setTitle(clean(`${lines[0]} - ${inp.projectName || 'GA drawing'}`));
  doc.setProducer('Greenland Pump Engineering Suite');
  return doc.save({ useObjectStreams: true });
}

export const gaFileName = (inp) => `GA_${(APPS[inp.app]?.word || 'PUMP').toLowerCase()}_${String(inp.config || '').replace(/[^\w]+/g, '')}_${String(inp.projectName || 'drawing').trim() || 'drawing'}`;
