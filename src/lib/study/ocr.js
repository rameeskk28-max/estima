// OCR of one drawing sheet (browser and Node): sparse-text pass over the whole sheet plus
// single-line passes on the cells of the Greenland title block. Output is in sheet points
// (A4 landscape, origin top-left), so the extractor does not depend on the render scale.
import { TB_CELLS } from './template.js';

/**
 * Group OCR words into text lines: words on the same baseline band, split where the gap is wide
 * (table columns, separate labels). Each line keeps its `band` (row) index for table parsing.
 */
export function groupLines(words) {
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const bands = [];
  for (const w of sorted) {
    const cy = (w.y0 + w.y1) / 2;
    const h = w.y1 - w.y0;
    const b = bands[bands.length - 1];
    if (b && Math.abs(b.cy - cy) < Math.max(2, Math.min(h, b.h) * 0.5)) {
      b.words.push(w);
      b.cy = (b.cy * (b.words.length - 1) + cy) / b.words.length;
    } else bands.push({ words: [w], cy, h });
  }
  const lines = [];
  bands.forEach((b, band) => {
    b.words.sort((p, q) => p.x0 - q.x0);
    let cur = null;
    for (const w of b.words) {
      const h = Math.max(3, w.y1 - w.y0);
      if (cur && w.x0 - cur.x1 < Math.max(5, h * 1.6)) {
        cur.words.push(w);
        cur.x1 = Math.max(cur.x1, w.x1);
      } else {
        cur = { words: [w], x0: w.x0, x1: w.x1, band };
        lines.push(cur);
      }
    }
  });
  return lines.map((l) => ({
    text: l.words.map((w) => w.text).join(' '),
    conf: Math.min(...l.words.map((w) => w.conf)),
    x0: l.x0,
    x1: l.x1,
    y0: Math.min(...l.words.map((w) => w.y0)),
    y1: Math.max(...l.words.map((w) => w.y1)),
    band: l.band,
    words: l.words,
  }));
}

const area = (w) => Math.max(0.01, (w.x1 - w.x0) * (w.y1 - w.y0));
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * Merge a second OCR reading into `words` (in place): a word from `extra` is added where nothing
 * was read, and replaces the words it covers when it is clearly more confident than all of them.
 */
export function mergeWords(words, extra) {
  for (const e of extra) {
    if (!/[A-Z0-9]/i.test(e.text)) continue;
    const hits = words.filter((w) => overlap(w, e) > 0.3 * Math.min(area(w), area(e)));
    if (!hits.length) {
      if (e.conf >= 60) words.push(e);
    } else if (e.conf >= 60 && e.conf > Math.max(...hits.map((h) => h.conf)) + 10) {
      for (const h of hits) words.splice(words.indexOf(h), 1);
      words.push(e);
    }
  }
  return words;
}

/** Luminance (0–255) of an RGBA pixel buffer. */
export function grayFromRgba(rgba, width, height) {
  const g = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data: g, width, height };
}

/**
 * Ruling lines of a table in a region (px): long dark horizontal runs and vertical runs.
 * @returns {{ h: Array<{y,x0,x1,t}>, v: Array<{x,y0,y1,t}> }} in px
 */
export function findRules(gray, rx0, ry0, rx1, ry1, { dark = 150, minH = 300, minV = 60, gap = 2 } = {}) {
  const { data, width } = gray;
  const segs = (len, at, lim) => {
    const out = [];
    let start = -1;
    let miss = 0;
    for (let i = 0; i < len; i++) {
      const d = at(i) < dark;
      if (d) {
        if (start < 0) start = i;
        miss = 0;
      } else if (start >= 0 && ++miss > gap) {
        const end = i - miss;
        if (end - start + 1 >= lim) out.push([start, end]);
        start = -1;
        miss = 0;
      }
    }
    if (start >= 0 && len - miss - start >= lim) out.push([start, len - 1 - miss]);
    return out;
  };
  const merge = (rows, key) => {
    const out = [];
    for (const r of rows) {
      const last = out[out.length - 1];
      if (last && r.p - last.p1 <= 1 && Math.min(r.b, last.b) - Math.max(r.a, last.a) > 0.8 * Math.min(r.b - r.a, last.b - last.a)) {
        last.p1 = r.p;
        last.a = Math.min(last.a, r.a);
        last.b = Math.max(last.b, r.b);
      } else out.push({ p0: r.p, p1: r.p, a: r.a, b: r.b });
    }
    return out.map((r) => ({ [key]: (r.p0 + r.p1) / 2, t: r.p1 - r.p0 + 1, a: r.a, b: r.b }));
  };
  const hRows = [];
  for (let y = ry0; y < ry1; y++) for (const [a, b] of segs(rx1 - rx0, (i) => data[y * width + rx0 + i], minH)) hRows.push({ p: y, a: a + rx0, b: b + rx0 });
  hRows.sort((p, q) => p.a - q.a || p.p - q.p);
  const h = merge(hRows.sort((p, q) => p.p - q.p), 'y').map((r) => ({ y: r.y, x0: r.a, x1: r.b, t: r.t }));
  const vCols = [];
  for (let x = rx0; x < rx1; x++) for (const [a, b] of segs(ry1 - ry0, (i) => data[(ry0 + i) * width + x], minV)) vCols.push({ p: x, a: a + ry0, b: b + ry0 });
  const v = merge(vCols.sort((p, q) => p.p - q.p), 'x').map((r) => ({ x: r.x, y0: r.a, y1: r.b, t: r.t }));
  return { h, v };
}

const COLS = [
  ['desc', /DESC/i],
  ['qty', /QTY|QUANT/i],
  ['code', /CODE|TAG/i],
  ['make', /MAKE|BRAND/i],
  ['sl', /SL|S\.?\s*NO|^NO/i],
];

/**
 * Read a ruled table cell by cell. `anchor` is a header word (pt) such as DESCRIPTION; the
 * table is the block of horizontal rules around it. Returns words tagged with `col`, or null.
 */
export async function readRuledTable(worker, image, gray, k, anchor) {
  const ax = ((anchor.x0 + anchor.x1) / 2) * k;
  const ay = anchor.y0 * k;
  const rx0 = 0;
  const rx1 = gray.width;
  const ry0 = Math.max(0, Math.round(ay - 40 * k));
  const ry1 = Math.min(gray.height, Math.round(ay + 320 * k));
  const { h } = findRules(gray, rx0, ry0, rx1, ry1, { minH: Math.round(120 * k), minV: 1e9 });
  const across = h.filter((r) => r.x0 < ax && r.x1 > ax);
  const top = across.filter((r) => r.y < ay + 2 * k).pop();
  if (!top) return null;
  const rules = [top];
  for (const r of across) if (r.y > rules[rules.length - 1].y + 4 * k && r.y - rules[rules.length - 1].y < 45 * k) rules.push(r);
  if (rules.length < 3) return null;
  const tx0 = Math.min(...rules.map((r) => r.x0));
  const tx1 = Math.max(...rules.map((r) => r.x1));
  const tyBot = rules[rules.length - 1].y;
  const { v } = findRules(gray, Math.round(tx0 - 3), Math.round(top.y), Math.round(tx1 + 3), Math.round(tyBot + 1), { minH: 1e9, minV: Math.round((tyBot - top.y) * 0.75) });
  const xs = v.map((c) => c.x);
  if (xs.length < 3) return null;
  const inset = (a, b, ta, tb) => [a + ta / 2 + 2, b - tb / 2 - 2];
  const cellRect = (i, j) => {
    const [x0, x1] = inset(xs[j], xs[j + 1], v[j].t, v[j + 1].t);
    const [y0, y1] = inset(rules[i].y, rules[i + 1].y, rules[i].t, rules[i + 1].t);
    return { left: Math.round(x0), top: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
  };
  // header: name the columns
  await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
  const cols = [];
  const out = [];
  for (let j = 0; j < xs.length - 1; j++) {
    const rect = cellRect(0, j);
    if (rect.width < 4 || rect.height < 4) {
      cols.push(null);
      continue;
    }
    const r = await worker.recognize(image, { rectangle: rect });
    const t = (r.data.text || '').replace(/\s+/g, ' ').trim();
    const name = COLS.find(([, re]) => re.test(t))?.[0] || null;
    cols.push(name);
    if (t) out.push({ text: t.replace(/[|[\](){}]/g, '').trim(), conf: Math.round(r.data.confidence), x0: rect.left / k, y0: rect.top / k, x1: (rect.left + rect.width) / k, y1: (rect.top + rect.height) / k, col: name, head: true });
  }
  if (!cols.includes('desc')) return null;
  // body cells
  for (let i = 1; i < rules.length - 1; i++) {
    for (let j = 0; j < xs.length - 1; j++) {
      const rect = cellRect(i, j);
      if (rect.width < 4 || rect.height < 4) continue;
      const digits = cols[j] === 'qty' || cols[j] === 'sl';
      await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: digits ? '0123456789' : '' });
      const r = await worker.recognize(image, { rectangle: rect });
      const t = (r.data.text || '').replace(/\s+/g, ' ').replace(/^[|[\](){}_]+|[|[\](){}_]+$/g, '').trim();
      if (!t || r.data.confidence < 20) continue;
      const cy = (rules[i].y + rules[i + 1].y) / 2 / k;
      out.push({ text: t, conf: Math.round(r.data.confidence), x0: rect.left / k, y0: cy - 3, x1: (rect.left + rect.width) / k, y1: cy + 3, col: cols[j] });
    }
  }
  await worker.setParameters({ tessedit_char_whitelist: '' });
  return { words: out, box: [tx0 / k, top.y / k, tx1 / k, tyBot / k] };
}

/**
 * @param {object} worker  tesseract.js worker (createWorker('eng'))
 * @param {*} image        anything tesseract accepts (canvas, URL, buffer, path)
 * @param {{ pxPerPt: number, width: number, height: number, template?: boolean, gray?: object }} o
 *   width/height in px of the image (upright landscape sheet); gray = grayFromRgba(...) of the same
 *   image, used to find table rules (optional).
 */
export async function ocrSheet(worker, image, o) {
  const k = o.pxPerPt;
  await worker.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
  const { data } = await worker.recognize(image);
  const words = (data.words || [])
    .filter((w) => w.text && w.text.trim())
    .map((w) => ({ text: w.text.trim(), conf: Math.round(w.confidence), x0: w.bbox.x0 / k, y0: w.bbox.y0 / k, x1: w.bbox.x1 / k, y1: w.bbox.y1 / k }));
  // Second reading with automatic page layout: the sparse pass sometimes garbles a ruled table
  // (depends on the renderer's anti-aliasing). Keep the more confident reading of each word.
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const auto = await worker.recognize(image);
  mergeWords(
    words,
    (auto.data.words || []).filter((w) => w.text && w.text.trim()).map((w) => ({ text: w.text.trim(), conf: Math.round(w.confidence), x0: w.bbox.x0 / k, y0: w.bbox.y0 / k, x1: w.bbox.x1 / k, y1: w.bbox.y1 / k })),
  );
  // Ruled table with a DESCRIPTION header (panel legend): read cell by cell when pixels are available
  let table = null;
  const anchor = o.gray && words.find((w) => /DESCRIPTION/i.test(w.text) && w.y0 < 500);
  if (anchor) table = await readRuledTable(worker, image, o.gray, k, anchor);
  if (table) {
    const [x0, y0, x1, y1] = table.box;
    for (let i = words.length - 1; i >= 0; i--) {
      const w = words[i];
      const cx = (w.x0 + w.x1) / 2;
      const cy = (w.y0 + w.y1) / 2;
      if (cx > x0 && cx < x1 && cy > y0 && cy < y1) words.splice(i, 1);
    }
    words.push(...table.words);
  }
  // Panel legend table without pixel access: single-digit quantities are skipped by the sparse pass (ruled table) –
  // read the QTY cell of every row on its own.
  const qtyHead = words.find((w) => /QTY/i.test(w.text));
  const descHead = qtyHead && words.find((w) => /DESCRIPTION/i.test(w.text) && Math.abs(w.y0 - qtyHead.y0) < 6);
  const codeHead = qtyHead && words.find((w) => /^CODE/i.test(w.text) && Math.abs(w.y0 - qtyHead.y0) < 6);
  if (!table && qtyHead && descHead) {
    const legendWord = words.find((w) => /^LEGEND/i.test(w.text) && w.y0 > qtyHead.y1);
    const yEnd = legendWord ? legendWord.y0 - 1 : Math.min(qtyHead.y1 + 260, 520);
    const xEnd = codeHead ? codeHead.x0 - 8 : descHead.x1 + 40;
    const rowWords = words.filter((w) => w.x0 > descHead.x0 - 45 && w.x0 < xEnd && w.y0 > qtyHead.y1 + 4 && w.y1 < yEnd && /[A-Z]{2}/i.test(w.text));
    const rows = [];
    for (const w of rowWords) {
      const cy = (w.y0 + w.y1) / 2;
      if (!rows.some((r) => Math.abs(r - cy) < 4.5)) rows.push(cy);
    }
    const qx0 = qtyHead.x0 + (qtyHead.text.startsWith('|') ? 1.5 : 0);
    const qx1 = qtyHead.x1;
    const inCol = (w) => w.x0 >= qx0 - 4 && w.x1 <= qx1 + 4 && w.y0 > qtyHead.y1 && w.y1 < yEnd && /^\d{1,2}$/.test(w.text);
    for (let i = words.length - 1; i >= 0; i--) if (inCol(words[i])) words.splice(i, 1);
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
    for (const cy of rows.sort((a, b) => a - b)) {
      const rect = { left: Math.round(qx0 * k), top: Math.round((cy - 5.5) * k), width: Math.round((qx1 - qx0) * k), height: Math.round(11 * k) };
      if (rect.left + rect.width > o.width || rect.top + rect.height > o.height || rect.top < 0) continue;
      const r = await worker.recognize(image, { rectangle: rect });
      const t = (r.data.text || '').trim();
      if (/^\d{1,2}$/.test(t)) words.push({ text: t, conf: Math.round(r.data.confidence), x0: qx0 + 2, y0: cy - 3, x1: qx1 - 2, y1: cy + 3, col: 'qty' });
    }
    await worker.setParameters({ tessedit_char_whitelist: '' });
  }
  const cells = {};
  if (o.template !== false) {
    for (const [key, [x0, y0, x1, y1, psm]] of Object.entries(TB_CELLS)) {
      await worker.setParameters({ tessedit_pageseg_mode: psm || '7' });
      const rect = { left: Math.round(x0 * k), top: Math.round(y0 * k), width: Math.round((x1 - x0) * k), height: Math.round((y1 - y0) * k) };
      if (rect.left + rect.width > o.width || rect.top + rect.height > o.height) continue;
      const r = await worker.recognize(image, { rectangle: rect });
      cells[key] = { text: (r.data.text || '').replace(/\s+\n/g, '\n').trim(), conf: Math.round(r.data.confidence || 0) };
    }
  }
  return { words, lines: groupLines(words), cells, size: { w: o.width / k, h: o.height / k } };
}
