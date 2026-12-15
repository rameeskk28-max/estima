import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Calculator, TableProperties, BookOpen, Package, MessageSquareReply, Wrench, FileInput, Check, FileCheck2, Gauge, Route, Search, ClipboardList, DraftingCompass, ScanSearch, ReceiptText, SearchCheck } from 'lucide-react';
import { NAV, ALL_PAGES } from '../../nav.js';
import { AppGlyph } from '../../components/AppGlyph.jsx';
import { useStore } from '../../store.jsx';
import { CALCULATORS } from '../../lib/calcs/index.js';
import { fmtN } from '../../lib/ipc.js';
import { CALC_ITEMS } from './items.js';

export { CALC_ITEMS };

export const FOLDERS = [
  {
    key: 'quote',
    route: 'quote',
    label: 'Quote to Submittal',
    nav: 'Quote',
    icon: FileInput,
    tone: 'brand',
    desc: 'Upload a quotation – pumps are read automatically and the whole submittal is generated with your saved company documents, datasheets and drawings.',
    items: [
      { label: 'Read quotation PDF', route: 'quote/generate' },
      { label: 'Document Library (save once)', route: 'quote/library' },
      { label: 'Generate full submittal', route: 'quote/generate' },
    ],
  },
  {
    key: 'calc',
    route: 'calc',
    label: 'Hydraulic Calculations',
    nav: 'Calculations',
    icon: Calculator,
    tone: 'brand',
    desc: 'Five calculators in the Greenland calculation-sheet format – every step with its reference, ready as an A4 sheet.',
    items: CALC_ITEMS.map((c) => ({ label: c.label, route: `calc/${c.key}` })),
  },
  {
    key: 'schedule',
    route: 'schedule',
    label: 'Pump Schedule',
    nav: 'Schedule',
    icon: TableProperties,
    tone: 'navy',
    desc: 'SOM-format pump schedule – specified vs proposed duty, model, MOC, motor and starter data.',
    items: [{ label: 'Edit schedule', route: 'schedule' }, { label: 'Import from calculators', route: 'schedule' }, { label: 'A4 PDF & Excel export', route: 'schedule' }],
  },
  {
    key: 'literature',
    route: 'literature',
    label: 'Technical Literature',
    nav: 'Literature',
    icon: BookOpen,
    tone: 'brand',
    desc: 'Transfer, booster (with / without VFD), circulation and sump literature with datasheet & drawing uploads.',
    items: [{ label: 'Transfer / Booster / Sump', route: 'literature' }, { label: 'Datasheet & drawing uploads', route: 'literature' }, { label: 'Same layout as calc sheets', route: 'literature' }],
  },
  {
    key: 'drawings',
    route: 'drawings',
    label: 'GA & Wiring Drawings',
    nav: 'Drawings',
    icon: DraftingCompass,
    tone: 'navy',
    desc: 'Standard Greenland drawing sets – general arrangement, panel layout and wiring – picked by application, pump type (horizontal / vertical multistage) and configuration – other numbers of pumps built from the marked pump unit – with your title block, header sizes and dimensions.',
    items: [{ label: 'Booster / transfer / sump sets', route: 'drawings' }, { label: 'Project title block & sizes', route: 'drawings' }, { label: 'Add your own drawing sets', route: 'drawings' }],
  },
  {
    key: 'study',
    route: 'study',
    label: 'Drawing Study & Generator',
    nav: 'Drawing Study',
    icon: ScanSearch,
    tone: 'brand',
    desc: 'Study a pump-set drawing (PDF or image): title block, legend, sizes, panel legend and notes are read into editable data, unclear values flagged for verification, and a clean A4 schematic is generated.',
    items: [{ label: 'OCR + verify flags', route: 'study' }, { label: 'Editable data & JSON', route: 'study' }, { label: 'SVG · PNG · PDF · print A4', route: 'study' }],
  },
  {
    key: 'submittal',
    route: 'submittal',
    label: 'Submittal Package',
    nav: 'Submittal',
    icon: Package,
    tone: 'navy',
    desc: 'Project header, 14-point UAE index, PDF uploads and one-click compile to a single A4 submittal.',
    items: [{ label: 'Project header & index', route: 'submittal' }, { label: 'Attach certificates & profiles', route: 'submittal' }, { label: 'Compile final A4 PDF', route: 'submittal' }],
  },
  {
    key: 'replies',
    route: 'replies',
    label: 'Comment Replies',
    nav: 'Replies',
    icon: MessageSquareReply,
    tone: 'brand',
    desc: 'Reply to consultant comments per submittal revision – status, annexure references, annexure PDFs and the previous submittal in one A4 PDF.',
    items: [{ label: 'Comments, replies & status', route: 'replies' }, { label: 'Annexures & previous submittal', route: 'replies' }, { label: 'Combined A4 reply PDF', route: 'replies' }],
  },
  {
    key: 'selector',
    route: 'selector',
    label: 'Pump Selector',
    nav: 'Selector',
    icon: Gauge,
    tone: 'navy',
    desc: 'Franklin Electric pump selection – enter flow and head, the right model is picked from the uploaded catalogues and a 3-page datasheet is produced.',
    items: [{ label: 'Upload general catalogues', route: 'selector' }, { label: 'Ranked models for the duty', route: 'selector' }, { label: 'Datasheet with curves', route: 'selector' }],
  },
  {
    key: 'finder',
    route: 'finder',
    label: 'Model Finder',
    nav: 'Selector',
    icon: SearchCheck,
    tone: 'navy',
    desc: 'Store the full Franklin Electric range (price list & catalogues), read a duty schedule – consultant PDF, Excel or pasted rows – and get the model for every pump as a PDF and Excel sheet.',
    items: [{ label: 'Franklin model library', route: 'finder' }, { label: 'Read schedule PDF / Excel', route: 'finder' }, { label: 'Selection sheet PDF & Excel', route: 'finder' }],
  },
  {
    key: 'proforma',
    route: 'proforma',
    label: 'Proforma Invoice',
    nav: 'Proforma',
    icon: ReceiptText,
    tone: 'brand',
    desc: 'Upload a quotation (ERP or Sales format) – customer, items with full descriptions, prices and totals are read and a proforma invoice PDF with 5% VAT is produced.',
    items: [{ label: 'Read quotation PDF', route: 'proforma' }, { label: 'Edit invoice details & items', route: 'proforma' }, { label: 'Proforma invoice PDF', route: 'proforma' }],
  },
  {
    key: 'orders',
    route: 'orders',
    label: 'Order Processing',
    nav: 'Orders',
    icon: ClipboardList,
    tone: 'brand',
    desc: 'Order file per job – final quote, LPO, costing & margin, item codes and pump datasheets compiled into one PDF.',
    items: [{ label: 'Costing & margin', route: 'orders' }, { label: 'Item codes & datasheets', route: 'orders' }, { label: 'Compiled order PDF', route: 'orders' }],
  },
  {
    key: 'tools',
    route: 'tools',
    label: 'Engineering Tools',
    nav: 'Tools',
    icon: Wrench,
    tone: 'navy',
    desc: 'Quick pump & piping calculators in metric or imperial units – each prints as an A4 sheet.',
    items: [
      { label: 'Unit converter & velocity', route: 'tools/converter' },
      { label: 'Pipe sizer & friction loss', route: 'tools/sizer' },
      { label: 'Pump power & affinity laws', route: 'tools/power' },
      { label: 'NPSH, tank & sump', route: 'tools/npsh' },
    ],
  },
];

/** Adds .is-visible to .reveal-up children when they scroll into view. */
export function useReveal(dep) {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const els = root.querySelectorAll('.reveal-up');
    if (!('IntersectionObserver' in window)) {
      els.forEach((e) => e.classList.add('is-visible'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add('is-visible');
            io.unobserve(en.target);
          }
        }),
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [dep]);
  return ref;
}

const DOCK = ['quote/generate', 'calc/booster', 'schedule', 'literature', 'submittal', 'selector', 'finder', 'drawings', 'proforma', 'orders', 'replies'];

/** macOS Dock: icons magnify under the pointer (spring), labels pop up like the Dock tooltips. */
function Dock({ go }) {
  const items = DOCK.map((r) => ALL_PAGES.find((p) => p.route === r)).filter(Boolean);
  const [mx, setMx] = useState(null);
  const refs = useRef([]);
  const scale = (i) => {
    const el = refs.current[i];
    if (mx == null || !el) return 1;
    const r = el.getBoundingClientRect();
    const d = Math.abs(mx - (r.left + r.width / 2));
    return 1 + 0.55 * Math.max(0, 1 - d / 140);
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 hidden justify-center md:flex">
      <nav className="dock pointer-events-auto" aria-label="Dock" onMouseMove={(e) => setMx(e.clientX)} onMouseLeave={() => setMx(null)}>
        {items.map((it, i) => {
          const sc = scale(i);
          return (
            <button key={it.route} ref={(el) => (refs.current[i] = el)} onClick={() => go(it.route)} className="dock-item group relative" style={{ transform: `scale(${sc})`, marginInline: `${(sc - 1) * 14}px` }} aria-label={it.label}>
              <span className="vibrancy pointer-events-none absolute -top-9 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-[7px] px-2 py-0.5 text-[11px] text-slate-100 group-hover:block">{it.label}</span>
              <AppGlyph item={it} size={46} />
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function Home({ go }) {
  const { duties, schedule, literature, entries, replies, library, project, compliance, drawing, orders } = useStore();
  const openSearch = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
  const clauses = compliance.rows.filter((r) => r.type === 'clause').length;
  const progress = [
    { key: 'booster', label: 'Calculations saved', n: duties.length, route: 'calc/booster', icon: Calculator },
    { key: 'schedule', label: 'Pumps in schedule', n: schedule.rows.length, route: 'schedule', icon: TableProperties },
    { key: 'literature', label: 'Literature documents', n: literature.length, route: 'literature', icon: BookOpen },
    { key: 'compliance', label: 'Compliance clauses', n: clauses, route: 'quote/compliance', icon: FileCheck2 },
    { key: 'submittal', label: 'Submittal sections', n: entries.filter((e) => e.include !== false).length, route: 'submittal', icon: Package },
    { key: 'replies', label: 'Comment replies', n: replies.length, route: 'replies', icon: MessageSquareReply },
    { key: 'orders', label: 'Orders', n: orders.length, route: 'orders', icon: ClipboardList },
  ];
  const start = [
    { key: 'quote', title: 'Start from a quotation', text: 'Upload the quotation PDF – pump items, schedule, literature and the full submittal index are generated for you.', icon: FileInput, cta: 'Quote → Submittal', route: 'quote/generate' },
    { key: 'booster', title: 'Size a pump set', text: 'Booster, transfer, sump or chilled water – calculation sheets in the Greenland format with references on every step.', icon: Calculator, cta: 'Open calculators', route: 'calc/booster', chips: CALC_ITEMS.filter((c) => c.key !== 'drawing') },
    { key: 'drawing', title: 'Calculate from drawings', text: 'Upload riser and floor plans (DWG or CAD PDF) – fixtures, pipe routes and fittings are read for the head calculation.', icon: Route, cta: 'From Drawing', route: 'calc/drawing' },
  ];
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="space-y-9 pb-28 pt-8">
      {/* large title + search (iOS) */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">{today}</p>
          <h1 className="font-display text-[34px] font-bold leading-tight text-slate-50 sm:text-[40px]">{greeting()}</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-slate-400">Greenland Pump Engineering Suite – calculations, schedules, literature, drawings, selection and the A4 submittal in one place.</p>
        </div>
        <button onClick={openSearch} className="press flex h-11 w-full items-center gap-2.5 rounded-[12px] bg-[var(--fill-1)] px-3.5 text-left text-[15px] text-slate-500 hover:bg-[var(--fill-2)] lg:w-96">
          <Search size={18} />
          <span className="flex-1">Search</span>
          <kbd className="hidden rounded-[6px] bg-[var(--fill-1)] px-1.5 py-0.5 text-[11px] text-slate-500 sm:inline">{/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
        </button>
      </section>

      {/* widgets */}
      <section className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_340px]">
        {start.map((c, i) => (
          <div key={c.title} className="card reveal-up is-visible flex flex-col rounded-[24px] p-5" style={{ animation: `pageIn 0.7s var(--spring) ${i * 60}ms both` }}>
            <div className="flex items-center gap-2.5">
              <AppGlyph item={c} size={36} />
              <span className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">{c.cta}</span>
            </div>
            <h3 className="mt-3 font-display text-[19px] font-semibold text-slate-50">{c.title}</h3>
            <p className="mt-1 flex-1 text-[13px] leading-relaxed text-slate-400">{c.text}</p>
            {c.chips && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {c.chips.map((k) => (
                  <button key={k.key} onClick={() => go(`calc/${k.key}`)} className="press rounded-full bg-[var(--fill-1)] px-2.5 py-1 text-xs text-slate-300 hover:bg-[var(--fill-2)] hover:text-slate-50">
                    {k.label.replace(' Pump Set', '').replace('Sump / Sewage', 'Sump')}
                  </button>
                ))}
              </div>
            )}
            <button onClick={() => go(c.route)} className="btn-primary mt-4 self-start !rounded-full">
              Open <ArrowRight size={15} />
            </button>
          </div>
        ))}
        {/* current project widget */}
        <div className="card flex flex-col rounded-[24px] p-5" style={{ animation: 'pageIn 0.7s var(--spring) 180ms both' }}>
          <div className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Current project</div>
          <div className="mt-1 font-display text-[19px] font-semibold text-slate-50">{project.projectName || 'No project set yet'}</div>
          <div className="text-xs text-slate-400">{[project.refNo, project.client, project.consultant].filter(Boolean).join(' · ') || 'Set the project header in Submittal Package'}</div>
          <div className="ios-list mt-3 !rounded-[12px]">
            {progress.map((p) => (
              <button key={p.label} onClick={() => go(p.route)} className="ios-row !py-1.5">
                <AppGlyph item={p} size={22} />
                <span className="flex-1 text-[13px] text-slate-300">{p.label}</span>
                <span className={`tabular-nums text-[13px] font-semibold ${p.n ? 'text-slate-50' : 'text-slate-600'}`}>{p.n}</span>
              </button>
            ))}
          </div>
          {drawing?.plans?.length > 0 && (
            <button onClick={() => go('calc/drawing')} className="press mt-2 rounded-[10px] bg-brand-600/10 px-3 py-2 text-left text-xs text-brand-400">
              {drawing.plans.length} drawing plan(s) open in Calculation from Drawing →
            </button>
          )}
          <button onClick={() => go('submittal')} className="btn-primary mt-3 !rounded-full">
            Compile submittal PDF
          </button>
          <p className="mt-2 text-[11px] text-slate-500">{library.models.length} pump model(s) in the Document Library.</p>
        </div>
      </section>

      {/* app grid (iOS home screen / Launchpad) */}
      {NAV.map((g, gi) => (
        <section key={g.key} style={{ animation: `pageIn 0.7s var(--spring) ${120 + gi * 50}ms both` }}>
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="font-display text-[22px] font-bold text-slate-50">{g.label}</h2>
            <p className="truncate text-[13px] text-slate-500">{g.desc}</p>
          </div>
          <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
            {g.sections
              .flatMap((s) => s.items)
              .map((it) => (
                <button key={it.route} onClick={() => go(it.route)} className="app-icon" title={it.desc}>
                  <AppGlyph item={it} size={64} />
                  <span className="line-clamp-2 max-w-[92px] text-[12px] leading-tight text-slate-200">{it.label}</span>
                </button>
              ))}
          </div>
        </section>
      ))}

      <Dock go={go} />
    </div>
  );
}
