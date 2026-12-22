// Text of PDFs whose embedded fonts have no character map (CID fonts, Identity-H, no ToUnicode – e.g. the
// FPS INL catalogue set in Gotham). pdf.js then returns glyph numbers as characters ("ȋȅ" for "50") and
// turns some of them into spaces. The glyph numbers of these subset fonts keep the font's own glyph order,
// so the original character codes (pdf.js operator list) are decoded with that order and the text items are
// rebuilt with their positions from the text state (Tm / Td / TJ …).

/** Glyph order of the Gotham family (FPS / Franklin catalogues). Unknown glyphs → '?'. */
const GOTHAM = (() => {
  const m = new Map();
  'ABCDEFGHIJKLMNOPQ'.split('').forEach((c, k) => m.set(1 + k, c));
  m.set(18, 'Q'); // alternate Q
  'RSTUVWXYZ'.split('').forEach((c, k) => m.set(19 + k, c));
  m.set(28, 'a');
  m.set(29, 'b');
  m.set(30, 'b'); // alternate b
  'cdefghijklmnopqrstuvwxyz'.split('').forEach((c, k) => m.set(31 + k, c));
  '0123'.split('').forEach((c, k) => m.set(0x205 + k, c));
  '456789'.split('').forEach((c, k) => m.set(0x20a + k, c));
  // second digit block used by the condensed cuts (family curve, description pages)
  '0123'.split('').forEach((c, k) => m.set(0x100 + k, c));
  '456789'.split('').forEach((c, k) => m.set(0x105 + k, c));
  const sym = { 0x1ab: ' ', 0x10d: ':', 0x65: 'Ø', 0x210: '.', 0x211: ',', 0x212: ':', 0x213: ';', 0x225: '-', 0x229: '/', 0x22e: '[', 0x22f: ']', 0x22c: '(', 0x22d: ')', 0x248: '%', 0x132: 'Ø', 0x2cf: ' ', 0x2e6: '³', 0x2e5: '²', 0x2b5: '°', 0x237: '=', 0x23f: '+' };
  for (const [k, v] of Object.entries(sym)) m.set(Number(k), v);
  return m;
})();

/** Character of a glyph code in the Gotham order (null when unknown). */
export const decodeGlyph = (code) => GOTHAM.get(code) ?? null;

const GARBLED = (c) => {
  const k = c.codePointAt(0);
  return (k >= 0x01 && k <= 0x36 && k !== 0x20) || (k >= 0x200 && k <= 0x2ff) || k === 0x132;
};

/** True when most characters of the page look like raw glyph numbers instead of text. */
export function looksGarbled(items) {
  const s = items.map((i) => i.str).join('').replace(/\s/g, '');
  if (s.length < 20) return false;
  const bad = [...s].filter(GARBLED).length;
  const ascii = (s.match(/[A-Za-z0-9]/g) || []).length;
  return bad > s.length * 0.5 && bad > ascii;
}

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/**
 * Text items of a page rebuilt from the operator list with decoded glyph codes.
 * @returns {Promise<{str:string,x:number,y:number,w:number,sz:number,font:string,rot:boolean,page:number}[]>}
 */
export async function glyphTextItems(page, OPS, p) {
  const H = page.getViewport({ scale: 1 }).viewBox[3];
  const ol = await page.getOperatorList();
  const out = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let ts = { font: '', fs: 1, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0 };
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = [1, 0, 0, 1, 0, 0];
  const decode = (g) => (g.isSpace ? ' ' : GOTHAM.get(g.originalCharCode) ?? (g.unicode && !GARBLED(g.unicode) && g.unicode.trim() ? g.unicode : '?'));
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i];
    const a = ol.argsArray[i];
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, ts: { ...ts } });
        break;
      case OPS.restore:
        if (stack.length) ({ ctm, ts } = stack.pop());
        break;
      case OPS.transform:
        ctm = mul(ctm, a);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ctm, ts: { ...ts } });
        if (a?.[0]) ctm = mul(ctm, a[0]);
        break;
      case OPS.paintFormXObjectEnd:
        if (stack.length) ({ ctm, ts } = stack.pop());
        break;
      case OPS.beginText:
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setFont:
        ts.font = a[0];
        ts.fs = a[1];
        break;
      case OPS.setCharSpacing:
        ts.cs = a[0];
        break;
      case OPS.setWordSpacing:
        ts.ws = a[0];
        break;
      case OPS.setHScale:
        ts.hs = a[0] / 100;
        break;
      case OPS.setLeading:
        ts.lead = a[0];
        break;
      case OPS.setTextRise:
        ts.rise = a[0];
        break;
      case OPS.setTextMatrix:
        tm = [...a];
        tlm = [...a];
        break;
      case OPS.moveText:
        tlm = mul(tlm, [1, 0, 0, 1, a[0], a[1]]);
        tm = [...tlm];
        break;
      case OPS.setLeadingMoveText:
        ts.lead = -a[1];
        tlm = mul(tlm, [1, 0, 0, 1, a[0], a[1]]);
        tm = [...tlm];
        break;
      case OPS.nextLine:
        tlm = mul(tlm, [1, 0, 0, 1, 0, -ts.lead]);
        tm = [...tlm];
        break;
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
      case OPS.showText:
      case OPS.showSpacedText: {
        if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
          tlm = mul(tlm, [1, 0, 0, 1, 0, -ts.lead]);
          tm = [...tlm];
        }
        const glyphs = a[0] || [];
        let cur = null;
        const close = () => {
          if (cur && cur.str.trim()) out.push(cur);
          cur = null;
        };
        for (const g of glyphs) {
          if (typeof g === 'number') {
            const tx = (-g / 1000) * ts.fs * ts.hs;
            tm = mul(tm, [1, 0, 0, 1, tx, 0]);
            if (-g > 250) close(); // large kern = word gap
            continue;
          }
          if (!g) continue;
          const m = mul(ctm, mul(tm, [ts.fs * ts.hs, 0, 0, ts.fs, 0, ts.rise]));
          const ch = decode(g);
          const adv = ((g.width || 0) / 1000) * ts.fs + ts.cs + (g.isSpace ? ts.ws : 0);
          const sz = Math.hypot(m[2], m[3]);
          const x = m[4];
          const y = H - m[5];
          const rot = Math.abs(m[1]) > 0.1 * sz;
          if (cur && (Math.abs(cur.y - y) > sz * 0.3 || x - (cur.x + cur.w) > sz * 0.6 || x < cur.x + cur.w - sz * 0.35 || cur.rot !== rot)) close();
          if (!cur) cur = { str: '', x, y, w: 0, sz, font: String(ts.font), rot, page: p };
          cur.str += ch;
          const tmc = mul(ctm, tm);
          const scale = Math.hypot(tmc[0], tmc[1]); // text space → page (font size may sit in Tm with Tf = 1)
          cur.w = Math.max(cur.w, x + ((g.width || 0) / 1000) * ts.fs * ts.hs * scale - cur.x); // ink width (no char spacing)
          tm = mul(tm, [1, 0, 0, 1, adv * ts.hs, 0]);
        }
        close();
        break;
      }
      default:
        break;
    }
  }
  // drop exact duplicates (text drawn twice for a bold effect)
  const seen = new Set();
  return out
    .map((it) => ({ ...it, str: it.str.replace(/\s+/g, ' ').trim() }))
    .filter((it) => {
      const k = `${it.str}|${Math.round(it.x)}|${Math.round(it.y)}`;
      if (!it.str || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}
