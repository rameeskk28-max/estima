// Pump selection from parsed catalogues (see catalogue.js).
// Flow in m³/h, head in m. Water properties for the operating-data block.

const G = 9.80665;

/** Linear interpolation on [[x,y]...] (sorted by x); null outside the data (2 % tolerance). */
export function interp(pts, x) {
  if (!pts?.length) return null;
  const a = [...pts].sort((p, q) => p[0] - q[0]);
  const span = a[a.length - 1][0] - a[0][0] || 1;
  if (x < a[0][0] - span * 0.02 || x > a[a.length - 1][0] + span * 0.02) return null;
  if (x <= a[0][0]) return a.length > 1 ? lerp(a[0], a[1], x) : a[0][1];
  for (let i = 1; i < a.length; i++) if (x <= a[i][0]) return lerp(a[i - 1], a[i], x);
  return lerp(a[a.length - 2], a[a.length - 1], x);
}
function lerp(p, q, x) {
  if (q[0] === p[0]) return p[1];
  return p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
}

/** Water at temperature t °C: density kg/m³, kinematic viscosity mm²/s, vapour pressure bar. */
export function water(t = 20) {
  const T = [
    [0, 999.8, 1.792, 0.0061],
    [10, 999.7, 1.307, 0.0123],
    [20, 998.2, 1.004, 0.0234],
    [30, 995.7, 0.801, 0.0425],
    [40, 992.2, 0.658, 0.0738],
    [50, 988.0, 0.553, 0.1235],
    [60, 983.2, 0.474, 0.1995],
    [70, 977.8, 0.413, 0.3120],
    [80, 971.8, 0.365, 0.4741],
    [90, 965.3, 0.326, 0.7018],
    [100, 958.4, 0.294, 1.0133],
  ];
  const col = (k) => interp(T.map((r) => [r[0], r[k]]), Math.min(100, Math.max(0, t)));
  return { density: col(1), viscosity: col(2), vapour: col(3) };
}

/** Flow range the model may be selected in. */
export function rangeOf(m) {
  if (m.range?.length === 2 && m.range[1] > m.range[0]) return m.range;
  const q = m.pts.map((p) => p[0]);
  return [Math.min(...q), Math.max(...q)];
}

/**
 * Operating point of the pump on the system curve through the duty point
 * (H = Hgeo + k·Q²). Falls back to the duty flow when no intersection is found.
 */
export function operatingPoint(m, q, h, hgeo = 0) {
  const k = q > 0 ? (h - hgeo) / (q * q) : 0;
  const sys = (x) => hgeo + k * x * x;
  const pts = [...m.pts].sort((a, b) => a[0] - b[0]);
  const f = (x) => (interp(pts, x) ?? NaN) - sys(x);
  let lo = q * 0.6;
  let hi = Math.min(pts[pts.length - 1][0], q * 1.8);
  if (!(f(q) >= 0)) return { q, h: interp(pts, q) ?? h };
  lo = q;
  if (!(f(hi) < 0)) return { q, h: interp(pts, q) };
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= 0) lo = mid;
    else hi = mid;
  }
  return { q: lo, h: sys(lo) };
}

/** Duty-point values of one model (efficiency, shaft power, NPSH, input power). */
export function dutyValues(m, q, h, fluid = water(20)) {
  const rho = fluid.density || 998.2;
  const hyd = (rho * G * (q / 3600) * h) / 1000; // kW
  let eff = interp(m.eff, q);
  let p2 = interp(m.power, q);
  if (eff != null && !(eff > 1 && eff < 95)) eff = null;
  if (p2 != null && !(p2 > 0)) p2 = null;
  if (eff == null && p2) eff = (hyd / p2) * 100;
  if (p2 == null && eff) p2 = hyd / (eff / 100);
  const npsh = interp(m.npsh, q);
  const p1 = p2 && m.motorEff ? p2 / (m.motorEff / 100) : null;
  return { eff, p2, npsh: npsh != null && npsh >= 0 ? npsh : null, p1, hyd };
}

/**
 * Select every model that meets the duty inside its application range.
 * Ranked by smallest motor, then the closest head (least excess).
 * @param {Array} catalogues parsed catalogues
 * @param {{flow:number, head:number, phase?:1|3|'any', hgeo?:number, temp?:number, maxExcess?:number}} duty
 */
export function selectPumps(catalogues, duty) {
  const q = Number(duty.flow);
  const h = Number(duty.head);
  if (!(q > 0) || !(h > 0)) return [];
  const fluid = water(duty.temp ?? 20);
  const out = [];
  for (const cat of catalogues || []) {
    for (const m of cat.models || []) {
      if (duty.phase && duty.phase !== 'any' && (m.dc || m.phase !== Number(duty.phase))) continue; // DC (battery) pumps only when phase = any
      if (!m.pts?.length) continue;
      const [rmin, rmax] = rangeOf(m);
      if (q < rmin - 1e-6 || q > rmax + 1e-6) continue;
      const hq = interp(m.pts, q);
      if (hq == null || hq < h - 1e-6) continue;
      const excess = ((hq - h) / h) * 100;
      if (duty.maxExcess != null && excess > duty.maxExcess) continue;
      const op = operatingPoint(m, q, h, Number(duty.hgeo) || 0);
      out.push({ catId: cat.id, catalogue: cat.series || cat.name, model: m, hq, excess, op, ...dutyValues(m, op.q, op.h, fluid) });
    }
  }
  out.sort((a, b) => (a.model.kw ?? 1e9) - (b.model.kw ?? 1e9) || a.excess - b.excess || (b.eff ?? 0) - (a.eff ?? 0));
  return out;
}

/** Summary values printed on the datasheet (application range, shut-off head, power limits…). */
export function curveSummary(m, fluid = water(20)) {
  const pts = [...m.pts].sort((a, b) => a[0] - b[0]);
  const [rmin, rmax] = rangeOf(m);
  const shut = pts[0][0] <= 0.05 * (pts[pts.length - 1][0] || 1) ? pts[0][1] : null;
  const pAt = (x) => dutyValues(m, x, interp(pts, x) ?? 0, fluid).p2;
  return {
    qMin: rmin,
    qMax: rmax,
    hMax: interp(pts, rmin),
    hMin: interp(pts, rmax),
    shutOff: shut,
    p2Max: Math.max(...[rmin, (rmin + rmax) / 2, rmax].map(pAt).filter((v) => v != null), 0) || null,
    p2AtMax: pAt(rmax),
    p2AtZero: interp(m.power, pts[0][0]),
  };
}

export const fmt = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '' : Number(v).toFixed(d).replace(/\.?0+$/, (z) => (z.includes('.') ? '' : z)));
