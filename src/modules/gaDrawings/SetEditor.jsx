import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Upload, Trash2, Save, X, MousePointerSquareDashed } from 'lucide-react';
import { Field, TextField, Modal } from '../../components/ui.jsx';
import { TYPES, PUMP_TYPES, CONFIGS, KW_OPTIONS, SIZE_OPTIONS, PV_OPTIONS, MATERIALS, PAGE_LABEL, uprightPdf, unitBands, pumpCount } from '../../lib/gaDrawings.js';

const LW = 841.89;
const LH = 595.28;

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

/** Box tools: legend texts (replaced with the sizes), drawing area, pump-unit bands. */
const TOOLS = [
  { key: 'sl', label: 'Suction line text', color: '#2563eb', hint: 'Drag a box around "SUCTION LINE 2"" in the legend.' },
  { key: 'dl', label: 'Delivery line text', color: '#7c3aed', hint: 'Drag a box around "DELIVERY LINE 1.5"" in the legend.' },
  { key: 'pv', label: 'Vessel text', color: '#0891b2', hint: 'Drag a box around "PRESSURE VESSEL 200LTR" (boosters).' },
  { key: 'area', label: 'Drawing area', color: '#16a34a', hint: 'Drag a box around the views that grow with the number of pumps (not the legend or title block).' },
  { key: 'unit', label: 'Pump unit band', color: '#dc2626', hint: 'Drag a box exactly one pump pitch wide around one pump column – from a point on one pump to the same point on the next. Add more bands (same width) where parts overlap; areas outside the bands stay fixed.' },
];

const blankMeta = () => ({ type: 'booster', pumpType: 'vertical-ms', config: '1D+1S', kw: '', phase: 3, suction: '', discharge: '', pv: '', material: 'SS', pages: [], legend: {}, parts: null });

/**
 * Add / edit a drawing set. For a library set only the marked boxes are editable (saved as an override).
 * @param {{open:boolean, onClose:Function, initial?:object, bytes?:Uint8Array, library?:boolean, onSave:Function}} p
 */
export function SetEditor({ open, onClose, initial, bytes: initialBytes, library, onSave }) {
  const [meta, setMeta] = useState(() => ({ ...blankMeta(), ...(initial || {}) }));
  const [bytes, setBytes] = useState(initialBytes || null);
  const [name, setName] = useState(initial?.name || '');
  const [pageIdx, setPageIdx] = useState(0);
  const [tool, setTool] = useState('area');
  const [img, setImg] = useState(null); // {url, w, h, n}
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(null);
  const boxRef = useRef(null);
  const upd = (patch) => setMeta((m) => ({ ...m, ...patch }));

  useEffect(() => {
    if (!open) return;
    setMeta({ ...blankMeta(), ...(initial || {}) });
    setBytes(initialBytes || null);
    setName(initial?.name || '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // first GA page by default
  useEffect(() => {
    const i = meta.pages.indexOf('ga');
    setPageIdx(i >= 0 ? i : 0);
  }, [bytes]); // eslint-disable-line react-hooks/exhaustive-deps

  // render the upright page
  useEffect(() => {
    if (!open || !bytes) return;
    let stop = false;
    (async () => {
      setBusy('Rendering…');
      try {
        const pdfjs = await loadPdfjs();
        const up = await uprightPdf(bytes);
        const doc = await pdfjs.getDocument({ data: up, verbosity: 0, isEvalSupported: false }).promise;
        const n = doc.numPages;
        const page = await doc.getPage(Math.min(pageIdx + 1, n));
        const vp = page.getViewport({ scale: 2 });
        const c = document.createElement('canvas');
        c.width = vp.width;
        c.height = vp.height;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        doc.destroy();
        if (stop) return;
        setImg({ url: c.toDataURL('image/png'), n });
        setMeta((m) => (m.pages.length === n ? m : { ...m, pages: Array.from({ length: n }, (_, i) => m.pages[i] || (i === 0 ? 'ga' : 'wiring')) }));
      } catch (e) {
        console.error(e);
        setImg(null);
      } finally {
        if (!stop) setBusy('');
      }
    })();
    return () => {
      stop = true;
    };
  }, [open, bytes, pageIdx]);

  const toPt = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    return [Math.max(0, Math.min(LW, ((e.clientX - r.left) / r.width) * LW)), Math.max(0, Math.min(LH, ((e.clientY - r.top) / r.height) * LH))];
  };
  const onDown = (e) => {
    if (!img) return;
    e.preventDefault();
    const p = toPt(e);
    setDrag({ a: p, b: p });
  };
  const onMove = (e) => drag && setDrag((d) => ({ ...d, b: toPt(e) }));
  const onUp = () => {
    if (!drag) return;
    const r = (n) => Math.round(n * 2) / 2;
    let box = [r(Math.min(drag.a[0], drag.b[0])), r(Math.min(drag.a[1], drag.b[1])), r(Math.max(drag.a[0], drag.b[0])), r(Math.max(drag.a[1], drag.b[1]))];
    setDrag(null);
    if (box[2] - box[0] < 3 || box[3] - box[1] < 3) return;
    if (['sl', 'dl', 'pv'].includes(tool)) upd({ legend: { ...meta.legend, [tool]: box } });
    else if (tool === 'area') upd({ parts: { ...(meta.parts || {}), area: box, units: meta.parts?.units || [] } });
    else {
      const units = unitBands(meta.parts);
      if (units.length) {
        const pitch = units[0][2] - units[0][0];
        box = [box[0], box[1], r(box[0] + pitch), box[3]];
      }
      upd({ parts: { ...(meta.parts || { area: null }), units: [...units, box] } });
    }
  };

  const boxes = [];
  if (pageIdx === meta.pages.indexOf('ga')) {
    for (const k of ['sl', 'dl', 'pv']) if (meta.legend?.[k]) boxes.push({ k, box: meta.legend[k], color: TOOLS.find((t) => t.key === k).color });
    if (meta.parts?.area) boxes.push({ k: 'area', box: meta.parts.area, color: TOOLS[3].color });
    unitBands(meta.parts).forEach((b, i) => boxes.push({ k: `unit${i}`, box: b, color: TOOLS[4].color, label: `unit ${i + 1}` }));
  }
  if (drag) boxes.push({ k: 'drag', box: [Math.min(drag.a[0], drag.b[0]), Math.min(drag.a[1], drag.b[1]), Math.max(drag.a[0], drag.b[0]), Math.max(drag.a[1], drag.b[1])], color: TOOLS.find((t) => t.key === tool).color });

  const pickFile = async (f) => {
    if (!f) return;
    setBytes(new Uint8Array(await f.arrayBuffer()));
    if (!name) setName(f.name.replace(/\.pdf$/i, ''));
    setMeta((m) => ({ ...m, pages: [], legend: {}, parts: null }));
  };

  const units = unitBands(meta.parts);
  const valid = bytes && (library || (name.trim() && meta.type && meta.config)) && (!units.length || meta.parts?.area);
  const save = async () => {
    setBusy('Saving…');
    try {
      const parts = meta.parts?.area && units.length ? { area: meta.parts.area, units } : null;
      await onSave({ ...meta, name: name.trim(), kw: Number(meta.kw) || 0, phase: Number(meta.phase) || 3, suction: Number(meta.suction) || null, discharge: Number(meta.discharge) || null, pv: Number(meta.pv) || null, parts }, bytes);
      onClose();
    } finally {
      setBusy('');
    }
  };

  const tip = TOOLS.find((t) => t.key === tool)?.hint;
  const sel = (label, key, options, fmt = (v) => v) => (
    <Field label={label}>
      <select className="field" value={String(meta[key] ?? '')} onChange={(e) => upd({ [key]: e.target.value })} disabled={library}>
        {options.map((o) => (typeof o === 'string' ? { value: o, label: fmt(o) } : o)).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={library ? `Mark parts – ${initial?.id}` : initial?.id ? `Edit drawing set – ${initial.name || initial.id}` : 'Add a drawing set'}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          {busy && (
            <span className="flex items-center gap-1 text-xs text-slate-400">
              <LoaderCircle size={13} className="animate-spin" /> {busy}
            </span>
          )}
          <button className="btn-ghost" onClick={onClose}>
            <X size={15} /> Cancel
          </button>
          <button className="btn-primary" disabled={!valid || !!busy} onClick={save}>
            <Save size={15} /> Save
          </button>
        </div>
      }
    >
      <div className="grid gap-4 p-4 lg:grid-cols-[300px_1fr]">
        <div className="space-y-3">
          {!library && (
            <>
              <Field label="Drawing set PDF" hint="Greenland title block, A4 (portrait with the drawing turned, or landscape).">
                <label className="btn-secondary w-full cursor-pointer justify-center">
                  <Upload size={15} /> {bytes ? 'Replace PDF' : 'Choose PDF'}
                  <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
                </label>
              </Field>
              <TextField label="Name" value={name} onChange={setName} placeholder="e.g. Booster 2D+1S vertical 5.5 kW" />
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2">{sel('Application', 'type', Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label })))}</div>
                {sel('Pump type', 'pumpType', Object.entries(PUMP_TYPES).map(([value, label]) => ({ value, label })))}
                {sel('Configuration', 'config', CONFIGS)}
                {sel('Motor kW', 'kw', ['', ...KW_OPTIONS], (v) => (v ? `${v} kW` : '–'))}
                {sel('Phase', 'phase', [
                  { value: '3', label: '3 phase' },
                  { value: '1', label: '1 phase' },
                ])}
                {sel('Suction', 'suction', ['', ...SIZE_OPTIONS], (v) => (v ? `${v}"` : '–'))}
                {sel('Discharge', 'discharge', ['', ...SIZE_OPTIONS], (v) => (v ? `${v}"` : '–'))}
                {sel('Vessel', 'pv', ['', ...PV_OPTIONS], (v) => (v ? `${v} L` : 'none'))}
                {sel('Material', 'material', MATERIALS)}
              </div>
              {!!meta.pages.length && (
                <div>
                  <div className="lbl">Sheets</div>
                  <div className="space-y-1">
                    {meta.pages.map((k, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <button className={`w-14 rounded-md border px-1 py-0.5 ${i === pageIdx ? 'border-brand-500 text-brand-300' : 'border-line text-slate-400'}`} onClick={() => setPageIdx(i)}>
                          Page {i + 1}
                        </button>
                        <select className="field !py-1 text-xs" value={k} onChange={(e) => upd({ pages: meta.pages.map((x, j) => (j === i ? e.target.value : x)) })}>
                          {Object.entries(PAGE_LABEL).map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          <div>
            <div className="lbl">Mark on the general arrangement sheet</div>
            <div className="flex flex-wrap gap-1.5">
              {TOOLS.map((t) => (
                <button key={t.key} onClick={() => (setTool(t.key), setPageIdx(Math.max(0, meta.pages.indexOf('ga'))))} className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${tool === t.key ? 'border-transparent text-white' : 'border-line text-slate-300'}`} style={tool === t.key ? { background: t.color } : {}}>
                  <MousePointerSquareDashed size={11} /> {t.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">{tip}</p>
            <div className="mt-2 space-y-1 text-[11px] text-slate-400">
              {['sl', 'dl', 'pv'].map((k) => meta.legend?.[k] && (
                <Row key={k} label={TOOLS.find((t) => t.key === k).label} onClear={() => upd({ legend: Object.fromEntries(Object.entries(meta.legend).filter(([x]) => x !== k)) })} />
              ))}
              {meta.parts?.area && <Row label="Drawing area" onClear={() => upd({ parts: null })} />}
              {units.map((u, i) => (
                <Row key={i} label={`Pump unit band ${i + 1} (pitch ${(u[2] - u[0]).toFixed(1)} pt)`} onClear={() => upd({ parts: { ...meta.parts, units: units.filter((_, j) => j !== i) } })} />
              ))}
              {units.length > 0 && !meta.parts?.area && <p className="text-amber-300">Mark the drawing area too.</p>}
              {units.length > 0 && meta.parts?.area && <p className="text-emerald-300">Other configurations are built from this drawing ({pumpCount(meta.config)} pumps drawn).</p>}
            </div>
          </div>
        </div>
        <div>
          {!bytes ? (
            <div className="flex h-72 items-center justify-center rounded-xl border border-dashed border-line text-sm text-slate-500">Choose the drawing PDF first.</div>
          ) : (
            <div
              ref={boxRef}
              className="relative w-full cursor-crosshair select-none overflow-hidden rounded-xl border border-line bg-white"
              style={{ aspectRatio: `${LW} / ${LH}` }}
              onMouseDown={onDown}
              onMouseMove={onMove}
              onMouseUp={onUp}
              onMouseLeave={onUp}
            >
              {img && <img src={img.url} alt="Drawing sheet" className="pointer-events-none absolute inset-0 h-full w-full" draggable={false} />}
              <svg viewBox={`0 0 ${LW} ${LH}`} className="pointer-events-none absolute inset-0 h-full w-full">
                {boxes.map(({ k, box: [x0, y0, x1, y1], color, label }) => (
                  <g key={k}>
                    <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill={color} fillOpacity={k === 'area' ? 0.04 : 0.12} stroke={color} strokeWidth="0.8" strokeDasharray={k === 'area' ? '4 2' : undefined} />
                    {label && (
                      <text x={x0 + 2} y={y0 + 7} fontSize="6" fill={color}>
                        {label}
                      </text>
                    )}
                  </g>
                ))}
              </svg>
              {!img && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">Rendering…</div>}
            </div>
          )}
          <p className="mt-1 text-[11px] text-slate-500">Page {pageIdx + 1}{meta.pages[pageIdx] ? ` – ${PAGE_LABEL[meta.pages[pageIdx]]}` : ''}. Boxes are marked on the general arrangement sheet; the title block is the standard Greenland template and is filled automatically.</p>
        </div>
      </div>
    </Modal>
  );
}

function Row({ label, onClear }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex-1">{label}</span>
      <button className="btn-ghost !p-0.5 hover:!text-red-400" onClick={onClear} aria-label={`Clear ${label}`}>
        <Trash2 size={12} />
      </button>
    </div>
  );
}
