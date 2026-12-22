// Model Finder: pick a Franklin Electric model for each duty of a schedule.
// Models come from the catalogues / price list read by src/lib/selector/catalogue.js.
import { selectPumps } from '../selector/select.js';

export const CATEGORIES = {
  'vertical-ms': 'Vertical multistage',
  'horizontal-ms': 'Horizontal multistage',
  'end-suction': 'End suction',
  inline: 'In-line',
  sewage: 'Sewage / wastewater submersible',
  drainage: 'Drainage submersible',
  borehole: 'Borehole / 5" submersible',
};

/** Motor kW from a drainage / wastewater model code: "150FDP-52-11 LH" → 11, "50FDX-52-1,1M" → 1.1. */
export function kwFromName(name) {
  const m = /-5\d-(\d+(?:,\d+)?)/.exec(String(name || ''));
  return m ? Number(m[1].replace(',', '.')) : null;
}

/** Category of a catalogue model from its page heading, the catalogue title or the series name. */
export function modelCategory(m, cat = {}) {
  const t = `${m.section || ''} ${m.section ? '' : cat.type || ''}`.toUpperCase();
  if (/BOOSTER SET/.test(t)) return null; // complete sets, not single pumps
  if (/BOREHOLE|5" CLOSE-COUPLED SUBMERSIBLE/.test(t)) return 'borehole';
  if (/IN-?LINE/.test(t)) return 'inline';
  if (/WASTEWATER|SEWAGE/.test(t)) return 'sewage';
  if (/DRAINAGE/.test(t)) return 'drainage';
  if (/END SUCTION/.test(t)) return 'end-suction';
  if (/HORIZONTAL/.test(t) && /MULTISTAGE/.test(t)) return 'horizontal-ms';
  if (/VERTICAL/.test(t) && /MULTISTAGE/.test(t)) return 'vertical-ms';
  const n = String(m.name || '').toUpperCase();
  if (/\bEVR|\bEM\b|\bNCV|\d+VR\d/.test(n)) return 'vertical-ms';
  if (/\bEH\b|MHP?\b|EVMS|\bMH\d/.test(n)) return 'horizontal-ms';
  if (/^FN[CS]\b/.test(n)) return 'end-suction';
  if (/^\d*F(WX|WC|GX|GR|LV|WS)/.test(n)) return 'sewage';
  if (/^\d*F(DX|DP|DS)/.test(n)) return 'drainage';
  if (/^(ED|EGT|EGF)\b/.test(n)) return 'drainage';
  if (/^(VS|VSI|VSF|SSI|VN|ES)\b|^\d+SSI\b/.test(n)) return 'borehole';
  if (/^(VL|INL)\b/.test(n)) return 'inline';
  return null;
}

/**
 * Categories to try, in order, for the TYPE / SERVICE text of a schedule row.
 * Unknown text → every category (closest duty wins).
 */
export function dutyCategories(type = '', service = '') {
  const t = `${type} ${service}`.toUpperCase().replace(/\s+/g, ' ');
  const typ = String(type).toUpperCase();
  if (/BOREHOLE|DEEP WELL|WELL PUMP/.test(t)) return ['borehole'];
  if (/END[- ]?SUCTION|SPLIT CASE|BACK PULL/.test(typ)) return ['end-suction'];
  if (/HORIZONTAL MULTI/.test(typ)) return ['horizontal-ms', 'vertical-ms'];
  if (/VERTICAL MULTI|MULTI ?STAGE|MULTISTAGE/.test(typ)) return ['vertical-ms', 'horizontal-ms'];
  if (/IN[- ]?LINE|CIRCULAT|RECIRCULAT/.test(typ)) return ['inline', 'end-suction', 'vertical-ms'];
  if (/SEWAGE|SEWER|WASTE|SOIL|GRINDER|EFFLUENT/.test(t)) return ['sewage', 'drainage'];
  if (/DRAINAGE|SUMP|STORM|DEWATER|DIRTY|SEEPAGE|SUBMERSIBLE/.test(t)) return ['drainage', 'sewage'];
  if (/BOOSTER|TRANSFER|PRESSURI[SZ]/.test(t)) return ['vertical-ms', 'horizontal-ms'];
  if (/CHILLED|CONDENSER|HOT WATER|HEATING|FIRE/.test(t)) return ['end-suction', 'vertical-ms'];
  return Object.keys(CATEGORIES);
}

/** Flow of one pump in m³/h: total flow shared by the duty pumps when the schedule gives the total. */
export function perPumpFlow(d) {
  const q = Number(d.flow);
  if (!(q > 0)) return null;
  const unit = String(d.flowUnit || 'l/s').toLowerCase();
  const k = unit === 'm3/h' ? 1 : unit === 'gpm' ? 0.227125 : unit === 'l/min' ? 0.06 : 3.6; // default L/s
  const share = d.flowIsTotal && Number(d.duty) > 1 ? Number(d.duty) : 1;
  return (q * k) / share;
}
export const headM = (d) => {
  const h = Number(d.head);
  if (!(h > 0)) return null;
  const u = String(d.headUnit || 'm').toLowerCase();
  return u === 'bar' ? h * 10.197 : u === 'kpa' ? h * 0.10197 : u === 'ft' ? h * 0.3048 : h;
};

/**
 * Best model + alternatives for one duty.
 * @param {Array} catalogues parsed catalogues (models with pts, range, kw, phase, section)
 * @param {object} d duty row {flow, flowUnit, flowIsTotal, duty, head, headUnit, type, service, phase?}
 */
/**
 * Applications as listed in the Franklin Electric price list ("APPLICATIONS" of each series group),
 * with the series that list them.
 */
export const APPLICATIONS = {
  'water-distribution': { label: 'Water distribution / pressure boosting', series: ['EH', 'MHP', 'EVR', 'NCV', 'EM', 'VL', 'FNC', 'FNS', 'INL'] },
  booster: { label: 'Booster sets', series: ['EH', 'MHP', 'EM', 'EVR', 'NCV'] },
  circulation: { label: 'Hot & cold water circulation / HVAC', series: ['EH', 'MHP', 'EVR', 'NCV', 'EM', 'VL', 'INL'] },
  irrigation: { label: 'Irrigation, gardening, rainwater collection', series: ['EH', 'MHP', 'EVR', 'NCV', 'EM', 'VL', 'FNC', 'FNS', 'INL'] },
  'water-treatment': { label: 'Water treatment / water supply', series: ['EVR', 'NCV', 'EM', 'FNC', 'FNS'] },
  'boiler-feed': { label: 'Boiler feed', series: ['EVR', 'NCV'] },
  industrial: { label: 'Industrial plants / wash down', series: ['EH', 'MHP', 'EVR', 'NCV', 'EM', 'VL', 'FNC', 'FNS', 'INL'] },
  drainage: { label: 'Drainage / dewatering (clear & dirty water)', series: ['FDX', 'FDP', 'ED', 'EGT', 'EGF'] },
  wastewater: { label: 'Wastewater / sewage', series: ['FWX', 'FWC', 'FWS', 'FGX', 'FGR', 'FLV'] },
  borehole: { label: 'Borehole / well water supply', series: ['VS', 'VSI', 'SSI', 'VN', 'VSF', 'ES'] },
};

/** Price-list series of a model name: "30EVR082A-…" → EVR, "EH 3/2" → EH, "150FDP-52-11" → FDP, "VSI184/01" → VSI. */
export function seriesOf(name) {
  const m = /(?:^|[\s\d])(EVR|NCV|EM|EH|MHP|VL|FNC|FNS|FWX|FWC|FWS|FGX|FGR|FLV|FDX|FDP|VSI|VSF|SSI|VS|VN|EGT|EGF|ED|ES|INL)(?=[\s\d\-/]|$)/.exec(String(name || '').toUpperCase());
  return m ? m[1] : null;
}

/** Series present in the loaded catalogues (for the Series dropdown), with their pump type. */
export function seriesList(catalogues) {
  const out = new Map();
  for (const c of catalogues)
    for (const m of c.models) {
      const s = seriesOf(m.name);
      if (s && !out.has(s)) out.set(s, modelCategory(m, c));
    }
  return [...out.entries()].map(([id, cat]) => ({ id, category: cat })).sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Best model + alternatives for one duty.
 * @param {Array} catalogues parsed catalogues (models with pts, range, kw, phase, section)
 * @param {object} d duty row {flow, flowUnit, flowIsTotal, duty, head, headUnit, type, service, phase?,
 *   category?, application?, series?} – application limits the series to those the price list gives
 *   for it, series forces one series.
 */
export function findModel(catalogues, d) {
  const q = perPumpFlow(d);
  const h = headM(d);
  if (!(q > 0) || !(h > 0)) return { q, h, best: null, alternatives: [], note: 'flow or head missing' };
  const allowed = d.series ? new Set([d.series]) : d.application && APPLICATIONS[d.application] ? new Set(APPLICATIONS[d.application].series) : null;
  const tagged = catalogues.map((c) => ({
    ...c,
    models: c.models
      .filter((m) => (!m.pts || m.pts.length >= 2) && (!allowed || allowed.has(seriesOf(m.name))))
      .map((m) => ({ ...m, kw: m.kw ?? kwFromName(m.name), category: m.category || modelCategory(m, c), series: seriesOf(m.name) })),
  }));
  // pump-type order from the TYPE text; with a chosen application / series any type of those series may follow
  let cats = d.category ? [d.category] : dutyCategories(d.type, d.service);
  if (allowed) {
    const present = new Set(tagged.flatMap((c) => c.models.map((m) => m.category)));
    cats = [...cats.filter((c) => present.has(c)), ...[...present].filter((c) => c && !cats.includes(c))];
  }
  const what = d.series ? `${d.series} series` : d.application ? APPLICATIONS[d.application].label.toLowerCase() : '';
  for (const [i, cat] of cats.entries()) {
    const pool = tagged.map((c) => ({ ...c, models: c.models.filter((m) => m.category === cat) }));
    const r = selectPumps(pool, { flow: q, head: h, phase: d.phase || 'any' });
    if (r.length) {
      // one entry per model name (the price list and a catalogue may both list it)
      const seen = new Set();
      const uniq = r.filter((x) => !seen.has(x.model.name) && seen.add(x.model.name));
      const firstWanted = (d.category ? [d.category] : dutyCategories(d.type, d.service))[0];
      const note = cat !== firstWanted && !allowed ? `${CATEGORIES[cat]} used (no ${CATEGORIES[firstWanted].toLowerCase()} model fits)` : '';
      return { q, h, category: cat, fallback: i > 0, best: uniq[0], alternatives: uniq.slice(1, 4), note };
    }
  }
  return { q, h, best: null, alternatives: [], note: `no ${what || cats.map((c) => CATEGORIES[c].toLowerCase()).join(' / ')} model meets ${q.toFixed(2)} m³/h at ${h.toFixed(1)} m` };
}

const f2 = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '' : String(+Number(v).toFixed(d)));
/** Arrangement text: "2D+1S", "1D+1A". */
export const arrangement = (d) => [d.duty ? `${d.duty}D` : '', d.assist ? `${d.assist}A` : '', d.standby ? `${d.standby}S` : ''].filter(Boolean).join('+') || '1D';

/** Output rows (PDF / Excel) for duties and their selection results (pick = chosen model name or ''). */
export function outputRows(duties, results, picks = {}) {
  return duties.map((d, i) => {
    const r = results[i] || {};
    const all = [r.best, ...(r.alternatives || [])].filter(Boolean);
    const sel = all.find((x) => x.model.name === picks[d.id]) || r.best || null;
    const remarks = [d.check, r.note, sel && sel !== r.best ? 'alternative chosen' : '', d.remarks].filter(Boolean).join('; ');
    return {
      no: i + 1,
      tag: d.tag,
      service: [d.location, d.service].filter(Boolean).join(' – '),
      type: d.type,
      flow: r.q != null ? f2(r.q / 3.6) : '',
      head: f2(r.h, 1),
      arr: arrangement(d),
      model: sel ? sel.model.name : 'No suitable model',
      series: sel ? CATEGORIES[sel.model.category] || '' : '',
      kw: sel ? f2(sel.model.kw) : '',
      hq: sel ? f2(sel.hq, 1) : '',
      remarks,
      warn: !sel || !!d.check,
    };
  });
}
