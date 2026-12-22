# Greenland Pump Engineering Suite – project guide for Claude

Read this first in every new session. It describes what the site is, how it is built, where things
live and the rules the owner (Ramees, Greenland Equipment & Machinery Est. L.L.C) has set.

## What it is
An open (no site login) web app for Greenland's pump sales/engineering team (Franklin Electric pumps, UAE):
MEP/HVAC pump calculators, pump schedules, technical literature, consultant comment replies,
engineering tools, and an automatic **quotation → technical submittal PDF** builder with a
technical compliance statement and a cloud document library.

- Live site: https://glestima.netlify.app (new Netlify account since Nov 2026). Netlify currently builds the
  production site from branch **`greenland-pump-suite`** – after pushing `main`, also fast-forward that branch
  (`git push origin main:greenland-pump-suite`) until the owner switches Netlify's production branch to `main`.
- Repo: GitHub `rameeskk28-max/estima`, branch `main`
- Supabase project: `glestima` (ref `ryphntbfbuxmugqzkmlg`, region ap-southeast-1)

## Stack
React 19 + Vite 8, Tailwind CSS v4 (`src/index.css`: `@theme`, `@utility`, CSS-variable theming,
`.theme-light`; **macOS / iOS design**: Apple system blue accent (`brand-*` = blue scale), Apple greys (`ink-*`), SF system font stack (Inter fallback),
frosted materials (`.nav-glass`, `.vibrancy`, `.card`, `--sheet-bg`), iOS controls (`.btn-*` press-shrink, `.field` + pop-up chevrons, every checkbox = iOS switch
unless `.plain`, `.segmented`, `.ios-list`/`.ios-row`), spring motion (`--spring`, `--spring-bouncy` linear() curves: `.page-enter` (backwards fill – never leave a transform
on the page, fixed children would break), `.pop-in`, `.sheet-in`, `.banner-in`, `.press`; reduced motion respected), app icons `src/components/AppGlyph.jsx` (one Apple
colour per page key, used in Home grid, Dock, menus, Spotlight, phone menu); appearance `theme` = auto (follows the computer) / light / dark, saved as `uiAppearance`), lucide-react icons, pdf-lib (all PDF output), pdfjs-dist 4.10.38
(reading PDFs), tesseract.js (OCR of scanned specs, lazy-loaded), @supabase/supabase-js (login +
cloud library), pako (PDF compression), @mlightcad/libredwg-web (DWG reading, wasm referenced by path in `readDwg.js` because the package does not export it).

Commands: `npm run dev` · `npm run build` · `npm test` (= `node scripts/selftest.mjs`, synthetic
data only). Browser checks: Playwright with the preinstalled Chromium against `npx vite preview`.

## Navigation
One page map in `src/nav.js` (`NAV` groups in workflow order: Design → Submittal → Replies; `ALL_PAGES`,
`searchPages`) drives the top mega-menus / phone menu (`src/components/Navigation.jsx`), the Ctrl+K search
(`CommandPalette`) and the home dashboard. Add new pages there. Calculator list lives in
`src/modules/home/items.js` (separate module to avoid an import cycle).

## Routing (hash based, `src/App.jsx`)
`#/` home folders (`src/modules/home/Home.jsx` → `FOLDERS`) · `#/quote/generate|compliance|library`
· `#/calc/<booster|transfer|sump|vessel|chw>` · `#/schedule` · `#/literature` · `#/submittal`
· `#/replies` · `#/selector` · `#/finder` · `#/drawings` · `#/study` · `#/proforma` · `#/tools/<key>`. The site is open – no login page (owner's choice).

## Main files
| Area | Files |
|---|---|
| App state (localStorage `pump-submittal-v2`, PDFs in IndexedDB) | `src/store.jsx`, `src/lib/fileStore.js`, `src/lib/backup.js` |
| Cloud library (optional sign-in in Document Library) | `src/lib/cloud.js`, `supabase/migrations/*.sql` |
| Calculators + Excel-style calc sheets (Reference/Basis column) | `src/lib/calcs/*`, `src/lib/hydraulics.js`, `src/lib/ipc.js`, `src/modules/calculators/*` |
| Calc-sheet PDF engine (used by sheets, literature, replies, tools, warranty) | `src/lib/pdf/calcSheet.js`, HTML mirror `src/components/SheetPreview.jsx` |
| Pump schedule (SOM format) | `src/lib/pdf/schedulePdf.js`, `src/modules/schedule/PumpScheduleTab.jsx` |
| Technical literature (transfer, booster ± VFD, circulation, sump) | `src/lib/literature.js`, `src/lib/pdf/literaturePdf.js`, `src/modules/literature/LiteratureTab.jsx` |
| Submittal compile (cover, TOC, dividers, merge, footers) | `src/lib/pdf/compile.js` (`buildPlan`, `compileSubmittal`), `src/modules/submittal/SubmittalBuilder.jsx` |
| Final PDF compression (metadata strip, dedupe, image re-encode) | `src/lib/pdf/compress.js` |
| Quote → submittal (rule-based quote reader for 2 formats: ERP quotation "PRODUCT DESCRIPTION" and Sales Quotation "S.No / Pump Model / Control Panel Includes / Fittings" → `parseSalesQuote`; generator, warranty, document library UI) | `src/lib/quote/parse.js`, `src/lib/quote/generate.js`, `src/modules/quote/QuoteTab.jsx` |
| Technical compliance statement (spec → clause rows, GL TCS layout) | `src/lib/compliance/{spec,readSpec,compliancePdf}.js`, `src/modules/quote/ComplianceTab.jsx` |
| Consultant comment replies (4 columns + annexures, stamp) | `src/lib/replies.js`, `src/lib/pdf/replyPdf.js`, `src/modules/replies/RepliesTab.jsx` |
| Calculation from drawing (DWG → network → critical route → calculator) | `src/lib/drawing/{flatten,network,ppr,building,draw,readDwg,readPdf}.js`, `src/modules/drawing/DrawingTab.jsx` (route `#/calc/drawing`) |
| Order processing (details, quote, LPO, costing & markup, item codes, datasheets → compiled PDF) | `src/lib/orders.js`, `src/modules/orders/OrdersTab.jsx` (route `#/orders`, files `ord-<id>-<section>`; compiled via `compileSubmittal` with `entry.sheets` + `cover: { title, internal }`). Costing: pump/VFD/PV per unit × qty + whole-set panel, assembly and an **optional installation provision** (`common.install` switch, `installCost` lump sum, `installNote`; added to net cost, summary and costing PDF only when on) → net margin on cost |
| Pump Selector (Franklin Electric general catalogues → ranked models → 3-page datasheet: technical data, performance curves, installation/dimensions) | `src/lib/selector/{vector,curves,catalogue,select,datasheetPdf,cache}.js`, `src/modules/selector/SelectorTab.jsx` (route `#/selector`). Catalogue PDFs in library slot `lib-catalogues` (cloud-synced); parsed JSON cached per file id in IndexedDB `pump-selector` (bump `READER_VERSION` in `cache.js` when the reader changes). Curves are digitised from the vector paths (pdfjs operator list); duty tables, motor tables, materials and dimension rows from the text. Duty-table variants handled: split "m" + "³" + "/h" header, phase from `1x230 V` / `3x400 V` headings or a `1 ~` / `3 ~` column (name on its own line between the 1~ and 3~ rows; `3 ~ HH` = HH variant), shared rows split per series (`expandName`: `EGT/F 7 T` → EGT 7 T + EGF 7 T), P₂ [kW] column next to the P₂ heading, current from the table ([A] / 3x400 V), kW from the code (`…-1,6T`), DC pumps (`24CC` → `dc`, only selected with phase = any), technical rows `…M` (1~) / `…T` (3~) merged with the plain dimension row. **Curve-sheet catalogues** (FPS INL vertical in-line: no duty tables, one page per pump size "INL 40-125-2Pole", one head/power curve per impeller "Ø139/2.2" = Ø / kW): fonts without a character map (CID Identity-H, no ToUnicode → pdf.js returns glyph numbers) are detected by `looksGarbled` and the text rebuilt from the operator-list glyph codes in Gotham glyph order (`glyphText.js`); `curves.js` also reads L/s axes (×3.6), thin 1.08 pt curves (fallback per panel), ExtGState line widths (`vector.js` setGState LW), skips label boxes and one misprinted tick; `curveModels` makes one model per impeller (`INL 40-125 F2-0022 Ø139`, code = pole + kW×10), power paired by Ø / label / rank (catalogue label typos fixed against the power curve, power scale ÷10 when η would be impossible), η = ρgQH/P, motor frame + weight from the installation tables. |
| GA & wiring drawings (standard Greenland drawing sets re-titled for the project) | `src/lib/gaDrawings.js` (`DRAWING_SETS`, `pickSet`, `buildGaDrawing`), `src/modules/gaDrawings/GaDrawingsTab.jsx` (route `#/drawings`), set PDFs in `public/ga-drawings/<id>.pdf`. Application = `TYPES` key (type + panel, e.g. `booster-vfd`, `booster-ivfd` inbuilt VFD, `booster-sd` star-delta); `pumpType` (`PUMP_TYPES`: horizontal-ms / vertical-ms / end-suction / inline / submersible) on every set and as an input (mismatch = warning); all technical inputs are dropdowns. **Built from parts**: a set with `parts: { area, units }` (units = repeat bands `[x0,y0,x1,y1]`, all one pump pitch wide; area outside the bands stays fixed) has its GA sheet redrawn for any pump count (`drawComposed`: left / repeated window / right clips per band, scaled to fit) – marked so far: `trfv-30…`, `bsti-15…`, `bsti-22…`, `bst-3-3p-200`, `bst-075-1p-60` (same template as bst-3), `bst-4-3p-500` (cut lines measured on the vector paths; keep cuts off lines and labels). **Sheets assembled per input** (`planSheets`): GA from the best GA drawing (pump type, pump count / composable, vessel arrangement – ≤35 L on the header, bigger floor-standing (`vesselClass`) – kW; DOL/VFD/star-delta GAs count as the same look, inbuilt VFD differs), panel/wiring sheets from the best panel set (`rankPanels`: panel kind `panelKind(type)`, family, pump count, phase, kW; override `panelSetId`). Vessel litres on the vessel body (`vesselLabel` box of the turned "200LTR" word, rewritten in Times) for 8 booster sets – boxes found from the glyph columns next to "PRESSURE VESSEL". **Own sets**: uploaded in the page (`SetEditor.jsx`: tags, sheet kinds, drag legend boxes / drawing area / pump-unit bands on the upright sheet) → `library.settings.gaSets` + PDF in slot `lib-ga-<id>` (cloud-synced); parts marked on standard sets → `library.settings.gaOverrides`. The Drawings menu is independent of the submittal (no Add to Submittal, no project pre-fill). Output pages are true A4 landscape (library sheets are portrait with the drawing turned – embedded and rotated upright). Drawing text is outlined vectors, so fields are white-boxed and re-written; positions are landscape pt from the top-left of the upright drawing (title block identical on all sheets; legend `sl/dl/pv` and existing `dims` measured per set). Add a set: put the PDF in `public/ga-drawings`, add an entry with page kinds + legend boxes. |
| Drawing Study & Generator (pump-set drawing PDF/image → OCR → structured JSON with `[VERIFY ON SITE / DRAFT]` flags → editable data → redrawn A4-landscape schematic, SVG/PNG/PDF/print) | `src/lib/study/{schema,template,ocr,extract,upright,ingest,schematic,sheet}.js`, `src/modules/study/DrawingStudyTab.jsx` (route `#/study`, localStorage `gl-drawing-study-v1`). Every value is a field `{value, conf, verify, src}` (schema `gl-pumpset-study/1`); nothing is guessed – fittings only from the GA legend, flow path flagged as assumed. OCR (tesseract.js, browser): sparse pass + auto-layout pass merged, Greenland title-block cells, ruled tables (panel legend) read cell by cell from rules found in the pixels. One display list (layers piping/equipment/fittings/instruments/electrical/tags/dims/verify/sheet) → SVG and pdf-lib PDF. Sample run: `TESS_LANG_PATH=<dir with eng.traineddata.gz> node scripts/study-samples.mjs [ids] [--fixtures]` (renders with pdftoppm; `--fixtures` refreshes `scripts/fixtures/study/*.json` used by `npm test`). |
| Proforma invoice (independent section: quotation PDF → PI in the site report template) | `src/lib/proforma/{pi,proformaPdf}.js`, `src/modules/proforma/ProformaTab.jsx` (route `#/proforma`, localStorage `gl-proforma-v1`, no store/submittal links). Quote read with `parseQuote` (both formats; ERP rows now give `uom`, `unitPrice`, `totalPrice`) + `readTotals` (sub total, discount, VAT, total, currency, supplier TRN). Owner's choices: full quotation value only, full item description (`describe` from the parsed fields), no bank details, VAT 5 % (an unchanged quote keeps its own VAT figure), amount in words, items kept whole on a page when they fit. |
| Model Finder (Selector menu, independent: Franklin price list / catalogues → model for every duty of a schedule → PDF + Excel) | `src/lib/finder/{match,schedule,readSchedule,xlsx,finderPdf}.js`, `src/modules/finder/FinderTab.jsx` (route `#/finder`, library slot `lib-modelfinder` cloud-synced, parsed via `readCatalogue` + selector cache, state localStorage `gl-model-finder-v1`). Models get `section` (page heading) → `modelCategory` (vertical-ms, horizontal-ms, end-suction, inline, sewage, drainage, borehole; booster-set pages skipped); schedule TYPE/SERVICE → `dutyCategories` order; `findModel` = smallest motor meeting the per-pump duty in the application range, closest head, alternatives. Schedules: consultant PDFs are often scanned strips (one image per table, e.g. P23122 sheets) → `imageBoxes` (viewport coords incl. page /Rotate) → render each table at 2× native (≤ 5000 px) → `findRules` grid (column rules must span the band) → `ocrTableImage`: pass 1 every cell, pass 2 number columns with a digits whitelist in 3 page-seg modes on the value sub-cell + `restoreDecimal` (dot blob between digit blobs) → `dutiesFromRows` (TOTAL flow/kW, D/S/assist from columns or remarks, bar/kPa heads, volts → phase); `checkDecimals` only flags rows whose flow × head does not fit the motor kW. Text-layer PDFs use `tableGrids` (vector) + text. Excel/CSV/paste via `dutiesFromTable` (columns by name; template download). Screenshots (Paste screenshot button = `navigator.clipboard.read`, dashed paste/drop box, Ctrl+V anywhere on the page, or upload; copied Excel cells arrive as tab text and are added directly without OCR) via `readScheduleImage`: scaled to ~2600 px wide, `ocrTableImage` with dark rules, then light Excel grid (`dark: 225`), then `dutiesFromWords` (borderless tables: words → lines → header columns). **Application as per price list**: `APPLICATIONS` (water distribution / pressure boosting, booster sets, hot & cold water circulation – HVAC, irrigation, water treatment, boiler feed, industrial, drainage, wastewater, borehole → the series whose price-list APPLICATIONS list them) and `seriesOf(name)` (EVR, EH, EM, NCV, VL, FNC, FNS, FWX, FWC, FGX, FGR, FLV, FDX, FDP, VS, VSI, SSI, VN…); per duty and as 'apply to all' defaults (`st.defaults`), row value overrides. Own minimal xlsx reader/writer (pako). OCR runs tesseract.js from its CDN (same as spec OCR). Bank details on the proforma invoice: owner decided not needed. |
| Engineering tools (metric + imperial, A4 sheets) | `src/lib/tools.js`, `src/lib/units.js`, `src/modules/tools/ToolsTab.jsx` |
| Branding / credit | `src/brand.js` (logo, company details, "Designed & developed by Ramees" → LinkedIn) |

File-slot keys in IndexedDB: entry ids, `lit-<id>-datasheet|drawing`, `reply-<id>-ann-<annId>`,
`reply-<id>-prev`, library `lib-*`, pump models `libm-<modelId>-datasheet|drawing|catalogue`.
Only `lib-*`/`libm-*` slots sync to the cloud.

## Cloud library (Supabase)
- The site itself is open. Signing in (Document Library → Cloud library) is only needed to save/share
  library documents online; without it the library stays in the browser.
- Users sign in with a **username**; it maps to `<username>@glestima.netlify.app` (no mail sent).
  Public sign-ups are disabled; accounts are created by the admin (existing user: `greenland`).
  Never write passwords into the repo or chat.
- Public config is committed in `.env.production` (`VITE_SUPABASE_URL`, publishable key – safe,
  access is enforced by RLS). Never commit the secret / service-role key.
- Tables `library_state` (one row `main`: models + defaults) and `library_files`; private storage
  bucket `library`. Signed-in users only (see migration). Free plan: 1 GB storage, project pauses
  after ~7 days without use (restore in the Supabase dashboard).
- To manage Supabase from a Claude session: the owner provides a Supabase access token through the
  secure credential form for `api.supabase.com` (Management API: `/v1/projects/<ref>/database/query`,
  `/config/auth`). Create users via SQL into `auth.users` + `auth.identities` with bcrypt
  (`extensions.crypt`), `email_confirmed_at = now()`.

## PDF conventions
- Standard fonts only → sanitize text with `clean()` (WinAnsi); A4 everywhere.
- Report typography (owner, Nov 2026): **Times** for all reports (`loadFonts(doc)` default 'serif'); the submittal
  **cover and table of contents keep Helvetica** (`loadFonts(doc, 'sans')` in `compile.js`) – owner is happy with them.
  Type scale `TYPE` in `theme.js` (title bar 12.5, section bars 9.5, body 9.5, table 8.8 / 8 dense, headings 8.6,
  notes 8.5, small 7.8, footer 8). Calc sheets: 14 mm side margins (L = 40 pt), zebra rows, `fitWrap` shrinks a cell
  (max −2 pt) instead of splitting words. Schedule landscape margins 28 pt. HTML preview (`.a4` in `index.css`,
  `SheetPreview.jsx`) mirrors these sizes.
- Calc-sheet sections: `info`, `steps`, `grid`, `result`, `note`, `image`, `para`; sheet options
  `sheetLabel`, `ref/rev/date`, `signatures:false`, `watermark`, row `tone` colours.
- Compliance statement follows Greenland's existing TCS layout (logo header, project table, green
  PART bars, CLAUSE | SPECIFICATION REQUIREMENT | COMPLIANCE / REMARKS | STATUS, key items,
  signatory + stamp, italic office footer).

## Owner's rules
- Ask before proceeding when a requirement is unclear; offer options.
- Push finished work to `main` (that deploys the site). Commit author `Claude <noreply@anthropic.com>`.
- Don't commit customer quotations, specifications or submittals; tests use synthetic data.
- Keep the macOS / iOS look (owner, Dec 2026: Apple blue accent, Auto appearance following the computer, light/dark switch), the Greenland logo and the developer credit. PDF reports keep their Greenland navy/green styling.
- Don't put the owner's email or other personal details into code, commits or outside services.

## History (most recent last)
Calculators + submittal builder → Netlify deploy → Excel-format calc sheets, pump schedule tab,
animations, themes → technical literature builder → home page folders + credit → comment replies →
engineering tools → quote → submittal + document library + warranty → compliance statement,
manual schedule fields, calc-sheet linking → Supabase cloud library → final PDF compression →
site-wide login page → login page removed again (site open; cloud sign-in only in Document Library) →
calculation from DWG drawings (booster/transfer/sump/CHW; tested on Revit-exported plans with layers P-PIPE,
P-SANR-FIXT, P-PIPE-IDEN; double-line pipes, fittings as blocks, xref background block with sanitary ware) → PDF drawings (vector CAD PDFs: OCG layers, sheet scale,
view transform for orientation; fixtures typed/marked by the user) → trained on villa DWGs (AutoCAD, metres,
single-line pipes, bound xrefs): symbol dictionary (DEFAULT_SYMBOLS + user mapping in `drawing.symbols`),
pipe-layer picker, multi-plan sheets split by floor titles / plan areas, DN vs OD size labels, velocity sizing
of unlabelled pipes → UX re-organisation: grouped mega-menus, Ctrl+K search, home dashboard (Start here /
All tools / Current project), calculators with inputs left + sticky results right from 1280 px → Calculation from Drawings as a 4-step
workflow (Drawings: multi-file upload + auto type riser/plans/ignore · Building: levels, pump level, served range
/ destination · Floors: per-floor drawing dropdown + typed fixtures (`drawing.floorFix`), building totals, critical
floor · Review: editable calculator inputs in `drawing.review`, Save to Submittal via `saveDuty(key, result, inputs)`) → transfer/sump from drawings (own routes `calc/drawing-transfer|sump`,
tank/pit notes via `findTanks`, main via `mainRoute`, plan route optional) → Order Processing folder → datasheet reader (`src/lib/datasheet.js`, Spaix layout: Pump type, MOTOR, Rated power, Electric
current; no item code on Spaix sheets) filling costing + item-code rows.
→ report typography overhaul (Times, larger type scale, 14 mm margins; cover/contents unchanged).
→ link preview (Open Graph tags + `public/og-image.jpg`) → second quotation format (Sales Quotation, GL-FE-…) in the quote reader.
→ Pump Selector (own top-menu group): reads FN end-suction and EM vertical multistage catalogues (models, application range, efficiency/NPSH/power curves, motor current, materials, dimensions + drawing crop); selects by flow/head (ranked: smallest motor, then closest head; operating point on the system curve) and builds the Spaix-layout datasheet (header copied exactly from the Franklin sample: Franklin Electric logo `src/assets/franklin-logo.png`, Helvetica, measured positions; Greenland details in the Supplier block). The selector is independent of the other tools (no project/library links).
→ GA & Wiring Drawings (Submittal menu): 13 bundled 1D+1S sets (booster DOL/VFD, transfer, sump, submersible) picked by application/panel/configuration/kW/sizes;
  title block (project, client, model, configuration, sizes, ref/job no, date, page i/n), legend suction/delivery/vessel sizes and an overall-dimensions table are overwritten; download or add to the submittal
  (section "GENERAL ARRANGEMENT & WIRING DRAWINGS"). 2D+1S samples from the owner still to come – until then the closest 1D+1S set is used with a warning.
→ GA drawings R1: 10 more sets from DRAWING_LIBRARY-R1 (booster inbuilt VFD 1D+1A+1S, booster VFD 3"x3", booster star-delta 11 kW, transfer copper 1D+1S,
  transfer VFD 2D+1S 30 kW, circulation, sump 1D+1A; R1 pp. 29–31 duplicate 23–25), application dropdown merges type + panel, all technical fields dropdowns, landscape PDF output.
→ Drawing Study & Generator (`#/study`): studies the bundled library sets or an uploaded PDF/image (OCR + verify flags), editable study data / JSON, redrawn
  schematic on an A4 landscape sheet (legend, pump-set data, notes + verify list, Greenland title block), pan/zoom viewer with layer toggles, exports PDF/PNG/SVG + print. No DXF / WhatsApp (owner's choice).
→ Drawings as its own top-menu group (GA & Wiring Drawings + Drawing Study, independent of the submittal); pump type per set + input; add own drawing sets with tags and marked boxes;
  GA sheets built from library parts for other pump counts (repeat bands).
→ Drawings rebuilt per input from library parts: GA by pump type / arrangement / pump count, panel & wiring sheets from the set with the matching panel, vessel litres on the vessel body; bst-4 and bst-075-60 marked.
→ Proforma Invoice (own top-menu group `#/proforma`): upload a quotation (ERP or Sales format) → editable PI (details, bill-to, items, terms) → A4 PDF in the report template with totals, VAT, amount in words.
→ Model Finder (Selector menu, `#/finder`): Franklin price list stored as ~1160 models by pump type; duty schedules from consultant PDFs (cell-by-cell OCR with decimal-point recovery), Excel/CSV or pasted rows → type-matched smallest-motor selection with alternatives → PDF + Excel selection sheet. Tested on the P23122 water supply (25 pumps) and drainage (8) schedules.
→ Model Finder: screenshot input (upload / Ctrl+V; ruled, light-grid and borderless tables) and Application (price-list applications) + Series filters per duty and for all rows.
→ macOS / iOS redesign: Apple blue accent, Auto appearance, SF typography, frosted menu bar / popovers / sheets, iOS banners, Spotlight-style search, segmented controls, iOS switches, grouped lists, spring animations; Home as an iOS home screen (widgets, app-icon grid per menu group, macOS Dock with magnification).
→ Selector reads the FE Sewage & Drainage catalogue (ED, EGT, EGF, FWS, FWC, FGR, FLV: 77 models) and more price-list tables (ES, VSF, SSI, EGT…); EGT/EGF/ED in the drainage application.
→ Selector reads the FPS INL vertical in-line catalogue (curve sheets only, fonts without text mapping): 207 models (2- and 4-pole, per impeller Ø) with head, power, NPSH and efficiency; INL in the finder's inline type and water-distribution / circulation / irrigation / industrial applications.
→ Order costing: optional installation provision (switch + scope note + lump-sum cost, counted in net cost and the costing sheet when on).
