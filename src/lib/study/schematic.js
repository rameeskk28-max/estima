// Drawing Study – redrawn pump-set schematic. Study document (schema.js) → display list of simple
// primitives in sheet points (origin top-left). The same list is rendered to SVG (browser viewer,
// export) and to PDF (pdf-lib), so the screen, the SVG and the printed sheet are identical.
//
// Primitives: { t:'line', x1,y1,x2,y2 } · { t:'rect', x,y,w,h, rx } · { t:'circle', cx,cy,r }
//             { t:'path', d } (absolute M/L/Z/A) · { t:'text', x,y, s, size, bold, anchor }
//             { t:'image', key, x,y,w,h }
// Common keys: layer, stroke, fill, lw (line width), dash ([on, off]), color (text).
import { CODES, VERIFY, isVerify } from './schema.js';

export const LAYERS = [
  { id: 'piping', label: 'Piping' },
  { id: 'equipment', label: 'Pumps & equipment' },
  { id: 'fittings', label: 'Valves & fittings' },
  { id: 'instruments', label: 'Instruments' },
  { id: 'electrical', label: 'Electrical' },
  { id: 'tags', label: 'Tags & labels' },
  { id: 'dims', label: 'Dimensions' },
  { id: 'verify', label: 'Verify markers' },
  { id: 'sheet', label: 'Sheet, legend & title block' },
];

export const INK = {
  text: '#17202a',
  navy: '#153963',
  green: '#06af4b',
  suction: '#153963',
  delivery: '#0b7a3b',
  elec: '#b45f06',
  verify: '#c2410c',
  muted: '#5b6573',
  water: '#2b78c2',
  line: '#24303d',
};

/* ---------- text metrics (Helvetica AFM widths, 1/1000 em) ---------- */
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/** Approximate width (pt) of `s` in Helvetica (bold ≈ +6 %). */
export function textW(s, size, bold = false) {
  let u = 0;
  for (const ch of String(s)) {
    const c = ch.charCodeAt(0);
    u += c >= 32 && c <= 126 ? W[c - 32] : 556;
  }
  return (u / 1000) * size * (bold ? 1.06 : 1);
}

/** Greedy word wrap with the metrics above. */
export function wrapText(s, size, maxW, bold = false) {
  const out = [];
  for (const para of String(s ?? '').split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (textW(next, size, bold) <= maxW || !cur) cur = next;
      else {
        out.push(cur);
        cur = word;
      }
    }
    out.push(cur);
  }
  return out;
}

/* ---------- label placement (collision avoidance) ---------- */
const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const pad = (r, p) => ({ x0: r.x0 - p, y0: r.y0 - p, x1: r.x1 + p, y1: r.y1 + p });

/**
 * Place labels next to their anchors without overlapping each other or the obstacles
 * (symbols, pipes). Each label tries 8 positions around its anchor, then the same positions
 * further out (with a leader line); a label that fits nowhere goes to its first position.
 * @returns primitives (text + optional leader lines)
 */
export function placeLabels(labels, obstacles, bounds) {
  const placed = [];
  const out = [];
  const dirs = [
    [1, 0], [-1, 0], [1, -1], [1, 1], [-1, -1], [-1, 1], [0, -1], [0, 1],
  ];
  for (const L of labels) {
    const size = L.size || 6.5;
    const w = textW(L.s, size, L.bold);
    const h = size * 0.92;
    const r0 = L.gap ?? 4;
    const prefs = L.prefer ? [...L.prefer.map((i) => dirs[i]), ...dirs] : dirs;
    let best = null;
    for (const dist of [r0, r0 + 9, r0 + 20]) {
      for (const [dx, dy] of prefs) {
        const cx = L.x + dx * (dist + (L.rx || 0));
        const cy = L.y + dy * (dist + (L.ry || 0));
        const x0 = dx > 0 ? cx : dx < 0 ? cx - w : cx - w / 2;
        const y0 = dy > 0 ? cy : dy < 0 ? cy - h : cy - h / 2;
        const box = { x0, y0, x1: x0 + w, y1: y0 + h };
        if (bounds && (box.x0 < bounds.x0 || box.x1 > bounds.x1 || box.y0 < bounds.y0 || box.y1 > bounds.y1)) continue;
        if (placed.some((p) => hit(pad(p, 1), box)) || obstacles.some((o) => hit(o, box))) continue;
        best = { box, dist, dx, dy };
        break;
      }
      if (best) break;
    }
    if (!best) {
      const [dx, dy] = prefs[0];
      const cx = L.x + dx * (r0 + (L.rx || 0));
      const cy = L.y + dy * (r0 + (L.ry || 0));
      const x0 = dx > 0 ? cx : dx < 0 ? cx - w : cx - w / 2;
      const y0 = dy > 0 ? cy : dy < 0 ? cy - h : cy - h / 2;
      best = { box: { x0, y0, x1: x0 + w, y1: y0 + h }, dist: r0 };
    }
    placed.push(best.box);
    if (best.dist > r0) {
      const bx = Math.max(best.box.x0, Math.min(L.x, best.box.x1));
      const by = Math.max(best.box.y0, Math.min(L.y, best.box.y1));
      out.push({ t: 'line', layer: L.layer || 'tags', x1: L.x, y1: L.y, x2: bx, y2: by, stroke: INK.muted, lw: 0.35 });
    }
    out.push({ t: 'text', layer: L.layer || 'tags', x: best.box.x0, y: best.box.y1 - size * 0.12, s: L.s, size, bold: L.bold, color: L.color || INK.text });
  }
  return out;
}

/* ---------- symbols (vertical pipe, centred on x,y) ---------- */
const tri = (x, y, s, dir) => (dir > 0 ? `M${x - s} ${y} L${x + s} ${y} L${x} ${y + s * 1.1} Z` : `M${x - s} ${y} L${x + s} ${y} L${x} ${y - s * 1.1} Z`);
const bowtie = (x, y, s, layer, stroke, fillTop = '#fff', fillBot = '#fff') => [
  { t: 'path', layer, d: tri(x, y - s * 1.1, s, 1), stroke, fill: fillTop, lw: 0.7 },
  { t: 'path', layer, d: tri(x, y + s * 1.1, s, -1), stroke, fill: fillBot, lw: 0.7 },
];

/** Symbol primitives of a legend code; bbox half-size returned in `r`. */
export function symbol(code, x, y, { layer = 'fittings', stroke = INK.line, scale = 1 } = {}) {
  const s = 5 * scale;
  switch (code) {
    case 'GV':
      return { r: [s + 1, s * 1.15], p: [...bowtie(x, y, s, layer, stroke), { t: 'line', layer, x1: x, y1: y, x2: x + s * 1.6, y2: y, stroke, lw: 0.7 }, { t: 'line', layer, x1: x + s * 1.6, y1: y - s * 0.6, x2: x + s * 1.6, y2: y + s * 0.6, stroke, lw: 0.7 }] };
    case 'BV':
      return { r: [s + 1, s * 1.15], p: [...bowtie(x, y, s, layer, stroke), { t: 'circle', layer, cx: x, cy: y, r: s * 0.42, stroke, fill: stroke, lw: 0.5 }] };
    case 'BFV':
      return { r: [s + 1, s * 1.15], p: [{ t: 'circle', layer, cx: x, cy: y, r: s, stroke, fill: '#fff', lw: 0.7 }, { t: 'line', layer, x1: x - s * 0.75, y1: y + s * 0.65, x2: x + s * 0.75, y2: y - s * 0.65, stroke, lw: 0.9 }, { t: 'line', layer, x1: x - s, y1: y, x2: x - s * 1.5, y2: y, stroke, lw: 0.7 }] };
    case 'NR':
      return { r: [s + 1, s * 1.15], p: [...bowtie(x, y, s, layer, stroke, '#fff', stroke), { t: 'path', layer, d: `M${x + s * 1.5} ${y + s} L${x + s * 1.5} ${y - s} M${x + s * 1.1} ${y - s * 0.4} L${x + s * 1.5} ${y - s} L${x + s * 1.9} ${y - s * 0.4}`, stroke, lw: 0.6 }] };
    case 'ST':
      return { r: [s * 1.6, s * 1.2], p: [{ t: 'rect', layer, x: x - s * 0.7, y: y - s * 1.1, w: s * 1.4, h: s * 2.2, stroke, fill: '#fff', lw: 0.7 }, { t: 'path', layer, d: `M${x - s * 0.7} ${y - s * 0.4} L${x + s * 1.5} ${y + s * 0.9} L${x + s * 1.5} ${y + s * 1.2}`, stroke, lw: 0.7 }, { t: 'line', layer, x1: x - s * 0.7, y1: y + s * 1.1, x2: x + s * 0.7, y2: y - s * 1.1, stroke, lw: 0.4, dash: [1.2, 1] }] };
    case 'FC': {
      const d = [`M${x} ${y - s * 1.2}`];
      for (let i = 0; i < 4; i++) d.push(`L${x + (i % 2 ? -s * 0.8 : s * 0.8)} ${y - s * 1.2 + (i + 0.5) * s * 0.6}`);
      d.push(`L${x} ${y + s * 1.2}`);
      return { r: [s, s * 1.25], p: [{ t: 'rect', layer, x: x - s, y: y - s * 1.2, w: s * 2, h: s * 2.4, stroke, fill: '#fff', lw: 0.5 }, { t: 'path', layer, d: d.join(' '), stroke, lw: 0.7 }] };
    }
    case 'DRV':
      return { r: [s + 2, s * 1.15], p: [...bowtie(x, y, s, layer, stroke), { t: 'path', layer, d: `M${x - s * 1.3} ${y + s * 1.2} L${x + s * 1.3} ${y - s * 1.2} M${x + s * 0.5} ${y - s * 1.25} L${x + s * 1.3} ${y - s * 1.2} L${x + s * 1.25} ${y - s * 0.4}`, stroke, lw: 0.6 }] };
    case 'PG':
    case 'PS':
    case 'PT':
    case 'FS':
      return { r: [s * 1.4, s * 1.4], p: [{ t: 'circle', layer: 'instruments', cx: x, cy: y, r: s * 1.4, stroke, fill: '#fff', lw: 0.7 }, { t: 'text', layer: 'instruments', x, y: y + 2, s: code, size: 5.2, bold: true, anchor: 'middle', color: INK.text }] };
    default:
      return { r: [s, s], p: [{ t: 'rect', layer, x: x - s, y: y - s, w: s * 2, h: s * 2, stroke, fill: '#fff', lw: 0.7 }] };
  }
}

/** Amber "!" marker for a value or item to verify. */
export const verifyMark = (x, y) => [
  { t: 'circle', layer: 'verify', cx: x, cy: y, r: 3.6, stroke: INK.verify, fill: '#fff7ed', lw: 0.7 },
  { t: 'text', layer: 'verify', x, y: y + 1.9, s: '!', size: 5.4, bold: true, anchor: 'middle', color: INK.verify },
];

const inch = (v) => (v == null ? '?' : `${v}"`);
const sizeTxt = (f) => (isVerify(f) ? `${f?.value != null ? `${f.value}" ` : ''}[VERIFY]` : `${f.value}"`);

/**
 * Lay out the schematic in `box` ({x, y, w, h}, sheet points).
 * @returns {{ prims: object[], used: string[] }} used = legend codes drawn (for the sheet legend)
 */
export function buildSchematic(doc, box) {
  const P = [];
  const obstacles = [];
  const labels = [];
  const used = new Set();
  const ps = doc.pumpset;
  const pumps = doc.equipment.filter((e) => e.kind === 'pump');
  const pit = doc.equipment.find((e) => e.kind === 'pit');
  const vessel = doc.equipment.find((e) => e.kind === 'vessel');
  const panel = doc.equipment.find((e) => e.kind === 'panel');
  const has = (id) => doc.equipment.some((e) => e.id === id);
  const fits = doc.fittings || [];
  const sideFits = (side) => {
    const order = side === 'suction' ? ['GV', 'BV', 'BFV', 'ST', 'FC'] : ['FC', 'NR', 'DRV', 'GV', 'BV', 'BFV'];
    return order.map((c) => fits.find((f) => f.code === c && f[side])).filter(Boolean);
  };
  const sucF = pit ? [] : sideFits('suction');
  const delF = sideFits('delivery');
  const headF = fits.filter((f) => f.on === 'header');
  const n = Math.max(1, pumps.length);
  const ob = (x0, y0, x1, y1) => obstacles.push({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
  const pipe = (x1, y1, x2, y2, line) => {
    const stroke = line === 'SL' ? INK.suction : INK.delivery;
    P.push({ t: 'line', layer: 'piping', x1, y1, x2, y2, stroke, lw: line === 'HDR' ? 2.2 : 1.5 });
    ob(x1 - 1.2, y1 - 1.2, x2 + 1.2, y2 + 1.2);
  };
  const arrow = (x, y, dir, color) => {
    const s = 4;
    const d = dir === 'r' ? `M${x} ${y} L${x - s * 1.6} ${y - s} L${x - s * 1.6} ${y + s} Z` : dir === 'u' ? `M${x} ${y} L${x - s} ${y + s * 1.6} L${x + s} ${y + s * 1.6} Z` : `M${x} ${y} L${x + s * 1.6} ${y - s} L${x + s * 1.6} ${y + s} Z`;
    P.push({ t: 'path', layer: 'piping', d, stroke: color, fill: color, lw: 0.5 });
  };
  const bounds = { x0: box.x + 2, y0: box.y + 2, x1: box.x + box.w - 2, y1: box.y + box.h - 2 };

  // horizontal geometry
  const left = box.x + (panel ? 112 : 60);
  const right = box.x + box.w - (vessel ? 120 : 80);
  const sp = Math.min(130, (right - left) / n);
  const xs = Array.from({ length: n }, (_, i) => left + sp * (i + 0.5));
  // vertical geometry
  const yD = box.y + 92;
  const yS = box.y + box.h - 64;
  const step = 25;
  const yPump = pit ? box.y + box.h - 58 : yS - 28 - Math.max(sucF.length, 1) * step - 18;
  const pr = 15;

  /* pit */
  let pitTop = 0;
  if (pit) {
    const px0 = xs[0] - Math.min(70, sp * 0.6);
    const px1 = xs[n - 1] + Math.min(70, sp * 0.6);
    pitTop = yPump - 80;
    const pb = box.y + box.h - 24;
    P.push({ t: 'path', layer: 'equipment', d: `M${px0} ${pitTop} L${px0} ${pb} L${px1} ${pb} L${px1} ${pitTop}`, stroke: INK.line, lw: 1.6 });
    for (let x = px0 - 30; x < px0; x += 5) P.push({ t: 'line', layer: 'equipment', x1: x, y1: pitTop, x2: x + 4, y2: pitTop - 4, stroke: INK.muted, lw: 0.4 });
    for (let x = px1; x < px1 + 30; x += 5) P.push({ t: 'line', layer: 'equipment', x1: x, y1: pitTop, x2: x + 4, y2: pitTop - 4, stroke: INK.muted, lw: 0.4 });
    P.push({ t: 'line', layer: 'equipment', x1: px0 - 30, y1: pitTop, x2: px0, y2: pitTop, stroke: INK.line, lw: 0.8 });
    P.push({ t: 'line', layer: 'equipment', x1: px1, y1: pitTop, x2: px1 + 30, y2: pitTop, stroke: INK.line, lw: 0.8 });
    const wl = pitTop + 30;
    P.push({ t: 'line', layer: 'equipment', x1: px0 + 2, y1: wl, x2: px1 - 2, y2: wl, stroke: INK.water, lw: 0.6, dash: [4, 2] });
    P.push({ t: 'path', layer: 'equipment', d: `M${px1 - 18} ${wl - 5} L${px1 - 12} ${wl - 5} L${px1 - 15} ${wl} Z`, stroke: INK.water, fill: INK.water, lw: 0.4 });
    ob(px0, pitTop - 1, px1, pitTop + 1);
    ob(px0 - 1, pitTop, px0 + 1, pb);
    ob(px1 - 1, pitTop, px1 + 1, pb);
    ob(px0, pb - 1, px1, pb + 1);
    labels.push({ s: `SUMP PIT${pit.verify ? ' (size [VERIFY])' : ''}`, x: px0 + 4, y: pb - 6, prefer: [3], size: 6.2, bold: true, layer: 'tags' });
    if (pit.verify) P.push(...verifyMark(px0 + 6, pb + 8));
    labels.push({ s: 'WATER LEVEL', x: px1 - 24, y: wl - 2, prefer: [4], size: 5.6, color: INK.water });
    if ((doc.legend || []).some((l) => l.code === 'FS')) {
      used.add('FS');
      [0.35, 0.6].forEach((f, i) => {
        const fx = px1 - 30 - i * 18;
        const fy = pitTop + 30 + f * 40;
        P.push({ t: 'line', layer: 'instruments', x1: fx, y1: pitTop, x2: fx, y2: fy - 7, stroke: INK.elec, lw: 0.5 });
        P.push(...symbol('FS', fx, fy, { scale: 0.9 }).p);
        ob(fx - 7, fy - 7, fx + 7, fy + 7);
      });
    }
  }

  /* delivery header */
  const dhX0 = xs[0] - 24;
  const dhX1 = box.x + box.w - 30;
  pipe(dhX0, yD, dhX1, yD, 'HDR');
  arrow(dhX1 + 10, yD, 'r', INK.delivery);
  P.push({ t: 'line', layer: 'piping', x1: dhX1, y1: yD, x2: dhX1 + 6, y2: yD, stroke: INK.delivery, lw: 2.2 });
  labels.push({ s: `DL ${sizeTxt(ps.discharge)}`, x: dhX1 - 6, y: yD - 3, prefer: [4], size: 6.8, bold: true, color: INK.delivery });
  labels.push({ s: pit ? 'TO DISCHARGE' : 'TO SYSTEM', x: dhX1 - 6, y: yD + 3, prefer: [5], size: 5.8, color: INK.muted });
  if (isVerify(ps.discharge)) P.push(...verifyMark(dhX1 - 4, yD - 16));
  used.add('DL');

  /* suction header */
  if (!pit) {
    const shX0 = box.x + 24;
    const shX1 = xs[n - 1] + 24;
    pipe(shX0, yS, shX1, yS, 'SL');
    P.push({ t: 'line', layer: 'piping', x1: shX0, y1: yS, x2: shX1, y2: yS, stroke: INK.suction, lw: 2.2 });
    arrow(shX0 + 12, yS, 'r', INK.suction);
    labels.push({ s: `SL ${sizeTxt(ps.suction)}`, x: shX0 + 2, y: yS + 3, prefer: [3], size: 6.8, bold: true, color: INK.suction });
    labels.push({ s: 'FROM TANK', x: shX0 + 2, y: yS - 3, prefer: [2], size: 5.8, color: INK.muted });
    if (isVerify(ps.suction)) P.push(...verifyMark(shX0 + 4, yS + 17));
    used.add('SL');
  }

  /* pumps + branches */
  xs.forEach((x, i) => {
    const p = pumps[i];
    // pump body
    P.push({ t: 'circle', layer: 'equipment', cx: x, cy: yPump, r: pr, stroke: INK.line, fill: '#fff', lw: 1.1 });
    P.push({ t: 'path', layer: 'equipment', d: `M${x - pr * 0.62} ${yPump + pr * 0.5} L${x + pr * 0.62} ${yPump + pr * 0.5} L${x} ${yPump - pr * 0.72} Z`, stroke: INK.line, fill: '#e8eef6', lw: 0.7 });
    ob(x - pr - 1, yPump - pr - 1, x + pr + 1, yPump + pr + 1);
    // motor bubble
    const mx = x + pr + 13;
    P.push({ t: 'line', layer: 'equipment', x1: x + pr, y1: yPump, x2: mx - 6, y2: yPump, stroke: INK.line, lw: 0.8 });
    P.push({ t: 'circle', layer: 'equipment', cx: mx, cy: yPump, r: 6, stroke: INK.line, fill: '#fff', lw: 0.8 });
    P.push({ t: 'text', layer: 'equipment', x: mx, y: yPump + 2.2, s: 'M', size: 6, bold: true, anchor: 'middle', color: INK.text });
    ob(mx - 7, yPump - 7, mx + 7, yPump + 7);
    const tag = p ? p.tag : 'P-?';
    labels.push({ s: tag, x: x - pr, y: yPump - 4, prefer: [1], size: 7, bold: true, gap: 3 });
    const sub = [p?.role || '[VERIFY]', ps.kw.value != null ? `${ps.kw.value} kW` : 'kW [VERIFY]'].join(' · ');
    labels.push({ s: sub, x: x - pr, y: yPump + 5, prefer: [1], size: 5.6, color: INK.muted, gap: 3 });
    if (!p || p.verify) P.push(...verifyMark(x - pr + 2, yPump - pr + 2));

    // suction branch (header → pump) or pit inlet
    if (!pit) {
      pipe(x, yS, x, yPump + pr, 'SL');
      sucF.forEach((f, j) => {
        const fy = yS - 26 - j * step;
        const s = symbol(f.code, x, fy);
        P.push(...s.p);
        ob(x - s.r[0], fy - s.r[1], x + s.r[0] + 6, fy + s.r[1]);
        labels.push({ s: f.code, x: x - s.r[0], y: fy, prefer: [1], size: 5.8, gap: 2 });
        if (f.verify) P.push(...verifyMark(x + s.r[0] + 8, fy - 6));
        used.add(f.code);
      });
    } else {
      P.push({ t: 'path', layer: 'equipment', d: `M${x - pr * 0.8} ${yPump + pr} L${x - pr * 0.8} ${yPump + pr + 6} L${x + pr * 0.8} ${yPump + pr + 6} L${x + pr * 0.8} ${yPump + pr}`, stroke: INK.line, lw: 0.7 });
    }
    // delivery branch (pump → header)
    pipe(x, yPump - pr, x, yD, 'DL');
    const dTop = yD + 26;
    const dBot = pit ? pitTop - 16 : yPump - pr - 24;
    const dStep = delF.length > 1 ? Math.min(step, (dBot - dTop) / (delF.length - 1)) : 0;
    delF.forEach((f, j) => {
      const fy = dBot - j * dStep;
      const s = symbol(f.code, x, fy);
      P.push(...s.p);
      ob(x - s.r[0], fy - s.r[1], x + s.r[0] + 6, fy + s.r[1]);
      labels.push({ s: f.code, x: x - s.r[0], y: fy, prefer: [1], size: 5.8, gap: 2 });
      if (f.verify) P.push(...verifyMark(x + s.r[0] + 8, fy - 6));
      used.add(f.code);
    });
    arrow(x, yD + 10, 'u', INK.delivery);
  });

  /* header instruments */
  const instX0 = xs[n - 1] + Math.min(sp * 0.55, 50);
  headF.forEach((f, j) => {
    const ix = instX0 + j * 22;
    const iy = yD - 26;
    P.push({ t: 'line', layer: 'instruments', x1: ix, y1: yD, x2: ix, y2: iy + 7, stroke: INK.line, lw: 0.7 });
    const s = symbol(f.code, ix, iy);
    P.push(...s.p);
    ob(ix - 8, iy - 8, ix + 8, yD);
    if (f.verify) P.push(...verifyMark(ix + 8, iy - 8));
    used.add(f.code);
  });

  /* pressure vessel */
  if (vessel) {
    const vx = dhX1 - 52;
    const vy = yD + 30;
    const vw = 30;
    const vh = 58;
    P.push({ t: 'line', layer: 'piping', x1: vx, y1: yD, x2: vx, y2: vy, stroke: INK.delivery, lw: 1.3 });
    P.push({ t: 'rect', layer: 'equipment', x: vx - vw / 2, y: vy, w: vw, h: vh, rx: 13, stroke: INK.line, fill: '#eef7f1', lw: 1 });
    P.push({ t: 'line', layer: 'equipment', x1: vx - vw / 2 + 3, y1: vy + vh * 0.42, x2: vx + vw / 2 - 3, y2: vy + vh * 0.42, stroke: INK.muted, lw: 0.5, dash: [2, 1.5] });
    P.push({ t: 'text', layer: 'equipment', x: vx, y: vy + vh * 0.7, s: 'PV', size: 7, bold: true, anchor: 'middle', color: INK.text });
    ob(vx - vw / 2 - 1, vy - 1, vx + vw / 2 + 1, vy + vh + 1);
    labels.push({ s: vessel.litres ? `${vessel.litres} L` : 'L [VERIFY]', x: vx + vw / 2, y: vy + vh * 0.3, prefer: [0], size: 6.4, bold: true });
    labels.push({ s: 'PRESSURE VESSEL', x: vx + vw / 2, y: vy + vh * 0.55, prefer: [0], size: 5.6, color: INK.muted });
    if (vessel.verify) P.push(...verifyMark(vx + vw / 2 - 2, vy + 2));
    used.add('PV');
  }

  /* control panel + feeders */
  if (panel) {
    const cx = box.x + 12;
    const cy = box.y + 14;
    const cw = 86;
    const ch = 44;
    P.push({ t: 'rect', layer: 'electrical', x: cx, y: cy, w: cw, h: ch, stroke: INK.elec, fill: '#fff8ef', lw: 1.1 });
    P.push({ t: 'text', layer: 'electrical', x: cx + cw / 2, y: cy + 14, s: 'CONTROL PANEL', size: 6.4, bold: true, anchor: 'middle', color: INK.text });
    P.push({ t: 'text', layer: 'electrical', x: cx + cw / 2, y: cy + 24, s: ps.vfd.value ? 'WITH VFD' : 'DOL / STARTER', size: 5.6, anchor: 'middle', color: INK.muted });
    const ph = [ps.phase.value ? `${ps.phase.value}PH` : null, ps.voltage.value, ps.freq.value ? `${ps.freq.value}Hz` : null].filter(Boolean).join(', ');
    P.push({ t: 'text', layer: 'electrical', x: cx + cw / 2, y: cy + 34, s: ph || 'SUPPLY [VERIFY]', size: 5.6, anchor: 'middle', color: ph ? INK.muted : INK.verify });
    ob(cx - 1, cy - 1, cx + cw + 1, cy + ch + 1);
    used.add('CP');
    const busY = cy + ch / 2;
    const lastM = xs[n - 1] + pr + 13;
    P.push({ t: 'line', layer: 'electrical', x1: cx + cw, y1: busY, x2: lastM, y2: busY, stroke: INK.elec, lw: 0.7, dash: [3, 2] });
    ob(cx + cw, busY - 1, lastM, busY + 1);
    xs.forEach((x) => {
      const mx = x + pr + 13;
      P.push({ t: 'line', layer: 'electrical', x1: mx, y1: busY, x2: mx, y2: yPump - 6, stroke: INK.elec, lw: 0.7, dash: [3, 2] });
      P.push({ t: 'circle', layer: 'electrical', cx: mx, cy: busY, r: 1.2, stroke: INK.elec, fill: INK.elec, lw: 0.3 });
      ob(mx - 1, busY, mx + 1, yPump - 6);
    });
    labels.push({ s: 'MOTOR FEEDERS', x: cx + cw + 4, y: busY - 2, prefer: [2], size: 5.4, color: INK.elec, gap: 1 });
    if (headF.some((f) => f.code === 'PS' || f.code === 'PT')) {
      const f = headF.find((h) => h.code === 'PT') || headF.find((h) => h.code === 'PS');
      const ix = instX0 + headF.indexOf(f) * 22;
      P.push({ t: 'path', layer: 'electrical', d: `M${ix} ${yD - 33} L${ix} ${cy - 6} L${cx + cw / 2} ${cy - 6} L${cx + cw / 2} ${cy}`, stroke: INK.elec, lw: 0.5, dash: [1.5, 1.5] });
      labels.push({ s: 'SIGNAL', x: ix + 2, y: cy - 4, prefer: [2], size: 5, color: INK.elec, gap: 1 });
    }
  }

  /* overall dimensions identified by the user (axis L / H) */
  for (const d of doc.dimensions || []) {
    if (d.axis === 'L') {
      const y = box.y + box.h - 10;
      const x0 = xs[0] - 30;
      const x1 = xs[n - 1] + 30;
      P.push({ t: 'line', layer: 'dims', x1: x0, y1: y, x2: x1, y2: y, stroke: INK.muted, lw: 0.5 });
      for (const x of [x0, x1]) P.push({ t: 'line', layer: 'dims', x1: x, y1: y - 4, x2: x, y2: y + 4, stroke: INK.muted, lw: 0.5 });
      P.push({ t: 'text', layer: 'dims', x: (x0 + x1) / 2, y: y - 2, s: `L = ${d.value ?? '?'} mm${d.verify ? ' [VERIFY]' : ''} (not to scale)`, size: 6, anchor: 'middle', color: d.verify ? INK.verify : INK.text });
    } else if (d.axis === 'H') {
      const x = box.x + 8;
      P.push({ t: 'line', layer: 'dims', x1: x, y1: yD, x2: x, y2: pit ? yPump + pr : yS, stroke: INK.muted, lw: 0.5 });
      P.push({ t: 'text', layer: 'dims', x: x + 3, y: (yD + yS) / 2, s: `H = ${d.value ?? '?'} mm${d.verify ? ' [VERIFY]' : ''}`, size: 6, color: d.verify ? INK.verify : INK.text });
    }
  }

  P.push(...placeLabels(labels, obstacles, bounds));
  if (!pumps.length) P.push({ t: 'text', layer: 'verify', x: box.x + box.w / 2, y: box.y + box.h / 2 + 34, s: `Number of pumps not read – ${VERIFY}`, size: 7, bold: true, anchor: 'middle', color: INK.verify });
  return { prims: P, used: [...used], codes: CODES, inch };
}
