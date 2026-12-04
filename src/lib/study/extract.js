// Drawing Study – extraction: OCR result of each sheet → structured study document (schema.js).
// Pure functions (no browser APIs), so the same code runs in the app and in the self-test.
import { CODES, MIN_CONF, field, emptyStudy, collectIssues } from './schema.js';
import { groupLines } from './ocr.js';
import { TITLE_BLOCK_TOP } from './template.js';

const up = (s) => String(s || '').toUpperCase();
const num = (s) => {
  const n = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/* ---------- sheet classification ---------- */
export function classifySheet(lines) {
  const t = up(lines.map((l) => l.text).join('\n'));
  const legend = Object.values(CODES).filter((c) => c.re.test(t)).length;
  if (/ENCLOSURE|GLAND\s*PLATE|DESCRIPTION[\s\S]{0,40}MAKE/.test(t)) return 'panel';
  if (/PROGRAMMABLE|LOGIC\s*CONTROLLER/.test(t) && !/POWER\s*DIAGRAM/.test(t)) return 'plc';
  if (/POWER\s*DIAGRAM|INCOMING/.test(t)) return 'wiring';
  if (/CONTROL\s*(CIRCUIT|DIAGRAM)/.test(t)) return 'control';
  if (legend >= 3) return 'ga';
  return 'other';
}

/* ---------- title block ---------- */
/** Parse the drawing title ("BOOSTER PUMPSET(1DUTY+1STAND BY) / 3KW, 3PH,380/415V,50Hz,2"X1.5" SS MANIFOLDS WITH 200LPV"). */
export function parseTitle(text) {
  const t = up(text).replace(/TITLE\s*:?/, '').replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(/\s+/g, ' ').trim();
  const out = { line1: '', line2: '' };
  const lines = up(text).replace(/TITLE\s*:?/, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  out.line1 = lines[0] || '';
  out.line2 = lines.slice(1).join(' ');
  const app = /(BOOSTER|TRANSFER|CIRCULATION|SUMP|SUBMERSIBLE|FIRE|DRAINAGE)\s*PUMP\s*SET/.exec(t);
  if (app) out.application = app[1];
  const cfg = /\(([^)]*(?:DUTY|STAND)[^)]*)\)/.exec(t);
  if (cfg) Object.assign(out, parseConfig(cfg[1]));
  const kw = /(\d+(?:\.\d+)?)\s*K\s*W/.exec(t);
  if (kw) out.kw = num(kw[1]);
  const ph = /\b([13])\s*P(?:H)?\b/.exec(t);
  if (ph) out.phase = Number(ph[1]);
  const v = /(\d{3})\s*\/\s*(\d{3})\s*V?/.exec(t);
  if (v) out.voltage = `${v[1]}/${v[2]}V`;
  if (/50\s*H\s*[Z2]/.test(t)) out.freq = 50;
  else if (/60\s*H\s*[Z2]/.test(t)) out.freq = 60;
  const sz = /(\d+(?:\.\d+)?)\s*["']{1,2}\s*[X×]\s*(\d+(?:\.\d+)?)\s*["']{0,2}/.exec(t);
  if (sz) {
    out.suction = num(sz[1]);
    out.discharge = num(sz[2]);
  }
  const mat = /(SS\s*316|SS\s*304|S\.\s*S|SS|COPPER|GI|MS|U?PVC|CPVC|HDPE)\s*MANIFOLD/.exec(t);
  if (mat) out.material = mat[1].replace(/\s+/g, ' ').replace(/^S\.\s*S$/, 'SS');
  const pv = /(\d+)\s*(?:LTR|LITERS?|LITRES?|L)\s*(?:P\.?\s*V|PRESSURE)|(\d+)\s*LPV/.exec(t);
  if (pv) out.vesselL = num(pv[1] || pv[2]);
  if (/\bVFD\b|VARIABLE\s*FREQ/.test(t)) out.vfd = true;
  return out;
}

/** "1DUTY+1STAND BY" / "1DUTY+1ASSIST+1STANDBY" / "1DUTY+1STANDBY/ASSIST" → counts + short code. */
export function parseConfig(s) {
  const t = up(s).replace(/\s+/g, '');
  const n = (re) => {
    const m = re.exec(t);
    return m ? Number(m[1]) : 0;
  };
  const duty = n(/(\d+)DUTY/);
  const standby = n(/(\d+)STAND-?BY/);
  const assist = n(/(\d+)ASSIST/);
  const sa = /STAND-?BY\/ASSIST/.test(t);
  if (!duty) return {};
  const config = `${duty}D${assist ? `+${assist}A` : ''}${standby ? `+${standby}S${sa ? '/A' : ''}` : ''}`;
  return { duty, standby, assist, config };
}

/** Short code ("2D+1A+1S", "1D+1S/A") → pump counts. */
export function configCounts(code) {
  const t = up(code).replace(/\s+/g, '');
  const n = (re) => Number(re.exec(t)?.[1] || 0);
  return { duty: n(/(\d+)D/), assist: n(/(\d+)A(?![A-Z])/), standby: n(/(\d+)S/) };
}

const DATE_RE = /(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})/;
const REF_RE = /GL\s*-?\s*([A-Z]{2})\s*-?\s*(?:(\d{2})\s*-?\s*)?(\d{5})\s*-?\s*(S\s*\d+)/;

/* ---------- helpers on lines ---------- */
const lineConf = (l, fromIdx = 0) => {
  const ws = (l.words || []).slice(fromIdx).filter((w) => /[A-Z0-9]/i.test(w.text));
  return ws.length ? Math.min(...ws.map((w) => w.conf)) : l.conf;
};
/** Index of the first word of the phrase matched by `re` (to ignore OCR junk from the legend circle). */
const phraseStart = (l, re) => {
  const ws = l.words || [];
  let start = 0;
  for (let i = 0; i < ws.length; i++) {
    if (re.test(up(ws.slice(i).map((w) => w.text).join(' ')))) start = i;
    else break;
  }
  return start;
};
const drawingArea = (l) => l.y0 < TITLE_BLOCK_TOP - 2 && l.y0 > 9 && l.x0 > 13 && l.x1 < 830;

/** Low-clarity text: word-like OCR results (≥ 4 letters/digits) with poor confidence, merged into regions. */
function lowRegions(words) {
  const bad = words.filter((w) => w.y0 < TITLE_BLOCK_TOP && (w.text.match(/[A-Z0-9]/gi) || []).length >= 4 && w.conf < 55);
  const regs = [];
  for (const w of bad) {
    const r = regs.find((g) => w.x0 < g.x1 + 12 && w.x1 > g.x0 - 12 && w.y0 < g.y1 + 8 && w.y1 > g.y0 - 8);
    if (r) Object.assign(r, { x0: Math.min(r.x0, w.x0), y0: Math.min(r.y0, w.y0), x1: Math.max(r.x1, w.x1), y1: Math.max(r.y1, w.y1), text: `${r.text} ${w.text}` });
    else regs.push({ x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, text: w.text });
  }
  return regs.map((r) => ({ ...r, x0: +r.x0.toFixed(1), y0: +r.y0.toFixed(1), x1: +r.x1.toFixed(1), y1: +r.y1.toFixed(1) }));
}

/* ---------- GA legend ---------- */
export function parseLegend(lines) {
  const items = [];
  for (const l of lines) {
    const t = up(l.text).replace(/[“”″]/g, '"');
    for (const [code, c] of Object.entries(CODES)) {
      const m = c.re.exec(t);
      if (!m) continue;
      if (items.some((i) => i.code === code)) break;
      const rest = t.slice(m.index + m[0].length);
      const it = { code, label: c.label, text: l.text.trim(), conf: lineConf(l, phraseStart(l, c.re)), box: [l.x0, l.y0, l.x1, l.y1].map((v) => +v.toFixed(1)) };
      if (code === 'SL' || code === 'DL') {
        const s = /(\d+(?:\.\d+)?)\s*["']/.exec(rest) || /(\d+(?:\.\d+)?)/.exec(rest);
        it.size = s ? num(s[1]) : null;
      }
      if (code === 'PV') {
        const s = /(\d+)\s*(?:LTR|L\b|LITRE|LITER)/.exec(rest) || /(\d+)/.exec(rest);
        it.litres = s ? num(s[1]) : null;
      }
      items.push(it);
      break;
    }
  }
  return items;
}

/* ---------- panel legend table ---------- */
const COLKEYS = ['sl', 'desc', 'code', 'qty', 'make'];
export function parsePanelTable(lines) {
  const words = lines.flatMap((l) => (l.words || []).map((w) => ({ ...w, band: l.band })));
  const head = words.find((w) => /DESCRIPTION/i.test(w.text));
  if (!head) return { enclosure: null, items: [] };
  const near = (re) => words.filter((w) => re.test(w.text) && Math.abs(w.y0 - head.y0) < 14).sort((a, b) => Math.abs(a.y0 - head.y0) - Math.abs(b.y0 - head.y0))[0];
  const code = near(/CODE/i);
  const qty = near(/QTY/i);
  const make = near(/MAKE/i);
  const sl = near(/^SL/i);
  const legend = words.find((w) => /^LEGEND/i.test(w.text) && w.y0 > head.y1);
  const yEnd = legend ? legend.y0 - 1 : head.y1 + 260;
  const bDesc = sl ? sl.x1 + 3 : head.x0 - 40;
  const bCode = code ? code.x0 - 14 : head.x1 + 60;
  const bQty = qty ? qty.x0 - 3 + (/CODE/i.test(qty.text) ? qty.text.toUpperCase().indexOf('Q') * 4 : 0) : bCode + 30;
  const bMake = qty ? qty.x1 + 6 : make ? make.x0 - 60 : bQty + 20;
  const body = words.filter((w) => w.y0 > Math.max(head.y1, sl?.y1 || 0, code?.y1 || 0) + 3 && w.y1 < yEnd && (w.col ? !w.head : w.x0 > bDesc - 40 && w.x0 < (make ? make.x1 + 120 : 840)));
  // rows: cluster by vertical centre
  const rows = [];
  for (const w of body.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2)) {
    const cy = (w.y0 + w.y1) / 2;
    const r = rows.find((x) => Math.abs(x.cy - cy) < 4.5);
    if (r) r.words.push(w);
    else rows.push({ cy, words: [w] });
  }
  const items = [];
  let enclosure = null;
  for (const r of rows) {
    const col = { sl: [], desc: [], code: [], qty: [], make: [] };
    for (const w of r.words.sort((a, b) => a.x0 - b.x0)) {
      const x = w.x0;
      const k = COLKEYS.includes(w.col) ? w.col : x < bDesc ? 'sl' : x < bCode ? 'desc' : x < bQty ? 'code' : x < bMake ? 'qty' : 'make';
      col[k].push(w);
    }
    let desc = col.desc.map((w) => w.text).join(' ').trim();
    let slNo = col.sl.map((w) => w.text).join('');
    const lead = /^(\d{1,2})\s+(.*)$/.exec(desc);
    if (lead) {
      slNo = slNo || lead[1];
      desc = lead[2];
    }
    if (!/[A-Z]{2}/i.test(desc)) continue;
    const all = [...col.desc, ...col.code, ...col.qty, ...col.make];
    const conf = Math.min(...all.filter((w) => /[A-Z0-9]/i.test(w.text)).map((w) => w.conf));
    const q = col.qty.map((w) => w.text).join('').replace(/[^\d]/g, '');
    const it = {
      sl: slNo.replace(/[^\d]/g, '') || String(items.length + 1),
      desc: desc.replace(/\s+/g, ' '),
      code: col.code.map((w) => w.text).join(' ').replace(/\s+/g, ' ').replace(/\b0L/g, 'OL').replace(/\$/g, 'S'),
      qty: q ? Number(q) : null,
      make: col.make.map((w) => w.text).join(' ').trim(),
      conf,
    };
    it.verify = conf < MIN_CONF || it.qty == null;
    items.push(it);
    const enc = /ENCLOSURE\s*(\d{3,4})\s*[X×]\s*(\d{3,4})\s*[X×]\s*(\d{2,4})/i.exec(desc);
    if (enc) enclosure = field(`${enc[1]}x${enc[2]}x${enc[3]} mm`, conf, 'panel legend');
  }
  return { enclosure, items };
}

/* ---------- wiring cross-checks ---------- */
function wiringFacts(lines) {
  const t = up(lines.map((l) => l.text).join('\n'));
  const pumps = Math.max(0, ...[...t.matchAll(/PUMP\s*-?\s*(\d)/g)].map((m) => Number(m[1])));
  const ph = /MOTOR\s*([13])\s*P/.exec(t) || /([13])\s*PH\s*\+?\s*N/.exec(t);
  const v = /(\d{3})\s*\/\s*(\d{3})\s*V/.exec(t) || /(\d{3})\s*V\s*50/.exec(t);
  return { pumps, phase: ph ? Number(ph[1]) : null, voltage: v ? (v[2] ? `${v[1]}/${v[2]}V` : `${v[1]}V`) : null, vfd: /VARIABLE\s*FREQ|\bVFD/.test(t), plc: /PROGRAMMABLE|PLC/.test(t), starDelta: /STAR[\s-]*DELTA/.test(t) };
}

/* ---------- arrangement (flow path) ---------- */
const BRANCH_SUCTION = ['GV', 'BV', 'BFV', 'ST', 'FC'];
const BRANCH_DELIVERY = ['FC', 'NR', 'GV', 'BV', 'BFV', 'DRV'];

export function deriveArrangement(doc, { hasGa, legend }) {
  const ps = doc.pumpset;
  const app = ps.application.value || '';
  const counts = { duty: ps.duty.value || 0, assist: ps.assist.value || 0, standby: ps.standby.value || 0 };
  const total = counts.duty + counts.assist + counts.standby || doc._wiring?.pumps || 0;
  const roles = [...Array(counts.duty).fill('DUTY'), ...Array(counts.assist).fill('ASSIST'), ...Array(counts.standby).fill(/\/A$/.test(ps.config.value || '') ? 'STANDBY/ASSIST' : 'STANDBY')];
  const confPumps = Math.min(ps.config.conf || 0, ps.kw.conf || 100);
  const equipment = [];
  for (let i = 0; i < total; i++) {
    equipment.push({ id: `P${i + 1}`, kind: 'pump', tag: `P-${i + 1}`, role: roles[i] || 'PUMP', label: `Pump ${i + 1}${roles[i] ? ` (${roles[i].toLowerCase()})` : ''}`, kw: ps.kw.value, verify: confPumps < MIN_CONF || !roles[i] });
  }
  const pit = /SUMP|SUBMERSIBLE|DRAINAGE/.test(app);
  if (pit) equipment.push({ id: 'PIT', kind: 'pit', tag: 'PIT', label: 'Sump pit', verify: true, note: 'pit size not on the drawing' });
  else equipment.push({ id: 'SH', kind: 'header', line: 'SL', tag: 'SL', label: 'Suction header', size: ps.suction.value, verify: isNaN(ps.suction.value) || ps.suction.verify });
  equipment.push({ id: 'DH', kind: 'header', line: 'DL', tag: 'DL', label: 'Delivery header', size: ps.discharge.value, verify: ps.discharge.verify });
  const lg = Object.fromEntries(legend.map((l) => [l.code, l]));
  if (lg.PV || ps.vesselL.value) equipment.push({ id: 'PV', kind: 'vessel', tag: 'PV', label: `Pressure vessel${ps.vesselL.value ? ` ${ps.vesselL.value} L` : ''}`, litres: ps.vesselL.value, verify: ps.vesselL.verify });
  if (lg.CP || doc.panel.items.length || !hasGa) equipment.push({ id: 'CP', kind: 'panel', tag: 'CP', label: `Control panel${doc.panel.enclosure?.value ? ` ${doc.panel.enclosure.value}` : ''}${ps.vfd.value ? ' (VFD)' : ''}`, verify: false });

  // fittings from the legend (never invented: without a GA sheet the list stays empty)
  const fittings = legend
    .filter((l) => CODES[l.code].on === 'branch' || CODES[l.code].on === 'header')
    .map((l) => ({
      id: l.code,
      code: l.code,
      label: CODES[l.code].label,
      on: CODES[l.code].on,
      suction: CODES[l.code].on === 'branch' && BRANCH_SUCTION.includes(l.code) && !pit,
      delivery: CODES[l.code].on === 'branch' && BRANCH_DELIVERY.includes(l.code),
      qty: CODES[l.code].on === 'branch' ? total * ((BRANCH_SUCTION.includes(l.code) && !pit ? 1 : 0) + (BRANCH_DELIVERY.includes(l.code) ? 1 : 0)) : 1,
      conf: l.conf,
      verify: l.conf < MIN_CONF,
      note: l.conf < MIN_CONF ? `legend text read with ${l.conf}% confidence` : '',
    }));

  // flow path: standard Greenland arrangement, built from what the legend shows – flagged for verification
  const connections = [];
  const pumps = equipment.filter((e) => e.kind === 'pump');
  const codesOn = (side) => fittings.filter((f) => f[side]).map((f) => f.code);
  for (const p of pumps) {
    connections.push({ from: pit ? 'PIT' : 'SH', to: p.id, line: 'SL', size: pit ? null : ps.suction.value, via: pit ? [] : codesOn('suction'), verify: true, note: 'flow path assumed from the standard arrangement' });
    connections.push({ from: p.id, to: 'DH', line: 'DL', size: ps.discharge.value, via: codesOn('delivery'), verify: true, note: 'flow path assumed from the standard arrangement' });
  }
  if (equipment.some((e) => e.id === 'PV')) connections.push({ from: 'DH', to: 'PV', line: 'DL', via: [], verify: true, note: 'vessel connection assumed on the delivery header' });
  if (equipment.some((e) => e.id === 'CP')) for (const p of pumps) connections.push({ from: 'CP', to: p.id, line: 'POWER', via: [], verify: false, note: 'motor feeder' });
  return { equipment, fittings, connections };
}

/**
 * @param {Array<{page:number, words:Array, cells:object, size?:object}>} pages  OCR result per sheet
 * @param {{name:string, kind:string}} source
 */
export function extractStudy(pages, source = {}) {
  const doc = emptyStudy();
  doc.source = { name: source.name || '', kind: source.kind || '', pages: pages.length, studied: [] };
  const per = pages.map((p) => {
    const words = (p.words || []).map((w) => (Array.isArray(w) ? { text: w[0], conf: w[1], x0: w[2], y0: w[3], x1: w[4], y1: w[5], ...(w[6] ? { col: w[6] } : {}), ...(w[7] ? { head: true } : {}) } : w));
    const lines = groupLines(words).filter(drawingArea);
    const kind = classifySheet(lines);
    const conf = words.length ? Math.round(words.reduce((s, w) => s + w.conf, 0) / words.length) : 0;
    doc.source.studied.push({ page: p.page, kind, words: words.length, meanConf: conf, lowRegions: lowRegions(words) });
    return { ...p, words, lines, kind };
  });

  /* title block: best reading of each cell over all sheets */
  const best = {};
  for (const p of per) for (const [k, c] of Object.entries(p.cells || {})) if (c?.text && (!best[k] || c.conf > best[k].conf)) best[k] = c;
  if (best.title) {
    const tt = parseTitle(best.title.text);
    const c = best.title.conf;
    doc.meta.title = field(tt.line1 || null, c, 'title block');
    doc.meta.title2 = field(tt.line2 || null, c, 'title block');
    const ps = doc.pumpset;
    ps.application = field(tt.application ?? null, c, 'title');
    ps.config = field(tt.config ?? null, c, 'title');
    ps.duty = field(tt.duty ?? null, c, 'title');
    ps.standby = field(tt.standby ?? null, c, 'title');
    ps.assist = field(tt.assist ?? null, c, 'title');
    ps.kw = field(tt.kw ?? null, c, 'title');
    ps.phase = field(tt.phase ?? null, c, 'title');
    ps.voltage = field(tt.voltage ?? null, c, 'title');
    ps.freq = field(tt.freq ?? null, c, 'title');
    ps.suction = field(tt.suction ?? null, c, 'title');
    ps.discharge = field(tt.discharge ?? null, c, 'title');
    ps.material = field(tt.material ?? null, c, 'title');
    ps.vesselL = field(tt.vesselL ?? null, c, 'title');
    ps.vfd = field(tt.vfd ? 'YES' : null, c, 'title', false);
  }
  if (doc.pumpset.kw.value == null) {
    // R1 sheets write the motor rating in a larger font left of the title – look at the words in the title cell
    for (const p of per) {
      const w = p.words.find((x) => x.y0 > 527 && x.y1 < 558 && x.x0 > 600 && /^\d+(\.\d+)?\s*K\s*W,?$/i.test(x.text));
      if (w) {
        doc.pumpset.kw = field(num(w.text), w.conf, 'title block');
        break;
      }
    }
  }
  const ref = best.ref && REF_RE.exec(up(best.ref.text).replace(/[O]/g, '0').replace(/(?<=GL\s*-?\s*)F[E3]/, 'FE'));
  if (ref) doc.meta.drawingNo = field(`GL-${ref[1]}-${ref[2] ? `${ref[2]}-` : ''}${ref[3]}-${ref[4].replace(/\s/g, '')}`, best.ref.conf, 'title block');
  const date = best.date && DATE_RE.exec(best.date.text);
  if (date) doc.meta.date = field(`${date[1]}.${date[2]}.${date[3]}`, best.date.conf, 'title block');
  const name = (c) => (c && /^[A-Z][A-Z .]{1,30}$/i.test(c.text.trim()) ? c.text.trim().toUpperCase() : null);
  if (name(best.drawnBy)) doc.meta.drawnBy = field(name(best.drawnBy), best.drawnBy.conf, 'title block');
  if (name(best.checkedBy)) doc.meta.checkedBy = field(name(best.checkedBy), best.checkedBy.conf, 'title block');
  for (const k of ['row2', 'row3', 'row4', 'row5', 'row6']) {
    const m = best[k] && /^PROJECT\s*:?\s*(.+)$/i.exec(best[k].text.trim());
    if (m) doc.meta.project = field(m[1].trim(), best[k].conf, 'title block');
  }

  /* GA: legend (sizes, vessel), dimensions, notes */
  const ga = per.filter((p) => p.kind === 'ga');
  const legend = [];
  for (const p of ga) for (const it of parseLegend(p.lines)) if (!legend.some((l) => l.code === it.code)) legend.push({ ...it, page: p.page });
  const ps = doc.pumpset;
  const cross = (key, code, prop, label) => {
    const l = legend.find((x) => x.code === code);
    if (!l || l[prop] == null) return;
    const f = ps[key];
    if (f.value == null) ps[key] = field(l[prop], l.conf, `GA legend (${label})`);
    else if (Number(f.value) !== Number(l[prop])) ps[key] = { ...f, verify: true, src: `${f.src}; GA legend shows ${l[prop]} – mismatch` };
    else ps[key] = { ...f, conf: Math.max(f.conf, l.conf), verify: Math.max(f.conf, l.conf) < MIN_CONF, src: `${f.src} + GA legend` };
  };
  cross('suction', 'SL', 'size', 'suction line');
  cross('discharge', 'DL', 'size', 'delivery line');
  cross('vesselL', 'PV', 'litres', 'pressure vessel');
  for (const p of ga) {
    for (const l of p.lines) {
      const m = /^(\d{3,4})\s*MM$/i.exec(l.text.replace(/\s+/g, '').replace(/M{3,}$/i, 'MM'));
      if (m && !legend.some((x) => x.page === p.page && Math.abs(x.box[1] - l.y0) < 3)) {
        doc.dimensions.push({ id: `D${doc.dimensions.length + 1}`, label: `Dimension on GA (sheet ${p.page}, at ${Math.round(l.x0)}, ${Math.round(l.y0)} pt)`, value: Number(m[1]), unit: 'mm', conf: l.conf, verify: true, note: 'which overall dimension (L / W / H) is not identified' });
      }
    }
    const notesHead = p.lines.find((l) => /^NOTES?\s*:?-?/i.test(l.text.trim()));
    if (notesHead) {
      for (const l of p.lines.filter((x) => x.y0 > notesHead.y0 && x.y0 < notesHead.y0 + 45 && Math.abs(x.x0 - notesHead.x0) < 30 && /[A-Z]{3}/.test(x.text))) {
        const t = l.text.replace(/^[^A-Z]+/i, '').trim();
        if (t && !doc.notes.includes(t)) doc.notes.push(t);
      }
    }
    const drv = p.lines.find((l) => /DOUBLE\s*REGULATING/i.test(l.text));
    if (drv && !legend.some((l) => l.code === 'DRV')) legend.push({ code: 'DRV', label: CODES.DRV.label, text: drv.text, conf: drv.conf, box: [drv.x0, drv.y0, drv.x1, drv.y1], page: p.page });
  }

  /* panel sheet */
  const panelPage = per.find((p) => p.kind === 'panel');
  if (panelPage) {
    const pt = parsePanelTable(panelPage.lines);
    doc.panel.items = pt.items;
    if (pt.enclosure) doc.panel.enclosure = pt.enclosure;
    if (pt.items.some((i) => /\bVFD\b|VARIABLE/i.test(i.desc))) ps.vfd = field('YES', 90, 'panel legend', false);
    if (pt.items.some((i) => /STAR[\s-]*DELTA/i.test(i.desc))) doc.notes.push('Star-delta starting (panel legend)');
  }

  /* wiring sheets: cross-check phase / voltage / number of pumps */
  const wf = per.filter((p) => ['wiring', 'control', 'plc'].includes(p.kind)).map((p) => wiringFacts(p.lines));
  if (wf.length) {
    const w = { pumps: Math.max(...wf.map((x) => x.pumps)), phase: wf.find((x) => x.phase)?.phase ?? null, voltage: wf.find((x) => x.voltage)?.voltage ?? null, vfd: wf.some((x) => x.vfd) };
    doc._wiring = w;
    if (w.phase && ps.phase.value == null) ps.phase = field(w.phase, 70, 'wiring diagram');
    else if (w.phase && ps.phase.value !== w.phase) ps.phase = { ...ps.phase, verify: true, src: `${ps.phase.src}; wiring shows ${w.phase}PH – mismatch` };
    if (w.vfd && ps.vfd.value == null) ps.vfd = field('YES', 80, 'wiring diagram', false);
    const total = (ps.duty.value || 0) + (ps.standby.value || 0) + (ps.assist.value || 0);
    if (w.pumps && total && w.pumps !== total) ps.config = { ...ps.config, verify: true, src: `${ps.config.src}; wiring shows ${w.pumps} pumps – mismatch` };
  }
  if (!ga.length) doc.notes.push('No general arrangement sheet in the set – fittings, sizes and dimensions are not shown on the drawings.');

  const arr = deriveArrangement(doc, { hasGa: ga.length > 0, legend });
  doc.equipment = arr.equipment;
  doc.fittings = arr.fittings;
  doc.connections = arr.connections;
  doc.legend = legend.map(({ code, label, text, conf, page }) => ({ code, label, text, conf, page }));
  delete doc._wiring;
  doc.issues = collectIssues(doc);
  return doc;
}

/** Re-derive equipment / fittings / connections after the user edited the pump set (keeps panel, dimensions, notes). */
export function rederive(doc) {
  const legend = doc.legend || [];
  const hasGa = doc.source.studied.some((s) => s.kind === 'ga') || legend.length > 0;
  const keep = new Map(doc.fittings.map((f) => [f.code, f]));
  const arr = deriveArrangement(doc, { hasGa, legend: legend.length ? legend : doc.fittings.map((f) => ({ code: f.code, conf: f.conf ?? 100 })) });
  return { ...doc, equipment: arr.equipment, fittings: arr.fittings.map((f) => ({ ...f, ...(keep.get(f.code)?.edited ? keep.get(f.code) : {}) })), connections: arr.connections };
}
