// Node self-test: runs every calculator, renders calc sheets and compiles a full
// submittal with sample attachments (portrait, landscape, rotated, corrupt).
import { writeFileSync, mkdirSync } from 'node:fs';
import { PDFDocument, StandardFonts, rgb, degrees, PDFName } from 'pdf-lib';
import { CALCULATORS } from '../src/lib/calcs/index.js';
import { buildCalcSheetPdf } from '../src/lib/pdf/calcSheet.js';
import { compileSubmittal } from '../src/lib/pdf/compile.js';
import { DEFAULT_INDEX } from '../src/lib/submittalDefaults.js';
import { readFileSync } from 'node:fs';
const logo = { bytes: readFileSync(new URL('../src/assets/greenland-logo.png', import.meta.url)), type: 'image/png' };

const out = process.argv[2] || 'selftest-output';
mkdirSync(out, { recursive: true });
const project = {
  projectName: 'G+12 Residential Tower – Plot 345, Al Barsha South',
  consultant: 'Sample Engineering Consultants',
  contractor: 'Sample MEP Contracting LLC',
  refNo: 'SUB-PMP-001',
  revision: '0',
  date: '2026-11-18',
  supplier: 'Greenland Equipment & Machinery Est. L.L.C',
  preparedBy: 'A. Engineer',
  subject: 'Material Submittal – Water Pumps, Booster Sets & Pressure Vessels',
};

let failures = 0;
const assert = (cond, msg) => { if (!cond) { failures++; console.error('FAIL:', msg); } else console.log('ok  ', msg); };

const duties = [];
for (const c of Object.values(CALCULATORS)) {
  const r = c.compute(c.defaults());
  assert(r.duty && r.sheet && r.kpis.length === 4, `${c.key} computes`);
  if (r.duty.kind === 'pump') assert(r.duty.headM > 0 && r.duty.flowLps > 0, `${c.key} duty point positive`);
  const bytes = await buildCalcSheetPdf(r.sheet, project, logo);
  writeFileSync(`${out}/calc-${c.key}.pdf`, bytes);
  const n = (await PDFDocument.load(bytes)).getPageCount();
  assert(n >= 1, `${c.key} calc sheet PDF (${n} pages)`);
  duties.push({ id: c.key, ...r.duty, sheet: r.sheet });
}
// basement booster duplicate
duties.push({ ...duties[0], id: 'b2', tag: 'BPS-02', category: 'booster-basement', service: 'Basement Booster Set' });

// Known-answer checks
import { hazenWilliams, velocity } from '../src/lib/hydraulics.js';
const hf = hazenWilliams(10, 102.3, 100, 120); // ≈ 1.98 m (hand calculation)
assert(Math.abs(hf - 1.979) < 0.01, `Hazen-Williams 10 L/s DN100 C120 100 m = ${hf.toFixed(3)} m`);
assert(Math.abs(velocity(10, 102.3) - 1.2166) < 0.01, 'velocity 10 L/s DN100');
const chw = CALCULATORS.chw.compute({ ...CALCULATORS.chw.defaults(), loadUnit: 'kW', load: 1000, deltaT: 6 });
assert(Math.abs(chw.duty.totalFlowLps - 1000 / (4.186 * 6)) < 1e-9, 'CHW Q = kW / (4.186 ΔT)');
const v = CALCULATORS.vessel.compute({ ...CALCULATORS.vessel.defaults(), mode: 'direct', va: 50, pmin: 3, pmax: 4.5, vessels: 1 });
assert(Math.abs(v.selection.Vt - 50 * 5.5 / 1.5) < 1e-9 && v.selection.size === 200, `Vessel Vt=${v.selection.Vt.toFixed(1)} → ${v.selection.size} L`);

// Sample attachments
async function sample(label, size, rotate = 0, pages = 2) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.HelveticaBold);
  for (let i = 0; i < pages; i++) {
    const p = d.addPage(size);
    p.drawRectangle({ x: 10, y: 10, width: size[0] - 20, height: size[1] - 20, borderColor: rgb(0.8, 0, 0), borderWidth: 3 });
    p.drawText(`${label} – page ${i + 1}`, { x: 40, y: size[1] - 60, size: 22, font: f });
    p.drawText('TOP', { x: size[0] / 2 - 20, y: size[1] - 30, size: 14, font: f });
    if (rotate) p.setRotation(degrees(rotate));
  }
  return d.save();
}
const files = {
  e1: [{ name: 'Company Profile.pdf', bytes: await sample('Company profile (A4)', [595.28, 841.89], 0, 3) }],
  e2: [{ name: 'Trade License.pdf', bytes: await sample('Trade licence (Letter landscape)', [792, 612], 0, 1) }],
  e7: [{ name: 'Booster Datasheet & Curves.pdf', bytes: await sample('Datasheet (rotated 90)', [595.28, 841.89], 90, 2) }],
  e12: [{ name: 'ISO 9001.pdf', bytes: new Uint8Array([1, 2, 3, 4]) }],
};
const entries = DEFAULT_INDEX();
// Excel-template cross-checks
import { hwPsiPer100ft, ipcDemandGpm, equivalentLength } from '../src/lib/ipc.js';
const excel = (4.52 * Math.pow(4.5 * 15.8503, 1.852)) / (Math.pow(150, 1.852) * Math.pow(2.5, 4.87)) * 100;
assert(Math.abs(hwPsiPer100ft(4.5, 150, 2.5) - excel) < 1e-9, 'Hazen-Williams psi/100ft identical to Excel template formula');
const tps = CALCULATORS.transfer.compute(CALCULATORS.transfer.defaults());
assert(Math.abs(tps.duty.totalFlowLps - 22 * 0.8 / 0.8 / 3.6) < 1e-9, 'Transfer flow = V × 80% ÷ T ÷ 3.6 (TPS sample: 22 m³/hr)');
assert(equivalentLength('Check Valve, Swing', 2.5).ft === 28 && equivalentLength('90° Elbow', 3).ft === 10, 'IPC Table E103.3(5) lookups');
assert(Math.abs(ipcDemandGpm(90, 'tank').gpm - 41) < 1e-9 && Math.abs(ipcDemandGpm(95, 'tank').gpm - 42.25) < 1e-9, 'IPC Table E103.3(3) interpolation');
const sump = CALCULATORS.sump.compute({ ...CALCULATORS.sump.defaults(), rows: [] });
assert(Math.abs(sump.fh.proposed - 5 * 1.15) < 1e-9, 'Sump: static 5 m × 1.15 FOS with no friction');
assert(tps.sheet.sections.every((sec) => sec.type !== 'steps' || sec.steps.every((st) => st.ref)), 'every calculation step has a reference');
import { EXAMPLE_SCHEDULE } from '../src/lib/pdf/schedulePdf.js';
const schedule = { title: 'PUMP SCHEDULE', subtitle: 'FRANKLIN ELECTRIC PUMPS — WATER SUPPLY', rows: EXAMPLE_SCHEDULE() };
import { newLiterature, fillText } from '../src/lib/literature.js';
import { buildLiteraturePdf } from '../src/lib/pdf/literaturePdf.js';
const lits = ['transfer', 'booster-vfd', 'booster-fixed', 'circulation', 'sump'].map((t) => newLiterature(t, { model: 'TEST-MODEL', reqFlow: '1', reqHead: '20', propFlow: '1.1', propHead: '22' }));
assert(fillText(lits[0].logic.split('\n')[0], lits[0]).includes('2 Nos. of Franklin Electric TEST-MODEL Horizontal Multistage pump') && fillText('{configText}', lits[1]) === '1 Duty + 1 Standby + 1 Assist', 'literature placeholders filled');
for (const l of lits) {
  const r = await buildLiteraturePdf(l, project, { logo, attachments: [{ name: 'Datasheet.pdf', bytes: await sample('Datasheet', [595.28, 841.89], 0, 1) }] });
  writeFileSync(`${out}/literature-${l.template}.pdf`, r.bytes);
  assert((await PDFDocument.load(r.bytes)).getPageCount() >= 2, `literature PDF ${l.template} (+ datasheet)`);
}
files[`lit-${lits[1].id}-datasheet`] = [{ name: 'Booster datasheet.pdf', bytes: await sample('Booster datasheet', [595.28, 841.89], 0, 2) }];
files[`lit-${lits[1].id}-drawing`] = [{ name: 'Skid layout.pdf', bytes: await sample('Skid layout', [841.89, 595.28], 0, 1) }];
const res = await compileSubmittal({ project, entries, duties, files, logo, schedule, literature: lits }, () => {});
const boosterSec = res.toc.find((t) => t.title.includes('– BOOSTER PUMP SET') && !t.title.includes('BASEMENT'));
assert(boosterSec.items[0].label.startsWith('Technical Literature') && boosterSec.items.some((i) => i.label.startsWith('Pump Datasheet')) && boosterSec.items.at(-2).label.startsWith('Drawing'), 'booster section order: literature → datasheet → calc → drawing');
writeFileSync(`${out}/submittal.pdf`, res.bytes);
assert(res.pageCount > 20, `compiled submittal: ${res.pageCount} pages`);
assert(res.toc.length === 14, 'TOC has 14 sections');
assert(res.warnings.some((w) => w.includes('ISO 9001')), 'corrupt file reported');
const reread = await PDFDocument.load(res.bytes);
const sizes = reread.getPages().map((p) => p.getSize());
const isA4 = (s) => { const [a, b] = [s.width, s.height].sort((x, y) => x - y); return Math.abs(a - 595.28) < 0.5 && Math.abs(b - 841.89) < 0.5; };
assert(sizes.every(isA4), 'every page is A4 (portrait or landscape)');
for (const s of res.toc) console.log(`  ${String(s.number).padStart(2, '0')} ${s.title.padEnd(62)} p.${s.page}  ${s.items.map((i) => i.label + '@' + i.page).join(', ')}`);
console.log('warnings:', res.warnings);
// Engineering tools – reference values
import { TOOLS, dwLoss } from '../src/lib/tools.js';
import { convert } from '../src/lib/units.js';
assert(Math.abs(convert(10, 'L/s', 'US gpm', 'flow') - 158.503) < 0.01 && Math.abs(convert(1, 'bar', 'psi', 'pressure') - 14.5038) < 1e-3 && Math.abs(convert(100, '°C', '°F', 'temperature') - 212) < 1e-9, 'unit conversions (L/s→gpm, bar→psi, °C→°F)');
assert(Math.abs(dwLoss(0.01, 0.1023, 100, 0.045e-3, 20).f - 0.0196) < 0.0005, 'Darcy-Weisbach friction factor (Swamee-Jain) vs Moody chart');
assert(TOOLS.sizer.compute(TOOLS.sizer.defaults()).rec.size === 4, 'pipe sizer: 10 L/s GI ≤2.4 m/s & ≤4 m/100 m → 4"');
assert(TOOLS.power.compute(TOOLS.power.defaults()).sheet.sections.length >= 2, 'tools build A4 sheets');
for (const t of Object.values(TOOLS)) {
  const b = await buildCalcSheetPdf(t.compute(t.defaults()).sheet, project, logo);
  assert((await PDFDocument.load(b)).getPageCount() >= 1, `tool sheet PDF: ${t.key}`);
}

// Quote → submittal generator (synthetic quote, no customer data)
import { generateFromQuote, DEFAULT_LIBRARY, warrantySheet, matchModel } from '../src/lib/quote/generate.js';
import { guessTemplate } from '../src/lib/quote/parse.js';
{
  assert(guessTemplate('SUMP PUMP SET', 'Sewage Pump', false) === 'sump' && guessTemplate('BOOSTER PUMP SET WITH INBUILD VFD', '', true) === 'booster-vfd' && guessTemplate('Hot water recirculation pump set', 'INLINE', false) === 'circulation', 'quote item → literature template');
  const lib = DEFAULT_LIBRARY();
  lib.models = [{ id: 'mA', model: '10VR0300NF1B-D5EB' }];
  assert(matchModel(lib.models, '10vr0300nf1b-d5eb')?.id === 'mA', 'library model matching (case-insensitive)');
  const q = { header: { quoteNo: 'Q-TEST', customer: 'Test Contracting LLC', warranty: '24 MONTHS FROM DATE OF T&C' }, items: [
    { title: 'TRANSFER PUMP WITH INBUILD VFD', make: 'FRANKLIN ELECTRIC', model: '10VR0300NF1B-D5EB', kw: 1.1, rpm: 2900, phase: 3, type: 'Vertical Multi stage', arrangement: '1D+1S', flowLps: 1.94, headM: 24, housing: 'SS 316', impeller: 'SS 316', electrical: ['IP66 enclosure'], mechanical: ['Isolation valves.'], vessel: '', header: '1.5"x1.5"', vfd: true, template: 'transfer', qty: 2, include: true },
    { title: 'SUMP PUMP SET', make: 'FRANKLIN ELECTRIC', model: '50FWC-M-52-1,6M', kw: 1.6, phase: 3, type: 'Sewage Pump', arrangement: '1D+1S', flowLps: 2, headM: 15, electrical: [], mechanical: [], template: 'sump', qty: 1, include: true },
  ] };
  const gen = generateFromQuote(q, { projectName: 'Test Project', contractor: 'Test Contracting LLC', material: 'WATER SUPPLY PUMPS', brand: 'FRANKLIN ELECTRIC PUMPS' }, lib);
  assert(gen.entries.length === 13 && gen.entries.filter((e) => e.kind === 'technical').length === 2 && gen.entries.at(-1).kind === 'warranty', 'generated index: library docs + 1 literature section per item + warranty');
  assert(gen.schedule.rows[0].qty === '2' && gen.schedule.rows[0].starter === 'VFD' && gen.literature[0].libModel === 'mA', 'schedule row & datasheet link from quote');
  const wb = await buildCalcSheetPdf(warrantySheet({ projectName: 'Test' }, gen.warranty, lib.settings), project, logo);
  assert((await PDFDocument.load(wb)).getPageCount() >= 1 && gen.warranty.period.includes('24 MONTHS'), 'warranty certificate from quote clause');
}

// Consultant comment reply package
import { newReply, newComment, newAnnexure, annexureSlot, prevSlot, replySheet } from '../src/lib/replies.js';
import { buildReplyPdf } from '../src/lib/pdf/replyPdf.js';
{
  const a1 = newAnnexure({ desc: 'Revised drawings' });
  const rep = newReply({ marNo: 'MAR-001', rev: '02', annexures: [a1], comments: [newComment({ comment: 'Revise enclosure', reply: 'Revised', status: 'comply', annexure: a1.id }), newComment({ comment: 'Origin', reply: 'Deviation requested', status: 'deviation' })] });
  const sh = replySheet(rep, project);
  const tbl = sh.sections.find((x) => x.title.startsWith('2.'));
  assert(tbl.columns.length === 4 && tbl.rows[0].c[3] === 'COMPLY\nRefer Annexure 01' && tbl.rows[1].tone.color === 'red', 'reply table: 4 columns, status + annexure reference');
  const rf = { [annexureSlot(rep, a1)]: [{ name: 'dwg.pdf', bytes: await sample('Drawing', [841.89, 595.28], 0, 2), pages: 2 }], [prevSlot(rep)]: [{ name: 'prev.pdf', bytes: await sample('Previous', [595.28, 841.89], 0, 3), pages: 3 }] };
  const rp = await buildReplyPdf(rep, project, { logo, files: rf });
  writeFileSync(`${out}/comment-reply.pdf`, rp.bytes);
  assert(rp.pageCount === 1 + 1 + 2 + 1 + 3, `reply package: sheet + annexure divider + 2 + previous divider + 3 = ${rp.pageCount} pages`);
}

// Specification → Technical Compliance Statement (synthetic spec text)
import { parseSpec, statusFromNote } from '../src/lib/compliance/spec.js';
import { buildCompliancePdf } from '../src/lib/compliance/compliancePdf.js';
{
  const L = (text, note = '') => ({ text, x: 72, note });
  const foot = (n) => [L('PROJECT X SPECIFICATIONS'), L(`Page ${n} of 3`)];
  const pages = [
    [L('SECTION 22 11 23 - DOMESTIC WATER PUMPS'), L('PART 1 GENERAL'), L('1.1 SUMMARY'), L('A. Section includes booster pumps', 'Noted.'), L('B. Related sections include piping.'), L('1.2 SUBMITTALS'), L('A. Product data for each pump type.', 'Complied'), ...foot(1)],
    [L('PART 2 PRODUCTS'), L('2.1 BOOSTER PUMPS'), L('A. Vertical multistage pumps with stainless steel'), L('impellers and mechanical seals.', 'Deviation'), L('2.1.1 Motors shall be IE3 efficiency.'), ...foot(2)],
    [L('PART 3 EXECUTION'), L('3.1 INSTALLATION'), L('A. Install per manufacturer instructions.'), L('END OF SECTION'), L('A. ignored'), ...foot(3)],
  ];
  const sp = parseSpec(pages);
  const cl = sp.rows.filter((r) => r.type === 'clause');
  assert(sp.rows.filter((r) => r.type === 'part').length === 3, 'spec: 3 PART bars');
  assert(cl.map((r) => r.clause).join(',') === '1.1 A,1.1 B,1.2 A,2.1 A,2.1.1,3.1 A', `spec: one row per numbered/lettered clause (${cl.map((r) => r.clause).join(',')})`);
  assert(cl[3].text.includes('impellers and mechanical seals') && statusFromNote(cl[3].note) === 'deviation', 'spec: continuation lines joined, margin note → deviation');
  assert(!sp.rows.some((r) => /Page \d|SPECIFICATIONS/.test(r.text)), 'spec: repeated header/footer removed');
  cl.forEach((r) => (r.status = statusFromNote(r.note) || 'complied', r.remarks = 'Complied.'));
  const cb = await buildCompliancePdf({ ...sp, specNo: '221123', specName: 'DOMESTIC WATER PUMPS', brandOffered: 'Franklin Electric Pumps', supplier: 'Greenland', keyItems: null, signFor: 'For: GREENLAND', signName: 'Test', signLines: '' }, project, { logo });
  writeFileSync(`${out}/compliance.pdf`, cb);
  assert((await PDFDocument.load(cb)).getPageCount() >= 1, 'compliance statement PDF builds');
  const ents = [{ id: 'c1', title: 'TECHNICAL COMPLIANCE STATEMENT', kind: 'compliance' }];
  const res2 = await compileSubmittal({ project, entries: ents, duties: [], files: {}, logo, compliance: { ...sp, specNo: '221123' } });
  assert(res2.pageCount >= 2, `compliance statement inserted into submittal (${res2.pageCount} pages)`);
}

// Final submittal compression (lossless part; image re-encoding needs a browser canvas)
import { compressPdf } from '../src/lib/pdf/compress.js';
{
  const src = await PDFDocument.create();
  const f = await src.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) src.addPage().drawText('Page ' + i, { x: 50, y: 700, font: f });
  const one = await src.save();
  const big = await PDFDocument.create();
  for (let k = 0; k < 4; k++) {
    const d = await PDFDocument.load(one);
    const meta = d.context.stream('<x:xmpmeta>' + 'x'.repeat(40000) + '</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' });
    const ref = d.context.register(meta);
    d.getPages().forEach((p) => p.node.set(PDFName.of('Metadata'), ref));
    for (const p of await big.copyPages(d, d.getPageIndices())) big.addPage(p);
  }
  const raw = await big.save({ useObjectStreams: false });
  const small = await compressPdf(raw, 'standard');
  const back = await PDFDocument.load(small);
  assert(back.getPageCount() === 12 && small.length < raw.length * 0.3, `compression removes copied metadata (${raw.length} -> ${small.length} bytes, 12 pages kept)`);
  assert((await compressPdf(raw, 'off')) === raw, 'compression off returns the original');
}

// Drawing → calculation: synthetic double-line plan (riser 50 mm → tee → two 32 mm branches → WC / basin)
import { buildNetwork, analyse, autoSource, routeRows } from '../src/lib/drawing/network.js';
import { buildingResult, calcPatch, levelsWithHeight, defaultDrawing } from '../src/lib/drawing/building.js';
{
  const L = (ax, ay, bx, by) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, layer: 'P-PIPE', color: 5, owner: null });
  const dbl = (ax, ay, bx, by, od) => {
    const len = Math.hypot(bx - ax, by - ay), nx = (-(by - ay) / len) * od / 2, ny = ((bx - ax) / len) * od / 2;
    return [L(ax + nx, ay + ny, bx + nx, by + ny), L(ax - nx, ay - ny, bx - nx, by - ny)];
  };
  const lines = [
    ...dbl(0, 0, 6000, 0, 50), // main from the riser
    ...dbl(6000, 25, 6000, 4000, 32), // branch up (tee at 6000,0)
    ...dbl(6025, 0, 12000, 0, 32), // run on after the tee
  ];
  const blk = (label, x, y, w = 200) => ({ id: label.length + x, name: label, label, layer: 'P-SANR-FIXT', minx: x - w / 2, maxx: x + w / 2, miny: y - w / 2, maxy: y + w / 2, x, y, parent: null });
  const flat = { lines, texts: [], blocks: [blk('WC VALVE', 6000, 4150), blk('Wash Basin Angle Valve', 12150, 0)], unitToMm: 1, bbox: {} };
  const net = buildNetwork(flat, { include: (l) => /PIPE/.test(l.layer) });
  const ods = [...new Set(net.edges.map((e) => e.od))].sort();
  assert(net.fixtures.length === 2 && ods.join(',') === '32,50', `drawing: double lines → centre-lines with OD from the gap (${ods}), 2 fixtures`);
  const src = autoSource(net);
  assert(Math.abs(net.nodes[src].x) < 100, 'drawing: supply found at the 50 mm end (sizes step down from it)');
  const res = analyse(net, src, { pn: 'PN20' });
  assert(res.reached.length === 2 && res.totalWsfu === 3.5, `drawing: both fixtures reached, ${res.totalWsfu} WSFU`);
  const rows = routeRows(res.critical.items, 'PN20');
  const pipeM = rows.filter((r) => r.item === 'Straight Pipe').reduce((s2, r) => s2 + r.length, 0);
  assert(Math.abs(pipeM - (res.critical.target === res.critical.eids.length ? 0 : res.critical.lengthM)) < 0.01 && pipeM > 9.5 && pipeM < 12.5, `drawing: critical route length ${pipeM.toFixed(2)} m`);
  assert(rows.some((r) => /Tee/.test(r.item)), 'drawing: tee counted on the route');
  const d = { ...defaultDrawing(), levels: levelsWithHeight(['GROUND FLOOR', '1st FLOOR', '2nd FLOOR', 'ROOF'], 4), pumpLevel: 'GROUND FLOOR', plans: [{ id: 'a', name: 'Typical', levels: ['1st FLOOR', '2nd FLOOR'], summary: { fixtures: { 'Water Closet – Private / Flush Tank': 1, 'Wash Basin / Lavatory': 1 }, frictionM: res.critical.frictionM, lengthM: res.critical.lengthM, rows } }] };
  const b2 = buildingResult(d, { duty: 1 });
  assert(b2.totalWsfu === 7 && b2.crit.level === '2nd FLOOR' && Math.abs(b2.crit.stat - 9) < 1e-9, `building: fixtures × floors = ${b2.totalWsfu} WSFU, critical ${b2.crit.level}, static ${b2.crit.stat} m`);
  const patch = calcPatch(d, b2);
  assert(patch.rows[0].item === 'Straight Pipe' && patch.rows[0].length === 8 + 10 && patch.staticHeight === 9 && patch.fixtures.length === 2, 'building: calculator rows (riser + route), static and fixtures prepared');
}

// PDF drawings: scale from the sheet, level order by name
import { scaleFromTexts } from '../src/lib/drawing/readPdf.js';
import { levelsFromTexts } from '../src/lib/drawing/readDwg.js';
{
  assert(scaleFromTexts([{ text: '1 : 100' }, { text: '1 : 100' }, { text: '1:50' }]) === 100, 'pdf drawing: scale 1:100 read from the sheet');
  const lv = levelsFromTexts(['ROOF', '2nd FLOOR', 'GROUND FLOOR', 'BASEMENT FLOOR', 'PODIUM-1', '1st FLOOR'].map((t, i) => ({ text: t, x: 0, y: i })));
  assert(lv.join('|') === 'BASEMENT FLOOR|GROUND FLOOR|PODIUM-1|1st FLOOR|2nd FLOOR|ROOF', `levels ordered by name, not drawing position (${lv.join(', ')})`);
}

// Sheets with several plans: split by floor titles; symbol dictionary
import { findViews, DEFAULT_SYMBOLS, classifyBlock } from '../src/lib/drawing/network.js';
{
  const L = (ax, ay, bx, by) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, layer: 'WS BCCWS', color: 3, owner: null });
  const plan = (dx) => [L(dx, 0, dx + 6000, 0), L(dx + 6000, 0, dx + 6000, 3000), L(dx + 3000, 0, dx + 3000, 2500)];
  const blk = (name, x, y) => ({ id: x + y, name, label: name, layer: 'CWS', minx: x - 100, maxx: x + 100, miny: y - 100, maxy: y + 100, x, y, parent: null });
  const flat = {
    lines: [...plan(0), ...plan(20000)],
    texts: [{ text: 'GROUND FLOOR', x: 3000, y: -3000, h: 300, layer: 'TITLE-TEXT' }, { text: 'FIRST FLOOR', x: 23000, y: -3000, h: 300, layer: 'TITLE-TEXT' }, { text: 'Ø32 BCWS', x: 1500, y: 150, h: 100, layer: 'T' }],
    blocks: [blk('wbb11', 6000, 3100), blk('BIB TAP', 3000, 2600), blk('wbb11', 26000, 3100)],
    unitToMm: 1,
  };
  const net = buildNetwork(flat, { include: () => true, symbols: DEFAULT_SYMBOLS });
  const views = findViews(flat, net);
  assert(views.length === 2 && views.map((v) => v.title).sort().join('|') === 'FIRST FLOOR|GROUND FLOOR', `sheet split into floor views (${views.map((v) => v.title)})`);
  assert(net.fixtures.length === 3 && classifyBlock({ name: 'WER' }, DEFAULT_SYMBOLS).kind === 'Gate Valve', 'learned symbols: wbb11 / BIB TAP fixtures, WER gate valve');
  assert(net.edges.some((e) => e.od === 32 && e.odFromLabel), 'single-line pipe sized from its label');
  const net2 = buildNetwork(flat, { include: () => true, symbols: DEFAULT_SYMBOLS, sizeBasis: 'dn' });
  assert(net2.edges.some((e) => e.od === 40 && e.odFromLabel), 'nominal-bore labels: Ø32 (DN) → Ø40 PPR');
}

// Transfer / sump: tank and pit notes on drawings
import { findTanks } from '../src/lib/drawing/network.js';
{
  const tanks = findTanks({ texts: [{ text: 'GRP DOMESTIC WATER TANK CAPACITY = 30m³ SIZE =7.0x3.0x2.0m H' }, { text: 'R.C.C U.G.WATER TANK # 01&02 (270m)' }, { text: 'SUMP PIT 1.5 x 1.5 x 1.2 m' }, { text: '560 LTR STORAGE TANK WITH BACK UP ELECTRICAL ELEMENT' }] });
  const up = tanks.find((x) => x.where === 'upper');
  const pit = tanks.find((x) => x.kind === 'pit');
  assert(tanks.length === 3 && up.volume === 30 && tanks.find((x) => x.where === 'lower').volume === 270 && pit.dims.join('x') === '1.5x1.5x1.2', `tank / pit notes read (${tanks.map((x) => `${x.kind}:${x.volume}`).join(', ')}) – water heaters ignored`);
}

// Order processing: costing, margin & compiled order file
import { newOrder, costSummary, costRow, orderEntries } from '../src/lib/orders.js';
{
  const o = newOrder({ projectName: 'Synthetic Tower' });
  o.orderNo = 'SO-1';
  o.costing = [{ id: 'a', name: '20FMH3B', qty: 3, pump: 10000, vfd: 5000, vesselSize: '', vessel: 0 }, { id: 'b', name: 'PV 200 L', qty: 1, pump: 0, vfd: 0, vesselSize: '200 L', vessel: 1750 }];
  o.common = { panel: 20000, assembly: 6000, quoted: 100000 };
  const t = costSummary(o);
  assert(costRow(o.costing[0]).total === 45000 && t.pump === 30000 && t.vfd === 15000 && t.vessel === 1750 && t.net === 72750 && t.margin === 27250 && Math.abs(t.markup - 37.457) < 0.01, `costing: per pump × qty + panel + assembly → net ${t.net}, margin ${t.margin}, ${t.markup.toFixed(1)} % on cost`);
  const ti = costSummary({ ...o, common: { ...o.common, install: true, installCost: 8000, installNote: 'T&C' } });
  const tOff = costSummary({ ...o, common: { ...o.common, install: false, installCost: 8000 } });
  assert(ti.install === 8000 && ti.net === 80750 && ti.margin === 19250 && tOff.net === 72750 && tOff.install === 0, `costing: optional installation added to net only when on (${ti.net} / ${tOff.net})`);
  const files = { [`ord-${o.id}-quote`]: [{ name: 'q.pdf', bytes: await sample('Quote', [595.28, 841.89], 0, 2), pages: 2 }] };
  const res = await compileSubmittal({ project: { projectName: 'Synthetic Tower', refNo: 'SO-1' }, entries: orderEntries(o), files, logo, cover: { title: 'ORDER PROCESSING FILE', internal: true } });
  writeFileSync(`${out}/order-file.pdf`, res.bytes);
  assert(res.pageCount >= 12, `order file compiled with cover, index, 6 sections (${res.pageCount} pages)`);
}

// Pump datasheet reader (synthetic Spaix-style layout: labels and values on the same row)
import { readDatasheet, modelFromFileName } from '../src/lib/datasheet.js';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
{
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const pg = d.addPage([595, 842]);
  const put = (s2, x, y) => pg.drawText(s2, { x, y, size: 7, font: f });
  put('Technical data', 267, 798); put('TESTVR04A2-X', 251, 782);
  put('Make', 71, 566); put('FELE', 198, 566);
  put('Pump type', 71, 555); put('TESTVR04A2-X', 198, 555);
  put('Rated flow', 319, 680); put('l/s', 508, 680); put('9.5', 522, 680);
  put('Nominal head', 319, 668); put('m', 510, 668); put('57.5', 522, 668);
  put('MOTOR', 71, 125); put('LAFERT T52C075', 70, 112);
  put('Rated power', 70, 101); put('7.5', 162, 101); put('kW', 201, 101);
  put('Electric voltage', 70, 90); put('3~', 162, 90); put('400', 176, 90); put('Electric current', 216, 90); put('14.4', 291, 90); put('A', 307, 90);
  const r = await readDatasheet(await d.save(), pdfjsLegacy, 'x.pdf');
  assert(r.model === 'TESTVR04A2-X' && r.motorKw === 7.5 && r.current === 14.4 && r.flow === 9.5 && r.motorMake.startsWith('LAFERT') && !r.missing.length, `datasheet read: ${r.model}, ${r.motorKw} kW, ${r.current} A, ${r.flow} l/s`);
  assert(modelFromFileName('40FWS-V-52-037M-G.pdf') === '40FWS-V-52-037M-G' && modelFromFileName('6_LPS_AT_3_BAR.pdf') === '', 'model from file name (duty-style names ignored)');
}


// Quotation reader – Sales quotation format (S.No | Pump Model | Control Panel Includes | Fittings …), synthetic
import { parseQuote as readQuote } from '../src/lib/quote/parse.js';
{
  const it = (str, x, y, page = 1) => ({ page, str, x, y, w: str.length * 3.6, h: 8, pw: 612 });
  const p1 = [
    it('BILL TO:', 20, 112), it('Test Contractor LLC', 20, 125), it('SALES QUOTATION', 407, 125),
    it('Quotation No.', 300, 161), it('GL-TEST-001', 454, 161), it('Date', 300, 171), it('01/01/2026', 455, 171),
    it('Email', 300, 181), it('sales@example.com', 455, 181), it('SYNTHETIC TOWER', 454, 202), it('Project', 300, 205),
    it('S.No', 22, 241), it('Pump Model', 77, 241), it('Control Panel Includes', 194, 241), it('Fittings and Acessories', 343, 241), it('Unit Price', 472, 241), it('Qty', 526, 241), it('Total Price', 551, 241),
    it('Make :Franklin electric', 39, 267), it('BOOSTER PUMP SET', 39, 275), it('Type : Horizontal Multi Stage', 39, 284), it('IP 55 enclosure', 155, 284),
    it('• SS 304 2x1.5 suction and discharge manifold', 300, 288), it('10TEST-53 E1 IE3,3 KW, 2900 rpm, 3', 39, 293), it('VFD, PLC', 155, 293),
    it('Phase', 39, 301), it('• 100 Liter pressure Vessel, pressure Switch.', 300, 301), it('1', 27, 306), it('9,000.00', 472, 306), it('2', 530, 306), it('18,000.00', 552, 306),
    it('Arrangement : 1D+1S', 39, 310), it('Flow :6 L/S', 39, 319), it('Head : 31 Mtr', 39, 327), it('Pump Housing : Stainless Steel 304,', 39, 336), it('Impeller : Stainless Steel 304', 39, 345),
    it('Notes', 20, 581), it('TOTAL AED', 513, 581), it('5', 33, 671), it('Warranty:', 39, 671), it('2 years from date of supply', 155, 671), it('Authorized By', 39, 720), it('Test Engineer', 39, 730),
  ];
  const q = readQuote([p1]);
  const a = q.items[0] || {};
  assert(
    q.header.quoteNo === 'GL-TEST-001' && q.header.project === 'SYNTHETIC TOWER' && q.header.customer === 'Test Contractor LLC' && q.header.warranty === '2 years from date of supply' &&
      q.items.length === 1 && a.model === '10TEST-53 E1 IE3' && a.kw === 3 && a.flowLps === 6 && a.headM === 31 && a.arrangement === '1D+1S' && a.qty === 2 && a.vfd && a.vessel === '100' && a.header === '2"x1.5"' && a.template === 'booster-vfd',
    `sales-format quotation read: ${a.model}, ${a.kw} kW, ${a.flowLps} L/s @ ${a.headM} m, qty ${a.qty}, ${a.template}`,
  );
}

// Pump selector – synthetic catalogue: selection, ranking, duty values, 3-page datasheet
import { selectPumps, interp, operatingPoint } from '../src/lib/selector/select.js';
import { buildDatasheetPdf } from '../src/lib/selector/datasheetPdf.js';
{
  const mk = (name, kw, h0, range) => ({
    id: name, name, phase: 3, kw, range, current: kw * 2, rpm: 2900, motorEff: 85,
    pts: [0, 2, 4, 6, 8, 10].map((q) => [q, h0 - 0.25 * q * q]),
    eff: [[1, 20], [3, 45], [5, 58], [7, 62], [9, 55]], power: [], npsh: [[1, 1], [5, 1.5], [9, 3]],
    dims: { DNA: 40, DNM: 32, L: 500 }, materials: [{ ref: '1', part: 'Impeller', material: 'AISI 304' }], dimsPage: 3,
  });
  const cat = { id: 'c1', series: 'TST', type: 'SYNTHETIC MULTISTAGE PUMPS', freq: 50, models: [mk('TST 5/4', 1.1, 40, [2, 9]), mk('TST 5/6', 1.5, 60, [2, 9]), mk('TST 5/3', 0.75, 30, [2, 9])] };
  const r = selectPumps([cat], { flow: 6, head: 25, phase: 3 });
  assert(r.length === 2 && r[0].model.name === 'TST 5/4' && Math.abs(r[0].hq - 31) < 1e-6, `selector ranks smallest motor meeting the duty first (${r.map((x) => x.model.name).join(', ')})`);
  assert(!selectPumps([cat], { flow: 9.5, head: 10 }).length, 'selector respects the application range');
  const op = operatingPoint(cat.models[0], 6, 25);
  assert(op.q > 6 && Math.abs(op.h - 25 * (op.q / 6) ** 2) < 0.01 && Math.abs(interp(cat.models[0].pts, op.q) - op.h) < 0.05, `operating point on pump & system curve (${op.q.toFixed(2)} m³/h)`);
  assert(r[0].eff > 50 && r[0].p2 > 0 && r[0].npsh > 1, `duty values from curves (eta ${r[0].eff.toFixed(1)} %, P2 ${r[0].p2.toFixed(2)} kW)`);
  const ds = await buildDatasheetPdf({ sel: r[0], duty: { flow: 6, head: 25 }, cat, customer: { company: 'Test Co' }, project: 'Synthetic', ref: 'T-1' });
  const dd = await PDFDocument.load(ds);
  assert(dd.getPageCount() === 3 && dd.getPage(2).getWidth() > dd.getPage(2).getHeight(), 'datasheet: 3 pages, dimensions page landscape');
  writeFileSync(`${out}/selector-datasheet.pdf`, ds);
}

// GA drawings – library pick, title lines and re-titled drawing set
import { DRAWING_SETS, pickSet, titleLines, buildGaDrawing, defaultGaInputs, configWords, PUMP_TYPES, canCompose, pumpCount, unitBands, planSheets, panelKind } from '../src/lib/gaDrawings.js';
import { existsSync } from 'node:fs';
{
  const inp = { ...defaultGaInputs(), type: 'booster-vfd', config: '1D+1S', kw: '4', phase: '3', suction: '2', discharge: '2', pv: '60', pumpName: 'TEST 10-4', L: '1300', W: '900', H: '1500', projectName: 'Synthetic' };
  const p = pickSet(inp);
  assert(p.set.id === 'bstv-4-3p-60' && p.exact, `GA: exact VFD booster set picked (${p.set.id})`);
  const p2 = pickSet({ ...inp, type: 'transfer-vfd', config: '2D+1S', kw: '30', suction: '4', discharge: '4' });
  assert(p2.set.id === 'trfv-30-3p-2d1s-4x4-316' && p2.exact, `GA: 2D+1S transfer with VFD set picked (${p2.set.id})`);
  const p3 = pickSet({ ...inp, type: 'circulation', config: '2D+1S' });
  assert(p3.set.type === 'circulation' && !p3.exact && p3.notes.length, `GA: no exact set -> closest with a warning (${p3.set.id}: ${p3.notes.join(', ')})`);
  assert(configWords('1D+1A+1S') === '1DUTY+1ASSIST+1STANDBY', 'GA: configuration words');
  const t = titleLines({ ...inp, config: '2D+1S' });
  assert(t[0] === 'BOOSTER PUMPSET(2DUTY+1STANDBY) WITH VFD' && t[2] === '2"X2" SS MANIFOLDS WITH 60 LTR P.V', `GA: title lines (${t.join(' | ')})`);
  assert(DRAWING_SETS.every((s) => existsSync(new URL(`../public/${s.file}`, import.meta.url))), 'GA: every library set file is bundled');
  const bytes = await buildGaDrawing(readFileSync(new URL(`../public/${p.set.file}`, import.meta.url)), p.set, inp);
  const d = await PDFDocument.load(bytes);
  assert(d.getPageCount() === p.set.pages.length && d.getPage(0).getWidth() > d.getPage(0).getHeight(), `GA: drawing set has ${d.getPageCount()} landscape pages`);
  writeFileSync(`${out}/ga-drawing.pdf`, bytes);

  // pump type + drawings built from library parts
  assert(DRAWING_SETS.every((s) => PUMP_TYPES[s.pumpType]), 'GA: every library set has a pump type');
  const pv = pickSet({ ...inp, type: 'transfer-vfd', pumpType: 'vertical-ms', config: '3D+1S', kw: '30', suction: '4', discharge: '4' });
  assert(pv.set.id === 'trfv-30-3p-2d1s-4x4-316' && pv.exact && canCompose(pv.set), `GA: 3D+1S vertical transfer built from the 2D+1S set (${pv.set.id})`);
  const ph = pickSet({ ...inp, type: 'booster-ivfd', pumpType: 'vertical-ms', config: '1D+1A+1S', kw: '1.5', suction: '2', discharge: '2' });
  assert(ph.set.pumpType === 'vertical-ms', `GA: pump type preferred over the panel variant (${ph.set.id})`);
  const pc = pickSet({ ...inp, type: 'circulation', pumpType: 'vertical-ms', config: '1D+1S' });
  assert(pc.set.type === 'circulation' && pc.notes.some((n) => /horizontal multistage/.test(n)), `GA: pump type mismatch is flagged (${pc.notes.join(', ')})`);
  for (const [cfg, n] of [['3D+1S', 4], ['1D+1S', 2]]) {
    const b2 = await buildGaDrawing(readFileSync(new URL(`../public/${pv.set.file}`, import.meta.url)), pv.set, { ...inp, type: 'transfer-vfd', config: cfg });
    const d2 = await PDFDocument.load(b2);
    assert(d2.getPageCount() === pv.set.pages.length && pumpCount(cfg) === n, `GA: ${cfg} drawing composed from parts (${d2.getPageCount()} pages)`);
    if (cfg === '3D+1S') writeFileSync(`${out}/ga-drawing-composed.pdf`, b2);
  }
  assert(unitBands({ area: [0, 0, 10, 10], unit: [2, 5] })[0].join() === '2,0,5,10', 'GA: legacy single pump window -> one band');
  // sheets assembled per input: GA by pump type / arrangement, panel sheets by panel kind
  const pl = planSheets({ ...inp, type: 'booster-vfd', pumpType: 'horizontal-ms', config: '2D+1S', kw: '3', pv: '500' });
  assert(pl.ga.set.pumpType === 'horizontal-ms' && pl.ga.exact && panelKind(pl.panel.set.type) === 'vfd', `GA: horizontal GA (${pl.ga.set.id}) + VFD panel sheets (${pl.panel.set.id})`);
  const pb = await buildGaDrawing(readFileSync(new URL(`../public/${pl.ga.set.file}`, import.meta.url)), pl.ga.set, { ...inp, type: 'booster-vfd', config: '2D+1S', pv: '500' }, { set: pl.panel.set, bytes: readFileSync(new URL(`../public/${pl.panel.set.file}`, import.meta.url)) });
  const pd = await PDFDocument.load(pb);
  const wantPages = 1 + pl.panel.set.pages.filter((k) => k !== 'ga').length;
  assert(pd.getPageCount() === wantPages, `GA: assembled set has ${pd.getPageCount()} sheets (GA + ${wantPages - 1} panel sheets)`);
  writeFileSync(`${out}/ga-drawing-assembled.pdf`, pb);
  const ps = planSheets({ ...inp, type: 'booster', pumpType: 'horizontal-ms', config: '1D+1S', kw: '0.75', phase: '1', pv: '24' });
  assert(ps.ga.set.pv <= 35 && ps.panel.set.id === ps.ga.set.id, `GA: small vessel -> header-mounted vessel drawing, own panel sheets (${ps.ga.set.id})`);
}

// Drawing Study – extraction on the OCR fixtures of the bundled sample drawings (scripts/study-samples.mjs --fixtures)
import { extractStudy, parseTitle, parseConfig } from '../src/lib/study/extract.js';
import { validateStudy, collectIssues, VERIFY } from '../src/lib/study/schema.js';
import { buildSheet, sheetToSvg, sheetToPdf } from '../src/lib/study/sheet.js';
import { placeLabels } from '../src/lib/study/schematic.js';
import { TYPES } from '../src/lib/gaDrawings.js';
{
  const t = parseTitle('TITLE: BOOSTER PUMPSET(1DUTY+1STAND BY)\n3KW, 3PH,380/415V,50Hz,2"X1.5" SS MANIFOLDS WITH 200LPV');
  assert(t.application === 'BOOSTER' && t.config === '1D+1S' && t.kw === 3 && t.phase === 3 && t.suction === 2 && t.discharge === 1.5 && t.material === 'SS' && t.vesselL === 200, 'Study: title parsed');
  assert(parseConfig('1DUTY+1ASSIST+1STANDBY').config === '1D+1A+1S' && parseConfig('1DUTY+1STANDBY/ASSIST').config === '1D+1S/A', 'Study: configuration words → code');
  let wrong = 0;
  let flagged = 0;
  mkdirSync(`${out}/study`, { recursive: true });
  for (const set of DRAWING_SETS) {
    const fx = JSON.parse(readFileSync(new URL(`./fixtures/study/${set.id}.json`, import.meta.url)));
    const doc = extractStudy(fx.pages, { name: set.file, kind: 'pdf' });
    const ps = doc.pumpset;
    const fam = TYPES[set.type].family;
    const expect = { config: set.config, kw: set.kw, suction: set.suction, discharge: set.discharge, phase: set.phase, ...(fam === 'booster' ? { vesselL: set.pv } : {}) };
    for (const [k, want] of Object.entries(expect)) {
      if (ps[k].value == null) {
        if (!ps[k].verify) wrong++;
        else flagged++;
      } else if (String(ps[k].value) !== String(want)) {
        wrong++;
        console.error(`   ${set.id}: ${k} read ${ps[k].value}, expected ${want}`);
      }
    }
    const app = ps.application.value?.toLowerCase();
    if (app !== fam && !(fam === 'drainage' && /sump|submersible/.test(app))) wrong++;
    if (validateStudy(doc).length) wrong++;
    if (set.id === 'bst-3-3p-200') {
      assert(doc.meta.drawingNo.value === 'GL-FE-26-00080-S3' && ps.material.value === 'SS' && ps.voltage.value === '380/415V', 'Study: title block of bst-3-3p-200 (drawing no., material, voltage)');
      assert(doc.source.studied.map((x) => x.kind).join(',') === 'ga,panel,wiring', 'Study: sheets classified GA / panel / wiring');
      assert(doc.equipment.filter((e) => e.kind === 'pump').length === 2 && doc.equipment.some((e) => e.kind === 'vessel' && e.litres === 200), 'Study: 2 pumps + 200 L vessel');
      assert(['BV', 'NR', 'PG', 'PS'].every((c) => doc.fittings.some((f) => f.code === c)) && !doc.fittings.some((f) => f.code === 'ST'), 'Study: fittings from the GA legend only (nothing invented)');
      assert(doc.panel.items.length >= 9 && doc.panel.items.filter((i) => i.qty != null).length >= 8 && /500\s*x\s*400\s*x\s*200/i.test(doc.panel.enclosure.value || ''), `Study: panel legend ${doc.panel.items.length} rows with quantities, enclosure ${doc.panel.enclosure.value}`);
      assert(doc.connections.length && doc.connections.filter((c) => c.line !== 'POWER').every((c) => c.verify), 'Study: assumed flow path flagged for verification');
      assert(doc.issues.some((i) => i.path === 'dimensions' && i.msg.includes(VERIFY)), 'Study: missing dimensions flagged');
      const sheet = buildSheet(doc, { today: '1.1.2026' });
      const svg = sheetToSvg(sheet);
      assert(svg.startsWith('<svg') && ['piping', 'equipment', 'fittings', 'tags', 'sheet'].every((l) => svg.includes(`data-layer="${l}"`)) && svg.includes('GL-FE-26-00080-S3'), 'Study: sheet SVG with layers and title block');
      assert(!sheetToSvg(sheet, { hidden: ['tags'] }).includes('>P-1<'), 'Study: hidden layer left out');
      const pdf = await PDFDocument.load(await sheetToPdf(sheet, { logo }));
      assert(pdf.getPageCount() === 1 && Math.round(pdf.getPage(0).getWidth()) === 842 && Math.round(pdf.getPage(0).getHeight()) === 595, 'Study: A4 landscape PDF sheet');
      writeFileSync(`${out}/study/${set.id}.svg`, svg);
      writeFileSync(`${out}/study/${set.id}.pdf`, await sheetToPdf(sheet, { logo }));
    }
    if (set.id === 'bsti-15-3p-2x2-cu') assert(ps.kw.value == null && doc.issues.some((i) => i.path === 'pumpset.kw'), 'Study: motor rating not on the R1 sheet → flagged, not guessed');
    if (set.id === 'smp-65-3p-1d1a') {
      assert(!doc.fittings.length && doc.equipment.some((e) => e.kind === 'pit' && e.verify) && doc.notes.some((n) => /No general arrangement/.test(n)), 'Study: sump set without GA – no fittings invented, pit flagged');
      writeFileSync(`${out}/study/${set.id}.svg`, sheetToSvg(buildSheet(doc, {})));
    }
  }
  assert(!wrong, `Study: ${DRAWING_SETS.length} sample sets – no wrong values (${flagged} unread values flagged ${VERIFY})`);
  const doc = extractStudy([], { name: 'empty' });
  assert(collectIssues(doc).some((i) => i.path === 'pumpset.config') && buildSheet(doc, {}).prims.length > 50, 'Study: empty study still draws a sheet with verify flags');
  const lab = placeLabels(Array.from({ length: 6 }, () => ({ s: 'LABEL', x: 100, y: 100 })), [], null).filter((p) => p.t === 'text');
  const boxes = lab.map((p) => ({ x0: p.x, x1: p.x + 20, y0: p.y - 6, y1: p.y }));
  assert(boxes.every((a, i) => boxes.every((b, j) => i === j || !(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0))), 'Study: label placement avoids collisions');
}

// Proforma invoice – synthetic quotation → invoice, totals, words, PDF
import { fromQuote, piTotals, amountInWords, checkAgainstQuote, describe } from '../src/lib/proforma/pi.js';
import { buildProformaPdf } from '../src/lib/proforma/proformaPdf.js';
{
  const q = {
    header: { quoteNo: 'Q-TEST-1', quoteDate: '11/24/26 8:08 AM', customer: 'TEST CONTRACTING LLC', project: 'SYNTHETIC TOWER', payment: '100% advance', warranty: '2 years' },
    items: [
      { title: 'BOOSTER PUMP SET', make: 'FRANKLIN ELECTRIC', model: 'TEST-1', kw: 1.5, rpm: 2900, phase: 3, type: 'Horizontal multistage', arrangement: '1D+1S', flowLps: 2, headM: 40, housing: 'SS 316', impeller: 'SS 316', electrical: ['IP55 enclosure'], mechanical: ['Pressure gauge.', 'Float switch supplied loose. 2'], no: 1, qty: 3, uom: 'NOS', unitPrice: 1234.56, totalPrice: 3703.68 },
      { title: 'SUMP PUMP SET', make: 'FRANKLIN ELECTRIC', model: 'TEST-2', kw: 1.1, no: 2, qty: 2, unitPrice: 999.99, totalPrice: 1999.98 },
    ],
  };
  const pi = fromQuote(q, { subTotal: 5703.66, vat: 285.18, total: 5988.84, discount: 0, currency: 'AED', trn: '100000000000003' });
  const t = piTotals(pi);
  assert(pi.piNo === 'PI-Q-TEST-1' && pi.quoteDate === '11/24/26' && t.subTotal === 5703.66 && t.vat === 285.18 && t.total === 5988.84 && !checkAgainstQuote(pi).length, `proforma: totals ${t.subTotal} + VAT ${t.vat} = ${t.total}, match the quotation`);
  const d = describe(q.items[0]);
  assert(/^BOOSTER PUMP SET\nMake : Franklin Electric\nModel : TEST-1, 1.5 kW, 2900 rpm, 3 Phase/.test(d) && /• Float switch supplied loose\.$/.test(d), 'proforma: full item description (page number stripped)');
  assert(amountInWords(5988.84) === 'UAE Dirhams Five Thousand Nine Hundred Eighty-Eight and Eighty-Four Fils Only', `proforma: amount in words (${amountInWords(5988.84)})`);
  const bytes = await buildProformaPdf(pi);
  const doc = await PDFDocument.load(bytes);
  assert(doc.getPageCount() >= 1, `proforma: PDF built (${doc.getPageCount()} page(s))`);
  writeFileSync(`${out}/proforma.pdf`, bytes);
}

// Model Finder – schedule rows → duties → model; xlsx round trip; decimal checks; PDF
import { dutiesFromRows, dutiesFromTable, nameColumns, checkDecimals, restoreDecimal, parseDelimited, dutiesFromWords } from '../src/lib/finder/schedule.js';
import { findModel, modelCategory, dutyCategories, outputRows, kwFromName, seriesOf, APPLICATIONS } from '../src/lib/finder/match.js';
import { writeXlsx, readXlsx } from '../src/lib/finder/xlsx.js';
import { buildFinderPdf } from '../src/lib/finder/finderPdf.js';
{
  const names = nameColumns(['DESIGNATION', 'TYPE', 'SYSTEM FLOW L/s', 'SYSTEM HEAD Bars', 'MOTOR POWER KW VOLTS/PH/HZ', 'MOTOR POWER KW VOLTS/PH/HZ', 'ON DUTY', 'ON STANDBY']);
  assert(names.join() === 'tag,type,flow,head,kw,volts,duty,standby', `finder: column names incl. merged KW/VOLTS header (${names.join()})`);
  const ds = dutiesFromRows([['DESIGNATION', 'TYPE', 'SYSTEM FLOW L/s', 'SYSTEM HEAD Bars', 'MOTOR POWER KW VOLTS/PH/HZ', 'MOTOR POWER KW VOLTS/PH/HZ', 'ON DUTY', 'ON STANDBY']], [['TP-1', 'VERTICAL MULTISTAGE', 'TOTAL FLOW\n21', '4.5', 'TOTAL KW\n15', '380/3/50', '2', '1']]);
  const d = ds[0];
  assert(d.flow === 21 && d.flowIsTotal && d.head === 4.5 && d.headUnit === 'bar' && d.kw === 15 && d.duty === 2 && d.standby === 1 && d.phase === 3, 'finder: schedule row read (total flow, bar, total kW, 2D+1S, 3 phase)');
  assert(checkDecimals({ ...d, head: 45 }).check && !checkDecimals(d).check && checkDecimals({ ...d, head: 45 }).head === 45, 'finder: misplaced decimal is flagged, never changed');
  // a "4.5" drawn as pixels: two digits and a dot between them
  const W = 40, H = 20, g = new Uint8Array(W * H).fill(255);
  const box = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * W + x] = 0; };
  box(5, 4, 11, 15); box(15, 14, 16, 15); box(20, 4, 26, 15);
  assert(restoreDecimal({ data: g, width: W, height: H }, { left: 1, top: 1, width: 38, height: 18 }, '45') === '4.5', 'finder: decimal point found in the pixels');
  const rows = dutiesFromTable(readXlsx(writeXlsx([['Tag', 'Service', 'Type', 'Flow (m3/h)', 'Head (m)', 'Duty', 'Standby'], ['BP-1', 'Booster', 'Vertical multistage', 6, 40, 1, 1]], { title: ['TEST'] })));
  assert(rows.length === 1 && rows[0].flow === 6 && rows[0].flowUnit === 'm3/h' && rows[0].head === 40, 'finder: Excel round trip → duty row');
  assert(parseDelimited('Tag\tFlow\tHead\nA\t1\t2').length === 2, 'finder: pasted tab rows');
  assert(modelCategory({ name: 'X', section: 'VERTICAL MULTISTAGE ELECTRIC PUMPS' }) === 'vertical-ms' && dutyCategories('SUBMERSIBLE', 'SOIL & WASTE WATER')[0] === 'sewage' && kwFromName('150FDP-52-11 LH') === 11, 'finder: model / duty categories');
  const mk = (name, kw, h0, section) => ({ name, kw, phase: 3, section, pts: [0, 2, 4, 6, 8, 10].map((q) => [q, h0 - 0.25 * q * q]), range: [2, 9] });
  const cat = { id: 'c', models: [mk('TV 5/4', 1.1, 40, 'VERTICAL MULTISTAGE ELECTRIC PUMPS'), mk('TV 5/6', 1.5, 60, 'VERTICAL MULTISTAGE ELECTRIC PUMPS'), mk('TH 5/3', 0.75, 45, 'HORIZONTAL MULTISTAGE ELECTRIC PUMPS')] };
  const r = findModel([cat], { flow: 6, flowUnit: 'm3/h', head: 25, type: 'Vertical multistage', duty: 1 });
  assert(r.best?.model.name === 'TV 5/4' && r.category === 'vertical-ms', `finder: type-matched smallest motor (${r.best?.model.name})`);
  const r2 = findModel([cat], { flow: 3.333, flowUnit: 'l/s', flowIsTotal: true, duty: 2, head: 25, type: 'Horizontal multistage' });
  assert(Math.abs(r2.q - 6) < 0.01 && r2.best?.model.name === 'TH 5/3', `finder: total flow shared by the duty pumps (${r2.q?.toFixed(2)} m³/h, ${r2.best?.model.name})`);
  // application / series filters (price-list applications)
  assert(seriesOf('30EVR082A-FGS-T52C185') === 'EVR' && seriesOf('EH 3/2') === 'EH' && seriesOf('150FDP-52-11 LH') === 'FDP' && seriesOf('VSI184/01') === 'VSI', 'finder: series from model names');
  assert(seriesOf('EGT 9 T') === 'EGT' && seriesOf('EGF 15') === 'EGF' && seriesOf('ED 5') === 'ED' && modelCategory({ name: 'EGT 7' }) === 'drainage' && APPLICATIONS.drainage.series.includes('EGT'), 'finder: ED / EGT / EGF drainage series');
  {
    // FPS curve sheets: fonts without a character map, L/s axes, thin (1.08 pt) curves, "Ø139/2.2" labels
    const { decodeGlyph } = await import('../src/lib/selector/glyphText.js');
    const word = [9, 14, 12, 0x2cf, 0x20a, 0x205, 0x225, 0x206, 0x207, 0x20b, 0x225, 0x207, 16, 0x2b, 0x28, 0x21].map(decodeGlyph).join('');
    assert(word === 'INL 40-125-2Pole' && decodeGlyph(0x132) + decodeGlyph(0x206) === 'Ø1', `selector: glyph codes decoded (${word})`);
    const { readCurvePage } = await import('../src/lib/selector/curves.js');
    const it = (str, x, y) => ({ str, x, y, w: str.length * 4, rot: false });
    const items = [it('H [m]', 40, 150), it('L/s', 400, 310), ...[0, 1, 2, 3, 4, 5, 6, 7].map((v, k) => it(String(k === 5 ? 3 : v), 98 + k * 40, 310))];
    [0, 10, 20, 30].forEach((v, k) => items.push(it(String(v), 80, 303 - k * 60)));
    // y px = 300 - 6·H ; x px = 100 + 40·(L/s) ;  curve H = 26 − 0.02 Q²(m³/h)
    const curve = Array.from({ length: 15 }, (_, k) => { const ls = (k / 14) * 6; const q = ls * 3.6; return [100 + 40 * ls, 300 - 6 * (26 - 0.02 * q * q)]; });
    const paths = [{ pts: [curve], stroke: 'rgb(35,31,32)', fill: null, width: 1.08, dash: false }];
    const r = readCurvePage([...items, it('Ø139/2.2', 330, 300 - 6 * (26 - 0.02 * 21.6 * 21.6))], paths);
    const hc = r.find((p) => p.type === 'head')?.curves[0];
    const at = hc && hc.pts.find((q) => Math.abs(q[0] - 14.4) < 1.6);
    assert(hc && hc.label === 'Ø139/2.2' && at && Math.abs(at[1] - (26 - 0.02 * at[0] * at[0])) < 0.3, `selector: L/s curve sheet read (${hc?.label}, ${at?.map((v) => v.toFixed(1)).join(' / ')})`);
  }
  {
    const { expandName } = await import('../src/lib/selector/catalogue.js');
    const e = expandName('EGT/F 7 T');
    assert(e.join('|') === 'EGT 7 T|EGF 7 T' && expandName('15SSI / 05 *')[0] === '15SSI / 05' && expandName('EH 3/4')[0] === 'EH 3/4', `selector: shared table rows split per series (${e.join(', ')})`);
  }
  const cat2 = { id: 'c2', models: [mk('20EVR0300', 2.2, 50, 'VERTICAL MULTISTAGE ELECTRIC PUMPS'), mk('EH 5/3', 1.1, 45, 'HORIZONTAL MULTISTAGE ELECTRIC PUMPS'), mk('FNC 32-125/022', 2.2, 50, 'END SUCTION CENTRIFUGAL PUMPS EN733')] };
  const rb = findModel([cat2], { flow: 6, flowUnit: 'm3/h', head: 25, type: 'In line circulator', duty: 1, application: 'boiler-feed' });
  const rs = findModel([cat2], { flow: 6, flowUnit: 'm3/h', head: 25, type: 'Vertical multistage', duty: 1, series: 'EH' });
  assert(rb.best?.model.name === '20EVR0300' && rs.best?.model.name === 'EH 5/3' && APPLICATIONS['boiler-feed'].series.includes('EVR'), `finder: application limits the series (${rb.best?.model.name}), series forces one (${rs.best?.model.name})`);
  // screenshot without ruling lines: words lined up under the header
  const W2 = (text, x, y) => ({ text, x0: x, y0: y, x1: x + text.length * 7, y1: y + 12 });
  const wds = [W2('Tag', 10, 10), W2('Service', 80, 10), W2('Flow', 260, 10), W2('(L/s)', 292, 10), W2('Head', 360, 10), W2('(m)', 394, 10), W2('Duty', 440, 10), W2('Standby', 490, 10),
    W2('BP-01', 10, 40), W2('Domestic', 80, 40), W2('booster', 142, 40), W2('3.5', 265, 40), W2('48', 365, 40), W2('2', 445, 40), W2('1', 500, 40),
    W2('SP-02', 10, 70), W2('Sewage', 80, 70), W2('pit', 130, 70), W2('2.5', 265, 70), W2('14', 365, 70), W2('1', 445, 70), W2('1', 500, 70)];
  const wd = dutiesFromWords(wds);
  assert(wd.length === 2 && wd[0].tag === 'BP-01' && wd[0].service === 'Domestic booster' && wd[0].flow === 3.5 && wd[0].head === 48 && wd[0].duty === 2 && wd[1].flow === 2.5, `finder: borderless table from word positions (${wd.map((x) => `${x.tag} ${x.flow}/${x.head}`).join(', ')})`);
  const out = outputRows([{ id: 'a', tag: 'BP-1', type: 'Vertical multistage', duty: 1, standby: 1 }], [r]);
  const pdf = await PDFDocument.load(await buildFinderPdf(out, { project: 'Synthetic' }));
  assert(out[0].model === 'TV 5/4' && pdf.getPageCount() === 1 && pdf.getPage(0).getWidth() > pdf.getPage(0).getHeight(), 'finder: selection sheet PDF (landscape)');
}

if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log('All self-tests passed.');
