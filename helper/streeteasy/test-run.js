/* ============================================================
   STREETEASY TEST RUN — stage 11 Part A: the small test of decision 55.

     node helper/streeteasy/test-run.js <listings file>

   The listings file has 3 to 5 lines "<job slug> <StreetEasy URL>" (blank
   lines and lines starting # are skipped). Each page is read once, as an
   ordinary visitor, 30-60 s apart (read.js); the first bot check stops the
   run. Everything goes to exports\streeteasy-test-<date>-<time>\ (gitignored):
   each page's HTML and a screenshot, report.json and report.md, with
   Elliman's beds and baths beside StreetEasy's. The database is only read
   (select); nothing is written anywhere else.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const SE = require('./read.js');

const EXPORTS = path.join(__dirname, '..', '..', 'exports');

function readList(file) {
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    .map(l => { const [slug, url] = l.split(/\s+/); return { slug, url }; });
}

function stamp(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function deFacts(row) {
  const F = require('../../assets/js/job-facts.js');
  const de = (row && row.de) || {};
  const baths = de.baths === undefined || de.baths === null || F.deBlank('baths', de.baths) ? null : Number(de.baths);
  return {
    beds: de.beds === undefined || de.beds === null ? null : Number(de.beds),
    baths, halfBaths: de.halfBaths === undefined || de.halfBaths === null ? null : Number(de.halfBaths)
  };
}

function words(n) { return n === null || n === undefined ? '—' : String(n); }

async function main() {
  const file = process.argv[2];
  if (!file) { console.log('Usage: node helper/streeteasy/test-run.js <listings file>'); process.exit(2); }
  const list = readList(file);
  if (list.length < 3 || list.length > 5) { console.log('The test takes 3 to 5 listings; this file has ' + list.length + '.'); process.exit(2); }
  if (list.some(x => !/^https:\/\/streeteasy\.com\//.test(x.url || ''))) { console.log('Every line needs a https://streeteasy.com/ URL.'); process.exit(2); }

  const { loadConfig } = require('../config.js');
  const db = require('../supabase.js').createClient(loadConfig());
  const rows = {};
  for (const x of list) {
    const got = await db.select('properties', { slug: x.slug }, 'id,slug,label,market,stage,kind,de');
    rows[x.slug] = (got || [])[0] || null;
  }

  const started = new Date();
  const dir = path.join(EXPORTS, 'streeteasy-test-' + stamp(started));
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const run = await SE.readPages(list.map(x => x.url), {
    onPage: async (entry, page) => {
      n++;
      if (entry.html) fs.writeFileSync(path.join(dir, 'page-' + n + '.html'), entry.html);
      try { await page.screenshot({ path: path.join(dir, 'page-' + n + '.png'), fullPage: false }); } catch (e) { /* no page to shoot */ }
      console.log(n + '. ' + entry.url + ' → ' + JSON.stringify(entry.result));
    }
  });

  const out = list.map((x, i) => {
    const pg = run.pages[i] || null;
    const r = pg ? pg.result : { notRead: 'run stopped before this page' };
    const row = rows[x.slug];
    return {
      slug: x.slug, url: x.url, found: !!row, market: row && row.market, stage: row && row.stage,
      http: pg && pg.status, result: r, elliman: deFacts(row),
      streeteasy: r && r.beds !== undefined ? { beds: r.beds, baths: r.baths, halfBaths: r.halfBaths, total: SE.bathsTotal(r), status: r.status, activity: r.activity } : null
    };
  });
  const report = { started: started.toISOString(), finished: new Date().toISOString(), stopped: run.stopped, listings: out };
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));

  const md = ['# StreetEasy test run ' + stamp(started), '',
    run.stopped ? '**Stopped at ' + run.stopped.url + ': ' + run.stopped.why + '.** No further page was read.' : '**No bot check.** Every page was read once.', '',
    '| # | Job | StreetEasy beds / baths | Elliman beds / baths | Result | Activity |', '|---|---|---|---|---|---|'];
  out.forEach((o, i) => {
    const se = o.streeteasy, el = o.elliman;
    const elTotal = el.baths === null ? null : el.baths + (el.halfBaths || 0) / 2;
    const res = o.result.blocked ? 'blocked (' + o.result.blocked + ')' : o.result.gone ? 'gone' : o.result.couldNotLoad ? 'could not load' : o.result.notRead ? 'not read' : 'read';
    md.push('| ' + (i + 1) + ' | ' + o.slug + (o.found ? '' : ' (not found in the workspace)') + ' | ' +
      (se ? words(se.beds) + ' / ' + words(se.total) : '—') + ' | ' + words(el.beds) + ' / ' + words(elTotal) + ' | ' + res + ' | ' +
      (se && se.activity ? JSON.stringify(se.activity) : '—') + ' |');
  });
  md.push('', 'Screenshots and pages: page-N.png / page-N.html in this folder. Check each value against its screenshot.');
  fs.writeFileSync(path.join(dir, 'report.md'), md.join('\n') + '\n');
  console.log('Report: ' + dir);
}

main().catch(e => { console.log('FAILED: ' + (e && e.stack || e)); process.exit(1); });
