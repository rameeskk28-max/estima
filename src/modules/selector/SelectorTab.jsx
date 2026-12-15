import { useEffect, useMemo, useRef, useState } from 'react';
import { Gauge, BookMarked, LoaderCircle, RefreshCw, FileDown, Eye, Award, TriangleAlert, CheckCircle2, UserRound, Filter } from 'lucide-react';
import { useStore } from '../../store.jsx';
import franklinLogoUrl from '../../assets/franklin-logo.png';
import { Card, Field, NumInput, TextField, downloadBytes, safeName } from '../../components/ui.jsx';
import { FileSlot } from '../../components/FileSlot.jsx';
import { CATALOGUE_SLOT, getParsed, putParsed, loadForm, saveForm } from '../../lib/selector/cache.js';
import { selectPumps, rangeOf, interp, fmt } from '../../lib/selector/select.js';

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

const FLOW_UNITS = { 'm3/h': { label: 'm³/h', k: 1 }, 'l/s': { label: 'L/s', k: 3.6 }, gpm: { label: 'US GPM', k: 0.227125 } };
const HEAD_UNITS = { m: { label: 'm', k: 1 }, bar: { label: 'bar', k: 10.197 }, ft: { label: 'ft', k: 0.3048 } };

const DEFAULT_FORM = () => ({
  flow: '',
  flowUnit: 'm3/h',
  head: '',
  headUnit: 'm',
  phase: '3',
  series: 'all',
  temp: 20,
  hgeo: 0,
  npsha: '',
  customer: { company: '', dept: '', editor: '', phone: '', fax: '', email: '' },
  editor: '',
  ref: '',
  project: '',
});

export function SelectorTab() {
  const { files, notify } = useStore();
  const [form, setForm] = useState(() => {
    const s = loadForm();
    const d = DEFAULT_FORM();
    return s ? { ...d, ...s, customer: { ...d.customer, ...(s.customer || {}) } } : d;
  });
  const upd = (patch) => setForm((f) => ({ ...f, ...patch }));
  useEffect(() => saveForm(form), [form]);

  /* ---------- catalogues: read (or load from cache) every PDF in the library slot ---------- */
  const catFiles = useMemo(() => files[CATALOGUE_SLOT] || [], [files]);
  const [cats, setCats] = useState({}); // fileId -> parsed | {error}
  const [reading, setReading] = useState({}); // fileId -> progress text
  const busyRef = useRef(new Set());

  const readOne = async (f, force = false) => {
    if (busyRef.current.has(f.id)) return;
    busyRef.current.add(f.id);
    try {
      let data = force ? null : await getParsed(f.id);
      if (!data) {
        setReading((r) => ({ ...r, [f.id]: 'Opening…' }));
        const [pdfjs, { readCatalogue }] = await Promise.all([loadPdfjs(), import('../../lib/selector/catalogue.js')]);
        data = await readCatalogue(f.bytes, pdfjs, { name: f.name, onProgress: (msg) => setReading((r) => ({ ...r, [f.id]: msg })) });
        data.id = f.id;
        if (!data.models.length) throw new Error('No pump models found – is this a Franklin Electric general catalogue?');
        await putParsed(f.id, data);
        notify(`${data.series || f.name}: ${data.models.length} models read`);
      }
      setCats((c) => ({ ...c, [f.id]: { ...data, id: f.id } }));
    } catch (e) {
      console.error(e);
      setCats((c) => ({ ...c, [f.id]: { error: e.message || 'Could not read this catalogue' } }));
    } finally {
      busyRef.current.delete(f.id);
      setReading((r) => {
        const n = { ...r };
        delete n[f.id];
        return n;
      });
    }
  };

  useEffect(() => {
    (async () => {
      for (const f of catFiles) if (!cats[f.id] && f.bytes) await readOne(f);
    })();
    // drop removed catalogues
    setCats((c) => Object.fromEntries(Object.entries(c).filter(([id]) => catFiles.some((f) => f.id === id))));
  }, [catFiles]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = catFiles.map((f) => cats[f.id]).filter((c) => c && !c.error);
  const seriesList = [...new Set(ready.map((c) => c.series).filter(Boolean))];

  /* ---------- selection ---------- */
  const q = Number(form.flow) * FLOW_UNITS[form.flowUnit].k;
  const h = Number(form.head) * HEAD_UNITS[form.headUnit].k;
  const duty = { flow: q, head: h, phase: form.phase === 'any' ? 'any' : Number(form.phase), temp: Number(form.temp) || 20, hgeo: Number(form.hgeo) || 0, npsha: form.npsha === '' ? null : Number(form.npsha) };
  const results = useMemo(
    () => (q > 0 && h > 0 ? selectPumps(form.series === 'all' ? ready : ready.filter((c) => c.series === form.series), duty) : []),
    [q, h, form.phase, form.series, form.temp, form.hgeo, ready.length, ready.map((c) => c.id).join()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [pick, setPick] = useState(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => setPick(null), [q, h, form.phase, form.series]);
  const chosen = results.find((r) => `${r.catId}:${r.model.id}` === pick) || results[0] || null;
  const visible = showAll ? results : results.slice(0, 12);

  /* ---------- datasheet ---------- */
  const [busy, setBusy] = useState('');
  const makePdf = async () => {
    const cat = ready.find((c) => c.id === chosen.catId);
    const [{ buildDatasheetPdf }] = await Promise.all([import('../../lib/selector/datasheetPdf.js')]);
    let drawing = null;
    try {
      drawing = await drawingImage(catFiles.find((f) => f.id === chosen.catId), chosen.model);
    } catch (e) {
      console.warn('drawing render failed', e);
    }
    return buildDatasheetPdf({
      logo: { bytes: new Uint8Array(await (await fetch(franklinLogoUrl)).arrayBuffer()), type: 'image/png' },
      sel: chosen,
      duty: { ...duty, fluid: 'Water' },
      cat,
      customer: form.customer,
      supplier: { editor: form.editor },
      project: form.project || '',
      ref: form.ref,
      drawing,
    });
  };
  const run = async (kind) => {
    if (!chosen) return;
    setBusy(kind);
    try {
      const bytes = await makePdf();
      if (kind === 'view') {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        downloadBytes(bytes, `${safeName(chosen.model.name)}_datasheet.pdf`);
        notify('Datasheet downloaded');
      }
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not create the datasheet', 'bad');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-5">
      <Card title="Franklin Electric catalogues" icon={BookMarked}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs text-slate-400">
              Upload the general catalogues (PDF) once. Models, duty tables, curves (efficiency, NPSH, power), motor data, materials and dimensions are read automatically. The PDFs are saved in this browser and synced to
              the cloud when you are signed in.
            </p>
            <FileSlot slotId={CATALOGUE_SLOT} label="Attach catalogue PDFs" />
          </div>
          <div className="space-y-2">
            {!catFiles.length && <p className="text-sm text-slate-500">No catalogues yet.</p>}
            {catFiles.map((f) => {
              const c = cats[f.id];
              const prog = reading[f.id];
              return (
                <div key={f.id} className="flex items-center gap-2 rounded-xl border border-line bg-ink-950/40 px-3 py-2 text-xs">
                  {prog ? (
                    <LoaderCircle size={15} className="shrink-0 animate-spin text-amber-400" />
                  ) : c?.error ? (
                    <TriangleAlert size={15} className="shrink-0 text-red-400" />
                  ) : c ? (
                    <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
                  ) : (
                    <LoaderCircle size={15} className="shrink-0 animate-spin text-slate-500" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-100">{c && !c.error ? `${c.series} – ${titleCase(c.type)}` : f.name}</div>
                    <div className={c?.error ? 'text-red-300' : 'text-slate-500'}>{prog || c?.error || (c ? `${c.models.length} models · ${c.freq || 50} Hz · ${f.name}` : 'Waiting…')}</div>
                  </div>
                  <button className="btn-ghost !p-1" title="Read again" onClick={() => readOne(f, true)} disabled={!!prog}>
                    <RefreshCw size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
        <Card title="Duty point" icon={Gauge}>
          <div className="space-y-3">
            <UnitInput label="Flow" value={form.flow} onChange={(v) => upd({ flow: v })} unit={form.flowUnit} units={FLOW_UNITS} onUnit={(u) => upd({ flowUnit: u })} />
            <UnitInput label="Head" value={form.head} onChange={(v) => upd({ head: v })} unit={form.headUnit} units={HEAD_UNITS} onUnit={(u) => upd({ headUnit: u })} />
            {q > 0 && h > 0 && (form.flowUnit !== 'm3/h' || form.headUnit !== 'm') && (
              <p className="text-[11px] text-slate-500">
                = {fmt(q, 2)} m³/h at {fmt(h, 2)} m
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Motor supply">
                <select className="field" value={form.phase} onChange={(e) => upd({ phase: e.target.value })}>
                  <option value="3">3-phase (400 V)</option>
                  <option value="1">1-phase (230 V)</option>
                  <option value="any">Any</option>
                </select>
              </Field>
              <Field label="Series">
                <select className="field" value={form.series} onChange={(e) => upd({ series: e.target.value })}>
                  <option value="all">All catalogues</option>
                  {seriesList.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Water °C">
                <NumInput value={form.temp} onChange={(v) => upd({ temp: v })} />
              </Field>
              <Field label="Static head m" hint="System curve">
                <NumInput value={form.hgeo} onChange={(v) => upd({ hgeo: v })} />
              </Field>
              <Field label="NPSHa m">
                <NumInput value={form.npsha} onChange={(v) => upd({ npsha: v })} />
              </Field>
            </div>
            {chosen && <CurvePreview sel={chosen} duty={duty} />}
          </div>
        </Card>

        <Card
          title={q > 0 && h > 0 ? `Suitable models (${results.length})` : 'Suitable models'}
          icon={Filter}
          actions={results.length > 12 && <button className="btn-ghost text-xs" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show top 12' : `Show all ${results.length}`}</button>}
          bodyClass="p-0"
        >
          {!ready.length ? (
            <p className="p-4 text-sm text-slate-500">Upload a catalogue first.</p>
          ) : !(q > 0 && h > 0) ? (
            <p className="p-4 text-sm text-slate-500">Enter the flow and head – every model that meets the duty inside its application range is listed, smallest motor first.</p>
          ) : !results.length ? (
            <p className="p-4 text-sm text-amber-300">No model in the uploaded catalogues meets this duty inside its application range. Check the units, motor supply or series filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-ink-900/60 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2" />
                    <th className="px-2 py-2">Model</th>
                    <th className="px-2 py-2 text-right">Motor kW</th>
                    <th className="px-2 py-2 text-right">H at Q m</th>
                    <th className="px-2 py-2 text-right">Margin</th>
                    <th className="px-2 py-2 text-right">Eff. %</th>
                    <th className="px-2 py-2 text-right">P2 kW</th>
                    <th className="px-2 py-2 text-right">NPSHr m</th>
                    <th className="px-2 py-2 text-right">I A</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r, i) => {
                    const key = `${r.catId}:${r.model.id}`;
                    const on = chosen && key === `${chosen.catId}:${chosen.model.id}`;
                    const npshBad = duty.npsha != null && r.npsh != null && r.npsh + 0.5 > duty.npsha;
                    return (
                      <tr key={key} onClick={() => setPick(key)} className={`cursor-pointer border-t border-line ${on ? 'bg-brand-500/10' : 'hover:bg-ink-800/50'}`}>
                        <td className="px-3 py-2">
                          <input type="radio" readOnly checked={!!on} aria-label={`Select ${r.model.name}`} />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                            {r.model.name}
                            {i === 0 && !showAll && (
                              <span className="flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                <Award size={10} /> Best pick
                              </span>
                            )}
                            {i === 0 && showAll && <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">Best pick</span>}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {r.catalogue} · {r.model.dc ? `${r.model.dc} V DC` : r.model.phase === 1 ? '1~' : '3~'} · range {fmt(rangeOf(r.model)[0], 1)}–{fmt(rangeOf(r.model)[1], 1)} m³/h
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right">{fmt(r.model.kw, 2)}</td>
                        <td className="px-2 py-2 text-right">{fmt(r.hq, 1)}</td>
                        <td className={`px-2 py-2 text-right ${r.excess > 25 ? 'text-amber-300' : 'text-slate-300'}`}>+{fmt(r.excess, 1)} %</td>
                        <td className="px-2 py-2 text-right">{fmt(r.eff, 1)}</td>
                        <td className="px-2 py-2 text-right">{fmt(r.p2, 2)}</td>
                        <td className={`px-2 py-2 text-right ${npshBad ? 'text-red-400' : ''}`}>{fmt(r.npsh, 2)}</td>
                        <td className="px-2 py-2 text-right">{fmt(r.model.current, 1)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="border-t border-line px-3 py-2 text-[11px] text-slate-500">
                Ranked by motor size, then the closest head. Efficiency, shaft power and NPSHr at the operating point (pump curve × system curve through the duty). Margin = extra head at the duty flow.
              </p>
            </div>
          )}
        </Card>
      </div>

      <Card title="Datasheet" icon={UserRound}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <TextField label="Customer – company" value={form.customer.company} onChange={(v) => upd({ customer: { ...form.customer, company: v } })} />
          <TextField label="Customer – contact" value={form.customer.editor} onChange={(v) => upd({ customer: { ...form.customer, editor: v } })} />
          <TextField label="Customer – phone" value={form.customer.phone} onChange={(v) => upd({ customer: { ...form.customer, phone: v } })} />
          <TextField label="Customer – e-mail" value={form.customer.email} onChange={(v) => upd({ customer: { ...form.customer, email: v } })} />
          <TextField label="Project" value={form.project} onChange={(v) => upd({ project: v })} />
          <TextField label="Selection ref" value={form.ref} onChange={(v) => upd({ ref: v })} />
          <TextField label="Prepared by (Greenland)" value={form.editor} onChange={(v) => upd({ editor: v })} />
          <div className="flex items-end gap-2">
            <button className="btn-secondary flex-1" disabled={!chosen || !!busy} onClick={() => run('view')}>
              {busy === 'view' ? <LoaderCircle size={16} className="animate-spin" /> : <Eye size={16} />} Preview
            </button>
            <button className="btn-primary flex-1" disabled={!chosen || !!busy} onClick={() => run('download')}>
              {busy === 'download' ? <LoaderCircle size={16} className="animate-spin" /> : <FileDown size={16} />} Download
            </button>
          </div>
        </div>
        {chosen && (
          <p className="mt-3 text-xs text-slate-400">
            Datasheet for <b className="text-slate-100">{chosen.model.name}</b> – 3 pages: technical data, performance curves with the duty point, dimensions.
          </p>
        )}
      </Card>
    </div>
  );
}

const titleCase = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bEn(\d)/, 'EN$1');

function UnitInput({ label, value, onChange, unit, units, onUnit }) {
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <NumInput value={value} onChange={onChange} className="flex-1" />
        <select className="field !w-28" value={unit} onChange={(e) => onUnit(e.target.value)} aria-label={`${label} unit`}>
          {Object.entries(units).map(([k, u]) => (
            <option key={k} value={k}>
              {u.label}
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
}

/** Small head-curve preview with the system curve and duty point. */
function CurvePreview({ sel, duty }) {
  const W = 340;
  const H = 190;
  const P = { l: 34, r: 10, t: 10, b: 24 };
  const pts = [...sel.model.pts].sort((a, b) => a[0] - b[0]);
  const xMax = Math.max(pts[pts.length - 1][0], sel.op.q * 1.2);
  const yMax = Math.max(...pts.map((p) => p[1]), duty.head) * 1.1;
  const sx = (x) => P.l + (x / xMax) * (W - P.l - P.r);
  const sy = (y) => H - P.b - (y / yMax) * (H - P.t - P.b);
  const [r0, r1] = rangeOf(sel.model);
  const path = (arr) => arr.map(([x, y], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' ');
  const k = (duty.head - duty.hgeo) / duty.flow ** 2;
  const sys = Array.from({ length: 31 }, (_, i) => (xMax * i) / 30).map((x) => [x, duty.hgeo + k * x * x]).filter(([, y]) => y <= yMax);
  const inR = pts.filter(([x]) => x >= r0 && x <= r1);
  const h0 = interp(pts, r0);
  const h1 = interp(pts, r1);
  if (h0 != null && (!inR.length || inR[0][0] > r0)) inR.unshift([r0, h0]);
  if (h1 != null && (!inR.length || inR[inR.length - 1][0] < r1)) inR.push([r1, h1]);
  const ticks = (max) => {
    const raw = max / 5;
    const p = 10 ** Math.floor(Math.log10(raw));
    const st = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
    return Array.from({ length: Math.floor(max / st) + 1 }, (_, i) => i * st);
  };
  return (
    <div className="rounded-xl border border-line bg-ink-950/40 p-2">
      <div className="mb-1 text-[11px] font-semibold text-slate-300">{sel.model.name} – head curve</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Pump curve with duty point">
        {ticks(yMax).map((t) => (
          <g key={`y${t}`}>
            <line x1={P.l} x2={W - P.r} y1={sy(t)} y2={sy(t)} stroke="currentColor" className="text-slate-700" strokeWidth="0.5" />
            <text x={P.l - 4} y={sy(t) + 3} textAnchor="end" fontSize="8" className="fill-slate-500">
              {fmt(t, 1)}
            </text>
          </g>
        ))}
        {ticks(xMax).map((t) => (
          <text key={`x${t}`} x={sx(t)} y={H - P.b + 11} textAnchor="middle" fontSize="8" className="fill-slate-500">
            {fmt(t, 1)}
          </text>
        ))}
        <text x={W - P.r} y={H - 3} textAnchor="end" fontSize="8" className="fill-slate-500">
          Q m³/h
        </text>
        <text x={4} y={10} fontSize="8" className="fill-slate-500">
          H m
        </text>
        <path d={path(sys)} fill="none" stroke="currentColor" className="text-slate-400" strokeWidth="0.8" strokeDasharray="3 2" />
        <path d={path(pts)} fill="none" stroke="#3b82f6" strokeWidth="1" strokeDasharray="4 3" opacity="0.6" />
        <path d={path(inR)} fill="none" stroke="#3b82f6" strokeWidth="2.2" />
        <circle cx={sx(sel.op.q)} cy={sy(sel.op.h)} r="3.5" fill="#06AF4B" />
        <path d={`M${sx(duty.flow) - 3},${sy(duty.head) - 3}l6,6m0,-6l-6,6`} stroke="#ef4444" strokeWidth="1.3" />
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-slate-500">
        <span>
          <span className="text-emerald-400">●</span> operating point {fmt(sel.op.q, 2)} m³/h · {fmt(sel.op.h, 1)} m
        </span>
        <span>
          <span className="text-red-400">✕</span> required duty
        </span>
        <span>thick line = application range</span>
      </div>
    </div>
  );
}

/** Render the drawing part of the catalogue dimensions page as a JPEG for datasheet page 3. */
async function drawingImage(file, model) {
  if (!file?.bytes || !model?.dimsPage || typeof document === 'undefined') return null;
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: file.bytes.slice(0), verbosity: 0, isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(model.dimsPage);
    const vp = page.getViewport({ scale: 2.2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const crop = model.dimsCrop || { top: 0, bottom: 1 };
    const y0 = Math.floor(crop.top * canvas.height);
    const hh = Math.ceil((crop.bottom - crop.top) * canvas.height);
    const x0 = Math.floor((crop.left || 0) * canvas.width);
    const ww = canvas.width - x0;
    const out = document.createElement('canvas');
    out.width = ww;
    out.height = hh;
    out.getContext('2d').drawImage(canvas, x0, y0, ww, hh, 0, 0, ww, hh);
    const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', 0.85));
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'image/jpeg' };
  } finally {
    doc.destroy();
  }
}
