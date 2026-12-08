// Proforma invoice built from a Greenland quotation (ERP "QUOTATION" or "SALES QUOTATION" format).
// The invoice always carries the full quotation value (owner's choice); VAT 5 % (UAE).

export const VAT_RATE = 5;

const up = (s) => String(s ?? '').trim();
const fmtNum = (v) => (v == null || v === '' ? '' : String(+Number(v).toFixed(2)));

/** Full item description as quoted: title, make, model / motor, type, arrangement, duty, materials, panel, accessories. */
export function describe(it) {
  const L = [];
  const title = up(it.title);
  if (title) L.push(title.toUpperCase());
  if (up(it.make)) L.push(`Make : ${titleCase(it.make)}`);
  const motor = [up(it.model), it.kw != null ? `${fmtNum(it.kw)} kW` : '', it.rpm ? `${fmtNum(it.rpm)} rpm` : '', it.phase ? `${fmtNum(it.phase)} Phase` : ''].filter(Boolean).join(', ');
  if (motor) L.push(`Model : ${motor}`);
  if (up(it.type)) L.push(`Type : ${up(it.type)}`);
  if (up(it.arrangement)) L.push(`Arrangement : ${up(it.arrangement)}`);
  const duty = [it.flowLps != null ? `Flow : ${fmtNum(it.flowLps)} L/s` : '', it.headM != null ? `Head : ${fmtNum(it.headM)} m` : ''].filter(Boolean).join(', ');
  if (duty) L.push(duty);
  if (up(it.housing)) L.push(`Pump Housing : ${up(it.housing)}`);
  if (up(it.impeller)) L.push(`Impeller : ${up(it.impeller)}`);
  if (up(it.shaft)) L.push(`Shaft : ${up(it.shaft)}`);
  const el = (it.electrical || []).map(up).filter(Boolean);
  if (el.length) L.push(`Control panel : ${el.join(', ')}`);
  // a page number of the quotation can trail the last accessory line ("… at site. 2")
  const me = (it.mechanical || []).map((m) => up(m).replace(/\.\s+\d{1,2}$/, '.')).filter(Boolean);
  if (me.length) {
    L.push('Mechanical accessories :');
    for (const m of me) L.push(`• ${m}`);
  }
  return L.join('\n');
}

function titleCase(s) {
  return up(s)
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

const today = () => new Date().toISOString().slice(0, 10);
const uid = () => `pi-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const blankPi = () => ({
  id: uid(),
  piNo: '',
  date: today(),
  quoteNo: '',
  quoteDate: '',
  project: '',
  currency: 'AED',
  salesperson: '',
  salesContact: '',
  salesEmail: '',
  customer: { name: '', contact: '', address: '', tel: '', email: '', code: '', trn: '' },
  items: [],
  discount: 0,
  vatRate: VAT_RATE,
  quoteTotals: null,
  terms: { payment: '', delivery: '', priceBasis: '', validity: '', warranty: '' },
  notes: '',
  source: '',
  created: new Date().toISOString(),
});

/** Proforma invoice from a parsed quotation (parseQuote) and its printed totals (readTotals). */
export function fromQuote(q, totals = {}, fileName = '') {
  const h = q.header || {};
  const pi = blankPi();
  pi.quoteNo = up(h.quoteNo);
  pi.piNo = pi.quoteNo ? `PI-${pi.quoteNo}` : '';
  pi.quoteDate = up(h.quoteDate).replace(/\s+\d{1,2}:\d{2}\s*(AM|PM)?$/i, '');
  pi.project = up(h.project);
  pi.currency = totals.currency || 'AED';
  pi.salesperson = up(h.salesperson);
  pi.salesContact = up(h.salesContact);
  pi.salesEmail = up(h.salesEmail);
  pi.customer = {
    name: up(h.customer),
    contact: up(h.contact) && up(h.contact) !== up(h.customer) ? up(h.contact) : '',
    address: up(h.customerAddress),
    tel: up(h.customerTel),
    email: up(h.customerEmail),
    code: up(h.customerCode),
    trn: '',
  };
  pi.items = (q.items || []).map((it, k) => ({
    no: it.no ?? k + 1,
    desc: describe(it),
    qty: it.qty ?? 1,
    uom: it.uom || 'NOS',
    unit: it.unitPrice ?? (it.totalPrice != null && it.qty ? it.totalPrice / it.qty : null),
  }));
  pi.discount = totals.discount || 0;
  pi.quoteTotals = { subTotal: totals.subTotal ?? null, vat: totals.vat ?? null, total: totals.total ?? null };
  pi.supplierTrn = totals.trn || '';
  pi.terms = {
    payment: up(h.payment),
    delivery: up(h.leadTime),
    priceBasis: up(h.priceBasis),
    validity: up(h.validity),
    warranty: up(h.warranty),
  };
  pi.source = fileName;
  return pi;
}

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
export const lineTotal = (it) => r2((Number(it.qty) || 0) * (Number(it.unit) || 0));

/** Sub total, discount, VAT and grand total of an invoice. */
export function piTotals(pi) {
  const subTotal = r2(pi.items.reduce((s, it) => s + lineTotal(it), 0));
  const discount = r2(pi.discount);
  const net = r2(subTotal - discount);
  let vat = r2((net * (Number(pi.vatRate) || 0)) / 100);
  // unchanged quotation: keep its VAT (the ERP rounds per line, so it can differ by a fil)
  const q = pi.quoteTotals;
  if (q?.vat != null && q.subTotal != null && Math.abs(q.subTotal - subTotal) < 0.005 && Math.abs(q.vat - vat) <= 0.05 && Number(pi.vatRate) === VAT_RATE) vat = q.vat;
  return { subTotal, discount, net, vat, total: r2(net + vat) };
}

/** Differences between the invoice and the totals printed on the quotation (empty = matches). */
export function checkAgainstQuote(pi) {
  const q = pi.quoteTotals;
  if (!q) return [];
  const t = piTotals(pi);
  const out = [];
  const near = (a, b) => Math.abs(a - b) <= 0.05 + Math.abs(b) * 1e-6;
  if (q.subTotal != null && !near(t.subTotal, q.subTotal)) out.push(`sub total ${money(t.subTotal)} vs quotation ${money(q.subTotal)}`);
  if (q.vat != null && !near(t.vat, q.vat)) out.push(`VAT ${money(t.vat)} vs quotation ${money(q.vat)}`);
  if (q.total != null && !near(t.total, q.total)) out.push(`total ${money(t.total)} vs quotation ${money(q.total)}`);
  return out;
}

export const money = (v) =>
  v == null || v === '' || !Number.isFinite(Number(v)) ? '' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- amount in words ---------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function under1000(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const t = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} Hundred` : '', t].filter(Boolean).join(' ');
}
function words(n) {
  if (n === 0) return 'Zero';
  const parts = [];
  for (const [v, name] of [
    [1e9, 'Billion'],
    [1e6, 'Million'],
    [1e3, 'Thousand'],
    [1, ''],
  ]) {
    const c = Math.floor(n / v) % 1000;
    if (c) parts.push(`${under1000(c)}${name ? ` ${name}` : ''}`);
  }
  return parts.join(' ');
}
/** "UAE Dirhams Six Hundred Seventy-Eight Thousand … and Eighteen Fils Only". */
export function amountInWords(v, currency = 'AED') {
  const n = r2(v);
  const whole = Math.floor(n);
  const fils = Math.round((n - whole) * 100);
  const cur = currency === 'AED' ? ['UAE Dirhams', 'Fils'] : [currency, 'Cents'];
  return `${cur[0]} ${words(whole)}${fils ? ` and ${words(fils)} ${cur[1]}` : ''} Only`;
}
