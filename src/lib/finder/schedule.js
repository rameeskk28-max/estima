// Duty schedules → duty rows.
// Consultant equipment schedules are CAD PDFs whose text is often outlined (no text layer): the
// table grid is taken from the vector lines, each table is OCR'd once and the words are placed in
// the cells. Text-layer PDFs use their own text instead of OCR. Excel / CSV / pasted rows use the
// same column detection.

/* ------------------------------------------------------------------ */
/* Table grids from vector paths (pt, y from the top)                  */
/* ------------------------------------------------------------------ */
export function tableGrids(paths, { minW = 60 } = {}) {
  const H = [];
  const V = [];
  for (const p of paths) {
    if (p.fill && !p.stroke) {
      // thin filled rectangles drawn as lines
      for (const sub of p.pts) {
        const xs = sub.map((q) => q[0]);
        const ys = sub.map((q) => q[1]);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        if (h < 1.2 && w > 4) H.push({ y: (Math.max(...ys) + Math.min(...ys)) / 2, a: Math.min(...xs), b: Math.max(...xs) });
        else if (w < 1.2 && h > 3) V.push({ x: (Math.max(...xs) + Math.min(...xs)) / 2, a: Math.min(...ys), b: Math.max(...ys) });
      }
      continue;
    }
    for (const sub of p.pts)
      for (let i = 1; i < sub.length; i++) {
        const [x0, y0] = sub[i - 1];
        const [x1, y1] = sub[i];
        if (Math.abs(y1 - y0) < 0.4 && Math.abs(x1 - x0) > 4) H.push({ y: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1) });
        else if (Math.abs(x1 - x0) < 0.4 && Math.abs(y1 - y0) > 3) V.push({ x: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1) });
      }
  }
  const merge = (arr, k) => {
    arr.sort((p, q) => p[k] - q[k] || p.a - q.a);
    const out = [];
    for (const s of arr) {
      const m = out.find((o) => Math.abs(o[k] - s[k]) < 0.8 && s.a <= o.b + 1.5 && s.b >= o.a - 1.5);
      if (m) {
        m.a = Math.min(m.a, s.a);
        m.b = Math.max(m.b, s.b);
      } else out.push({ ...s });
    }
    return out;
  };
  const h = merge(H, 'y');
  const v = merge(V, 'x');
  // connected components of crossing lines
  const all = [...h.map((l) => ({ ...l, o: 'h' })), ...v.map((l) => ({ ...l, o: 'v' }))];
  const parent = all.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const hs = all.filter((l) => l.o === 'h');
  const vs = all.filter((l) => l.o === 'v');
  const idx = new Map(all.map((l, i) => [l, i]));
  for (const a of hs)
    for (const b of vs)
      if (b.x >= a.a - 1.5 && b.x <= a.b + 1.5 && a.y >= b.a - 1.5 && a.y <= b.b + 1.5) parent[find(idx.get(a))] = find(idx.get(b));
  const groups = new Map();
  all.forEach((l, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, { h: [], v: [] });
    groups.get(r)[l.o].push(l);
  });
  const tables = [];
  for (const g of groups.values()) {
    if (g.h.length < 3 || g.v.length < 3) continue;
    const x0 = Math.min(...g.h.map((l) => l.a));
    const x1 = Math.max(...g.h.map((l) => l.b));
    const y0 = Math.min(...g.h.map((l) => l.y));
    const y1 = Math.max(...g.h.map((l) => l.y));
    if (x1 - x0 < minW || y1 - y0 < 15) continue;
    const W = x1 - x0;
    // row breaks: horizontal lines across (almost) the whole table
    const rows = [...new Set(g.h.filter((l) => l.b - l.a > W * 0.9).map((l) => Math.round(l.y * 10) / 10))].sort((a, b) => a - b);
    tables.push({ box: [x0, y0, x1, y1], rows, h: g.h, v: g.v.sort((a, b) => a.x - b.x) });
  }
  return tables.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
}

/**
 * Cells of a table from its grid and words [{text, x0, y0, x1, y1}] (pt).
 * Returns { bands: [{y0, y1, cells: [{x0, x1, text}]}] } – columns are the vertical lines crossing each band.
 */
export function fillTable(t, words) {
  const bands = [];
  for (let i = 0; i < t.rows.length - 1; i++) {
    const y0 = t.rows[i];
    const y1 = t.rows[i + 1];
    if (y1 - y0 < 2) continue;
    const mid = (y0 + y1) / 2;
    const xs = [...new Set(t.v.filter((l) => l.a <= mid && l.b >= mid).map((l) => Math.round(l.x * 10) / 10))].sort((a, b) => a - b);
    if (xs.length < 2) continue;
    const cells = [];
    for (let j = 0; j < xs.length - 1; j++) {
      const ws = words.filter((w) => {
        const cx = (w.x0 + w.x1) / 2;
        const cy = (w.y0 + w.y1) / 2;
        return cx > xs[j] && cx < xs[j + 1] && cy > y0 && cy < y1;
      });
      ws.sort((a, b) => (Math.abs(a.y0 - b.y0) > 2 ? a.y0 - b.y0 : a.x0 - b.x0));
      // keep line breaks between text lines of the cell
      let text = '';
      let last = null;
      for (const w of ws) {
        if (last) text += Math.abs(w.y0 - last.y0) > 2 ? '\n' : ' ';
        text += w.text;
        last = w;
      }
      cells.push({ x0: xs[j], x1: xs[j + 1], text: text.trim() });
    }
    bands.push({ y0, y1, cells });
  }
  return { bands };
}

/* ------------------------------------------------------------------ */
/* Rows → duties                                                       */
/* ------------------------------------------------------------------ */
const COLS = [
  ['tag', /DESIGNATION|\bTAG\b|PUMP\s*(REF|NO)|\bREF\b|EQUIPMENT\s*(NO|ID)|\bMARK\b/i],
  ['qty', /^\s*QTY|QUANTITY|\bNO\.?\s*OF/i],
  ['location', /LOCATION|AREA|LEVEL/i],
  ['service', /SERVICE|DESCRIPTION|SYSTEM|APPLICATION/i],
  ['type', /\bTYPE\b/i],
  ['flow', /FLOW|CAPACITY|DISCHARGE|L\/S|M3\/H|GPM/i],
  ['head', /HEAD|TDH|DISCHARGE PRESS|PUMP PRESS/i],
  ['kw', /\bKW\b|MOTOR|POWER/i],
  ['volts', /VOLT|PH\/HZ|SUPPLY/i],
  ['duty', /DUTY|WORKING/i],
  ['standby', /STANDBY|STAND BY|SPARE/i],
  ['remarks', /REMARK|NOTE|CONTROL/i],
];

/** Name each column from its header text (several header rows joined). */
export function nameColumns(headers) {
  const used = new Set();
  const names = headers.map((h) => {
    const t = String(h || '').replace(/\s+/g, ' ');
    // most specific first: duty/standby before flow ("ONE DUTY"), volts before motor
    // most specific first: duty/standby, volts, then flow / head / kW ("SYSTEM FLOW" is not a service)
    for (const [k, re] of [COLS[9], COLS[10], COLS[8], COLS[5], COLS[6], COLS[7], ...COLS]) {
      if (re.test(t) && !(used.has(k) && !['remarks'].includes(k))) {
        used.add(k);
        return k;
      }
    }
    return null;
  });
  // a merged header cell over two columns ("MOTOR POWER  KW  VOLTS/PH/HZ"): name them in reading order
  for (let j = 0; j < headers.length - 1; j++) {
    if (headers[j] !== headers[j + 1] || !names[j] || !names[j + 1]) continue;
    const t = String(headers[j]).toUpperCase();
    const at = (k) => ({ kw: t.search(/\bKW\b/), volts: t.search(/VOLT/), duty: t.search(/DUTY/), standby: t.search(/STAND/), flow: t.search(/FLOW/), head: t.search(/HEAD/) })[k] ?? -1;
    const pair = [names[j], names[j + 1]];
    if (pair.every((k) => at(k) >= 0) && at(pair[0]) > at(pair[1])) [names[j], names[j + 1]] = [pair[1], pair[0]];
  }
  return names;
}

/**
 * OCR can drop a decimal point ("4.5" → "45"). When the motor power is known, flow × head must fit
 * it: if the water power is above the motor power the row gets d.check (shown for review) naming the
 * readings ÷10 that would fit. Values are never changed here.
 */
export function checkDecimals(d) {
  const kwEach = d.kw ? d.kw / (d.kwIsTotal && d.duty > 1 ? d.duty : 1) : null;
  if (!(kwEach > 0) || !(d.flow > 0) || !(d.head > 0)) return d;
  const qk = { 'l/s': 1, 'm3/h': 1 / 3.6, gpm: 0.06309, 'l/min': 1 / 60 }[d.flowUnit] ?? 1;
  const hk = { m: 1, bar: 10.197, kpa: 0.10197, ft: 0.3048 }[d.headUnit] ?? 1;
  const ratio = (f, h) => (9.81 * ((f * qk) / (d.flowIsTotal && d.duty > 1 ? d.duty : 1)) * (h * hk)) / 1000 / kwEach;
  const r0 = ratio(d.flow, d.head);
  const tooHighBar = d.headUnit === 'bar' && d.head > 25;
  if (r0 <= 0.95 && !tooHighBar) return d;
  const opts = [
    [d.flow / 10, d.head, 'flow'],
    [d.flow, d.head / 10, 'head'],
    [d.flow / 10, d.head / 10, 'flow and head'],
  ].map(([f, h, what]) => ({ f, h, what, r: ratio(f, h) }));
  const ok = opts.filter((o) => o.r >= 0.15 && o.r <= 0.9 && !(d.headUnit === 'bar' && o.h > 25));
  if (!ok.length) return { ...d, check: `flow × head does not fit ${kwEach.toFixed(1)} kW – check the values` };
  // flag only: a misread kW would otherwise "correct" a right value
  const hint = ok
    .sort((a, b) => Math.abs(a.r - 0.55) - Math.abs(b.r - 0.55))
    .map((o) => (o.f !== d.flow ? `flow ${+o.f.toFixed(3)}` : '') + (o.f !== d.flow && o.h !== d.head ? ' and ' : '') + (o.h !== d.head ? `head ${+o.h.toFixed(3)}` : ''))
    .slice(0, 2)
    .join(' or ');
  return { ...d, check: `flow × head is high for ${kwEach.toFixed(1)} kW – check the decimal point (maybe ${hint})` };
}

const NUM = /-?\d+(?:[.,]\d+)?/;
const num = (s) => {
  const m = NUM.exec(String(s ?? '').replace(/(\d),(\d{3})\b/g, '$1$2'));
  return m ? Number(m[0].replace(',', '.')) : null;
};
const COUNT_WORDS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6 };
const count = (s) => {
  const t = String(s ?? '').trim().toUpperCase();
  if (!t || t === '-' || t === '–') return 0;
  if (COUNT_WORDS[t] != null) return COUNT_WORDS[t];
  const n = num(t);
  return n != null && n < 50 ? n : null;
};

/**
 * Duty rows from a table given as header rows + body rows of cell texts.
 * @param {string[][]} headRows  header rows (each an array of cell texts, same columns as the body)
 * @param {string[][]} bodyRows
 * @param {string} title         table title ("SCHEDULE OF WATER PUMPS")
 */
export function dutiesFromRows(headRows, bodyRows, title = '') {
  const ncol = Math.max(...bodyRows.map((r) => r.length), ...headRows.map((r) => r.length), 0);
  const headers = Array.from({ length: ncol }, (_, j) => headRows.map((r) => r[j] || '').join(' '));
  const names = nameColumns(headers);
  if (globalThis.__FINDER_DEBUG) console.log('HEADERS', JSON.stringify(headers.map((h, j) => `${names[j]}=${h}`)), '\nROW0', JSON.stringify(bodyRows[0]));
  const col = (k) => names.indexOf(k);
  if (col('flow') < 0 || col('head') < 0) return [];
  const hdr = (k) => (col(k) >= 0 ? headers[col(k)] : '');
  const flowUnit = /M3\/H|M³\/H|CMH/i.test(hdr('flow')) ? 'm3/h' : /GPM/i.test(hdr('flow')) ? 'gpm' : /L\/MIN|LPM/i.test(hdr('flow')) ? 'l/min' : 'l/s';
  const headUnit = /\bBARS?\b/i.test(hdr('head')) ? 'bar' : /KPA/i.test(hdr('head')) ? 'kpa' : /\bFT\b|FEET/i.test(hdr('head')) ? 'ft' : 'm';
  const out = [];
  for (const r of bodyRows) {
    const get = (k) => (col(k) >= 0 ? String(r[col(k)] ?? '').trim() : '');
    const flow = num(get('flow'));
    const head = num(get('head'));
    if (flow == null && head == null) continue;
    const kwCell = get('kw');
    let duty = count(get('duty'));
    let standby = count(get('standby'));
    let assist = 0;
    const all = r.join(' ');
    const arr = /(\d)\s*D(?:UTY)?\s*\+\s*(\d)\s*(S(?:TAND\s*-?\s*BY)?|A(?:SSIST)?)\b/i.exec(all);
    if (arr) {
      duty = Number(arr[1]);
      if (/^A/i.test(arr[3])) {
        assist = Number(arr[2]);
        standby = standby || 0;
      } else standby = Number(arr[2]);
    } else if (!duty && /(\d)\s*DUTY\b/i.test(all)) duty = Number(/(\d)\s*DUTY\b/i.exec(all)[1]);
    out.push({
      tag: get('tag').replace(/\n/g, ' '),
      location: get('location').replace(/\n/g, ' '),
      service: get('service').replace(/\n/g, ' '),
      type: get('type').replace(/\n/g, ' '),
      flow,
      flowUnit,
      flowIsTotal: /TOTAL/i.test(get('flow')),
      head,
      headUnit,
      kw: num(kwCell.replace(/TOTAL\s*KW/i, '')),
      kwIsTotal: /TOTAL/i.test(kwCell),
      duty: duty || (get('qty') ? num(get('qty')) : 1) || 1,
      standby: standby ?? 0,
      assist,
      phase: /\/\s*1\s*\/|\b1\s*PH|230\s*V|220\s*V/i.test(get('volts')) ? 1 : /\/\s*3\s*\/|\b3\s*PH|380|400|415/i.test(get('volts')) ? 3 : null,
      remarks: get('remarks').replace(/\n/g, ' '),
      table: title,
    });
  }
  return out;
}

/** Duties from a filled grid (fillTable): header bands are those before the first band with a number in the flow column. */
export function dutiesFromGrid(filled) {
  const bands = filled.bands.filter((b) => b.cells.some((c) => c.text));
  if (bands.length < 2) return [];
  // the widest band layout is the body layout
  const ncols = Math.max(...bands.map((b) => b.cells.length));
  const title = bands.find((b) => b.cells.length <= 2 && /SCHEDULE|PUMP/i.test(b.cells.map((c) => c.text).join(' ')))?.cells.map((c) => c.text).join(' ') || '';
  const body = bands.filter((b) => b.cells.length === ncols);
  if (!body.length) return [];
  const xs = body[0].cells.map((c) => [c.x0, c.x1]);
  // header text per body column, from every band above the data (merged header cells count for each column under them)
  const firstData = body.findIndex((b) => b.cells.some((c) => /^\s*-?\d+([.,]\d+)?\s*$/.test(c.text.split('\n').pop() || '')));
  const headBands = bands.filter((b) => b.y1 <= (body[Math.max(0, firstData)]?.y0 ?? 0) + 0.1 && !(b.cells.length <= 2 && b.cells.map((c) => c.text).join(' ') === title));
  const headRows = headBands.map((b) =>
    xs.map(([a, c]) =>
      b.cells
        .filter((cell) => cell.x0 < c - 1 && cell.x1 > a + 1)
        .map((cell) => cell.text)
        .join(' '),
    ),
  );
  const bodyRows = body.slice(Math.max(0, firstData)).map((b) => b.cells.map((c) => c.text));
  return dutiesFromRows(headRows, bodyRows, title);
}

/* ------------------------------------------------------------------ */
/* CSV / pasted text                                                   */
/* ------------------------------------------------------------------ */
export function parseDelimited(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
  const rows = lines.map((l) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (ch === '"') {
        if (q && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = !q;
      } else if (ch === sep && !q) {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  });
  return rows;
}

/** Duties from a 2-D array of cells (CSV / XLSX / paste): the first row with a flow and a head column is the header. */
export function dutiesFromTable(rows) {
  const hi = rows.findIndex((r) => {
    const n = nameColumns(r);
    return n.includes('flow') && n.includes('head');
  });
  if (hi < 0) return [];
  return dutiesFromRows([rows[hi]], rows.slice(hi + 1));
}

export const TEMPLATE_HEADERS = ['Tag', 'Location', 'Service', 'Type', 'Flow (L/s)', 'Head (m)', 'Duty', 'Standby', 'Remarks'];

/* ------------------------------------------------------------------ */
/* Raster schedules: one embedded image per table (scanned CAD plots)  */
/* ------------------------------------------------------------------ */
/** Boxes of the images painted on a page in display pt (page rotation applied, y from the top), with the image pixel size. */
export async function imageBoxes(page, OPS) {
  const ol = await page.getOperatorList();
  const vp = page.getViewport({ scale: 1 }); // display coordinates: rotation applied, y from the top
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const out = [];
  ol.fnArray.forEach((fn, i) => {
    const a = ol.argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) m = mul(m, a);
    else if (fn === OPS.paintFormXObjectBegin && a?.[0]) {
      stack.push(m);
      m = mul(m, a[0]);
    } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject || fn === OPS.paintInlineImageXObject) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => vp.convertToViewportPoint(m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const w = a?.[1] ?? a?.[0]?.width;
      const h = a?.[2] ?? a?.[0]?.height;
      out.push({ box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], px: [w, h], id: typeof a?.[0] === 'string' ? a[0] : null });
    }
  });
  return out.filter((b) => b.box[2] - b.box[0] > 20 && b.box[3] - b.box[1] > 20);
}

/**
 * Duties from one table image: gray = {data, width, height} (upright), words from OCR in the same
 * pixels [{text, x0, y0, x1, y1}], findRules from src/lib/study/ocr.js.
 */
export function dutiesFromImage(gray, words, findRules) {
  const { w: W, h: Hh } = { w: gray.width, h: gray.height };
  const { h, v } = findRules(gray, 0, 0, W, Hh, { dark: 140, minH: Math.round(W * 0.12), minV: Math.round(Math.min(W, Hh) * 0.012), gap: 2 });
  if (h.length < 3 || v.length < 2) return [];
  const x0 = Math.min(...h.map((l) => l.x0));
  const x1 = Math.max(...h.map((l) => l.x1));
  const tw = x1 - x0;
  const t = {
    rows: [...new Set(h.filter((l) => l.x1 - l.x0 > tw * 0.9).map((l) => Math.round(l.y)))].sort((a, b) => a - b),
    v: v.map((l) => ({ x: l.x, a: l.y0, b: l.y1 })),
  };
  return dutiesFromGrid(fillTable(t, words));
}

/**
 * OCR a table image cell by cell (tesseract.js worker; image = anything the worker accepts, same
 * pixels as gray). Pass 1 reads every cell (column names, "TOTAL FLOW" labels, text); pass 2
 * re-reads flow / head / kW / duty / standby cells with a digits-only whitelist – on the value part
 * below an inner line when the cell is split – so decimal points survive.
 */
export async function ocrTableImage(worker, image, gray, findRules, onCell = () => {}, opts = {}) {
  const dark = opts.dark ?? 140;
  const W = gray.width;
  const Hh = gray.height;
  const { h, v } = findRules(gray, 0, 0, W, Hh, { dark, minH: Math.round(W * 0.03), minV: Math.round(Math.min(W, Hh) * 0.012), gap: 2 });
  if (h.length < 3 || v.length < 2) return { duties: [], cells: 0 };
  const x0 = Math.min(...h.map((l) => l.x0));
  const x1 = Math.max(...h.map((l) => l.x1));
  const tw = x1 - x0;
  const rows = [...new Set(h.filter((l) => l.x1 - l.x0 > tw * 0.9).map((l) => Math.round(l.y)))].sort((a, b) => a - b);
  const inner = h.filter((l) => l.x1 - l.x0 <= tw * 0.9);
  const bands = [];
  for (let i = 0; i < rows.length - 1; i++) {
    const y0 = rows[i];
    const y1 = rows[i + 1];
    if (y1 - y0 < 8) continue;
    const mid = (y0 + y1) / 2;
    const span = (y1 - y0) * 0.15; // a column rule covers (almost) the whole band – letter strokes do not
    const xs = [...new Set(v.filter((l) => l.y0 <= y0 + span && l.y1 >= y1 - span).map((l) => Math.round(l.x)))].sort((a, b) => a - b);
    const xs2 = xs.filter((x, k) => !k || x - xs[k - 1] > 6);
    if (xs2.length < 2) continue;
    bands.push({ y0, y1, cells: xs2.slice(0, -1).map((a, j) => ({ x0: a, x1: xs2[j + 1], text: '' })) });
  }
  const total = bands.reduce((n, b) => n + b.cells.length, 0);
  let done = 0;
  // keep clear of the ruling lines (their thickness grows with the render scale)
  const pad = Math.ceil(Math.max(2, ...v.slice(0, 50).map((l) => l.t || 1), ...h.slice(0, 50).map((l) => l.t || 1))) + 3;
  const rect = (c, y0, y1) => ({ left: c.x0 + pad, top: y0 + pad, width: Math.max(4, c.x1 - c.x0 - 2 * pad), height: Math.max(4, y1 - y0 - 2 * pad) });
  const once = async (r, psm, wl) => {
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: wl });
    const res = await worker.recognize(image, { rectangle: r });
    return (res.data.text || '').replace(/[|[\]{}_]/g, '').replace(/[ \t]+/g, ' ').replace(/\n+/g, '\n').trim();
  };
  const read = async (r, digits) => {
    if (!digits) return once(r, '6', '');
    // numbers: single line, block and single word modes – keep the reading with the most digits
    let best = '';
    for (const psm of ['7', '6', '8']) {
      const t = await once(r, psm, '0123456789.,-/');
      if (t.replace(/\D/g, '').length > best.replace(/\D/g, '').length) best = t;
    }
    return best;
  };
  for (const b of bands)
    for (const c of b.cells) {
      if (c.x1 - c.x0 > 10) c.text = await read(rect(c, b.y0, b.y1), false);
      onCell(++done, total);
    }
  const filled = { bands: bands.map((b) => ({ ...b, cells: b.cells.map((c) => ({ ...c })) })) };
  // column names from pass 1
  const ncols = Math.max(...bands.map((b) => b.cells.length));
  const body = bands.filter((b) => b.cells.length === ncols);
  const firstData = body.findIndex((b) => b.cells.some((c) => /\d/.test(c.text)) && b.cells.filter((c) => c.text).length >= ncols / 2);
  if (firstData < 0) return { duties: [], cells: total };
  const xs = body[0].cells.map((c) => [c.x0, c.x1]);
  const headBands = bands.filter((b) => b.y1 <= body[firstData].y0 + 1);
  const headers = xs.map(([a, cc]) =>
    headBands
      .map((hb) => hb.cells.filter((cell) => cell.x0 < cc - 2 && cell.x1 > a + 2 && !(hb.cells.length <= 2 && /SCHEDULE/i.test(cell.text))).map((cell) => cell.text).join(' '))
      .join(' '),
  );
  const names = nameColumns(headers);
  // pass 2: numbers
  for (const b of body.slice(firstData)) {
    for (const [j, c] of b.cells.entries()) {
      if (!['flow', 'head', 'kw', 'duty', 'standby', 'qty'].includes(names[j])) continue;
      const split = inner.find((l) => l.y > b.y0 + 4 && l.y < b.y1 - 4 && l.x0 <= c.x0 + 4 && l.x1 >= c.x1 - 4);
      const r = rect(c, split ? split.y : b.y0, b.y1);
      const t = restoreDecimal(gray, r, await read(r, true));
      const label = /TOTAL/i.test(c.text) ? 'TOTAL ' : '';
      if (t) c.num = t;
      c.text = `${label}${c.text.replace(/[^\n]*\n?/g, (ln) => (/[A-Z]{2}/i.test(ln) ? ln : '')).trim()}\n${t || c.text}`.trim();
    }
  }
  const title = bands.find((b) => b.cells.length <= 2 && /SCHEDULE/i.test(b.cells.map((c) => c.text).join(' ')))?.cells.map((c) => c.text).join(' ') || '';
  const duties = dutiesFromRows([headers], body.slice(firstData).map((b) => b.cells.map((c) => (c.num != null ? `${/TOTAL/i.test(c.text) ? 'TOTAL ' : ''}${c.num}` : c.text))), title.replace(/\s+/g, ' '));
  return { duties, cells: total, filled };
}

/**
 * Put back decimal points OCR missed: connected dark blobs of the value area are digits (tall) and
 * dots (small, on the baseline between two digits). When the OCR digit count matches the digit blobs,
 * a '.' is inserted where a dot blob lies. rect in pixels of gray.
 */
export function restoreDecimal(gray, rect, text, dark = 140) {
  const digits = String(text || '').replace(/[^0-9]/g, '');
  if (!digits || /[.,]/.test(text)) return text;
  const { data, width } = gray;
  const x0 = Math.max(0, Math.round(rect.left));
  const y0 = Math.max(0, Math.round(rect.top));
  const x1 = Math.min(width, Math.round(rect.left + rect.width));
  const y1 = Math.min(gray.height, Math.round(rect.top + rect.height));
  const W = x1 - x0;
  const H = y1 - y0;
  if (W < 4 || H < 4) return text;
  const seen = new Uint8Array(W * H);
  const comps = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (seen[i] || data[(y0 + y) * width + x0 + x] >= dark) continue;
      const stack = [i];
      seen[i] = 1;
      let n = 0;
      let bx0 = x;
      let bx1 = x;
      let by0 = y;
      let by1 = y;
      while (stack.length) {
        const k = stack.pop();
        const cx = k % W;
        const cy = (k - cx) / W;
        n++;
        if (cx < bx0) bx0 = cx;
        if (cx > bx1) bx1 = cx;
        if (cy < by0) by0 = cy;
        if (cy > by1) by1 = cy;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (seen[j] || data[(y0 + ny) * width + x0 + nx] >= dark) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
      // ignore cell borders / long rules touching the edge
      if (bx0 === 0 || by0 === 0 || bx1 === W - 1 || by1 === H - 1) continue;
      comps.push({ x0: bx0, x1: bx1, y0: by0, y1: by1, n });
    }
  if (!comps.length) return text;
  const maxH = Math.max(...comps.map((c) => c.y1 - c.y0 + 1));
  const tall = comps.filter((c) => c.y1 - c.y0 + 1 >= maxH * 0.6).sort((a, b) => a.x0 - b.x0);
  if (tall.length !== digits.length) return text;
  const base = Math.max(...tall.map((c) => c.y1));
  const dots = comps.filter((c) => c.y1 - c.y0 + 1 <= maxH * 0.32 && c.x1 - c.x0 + 1 <= maxH * 0.4 && Math.abs(c.y1 - base) <= maxH * 0.25);
  const dot = dots.find((d) => tall.some((t, k) => k < tall.length - 1 && d.x0 >= t.x1 - 1 && d.x1 <= tall[k + 1].x0 + 1));
  if (!dot) return text;
  const at = tall.filter((t) => t.x1 <= dot.x0 + 1).length;
  return `${digits.slice(0, at)}.${digits.slice(at)}`;
}


/**
 * Tables without ruling lines (screenshots of e-mails, web pages, borderless Excel): OCR words
 * [{text, x0, y0, x1, y1, conf}] → text lines → the header line with a flow and a head column gives
 * the column positions → every following line is a row (wrapped text joins the row above).
 */
export function dutiesFromWords(words) {
  const ws = words.filter((w) => w.text && w.text.trim());
  if (!ws.length) return [];
  const hMed = [...ws.map((w) => w.y1 - w.y0)].sort((a, b) => a - b)[Math.floor(ws.length / 2)] || 10;
  const lines = [];
  for (const w of [...ws].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2)) {
    const cy = (w.y0 + w.y1) / 2;
    const ln = lines.find((l) => Math.abs(l.cy - cy) < hMed * 0.6);
    if (ln) {
      ln.words.push(w);
      ln.cy = (ln.cy * (ln.words.length - 1) + cy) / ln.words.length;
    } else lines.push({ cy, words: [w] });
  }
  lines.sort((a, b) => a.cy - b.cy);
  for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
  // cells of a line: words closer than ~1.3 character heights belong together
  const cellsOf = (l) => {
    const out = [];
    for (const w of l.words) {
      const last = out[out.length - 1];
      if (last && w.x0 - last.x1 < hMed * 1.3) {
        last.text += ` ${w.text}`;
        last.x1 = w.x1;
      } else out.push({ text: w.text, x0: w.x0, x1: w.x1 });
    }
    return out;
  };
  // header: one line, or two lines merged (e.g. "Flow" above "(L/s)")
  let head = null;
  let hi = -1;
  for (let i = 0; i < lines.length && !head; i++) {
    const tries = [cellsOf(lines[i])];
    if (i + 1 < lines.length) {
      const a = cellsOf(lines[i]);
      const b = cellsOf(lines[i + 1]);
      tries.push(a.map((c) => ({ ...c, text: [c.text, ...b.filter((d) => d.x0 < c.x1 + hMed && d.x1 > c.x0 - hMed).map((d) => d.text)].join(' ') })));
    }
    for (const [k, cells] of tries.entries()) {
      const n = nameColumns(cells.map((c) => c.text));
      if (n.includes('flow') && n.includes('head')) {
        head = cells;
        hi = i + k;
        break;
      }
    }
  }
  if (!head) return [];
  const centers = head.map((c) => (c.x0 + c.x1) / 2);
  const colOf = (x) => {
    let best = 0;
    for (let j = 1; j < centers.length; j++) if (Math.abs(centers[j] - x) < Math.abs(centers[best] - x)) best = j;
    return best;
  };
  const names = nameColumns(head.map((c) => c.text));
  const fj = names.indexOf('flow');
  const rows = [];
  for (const l of lines.slice(hi + 1)) {
    const row = head.map(() => '');
    for (const c of cellsOf(l)) {
      const j = colOf((c.x0 + c.x1) / 2);
      row[j] = row[j] ? `${row[j]} ${c.text}` : c.text;
    }
    const hasNum = /\d/.test(row[fj] || '');
    if (!hasNum && rows.length) {
      // wrapped text of the row above
      row.forEach((t, j) => t && (rows[rows.length - 1][j] = `${rows[rows.length - 1][j]} ${t}`.trim()));
    } else if (hasNum) rows.push(row);
  }
  return dutiesFromRows([head.map((c) => c.text)], rows);
}
