import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ScanSearch, FileUp, LoaderCircle, TriangleAlert, CheckCircle2, FileDown, Image as ImageIcon, FileCode2, Printer, Layers, ZoomIn, ZoomOut, Maximize2, Braces, Table2, FileImage, Plus, Trash2, RotateCcw, Upload, Eye, FilePlus2 } from 'lucide-react';
import { useStore } from '../../store.jsx';
import { BRAND, brandLogoBytes } from '../../brand.js';
import { Card, Field, downloadBytes, safeName } from '../../components/ui.jsx';
import { DRAWING_SETS, setLabel, KW_OPTIONS, SIZE_OPTIONS, PV_OPTIONS, MATERIALS, CONFIGS } from '../../lib/gaDrawings.js';
import { CODES, APPLICATIONS, PAGE_KINDS, VERIFY, MIN_CONF, field, isVerify, emptyStudy, collectIssues, validateStudy, normalizeStudy } from '../../lib/study/schema.js';
import { rederive, configCounts } from '../../lib/study/extract.js';
import { LAYERS } from '../../lib/study/schematic.js';
import { buildSheet, sheetToSvg, sheetToPdf, sheetTitle, SHEET_W, SHEET_H } from '../../lib/study/sheet.js';

const KEY = 'gl-drawing-study-v1';
const ARRANGEMENT_KEYS = ['application', 'config', 'duty', 'standby', 'assist', 'kw', 'suction', 'discharge', 'vesselL', 'vfd'];

const loadState = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s === 'object') return { setId: DRAWING_SETS[2].id, rotation: 'auto', client: '', hidden: [], ...s, doc: s.doc ? normalizeStudy(s.doc) : null };
  } catch {
    /* ignore */
  }
  return { setId: DRAWING_SETS[2].id, rotation: 'auto', client: '', hidden: [], doc: null };
};

const finalize = (d) => ({ ...d, issues: collectIssues(d) });
const today = () => {
  const d = new Date();
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};
const toNum = (v) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? Number(v) : v);

let logoDataUrl;
async function logoUrl() {
  if (!logoDataUrl) {
    const blob = await fetch(BRAND.logoUrl).then((r) => r.blob());
    logoDataUrl = await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(blob);
    });
  }
  return logoDataUrl;
}

/* ---------- small UI pieces ---------- */
function VerifyChip({ f, onToggle }) {
  const v = isVerify(f);
  return (
    <button
      type="button"
      onClick={onToggle}
      title={`${f?.src ? `Source: ${f.src}. ` : ''}${f?.conf ? `OCR confidence ${f.conf}%. ` : ''}Click to ${v ? 'mark as checked' : 'flag for verification'}.`}
      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${v ? 'border-amber-500/50 bg-amber-500/10 text-amber-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}`}
    >
      {v ? 'VERIFY' : 'OK'}
      {f?.conf ? <span className="ml-1 font-normal opacity-70">{f.conf}%</span> : null}
    </button>
  );
}

function FieldRow({ label, f, onChange, onToggle, options, fmt = (v) => v, placeholder }) {
  const val = f?.value ?? '';
  const list = options ? options.map((o) => (typeof o === 'object' ? o : { value: String(o), label: fmt(String(o)) })) : null;
  if (list && val !== '' && !list.some((o) => o.value === String(val))) list.unshift({ value: String(val), label: fmt(String(val)) });
  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        {list ? (
          <select className="field" value={String(val)} onChange={(e) => onChange(e.target.value)}>
            <option value="">{VERIFY}</option>
            {list.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <input className="field" value={val} placeholder={placeholder || VERIFY} onChange={(e) => onChange(e.target.value)} />
        )}
        <VerifyChip f={f} onToggle={onToggle} />
      </div>
    </Field>
  );
}

function Seg({ value, onChange, items }) {
  return (
    <div className="glass-pill inline-flex flex-wrap gap-1 rounded-xl p-1">
      {items.map(({ id, label, icon: Icon, badge }) => (
        <button key={id} type="button" onClick={() => onChange(id)} className={`btn rounded-lg px-3 py-1.5 text-xs ${value === id ? 'bg-brand-600 text-white' : 'text-slate-300 hover:text-slate-50'}`}>
          {Icon && <Icon size={14} />} {label}
          {badge ? <span className="rounded-full bg-amber-500/80 px-1.5 text-[10px] font-bold text-ink-950">{badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ---------- SVG viewer with pan / zoom ---------- */
function SheetViewer({ svg }) {
  const host = useRef(null);
  const [vb, setVb] = useState({ x: 0, y: 0, w: SHEET_W, h: SHEET_H });
  const drag = useRef(null);
  useEffect(() => {
    const s = host.current?.querySelector('svg');
    if (s) s.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  }, [vb, svg]);
  const zoomAt = (factor, cx, cy) =>
    setVb((v) => {
      const w = Math.min(SHEET_W * 1.2, Math.max(SHEET_W / 14, v.w * factor));
      const h = (w / SHEET_W) * SHEET_H;
      const px = cx ?? v.x + v.w / 2;
      const py = cy ?? v.y + v.h / 2;
      return { x: px - ((px - v.x) * w) / v.w, y: py - ((py - v.y) * h) / v.h, w, h };
    });
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const s = el.querySelector('svg');
      const ctm = s?.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      zoomAt(e.deltaY > 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const onDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, vb };
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const r = host.current.getBoundingClientRect();
    const k = Math.max(d.vb.w / r.width, d.vb.h / r.height);
    setVb({ ...d.vb, x: d.vb.x - (e.clientX - d.x) * k, y: d.vb.y - (e.clientY - d.y) * k });
  };
  const onUp = () => {
    drag.current = null;
  };
  return (
    <div className="relative">
      <div className="absolute right-3 top-3 z-10 flex gap-1">
        <button className="btn-secondary px-2 py-1" title="Zoom in" onClick={() => zoomAt(1 / 1.3)}>
          <ZoomIn size={15} />
        </button>
        <button className="btn-secondary px-2 py-1" title="Zoom out" onClick={() => zoomAt(1.3)}>
          <ZoomOut size={15} />
        </button>
        <button className="btn-secondary px-2 py-1" title="Fit sheet" onClick={() => setVb({ x: 0, y: 0, w: SHEET_W, h: SHEET_H })}>
          <Maximize2 size={15} />
        </button>
      </div>
      <div
        ref={host}
        data-testid="study-sheet"
        className="aspect-[841.89/595.28] w-full cursor-grab touch-none overflow-hidden rounded-xl bg-white shadow-inner active:cursor-grabbing"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <p className="mt-1.5 text-[11px] text-slate-500">Scroll to zoom · drag to pan. The sheet is vector – exports stay sharp at any size.</p>
    </div>
  );
}

/* ---------- source sheet with OCR overlay ---------- */
function SourceView({ pages, doc }) {
  const [idx, setIdx] = useState(0);
  const [overlay, setOverlay] = useState(true);
  const studied = doc?.source?.studied || [];
  if (!pages?.length) {
    return (
      <Card title="Source sheets" icon={FileImage}>
        <p className="text-sm text-slate-400">The sheet images and the OCR overlay are kept only for the current study (not saved). Study the drawing again to see them.</p>
        <StudiedTable studied={studied} />
      </Card>
    );
  }
  const p = pages[Math.min(idx, pages.length - 1)];
  const st = studied.find((s) => s.page === p.page);
  const color = (c) => (c >= MIN_CONF ? '#10b981' : c >= 55 ? '#f59e0b' : '#ef4444');
  return (
    <Card
      title="Source sheets – what was read"
      icon={FileImage}
      actions={
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} /> OCR overlay
        </label>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {pages.map((pg, i) => (
          <button key={pg.page} className={`btn rounded-lg px-2.5 py-1 text-xs ${i === idx ? 'bg-brand-600 text-white' : 'glass-pill text-slate-300'}`} onClick={() => setIdx(i)}>
            Sheet {pg.page}
            <span className="opacity-70">· {PAGE_KINDS[studied.find((s) => s.page === pg.page)?.kind] || ''}</span>
          </button>
        ))}
        <span className="ml-auto flex items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" /> ≥ {MIN_CONF}%</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-500" /> 55–{MIN_CONF - 1}%</span>
          <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-red-500" /> low / unreadable</span>
        </span>
      </div>
      <div className="relative overflow-hidden rounded-xl bg-white">
        <img src={p.preview} alt={`Sheet ${p.page}`} className="block w-full" />
        {overlay && (
          <svg viewBox={`0 0 ${SHEET_W} ${SHEET_H}`} className="pointer-events-none absolute inset-0 h-full w-full">
            {p.words.map((w, i) => (
              <rect key={i} x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill={color(w.conf)} fillOpacity="0.14" stroke={color(w.conf)} strokeWidth="0.35" />
            ))}
            {(st?.lowRegions || []).map((r, i) => (
              <rect key={`l${i}`} x={r.x0 - 2} y={r.y0 - 2} width={r.x1 - r.x0 + 4} height={r.y1 - r.y0 + 4} fill="none" stroke="#ef4444" strokeWidth="1" strokeDasharray="3 2" />
            ))}
          </svg>
        )}
      </div>
      <StudiedTable studied={studied} />
    </Card>
  );
}

function StudiedTable({ studied }) {
  if (!studied?.length) return null;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-xs text-slate-300">
        <thead className="text-[11px] uppercase text-slate-500">
          <tr>
            <th className="py-1 pr-3">Sheet</th>
            <th className="py-1 pr-3">Recognised as</th>
            <th className="py-1 pr-3">Words</th>
            <th className="py-1 pr-3">Mean confidence</th>
            <th className="py-1">Low-clarity regions</th>
          </tr>
        </thead>
        <tbody>
          {studied.map((s) => (
            <tr key={s.page} className="border-t border-line">
              <td className="py-1 pr-3">{s.page}</td>
              <td className="py-1 pr-3">{PAGE_KINDS[s.kind] || s.kind}</td>
              <td className="py-1 pr-3">{s.words}</td>
              <td className="py-1 pr-3">{s.meanConf}%</td>
              <td className={`py-1 ${s.lowRegions?.length ? 'text-amber-300' : ''}`}>{s.lowRegions?.length ? `${s.lowRegions.length} – ${s.lowRegions.map((r) => `"${r.text}"`).slice(0, 4).join(', ')}` : 'none'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- main tab ---------- */
export function DrawingStudyTab() {
  const { notify, project } = useStore();
  const [st, setSt] = useState(loadState);
  const doc = st.doc;
  const [pages, setPages] = useState(null);
  const [busy, setBusy] = useState(null);
  const [view, setView] = useState(doc ? 'drawing' : 'source');
  const [logo, setLogo] = useState(null);
  const [printing, setPrinting] = useState(false);
  const fileRef = useRef(null);
  const jsonRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {
      /* quota – keep working in memory */
    }
  }, [st]);
  useEffect(() => {
    logoUrl().then(setLogo).catch(() => {});
  }, []);

  const upd = (patch) => setSt((s) => ({ ...s, ...patch }));
  const setDoc = (fn) => setSt((s) => ({ ...s, doc: finalize(typeof fn === 'function' ? fn(s.doc) : fn) }));

  /* study */
  const run = async (file) => {
    setBusy({ msg: 'Starting…', frac: 0 });
    setPages(null);
    try {
      const { studyDrawing } = await import('../../lib/study/ingest.js');
      const r = await studyDrawing(file, { rotation: st.rotation, onProgress: (msg, frac) => setBusy({ msg, frac }) });
      if (!r.doc.meta.project.value && project?.projectName) r.doc.meta.project = field(project.projectName, 100, 'current project', false);
      setSt((s) => ({ ...s, doc: finalize(r.doc) }));
      setPages(r.pages);
      setView('review');
      notify(`Studied ${r.pages.length} sheet(s) – ${r.doc.issues.length} item(s) to verify`);
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not study the drawing', 'bad');
    } finally {
      setBusy(null);
    }
  };
  const studySample = async () => {
    const set = DRAWING_SETS.find((s) => s.id === st.setId);
    if (!set) return;
    setBusy({ msg: 'Loading the sample drawing…', frac: 0 });
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}${set.file}`);
      if (!res.ok) throw new Error(`Sample ${set.id} could not be loaded (${res.status})`);
      await run({ bytes: new Uint8Array(await res.arrayBuffer()), name: set.file.split('/').pop() });
    } catch (e) {
      setBusy(null);
      notify(e.message, 'bad');
    }
  };
  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) await run({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name });
  };
  const startBlank = () => {
    const d = emptyStudy();
    d.source = { name: 'Manual entry', kind: 'manual', pages: 0, studied: [] };
    if (project?.projectName) d.meta.project = field(project.projectName, 100, 'current project', false);
    setDoc(d);
    setPages(null);
    setView('review');
  };

  /* edits */
  const editMeta = (k, v) => setDoc((d) => ({ ...d, meta: { ...d.meta, [k]: field(v, 100, 'edited', false) } }));
  const toggle = (sect, k) => setDoc((d) => ({ ...d, [sect]: { ...d[sect], [k]: { ...d[sect][k], verify: !d[sect][k]?.verify } } }));
  const editPs = (k, raw) =>
    setDoc((d) => {
      const numeric = ['kw', 'suction', 'discharge', 'vesselL', 'phase', 'freq', 'duty', 'standby', 'assist'].includes(k);
      const v = numeric ? toNum(raw) : raw || null;
      const pumpset = { ...d.pumpset, [k]: field(v, 100, 'edited', false) };
      if (k === 'config' && v) {
        const c = configCounts(v);
        pumpset.duty = field(c.duty, 100, 'edited', false);
        pumpset.standby = field(c.standby, 100, 'edited', false);
        pumpset.assist = field(c.assist, 100, 'edited', false);
      }
      const next = { ...d, pumpset };
      return ARRANGEMENT_KEYS.includes(k) ? rederive(next) : next;
    });
  const togglePs = (k) => setDoc((d) => ({ ...d, pumpset: { ...d.pumpset, [k]: { ...d.pumpset[k], verify: !d.pumpset[k].verify } } }));
  const editList = (key, i, patch) => setDoc((d) => ({ ...d, [key]: d[key].map((x, j) => (j === i ? { ...x, ...patch, edited: true } : x)) }));
  const removeList = (key, i) => setDoc((d) => ({ ...d, [key]: d[key].filter((_, j) => j !== i) }));
  const editPanel = (i, patch) => setDoc((d) => ({ ...d, panel: { ...d.panel, items: d.panel.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) } }));
  const setLegend = (fn) => setDoc((d) => rederive({ ...d, legend: fn(d.legend?.length ? d.legend : d.fittings.map((f) => ({ code: f.code, label: f.label, conf: f.conf ?? 100 }))) }));

  /* sheet */
  const sheet = useMemo(() => (doc ? buildSheet(doc, { today: today(), client: st.client }) : null), [doc, st.client]);
  const viewerSvg = useMemo(() => (sheet ? sheetToSvg(sheet, { images: logo ? { logo } : {}, hidden: st.hidden, width: '100%', height: '100%' }) : ''), [sheet, logo, st.hidden]);
  const baseName = doc ? safeName(`${doc.meta.drawingNo.value || sheetTitle(doc)[0] || 'pump-set'}_schematic`) : 'schematic';

  const exportSvg = () => downloadBytes(new TextEncoder().encode(sheetToSvg(sheet, { images: logo ? { logo } : {}, hidden: st.hidden })), `${baseName}.svg`, 'image/svg+xml');
  const exportPng = async () => {
    const k = 4;
    const W = Math.round(SHEET_W * k);
    const H = Math.round(SHEET_H * k);
    const svg = sheetToSvg(sheet, { images: logo ? { logo } : {}, hidden: st.hidden, width: W, height: H });
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      c.getContext('2d').drawImage(img, 0, 0, W, H);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      downloadBytes(new Uint8Array(await blob.arrayBuffer()), `${baseName}.png`, 'image/png');
    } catch (e) {
      notify(`PNG export failed: ${e.message}`, 'bad');
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const exportPdf = async () => {
    try {
      const bytes = await sheetToPdf(sheet, { logo: await brandLogoBytes(), hidden: st.hidden, title: sheetTitle(doc).join(' ') });
      downloadBytes(bytes, `${baseName}.pdf`);
    } catch (e) {
      notify(`PDF export failed: ${e.message}`, 'bad');
    }
  };
  useEffect(() => {
    if (!printing) return undefined;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  /* JSON view */
  const [jsonText, setJsonText] = useState('');
  const [jsonErr, setJsonErr] = useState([]);
  useEffect(() => {
    if (view === 'json' && doc) {
      setJsonText(JSON.stringify(doc, null, 2));
      setJsonErr([]);
    }
  }, [view]);
  const applyJson = (text = jsonText) => {
    try {
      const d = JSON.parse(text);
      const errs = validateStudy(d);
      setJsonErr(errs);
      if (errs.length) return;
      setDoc(normalizeStudy(d));
      notify('Study data updated from JSON');
    } catch (e) {
      setJsonErr([e.message]);
    }
  };
  const importJson = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const text = await f.text();
    setJsonText(text);
    applyJson(text);
    setView('json');
  };

  const ps = doc?.pumpset;
  const issues = doc?.issues || [];
  const inch = (v) => `${v}"`;

  return (
    <div className="space-y-5">
      <Card title="Drawing Study & Generator" icon={ScanSearch}>
        <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr]">
          <div className="space-y-2">
            <Field label="Sample from the drawing library">
              <select className="field" value={st.setId} onChange={(e) => upd({ setId: e.target.value })}>
                {DRAWING_SETS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {setLabel(s)}
                  </option>
                ))}
              </select>
            </Field>
            <button className="btn-primary text-xs" disabled={!!busy} onClick={studySample}>
              <ScanSearch size={14} /> Study sample
            </button>
          </div>
          <div className="hidden items-center text-xs uppercase text-slate-500 lg:flex">or</div>
          <div className="space-y-2">
            <Field label="Upload a drawing (PDF, PNG, JPG)" hint="Scanned or vector pump-set drawings: GA, panel layout, wiring sheets.">
              <div className="flex gap-2">
                <button className="btn-secondary flex-1 text-xs" disabled={!!busy} onClick={() => fileRef.current?.click()}>
                  <FileUp size={14} /> Choose file…
                </button>
                <select className="field w-40" value={st.rotation} onChange={(e) => upd({ rotation: e.target.value })} title="Sheet orientation">
                  <option value="auto">Auto upright</option>
                  <option value="0">As is</option>
                  <option value="90">Rotate 90° ↻</option>
                  <option value="180">Rotate 180°</option>
                  <option value="270">Rotate 90° ↺</option>
                </select>
              </div>
            </Field>
            <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" className="hidden" onChange={onFile} />
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost text-xs" disabled={!!busy} onClick={startBlank}>
                <FilePlus2 size={14} /> Start blank (manual entry)
              </button>
              <button className="btn-ghost text-xs" disabled={!!busy} onClick={() => jsonRef.current?.click()}>
                <Upload size={14} /> Open study JSON
              </button>
              <input ref={jsonRef} type="file" accept=".json,application/json" className="hidden" onChange={importJson} />
            </div>
          </div>
        </div>
        {busy && (
          <div className="mt-4" data-testid="study-progress">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <LoaderCircle size={14} className="animate-spin text-brand-400" /> {busy.msg}
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-700">
              <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.round((busy.frac || 0) * 100)}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Text recognition runs in your browser – the first run downloads the OCR language data (~10 MB). Each sheet takes 10–30 s.</p>
          </div>
        )}
        <p className="mt-3 text-[11px] text-slate-500">
          The study reads the title block, GA legend, notes, dimension figures, panel legend and wiring sheets into structured data. Nothing is guessed: unread, low-confidence or assumed values are flagged <span className="font-semibold text-amber-300">{VERIFY}</span>.
        </p>
      </Card>

      {doc && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Seg
              value={view}
              onChange={setView}
              items={[
                { id: 'source', label: 'Source', icon: Eye },
                { id: 'review', label: 'Study data', icon: Table2, badge: issues.length },
                { id: 'drawing', label: 'Drawing & A4 sheet', icon: Layers },
                { id: 'json', label: 'JSON', icon: Braces },
              ]}
            />
            <div className="text-xs text-slate-400">
              {doc.source.name} · {doc.source.pages || 0} sheet(s) ·{' '}
              {issues.length ? (
                <span className="text-amber-300">{issues.length} to verify</span>
              ) : (
                <span className="text-emerald-300">nothing flagged</span>
              )}
            </div>
          </div>

          {view === 'source' && <SourceView pages={pages} doc={doc} />}

          {view === 'review' && (
            <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
              <Card title="Pump set" icon={Layers}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FieldRow label="Application" f={ps.application} onChange={(v) => editPs('application', v)} onToggle={() => togglePs('application')} options={APPLICATIONS} />
                  <FieldRow label="Configuration" f={ps.config} onChange={(v) => editPs('config', v)} onToggle={() => togglePs('config')} options={CONFIGS} />
                  <FieldRow label="Motor rating (kW)" f={ps.kw} onChange={(v) => editPs('kw', v)} onToggle={() => togglePs('kw')} options={KW_OPTIONS} fmt={(v) => `${v} kW`} />
                  <FieldRow label="Phase" f={ps.phase} onChange={(v) => editPs('phase', v)} onToggle={() => togglePs('phase')} options={[{ value: '3', label: '3 phase' }, { value: '1', label: '1 phase' }]} />
                  <FieldRow label="Voltage" f={ps.voltage} onChange={(v) => editPs('voltage', v)} onToggle={() => togglePs('voltage')} options={['380/415V', '220/240V', '400/690V']} />
                  <FieldRow label="Frequency" f={ps.freq} onChange={(v) => editPs('freq', v)} onToggle={() => togglePs('freq')} options={[{ value: '50', label: '50 Hz' }, { value: '60', label: '60 Hz' }]} />
                  <FieldRow label="Suction header" f={ps.suction} onChange={(v) => editPs('suction', v)} onToggle={() => togglePs('suction')} options={SIZE_OPTIONS} fmt={inch} />
                  <FieldRow label="Delivery header" f={ps.discharge} onChange={(v) => editPs('discharge', v)} onToggle={() => togglePs('discharge')} options={SIZE_OPTIONS} fmt={inch} />
                  <FieldRow label="Manifold material" f={ps.material} onChange={(v) => editPs('material', v)} onToggle={() => togglePs('material')} options={MATERIALS} />
                  <FieldRow label="Pressure vessel (L)" f={ps.vesselL} onChange={(v) => editPs('vesselL', v)} onToggle={() => togglePs('vesselL')} options={PV_OPTIONS} fmt={(v) => `${v} litres`} />
                  <FieldRow label="Speed control (VFD)" f={ps.vfd} onChange={(v) => editPs('vfd', v)} onToggle={() => togglePs('vfd')} options={[{ value: 'YES', label: 'With VFD' }]} />
                  <FieldRow label="Panel enclosure" f={doc.panel.enclosure} onChange={(v) => setDoc((d) => ({ ...d, panel: { ...d.panel, enclosure: field(v, 100, 'edited', false) } }))} onToggle={() => setDoc((d) => ({ ...d, panel: { ...d.panel, enclosure: { ...d.panel.enclosure, verify: !d.panel.enclosure.verify } } }))} placeholder="e.g. 500x400x200 mm" />
                </div>
                <p className="mt-3 text-[11px] text-slate-500">Changing the application, configuration, sizes or vessel re-draws the arrangement. Click VERIFY / OK to confirm a value after checking it on site or on the drawing.</p>
              </Card>

              <Card title="Title block" icon={FileCode2}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <FieldRow label="Drawing title" f={doc.meta.title} onChange={(v) => editMeta('title', v)} onToggle={() => toggle('meta', 'title')} placeholder={sheetTitle(doc)[0]} />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldRow label="Title line 2" f={doc.meta.title2} onChange={(v) => editMeta('title2', v)} onToggle={() => toggle('meta', 'title2')} placeholder={sheetTitle(doc)[1]} />
                  </div>
                  <FieldRow label="Drawing no." f={doc.meta.drawingNo} onChange={(v) => editMeta('drawingNo', v)} onToggle={() => toggle('meta', 'drawingNo')} />
                  <FieldRow label="Revision" f={doc.meta.revision} onChange={(v) => editMeta('revision', v)} onToggle={() => toggle('meta', 'revision')} />
                  <FieldRow label="Date" f={doc.meta.date} onChange={(v) => editMeta('date', v)} onToggle={() => toggle('meta', 'date')} placeholder={today()} />
                  <FieldRow label="Scale" f={doc.meta.scale} onChange={(v) => editMeta('scale', v)} onToggle={() => toggle('meta', 'scale')} />
                  <FieldRow label="Drawn by" f={doc.meta.drawnBy} onChange={(v) => editMeta('drawnBy', v)} onToggle={() => toggle('meta', 'drawnBy')} />
                  <FieldRow label="Checked by" f={doc.meta.checkedBy} onChange={(v) => editMeta('checkedBy', v)} onToggle={() => toggle('meta', 'checkedBy')} />
                  <div className="sm:col-span-2">
                    <FieldRow label="Project" f={doc.meta.project} onChange={(v) => editMeta('project', v)} onToggle={() => toggle('meta', 'project')} />
                  </div>
                  <Field label="Client / contractor" className="sm:col-span-2">
                    <input className="field" value={st.client} onChange={(e) => upd({ client: e.target.value })} placeholder="Printed in the title block" />
                  </Field>
                </div>
              </Card>

              <Card title={`To verify (${issues.length})`} icon={TriangleAlert} className="xl:col-span-2">
                {issues.length ? (
                  <ul className="grid gap-1 text-xs text-amber-200 md:grid-cols-2">
                    {issues.map((it, i) => (
                      <li key={i} className="flex gap-1.5">
                        <TriangleAlert size={13} className="mt-0.5 shrink-0 text-amber-400" /> {it.msg}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-300">
                    <CheckCircle2 size={14} /> Every value is read with good confidence or confirmed.
                  </p>
                )}
              </Card>

              <Card
                title="Valves, fittings & instruments"
                icon={Table2}
                actions={
                  <select
                    className="field w-44 py-1 text-xs"
                    value=""
                    onChange={(e) => {
                      const code = e.target.value;
                      if (code) setLegend((lg) => (lg.some((l) => l.code === code) ? lg : [...lg, { code, label: CODES[code].label, conf: 100, text: 'added by user' }]));
                    }}
                  >
                    <option value="">+ Add item…</option>
                    {Object.entries(CODES)
                      .filter(([, c]) => c.on === 'branch' || c.on === 'header')
                      .filter(([k]) => !doc.fittings.some((f) => f.code === k))
                      .map(([k, c]) => (
                        <option key={k} value={k}>
                          {k} – {c.label}
                        </option>
                      ))}
                  </select>
                }
              >
                {doc.fittings.length ? (
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-1">Code</th>
                        <th>Description</th>
                        <th>Position</th>
                        <th className="w-16">Qty</th>
                        <th className="w-16">Status</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {doc.fittings.map((f, i) => (
                        <tr key={f.code} className="border-t border-line">
                          <td className="py-1 font-semibold text-slate-100">{f.code}</td>
                          <td>{f.label}</td>
                          <td className="text-slate-400">{f.on === 'header' ? 'Delivery header' : [f.suction && 'suction', f.delivery && 'delivery'].filter(Boolean).join(' + ') + ' branch'}</td>
                          <td>
                            <input className="field px-1.5 py-0.5 text-xs" value={f.qty ?? ''} onChange={(e) => editList('fittings', i, { qty: toNum(e.target.value) })} />
                          </td>
                          <td>
                            <VerifyChip f={{ value: f.code, verify: f.verify, conf: f.conf }} onToggle={() => editList('fittings', i, { verify: !f.verify, note: '' })} />
                          </td>
                          <td>
                            <button className="btn-ghost p-1" title="Remove" onClick={() => setLegend((lg) => lg.filter((l) => l.code !== f.code))}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-xs text-slate-400">No fittings in the study (no GA legend read). Add the items shown on the drawing – nothing is drawn that was not read or added.</p>
                )}
              </Card>

              <Card
                title="Dimensions"
                icon={Table2}
                actions={
                  <button className="btn-ghost text-xs" onClick={() => setDoc((d) => ({ ...d, dimensions: [...d.dimensions, { id: `D${d.dimensions.length + 1}`, label: 'Overall dimension', value: null, unit: 'mm', axis: 'L', conf: 100, verify: true, edited: true }] }))}>
                    <Plus size={13} /> Add
                  </button>
                }
              >
                {doc.dimensions.length ? (
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="py-1">Read on drawing</th>
                        <th className="w-24">Value (mm)</th>
                        <th className="w-24">Is overall</th>
                        <th className="w-16">Status</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {doc.dimensions.map((d, i) => (
                        <tr key={d.id || i} className="border-t border-line">
                          <td className="py-1 pr-2">
                            <input className="field px-1.5 py-0.5 text-xs" value={d.label} onChange={(e) => editList('dimensions', i, { label: e.target.value })} />
                          </td>
                          <td>
                            <input className="field px-1.5 py-0.5 text-xs" value={d.value ?? ''} onChange={(e) => editList('dimensions', i, { value: toNum(e.target.value) })} />
                          </td>
                          <td>
                            <select className="field px-1.5 py-0.5 text-xs" value={d.axis || ''} onChange={(e) => editList('dimensions', i, { axis: e.target.value || undefined })}>
                              <option value="">—</option>
                              <option value="L">Length L</option>
                              <option value="W">Width W</option>
                              <option value="H">Height H</option>
                            </select>
                          </td>
                          <td>
                            <VerifyChip f={{ value: d.value, verify: d.verify, conf: d.conf }} onToggle={() => editList('dimensions', i, { verify: !d.verify })} />
                          </td>
                          <td>
                            <button className="btn-ghost p-1" title="Remove" onClick={() => removeList('dimensions', i)}>
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-xs text-slate-400">No dimension figures were read. Add the overall L / W / H from the GA or site survey.</p>
                )}
              </Card>

              <Card
                title={`Control panel legend (${doc.panel.items.length})`}
                icon={Table2}
                className="xl:col-span-2"
                actions={
                  <button className="btn-ghost text-xs" onClick={() => setDoc((d) => ({ ...d, panel: { ...d.panel, items: [...d.panel.items, { sl: d.panel.items.length + 1, desc: '', qty: null, make: '', conf: 100, verify: true }] } }))}>
                    <Plus size={13} /> Add row
                  </button>
                }
              >
                {doc.panel.items.length ? (
                  <div className="max-h-80 overflow-auto">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="sticky top-0 bg-ink-900 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="w-10 py-1">SL</th>
                          <th>Description</th>
                          <th className="w-16">Qty</th>
                          <th className="w-40">Make</th>
                          <th className="w-16">Status</th>
                          <th className="w-8" />
                        </tr>
                      </thead>
                      <tbody>
                        {doc.panel.items.map((p, i) => (
                          <tr key={i} className="border-t border-line">
                            <td className="py-1">{p.sl}</td>
                            <td className="pr-2">
                              <input className="field px-1.5 py-0.5 text-xs" value={p.desc} onChange={(e) => editPanel(i, { desc: e.target.value })} />
                            </td>
                            <td className="pr-2">
                              <input className="field px-1.5 py-0.5 text-xs" value={p.qty ?? ''} placeholder="?" onChange={(e) => editPanel(i, { qty: toNum(e.target.value) })} />
                            </td>
                            <td className="pr-2">
                              <input className="field px-1.5 py-0.5 text-xs" value={p.make || ''} onChange={(e) => editPanel(i, { make: e.target.value })} />
                            </td>
                            <td>
                              <VerifyChip f={{ value: p.desc, verify: p.verify, conf: p.conf }} onToggle={() => editPanel(i, { verify: !p.verify })} />
                            </td>
                            <td>
                              <button className="btn-ghost p-1" title="Remove" onClick={() => setDoc((d) => ({ ...d, panel: { ...d.panel, items: d.panel.items.filter((_, j) => j !== i) } }))}>
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No control-panel sheet in the study.</p>
                )}
              </Card>

              <Card title="Notes (printed on the sheet)" icon={FileCode2} className="xl:col-span-2">
                <textarea className="field min-h-[90px] text-xs" value={doc.notes.join('\n')} onChange={(e) => setDoc((d) => ({ ...d, notes: e.target.value.split('\n') }))} onBlur={() => setDoc((d) => ({ ...d, notes: d.notes.map((n) => n.trim()).filter(Boolean) }))} />
                <p className="mt-1 text-[11px] text-slate-500">One note per line. The {VERIFY} note and the verify list are added automatically.</p>
              </Card>
            </div>
          )}

          {view === 'drawing' && sheet && (
            <div className="grid gap-5 xl:grid-cols-[1fr_250px]">
              <Card
                title="Redrawn schematic – A4 landscape sheet"
                icon={Layers}
                actions={
                  <>
                    <button className="btn-ghost text-xs" onClick={exportSvg} title="Vector SVG">
                      <FileCode2 size={14} /> SVG
                    </button>
                    <button className="btn-ghost text-xs" onClick={exportPng} title="PNG, 288 dpi">
                      <ImageIcon size={14} /> PNG
                    </button>
                    <button className="btn-secondary text-xs" onClick={() => setPrinting(true)}>
                      <Printer size={14} /> Print A4
                    </button>
                    <button className="btn-primary text-xs" onClick={exportPdf}>
                      <FileDown size={14} /> PDF
                    </button>
                  </>
                }
              >
                <SheetViewer svg={viewerSvg} />
              </Card>
              <div className="space-y-5">
                <Card title="Layers" icon={Layers}>
                  <div className="space-y-1.5">
                    {LAYERS.map((L) => (
                      <label key={L.id} className="flex items-center gap-2 text-xs text-slate-300">
                        <input type="checkbox" checked={!st.hidden.includes(L.id)} onChange={(e) => upd({ hidden: e.target.checked ? st.hidden.filter((h) => h !== L.id) : [...st.hidden, L.id] })} />
                        {L.label}
                      </label>
                    ))}
                  </div>
                  {st.hidden.length > 0 && (
                    <button className="btn-ghost mt-2 text-xs" onClick={() => upd({ hidden: [] })}>
                      <RotateCcw size={13} /> Show all
                    </button>
                  )}
                  <p className="mt-2 text-[11px] text-slate-500">Hidden layers are left out of the exports and the print as well.</p>
                </Card>
                <Card title="Sheet" icon={FileCode2}>
                  <dl className="space-y-1 text-xs">
                    {[
                      ['Title', sheetTitle(doc)[0]],
                      ['Drawing no.', doc.meta.drawingNo.value || VERIFY],
                      ['Revision', doc.meta.revision.value || '0'],
                      ['Scale', doc.meta.scale.value || 'NTS'],
                      ['Status', issues.length ? `Draft – ${issues.length} to verify` : 'For review'],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-slate-500">{k}</dt>
                        <dd className="text-right text-slate-200">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <button className="btn-ghost mt-2 text-xs" onClick={() => setView('review')}>
                    <Table2 size={13} /> Edit study data
                  </button>
                </Card>
              </div>
            </div>
          )}

          {view === 'json' && (
            <Card
              title={`Study JSON (${doc.schema})`}
              icon={Braces}
              actions={
                <>
                  <button className="btn-ghost text-xs" onClick={() => downloadBytes(new TextEncoder().encode(JSON.stringify(doc, null, 2)), `${baseName.replace(/_schematic$/, '')}_study.json`, 'application/json')}>
                    <FileDown size={14} /> Download
                  </button>
                  <button className="btn-primary text-xs" onClick={() => applyJson()}>
                    <CheckCircle2 size={14} /> Apply
                  </button>
                </>
              }
            >
              <textarea className="field min-h-[60vh] font-mono text-[11px] leading-snug" spellCheck={false} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
              {jsonErr.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-red-300">
                  {jsonErr.map((e, i) => (
                    <li key={i}>• {e}</li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[11px] text-slate-500">
                Every read value is a field <code>{'{ value, conf, verify, src }'}</code>. Set <code>verify: true</code> to flag a value as {VERIFY}. Apply checks the structure and redraws the sheet.
              </p>
            </Card>
          )}
        </>
      )}

      {printing && sheet && createPortal(<div className="print-portal print-sheet-landscape" dangerouslySetInnerHTML={{ __html: sheetToSvg(sheet, { images: logo ? { logo } : {}, hidden: st.hidden, width: '297mm', height: '209.5mm' }) }} />, document.body)}
    </div>
  );
}
