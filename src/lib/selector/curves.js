// Reads pump performance curves drawn in a catalogue page (vector PDF):
// panels (Head / Efficiency / Power / NPSH) are found from their x-axis ("m³/h") and y-axis number labels,
// curves are the thick stroked paths inside each panel, joined end-to-end and converted to (Q, value) points;
// curve labels ("32-200/075", "EM 3/9") are matched to the nearest curve; the shaded band = application range.

const NUM = /^-?\d+(?:[.,]\d+)?$/;
const num = (s) => Number(String(s).replace(',', '.'));
const fit = (pairs) => {
  // least-squares line value = a + b * px
  const n = pairs.length;
  const sx = pairs.reduce((s, p) => s + p[0], 0);
  const sy = pairs.reduce((s, p) => s + p[1], 0);
  const sxx = pairs.reduce((s, p) => s + p[0] * p[0], 0);
  const sxy = pairs.reduce((s, p) => s + p[0] * p[1], 0);
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  return { a: (sy - b * sx) / n, b };
};
const PANEL_TYPES = [
  ['eff', /effi?e?ciency|^η|eta\b/i],
  ['npsh', /npsh/i],
  ['power', /power|\bP2\b|\bP₂\b|^P\s*\[k?w\]/i],
  ['head', /head|förderhöhe|^H\s*\[m\]/i],
];

/** Centre line of a thin closed outline (a curve whose stroke was converted to a fill), or null. */
function centreLine(poly) {
  if (poly.length < 6) return null;
  const xs = poly.map((q) => q[0]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  if (x1 - x0 < 8) return null;
  const out = [];
  let thick = 0;
  const n = Math.max(4, Math.ceil(x1 - x0));
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * (k === 0 ? 0.002 : k === n ? 0.998 : k / n));
    const ys = [];
    for (let i = 1; i < poly.length; i++) {
      const [ax, ay] = poly[i - 1];
      const [bx, by] = poly[i];
      if ((ax - x) * (bx - x) <= 0 && ax !== bx) ys.push(ay + ((by - ay) * (x - ax)) / (bx - ax));
    }
    if (ys.length < 2) continue;
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    if (hi - lo > 6) thick++;
    out.push([x, (lo + hi) / 2]);
  }
  if (out.length < 4 || thick > out.length * 0.2) return null;
  const yv = out.map((q) => q[1]);
  if (Math.max(...yv) - Math.min(...yv) < 0.4) return null; // straight horizontal: grid line
  return out;
}

/** Group items into rows by y. */
function rows(items, tol = 2.5) {
  const out = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = out.find((x) => Math.abs(x.y - it.y) <= tol);
    if (r) r.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  out.forEach((r) => r.items.sort((a, b) => a.x - b.x));
  return out;
}

/**
 * @param {{str:string,x:number,y:number,w:number,rot?:boolean}[]} items text items (y from top)
 * @param {ReturnType<import('./vector.js').pagePaths> extends Promise<infer T> ? T : never} paths
 */
export function readCurvePage(items, paths) {
  // 1. x-axes: rows of ≥4 increasing numbers ending with an "m³/h" unit label
  const axes = [];
  const flat = items.filter((i) => !i.rot);
  for (const r of rows(flat)) {
    // unit label may be split: "m" + superscript "3" + "/h", or "m/h", "m³/h"
    const near = flat.filter((i) => Math.abs(i.y - r.y) <= 4).sort((p, q) => p.x - q.x);
    const joined = (k) => near.slice(k).map((x) => x.str.replace(/[\u0000-\u001f]/g, '').trim()).join('');
    let unit = near.find((i, k) => /^m/i.test(i.str.trim()) && /^m\s*[³3]?\s*\/\s*h/i.test(joined(k)));
    let factor = 1;
    if (!unit) {
      // flow in litres per second (FPS curve sheets: L/s under every panel, m³/h only under the last one)
      unit = near.find((i, k) => /^l/i.test(i.str.trim()) && /^l\s*\/\s*s(ec)?$/i.test(joined(k)));
      factor = 3.6;
    }
    if (!unit) continue;
    const ns = r.items.filter((i) => NUM.test(i.str.trim()) && i.x < unit.x);
    if (ns.length < 4) continue;
    let pairs = ns.map((i) => [i.x + i.w / 2, num(i.str)]);
    const rising = (ps) => ps.every((p, k) => !k || p[1] > ps[k - 1][1]);
    if (!rising(pairs)) {
      // one misprinted tick ("23" for 28): leave it out when the rest is a clean scale
      const k = pairs.findIndex((_, j) => pairs.length > 4 && rising(pairs.filter((__, n) => n !== j)));
      if (k < 0) continue;
      pairs = pairs.filter((_, n) => n !== k);
    }
    const f0 = fit(pairs);
    const f = { a: f0.a * factor, b: f0.b * factor };
    axes.push({ y: r.y, q: f, left: pairs[0][0], right: pairs[pairs.length - 1][0] });
  }
  axes.sort((a, b) => a.y - b.y);

  const panels = axes.map((ax, k) => {
    const top = k ? axes[k - 1].y + 8 : 0;
    const bottom = ax.y - 4;
    // y-axis: the number column closest to the plot's left edge
    const nums = items.filter((i) => !i.rot && NUM.test(i.str.trim()) && i.y > top - 6 && i.y < bottom + 6 && i.x + i.w <= ax.left + 2);
    const cols = [];
    for (const n of nums) {
      const right = n.x + n.w;
      const c = cols.find((cc) => Math.abs(cc.right - right) < 5);
      if (c) c.items.push(n);
      else cols.push({ right, items: [n] });
    }
    const col = cols.filter((c) => c.items.length >= 3 && ax.left - c.right < 30).sort((a, b) => b.right - a.right)[0];
    if (!col) return null;
    const vy = fit(col.items.map((i) => [i.y - 3, num(i.str)])); // label baseline → centre
    if (vy.b >= 0) return null; // values must grow upwards
    const yTop = Math.min(...col.items.map((i) => i.y)) - 8;
    const label = items.filter((i) => i.y > top - 4 && i.y < bottom + 4 && i.x < col.right - 4 && /[a-z]{3}|^[HP]\s*\[/i.test(i.str));
    const type = (PANEL_TYPES.find(([, re]) => label.some((l) => re.test(l.str))) || [])[0] || null;
    return { type, top: yTop, bottom, ax, vy, left: ax.left, right: ax.right };
  }).filter(Boolean);

  // 2. curves: thick stroked paths inside a panel, chained end to end
  // thick strokes first; sheets drawn with thinner curves (≈1 pt, FPS) fall back to ≥ 0.95 pt per panel
  const strokeSegs = (minW, maxW = Infinity) => {
    const list = [];
    for (const p of paths.filter((x) => x.stroke && x.width >= minW && x.width < maxW && !/255,255,255|#ffffff/i.test(x.stroke)))
      for (const s of p.pts) {
        if (s.length < 2) continue;
        const xs = s.map((q) => q[0]);
        const ys = s.map((q) => q[1]);
        const dx = Math.max(...xs) - Math.min(...xs);
        const dy = Math.max(...ys) - Math.min(...ys);
        if (dx < 3 || (dy < 0.3 && s.length <= 2) || dy > dx * 6) continue;
        if (s.length >= 4 && Math.hypot(s[0][0] - s[s.length - 1][0], s[0][1] - s[s.length - 1][1]) < 0.5) continue; // closed box (label frame)
        list.push({ pts: [...s].sort((a, b) => a[0] - b[0]), colour: p.stroke });
      }
    return list;
  };
  const thinSegs = strokeSegs(0.95, 1.4);
  const strokes = paths.filter((p) => p.stroke && p.width >= 1.4 && !/255,255,255|#ffffff/i.test(p.stroke));
  const segs = [];
  for (const p of strokes)
    for (const s of p.pts) {
      if (s.length < 2) continue;
      const xs = s.map((q) => q[0]);
      const ys = s.map((q) => q[1]);
      const dx = Math.max(...xs) - Math.min(...xs);
      const dy = Math.max(...ys) - Math.min(...ys);
      if (dx < 3 || (dy < 0.3 && s.length <= 2) || dy > dx * 6) continue; // grid / ticks / vertical bars
      segs.push({ pts: [...s].sort((a, b) => a[0] - b[0]), colour: p.stroke });
    }
  // curves drawn as thin filled outlines (stroke converted to fill): centre line from vertical cuts
  for (const p of paths.filter((x) => x.fill && !x.stroke && !/255,255,255|#ffffff/i.test(x.fill)))
    for (const s of p.pts) {
      const c = centreLine(s);
      if (c) segs.push({ pts: c, colour: p.fill });
    }
  const out = [];
  for (const pn of panels) {
    const within = (list) => list.filter((s) => s.pts.every((q) => q[0] >= pn.left - 3 && q[0] <= pn.right + 3 && q[1] >= pn.top - 3 && q[1] <= pn.bottom + 3));
    const wide = (list) => list.filter((s) => s.pts[s.pts.length - 1][0] - s.pts[0][0] > (pn.right - pn.left) * 0.12);
    const pool = wide(within(segs)).length ? segs : wide(within(thinSegs)).length ? thinSegs : segs;
    const inside = pool.filter((s) => s.pts.every((q) => q[0] >= pn.left - 3 && q[0] <= pn.right + 3 && q[1] >= pn.top - 3 && q[1] <= pn.bottom + 3));
    inside.sort((a, b) => a.pts[0][0] - b.pts[0][0]);
    const chains = [];
    for (const s of inside) {
      const a = s.pts[0];
      const c = chains
        .filter((ch) => ch.colour === s.colour)
        .map((ch) => ({ ch, d: Math.hypot(ch.pts[ch.pts.length - 1][0] - a[0], ch.pts[ch.pts.length - 1][1] - a[1]) }))
        .filter((x) => x.d < 2.5)
        .sort((x, y) => x.d - y.d)[0];
      if (c) c.ch.pts.push(...s.pts.slice(1));
      else chains.push({ colour: s.colour, pts: [...s.pts] });
    }
    // drop duplicates (dashed copies drawn over the same line) and very short bits
    const curves = chains
      .filter((ch) => ch.pts[ch.pts.length - 1][0] - ch.pts[0][0] > (pn.right - pn.left) * 0.12)
      .map((ch) => ({ ...ch, data: ch.pts.map(([x, y]) => [pn.ax.q.a + pn.ax.q.b * x, pn.vy.a + pn.vy.b * y]) }));
    // labels inside the panel: "32-200/075", "EM 3/9", "3/9" …
    const labs = items.filter((i) => !i.rot && i.y > pn.top && i.y < pn.bottom + 2 && i.x > pn.left - 2 && /\d+\s*[/-]\s*\d+/.test(i.str) && !NUM.test(i.str.trim()) && !/pole/i.test(i.str));
    const yAt = (c, x) => {
      const p = c.pts;
      if (x <= p[0][0]) return p[0][1];
      if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
      const k = p.findIndex((q) => q[0] >= x);
      const [x0, y0] = p[k - 1];
      const [x1, y1] = p[k];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
    };
    if (labs.length && labs.length === curves.length) {
      // same number of labels and curves: match by vertical order at the label position
      const lx = labs.reduce((s, l) => s + l.x, 0) / labs.length;
      const cs = [...curves].sort((a, b) => yAt(a, lx) - yAt(b, lx));
      [...labs].sort((a, b) => a.y - b.y).forEach((l, k) => (cs[k].label = l.str.trim()));
    } else
      for (const l of labs) {
        const best = curves.map((c) => ({ c, d: Math.abs(yAt(c, l.x) - (l.y - 3)) + (l.x > c.pts[c.pts.length - 1][0] + 40 ? 50 : 0) })).sort((a, b) => a.d - b.d)[0];
        if (best && best.d < 25 && !best.c.label) best.c.label = l.str.trim();
      }
    // shaded application range: a filled box covering most of the panel height
    const shade = paths
      .filter((p) => p.fill && !p.stroke)
      .flatMap((p) => p.pts.map((s) => ({ s, fill: p.fill })))
      .map(({ s, fill }) => {
        const xs = s.map((q) => q[0]);
        const ys = s.map((q) => q[1]);
        return { fill, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      })
      .filter((b) => b.x0 > pn.left + 2 && b.x1 < pn.right + 2 && b.y1 - b.y0 > (pn.bottom - pn.top) * 0.6 && b.x1 - b.x0 > 15 && !/255,255,255/.test(b.fill))
      .sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))[0];
    out.push({
      type: pn.type,
      range: shade ? [pn.ax.q.a + pn.ax.q.b * shade.x0, pn.ax.q.a + pn.ax.q.b * shade.x1] : null,
      curves: curves.map((c) => ({ label: c.label || '', pts: c.data.map(([q, v]) => [Number(q.toFixed(3)), Number(v.toFixed(3))]) })),
    });
  }
  return out;
}
