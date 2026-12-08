import { useEffect, useMemo, useRef, useState } from 'react';
import { ReceiptText, Upload, LoaderCircle, FileDown, Eye, Plus, Trash2, Copy, CheckCircle2, TriangleAlert, Building2, ListOrdered, ScrollText, FilePlus2 } from 'lucide-react';
import { useStore } from '../../store.jsx';
import { brandLogoBytes } from '../../brand.js';
import { Card, Field, NumInput, TextField, downloadBytes, safeName } from '../../components/ui.jsx';
import { blankPi, fromQuote, piTotals, lineTotal, money, checkAgainstQuote, amountInWords } from '../../lib/proforma/pi.js';

// Independent section: its own storage, no links to the submittal / project.
const KEY = 'gl-proforma-v1';
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.list) return s;
  } catch {
    /* ignore */
  }
  return { list: [], current: null };
};

async function loadPdfjs() {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

export function ProformaTab() {
  const { notify } = useStore();
  const [st, setSt] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(st));
    } catch {
      /* quota */
    }
  }, [st]);
  const pi = st.list.find((p) => p.id === st.current) || st.list[0] || null;
  const upd = (patch) => setSt((s) => ({ ...s, list: s.list.map((p) => (p.id === pi.id ? { ...p, ...patch } : p)) }));
  const add = (p) => setSt((s) => ({ list: [p, ...s.list], current: p.id }));

  /* ---------- quotation upload ---------- */
  const [busy, setBusy] = useState('');
  const fileRef = useRef(null);
  const readQuote = async (file) => {
    if (!file) return;
    setBusy('Reading quotation…');
    try {
      const [pdfjs, { extractItems, parseQuote, readTotals }] = await Promise.all([loadPdfjs(), import('../../lib/quote/parse.js')]);
      const raw = await extractItems(new Uint8Array(await file.arrayBuffer()), pdfjs);
      const q = parseQuote(raw);
      if (!q.items.length) throw new Error('No items found in this quotation');
      const p = fromQuote(q, readTotals(raw), file.name);
      add(p);
      const diff = checkAgainstQuote(p);
      notify(diff.length ? `Read ${p.items.length} items – check: ${diff.join('; ')}` : `Proforma invoice ${p.piNo} created – ${p.items.length} items, totals match the quotation`, diff.length ? 'bad' : 'ok');
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not read this quotation', 'bad');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  /* ---------- PDF ---------- */
  const pdf = async (kind) => {
    setBusy(kind === 'view' ? 'Building preview…' : 'Building PDF…');
    try {
      const { buildProformaPdf } = await import('../../lib/proforma/proformaPdf.js');
      const bytes = await buildProformaPdf(pi, await brandLogoBytes());
      if (kind === 'view') {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else downloadBytes(bytes, `${safeName(pi.piNo || 'Proforma_Invoice')}.pdf`);
    } catch (e) {
      console.error(e);
      notify(e.message || 'Could not build the PDF', 'bad');
    } finally {
      setBusy('');
    }
  };

  const t = useMemo(() => (pi ? piTotals(pi) : null), [pi]);
  const diff = useMemo(() => (pi ? checkAgainstQuote(pi) : []), [pi]);

  const setItem = (i, patch) => upd({ items: pi.items.map((it, k) => (k === i ? { ...it, ...patch } : it)) });
  const setCust = (patch) => upd({ customer: { ...pi.customer, ...patch } });
  const setTerm = (patch) => upd({ terms: { ...pi.terms, ...patch } });

  return (
    <div className="space-y-5">
      <Card
        title="Proforma invoice from a quotation"
        icon={ReceiptText}
        actions={
          busy && (
            <span className="flex items-center gap-1 text-xs text-amber-300">
              <LoaderCircle size={13} className="animate-spin" /> {busy}
            </span>
          )
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="btn-primary cursor-pointer">
            <Upload size={16} /> Upload quotation PDF
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => readQuote(e.target.files?.[0])} />
          </label>
          <button className="btn-secondary" onClick={() => add(blankPi())}>
            <FilePlus2 size={16} /> Blank invoice
          </button>
          {st.list.length > 0 && (
            <Field label="Saved proforma invoices" className="min-w-[260px] flex-1">
              <select className="field" value={pi?.id || ''} onChange={(e) => setSt((s) => ({ ...s, current: e.target.value }))}>
                {st.list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.piNo || 'Untitled'} – {p.customer?.name || 'no customer'} – {p.currency} {money(piTotals(p).total)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {pi && (
            <>
              <button className="btn-ghost" title="Duplicate" onClick={() => add({ ...structuredClone(pi), id: blankPi().id, piNo: `${pi.piNo}-copy`, created: new Date().toISOString() })}>
                <Copy size={15} /> Duplicate
              </button>
              <button
                className="btn-ghost hover:!text-red-400"
                onClick={() => confirm(`Delete proforma invoice ${pi.piNo || ''}?`) && setSt((s) => ({ list: s.list.filter((p) => p.id !== pi.id), current: null }))}
              >
                <Trash2 size={15} /> Delete
              </button>
            </>
          )}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Reads Greenland quotations in both formats (ERP “QUOTATION” and “SALES QUOTATION”): customer, project, every item with its full description, quantities, prices and the quotation totals. The invoice carries the full quotation value with 5% VAT. Saved in this browser only.
        </p>
      </Card>

      {!pi ? (
        <p className="text-sm text-slate-500">Upload a quotation to create a proforma invoice.</p>
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card title="Invoice details" icon={ScrollText}>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="PI number" value={pi.piNo} onChange={(v) => upd({ piNo: v })} />
                <Field label="PI date">
                  <input type="date" className="field" value={pi.date} onChange={(e) => upd({ date: e.target.value })} />
                </Field>
                <TextField label="Quotation ref" value={pi.quoteNo} onChange={(v) => upd({ quoteNo: v })} />
                <TextField label="Quotation date" value={pi.quoteDate} onChange={(v) => upd({ quoteDate: v })} />
                <TextField label="Project" value={pi.project} onChange={(v) => upd({ project: v })} className="sm:col-span-2" />
                <TextField label="Salesperson" value={pi.salesperson} onChange={(v) => upd({ salesperson: v })} />
                <TextField label="Salesperson contact" value={pi.salesContact} onChange={(v) => upd({ salesContact: v })} />
                <TextField label="Supplier TRN" value={pi.supplierTrn || ''} onChange={(v) => upd({ supplierTrn: v })} />
                <TextField label="Currency" value={pi.currency} onChange={(v) => upd({ currency: v.toUpperCase() })} />
              </div>
            </Card>
            <Card title="Bill to" icon={Building2}>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Customer name" value={pi.customer.name} onChange={(v) => setCust({ name: v })} className="sm:col-span-2" />
                <TextField label="Attention / contact" value={pi.customer.contact} onChange={(v) => setCust({ contact: v })} />
                <TextField label="Customer code" value={pi.customer.code} onChange={(v) => setCust({ code: v })} />
                <TextField label="Address" value={pi.customer.address} onChange={(v) => setCust({ address: v })} className="sm:col-span-2" />
                <TextField label="Tel" value={pi.customer.tel} onChange={(v) => setCust({ tel: v })} />
                <TextField label="E-mail" value={pi.customer.email} onChange={(v) => setCust({ email: v })} />
                <TextField label="Customer TRN" value={pi.customer.trn} onChange={(v) => setCust({ trn: v })} />
              </div>
            </Card>
          </div>

          <Card
            title={`Items (${pi.items.length})`}
            icon={ListOrdered}
            actions={
              <button className="btn-ghost text-xs" onClick={() => upd({ items: [...pi.items, { no: pi.items.length + 1, desc: '', qty: 1, uom: 'NOS', unit: 0 }] })}>
                <Plus size={14} /> Add item
              </button>
            }
          >
            <div className="space-y-3">
              {pi.items.map((it, i) => (
                <div key={i} className="grid gap-2 rounded-xl border border-line bg-ink-950/40 p-3 md:grid-cols-[48px_1fr_220px]">
                  <Field label="No.">
                    <input className="field text-center" value={it.no} onChange={(e) => setItem(i, { no: e.target.value })} />
                  </Field>
                  <Field label="Description (first line printed bold)">
                    <textarea className="field min-h-[120px] font-mono text-xs leading-5" value={it.desc} onChange={(e) => setItem(i, { desc: e.target.value })} />
                  </Field>
                  <div className="grid grid-cols-2 content-start gap-2">
                    <Field label="Qty">
                      <NumInput value={it.qty} onChange={(v) => setItem(i, { qty: v })} />
                    </Field>
                    <TextField label="UOM" value={it.uom} onChange={(v) => setItem(i, { uom: v })} />
                    <Field label={`Unit price (${pi.currency})`} className="col-span-2">
                      <NumInput value={it.unit ?? ''} onChange={(v) => setItem(i, { unit: v })} />
                    </Field>
                    <div className="col-span-2 flex items-center justify-between text-xs">
                      <span className="text-slate-400">
                        Amount <b className="text-slate-100">{money(lineTotal(it))}</b>
                      </span>
                      <button className="btn-ghost !p-1 hover:!text-red-400" onClick={() => upd({ items: pi.items.filter((_, k) => k !== i) })} aria-label="Remove item">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
            <Card title="Terms & notes" icon={ScrollText}>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="Payment terms" value={pi.terms.payment} onChange={(v) => setTerm({ payment: v })} />
                <TextField label="Delivery" value={pi.terms.delivery} onChange={(v) => setTerm({ delivery: v })} />
                <TextField label="Price basis" value={pi.terms.priceBasis} onChange={(v) => setTerm({ priceBasis: v })} />
                <TextField label="Validity" value={pi.terms.validity} onChange={(v) => setTerm({ validity: v })} />
                <TextField label="Warranty" value={pi.terms.warranty} onChange={(v) => setTerm({ warranty: v })} className="sm:col-span-2" />
                <Field label="Notes" className="sm:col-span-2">
                  <textarea className="field min-h-[70px] text-sm" value={pi.notes} onChange={(e) => upd({ notes: e.target.value })} />
                </Field>
              </div>
            </Card>
            <Card title="Totals" icon={ReceiptText}>
              <dl className="space-y-1.5 text-sm">
                <Row k="Sub total" v={money(t.subTotal)} />
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Discount</dt>
                  <NumInput value={pi.discount} onChange={(v) => upd({ discount: v || 0 })} className="!w-32 text-right" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">VAT %</dt>
                  <NumInput value={pi.vatRate} onChange={(v) => upd({ vatRate: v === '' ? 0 : v })} className="!w-32 text-right" />
                </div>
                <Row k="VAT" v={money(t.vat)} />
                <div className="mt-2 flex items-center justify-between rounded-lg bg-brand-500/15 px-3 py-2">
                  <dt className="font-semibold text-slate-100">Grand total ({pi.currency})</dt>
                  <dd className="text-lg font-bold text-brand-300">{money(t.total)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-[11px] italic text-slate-400">{amountInWords(t.total, pi.currency)}</p>
              {pi.quoteTotals &&
                (diff.length ? (
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs text-amber-200">
                    <TriangleAlert size={14} className="mt-0.5 shrink-0" /> Differs from the quotation: {diff.join('; ')}
                  </p>
                ) : (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300">
                    <CheckCircle2 size={14} /> Matches the quotation totals
                  </p>
                ))}
              <div className="mt-4 flex gap-2">
                <button className="btn-secondary flex-1" disabled={!!busy} onClick={() => pdf('view')}>
                  <Eye size={16} /> Preview
                </button>
                <button className="btn-primary flex-1" disabled={!!busy} onClick={() => pdf('download')}>
                  <FileDown size={16} /> Download PDF
                </button>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-slate-400">{k}</dt>
      <dd className="font-semibold text-slate-100 tabular-nums">{v}</dd>
    </div>
  );
}
