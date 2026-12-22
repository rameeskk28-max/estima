// Vector paths of a PDF page (pdf.js operator list) in page coordinates, y measured from the top.
// Used to read pump curves drawn in catalogues: each painted path → { pts, stroke, fill, width, dash }.

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const colour = (a) => (a && a.length === 1 && typeof a[0] === 'string' ? a[0] : Array.isArray(a) ? `rgb(${a.join(',')})` : String(a));

/**
 * @param {any} page pdf.js page
 * @param {any} OPS pdfjs.OPS
 * @returns {Promise<{ pts:number[][][], stroke:string|null, fill:string|null, width:number, dash:boolean }[]>}
 *   pts = sub-paths, each a list of [x, y] (y down from the top of the page)
 */
export async function pagePaths(page, OPS) {
  const H = page.getViewport({ scale: 1 }).viewBox[3];
  const ol = await page.getOperatorList();
  const out = [];
  let st = { m: [1, 0, 0, 1, 0, 0], stroke: '#000000', fill: '#000000', lw: 1, dash: false };
  const stack = [];
  let pending = [];
  const flush = (kind) => {
    if (!pending.length) return;
    const sc = Math.hypot(st.m[0], st.m[1]);
    out.push({ pts: pending, stroke: kind.includes('s') ? st.stroke : null, fill: kind.includes('f') ? st.fill : null, width: st.lw * sc, dash: st.dash });
    pending = [];
  };
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    const a = ol.argsArray[i];
    switch (fn) {
      case OPS.save:
      case OPS.beginGroup:
        stack.push({ ...st });
        break;
      case OPS.restore:
      case OPS.endGroup:
        if (stack.length) st = stack.pop();
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...st });
        if (a?.[0]) st = { ...st, m: mul(st.m, a[0]) };
        break;
      case OPS.paintFormXObjectEnd:
        if (stack.length) st = stack.pop();
        break;
      case OPS.transform:
        st = { ...st, m: mul(st.m, a) };
        break;
      case OPS.setLineWidth:
        st = { ...st, lw: a[0] };
        break;
      case OPS.setDash:
        st = { ...st, dash: !!(a?.[0]?.length) };
        break;
      case OPS.setStrokeRGBColor:
      case OPS.setStrokeColor:
        st = { ...st, stroke: colour(a) };
        break;
      case OPS.setFillRGBColor:
      case OPS.setFillColor:
        st = { ...st, fill: colour(a) };
        break;
      case OPS.setGState:
        // line width / dash set through an ExtGState (/LW, /D)
        for (const [k, v] of a?.[0] || []) {
          if (k === 'LW') st = { ...st, lw: v };
          else if (k === 'D') st = { ...st, dash: !!(v?.[0]?.length) };
        }
        break;
      case OPS.setStrokeGray:
        st = { ...st, stroke: `gray(${a[0]})` };
        break;
      case OPS.setFillGray:
        st = { ...st, fill: `gray(${a[0]})` };
        break;
      case OPS.constructPath: {
        const [ops, c] = a;
        let k = 0;
        let cur = null;
        let last = [0, 0];
        const P = (x, y) => {
          const [px, py] = ap(st.m, x, y);
          return [px, H - py];
        };
        const bez = (p0, p1, p2, p3) => {
          for (let t = 0.25; t <= 1.0001; t += 0.25) {
            const u = 1 - t;
            cur.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
          }
        };
        for (const op of ops) {
          if (op === OPS.moveTo) {
            last = [c[k++], c[k++]];
            cur = [P(...last)];
            pending.push(cur);
          } else if (op === OPS.lineTo) {
            last = [c[k++], c[k++]];
            if (!cur) pending.push((cur = []));
            cur.push(P(...last));
          } else if (op === OPS.curveTo) {
            const p1 = [c[k++], c[k++]], p2 = [c[k++], c[k++]], p3 = [c[k++], c[k++]];
            if (!cur) pending.push((cur = [P(...last)]));
            bez(P(...last), P(...p1), P(...p2), P(...p3));
            last = p3;
          } else if (op === OPS.curveTo2) {
            const p2 = [c[k++], c[k++]], p3 = [c[k++], c[k++]];
            if (!cur) pending.push((cur = [P(...last)]));
            bez(P(...last), P(...last), P(...p2), P(...p3));
            last = p3;
          } else if (op === OPS.curveTo3) {
            const p1 = [c[k++], c[k++]], p3 = [c[k++], c[k++]];
            if (!cur) pending.push((cur = [P(...last)]));
            bez(P(...last), P(...p1), P(...p3), P(...p3));
            last = p3;
          } else if (op === OPS.rectangle) {
            const [x, y, w, h] = [c[k++], c[k++], c[k++], c[k++]];
            cur = [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h), P(x, y)];
            pending.push(cur);
            last = [x, y];
          } else if (op === OPS.closePath) {
            if (cur?.length) cur.push(cur[0]);
          }
        }
        break;
      }
      case OPS.stroke:
      case OPS.closeStroke:
        flush('s');
        break;
      case OPS.fill:
      case OPS.eoFill:
        flush('f');
        break;
      case OPS.fillStroke:
      case OPS.eoFillStroke:
      case OPS.closeFillStroke:
      case OPS.closeEOFillStroke:
        flush('fs');
        break;
      case OPS.endPath:
        pending = [];
        break;
      default:
    }
  }
  return out;
}
