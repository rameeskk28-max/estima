import { useEffect, useMemo, useRef, useState } from 'react';
import { DraftingCompass, FileDown, PackagePlus, TriangleAlert, CheckCircle2, LoaderCircle, Ruler, FolderKanban, Layers, RotateCcw, ExternalLink } from 'lucide-react';
import { useStore } from '../../store.jsx';
import { Card, Field, TextField, SelectField, downloadBytes, safeName } from '../../components/ui.jsx';
import { APPS, PANELS, CONFIGS, DRAWING_SETS, PAGE_LABEL, defaultGaInputs, pickSet, setLabel, titleLines, buildGaDrawing, gaFileName } from '../../lib/gaDrawings.js';

const KEY = 'gl-ga-drawings-v1';
const GA_ENTRY_TITLE = 'GENERAL ARRANGEMENT & WIRING DRAWINGS';
const SIZES = ['0.75', '1', '1.25', '1.5', '2', '2.5', '3', '4', '5', '6'];

const load = () => {
  try {
    return { ...defaultGaInputs(), ...(JSON.parse(localStorage.getItem(KEY)) || {}) };
  } catch {
    return defaultGaInputs();
  }
};

const cache = new Map();
async function setBytes(set) {
  if (!cache.has(set.id)) {
    const res = await fetch(`${import.meta.env.BASE_URL}${set.file}`);
    if (!res.ok) throw new Error(`Drawing ${set.id} could not be loaded (${res.status})`);
    cache.set(set.id, new Uint8Array(await res.arrayBuffer()));
  }
  return cache.get(set.id);
}

/** Text input with a list of common pipe sizes (inches). */
function InchField({ label, value, onChange }) {
  const id = `inch-${label.replace(/\W/g, '')}`;
  return (
    <Field label={label}>
      <div className="relative">
        <input className="field pr-10" list={id} inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value.replace(/["”]/g, ''))} placeholder="e.g. 2" />
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-slate-500">inch</span>
        <datalist id={id}>
          {SIZES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
    </Field>
  );
}

export function GaDrawingsTab() {
  const { project, entries, setEntries, addFiles, files, notify, uid } = useStore();
  const [inp, setInp] = useState(() => {
    const s = load();
    return { ...s, projectName: s.projectName || project.projectName || '', client: s.client || project.client || '' };
  });
  const upd = (patch) => setInp((f) => ({ ...f, ...patch }));
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(inp));
    } catch {
      /* ignore */
    }
  }, [inp]);

  const pick = useMemo(() => pickSet(inp), [inp]);
  const set = pick.set;
  const lines = titleLines(inp);
  const isBooster = inp.app === 'booster';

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
        const bytes = await buildGaDrawing(await setBytes(set), set, inp);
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
  }, [inp, set]);
  useEffect(() => () => urlRef.current && URL.revokeObjectURL(urlRef.current), []);

  const build = async () => buildGaDrawing(await setBytes(set), set, inp);
  const fileName = `${safeName(gaFileName(inp))}.pdf`;

  const download = async () => {
    try {
      downloadBytes(await build(), fileName);
    } catch (e) {
      notify(e.message || 'Drawing could not be built', 'bad');
    }
  };

  const addToSubmittal = async () => {
    try {
      const bytes = await build();
      let entry = entries.find((e) => e.gaDrawings);
      if (!entry) {
        entry = { id: uid(), title: GA_ENTRY_TITLE, kind: 'upload', include: true, gaDrawings: true };
        // after the last technical-literature section, else before previous approvals, else at the end
        const lastTech = entries.map((e) => e.kind).lastIndexOf('technical');
        const at = lastTech >= 0 ? lastTech + 1 : entries.length;
        setEntries((l) => [...l.slice(0, at), entry, ...l.slice(at)]);
      }
      const same = (files[entry.id] || []).some((f) => f.name === fileName);
      await addFiles(entry.id, [{ name: same ? fileName.replace(/\.pdf$/, `_${(files[entry.id] || []).length + 1}.pdf`) : fileName, size: bytes.length, pages: set.pages.length, bytes }]);
      notify(`Added to the submittal – section "${entry.title}"`);
    } catch (e) {
      notify(e.message || 'Could not add to the submittal', 'bad');
    }
  };

  const appOptions = Object.entries(APPS).map(([value, a]) => ({ value, label: a.label }));
  const panelOptions = Object.entries(PANELS).map(([value, label]) => ({ value, label }));
  const configOptions = CONFIGS.map((c) => ({ value: c, label: c.replace('D', ' duty').replace('+', ' + ').replace(/(\d)S\/A/, '$1 standby/assist').replace(/(\d)S$/, '$1 standby') }));

  return (
    <div className="grid gap-5 xl:grid-cols-[440px_1fr]">
      <div className="space-y-5">
        <Card title="Pump set" icon={Layers}>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Application" value={inp.app} onChange={(v) => upd({ app: v, setId: '' })} options={appOptions} />
            <SelectField label="Control panel" value={inp.panel} onChange={(v) => upd({ panel: v, setId: '' })} options={panelOptions} />
            <SelectField label="Configuration" value={inp.config} onChange={(v) => upd({ config: v, setId: '' })} options={configOptions} />
            <TextField label="Pump name / model" value={inp.pumpName} onChange={(v) => upd({ pumpName: v })} placeholder="e.g. EVMS 10-6" />
            <TextField label="Motor rating (kW)" value={inp.kw} onChange={(v) => upd({ kw: v })} inputMode="decimal" placeholder="e.g. 2.2" />
            <SelectField
              label="Power supply"
              value={String(inp.phase)}
              onChange={(v) => upd({ phase: v })}
              options={[
                { value: '3', label: '3 phase, 380/415 V, 50 Hz' },
                { value: '1', label: '1 phase, 220/240 V, 50 Hz' },
              ]}
            />
            <InchField label="Suction header" value={inp.suction} onChange={(v) => upd({ suction: v })} />
            <InchField label="Discharge header" value={inp.discharge} onChange={(v) => upd({ discharge: v })} />
            <SelectField
              label="Manifold material"
              value={inp.material}
              onChange={(v) => upd({ material: v })}
              options={[
                { value: 'SS', label: 'SS (stainless steel)' },
                { value: 'SS 304', label: 'SS 304' },
                { value: 'SS 316', label: 'SS 316' },
                { value: 'GI', label: 'GI' },
                { value: 'uPVC', label: 'uPVC' },
              ]}
            />
            {isBooster && <TextField label="Pressure vessel (litres)" value={inp.pv} onChange={(v) => upd({ pv: v })} inputMode="decimal" placeholder="e.g. 100" />}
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
            <TextField label="Quantity" value={inp.qty} onChange={(v) => upd({ qty: v })} />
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
              <button className="btn-ghost text-xs" onClick={addToSubmittal}>
                <PackagePlus size={14} /> Add to Submittal
              </button>
              <button className="btn-primary text-xs" onClick={download}>
                <FileDown size={14} /> Download PDF
              </button>
            </>
          }
        >
          <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
            <Field label="Drawing set">
              <select className="field" value={inp.setId} onChange={(e) => upd({ setId: e.target.value })}>
                <option value="">Automatic – {setLabel(pick.ranked[0].set)}</option>
                {DRAWING_SETS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {setLabel(s)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-400">
              {set.pages.map((p, i) => (
                <span key={i} className="rounded-full border border-line px-2 py-0.5">
                  {i + 1}. {PAGE_LABEL[p]}
                </span>
              ))}
            </div>
          </div>
          {pick.exact ? (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-emerald-300">
              <CheckCircle2 size={14} /> Library drawing matches the application, panel and configuration. Title block, legend sizes and dimensions are updated from your inputs.
            </p>
          ) : (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>
                No exact drawing in the library – using the closest set ({pick.notes.join(', ')}). The title block and sizes follow your inputs, but check the graphics before issuing.
              </span>
            </p>
          )}
          {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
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
    </div>
  );
}
