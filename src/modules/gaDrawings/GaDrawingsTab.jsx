import { useEffect, useMemo, useRef, useState } from 'react';
import { DraftingCompass, FileDown, TriangleAlert, CheckCircle2, LoaderCircle, Ruler, FolderKanban, Layers, RotateCcw, ExternalLink, Plus, Pencil, Trash2, Library, Copy } from 'lucide-react';
import { useStore } from '../../store.jsx';
import { Card, Field, TextField, downloadBytes, safeName } from '../../components/ui.jsx';
import { TYPES, PUMP_TYPES, CONFIGS, KW_OPTIONS, SIZE_OPTIONS, PV_OPTIONS, MATERIALS, QTY_OPTIONS, DRAWING_SETS, PAGE_LABEL, defaultGaInputs, migrateGaInputs, planSheets, setLabel, titleLines, buildGaDrawing, gaFileName, pumpCount, canCompose, PANEL_KINDS, panelKind } from '../../lib/gaDrawings.js';
import { SetEditor } from './SetEditor.jsx';

const KEY = 'gl-ga-drawings-v1';
const slotOf = (id) => `lib-ga-${id}`;

const load = () => {
  try {
    return { ...defaultGaInputs(), ...(migrateGaInputs(JSON.parse(localStorage.getItem(KEY))) || {}) };
  } catch {
    return defaultGaInputs();
  }
};

const cache = new Map();
async function setBytes(set) {
  if (set.bytes) return set.bytes;
  if (!cache.has(set.id)) {
    const res = await fetch(`${import.meta.env.BASE_URL}${set.file}`);
    if (!res.ok) throw new Error(`Drawing ${set.id} could not be loaded (${res.status})`);
    cache.set(set.id, new Uint8Array(await res.arrayBuffer()));
  }
  return cache.get(set.id);
}

/** Dropdown with an empty "select" entry and the current value kept even if it is not in the list. */
function Pick({ label, value, onChange, options, empty = 'Select…', fmt = (v) => v, hint, className = '' }) {
  const list = options.map((o) => (typeof o === 'string' ? { value: o, label: fmt(o) } : o));
  if (value && !list.some((o) => o.value === String(value))) list.unshift({ value: String(value), label: fmt(String(value)) });
  return (
    <Field label={label} hint={hint} className={className}>
      <select className="field" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
        {empty != null && <option value="">{empty}</option>}
        {list.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function GaDrawingsTab() {
  const { library, setLibrarySettings, addFiles, removeFile, files, notify, uid } = useStore();
  const [inp, setInp] = useState(load);
  const custom = library.settings.gaSets || [];
  const overrides = library.settings.gaOverrides || {};
  // library sets (with parts marked on this site) + uploaded sets (PDF in the cloud-synced library slot)
  const sets = useMemo(
    () => [
      ...DRAWING_SETS.map((s) => (overrides[s.id] ? { ...s, ...overrides[s.id] } : s)),
      ...custom.map((c) => ({ ...c, custom: true, bytes: files[slotOf(c.id)]?.[0]?.bytes || null })).filter((c) => c.bytes),
    ],
    [custom, overrides, files], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [editor, setEditor] = useState(null); // {initial, bytes, library}
  const upd = (patch) => setInp((f) => ({ ...f, ...patch }));
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(inp));
    } catch {
      /* ignore */
    }
  }, [inp]);

  const plan = useMemo(() => planSheets(inp, sets), [inp, sets]);
  const pick = plan.ga;
  const set = pick.set;
  const pnl = plan.panel; // where the panel / wiring sheets come from
  const swapPanel = !!pnl && pnl.set.id !== set.id;
  const sheetList = [
    ...set.pages.map((k) => ({ k, from: set })).filter((x) => !swapPanel || x.k === 'ga'),
    ...(swapPanel ? pnl.set.pages.filter((k) => k !== 'ga').map((k) => ({ k, from: pnl.set })) : []),
  ];
  const notes = [...pick.notes, ...(pnl ? pnl.notes : [])];
  const build = async () => buildGaDrawing(await setBytes(set), set, inp, swapPanel ? { set: pnl.set, bytes: await setBytes(pnl.set) } : null);
  const lines = titleLines(inp);
  const hasPv = TYPES[inp.type]?.family === 'booster';

  /* live preview */
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const urlRef = useRef(null);
  useEffect(() => {
    let stop = false;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const bytes = await build();
        if (stop) return;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        setPreview(urlRef.current);
        setErr('');
      } catch (e) {
        console.error(e);
        if (!stop) setErr(e.message || 'Drawing could not be built');
      } finally {
        if (!stop) setBusy(false);
      }
    }, 700);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [inp, set, pnl?.set]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => urlRef.current && URL.revokeObjectURL(urlRef.current), []);


  const fileName = `${safeName(gaFileName(inp))}.pdf`;

  const download = async () => {
    try {
      downloadBytes(await build(), fileName);
    } catch (e) {
      notify(e.message || 'Drawing could not be built', 'bad');
    }
  };

  const composed = pumpCount(inp.config) !== pumpCount(set.config) && canCompose(set);

  /** Save an uploaded set (new or edited) or the parts marked on a library set. */
  const saveSet = async (meta, bytes) => {
    if (editor?.library) {
      const { legend, parts } = meta;
      setLibrarySettings({ gaOverrides: { ...overrides, [editor.initial.id]: { legend, parts } } });
      notify('Marked parts saved for this library set');
      return;
    }
    const id = editor?.initial?.id || `u-${uid()}`;
    const { bytes: _b, custom: _c, file: _f, ...rec } = { ...meta, id }; // eslint-disable-line no-unused-vars
    const old = files[slotOf(id)] || [];
    if (!editor?.initial?.id || bytes !== editor.bytes) {
      for (const f of old) await removeFile(slotOf(id), f.id);
      await addFiles(slotOf(id), [{ name: `${rec.name || id}.pdf`, size: bytes.length, pages: rec.pages.length, bytes }]);
    }
    setLibrarySettings({ gaSets: [...custom.filter((c) => c.id !== id), rec] });
    upd({ setId: id });
    notify(`Drawing set "${rec.name}" saved`);
  };
  const deleteSet = async (c) => {
    if (!confirm(`Delete the drawing set "${c.name}"?`)) return;
    for (const f of files[slotOf(c.id)] || []) await removeFile(slotOf(c.id), f.id);
    setLibrarySettings({ gaSets: custom.filter((x) => x.id !== c.id) });
    if (inp.setId === c.id) upd({ setId: '' });
  };

  const typeOptions = Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label }));
  const inchFmt = (v) => `${v}"`;

  return (
    <div className="grid gap-5 xl:grid-cols-[440px_1fr]">
      <div className="space-y-5">
        <Card title="Pump set" icon={Layers}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Pick label="Application" value={inp.type} onChange={(v) => upd({ type: v, setId: '', panelSetId: '' })} options={typeOptions} empty={null} className="sm:col-span-2" />
            <Pick label="Pump type" value={inp.pumpType} onChange={(v) => upd({ pumpType: v, setId: '' })} options={Object.entries(PUMP_TYPES).map(([value, label]) => ({ value, label }))} empty="Any" />
            <Pick label="Configuration" value={inp.config} onChange={(v) => upd({ config: v, setId: '' })} options={CONFIGS} empty={null} />
            <TextField label="Pump name / model" value={inp.pumpName} onChange={(v) => upd({ pumpName: v })} placeholder="e.g. EVMS 10-6" />
            <Pick label="Motor rating" value={inp.kw} onChange={(v) => upd({ kw: v })} options={KW_OPTIONS} fmt={(v) => `${v} kW`} />
            <Pick
              label="Power supply"
              value={String(inp.phase)}
              onChange={(v) => upd({ phase: v })}
              empty={null}
              options={[
                { value: '3', label: '3 phase, 380/415 V, 50 Hz' },
                { value: '1', label: '1 phase, 220/240 V, 50 Hz' },
              ]}
            />
            <Pick label="Suction header" value={inp.suction} onChange={(v) => upd({ suction: v })} options={SIZE_OPTIONS} fmt={inchFmt} />
            <Pick label="Discharge header" value={inp.discharge} onChange={(v) => upd({ discharge: v })} options={SIZE_OPTIONS} fmt={inchFmt} />
            <Pick label="Manifold material" value={inp.material} onChange={(v) => upd({ material: v })} options={MATERIALS} empty={null} />
            {hasPv && <Pick label="Pressure vessel" value={inp.pv} onChange={(v) => upd({ pv: v })} options={PV_OPTIONS} fmt={(v) => `${v} litres`} empty="No vessel" />}
          </div>
        </Card>

        <Card title="Dimensions" icon={Ruler}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <TextField label="Length L (mm)" value={inp.L} onChange={(v) => upd({ L: v })} inputMode="decimal" />
            <TextField label="Width W (mm)" value={inp.W} onChange={(v) => upd({ W: v })} inputMode="decimal" />
            <TextField label="Height H (mm)" value={inp.H} onChange={(v) => upd({ H: v })} inputMode="decimal" />
            <TextField label="Weight (kg)" value={inp.weight} onChange={(v) => upd({ weight: v })} inputMode="decimal" />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Printed in an "Overall dimensions" table on the GA sheet. Where the drawing already shows dimension figures, those are replaced too.</p>
        </Card>

        <Card title="Project & title block" icon={FolderKanban}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Project name" value={inp.projectName} onChange={(v) => upd({ projectName: v })} className="sm:col-span-2" />
            <TextField label="Client / contractor" value={inp.client} onChange={(v) => upd({ client: v })} className="sm:col-span-2" />
            <TextField label="Ref drawing no." value={inp.refNo} onChange={(v) => upd({ refNo: v })} placeholder="GL-FE-26-…" />
            <TextField label="Job no." value={inp.jobNo} onChange={(v) => upd({ jobNo: v })} />
            <Pick label="Quantity (sets)" value={inp.qty} onChange={(v) => upd({ qty: v })} options={QTY_OPTIONS} empty={null} />
            <Field label="Date">
              <input type="date" className="field" value={inp.date} onChange={(e) => upd({ date: e.target.value })} />
            </Field>
            <TextField label="Drawn by" value={inp.drawnBy} onChange={(v) => upd({ drawnBy: v })} hint="Empty = keep the name on the drawing" />
            <TextField label="Checked by" value={inp.checkedBy} onChange={(v) => upd({ checkedBy: v })} />
            <TextField label="Approved by" value={inp.approvedBy} onChange={(v) => upd({ approvedBy: v })} />
          </div>
          <Field label="Drawing title (up to 3 lines)" hint="Generated from the inputs – type here to write your own title." className="mt-3">
            <textarea className="field min-h-[74px] font-mono text-xs" value={inp.titleOverride || lines.join('\n')} onChange={(e) => upd({ titleOverride: e.target.value })} />
          </Field>
          {inp.titleOverride && (
            <button className="btn-ghost mt-1 text-xs" onClick={() => upd({ titleOverride: '' })}>
              <RotateCcw size={13} /> Back to automatic title
            </button>
          )}
        </Card>
      </div>

      <div className="space-y-5">
        <Card
          title="Drawing from the library"
          icon={DraftingCompass}
          actions={
            <>
              <button className="btn-primary text-xs" onClick={download}>
                <FileDown size={14} /> Download PDF
              </button>
            </>
          }
        >
          <div className="space-y-2">
            <Field label="General arrangement from">
              <select className="field" value={inp.setId} onChange={(e) => upd({ setId: e.target.value })}>
                <option value="">Automatic – {setLabel(pick.ranked[0].set)}</option>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.custom ? `★ ${s.name} – ` : ''}
                    {setLabel(s)}
                  </option>
                ))}
              </select>
            </Field>
            {plan.panels.length > 0 && (
              <Field label="Panel & wiring sheets from">
                <select className="field" value={inp.panelSetId || ''} onChange={(e) => upd({ panelSetId: e.target.value })}>
                  <option value="">Automatic – {pnl ? setLabel(pnl.set) : 'none'}</option>
                  {plan.panels.map((r) => (
                    <option key={r.set.id} value={r.set.id}>
                      {r.set.custom ? `★ ${r.set.name} – ` : ''}
                      {setLabel(r.set)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
              {sheetList.map((p, i) => (
                <span key={i} className="rounded-full border border-line px-2 py-0.5" title={p.from.name || p.from.id}>
                  {i + 1}. {PAGE_LABEL[p.k]}
                  {swapPanel && <span className="text-slate-500"> · {p.from === set ? 'GA set' : 'panel set'}</span>}
                </span>
              ))}
            </div>
          </div>
          {composed && (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              <Copy size={14} className="mt-0.5 shrink-0" />
              <span>
                GA sheet built from library parts: the {pumpCount(set.config)}-pump drawing ({set.config}) is redrawn with {pumpCount(inp.config)} pumps using the same pump unit.
              </span>
            </p>
          )}
          {swapPanel && (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              <Copy size={14} className="mt-0.5 shrink-0" />
              <span>Panel and wiring sheets taken from the {PANEL_KINDS[panelKind(pnl.set.type)]} set ({pnl.set.config}, {pnl.set.kw} kW) to match the selected panel.</span>
            </p>
          )}
          {pick.exact && (!pnl || pnl.exact) ? (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-emerald-300">
              <CheckCircle2 size={14} /> Library drawing matches the application, panel and configuration. Title block, legend sizes and dimensions are updated from your inputs.
            </p>
          ) : (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                No exact drawing in the library – using the closest sheets ({notes.join(', ')}). The title block and sizes follow your inputs, but check the graphics before issuing.
              </span>
            </p>
          )}
          {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
        </Card>

        <Card
          title={`Drawing library (${DRAWING_SETS.length} standard + ${custom.length} added)`}
          icon={Library}
          actions={
            <button className="btn-primary text-xs" onClick={() => setEditor({ initial: null, bytes: null })}>
              <Plus size={14} /> Add drawing set
            </button>
          }
        >
          <p className="text-[11px] text-slate-400">
            Add your own GA / wiring drawing sets (Greenland title block) for more configurations – they are matched like the standard sets and synced to the cloud when signed in. Mark the pump unit on a drawing and other numbers of pumps are built from it.
          </p>
          {custom.length > 0 && (
            <div className="mt-3 divide-y divide-line rounded-xl border border-line">
              {custom.map((c) => (
                <div key={c.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-100">{c.name}</div>
                    <div className="truncate text-slate-500">{setLabel(c)}{!files[slotOf(c.id)]?.length ? ' · PDF not on this computer yet' : ''}</div>
                  </div>
                  <button className="btn-ghost !p-1" title="Edit" onClick={() => setEditor({ initial: c, bytes: files[slotOf(c.id)]?.[0]?.bytes || null })}>
                    <Pencil size={14} />
                  </button>
                  <button className="btn-ghost !p-1 hover:!text-red-400" title="Delete" onClick={() => deleteSet(c)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {!set.custom && set.pages.includes('ga') && (
            <button className="btn-ghost mt-2 text-xs" onClick={async () => setEditor({ initial: set, bytes: await setBytes(set), library: true })}>
              <Pencil size={13} /> Mark parts on the selected standard set{canCompose(set) ? ' (marked)' : ''}
            </button>
          )}
        </Card>

        <Card
          title={busy ? 'Preview – updating…' : 'Preview'}
          icon={DraftingCompass}
          bodyClass="p-0"
          actions={
            preview && (
              <a className="btn-ghost text-xs" href={preview} target="_blank" rel="noreferrer">
                <ExternalLink size={13} /> Open in new tab
              </a>
            )
          }
        >
          {preview ? (
            <iframe title="GA drawing preview" src={`${preview}#view=FitH`} className="h-[78vh] w-full rounded-b-2xl bg-white" />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">
              <LoaderCircle size={16} className="mr-2 animate-spin" /> Building drawing…
            </div>
          )}
        </Card>
      </div>
      {editor && <SetEditor open onClose={() => setEditor(null)} initial={editor.initial} bytes={editor.bytes} library={editor.library} onSave={saveSet} />}
    </div>
  );
}
