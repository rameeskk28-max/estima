// Drawing Study – structured description of a pump-set drawing set (GA, panel, wiring sheets).
// Every extracted value is a "field": { value, conf, verify, src }. Nothing is guessed: values that
// were not read, or read with low OCR confidence, are null / flagged `verify` and shown as VERIFY.

export const SCHEMA_ID = 'gl-pumpset-study/1';
export const VERIFY = '[VERIFY ON SITE / DRAFT]';
/** OCR word / line confidence (0–100) below which a value is flagged for verification. */
export const MIN_CONF = 75;

/** Legend codes used on Greenland pump-set drawings. `on`: where the item sits in the arrangement. */
export const CODES = {
  SL: { label: 'Suction line', on: 'line', re: /SUCTION\s*LINE/ },
  DL: { label: 'Delivery line', on: 'line', re: /DELIVERY\s*LINE|DISCHARGE\s*LINE/ },
  CP: { label: 'Control panel', on: 'equipment', re: /CONTROL\s*PANEL/ },
  PV: { label: 'Pressure vessel', on: 'equipment', re: /PRESSURE\s*VESSEL/ },
  GV: { label: 'Gate valve', on: 'branch', re: /GATE\s*VALVE/ },
  BV: { label: 'Ball valve', on: 'branch', re: /BALL\s*VALVE/ },
  BFV: { label: 'Butterfly valve', on: 'branch', re: /BUTTERFLY\s*VALVE/ },
  NR: { label: 'Non return valve', on: 'branch', re: /NON[\s-]*RETURN\s*VALVE|CHECK\s*VALVE/ },
  ST: { label: 'Strainer', on: 'branch', re: /STRAINER/ },
  FC: { label: 'Flexible connection', on: 'branch', re: /FLEXIBLE\s*CONNECTION/ },
  DRV: { label: 'Double regulating valve', on: 'branch', re: /DOUBLE\s*REGULATING/ },
  PG: { label: 'Pressure gauge', on: 'header', re: /PRESSURE\s*GU?AU?GE/ },
  PS: { label: 'Pressure switch', on: 'header', re: /PRESSURE\s*SWITCH/ },
  PT: { label: 'Pressure transducer', on: 'header', re: /PRESSURE\s*TRANS/ },
  FS: { label: 'Float switch', on: 'equipment', re: /FLOAT\s*SWITCH/ },
};

export const APPLICATIONS = ['BOOSTER', 'TRANSFER', 'CIRCULATION', 'SUMP', 'SUBMERSIBLE', 'FIRE'];
export const PAGE_KINDS = { ga: 'General arrangement', panel: 'Control panel layout', wiring: 'Wiring / power diagram', control: 'Control circuit', plc: 'PLC wiring', other: 'Other sheet' };

/** A field read from the drawing (or left empty). */
export const field = (value = null, conf = 0, src = '', verify = null) => ({
  value: value === '' ? null : value,
  conf: Math.round(conf || 0),
  verify: verify ?? (value == null || value === '' || conf < MIN_CONF),
  src,
});
export const isVerify = (f) => !f || f.verify || f.value == null;
export const showValue = (f, unit = '') => (f && f.value != null && f.value !== '' ? `${f.value}${unit}` : VERIFY);

export const emptyStudy = () => ({
  schema: SCHEMA_ID,
  source: { name: '', kind: '', pages: 0, studied: [] },
  meta: { title: field(), title2: field(), drawingNo: field(), date: field(), drawnBy: field(), checkedBy: field(), project: field(), revision: field('0', 100, 'default', false), scale: field('NTS', 100, 'default', false) },
  pumpset: { application: field(), config: field(), duty: field(), standby: field(), assist: field(), kw: field(), phase: field(), voltage: field(), freq: field(), suction: field(), discharge: field(), material: field(), vesselL: field(), vfd: field() },
  equipment: [],
  fittings: [],
  connections: [],
  dimensions: [],
  panel: { enclosure: field(), items: [] },
  notes: [],
  issues: [],
});

/** Recompute the verify list (path + message) from the document. */
export function collectIssues(doc) {
  const out = [];
  const chk = (path, f, label) => isVerify(f) && out.push({ path, msg: `${label}: ${f?.value == null || f?.value === '' ? 'not read' : `low confidence (${f.conf}%)`} – ${VERIFY}` });
  const metaLabels = { title: 'Drawing title', drawingNo: 'Drawing number', date: 'Date' };
  for (const [k, l] of Object.entries(metaLabels)) chk(`meta.${k}`, doc.meta[k], l);
  const psLabels = { application: 'Application', config: 'Configuration', kw: 'Motor rating (kW)', phase: 'Phase', voltage: 'Voltage', suction: 'Suction size', discharge: 'Discharge size', material: 'Manifold material' };
  for (const [k, l] of Object.entries(psLabels)) chk(`pumpset.${k}`, doc.pumpset[k], l);
  if (/BOOSTER/.test(doc.pumpset.application?.value || '')) chk('pumpset.vesselL', doc.pumpset.vesselL, 'Pressure vessel (L)');
  doc.fittings.forEach((f, i) => f.verify && out.push({ path: `fittings.${i}`, msg: `${f.code} ${f.label}: ${f.note || 'low OCR confidence'} – ${VERIFY}` }));
  const conn = doc.connections.filter((c) => c.verify);
  if (conn.length) out.push({ path: 'connections', msg: `Flow path (${conn.length} connection${conn.length > 1 ? 's' : ''}) assumed from the standard arrangement and the legend – check against the GA – ${VERIFY}` });
  if (!doc.dimensions.length) out.push({ path: 'dimensions', msg: `No dimensions on the drawing – overall L × W × H ${VERIFY}` });
  doc.dimensions.forEach((d, i) => d.verify && out.push({ path: `dimensions.${i}`, msg: `Dimension "${d.label}": ${d.value ?? 'not read'} mm – ${VERIFY}` }));
  doc.panel.items.forEach((p, i) => p.verify && out.push({ path: `panel.items.${i}`, msg: `Panel item ${p.sl || i + 1} "${p.desc}": low OCR confidence – ${VERIFY}` }));
  for (const s of doc.source.studied) if (s.lowRegions?.length) out.push({ path: `source.page${s.page}`, msg: `Sheet ${s.page}: ${s.lowRegions.length} unreadable / low-clarity text region(s) – ${VERIFY}` });
  return out;
}

/** Light validation of an edited JSON document (from the JSON view). */
export function validateStudy(doc) {
  const errs = [];
  if (!doc || typeof doc !== 'object') return ['Not a JSON object'];
  if (doc.schema !== SCHEMA_ID) errs.push(`schema must be "${SCHEMA_ID}"`);
  for (const k of ['meta', 'pumpset', 'panel', 'source']) if (!doc[k] || typeof doc[k] !== 'object') errs.push(`"${k}" object missing`);
  for (const k of ['equipment', 'fittings', 'connections', 'dimensions', 'notes']) if (!Array.isArray(doc[k])) errs.push(`"${k}" must be an array`);
  return errs;
}

/** Fill missing keys of an older / hand-edited document. */
export function normalizeStudy(doc) {
  const e = emptyStudy();
  return {
    ...e,
    ...doc,
    source: { ...e.source, ...(doc.source || {}) },
    meta: { ...e.meta, ...(doc.meta || {}) },
    pumpset: { ...e.pumpset, ...(doc.pumpset || {}) },
    panel: { ...e.panel, ...(doc.panel || {}), items: doc.panel?.items || [] },
  };
}
