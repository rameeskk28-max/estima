import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, BookMarked, LoaderCircle, RefreshCw, FileDown, FileSpreadsheet, Upload, Plus, Trash2, TriangleAlert, CheckCircle2, ClipboardPaste, ListChecks, ScanText, Eraser, ImageUp, Layers3 } from 'lucide-react';
import { useStore } from '../../store.jsx';
import { brandLogoBytes } from '../../brand.js';
import { Card, Field, TextField, downloadBytes, safeName } from '../../components/ui.jsx';
import { FileSlot } from '../../components/FileSlot.jsx';
import { getParsed, putParsed } from '../../lib/selector/cache.js';
import { findModel, outputRows, modelCategory, kwFromName, CATEGORIES, arrangement, APPLICATIONS, seriesList } from '../../lib/finder/match.js';
import { dutiesFromTable, parseDelimited, TEMPLATE_HEADERS } from '../../lib/finder/schedule.js';
import { OUT_COLS } from '../../lib/finder/finderPdf.js';

// Independent section under the Selector menu: own model library slot and own saved state.
const SLOT = 'lib-modelfinder';
const KEY = 'gl-model-finder-v1';
const uid = () => Math.random().toString(36).slice(2, 10);
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.duties) return s;
  } catch {
    /* ignore */
  }
  return { duties: [], picks: {}, defaults: { application: '', series: '' }, meta: { project: '', ref: '', by: '', source: '' } };
};

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

const FLOW_UNITS = { 'l/s': 'L/s', 'm3/h': 'm³/h', gpm: 'US gpm', 'l/min': 'L/min' };
const HEAD_UNITS = { m: 'm', bar: 'bar', kpa: 'kPa', ft: 'ft' };
const blankDuty = () => ({ id: uid(), tag: '', location: '', service: '', type: '', flow: null, flowUnit: 'l/s', flowIsTotal: false, head: null, headUnit: 'm', duty: 1, standby: 1, assist: 0, kw: null, kwIsTotal: false, remarks: '' });

export function FinderTab() {
  const { files, notify } = useStore();
  const [st, setSt] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {
      /* quota */
    }
  }, [st]);
  const setDuties = (fn) => setSt((s) => ({ ...s, duties: typeof fn === 'function' ? fn(s.duties) : fn }));
  const updDuty = (id, patch) => setDuties((l) => l.map((d) => (d.id === id ? { ...d, ...patch, check: patch.flow !== undefined || patch.head !== undefined ? '' : d.check } : d)));
  const setMeta = (patch) => setSt((s) => ({ ...s, meta: { ...s.meta, ...patch } }));

  /* ---------- model library ---------- */
  const libFiles = useMemo(() => files[SLOT] || [], [files]);
  const [cats, setCats] = useState({});
  const [reading, setReading] = useState({});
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
        if (!data.models.length) throw new Error('No pump duty tables found in this PDF');
        await putParsed(f.id, data);
        notify(`${f.name}: ${data.models.length} models stored`);
      }
      setCats((c) => ({ ...c, [f.id]: { ...data, id: f.id } }));
    } catch (e) {
      console.error(e);
      setCats((c) => ({ ...c, [f.id]: { error: e.message || 'Could not read this PDF' } }));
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
      for (const f of libFiles) if (!cats[f.id] && f.bytes) await readOne(f);
    })();
    setCats((c) => Object.fromEntries(Object.entries(c).filter(([id]) => libFiles.some((f) => f.id === id))));
  }, [libFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = useMemo(() => libFiles.map((f) => cats[f.id]).filter((c) => c && !c.error), [libFiles, cats]);
  const stats = useMemo(() => {
    const n = {};
    for (const c of ready) for (const m of c.models) {
      const k = modelCategory(m, c);
      if (k) n[k] = (n[k] || 0) + 1;
    }
    return n;
  }, [ready]);

  /* ---------- duty input ---------- */
  const [busy, setBusy] = useState(null); // {msg, frac}
  const pdfRef = useRef(null);
  const xlsRef = useRef(null);
  const [paste, setPaste] = useState('');
  const addDuties = (list, source) => {
    const rows = list.map((d) => ({ ...blankDuty(), ...d, id: uid() }));
    setSt((s) => ({ ...s, duties: [...s.duties, ...rows], meta: { ...s.meta, source: s.meta.source || source } }));
    return rows.length;
  };
  const readPdf = async (file) => {
    if (!file) return;
    setBusy({ msg: 'Opening the schedule…', frac: 0 });
    try {
      const [pdfjs, { readSchedulePdf }] = await Promise.all([loadPdfjs(), import('../../lib/finder/readSchedule.js')]);
      const list = await readSchedulePdf(new Uint8Array(await file.arrayBuffer()), pdfjs, (msg, frac) => setBusy({ msg, frac }));
      const n = addDuties(list, file.name.replace(/\.pdf$/i, ''));
      const flagged = list.filter((d) => d.check).length;
      notify(n ? `${n} duty points read${flagged ? ` – ${flagged} to check` : ''}. Please check them against the schedule.` : 'No pump schedule table found in this PDF', n ? 'ok' : 'bad');
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not read this schedule', 'bad');
    } finally {
      setBusy(null);
      if (pdfRef.current) pdfRef.current.value = '';
    }
  };
  const imgRef = useRef(null);
  const readImage = async (blob, name = 'screenshot') => {
    if (!blob) return;
    setBusy({ msg: 'Reading the screenshot…', frac: 0 });
    try {
      const { readScheduleImage } = await import('../../lib/finder/readSchedule.js');
      const list = await readScheduleImage(blob, (msg, frac) => setBusy({ msg, frac }));
      const n = addDuties(list, name);
      const flagged = list.filter((d) => d.check).length;
      notify(n ? `${n} duty points read from the ${name}${flagged ? ` – ${flagged} to check` : ''}. Please check them.` : 'No table with Flow and Head columns found in the image', n ? 'ok' : 'bad');
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not read this image', 'bad');
    } finally {
      setBusy(null);
      if (imgRef.current) imgRef.current.value = '';
    }
  };
  /** Tab-separated rows (copied Excel cells) with a Flow and a Head column → duties. Returns the row count. */
  const pasteTableText = (text) => {
    if (!/\t/.test(text) || text.trim().split('\n').length < 2) return 0;
    const list = dutiesFromTable(parseDelimited(text));
    if (!list.length) return 0;
    const n = addDuties(list, 'pasted Excel cells');
    notify(`${n} rows added from the copied cells`);
    return n;
  };
  // one-click paste: read the clipboard (the browser may ask once for permission) – copied cells as text, screenshots as image
  const pasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.read) throw new Error('This browser cannot read the clipboard from a button – click the dashed box and press Ctrl+V');
      const items = await navigator.clipboard.read();
      for (const it of items) {
        if (it.types.includes('text/plain') && pasteTableText(await (await it.getType('text/plain')).text())) return;
      }
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) return readImage(await it.getType(type), 'pasted screenshot');
      }
      notify('No screenshot in the clipboard – copy one first (Win+Shift+S), then click Paste screenshot', 'bad');
    } catch (e) {
      notify(e.name === 'NotAllowedError' ? 'Clipboard access was blocked – click the dashed box and press Ctrl+V instead' : e.message, 'bad');
    }
  };
  // Ctrl+V a screenshot anywhere on this page (also inside the text boxes)
  useEffect(() => {
    const onPaste = (e) => {
      // cells copied from Excel come as text too (exact, no OCR) – add them straight away
      const text = e.clipboardData?.getData('text/plain') || '';
      if (pasteTableText(text)) {
        e.preventDefault();
        return;
      }
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      readImage(item.getAsFile(), 'pasted screenshot');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const readSheet = async (file) => {
    if (!file) return;
    try {
      let rows;
      if (/\.xlsx$/i.test(file.name)) {
        const { readXlsx } = await import('../../lib/finder/xlsx.js');
        rows = readXlsx(new Uint8Array(await file.arrayBuffer()));
      } else rows = parseDelimited(await file.text());
      const n = addDuties(dutiesFromTable(rows), file.name.replace(/\.(xlsx|csv|txt)$/i, ''));
      notify(n ? `${n} duty points read from ${file.name}` : 'No columns named Flow and Head found – use the template', n ? 'ok' : 'bad');
    } catch (e) {
      notify(e.message || 'Could not read this file', 'bad');
    } finally {
      if (xlsRef.current) xlsRef.current.value = '';
    }
  };
  const readPaste = () => {
    const rows = parseDelimited(paste);
    let list = dutiesFromTable(rows);
    if (!list.length && rows.length) list = dutiesFromTable([TEMPLATE_HEADERS, ...rows]); // pasted without a header: template column order
    const n = addDuties(list, 'pasted rows');
    notify(n ? `${n} rows added` : 'Nothing recognised – paste rows with Flow and Head columns', n ? 'ok' : 'bad');
    if (n) setPaste('');
  };
  const downloadTemplate = async () => {
    const { writeXlsx } = await import('../../lib/finder/xlsx.js');
    downloadBytes(
      writeXlsx([TEMPLATE_HEADERS, ['BP-01', 'Basement 1 pump room', 'Domestic cold water booster', 'Vertical multistage', 3.5, 48, 2, 1, ''], ['SP-01', 'Basement 2', 'Sewage', 'Submersible', 4, 12, 1, 1, '']], { widths: [12, 22, 30, 22, 10, 10, 7, 8, 24] }),
      'Duty_points_template.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  };

  /* ---------- selection ---------- */
  const defaults = st.defaults || { application: '', series: '' };
  const series = useMemo(() => seriesList(ready), [ready]);
  const withDefaults = (d) => ({ ...d, application: d.application || defaults.application || undefined, series: d.series || defaults.series || undefined });
  const results = useMemo(() => st.duties.map((d) => (ready.length ? findModel(ready, withDefaults(d)) : { note: 'no model library' })), [st.duties, ready, defaults.application, defaults.series]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => outputRows(st.duties, results, st.picks), [st.duties, results, st.picks]);
  const found = results.filter((r) => r.best).length;

  /* ---------- output ---------- */
  const meta = { ...st.meta, date: new Date().toLocaleDateString('en-GB') };
  const name = safeName(`Pump_selection_${st.meta.project || st.meta.source || 'schedule'}`);
  const pdf = async () => {
    setBusy({ msg: 'Building PDF…' });
    try {
      const { buildFinderPdf } = await import('../../lib/finder/finderPdf.js');
      downloadBytes(await buildFinderPdf(rows, meta, await brandLogoBytes()), `${name}.pdf`);
    } catch (e) {
      notify(e.message || 'Could not build the PDF', 'bad');
    } finally {
      setBusy(null);
    }
  };
  const xlsx = async () => {
    const { writeXlsx } = await import('../../lib/finder/xlsx.js');
    const cols = OUT_COLS.filter((c) => c.k !== 'no');
    const head = ['S.No', ...cols.map((c) => c.label.replace('CONFIG.', 'CONFIGURATION'))];
    const body = rows.map((r) => [r.no, ...cols.map((c) => (['flow', 'head', 'kw', 'hq'].includes(c.k) && r[c.k] !== '' ? Number(r[c.k]) : r[c.k]))]);
    const title = [`PUMP SELECTION SCHEDULE – FRANKLIN ELECTRIC`, `Project: ${st.meta.project || '–'}   Schedule: ${st.meta.source || '–'}   Date: ${meta.date}`];
    downloadBytes(writeXlsx([head, ...body], { sheet: 'Selection', title, widths: [6, 14, 34, 24, 10, 9, 11, 34, 20, 9, 10, 40] }), `${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };

  return (
    <div className="space-y-5">
      <Card title="Franklin Electric model library" icon={BookMarked}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs text-slate-400">
              Upload the Franklin Electric price list and general catalogues (PDF) once. Every model with its duty table and application range is stored – no prices are used. Saved in this browser and synced to the cloud when signed in.
            </p>
            <FileSlot slotId={SLOT} label="Attach price list / catalogue PDFs" />
          </div>
          <div className="space-y-2">
            {!libFiles.length && <p className="text-sm text-slate-500">No model library yet.</p>}
            {libFiles.map((f) => {
              const c = cats[f.id];
              const prog = reading[f.id];
              return (
                <div key={f.id} className="flex items-center gap-2 rounded-xl border border-line bg-ink-950/40 px-3 py-2 text-xs">
                  {prog ? <LoaderCircle size={15} className="shrink-0 animate-spin text-amber-400" /> : c?.error ? <TriangleAlert size={15} className="shrink-0 text-red-400" /> : <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-100">{f.name}</div>
                    <div className={c?.error ? 'text-red-300' : 'text-slate-500'}>{prog || c?.error || (c ? `${c.models.length} models` : 'Waiting…')}</div>
                  </div>
                  <button className="btn-ghost !p-1" title="Read again" onClick={() => readOne(f, true)} disabled={!!prog}>
                    <RefreshCw size={14} />
                  </button>
                </div>
              );
            })}
            {ready.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                {Object.entries(CATEGORIES).map(([k, l]) => (
                  <span key={k} className={`rounded-full border px-2 py-0.5 ${stats[k] ? 'border-line text-slate-300' : 'border-line/50 text-slate-600'}`}>
                    {l}: {stats[k] || 0}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      <Card
        title="Duty points"
        icon={ListChecks}
        actions={
          busy && (
            <span className="flex items-center gap-1.5 text-xs text-amber-300">
              <LoaderCircle size={13} className="animate-spin" /> {busy.msg}
            </span>
          )
        }
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-line bg-ink-950/40 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <ScanText size={15} className="text-brand-400" /> Consultant schedule (PDF)
            </div>
            <p className="mb-2 text-[11px] text-slate-400">Pump schedule tables are read cell by cell (OCR for scanned / plotted sheets). Takes a minute or two for a full sheet – check the rows afterwards.</p>
            <label className={`btn-primary w-full cursor-pointer justify-center ${busy ? 'pointer-events-none opacity-60' : ''}`}>
              <Upload size={15} /> Upload schedule PDF
              <input ref={pdfRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => readPdf(e.target.files?.[0])} />
            </label>
            {busy?.frac != null && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800">
                <div className="h-full bg-brand-500 transition-all" style={{ width: `${Math.round(busy.frac * 100)}%` }} />
              </div>
            )}
          </div>
          <div className="rounded-xl border border-line bg-ink-950/40 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <ImageUp size={15} className="text-brand-400" /> Screenshot
            </div>
            <div
              tabIndex={0}
              role="button"
              aria-label="Paste or drop a screenshot here"
              onClick={(e) => e.currentTarget.focus()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('image/'));
                if (f) readImage(f, 'screenshot');
              }}
              className={`mb-2 flex min-h-[64px] cursor-text flex-col items-center justify-center rounded-lg border-2 border-dashed border-brand-500/40 px-2 text-center text-[11px] text-slate-300 outline-none focus:border-brand-400 focus:bg-brand-500/10 ${busy ? 'pointer-events-none opacity-60' : ''}`}
            >
              <ClipboardPaste size={16} className="mb-0.5 text-brand-400" />
              Click here and press <b>Ctrl+V</b> (or drop an image)
            </div>
            <div className="flex gap-2">
              <button className="btn-primary flex-1 justify-center" disabled={!!busy} onClick={pasteFromClipboard}>
                <ClipboardPaste size={15} /> Paste screenshot
              </button>
              <label className={`btn-secondary cursor-pointer justify-center ${busy ? 'pointer-events-none opacity-60' : ''}`} title="Upload an image file">
                <Upload size={15} />
                <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={(e) => readImage(e.target.files?.[0], 'screenshot')} />
              </label>
            </div>
            <p className="mt-1.5 text-[10px] text-slate-500">Copy a screenshot (Win+Shift+S, Snipping Tool, WhatsApp "Copy") – then Paste screenshot, or Ctrl+V anywhere on this page.</p>
          </div>
          <div className="rounded-xl border border-line bg-ink-950/40 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <FileSpreadsheet size={15} className="text-brand-400" /> Excel / CSV
            </div>
            <p className="mb-2 text-[11px] text-slate-400">Columns found by name: Tag, Location, Service, Type, Flow (L/s, m³/h…), Head (m, bar…), Duty, Standby, Remarks.</p>
            <div className="flex gap-2">
              <label className="btn-secondary flex-1 cursor-pointer justify-center">
                <Upload size={15} /> Upload .xlsx / .csv
                <input ref={xlsRef} type="file" accept=".xlsx,.csv,.txt" className="hidden" onChange={(e) => readSheet(e.target.files?.[0])} />
              </label>
              <button className="btn-ghost text-xs" onClick={downloadTemplate}>
                Template
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-line bg-ink-950/40 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <ClipboardPaste size={15} className="text-brand-400" /> Paste or type
            </div>
            <textarea className="field min-h-[58px] font-mono text-[11px]" placeholder="Paste rows from Excel (with a header row, or in the template column order)" value={paste} onChange={(e) => setPaste(e.target.value)} />
            <div className="mt-2 flex gap-2">
              <button className="btn-secondary flex-1" disabled={!paste.trim()} onClick={readPaste}>
                <ClipboardPaste size={15} /> Add pasted rows
              </button>
              <button className="btn-ghost text-xs" onClick={() => addDuties([{}], 'typed')}>
                <Plus size={14} /> Row
              </button>
            </div>
          </div>
        </div>
      </Card>

      <Card
        title={st.duties.length ? `Selection (${found} of ${st.duties.length} duties matched)` : 'Selection'}
        icon={Search}
        bodyClass="p-0"
        actions={
          st.duties.length > 0 && (
            <button className="btn-ghost text-xs hover:!text-red-400" onClick={() => confirm('Clear all duty points?') && setSt((s) => ({ ...s, duties: [], picks: {}, meta: { ...s.meta, source: '' } }))}>
              <Eraser size={13} /> Clear
            </button>
          )
        }
      >
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Layers3 size={14} className="text-brand-400" /> Apply to all rows
          </span>
          <Field label="Application (price list)" className="min-w-[260px]">
            <select className="field !py-1 text-xs" value={defaults.application} onChange={(e) => setSt((s) => ({ ...s, defaults: { ...defaults, application: e.target.value } }))}>
              <option value="">Any – from the pump type</option>
              {Object.entries(APPLICATIONS).map(([k, a]) => (
                <option key={k} value={k}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Series" className="min-w-[200px]">
            <select className="field !py-1 text-xs" value={defaults.series} onChange={(e) => setSt((s) => ({ ...s, defaults: { ...defaults, series: e.target.value } }))}>
              <option value="">Any series</option>
              {series.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.id} – {CATEGORIES[x.category] || ''}
                </option>
              ))}
            </select>
          </Field>
          <p className="text-[11px] text-slate-500">A row's own Application / Series overrides these.</p>
        </div>
        {!st.duties.length ? (
          <p className="p-4 text-sm text-slate-500">Add duty points above – each row gets the Franklin model of the specified type with the smallest motor meeting the duty, alternatives selectable.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-xs">
              <thead className="bg-ink-900/60 text-[10px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2">Tag</th>
                  <th className="px-2 py-2">Service / location</th>
                  <th className="px-2 py-2">Type</th>
                  <th className="px-2 py-2">Flow</th>
                  <th className="px-2 py-2">Head</th>
                  <th className="px-2 py-2">D / S</th>
                  <th className="px-2 py-2">Per pump</th>
                  <th className="px-2 py-2">Selected model</th>
                  <th className="px-2 py-2 text-right">kW</th>
                  <th className="px-2 py-2 text-right">H@Q</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {st.duties.map((d, i) => {
                  const r = results[i] || {};
                  const opts = [r.best, ...(r.alternatives || [])].filter(Boolean);
                  const sel = opts.find((x) => x.model.name === st.picks[d.id]) || r.best;
                  return (
                    <tr key={d.id} className="border-t border-line align-top">
                      <td className="px-2 py-1.5">
                        <input className="field !w-28 !py-1 text-xs font-semibold" value={d.tag} onChange={(e) => updDuty(d.id, { tag: e.target.value })} />
                      </td>
                      <td className="px-2 py-1.5">
                        <input className="field !w-52 !py-1 text-xs" value={d.service} placeholder="Service" onChange={(e) => updDuty(d.id, { service: e.target.value })} />
                        <input className="field mt-1 !w-52 !py-1 text-[11px]" value={d.location} placeholder="Location" onChange={(e) => updDuty(d.id, { location: e.target.value })} />
                      </td>
                      <td className="px-2 py-1.5">
                        <input className="field !w-56 !py-1 text-xs" value={d.type} onChange={(e) => updDuty(d.id, { type: e.target.value })} />
                        <select className="field mt-1 !w-56 !py-1 text-[11px]" value={d.category || ''} onChange={(e) => updDuty(d.id, { category: e.target.value || undefined })}>
                          <option value="">Pump type: from text{r.category ? ` (${CATEGORIES[r.category]})` : ''}</option>
                          {Object.entries(CATEGORIES).map(([k, l]) => (
                            <option key={k} value={k}>
                              {l}
                            </option>
                          ))}
                        </select>
                        <select className="field mt-1 !w-56 !py-1 text-[11px]" value={d.application || ''} onChange={(e) => updDuty(d.id, { application: e.target.value || undefined })}>
                          <option value="">Application: {defaults.application ? APPLICATIONS[defaults.application].label : 'any'}</option>
                          {Object.entries(APPLICATIONS).map(([k, a]) => (
                            <option key={k} value={k}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                        <select className="field mt-1 !w-56 !py-1 text-[11px]" value={d.series || ''} onChange={(e) => updDuty(d.id, { series: e.target.value || undefined })}>
                          <option value="">Series: {defaults.series || 'any'}</option>
                          {series
                            .filter((x) => !(d.application || defaults.application) || APPLICATIONS[d.application || defaults.application].series.includes(x.id))
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.id} – {CATEGORIES[x.category] || ''}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <input className={`field !w-16 !py-1 text-xs ${d.check ? '!border-amber-500' : ''}`} inputMode="decimal" value={d.flow ?? ''} onChange={(e) => updDuty(d.id, { flow: e.target.value === '' ? null : Number(e.target.value) })} />
                          <select className="field !w-[68px] !px-1 !py-1 text-[11px]" value={d.flowUnit} onChange={(e) => updDuty(d.id, { flowUnit: e.target.value })}>
                            {Object.entries(FLOW_UNITS).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                        <label className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                          <input type="checkbox" checked={!!d.flowIsTotal} onChange={(e) => updDuty(d.id, { flowIsTotal: e.target.checked })} /> total of duty pumps
                        </label>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <input className={`field !w-16 !py-1 text-xs ${d.check ? '!border-amber-500' : ''}`} inputMode="decimal" value={d.head ?? ''} onChange={(e) => updDuty(d.id, { head: e.target.value === '' ? null : Number(e.target.value) })} />
                          <select className="field !w-[58px] !px-1 !py-1 text-[11px]" value={d.headUnit} onChange={(e) => updDuty(d.id, { headUnit: e.target.value })}>
                            {Object.entries(HEAD_UNITS).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <input className="field !w-10 !px-1 !py-1 text-center text-xs" title="Duty" value={d.duty ?? ''} onChange={(e) => updDuty(d.id, { duty: Number(e.target.value) || 0 })} />
                          <input className="field !w-10 !px-1 !py-1 text-center text-xs" title="Standby" value={d.standby ?? ''} onChange={(e) => updDuty(d.id, { standby: Number(e.target.value) || 0 })} />
                        </div>
                        <div className="mt-1 text-[10px] text-slate-500">{arrangement(d)}{d.kw ? ` · ${d.kw} kW${d.kwIsTotal ? ' total' : ''}` : ''}</div>
                      </td>
                      <td className="px-2 py-1.5 text-[11px] text-slate-300">
                        {r.q != null ? `${(r.q / 3.6).toFixed(2)} L/s` : '–'}
                        <div className="text-slate-500">{r.h != null ? `${r.h.toFixed(1)} m` : ''}</div>
                      </td>
                      <td className="px-2 py-1.5">
                        {opts.length ? (
                          <select className="field !w-64 !py-1 text-xs font-semibold" value={sel?.model.name || ''} onChange={(e) => setSt((s) => ({ ...s, picks: { ...s.picks, [d.id]: e.target.value } }))}>
                            {opts.map((o, k) => (
                              <option key={o.model.name} value={o.model.name}>
                                {k === 0 ? '★ ' : ''}
                                {o.model.name} – {o.model.kw ?? kwFromName(o.model.name) ?? '?'} kW, +{o.excess.toFixed(0)}%
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-red-300">No suitable model</span>
                        )}
                        {(r.note || d.check) && <div className="mt-1 max-w-[260px] text-[10px] text-amber-300">{[d.check, r.note].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td className="px-2 py-1.5 text-right">{sel ? sel.model.kw ?? '' : ''}</td>
                      <td className="px-2 py-1.5 text-right">{sel ? sel.hq.toFixed(1) : ''}</td>
                      <td className="px-2 py-1.5">
                        <button className="btn-ghost !p-1 hover:!text-red-400" aria-label="Remove row" onClick={() => setDuties((l) => l.filter((x) => x.id !== d.id))}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Selection sheet" icon={FileDown}>
        <div className="grid gap-3 md:grid-cols-4">
          <TextField label="Project" value={st.meta.project} onChange={(v) => setMeta({ project: v })} />
          <TextField label="Schedule / drawing" value={st.meta.source} onChange={(v) => setMeta({ source: v })} />
          <TextField label="Ref" value={st.meta.ref} onChange={(v) => setMeta({ ref: v })} />
          <TextField label="Prepared by" value={st.meta.by} onChange={(v) => setMeta({ by: v })} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary" disabled={!st.duties.length || !!busy} onClick={pdf}>
            <FileDown size={16} /> Download PDF
          </button>
          <button className="btn-secondary" disabled={!st.duties.length} onClick={xlsx}>
            <FileSpreadsheet size={16} /> Download Excel
          </button>
        </div>
      </Card>
    </div>
  );
}
