// Pump catalogue reader (Franklin Electric / FPS product catalogues, text + vector PDFs).
// Reads:  duty tables "Q = Delivery … m³/h … H" → head per model and flow (+ rated kW, application range in bold)
//         technical-data tables (rows that start with a model name) → current, motor size, dimensions, weight
//         motor tables (Power P2 / V nom / I max / I min …) → current at 400 V by series + kW
//         materials tables (Ref. No. | Part description | Material) → materials list
//         performance-curve pages → efficiency, power, NPSH curves per model (see curves.js)
// Output is plain JSON so it can be stored (browser + cloud library) and used by the selector.
import { pagePaths } from './vector.js';
import { readCurvePage } from './curves.js';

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

/* ------------------------------------------------------------------ */
/* Duty tables                                                         */
/* ------------------------------------------------------------------ */
function dutyTables(pageItems, pageNo) {
  const ls = lines(pageItems);
  const out = [];
  ls.forEach((ln, li) => {
    const lab = ln.items.find((i) => /^m\s*[³3]\s*\/\s*h\b/i.test(ctl(i.str).trim()));
    if (!lab) return;
    const cols = [];
    const tail = ctl(lab.str).replace(/^m\s*[³3]\s*\/\s*h/i, '').trim();
    if (NUM.test(tail)) cols.push({ q: num(tail), x: lab.x + lab.w - 3 });
    for (const i of ln.items) if (i.x > lab.x + lab.w - 1 && NUM.test(i.str.trim())) cols.push({ q: num(i.str), x: i.x + i.w / 2 });
    if (cols.length < 4) return;
    const firstX = Math.min(...cols.map((c) => c.x)) - 14;
    // header block (for [kW] column) = lines between the previous table and this one
    const head = ls.slice(Math.max(0, li - 6), li + 4).flatMap((l) => l.items);
    const kwH = head.find((i) => /^\[?kW\]?$/i.test(i.str.trim()) && i.x < firstX);
    // section title above the table (phase)
    const above = ls.filter((l) => l.y < ln.y && l.y > ln.y - 90).map((l) => txt(l.items)).join(' ');
    const before = ls.filter((l) => l.y < ln.y).map((l) => txt(l.items));
    const phaseText = [...before].reverse().find((t) => /(SINGLE|THREE)[- ]PHASE/i.test(t)) || above;
    const phase = /SINGLE[- ]PHASE/i.test(phaseText) ? 1 : 3;
    const rows = [];
    for (const r of ls.slice(li + 1)) {
      if (r.items.some((i) => /^m\s*[³3]\s*\/\s*h\b/i.test(ctl(i.str).trim()))) break;
      const names = r.items.filter((i) => i.x < firstX && isModelText(i.str) && i.str.trim() !== '-');
      const cells = r.items.filter((i) => NUM.test(i.str.trim()) && i.x + i.w / 2 > firstX);
      if (!names.length) {
        if (rows.length && !cells.length && r.y - rows[rows.length - 1].y > 30) break;
        continue;
      }
      if (cells.length < 2) continue;
      const h = cols.map(() => null);
      const font = cols.map(() => null);
      for (const c of cells) {
        const cx = c.x + c.w / 2;
        const k = cols.reduce((b, col, j) => (Math.abs(col.x - cx) < Math.abs(cols[b].x - cx) ? j : b), 0);
        if (Math.abs(cols[k].x - cx) < 14 && h[k] == null) {
          h[k] = num(c.str);
          font[k] = c.font;
        }
      }
      const kwI = kwH && r.items.find((i) => NUM.test(i.str.trim()) && Math.abs(i.x + i.w / 2 - (kwH.x + kwH.w / 2)) < 12);
      rows.push({ y: r.y, names: names.map((n) => normName(n.str)), nameFont: names[0].font, h, font, kw: kwI ? num(kwI.str) : null });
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
      for (const name of r.names) out.push({ name, phase, kw: r.kw, pts, range, page: pageNo });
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
      const items = tc.items
        .filter((t) => t.str && t.str.trim())
        .map((t) => ({ str: t.str, x: t.transform[4], y: H - t.transform[5], w: t.width, sz: Math.abs(t.transform[3]) || Math.abs(t.transform[0]), font: t.fontName, rot: Math.abs(t.transform[1]) > 0.1, page: p }));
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
  const tech = pages.filter((pg) => !dutyPages.has(pg.p)).flatMap((pg) => techRows(pg.items, pg.p, keys));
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
    const t =
      tech.find((r) => keyOf(r.name) === (d.phase === 3 ? `${k}T` : k)) ||
      tech.find((r) => keyOf(r.name) === k) ||
      (d.phase === 1 ? null : tech.find((r) => keyOf(r.name) === `${k}T`));
    const f = { ...(t?.fields || {}) };
    const pick = (re, not) => {
      const e = Object.entries(f).find(([lab]) => re.test(lab) && !(not && not.test(lab)));
      return e ? e[1] : null;
    };
    let current = d.phase === 3 ? pick(/380|400|415/, /\bkW\b/) ?? pick(/CURRENT|\[A\]/i) : pick(/CURRENT|\[A\]/i);
    const kw = d.kw ?? pick(/NOMINAL POWER.*kW|P2.*kW|^\[?kW\]?$/i, /INPUT/i);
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
    const voltage = d.phase === 1 ? '1~ 230 V' : '3~ 400 V';
    const family = kd.split(/\s+/)[0];
    models.push({
      section: sectionOf.get(d.page) || '',
      dutyPage: d.page,
      id: `${k}-${d.phase}`,
      name: kd,
      phase: d.phase,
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
          .filter(([lab]) => !/CURRENT|POWER|Weight|Size|Capacitor|\[A\]|kW|HP|V$|^col\d/i.test(lab))
          .map(([lab, v]) => [(t?.short?.[lab] || lab).replace(/^Dimensions \[mm\]\s*/i, ''), v])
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
  return {
    id: `cat-${Date.now().toString(36)}`,
    name,
    make: 'Franklin Electric',
    series,
    type: typeLine,
    freq,
    pages: pages.length,
    read: new Date().toISOString(),
    models,
  };
}
