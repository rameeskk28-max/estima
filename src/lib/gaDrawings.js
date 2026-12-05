// GA Drawings: Greenland's standard pump-set drawing sets (bundled in public/ga-drawings) are
// picked from the user's inputs and re-titled for the project.
//
// The drawings are CAD exports where all text is outlined vector paths, so nothing can be edited
// in place: every field is covered with a white box and the new text printed on top. The library
// sheets are A4 portrait pages with the drawing turned 90°; the output puts each sheet on a true
// A4 landscape page (drawing upright). All positions below are in landscape points measured from
// the TOP-LEFT of the upright drawing: [x0, y0, x1, y1].
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { clean } from './pdf/theme.js';

/** Application = pump set type + control panel (one dropdown). `family` is used for the closest-set fallback. */
export const TYPES = {
  booster: { label: 'Booster pump set', word: 'BOOSTER', family: 'booster', panel: 'NORMAL CONTROL PANEL (DOL)' },
  'booster-vfd': { label: 'Booster pump set with VFD panel', word: 'BOOSTER', family: 'booster', suffix: 'WITH VFD', panel: 'VFD CONTROL PANEL' },
  'booster-ivfd': { label: 'Booster pump set with inbuilt VFD', word: 'BOOSTER', family: 'booster', suffix: 'WITH INBUILT VFD', panel: 'INBUILT VFD (PUMP MOUNTED)' },
  'booster-sd': { label: 'Booster pump set with star-delta panel', word: 'BOOSTER', family: 'booster', panel: 'STAR-DELTA CONTROL PANEL' },
  transfer: { label: 'Transfer pump set', word: 'TRANSFER', family: 'transfer', panel: 'NORMAL CONTROL PANEL (DOL)' },
  'transfer-vfd': { label: 'Transfer pump set with VFD panel', word: 'TRANSFER', family: 'transfer', suffix: 'WITH VFD', panel: 'VFD CONTROL PANEL' },
  circulation: { label: 'Circulation pump set', word: 'CIRCULATION', family: 'circulation', panel: 'NORMAL CONTROL PANEL (DOL)' },
  sump: { label: 'Sump pump set', word: 'SUMP', family: 'drainage', panel: 'NORMAL CONTROL PANEL (DOL)' },
  submersible: { label: 'Submersible pump set', word: 'SUBMERSIBLE', family: 'drainage', panel: 'NORMAL CONTROL PANEL (DOL)' },
};
const hasVessel = (type) => TYPES[type]?.family === 'booster';

/** Pump construction shown on the drawing. */
export const PUMP_TYPES = {
  'horizontal-ms': 'Horizontal multistage',
  'vertical-ms': 'Vertical multistage',
  'end-suction': 'End suction',
  inline: 'Inline',
  submersible: 'Submersible',
};

export const CONFIGS = [
  { value: '1D+1S', label: '1 duty + 1 standby' },
  { value: '2D+1S', label: '2 duty + 1 standby' },
  { value: '3D+1S', label: '3 duty + 1 standby' },
  { value: '4D+1S', label: '4 duty + 1 standby' },
  { value: '2D+2S', label: '2 duty + 2 standby' },
  { value: '1D+1A', label: '1 duty + 1 assist' },
  { value: '1D+1A+1S', label: '1 duty + 1 assist + 1 standby' },
  { value: '2D+1A+1S', label: '2 duty + 1 assist + 1 standby' },
  { value: '1D+1S/A', label: '1 duty + 1 standby/assist' },
  { value: '1D', label: '1 duty' },
  { value: '2D', label: '2 duty' },
];
export const KW_OPTIONS = ['0.37', '0.55', '0.75', '1.1', '1.5', '1.6', '2.2', '3', '4', '5.5', '6.5', '7.5', '9.2', '11', '15', '18.5', '22', '30', '37', '45', '55', '75'];
export const SIZE_OPTIONS = ['0.75', '1', '1.25', '1.5', '2', '2.5', '3', '4', '5', '6', '8'];
export const PV_OPTIONS = ['8', '12', '18', '24', '35', '50', '60', '80', '100', '150', '200', '300', '500', '750', '1000'];
export const MATERIALS = ['SS', 'SS 304', 'SS 316', 'COPPER', 'GI', 'MS', 'uPVC', 'CPVC', 'HDPE'];
export const QTY_OPTIONS = Array.from({ length: 10 }, (_, i) => String(i + 1).padStart(2, '0'));

/* ---------- Library ---------- */
// legend: text boxes of the GA legend lines SUCTION LINE (sl), DELIVERY LINE (dl), PRESSURE VESSEL (pv).
// dims: existing dimension figures on the GA (L = front length, W = side width, H = overall height).
// tbDx: title-block offset for sheets drawn a little off the standard template ([left part, right part]).
const PUMP_TYPE_OF = {
  'bst-075-1p-24': 'horizontal-ms',
  'bst-075-1p-60': 'horizontal-ms',
  'bst-3-3p-200': 'horizontal-ms',
  'bst-4-3p-500': 'horizontal-ms',
  'bsti-15-3p-2x2-cu': 'horizontal-ms',
  'bsti-22-3p-25x25-cu': 'horizontal-ms',
  'circ-3-3p-2x15-cu': 'horizontal-ms',
  'trf-15-3p-125x1-cu': 'horizontal-ms',
  'trf-3-3p-15x125-cu': 'horizontal-ms',
  'trf-3-3p-2x15': 'horizontal-ms',
  'trf-55-3p-2x15': 'horizontal-ms',
  'bstsd-11-3p-25x25-304-500': 'vertical-ms',
  'bstv-22-3p-24': 'vertical-ms',
  'bstv-3-3p-3x3-316-200': 'vertical-ms',
  'bstv-4-3p-60': 'vertical-ms',
  'trf-55-3p-2x2': 'vertical-ms',
  'trf-55-3p-2x2-316': 'vertical-ms',
  'trfv-30-3p-2d1s-4x4-316': 'vertical-ms',
};
export const DRAWING_SETS = [
  /* DRAWING_LIBRARY (Aug 2026) */
  { id: 'bst-075-1p-24', type: 'booster', config: '1D+1S', kw: 0.75, phase: 1, suction: 1.25, discharge: 1, pv: 24, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [72, 36, 203, 43], sl: [70.5, 69.5, 170.5, 76], dl: [70.5, 89.5, 156.5, 96] } },
  { id: 'bst-075-1p-60', parts: { area: [440, 225, 822, 500], units: [[601, 305.45, 717.2, 344], [588.4, 344, 704.6, 419], [600.95, 419, 717.15, 500]] }, vesselLabel: [467.6, 307.4, 472.4, 328.5], type: 'booster', config: '1D+1S', kw: 0.75, phase: 1, suction: 1.25, discharge: 1, pv: 60, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [76.5, 43, 224, 51.5], sl: [75, 81.5, 190, 89.5], dl: [75, 101, 174, 109] } },
  { id: 'bst-3-3p-200', vesselLabel: [467.6, 302.8, 472.4, 328.5], parts: { area: [440, 225, 822, 500], units: [[601, 305.45, 717.2, 344], [588.4, 344, 704.6, 419], [600.95, 419, 717.15, 500]] }, type: 'booster', config: '1D+1S', kw: 3, phase: 3, suction: 2, discharge: 1.5, pv: 200, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [76, 40, 223, 48.5], sl: [74.5, 78, 170.5, 86], dl: [74.5, 97.5, 182, 105] } },
  { id: 'bst-4-3p-500', parts: { area: [440, 225, 822, 510], units: [[602.8, 316.35, 723.1, 345], [589.6, 345, 709.9, 434], [605.15, 434, 725.45, 510]] }, vesselLabel: [466.6, 313.9, 471.5, 340.4], type: 'booster', config: '1D+1S', kw: 4, phase: 3, suction: 2, discharge: 1.5, pv: 500, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { pv: [73.5, 31.5, 212, 39.5], sl: [72, 67.5, 162.5, 74.5], dl: [72, 85.5, 173, 92.5] } },
  { id: 'bstv-22-3p-24', type: 'booster-vfd', config: '1D+1S', kw: 2.2, phase: 3, suction: 2, discharge: 2, pv: 24, material: 'SS', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [80.5, 46, 173.5, 53.5], dl: [80.5, 66, 175, 73], pv: [81, 170.5, 221.5, 178.3] } },
  { id: 'bstv-4-3p-60', vesselLabel: [514.3, 373.9, 518.8, 394.2], type: 'booster-vfd', config: '1D+1S', kw: 4, phase: 3, suction: 2, discharge: 2, pv: 60, material: 'SS 316', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [68, 43.5, 165, 51], dl: [68, 62.5, 164, 70], pv: [69, 169.2, 211.5, 177.3] },
    dims: { L: [613.5, 510.5, 632.5, 515], W: [330, 510.5, 347, 515], H: [476, 394.5, 494, 399.5] } },
  { id: 'trf-3-3p-2x15', type: 'transfer', config: '1D+1S', kw: 3, phase: 3, suction: 2, discharge: 1.5, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [66.5, 56, 152.5, 63], dl: [66.5, 74.5, 162.5, 81.5] } },
  { id: 'trf-55-3p-2x15', type: 'transfer', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 1.5, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [79.5, 67.5, 183.5, 76], dl: [79.5, 89, 195.5, 97.5] } },
  { id: 'trf-55-3p-2x2', type: 'transfer', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 2, material: 'SS', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [81, 78, 175, 85.5], dl: [81, 101.5, 176, 109] } },
  { id: 'trf-55-3p-2x2-316', type: 'transfer', config: '1D+1S', kw: 5.5, phase: 3, suction: 2, discharge: 2, material: 'SS 316', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [74.5, 79, 169, 87], dl: [74.5, 103, 170, 110.5] },
    dims: { L: [619.5, 499.3, 636.5, 504], W: [375.5, 499.3, 394, 504] } },
  { id: 'smp-037-1p', type: 'sump', config: '1D+1S', kw: 0.37, phase: 1, pages: ['panel', 'wiring'] },
  { id: 'smp-15-1p', type: 'sump', config: '1D+1S', kw: 1.5, phase: 1, pages: ['panel', 'wiring'] },
  { id: 'sub-16-3p', type: 'submersible', config: '1D+1S/A', kw: 1.6, phase: 3, pages: ['panel', 'wiring'] },

  /* DRAWING_LIBRARY-R1 (Dec 2026) */
  { id: 'bsti-15-3p-2x2-cu', vesselLabel: [381.4, 331.6, 385.6, 350.6], parts: { area: [370, 245, 822, 500], units: [[604, 277.6, 701.3, 340], [588, 340, 685.3, 500]] }, type: 'booster-ivfd', config: '1D+1A+1S', kw: 1.5, phase: 3, suction: 2, discharge: 2, pv: 60, material: 'COPPER', pages: ['ga'],
    legend: { pv: [62, 37.5, 179, 43.5], sl: [61, 52, 138.5, 57.5], dl: [61, 67.5, 139, 73.5] } },
  { id: 'bsti-22-3p-25x25-cu', vesselLabel: [381.4, 331.6, 385.6, 350.6], parts: { area: [370, 245, 822, 500], units: [[604, 277.6, 701.3, 340], [588, 340, 685.3, 500]] }, type: 'booster-ivfd', config: '1D+1A+1S', kw: 2.2, phase: 3, suction: 2.5, discharge: 2.5, pv: 60, material: 'COPPER', pages: ['ga'],
    legend: { pv: [62.5, 35, 179, 41], sl: [61, 49.5, 146.5, 55], dl: [61, 65, 147.5, 71] } },
  { id: 'bstv-3-3p-3x3-316-200', vesselLabel: [518.9, 373.4, 523.5, 397.8], type: 'booster-vfd', config: '1D+1S', kw: 3, phase: 3, suction: 3, discharge: 3, pv: 200, material: 'SS 316', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [76.5, 51, 170, 58.5], dl: [76.5, 70, 171, 77], pv: [77.5, 175.5, 222, 183] } },
  { id: 'bstsd-11-3p-25x25-304-500', vesselLabel: [515.8, 369.3, 520.4, 393.8], type: 'booster-sd', config: '1D+1S', kw: 11, phase: 3, suction: 2.5, discharge: 2.5, pv: 500, material: 'SS 304', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [74.5, 47, 178, 54], dl: [74.5, 65.5, 179, 73], pv: [75, 171.5, 220, 178.5] } },
  { id: 'trf-15-3p-125x1-cu', type: 'transfer', config: '1D+1S', kw: 1.5, phase: 3, suction: 1.25, discharge: 1, material: 'COPPER', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [66, 76.5, 167, 83], dl: [66, 98, 153, 104.5] } },
  { id: 'trf-3-3p-15x125-cu', type: 'transfer', config: '1D+1S', kw: 3, phase: 3, suction: 1.5, discharge: 1.25, material: 'COPPER', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [66, 76.5, 161, 83], dl: [66, 98, 167.5, 104.5] } },
  { id: 'trfv-30-3p-2d1s-4x4-316', parts: { area: [500, 38, 822, 514], units: [[637, 38, 738.5, 514]] }, type: 'transfer-vfd', config: '2D+1S', kw: 30, phase: 3, suction: 4, discharge: 4, material: 'SS 316', pages: ['ga', 'panel', 'power', 'control', 'plc'],
    legend: { sl: [60.5, 51, 154, 58.5], dl: [60.5, 69.5, 155, 77] } },
  { id: 'circ-3-3p-2x15-cu', type: 'circulation', config: '1D+1S', kw: 3, phase: 3, suction: 2, discharge: 1.5, material: 'COPPER', pages: ['ga', 'panel', 'wiring'],
    legend: { sl: [66, 76.5, 152, 83], dl: [66, 98, 162, 104.5] } },
  { id: 'smp-11-3p-1d1a', type: 'sump', config: '1D+1A', kw: 1.1, phase: 3, pages: ['panel', 'wiring'] },
  { id: 'smp-65-3p-1d1a', type: 'sump', config: '1D+1A', kw: 6.5, phase: 3, pages: ['panel', 'wiring'], tbDx: [0.5, -1.8] },
].map((s) => ({ ...s, pumpType: PUMP_TYPE_OF[s.id] || 'submersible', file: `ga-drawings/${s.id}.pdf` }));

const R1_IDS = new Set(['bsti-15-3p-2x2-cu', 'bsti-22-3p-25x25-cu', 'bstv-3-3p-3x3-316-200', 'bstsd-11-3p-25x25-304-500', 'trf-15-3p-125x1-cu', 'trf-3-3p-15x125-cu', 'trfv-30-3p-2d1s-4x4-316', 'circ-3-3p-2x15-cu']);

export const PAGE_LABEL = { ga: 'General arrangement', panel: 'Control panel layout', wiring: 'Wiring diagram', power: 'Power diagram', control: 'Control circuit', plc: 'PLC wiring' };

const inch = (v) => `${Number(v)}"`;
export const setLabel = (s) =>
  [TYPES[s.type]?.label || s.type, PUMP_TYPES[s.pumpType] || '', s.config, `${s.kw} kW ${s.phase === 1 ? '1Ph' : '3Ph'}`, s.suction ? `${inch(s.suction)}×${inch(s.discharge)}` : '', s.pv ? `${s.pv} L PV` : '', s.material || '', `${s.pages.length} sheet${s.pages.length > 1 ? 's' : ''}`]
    .filter(Boolean)
    .join(' · ');

/* ---------- Inputs ---------- */
export const defaultGaInputs = () => ({
  type: 'booster',
  pumpType: '',
  config: '1D+1S',
  pumpName: '',
  kw: '',
  phase: '3',
  suction: '',
  discharge: '',
  pv: '',
  material: 'SS',
  L: '',
  W: '',
  H: '',
  weight: '',
  projectName: '',
  client: '',
  refNo: '',
  jobNo: '',
  qty: '01',
  date: new Date().toISOString().slice(0, 10),
  drawnBy: '',
  checkedBy: '',
  approvedBy: '',
  setId: '', // '' = automatic
  panelSetId: '', // '' = automatic (panel / wiring sheets)
  titleOverride: '',
});

/** Older saved inputs used app + panel. */
export function migrateGaInputs(s) {
  if (!s || s.type) return s;
  const type = s.app === 'booster' && s.panel === 'vfd' ? 'booster-vfd' : s.app === 'transfer' && s.panel === 'vfd' ? 'transfer-vfd' : TYPES[s.app] ? s.app : 'booster';
  const { app, panel, ...rest } = s; // eslint-disable-line no-unused-vars
  return { ...rest, type, material: rest.material === 'Copper' ? 'COPPER' : rest.material };
}

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const fmtInch = (v) => {
  const n = num(v);
  return n == null ? String(v || '').trim() : `${+n.toFixed(2)}"`;
};

/** '2D+1S' → '2DUTY+1STANDBY', '1D+1A+1S' → '1DUTY+1ASSIST+1STANDBY', '1D+1S/A' → '1DUTY+1STANDBY/ASSIST'. */
export function configWords(cfg) {
  const parts = String(cfg || '').replace(/\s+/g, '').toUpperCase().split('+');
  const word = { D: 'DUTY', A: 'ASSIST', S: 'STANDBY' };
  const out = parts.map((p) => {
    const m = /^(\d+)([DAS])(\/A)?$/.exec(p);
    return m ? `${m[1]}${word[m[2]]}${m[3] ? '/ASSIST' : ''}` : p;
  });
  return out.join('+');
}

/** Vessels up to 35 L are drawn on the header, bigger ones floor-standing beside the pumps. */
export const vesselClass = (litres) => (Number(litres) <= 35 ? 'header' : 'floor');

/** Number of pumps in a configuration ('2D+1S' → 3, '1D+1S/A' → 2). */
export const pumpCount = (cfg) => String(cfg || '').toUpperCase().split('+').reduce((n, p) => n + (parseInt(p, 10) || 0), 0);

/** Can this set's GA sheet be rebuilt with another number of pumps (pump unit marked)? */
export const canCompose = (set) => !!(set?.parts?.area && (set.parts.units?.length || set.parts.unit) && set.pages?.includes('ga'));

/** Rank the library sets: application type first, then pump type, configuration, phase, kW, sizes, vessel. */
export function rankSets(inp, sets = DRAWING_SETS, opts = {}) {
  const kw = num(inp.kw);
  const sx = num(inp.suction);
  const dx = num(inp.discharge);
  const pv = num(inp.pv);
  const ph = Number(inp.phase) || 3;
  const want = TYPES[inp.type] || TYPES.booster;
  return sets
    .map((s) => {
      const notes = [];
      let score = 0;
      const have = TYPES[s.type];
      if (s.type !== inp.type) {
        // DOL / VFD / star-delta GAs look alike (panel box on the skid; panel sheets are matched separately);
        // inbuilt-VFD GAs have no panel box, other families a different arrangement.
        const sameLook = have.family === want.family && (panelKind(s.type) === 'ivfd') === (panelKind(inp.type) === 'ivfd');
        if (sameLook && opts.panelSwap) score += 50;
        else {
          score += have.family === want.family ? 1000 : 5000;
          notes.push(`drawing is a ${have.label.toLowerCase()}`);
        }
      }
      if (inp.pumpType && s.pumpType !== inp.pumpType) {
        score += 1500;
        notes.push(`drawing shows ${(PUMP_TYPES[s.pumpType] || 'other').toLowerCase()} pumps`);
      }
      const nWant = pumpCount(inp.config);
      const nHave = pumpCount(s.config);
      if (nWant !== nHave) {
        if (canCompose(s) && nWant >= 1 && nWant <= nHave + 4) score += 40 + Math.abs(nWant - nHave) * 5;
        else {
          score += 200;
          notes.push(`graphics show ${s.config}`);
        }
      } else if (s.config !== inp.config) score += 10;
      if (s.phase !== ph) score += 60;
      if (kw != null) score += Math.abs(Math.log((kw + 0.1) / (s.kw + 0.1))) * 40;
      if (sx != null && s.suction) score += Math.abs(sx - s.suction) * 20;
      if (dx != null && s.discharge) score += Math.abs(dx - s.discharge) * 20;
      if (pv != null && s.pv) {
        score += Math.abs(Math.log(pv / s.pv)) * 8;
        if (vesselClass(pv) !== vesselClass(s.pv)) {
          score += 150;
          notes.push(vesselClass(s.pv) === 'header' ? 'vessel drawn small on the header' : 'vessel drawn floor-standing');
        }
      }
      if (inp.material && s.material && inp.material !== s.material) score += 2;
      return { set: s, score, notes, exact: notes.length === 0 };
    })
    .sort((a, b) => a.score - b.score);
}

/** Control panel kind of an application: DOL, VFD panel, inbuilt VFD, star-delta. */
export const panelKind = (type) => (/ivfd$/.test(type) ? 'ivfd' : /vfd$/.test(type) ? 'vfd' : /-sd$/.test(type) ? 'sd' : 'dol');
export const PANEL_KINDS = { dol: 'DOL panel', vfd: 'VFD panel', ivfd: 'inbuilt VFD', sd: 'star-delta panel' };

/** Sets whose panel / wiring sheets suit the inputs: panel kind, application, pump count, phase, kW. */
export function rankPanels(inp, sets = DRAWING_SETS) {
  const kw = num(inp.kw);
  const ph = Number(inp.phase) || 3;
  const want = TYPES[inp.type] || TYPES.booster;
  const kind = panelKind(inp.type);
  return sets
    .filter((s) => s.pages.some((k) => k !== 'ga'))
    .map((s) => {
      const notes = [];
      let score = 0;
      if (panelKind(s.type) !== kind) {
        score += 1000;
        notes.push(`panel sheets are for a ${PANEL_KINDS[panelKind(s.type)]}`);
      }
      if (TYPES[s.type].family !== want.family) {
        score += 400;
        notes.push(`panel sheets are from a ${TYPES[s.type].label.toLowerCase()}`);
      }
      if (pumpCount(s.config) !== pumpCount(inp.config)) {
        score += 200;
        notes.push(`panel sheets show ${pumpCount(s.config)} pumps`);
      }
      if (s.phase !== ph) {
        score += 150;
        notes.push(`panel sheets are ${s.phase === 1 ? 'single' : 'three'} phase`);
      }
      if (kw != null) score += Math.abs(Math.log((kw + 0.1) / (s.kw + 0.1))) * 40;
      return { set: s, score, notes, exact: notes.length === 0 };
    })
    .sort((a, b) => a.score - b.score);
}

/**
 * Sheets for the inputs: the general arrangement from the best GA drawing (pump type, arrangement,
 * pump count, kW, vessel) and the panel / wiring sheets from the best panel set – the GA set's own
 * sheets unless another set matches the panel clearly better.
 */
export function planSheets(inp, sets = DRAWING_SETS) {
  const ga = pickSet(inp, sets, { panelSwap: true });
  const ranked = rankPanels(inp, sets);
  let panel = null;
  if (inp.panelSetId) panel = ranked.find((r) => r.set.id === inp.panelSetId) || null;
  if (!panel && ranked.length) {
    const own = ranked.find((r) => r.set.id === ga.set.id);
    panel = own && own.score <= ranked[0].score + 30 ? own : ranked[0];
  }
  return { ga, panel, panels: ranked };
}

export function pickSet(inp, sets = DRAWING_SETS, opts = {}) {
  const ranked = rankSets(inp, sets, opts);
  if (inp.setId) {
    const r = ranked.find((x) => x.set.id === inp.setId);
    if (r) return { ...r, manual: true, ranked };
  }
  return { ...ranked[0], manual: false, ranked };
}

/** Title lines (1: application + configuration; 2: pump / electrical; 3: manifolds + vessel). */
export function titleLines(inp) {
  if (String(inp.titleOverride || '').trim()) return inp.titleOverride.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
  const t = TYPES[inp.type] || TYPES.booster;
  const l1 = `${t.word} PUMPSET(${configWords(inp.config)})${t.suffix ? ` ${t.suffix}` : ''}`;
  const kw = num(inp.kw);
  const elec = [kw != null ? `${+kw.toFixed(2)}KW` : '', Number(inp.phase) === 1 ? '1PH,220/240V' : '3PH,380/415V', '50Hz'].filter(Boolean).join(', ');
  const l2 = [String(inp.pumpName || '').trim().toUpperCase(), elec].filter(Boolean).join(' - ');
  const s = fmtInch(inp.suction);
  const d = fmtInch(inp.discharge);
  const pv = num(inp.pv);
  let l3 = '';
  if (s || d) l3 = `${s || '-'}X${d || '-'} ${String(inp.material || 'SS').toUpperCase()} MANIFOLDS`;
  if (hasVessel(inp.type) && pv) l3 = `${l3 ? `${l3} ` : ''}WITH ${pv} LTR P.V`;
  return [l1, l2, l3].filter(Boolean);
}

const fmtDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${+m[3]}.${+m[2]}.${m[1]}` : String(iso || '');
};

/* ---------- Title block (same template on every sheet) ---------- */
const TB = {
  ref: [366, 530, 462, 538.2],
  job: [508.3, 530, 535, 538.2],
  qty: [573.8, 530, 601.5, 538.2],
  rows: [538.5, 547.5, 557, 566, 575, 584], // tops of rows 2..6 (last row ends at 584)
  rowEnd: 584,
  labelX: [272.5, 358.5],
  valueX: [366, 601.5],
  title: [[630, 527.8, 835.3, 556.6], [605, 537, 630.2, 556.6]],
  titleX: [606, 835],
  date: [712.3, 575.8, 767.2, 583.4],
  page: [795.8, 584.8, 835, 592.4],
  names: { drawnBy: [649.8, 566.8, 710.8, 574.4], checkedBy: [649.8, 575.8, 710.8, 583.4], approvedBy: [649.8, 584.8, 710.8, 592.4] },
};

/* ---------- PDF ---------- */
const LW = 841.89; // A4 landscape
const LH = 595.28;

function sheetWriter(page, fonts, tbDx = [0, 0]) {
  // Landscape page, positions given top-down. Title-block boxes are shifted for off-template sheets.
  const dx = (x) => x + (x >= 600 ? tbDx[1] : x >= 260 ? tbDx[0] : 0);
  const white = ([x0, y0, x1, y1], tb) => {
    const a = tb ? dx(x0) : x0;
    const b = tb ? dx(x1) : x1;
    page.drawRectangle({ x: a, y: LH - y1, width: b - a, height: y1 - y0, color: rgb(1, 1, 1) });
  };
  /** Text with its baseline at y (top-down) – shrinks to fit maxW. */
  const text = (s, x, y, { size = 7, bold = true, maxW, align = 'left', tb } = {}) => {
    const str = clean(String(s ?? ''));
    if (!str) return;
    const f = bold ? fonts.bold : fonts.reg;
    let sz = size;
    if (maxW) while (sz > 3.5 && f.widthOfTextAtSize(str, sz) > maxW) sz -= 0.2;
    const w = f.widthOfTextAtSize(str, sz);
    const x0 = tb ? dx(x) : x;
    const xx = align === 'center' ? x0 - w / 2 : align === 'right' ? x0 - w : x0;
    page.drawText(str, { x: xx, y: LH - y, size: sz, font: f, color: rgb(0, 0, 0) });
  };
  const line = (x0, y0, x1, y1, t = 0.6) => page.drawLine({ start: { x: x0, y: LH - y0 }, end: { x: x1, y: LH - y1 }, thickness: t, color: rgb(0, 0, 0) });
  /** Replace a text box: white out, then write in the same height. */
  const replace = (box, s, { pad = 0.8, size, align = 'left', maxW } = {}) => {
    const [x0, y0, x1, y1] = box;
    white([x0 - pad, y0 - pad, x1 + pad, y1 + pad]);
    const sz = size || (y1 - y0) / 0.72;
    text(s, align === 'center' ? (x0 + x1) / 2 : x0, y1, { size: sz, align, maxW });
  };
  return { white, text, line, replace };
}

/**
 * Build the drawing set PDF (A4 landscape pages).
 * @param {Uint8Array|ArrayBuffer} srcBytes – the library set PDF
 * @param {object} set – entry of DRAWING_SETS
 * @param {object} inp – inputs (defaultGaInputs shape)
 */
/** The set as A4 landscape pages with the drawing upright (library sheets are portrait, drawing turned). */
export async function uprightPdf(srcBytes) {
  const src = await PDFDocument.load(srcBytes);
  const doc = await PDFDocument.create();
  const embedded = await doc.embedPages(src.getPages());
  for (const emb of embedded) {
    const page = doc.addPage([LW, LH]);
    const { width: sw, height: sh } = emb;
    if (sw < sh) {
      // portrait sheet with the drawing turned: rotate it upright (x, y) → (W − y, x)
      page.drawPage(emb, { x: LW, y: 0, rotate: degrees(90), xScale: LH / sw, yScale: LW / sh });
    } else page.drawPage(emb, { x: 0, y: 0, xScale: LW / sw, yScale: LH / sh });
  }
  return doc.save();
}

/** Repeat bands of a set's parts: [[x0, y0, x1, y1], …] (legacy `unit: [a, b]` = one band over the whole area). */
export function unitBands(parts) {
  if (!parts?.area) return [];
  if (parts.units?.length) return parts.units;
  if (parts.unit) return [[parts.unit[0], parts.area[1], parts.unit[1], parts.area[3]]];
  return [];
}

/**
 * GA sheet rebuilt for another number of pumps. The marked drawing area is cut into horizontal
 * bands. In a repeat band, everything left of its pump window, the window itself (repeated, or
 * dropped for fewer pumps) and everything right of it are placed side by side; all windows have the
 * same width (the pump pitch), so the bands stay aligned. Parts of the area outside every repeat
 * band (control panel, gauges above the header…) stay where they are. The result is scaled down
 * if the wider set no longer fits the area. Coordinates: landscape pt from the top-left.
 */
async function drawComposed(doc, page, upPage, parts, extra) {
  const [x0, y0, x1, y1] = parts.area;
  const bands = unitBands(parts)
    .map(([a, t, b, u]) => [a, Math.max(t, y0), b, Math.min(u, y1)])
    .sort((p, q) => p[1] - q[1]);
  const pitch = bands[0][2] - bands[0][0];
  // y ranges of the area not covered by a repeat band stay fixed
  const fixed = [];
  let y = y0;
  for (const [, t, , u] of bands) {
    if (t > y + 0.01) fixed.push([y, t]);
    y = Math.max(y, u);
  }
  if (y < y1 - 0.01) fixed.push([y, y1]);
  const sc = Math.min(1, (x1 - x0) / (x1 - x0 + Math.max(0, extra) * pitch));
  const clip = (l, r, t, u) => doc.embedPage(upPage, { left: l, right: r, bottom: LH - u, top: LH - t });
  const put = (emb, xOrig, uOrig) => page.drawPage(emb, { x: x0 + (xOrig - x0) * sc, y: LH - (y1 - (y1 - uOrig) * sc), xScale: sc, yScale: sc });

  page.drawPage(await doc.embedPage(upPage), { x: 0, y: 0 });
  page.drawRectangle({ x: x0, y: LH - y1, width: x1 - x0, height: y1 - y0, color: rgb(1, 1, 1) });
  for (const [t, u] of fixed) put(await clip(x0, x1, t, u), x0, u);
  for (const [a, t, b, u] of bands) {
    const p = b - a;
    put(await clip(x0, a, t, u), x0, u);
    const unit = await clip(a, b, t, u);
    for (let i = 0; i < 1 + extra; i++) put(unit, a + i * p, u);
    put(await clip(b, x1, t, u), b + extra * pitch, u);
  }
  return sc;
}

/**
 * Rewrite the litres on the vessel body ("200LTR", turned 90°): box = [x0, y0, x1, y1] around that word
 * (landscape pt from the top-left), text reads bottom-to-top like the original.
 */
function vesselText(page, fonts, box, litres) {
  const [x0, y0, x1, y1] = box;
  page.drawRectangle({ x: x0 - 0.6, y: LH - y1 - 0.6, width: x1 - x0 + 1.2, height: y1 - y0 + 1.2, color: rgb(1, 1, 1) });
  const str = `${litres}LTR`;
  const w = x1 - x0; // glyph height (text is turned)
  let size = w / 0.72;
  const f = fonts.serif || fonts.reg; // the drawings letter the vessel in a Roman face
  while (size > 3 && f.widthOfTextAtSize(str, size) > y1 - y0 + 4) size -= 0.2;
  const len = f.widthOfTextAtSize(str, size);
  page.drawText(str, { x: x1 - 0.4, y: LH - y1 + (y1 - y0 - len) / 2, size, font: f, rotate: degrees(90), color: rgb(0, 0, 0) });
}

/**
 * Build the drawing set PDF.
 * @param srcBytes  PDF of the set the general arrangement comes from
 * @param set       that set
 * @param inp       inputs
 * @param [panel]   {set, bytes}: set whose panel / wiring sheets replace the GA set's own (matching panel type)
 */
export async function buildGaDrawing(srcBytes, set, inp, panel = null) {
  const doc = await PDFDocument.create();
  const fonts = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), serif: await doc.embedFont(StandardFonts.TimesRoman) };
  const load = async (bytes) => {
    const up = await PDFDocument.load(await uprightPdf(bytes));
    const pages = up.getPages();
    return { pages, emb: await doc.embedPages(pages) };
  };
  const gaSrc = await load(srcBytes);
  const sheets = [];
  const swap = panel?.set && panel.set.id !== set.id && panel.bytes;
  gaSrc.pages.forEach((pg, i) => {
    if (!swap || set.pages[i] === 'ga') sheets.push({ up: pg, emb: gaSrc.emb[i], kind: set.pages[i], from: set });
  });
  if (swap) {
    const ps = await load(panel.bytes);
    ps.pages.forEach((pg, i) => panel.set.pages[i] !== 'ga' && sheets.push({ up: pg, emb: ps.emb[i], kind: panel.set.pages[i], from: panel.set }));
  }
  const n = sheets.length;
  const extra = pumpCount(inp.config) - pumpCount(set.config);
  const compose = extra !== 0 && canCompose(set) && pumpCount(inp.config) >= 1;
  const lines = titleLines(inp);
  const dimL = num(inp.L);
  const dimW = num(inp.W);
  const dimH = num(inp.H);
  const wt = num(inp.weight);
  const hasDims = [dimL, dimW, dimH, wt].some((v) => v != null);
  const tp = TYPES[inp.type] || TYPES.booster;

  for (const [i, sh] of sheets.entries()) {
    const page = doc.addPage([LW, LH]);
    const composed = compose && sh.kind === 'ga' && sh.from === set;
    let csc = 1;
    if (composed) csc = await drawComposed(doc, page, sh.up, set.parts, extra);
    else page.drawPage(sh.emb, { x: 0, y: 0 });
    const w = sheetWriter(page, fonts, sh.from.tbDx);

    /* title block */
    w.white(TB.ref, true);
    w.text(inp.refNo, TB.ref[0] + 2, TB.ref[3] - 0.8, { size: 6.6, maxW: TB.ref[2] - TB.ref[0] - 3, tb: true });
    w.white(TB.job, true);
    w.text(inp.jobNo, TB.job[0] + 1.5, TB.job[3] - 0.8, { size: 6.2, maxW: TB.job[2] - TB.job[0] - 2.5, tb: true });
    if (String(inp.qty || '').trim()) {
      w.white(TB.qty, true);
      w.text(inp.qty, TB.qty[0] + 4, TB.qty[3] - 0.8, { size: 6.6, maxW: TB.qty[2] - TB.qty[0] - 5, tb: true });
    }
    const rows = [
      ['PROJECT', inp.projectName],
      ['CLIENT', inp.client],
      ['PUMP MODEL', inp.pumpName],
      ['CONFIGURATION', `${configWords(inp.config)} - ${tp.panel}`],
      ['SUCTION / DISCHARGE', inp.suction || inp.discharge ? `${fmtInch(inp.suction) || '-'} / ${fmtInch(inp.discharge) || '-'}` : ''],
    ];
    rows.forEach(([label, value], r) => {
      if (!String(value || '').trim()) return;
      const top = TB.rows[r];
      const bot = TB.rows[r + 1] ?? TB.rowEnd;
      w.white([TB.labelX[0], top + 0.8, TB.labelX[1], bot - 0.8], true);
      w.white([TB.valueX[0], top + 0.8, TB.valueX[1], bot - 0.8], true);
      w.text(label, TB.labelX[0] + 2, bot - 2.4, { size: 6.4, maxW: TB.labelX[1] - TB.labelX[0] - 4, tb: true });
      w.text(String(value).toUpperCase(), TB.valueX[0] + 2, bot - 2.4, { size: 6.4, maxW: TB.valueX[1] - TB.valueX[0] - 4, tb: true });
    });

    TB.title.forEach((b) => w.white(b, true));
    const mid = (TB.titleX[0] + TB.titleX[1]) / 2;
    const tw = TB.titleX[1] - TB.titleX[0];
    if (lines.length <= 2) {
      w.text(lines[0], 733, 536.2, { size: 7, align: 'center', maxW: 200, tb: true });
      if (lines[1]) w.text(lines[1], mid, 548.8, { size: 7, align: 'center', maxW: tw - 4, tb: true });
    } else {
      w.text(lines[0], 733, 535.4, { size: 6.4, align: 'center', maxW: 200, tb: true });
      w.text(lines[1], mid, 545, { size: 6.2, align: 'center', maxW: tw - 4, tb: true });
      w.text(lines[2], mid, 554, { size: 6.2, align: 'center', maxW: tw - 4, tb: true });
    }

    if (inp.date) {
      w.white(TB.date, true);
      w.text(fmtDate(inp.date), (TB.date[0] + TB.date[2]) / 2, TB.date[3] - 0.6, { size: 6.4, align: 'center', tb: true });
    }
    for (const k of ['drawnBy', 'checkedBy', 'approvedBy']) {
      if (!String(inp[k] || '').trim()) continue;
      const b = TB.names[k];
      w.white(b, true);
      w.text(String(inp[k]).toUpperCase(), (b[0] + b[2]) / 2, b[3] - 0.6, { size: 6.2, align: 'center', maxW: b[2] - b[0] - 2, tb: true });
    }
    w.white(TB.page, true);
    w.text(`${i + 1}/${n}`, (TB.page[0] + TB.page[2]) / 2, TB.page[3] - 0.6, { size: 6.4, align: 'center', tb: true });

    /* general arrangement: legend sizes + dimensions */
    if (sh.kind === 'ga' && sh.from === set) {
      // R1 legend boxes were measured on the glyph cores – grow them to the full cap height.
      const g = set.id && R1_IDS.has(set.id) ? 0.9 : 0;
      if (set.vesselLabel && hasVessel(inp.type) && num(inp.pv)) {
        let vb = set.vesselLabel;
        if (composed && csc !== 1) {
          const [ax0, , , ay1] = set.parts.area;
          vb = [ax0 + (vb[0] - ax0) * csc, ay1 - (ay1 - vb[1]) * csc, ax0 + (vb[2] - ax0) * csc, ay1 - (ay1 - vb[3]) * csc];
        }
        vesselText(page, fonts, vb, num(inp.pv));
      }
      const lg = Object.fromEntries(Object.entries(set.legend || {}).map(([k, [x0, y0, x1, y1]]) => [k, [x0, y0 - g, x1, y1]]));
      if (lg.sl && String(inp.suction || '').trim()) w.replace(lg.sl, `SUCTION LINE  ${fmtInch(inp.suction)}`);
      if (lg.dl && String(inp.discharge || '').trim()) w.replace(lg.dl, `DELIVERY LINE ${fmtInch(inp.discharge)}`);
      if (lg.pv && num(inp.pv)) w.replace(lg.pv, `PRESSURE VESSEL ${num(inp.pv)}LTR`);
      const dm = composed ? {} : set.dims || {}; // figures inside a rebuilt area have moved
      const put = (box, v) => box && v != null && w.replace(box, `${v}MM`, { pad: 0.6, align: 'center', size: (box[3] - box[1]) / 0.7 });
      put(dm.L, dimL);
      put(dm.W, dimW);
      put(dm.H, dimH);
      if (hasDims) {
        // "Overall dimensions" table in the free area under the legend / notes (left side of every GA sheet).
        const x0 = 24;
        const x1 = 148;
        const rowsD = [
          ['LENGTH (L)', dimL != null ? `${dimL} mm` : ''],
          ['WIDTH (W)', dimW != null ? `${dimW} mm` : ''],
          ['HEIGHT (H)', dimH != null ? `${dimH} mm` : ''],
          ['WEIGHT (approx.)', wt != null ? `${wt} kg` : ''],
        ].filter(([, v]) => v);
        const rh = 10;
        const y0 = 300;
        const y1 = y0 + rh * (rowsD.length + 1);
        w.white([x0, y0, x1, y1]);
        w.line(x0, y0, x1, y0);
        w.line(x0, y1, x1, y1);
        w.line(x0, y0, x0, y1);
        w.line(x1, y0, x1, y1);
        w.text('OVERALL DIMENSIONS', (x0 + x1) / 2, y0 + 7.2, { size: 6.4, align: 'center' });
        rowsD.forEach(([k, v], r) => {
          const top = y0 + rh * (r + 1);
          w.line(x0, top, x1, top, 0.4);
          w.text(k, x0 + 3, top + 7.2, { size: 6, bold: false });
          w.text(v, x1 - 3, top + 7.2, { size: 6.2, align: 'right' });
        });
        w.line(x0 + 72, y0 + rh, x0 + 72, y1, 0.4);
      }
    }
  }
  doc.setTitle(clean(`${lines[0]} - ${inp.projectName || 'GA drawing'}`));
  doc.setProducer('Greenland Pump Engineering Suite');
  return doc.save({ useObjectStreams: true });
}

export const gaFileName = (inp) => `GA_${String(inp.type || 'pump').replace(/-/g, '_')}_${String(inp.config || '').replace(/[^\w]+/g, '')}_${String(inp.projectName || 'drawing').trim() || 'drawing'}`;
