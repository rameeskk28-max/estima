// Pump catalogue reader (Franklin Electric / FPS product catalogues, text + vector PDFs).
// Reads:  duty tables "Q = Delivery … m³/h … H" → head per model and flow (+ rated kW, application range in bold)
//         technical-data tables (rows that start with a model name) → current, motor size, dimensions, weight
//         motor tables (Power P2 / V nom / I max / I min …) → current at 400 V by series + kW
//         materials tables (Ref. No. | Part description | Material) → materials list
//         performance-curve pages → efficiency, power, NPSH curves per model (see curves.js)
// Output is plain JSON so it can be stored (browser + cloud library) and used by the selector.
import { pagePaths } from './vector.js';
import { readCurvePage } from './curves.js';
import { looksGarbled, glyphTextItems } from './glyphText.js';

const NUM = /^-?\d+(?:[.,]\d+)?$/;
const num = (s) => Number(String(s).trim().replace(',', '.'));
export const normName = (s) => String(s || '').toUpperCase().replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
const keyOf = (s) => normName(s).replace(/[\s\-_/.]+/g, '');
const ctl = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '');

function lines(items, tol = 2.6) {
  const out = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = out.find((x) => Math.abs(x.y - it.y) <= tol);
    if (r) r.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  out.forEach((r) => r.items.sort((a, b) => a.x - b.x));
  return out.sort((a, b) => a.y - b.y);
}
const txt = (its) => its.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
const isModelText = (s) => /[A-Z]/i.test(s) && /\d/.test(s) && !NUM.test(s) && s.trim().length >= 3 && !/^\[|m³|m3|l\/min|gpm|gmp|l\/sec|^US\b|kW|HP|Hz|mm|^Ref/i.test(s.trim());

/** Header label of a column: text of the header lines that overlap the cell horizontally (top → bottom). */
function headerLabel(headerItems, cx, short = false) {
  const hs = headerItems.filter((h) => h.x - 4 <= cx && h.x + h.w + 4 >= cx).sort((a, b) => a.y - b.y || a.x - b.x);
  if (short) return hs.length ? ctl(hs[hs.length - 1].str).trim() : '';
  return hs
    .map((h) => ctl(h.str).trim())
    .join(' ')
    .replace(/\s+/g, ' ');
}

/** "m³/h" flow label of a duty-table header line – one item ("m3/h 0") or split ("m" + superscript "3" + "/h 0"). */
function m3hLabel(items) {
  for (let k = 0; k < items.length; k++) {
    const s = ctl(items[k].str).trim();
    if (/^m\s*[³3]\s*\/\s*h\b/i.test(s)) return { x: items[k].x, w: items[k].w, tail: s.replace(/^m\s*[³3]\s*\/\s*h/i, '').trim() };
    if (/^m$/i.test(s)) {
      const nx = items.slice(k + 1, k + 3).find((i) => /^\/\s*h\b/i.test(ctl(i.str).trim()) && i.x - (items[k].x + items[k].w) < 14);
      if (nx) return { x: items[k].x, w: nx.x + nx.w - items[k].x, tail: ctl(nx.str).trim().replace(/^\/\s*h/i, '').trim() };
    }
  }
  return null;
}

/** "EGT/F 7 T" → ["EGT 7 T", "EGF 7 T"] (one table row for two series sharing the hydraulics). */
export function expandName(raw) {
  const n = normName(raw);
  const n2 = n.replace(/\s*\*+$/, '');
  const m = n2.match(/^([A-Z]+?)([A-Z])\s*\/\s*([A-Z])\s+(\d.*)$/);
  return m ? [`${m[1]}${m[2]} ${m[4]}`, `${m[1]}${m[3]} ${m[4]}`] : [n2];
}

/* ------------------------------------------------------------------ */
/* Duty tables                                                         */
/* ------------------------------------------------------------------ */
function dutyTables(pageItems, pageNo) {
  const ls = lines(pageItems);
  const out = [];
  ls.forEach((ln, li) => {
    const lab = m3hLabel(ln.items);
    if (!lab) return;
    const cols = [];
    const tail = lab.tail;
    if (NUM.test(tail)) cols.push({ q: num(tail), x: lab.x + lab.w - 3 });
    for (const i of ln.items) if (i.x > lab.x + lab.w - 1 && NUM.test(i.str.trim())) cols.push({ q: num(i.str), x: i.x + i.w / 2 });
    if (cols.length < 4) return;
    const firstX = Math.min(...cols.map((c) => c.x)) - 14;
    // header block (for [kW] column) = lines between the previous table and this one
    const head = ls.slice(Math.max(0, li - 6), li + 4).flatMap((l) => l.items);
    // P1 (absorbed) and P2 (motor) both in kW: take the [kW] column nearest the P₂ heading
    // (header "P" + subscript "2" next to it); otherwise the first [kW] column
    const kws = head.filter((i) => /^\[?kW\]?$/i.test(i.str.trim()) && i.x < firstX).sort((a, b) => a.x - b.x);
    const p2 = head.find((i) => /^P$/.test(i.str.trim()) && head.some((j) => j.str.trim() === '2' && j.x > i.x && j.x - (i.x + i.w) < 6 && Math.abs(j.y - i.y) < 6));
    const kwH = p2 && kws.length > 1 ? kws.reduce((b, k) => (Math.abs(k.x - p2.x) < Math.abs(b.x - p2.x) ? k : b)) : kws[0];
    // section title above the table (phase)
    const above = ls.filter((l) => l.y < ln.y && l.y > ln.y - 90).map((l) => txt(l.items)).join(' ');
    const before = ls.filter((l) => l.y < ln.y).map((l) => txt(l.items));
    const phaseText = [...before].reverse().find((t) => /(SINGLE|THREE)[- ]PHASE/i.test(t)) || above;
    const headTxt = txt(ls.slice(Math.max(0, li - 4), li + 1).flatMap((l) => l.items));
    const phase = /\b1\s*x\s*\d{3}\s*V/i.test(headTxt) ? 1 : /\b3\s*x\s*\d{3}\s*V/i.test(headTxt) ? 3 : /SINGLE[- ]PHASE/i.test(phaseText) ? 1 : 3;
    // current: [A] column (single phase) or the cell under the "3x400 V" heading (three phase)
    const aH = head.filter((i) => /^\[A\]$/i.test(i.str.trim()) && i.x < firstX).sort((x, y) => x.x - y.x)[0];
    const v400 = head.find((i) => /3\s*x\s*400\s*V/i.test(i.str) && i.x < firstX);
    const near = (items, h, tol) => h && items.find((i) => NUM.test(i.str.trim()) && Math.abs(i.x + i.w / 2 - (h.x + h.w / 2)) < tol);
    // lines below the header: model names, head cells, phase tag ("1 ~", "3 ~ HH")
    const body = [];
    for (const r of ls.slice(li + 1)) {
      if (m3hLabel(r.items)) break;
      if (/l\s*\/\s*(min|sec|s)\b|gpm|Q\s*=\s*Delivery|H\s*=\s*Total/i.test(txt(r.items))) continue; // header lines of the next table / flow units
      const tagI = r.items.find((i) => i.x < firstX && /^[13]\s*~/.test(ctl(i.str).trim()));
      const names = r.items.filter((i) => i.x < firstX && i !== tagI && isModelText(i.str) && i.str.trim() !== '-' && !/~|^\d+\s*(CC|DC|V)$|^\d\s*x\s*\d{3}\s*V/i.test(i.str.trim()));
      const cells = r.items.filter((i) => NUM.test(i.str.trim()) && i.x + i.w / 2 > firstX);
      const last = body.filter((x) => x.cells.length >= 2).pop();
      if (!names.length && !cells.length && !tagI) {
        if (last && r.y - last.r.y > 30) break;
        continue;
      }
      if (!names.length && cells.length < 2) continue;
      body.push({ r, names, cells, tag: tagI ? ctl(tagI.str).trim().match(/^([13])\s*~\s*(.*)$/) : null });
    }
    const rows = [];
    const seen = new Set();
    for (const b of body) {
      if (b.cells.length < 2) continue;
      let names = b.names;
      // "1 ~ / 3 ~" rows of one model: the name sits on its own line between them (or on one of the rows)
      if (!names.length && b.tag) {
        const nb = body.filter((x) => x.names.length && Math.abs(x.r.y - b.r.y) <= 12).sort((x, y) => Math.abs(x.r.y - b.r.y) - Math.abs(y.r.y - b.r.y))[0];
        if (nb) names = nb.names;
      }
      if (!names.length) continue;
      const rowPhase = b.tag ? Number(b.tag[1]) : phase;
      const suffix = b.tag && b.tag[2] ? ` ${normName(b.tag[2])}` : '';
      const list = names.flatMap((n) => expandName(n.str)).map((n) => n + suffix).filter((n) => !seen.has(`${n}|${rowPhase}`));
      if (!list.length) continue;
      list.forEach((n) => seen.add(`${n}|${rowPhase}`));
      const h = cols.map(() => null);
      const font = cols.map(() => null);
      for (const c of b.cells) {
        const cx = c.x + c.w / 2;
        const k = cols.reduce((bk, col, j) => (Math.abs(col.x - cx) < Math.abs(cols[bk].x - cx) ? j : bk), 0);
        if (Math.abs(cols[k].x - cx) < 14 && h[k] == null) {
          h[k] = num(c.str);
          font[k] = c.font;
        }
      }
      const kwI = near(b.r.items, kwH, 12);
      const aI = rowPhase === 3 && v400 ? near(b.r.items, v400, 14) : near(b.r.items, aH, 12);
      const dcI = b.r.items.find((i) => i.x < firstX && /^\d+\s*(CC|DC)$/i.test(i.str.trim()));
      rows.push({ y: b.r.y, dc: dcI ? parseInt(dcI.str, 10) : null, names: list, phase: rowPhase, nameFont: names[0].font, h, font, kw: kwI ? num(kwI.str) : null, amps: aI ? num(aI.str) : null });
    }
    for (const r of rows) {
      const pts = cols.map((c, k) => [c.q, r.h[k]]).filter(([, v]) => v != null);
      if (pts.length < 3) continue;
      // bold (= name font) head cells mark the application range when the table uses two fonts
      const fonts = new Set(r.font.filter(Boolean));
      let range = null;
      if (fonts.size > 1) {
        const qs = cols.map((c, k) => (r.font[k] === r.nameFont && r.h[k] != null ? c.q : null)).filter((v) => v != null);
        if (qs.length >= 2) range = [Math.min(...qs), Math.max(...qs)];
      }
      for (const name of r.names) out.push({ name, phase: r.phase, kw: r.kw, amps: r.amps, dc: r.dc, pts, range, page: pageNo, headY: ln.y });
    }
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Rows that start with a model name: technical data / dimensions      */
/* ------------------------------------------------------------------ */
function techRows(pageItems, pageNo, knownKeys) {
  const ls = lines(pageItems);
  const out = [];
  ls.forEach((ln, li) => {
    const first = ln.items[0];
    if (!first || !isModelText(first.str)) return;
    const k = keyOf(first.str);
    if (!knownKeys.some((kk) => k === kk || k === `${kk}T` || k.startsWith(kk))) return;
    const cells = ln.items.slice(1).filter((i) => NUM.test(i.str.trim()) || /^\d+\s*\/\s*\d+$/.test(i.str.trim()));
    if (cells.length < 3) return;
    // header = text lines above the first data row of this block (up to 70 pt)
    let top = li;
    while (top > 0 && ls[top - 1].items[0] && isModelText(ls[top - 1].items[0].str) && ln.y - ls[top - 1].y < 400) top--;
    const y0 = ls[top].y;
    const head = ls.filter((l) => l.y < y0 - 1 && l.y > y0 - 70).flatMap((l) => l.items.filter((i) => !NUM.test(i.str.trim()) || /^\d+$/.test(i.str.trim()) === false));
    const fields = {};
    const short = {};
    for (const c of cells) {
      const label = headerLabel(head, c.x + c.w / 2) || `col${Math.round(c.x)}`;
      let lab = label;
      let n = 2;
      while (fields[lab] !== undefined) lab = `${label} #${n++}`;
      fields[lab] = NUM.test(c.str.trim()) ? num(c.str) : c.str.trim();
      short[lab] = headerLabel(head, c.x + c.w / 2, true);
    }
    out.push({ name: normName(first.str), fields, short, page: pageNo, y: ln.y, y0: Math.min(...head.map((h) => h.y), y0) });
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Motor tables (rows start with kW, series label on its own line)     */
/* ------------------------------------------------------------------ */
function motorRows(pageItems, pageNo) {
  const ls = lines(pageItems);
  const title = txt(ls.slice(0, 6).flatMap((l) => l.items));
  if (!/motor/i.test(title)) return [];
  const out = [];
  const hdrIdx = ls.findIndex((l) => l.items.some((i) => /^\[kW\]$/i.test(i.str.trim())));
  if (hdrIdx < 0) return [];
  const head = ls.slice(Math.max(0, hdrIdx - 5), hdrIdx + 1).flatMap((l) => l.items);
  const kwH = head.find((i) => /^\[kW\]$/i.test(i.str.trim()));
  const labels = ls.filter((l) => l.y > ls[hdrIdx].y && l.items.length <= 2 && isModelText(txt(l.items))).map((l) => ({ y: l.y, name: normName(txt(l.items)) }));
  for (const l of ls.filter((x) => x.y > ls[hdrIdx].y)) {
    const nums = l.items.filter((i) => NUM.test(i.str.trim()) || /^\d+\/\d+$/.test(i.str.trim()));
    if (nums.length < 5) continue;
    const kwI = nums.find((i) => Math.abs(i.x + i.w / 2 - (kwH.x + kwH.w / 2)) < 16);
    if (!kwI) continue;
    const fields = {};
    for (const c of nums) fields[headerLabel(head, c.x + c.w / 2) || `col${Math.round(c.x)}`] = NUM.test(c.str.trim()) ? num(c.str) : c.str.trim();
    const series = labels.length ? labels.reduce((b, x) => (Math.abs(x.y - l.y) < Math.abs(b.y - l.y) ? x : b)).name : '';
    const inline = l.items.find((i) => isModelText(i.str) && !NUM.test(i.str));
    out.push({ series: inline ? normName(inline.str) : series, kw: num(kwI.str), fields, title: normName(title), page: pageNo });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Materials (Ref. No. | Part description | Material …)                */
/* ------------------------------------------------------------------ */
function materials(pageItems) {
  const ls = lines(pageItems);
  const out = [];
  ls.forEach((ln, li) => {
    const mat = ln.items.find((i) => /^Material$/i.test(i.str.trim()));
    const desc = ln.items.find((i) => /description/i.test(i.str));
    const ref = ln.items.find((i) => /^Ref/i.test(i.str.trim()));
    if (!mat || !desc || !ref) return;
    const heads = [...ls[li].items, ...(ls[li + 1] && ls[li + 1].y - ln.y < 12 ? ls[li + 1].items : [])].filter((i) => !NUM.test(i.str.trim())).sort((a, b) => a.x - b.x);
    const mi = heads.indexOf(mat);
    const descMax = (desc.x + mat.x) / 2;
    const matMax = heads[mi + 1] ? (mat.x + heads[mi + 1].x) / 2 : 9999;
    const section = [...ls.slice(0, li)].reverse().find((l) => l.items.length === 1 && /^[A-Z]{2,5}$/.test(l.items[0].str.trim()) && l.items[0].x < 120);
    const recs = [];
    const body = [];
    for (const l of ls.slice(li + 1)) {
      if (l.items.some((i) => /^Ref/i.test(i.str.trim()))) break;
      if (body.length && l.y - body[body.length - 1].y > 30) break;
      const its = l.items.filter((i) => i.x > ref.x - 15);
      if (!its.length) continue;
      body.push({ y: l.y, its });
      const r = its.find((i) => /^\d{1,2}(\.\d{2})?$/.test(i.str.trim()) && i.x < desc.x);
      if (r) recs.push({ y: l.y, ref: r.str.trim(), desc: [], mat: [] });
    }
    for (const b of body)
      for (const i of b.its) {
        const rec = recs.length ? recs.reduce((x, y) => (Math.abs(y.y - b.y) < Math.abs(x.y - b.y) ? y : x)) : null;
        if (!rec || Math.abs(rec.y - b.y) > 14 || i.str.trim() === rec.ref) continue;
        const cx = i.x + i.w / 2;
        if (i.x >= desc.x - 30 && cx < descMax) rec.desc.push({ y: b.y, s: i.str.trim() });
        else if (cx >= descMax && cx < matMax) rec.mat.push({ y: b.y, s: i.str.trim() });
      }
    for (const r of recs) {
      const d = r.desc.sort((a, b) => a.y - b.y).map((x) => x.s).join(' ').replace(/\s+/g, ' ').trim();
      const m = r.mat.sort((a, b) => a.y - b.y).map((x) => x.s).join(' ').replace(/\s+/g, ' ').trim();
      if (d) out.push({ ref: r.ref, part: d, material: m, section: section ? normName(section.items[0].str) : '' });
    }
  });
  return out;
}

/**
 * Part of the dimensions page that holds the drawing: the larger free band above or below
 * the technical tables (fractions of the page height, from the top).
 */
function cropBand(pg, rows) {
  if (!pg || !rows.length) return null;
  const top = Math.min(...rows.map((r) => r.y0)) - 8;
  const bot = Math.max(...rows.map((r) => r.y)) + 10;
  const above = [pg.H * 0.06, top];
  const below = [bot, pg.H * 0.95];
  const band = above[1] - above[0] >= below[1] - below[0] ? above : below;
  if (band[1] - band[0] < pg.H * 0.15) return null;
  const inBand = pg.items.filter((i) => i.y > band[0] && i.y < band[1]);
  // skip page titles / banners (large text) at the top of the band
  const big = inBand.filter((i) => i.sz >= 13 && i.y < band[0] + (band[1] - band[0]) * 0.4);
  if (big.length) band[0] = Math.max(band[0], Math.max(...big.map((i) => i.y)) + 6);
  // leave out a small table beside the drawing (rows with 4+ numbers)
  let left = 0;
  const numRows = lines(inBand).filter((l) => l.items.filter((i) => NUM.test(i.str.trim())).length >= 4);
  if (numRows.length >= 2) {
    const maxX = Math.max(...numRows.flatMap((l) => l.items.filter((i) => NUM.test(i.str.trim())).map((i) => i.x + i.w)));
    if (maxX < pg.W * 0.55) left = maxX + 22;
  }
  return { top: Number((band[0] / pg.H).toFixed(3)), bottom: Number((band[1] / pg.H).toFixed(3)), left: Number((left / pg.W).toFixed(3)) };
}

/** Keep about 40 points of a digitised curve (enough for interpolation and drawing). */
function thin(pts, n = 40) {
  if (!pts || pts.length <= n) return pts;
  const out = [];
  for (let k = 0; k < n; k++) out.push(pts[Math.round((k * (pts.length - 1)) / (n - 1))]);
  return out.map(([q, v]) => [Number(q.toFixed(2)), Number(v.toFixed(2))]);
}

/* ------------------------------------------------------------------ */
/* Whole catalogue                                                     */
/* ------------------------------------------------------------------ */
/**
 * @param {Uint8Array} bytes
 * @param {any} pdfjs pdfjs-dist module
 * @param {{ name?: string, onProgress?: (m:string)=>void }} opts
 */
export async function readCatalogue(bytes, pdfjs, { name = '', onProgress = () => {} } = {}) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(0), verbosity: 0, isEvalSupported: false }).promise;
  const pages = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      onProgress(`Reading page ${p} of ${doc.numPages}…`);
      const page = await doc.getPage(p);
      const H = page.getViewport({ scale: 1 }).viewBox[3];
      const tc = await page.getTextContent();
      let items = tc.items
        .filter((t) => t.str && t.str.trim())
        .map((t) => ({ str: t.str, x: t.transform[4], y: H - t.transform[5], w: t.width, sz: Math.abs(t.transform[3]) || Math.abs(t.transform[0]), font: t.fontName, rot: Math.abs(t.transform[1]) > 0.1, page: p }));
      // fonts without a character map (glyph numbers instead of text): rebuild the text from the glyph codes
      if (looksGarbled(items)) items = await glyphTextItems(page, pdfjs.OPS, p);
      const text = items.map((i) => ctl(i.str)).join(' ');
      let curves = null;
      if (/performance curves?|curve/i.test(text) && /(effi?e?ciency|npsh|power)/i.test(text)) {
        curves = readCurvePage(items, await pagePaths(page, pdfjs.OPS));
      }
      pages.push({ p, items, text, curves, H, W: page.getViewport({ scale: 1 }).viewBox[2] });
    }
  } finally {
    doc.destroy();
  }

  // series / type from the cover ("EM SERIES 50 Hz", "VERTICAL CLOSE-COUPLED MULTISTAGE PUMPS")
  const cover = lines(pages[0]?.items || []).map((l) => txt(l.items));
  const seriesLine = cover.find((t) => /SERIES/i.test(t)) || '';
  const series = (seriesLine.match(/^(.*?)\s+SERIES/i)?.[1] || '').trim();
  const typeLine = cover[cover.indexOf(seriesLine) + 1] || '';
  const freq = /60\s*Hz/i.test(seriesLine) ? 60 : 50;

  onProgress('Reading duty tables…');
  const duty = pages.flatMap((pg) => dutyTables(pg.items, pg.p));
  const keys = [...new Set(duty.map((d) => keyOf(d.name)))];
  const dutyPages = new Set(duty.map((d) => d.page));
  // technical data: whole page, or (pages that also hold a duty table) only the part above the duty tables
  const dutyTop = new Map();
  for (const d of duty) dutyTop.set(d.page, Math.min(dutyTop.get(d.page) ?? Infinity, d.headY - 60));
  const tech = pages.flatMap((pg) => techRows(dutyPages.has(pg.p) ? pg.items.filter((i) => i.y < dutyTop.get(pg.p)) : pg.items, pg.p, keys));
  const motors = pages.flatMap((pg) => motorRows(pg.items, pg.p));
  const mats = pages.flatMap((pg) => materials(pg.items));

  // curves per page → models (labels like "32-200/075" or "EM 3/9"; one unlabelled curve = whole page family)
  const curvePages = pages
    .filter((pg) => pg.curves?.length)
    .map((pg) => {
      const t = lines(pg.items).map((l) => txt(l.items)).find((x) => /performance curves?/i.test(x)) || '';
      const fam = normName(t.replace(/[-–]?\s*performance curves?.*$/i, ''));
      const core = (fam.match(/\d+\s*-\s*\d+/)?.[0] || fam.split('/').pop() || '').replace(/\s+/g, '');
      return { page: pg.p, fam, core, panels: pg.curves };
    });

  const models = [];
  // section heading of each page: the top-most all-capital line ("VERTICAL MULTISTAGE ELECTRIC PUMPS")
  const sectionOf = new Map(
    pages.map((pg) => {
      const top = lines(pg.items.filter((i) => !i.rot && i.y < 90))
        .map((l) => txt(l.items).trim())
        .find((t) => /[A-Z]{3}/.test(t) && t === t.toUpperCase() && t.split(/\s+/).length >= 2 && /PUMP|MOTOR|SUBMERSIBLE|MULTISTAGE|SUCTION|IN-?LINE|BOOSTER/.test(t));
      return [pg.p, top || ''];
    }),
  );
  for (const d of duty) {
    const k = keyOf(d.name);
    const kd = normName(d.name);
    const pageCurves = curvePages.find((cp) => {
      const nk = kd.replace(/\s+/g, '');
      return cp.core && (nk.includes(`${cp.core}/`) || nk.startsWith(cp.core.replace(/\s+/g, '')));
    });
    const curve = (type) => {
      if (!pageCurves) return null;
      const pn = pageCurves.panels.find((x) => x.type === type);
      if (!pn || !pn.curves.length) return null;
      const lab = pn.curves.find((c) => c.label && kd.replace(/\s+/g, '').includes(normName(c.label).replace(/\s+/g, '')));
      if (lab) return lab.pts;
      if (pn.curves.length === 1 && !pn.curves[0].label) return pn.curves[0].pts;
      return null;
    };
    const headPanel = pageCurves?.panels.find((x) => x.type === 'head');
    // technical data: exact name, or name + "T" (three-phase), or the row naming this model first
    // electrical row ("…T" three phase / "…M" single phase) + dimensions row (plain name); either may be missing
    const elec = tech.find((r) => keyOf(r.name) === `${k}${d.phase === 3 ? 'T' : 'M'}`);
    const plain = tech.find((r) => keyOf(r.name) === k);
    const t = plain || elec || null;
    const f = { ...(plain?.fields || {}), ...(elec?.fields || {}) };
    const shortOf = { ...(plain?.short || {}), ...(elec?.short || {}) };
    // electrical values: the phase's own row first, then the plain row
    const pick = (re, not) => {
      for (const src of [elec?.fields, plain?.fields]) {
        const e = Object.entries(src || {}).find(([lab]) => re.test(lab) && !(not && not.test(lab)));
        if (e) return e[1];
      }
      return null;
    };
    let current = d.amps ?? (d.phase === 3 ? pick(/380|400|415/, /\bkW\b/) ?? pick(/CURRENT|\[A\]/i) : pick(/CURRENT|\[A\]/i));
    // rated kW: duty table, else the model code ("50FWC-M-52-1,6T" = 1.6 kW), else technical data
    const nameKw = kd.match(/-(\d+,\d+)\s*[A-Z]{0,2}(?:\s+HH)?$/)?.[1];
    const kw = d.kw ?? (nameKw ? num(nameKw) : null) ?? pick(/NOMINAL POWER.*kW|P\s*[2₂].*kW|^\[?kW\]?$/i, /INPUT|ABSORBED/i);
    // motor table by series + kW (e.g. "FNC 32 125" + 1.1 kW)
    const m = motors.find((mr) => mr.kw === kw && mr.series && keyOf(kd).includes(keyOf(mr.series))) || motors.find((mr) => mr.kw === kw && (!mr.series || /FNS|motor/i.test(mr.title)) && keyOf(mr.title).includes(keyOf(kd.split(' ')[0])));
    if (current == null && m) {
      const vn = Object.entries(m.fields).find(([lab]) => /V\s*nom/i.test(lab))?.[1];
      const imax = Object.entries(m.fields).find(([lab]) => /I\s*max/i.test(lab))?.[1];
      const imin = Object.entries(m.fields).find(([lab]) => /I\s*min/i.test(lab))?.[1];
      const iN = Object.entries(m.fields).find(([lab]) => /^I\s*N\b|I N \[A\]|\[A\]/i.test(lab) && !/I\s*A|max|min/i.test(lab))?.[1];
      const i400 = Object.entries(m.fields).find(([lab]) => /400\s*V/i.test(lab) && !/690|V\s*nom/i.test(lab))?.[1];
      if (imax != null && imin != null) current = String(vn || '').startsWith('230') ? imin : imax;
      else if (i400 != null) current = i400;
      else if (iN != null) current = iN;
    }
    const motorEff = m ? Object.entries(m.fields).find(([lab]) => /ŋ|η|\[%\]/.test(lab))?.[1] ?? null : null;
    const rpm = m ? Object.entries(m.fields).find(([lab, v]) => /rpm|1\/min|min\s*-?1|min⁻/i.test(lab) && Number(v) > 500)?.[1] ?? null : null;
    const cosPhi = m ? Object.entries(m.fields).find(([lab]) => /cos/i.test(lab))?.[1] ?? null : null;
    const voltage = d.dc ? `${d.dc} V DC` : d.phase === 1 ? '1~ 230 V' : '3~ 400 V';
    const family = kd.split(/\s+/)[0];
    models.push({
      section: sectionOf.get(d.page) || '',
      dutyPage: d.page,
      id: `${k}-${d.phase}`,
      name: kd,
      phase: d.phase,
      dc: d.dc || null,
      kw,
      pts: d.pts.map(([q, h]) => [q, h]),
      range: (d.range || headPanel?.range || null)?.map((v) => Number(Number(v).toFixed(2))) || null,
      eff: thin(curve('eff')),
      power: thin(curve('power')),
      npsh: thin(curve('npsh')),
      current: current != null ? Number(current) : null,
      motorSize: pick(/Motor\s*Size|IEC|Frame/i) ?? null,
      weight: pick(/Weight/i),
      dims: Object.fromEntries(
        Object.entries(f)
          .filter(([lab]) => !/CURRENT|POWER|Weight|Size|Capacitor|\[A\]|\[V\]|Voltage|Length|cable|Phase|Float|kW|HP|V$|^col\d/i.test(lab))
          .map(([lab, v]) => [(shortOf[lab] || lab).replace(/^Dimensions \[mm\]\s*/i, ''), v])
          .filter(([lab]) => lab && !/^col\d/.test(lab)),
      ),
      motor: m ? { ...m.fields } : null,
      motorEff,
      cosPhi,
      voltage,
      rpm: rpm || 2900,
      dimsPage: t?.page || null,
      dimsCrop: t ? cropBand(pages.find((pg) => pg.p === t.page), tech.filter((r) => r.page === t.page)) : null,
      curvePage: pageCurves?.page || null,
      materials: mats.filter((x) => !x.section || family.startsWith(x.section) || x.section.startsWith(family)).map(({ ref, part, material }) => ({ ref, part, material })),
    });
  }
  const curveOnly = curveModels(pages, models, mats, freq, typeLine);
  models.push(...curveOnly);
  const famCount = {};
  for (const m of curveOnly) famCount[m.name.split(' ')[0]] = (famCount[m.name.split(' ')[0]] || 0) + 1;
  const mainFam = Object.entries(famCount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return {
    id: `cat-${Date.now().toString(36)}`,
    name,
    make: 'Franklin Electric',
    series: series || mainFam,
    type: typeLine || (curveOnly.length ? curveOnly[0].section : ''),
    freq,
    pages: pages.length,
    read: new Date().toISOString(),
    models,
  };
}

/* ------------------------------------------------------------------ */
/* Catalogues with curve sheets only (FPS INL: one page per pump size,  */
/* one head / power curve per impeller "Ø139/2.2" = diameter / kW)      */
/* ------------------------------------------------------------------ */
const TITLE = /^([A-Z]{2,6})\s+(\d+\s*-\s*\d+(?:\s*\([A-Z]\))?)\s*-\s*(\d)\s*Pole$/i;
const IMP = /^Ø?\s*(\d{2,3}(?:[.,]\d)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/;
const motorCode = (kw) => String(Math.floor(kw * 10 + 1e-6)).padStart(4, '0'); // 0.75 kW → 0007, 18.5 → 0185

/** Rows of the installation-dimension tables: "INL 50-200 F4-0005 … Y2-801-4 … weight". */
function curveTechRows(pages) {
  const out = new Map();
  for (const pg of pages)
    for (const l of lines(pg.items)) {
      const nameI = l.items.find((i) => /^[A-Z]{2,6}\s+\d+-\d+(?:\([A-Z]\))?\s+[FS][24]-\d{4}$/.test(i.str.trim()));
      if (!nameI) continue;
      const rest = l.items.filter((i) => i !== nameI && i.x > nameI.x);
      const nums = rest.filter((i) => NUM.test(i.str.trim())).sort((a, b) => a.x - b.x);
      const frame = rest.find((i) => /^Y\d?-?\d{2,3}[A-Z]?\d?-\d$/i.test(i.str.trim().replace(/\s+/g, '')));
      out.set(keyOf(nameI.str), {
        kw: nums.length ? num(nums[0].str) : null,
        motorSize: frame ? frame.str.trim() : null,
        weight: nums.length > 2 ? num(nums[nums.length - 1].str) : null,
        page: pg.p,
      });
    }
  return out;
}

function curveModels(pages, existing, mats, freq, typeLine = '') {
  const have = new Set(existing.map((m) => keyOf(m.name)));
  const tech = curveTechRows(pages);
  const out = [];
  let lastPole = 2;
  for (const pg of pages) {
    if (!pg.curves?.length) continue;
    const head = pg.curves.find((x) => x.type === 'head');
    if (!head || !head.curves.some((c) => IMP.test(c.label))) continue;
    // title "INL 40-125-2Pole" (may be split into several text pieces; the pole part is sometimes missing)
    const titles = lines(pg.items).flatMap((l) => {
      const runs = [];
      for (const i of l.items) {
        const r = runs[runs.length - 1];
        if (r && i.x - r.end < 4) {
          r.s += i.str.trim();
          r.end = i.x + i.w;
        } else runs.push({ s: i.str.trim(), end: i.x + i.w });
      }
      return runs.map((r) => r.s.replace(/^([A-Z]{2,6})(?=\d)/, '$1 '));
    });
    const tt = titles.map((x) => x.match(TITLE) || x.match(/^([A-Z]{2,6})\s+(\d+\s*-\s*\d+(?:\s*\([A-Z]\))?)$/)).find(Boolean);
    if (!tt) continue;
    const [, ser, size, poles] = tt;
    const family = `${ser.toUpperCase()} ${size.replace(/\s+/g, '')}`;
    const pole = poles ? Number(poles) : lastPole;
    lastPole = pole;
    const clean = (pn) => pn && { ...pn, curves: pn.curves.filter((c) => c.pts.length >= 5 && c.pts.every((q) => q[1] > -0.1)) };
    const power = clean(pg.curves.find((x) => x.type === 'power'));
    const npsh = clean(pg.curves.find((x) => x.type === 'npsh'));
    const heads = clean(head).curves.filter((c) => c.pts[0][1] > 0).sort((x, y) => y.pts[0][1] - x.pts[0][1]);
    const pows = (power?.curves || []).sort((x, y) => Math.max(...y.pts.map((q) => q[1])) - Math.max(...x.pts.map((q) => q[1])));
    // pair power with head curves: same impeller Ø, same label, else by rank (labels on these sheets carry
    // typos: "Ø214/1.1" for 11 kW on the head panel, "Ø207/55" for Ø270 on the power panel)
    const diaOf = (c) => c.label.match(IMP)?.[1];
    const pairOf = (c) =>
      (diaOf(c) && pows.find((x) => diaOf(x) === diaOf(c))) || pows.find((x) => x.label && x.label === c.label) || (pows.length === heads.length ? pows[heads.indexOf(c)] : null);
    // power scale printed without its decimal point (0–40 for 0–4.0 kW): efficiency would be impossible → ÷10
    const etaMax = (hc, pc) =>
      Math.max(0, ...hc.pts.map(([q, h]) => {
        const p = interpAt(pc.pts, q);
        return q > 0 && p > 0 ? (q * h * 998.2 * 9.81) / 3600 / (p * 1000) : 0;
      }));
    const pairs = heads.map((c) => [c, pairOf(c)]).filter(([, pc]) => pc);
    if (pairs.length && Math.max(...pairs.map(([c, pc]) => etaMax(c, pc))) < 0.15)
      for (const pc of pows) pc.pts = pc.pts.map(([q, v]) => [q, v / 10]);
    for (const c of heads) {
      const pwc = pairOf(c);
      // unlabelled head curve: take the label of its power curve
      const m = c.label.match(IMP) || pwc?.label.match(IMP);
      if (!m) continue;
      const dia = num(m[1]);
      const pmax = pwc ? Math.max(...pwc.pts.map((q) => q[1])) : 0;
      let kw = num(m[2]);
      const pk = pwc?.label.match(IMP);
      // label kW far below the power curve (end-of-curve power may pass the rating a little) → typo
      if (pmax && pmax > kw * 1.5) {
        if (pk && num(pk[2]) * 1.5 >= pmax) kw = num(pk[2]);
        else if (kw * 10 * 1.5 >= pmax) kw *= 10;
      }
      const name = `${family} ${freq === 60 ? 'S' : 'F'}${pole}-${motorCode(kw)} Ø${dia}`;
      if (have.has(keyOf(name))) continue;
      have.add(keyOf(name));
      const pts = c.pts.filter(([q, h]) => q >= -0.05 && h > 0).map(([q, h]) => [Math.max(0, q), h]);
      if (pts.length < 3) continue;
      const pw = pwc?.pts || null;
      // efficiency from the head and power curves: η = ρ g Q H / P
      const eff = pw
        ? pts
            .map(([q, h]) => {
              const p = interpAt(pw, q);
              return q > 0 && p > 0 ? [q, Math.min(95, (q * h * 998.2 * 9.81) / 3600 / (p * 1000) * 100)] : null;
            })
            .filter(Boolean)
        : null;
      const np = npsh?.curves.length === 1 ? npsh.curves[0].pts : npsh?.curves.find((x) => x.label === c.label)?.pts || null;
      const td = tech.get(keyOf(`${family} ${freq === 60 ? 'S' : 'F'}${pole}-${motorCode(kw)}`));
      out.push({
        section: /PUMP/i.test(typeLine) ? typeLine.toUpperCase() : ser.toUpperCase() === 'INL' ? 'VERTICAL IN-LINE CENTRIFUGAL PUMPS' : '',
        dutyPage: pg.p,
        id: `${keyOf(name)}-3`,
        name,
        phase: 3,
        dc: null,
        kw,
        pts: thin(pts),
        range: null,
        eff: thin(eff && eff.length > 2 ? eff : null),
        power: thin(pw),
        npsh: thin(np),
        current: null,
        motorSize: td?.motorSize || null,
        weight: td?.weight ?? null,
        dims: { 'Impeller Ø': dia },
        motor: null,
        motorEff: null,
        cosPhi: null,
        voltage: '3~ 400 V',
        rpm: pole === 4 ? (freq === 60 ? 1750 : 1450) : freq === 60 ? 3500 : 2900,
        dimsPage: td?.page || null,
        dimsCrop: null,
        curvePage: pg.p,
        materials: mats.map(({ ref, part, material }) => ({ ref, part, material })),
      });
    }
  }
  return out;
}

function interpAt(pts, x) {
  if (!pts?.length) return null;
  if (x <= pts[0][0]) return pts[0][1];
  if (x >= pts[pts.length - 1][0]) return x - pts[pts.length - 1][0] < 0.5 ? pts[pts.length - 1][1] : null;
  const k = pts.findIndex((q) => q[0] >= x);
  const [x0, y0] = pts[k - 1];
  const [x1, y1] = pts[k];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
}
