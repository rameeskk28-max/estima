// Drawing Study – sample run against the bundled drawing library (public/ga-drawings).
// Renders every sheet upright (pdftoppm, 288 dpi), reads it with tesseract.js (same OCR code as the
// browser), extracts the study JSON and generates the schematic sheet (SVG + PDF).
//
//   node scripts/study-samples.mjs [set-id …] [--fixtures]
//   TESS_LANG_PATH=<folder with eng.traineddata.gz>  (default: tesseract.js CDN)
//
// --fixtures also writes the OCR output to scripts/fixtures/study/<id>.json, which the self-test
// (npm test) uses to check the extractor without running OCR.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorker } from 'tesseract.js';
import { DRAWING_SETS } from '../src/lib/gaDrawings.js';
import { uprightPdf } from '../src/lib/study/upright.js';
import { ocrSheet, grayFromRgba } from '../src/lib/study/ocr.js';

const UPNG = createRequire(import.meta.url)('@pdf-lib/upng').default; // PNG decoder bundled with pdf-lib

const args = process.argv.slice(2);
const writeFixtures = args.includes('--fixtures');
const ids = args.filter((a) => !a.startsWith('--'));
const sets = DRAWING_SETS.filter((s) => !ids.length || ids.includes(s.id));
const out = 'selftest-output/study';
mkdirSync(out, { recursive: true });
const PX = 4; // px per pt

const worker = await createWorker('eng', 1, process.env.TESS_LANG_PATH ? { langPath: process.env.TESS_LANG_PATH, cacheMethod: 'none' } : {});
const { extractStudy } = await import('../src/lib/study/extract.js').catch(() => ({}));
const { buildSheet, sheetToSvg, sheetToPdf } = await import('../src/lib/study/sheet.js').catch(() => ({}));
const summary = [];
for (const set of sets) {
  const t0 = Date.now();
  const dir = join(tmpdir(), `study-${set.id}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'up.pdf'), await uprightPdf(readFileSync(`public/${set.file}`)));
  execFileSync('pdftoppm', ['-r', String(72 * PX), '-png', join(dir, 'up.pdf'), join(dir, 'p')]);
  const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const pages = [];
  for (const [i, f] of files.entries()) {
    const buf = readFileSync(join(dir, f));
    const png = UPNG.decode(buf);
    const gray = grayFromRgba(new Uint8Array(UPNG.toRGBA8(png)[0]), png.width, png.height);
    const r = await ocrSheet(worker, buf, { pxPerPt: PX, width: png.width, height: png.height, gray });
    pages.push({ page: i + 1, ...r });
  }
  rmSync(dir, { recursive: true, force: true });
  if (writeFixtures) writeFileSync(`scripts/fixtures/study/${set.id}.json`, JSON.stringify({ id: set.id, file: set.file, pages: pages.map(({ page, words, cells, size }) => ({ page, size, cells, words: words.map((w) => [w.text, w.conf, +w.x0.toFixed(1), +w.y0.toFixed(1), +w.x1.toFixed(1), +w.y1.toFixed(1), ...(w.col || w.head ? [w.col || '', w.head ? 1 : 0] : [])]) })) }));
  let line = `${set.id}: ${pages.length} sheet(s), ${pages.reduce((s, p) => s + p.words.length, 0)} words, ${((Date.now() - t0) / 1000).toFixed(1)} s`;
  if (extractStudy) {
    const doc = extractStudy(pages, { name: set.file.split('/').pop(), kind: 'pdf' });
    writeFileSync(`${out}/${set.id}.json`, JSON.stringify(doc, null, 2));
    const ps = doc.pumpset;
    line += ` → ${ps.application.value || '?'} ${ps.config.value || '?'} ${ps.kw.value ?? '?'} kW ${ps.suction.value ?? '?'}"x${ps.discharge.value ?? '?'}" · ${doc.fittings.length} fittings · ${doc.panel.items.length} panel items · ${doc.issues.length} verify flag(s)`;
    if (buildSheet) {
      const sheet = buildSheet(doc, {});
      writeFileSync(`${out}/${set.id}.svg`, sheetToSvg(sheet));
      writeFileSync(`${out}/${set.id}.pdf`, await sheetToPdf(sheet));
    }
  }
  console.log(line);
  summary.push(line);
}
await worker.terminate();
writeFileSync(`${out}/summary.txt`, summary.join('\n') + '\n');
