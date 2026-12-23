/* ============================================================
   Every property and development, side by side: what Asana, Elliman, Drive, the database and the workspace's own page say
   (stage 11c). Reads the stored copies of Asana and Elliman in a backup, Drive's folders on this PC (names only) and the page
   as it draws on the private copy (scripts/audit-copy.js). It changes nothing and judges nothing: it lists differences.

     node scripts/audit-data.js --backup <folder> --out <folder> [--only <words in the label>]

   <out>/data/<NYC|NJ|FL|developments>.md   a block for each one: what each place says, the differences, the Errors lines it has
   <out>/data/pages/<slug>.txt              the page's words, sections open;   <out>/data/data.json   the same as rows
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), { chromium } = require('playwright'), { make } = require('./audit-copy.js');
const AM = require('../assets/js/asana-map.js'), AD = require('../assets/js/address-aliases.js');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i === -1 ? d : process.argv[i + 1]; };
const backup = path.resolve(arg('backup')), out = path.join(path.resolve(arg('out')), 'data'), only = arg('only');
const T = n => JSON.parse(fs.readFileSync(path.join(backup, n + '.json'), 'utf8')), DRIVES = 'G:\\Shared drives';
const SECTION = [[/In Prep/i, 'Prep'], [/Active/i, 'Live'], [/Accepted Offer|Application/i, 'Accepted offer'], [/In Contract|Lease/i, 'In contract'], [/Complete/i, 'Sold/Rented'], [/Graveyard/i, 'Off market'], [/Leads|Pitch/i, 'Pitch'], [/TJ New Dev/i, 'Prep']];
const DE_STAGE = { Active: 'Live', 'Contract Signed': 'In contract', 'In Contract': 'In contract', Pending: 'In contract', 'Under Contract': 'In contract', Sold: 'Sold', Closed: 'Sold', Rented: 'Rented', 'Coming Soon': 'Prep' };
const DATES = { listedOn: '🗓️ Listing Date', exclusiveOn: '🗓️ Exclusive Date', exclusiveExpiresOn: '🗓️ Exclusive Expires', acceptedOfferOn: '🗓️ AO Date', contractOn: '🗓️ CS Date', ccOn: '🗓️ CC Date', closedOn: '🗓️ Closing Date', estListingOn: '🗓️ Est. Listing Date', boardPackageOn: '🗓️ BPS Date', pitchedOn: '🗓️ Pitch' };
const digits = s => (String(s || '').match(/^\s*(\d+)/) || [])[1], money = n => n == null || n === '' ? null : Number(n);
const val = (row, k) => { const f = ((row.core || {}).facts || {})[k]; return f ? f.value : (row.core || {})[k]; };
function drive(rel) { if (!rel) return null; const f = path.join(DRIVES, rel); if (!fs.existsSync(f)) return { missing: true }; const top = fs.readdirSync(f, { withFileTypes: true }).filter(x => x.name !== 'desktop.ini'); return { folders: top.filter(x => x.isDirectory()).map(x => x.name), files: top.filter(x => !x.isDirectory()).length }; }

(async () => {
  fs.mkdirSync(path.join(out, 'pages'), { recursive: true });
  const props = T('properties'), devs = T('dev_projects'), tasks = new Map(T('asana_tasks').map(t => [t.gid, t])), des = T('de_listings'), de = new Map(des.map(d => [d.de_listing_id, d])), pipe = T('dev_pipeline');
  const copy = await make({ backup, port: +arg('port', 8144), cache: path.join(out, 'copy.bin') }), browser = await chromium.launch(), rows = [];
  const { ctx, page } = await copy.open(browser, 'matt', 'desk', '/workspace/', { links: true });
  await ctx.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));
  // what the Overview says about each job, to hold against the job's own page
  await copy.goto(page, '/workspace/'); await page.waitForTimeout(500);
  const over = new Map(await page.$$eval('#jobs a.pj', els => els.map(e => [new URL(e.href).search, { date: (e.querySelector('.pj-d') || {}).textContent || '', meta: (e.querySelector('.pj-m') || {}).textContent || '' }])));
  function twoPages(q, p, say) {
    const o = over.get(q); if (!o) return;
    const d = /\b\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.exec(o.date), n = /\d+ of \d+ steps/.exec(o.meta);
    if (d && !new RegExp('\\b' + d[0] + '\\b').test(p.text)) say('a date on two pages: the Overview says "' + o.date + '", its own page has no ' + d[0]);
    if (n && !p.text.includes(n[0])) say('steps on two pages: the Overview says ' + n[0]);
  }
  async function see(at, slug) {
    await copy.goto(page, at);
    const p = await page.evaluate(() => ({ photos: { row: ((document.querySelector('[data-kit="photos"] .ln-v') || {}).textContent || '').trim(), sets: [...document.querySelectorAll('#phBody .phs > *')].map(e => e.textContent.trim()) }, text: (document.querySelector('main') || document.body).innerText.replace(/\n{2,}/g, '\n'), links: [...document.querySelectorAll('main a[href]')].map(a => [a.innerText.replace(/\s+/g, ' ').trim(), a.href]).filter(l => /asana|elliman|drive\.google|streeteasy/.test(l[1])) }));
    fs.writeFileSync(path.join(out, 'pages', slug + '.txt'), p.text); return p;
  }
  for (const r of props) {
    if (only && !r.label.includes(only)) continue;
    const t = tasks.get(r.asana_gid), f = (t && t.fields) || {}, d = de.get(r.de_listing_id), dr = (d && d.raw) || null, dv = drive(r.drive_folder), diff = [], say = s => diff.push(s);
    const closed = /Sold|Rented|Archived/.test(r.stage || ''), open = !closed && r.stage;
    const p = await see('/workspace/job/?listing=' + r.slug, r.slug), head = p.text.split('\n').slice(0, 45).join(' | ');
    if (/No job called|couldn.t load/i.test(p.text)) say('the page does not open');
    if (r.asana_gid && !t) say('its Asana task is not in the stored copy');
    if (!r.asana_gid && r.stage) say('no Asana task');
    if (t) {
      const sec = (SECTION.filter(x => x[0].test(t.section || ''))[0] || [])[1];
      if (sec && !sec.split('/').includes(r.stage) && !(sec === 'Sold/Rented' && /Sold|Rented/.test(r.stage))) say('stage: workspace ' + r.stage + ', Asana section ' + t.section);
      if (t.completed_at && open) say('its Asana task is ticked done ' + String(t.completed_at).slice(0, 10));
      if (digits(t.name) !== digits(r.label)) say('number: workspace "' + r.label + '", Asana "' + t.name + '"');
      const ap = money(f['💵 Current Price'] || f['💵 Original Price']), wp = money(val(r, 'price')); if (ap && wp && ap !== wp) say('price: workspace ' + wp + ' (' + ((r.core.facts || {}).price || {}).source + '), Asana ' + ap);
      for (const k in DATES) { const a = f[DATES[k]] ? String(f[DATES[k]]).slice(0, 10) : null, w = ((r.milestones || {})[k] || {}).on || null; if (a && w && a !== w) say(k + ': workspace ' + w + ', Asana ' + a); if (a && !w) say(k + ': only Asana has it, ' + a); }
      const rent = /rent/i.test(f['Sale/Rent'] || ''); if (f['Sale/Rent'] && rent !== (r.kind === 'rental')) say('sale or rental: workspace ' + r.kind + ', Asana ' + f['Sale/Rent']);
      const z = f['📍 Zip']; if (z && val(r, 'zip') && String(z) !== String(val(r, 'zip'))) say('zip: workspace ' + val(r, 'zip') + ', Asana ' + z);
      const st = f['📍 State'], mk = { 'New York': 'NYC', 'New Jersey': 'NJ', Florida: 'FL' }[st]; if (mk && r.market && mk !== r.market) say('state: workspace ' + r.market + ', Asana ' + st);
    }
    if (r.de_listing_id && !d) say('its Elliman listing is not in the stored copy');
    if (open && r.stage === 'Live' && !r.de_listing_id) say('active with no Elliman listing');
    if (dr) {
      if (DE_STAGE[dr.status] && DE_STAGE[dr.status] !== r.stage) say('stage: workspace ' + r.stage + ', Elliman ' + dr.status + ' (seen ' + String(d.last_seen).slice(0, 10) + ')');
      if (digits(dr.street) !== digits(r.label)) say('number: workspace "' + r.label + '", Elliman "' + dr.street + ' ' + (dr.unit || '') + '"');
      for (const [k, x] of [['price', dr.price], ['beds', dr.beds], ['baths', dr.baths], ['sqft', dr.sqft]]) { const w = val(r, k); if (x && w && Number(x) !== Number(w)) say(k + ': workspace ' + w + ' (' + (((r.core.facts || {})[k]) || {}).source + '), Elliman ' + x); if (x && !w) say(k + ': only Elliman has it, ' + x); }
      if (dr.unit && r.core.unit && AD.unitKey(dr.unit) !== AD.unitKey(r.core.unit)) say('unit: workspace ' + r.core.unit + ', Elliman ' + dr.unit);
    }
    if (!r.drive_folder && open) say('no Drive folder'); if (dv && dv.missing) say('its Drive folder is not there: ' + r.drive_folder);
    const wrongDrive = { NYC: 'GVC - New York', NJ: 'GVC - New Jersey', FL: 'GVC - Florida' }[r.market]; if (r.drive_folder && wrongDrive && !r.drive_folder.startsWith(wrongDrive + '/')) say('its folder is on another market\'s drive: ' + r.drive_folder);
    if (r.drive_folder && digits(r.label) && !r.drive_folder.includes(digits(r.label))) say('the folder\'s name has another number: ' + r.drive_folder);
    // Elliman stopped showing it: said on its page (after three days, as units.js and match-check.js count it, and a day's grace for when the backup was taken)
    if (r.stage === 'Live' && d && d.last_seen && Date.now() - Date.parse(d.last_seen) > 4 * 864e5) say('last seen on Elliman ' + String(d.last_seen).slice(0, 10) + (/Not on Elliman since/i.test(p.text) ? ' (its page says so)' : ', and its page does not say so'));
    if (p.photos.sets.length && /^\d+$/.test(p.photos.row) && !p.photos.sets.some(x => x.endsWith(p.photos.row))) say('photos: the row says ' + p.photos.row + ', the sets say ' + p.photos.sets.join(', '));
    twoPages('?listing=' + r.slug, p, say);
    const wp = val(r, 'price'); if (open && wp && !p.text.includes(Number(wp).toLocaleString('en-US'))) say('the page does not show the stored price');
    if (/\b(undefined|NaN|null|\[object)\b/.test(p.text)) say('the page shows a code word: ' + /.{0,40}\b(undefined|NaN|null|\[object)\b.{0,30}/.exec(p.text)[0]);
    const lk = p.links; const el = lk.filter(l => /elliman\.com\/listing/.test(l[1]))[0]; if (r.de_listing_id && el && !el[1].includes(r.de_listing_id)) say('the page\'s Elliman link is another listing: ' + el[1]);
    const as = lk.filter(l => /app\.asana/.test(l[1]) && /Asana/.test(l[0]))[0]; if (r.asana_gid && as && !as[1].includes(r.asana_gid)) say('the page\'s Asana link is another task: ' + as[1]);
    rows.push({ kind: 'listing', label: r.label, slug: r.slug, market: r.market || 'none', stage: r.stage, side: r.side, open: !!open, dev: r.dev_project_id ? (devs.filter(x => x.id === r.dev_project_id)[0] || {}).label : null, diff, errors: ((r.match || {}).list || []).map(m => m.code + ' ' + m.text), dismissed: Object.keys((r.match || {}).dismissed || {}),
      asana: t ? Object.assign({ name: t.name, section: t.section }, Object.fromEntries(Object.entries(f).filter(x => x[1] != null && !/Copy|Stats|Drive Link|State/.test(x[0])))) : null, elliman: dr ? { id: d.de_listing_id, street: dr.street, unit: dr.unit, status: dr.status, price: dr.price, beds: dr.beds, baths: dr.baths, half: dr.halfBaths, sqft: dr.sqft, zip: dr.zip, seen: String(d.last_seen).slice(0, 10) } : null,
      drive: { folder: r.drive_folder, top: dv }, facts: Object.fromEntries(Object.entries((r.core || {}).facts || {}).filter(x => !/driveLink|description|headline|Features/.test(x[0])).map(([k, v]) => [k, v.value + ' [' + v.source + ']'])), dates: r.milestones, scanned: r.scan && r.scan.found, page: head });
  }
  for (const v of devs) {
    if (only && !v.label.includes(only)) continue;
    const p = await see('/workspace/job/?dev=' + v.slug, 'dev-' + v.slug), dv = drive(v.drive_folder), diff = [], say = s => diff.push(s);
    if (/No job called|couldn.t load/i.test(p.text)) say('the page does not open');
    twoPages('?dev=' + v.slug, p, say);
    if (!v.drive_folder) say('no Drive folder'); if (dv && dv.missing) say('its Drive folder is not there: ' + v.drive_folder); if (!v.asana_project_gid) say('no Asana project');
    if (/\b(undefined|NaN|null|\[object)\b/.test(p.text)) say('the page shows a code word');
    rows.push({ kind: 'development', label: v.label, slug: v.slug, market: 'developments', stage: v.status, open: true, diff, errors: ((v.match || {}).list || []).map(m => m.code + ' ' + m.text), facts: v.facts, dates: Object.fromEntries(Object.entries(v.milestones || {}).map(([k, m]) => [k, (m.done ? 'done ' : 'due ') + (m.on || '?') + ' [' + (m.source || 'by hand') + ']'])), next: v.next_milestone && { name: v.next_milestone.name, dueOn: v.next_milestone.dueOn }, units: v.unit_count,
      homes: props.filter(x => x.dev_project_id === v.id).map(x => x.label + ' ' + x.stage), pipeline: pipe.filter(l => l.dev_project_id === v.id).map(l => l.name + ' / ' + l.section), schedule: v.schedule && { tasks: (v.schedule.tasks || []).length, done: (v.schedule.tasks || []).filter(x => x.completed).length }, drive: { folder: v.drive_folder, top: dv }, page: p.text.split('\n').slice(0, 60).join(' | ') });
  }
  fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(rows, null, 1));
  for (const m of [...new Set(rows.map(r => r.market))]) {
    const rs = rows.filter(r => r.market === m).sort((a, b) => (b.open - a.open) || a.label.localeCompare(b.label, 'en', { numeric: true }));
    fs.writeFileSync(path.join(out, m + '.md'), '# ' + m + ': ' + rs.length + ', ' + rs.filter(r => r.diff.length).length + ' with a difference\n\n' + rs.map(r => '## ' + r.label + ' (' + r.stage + (r.side && r.side !== 'list' ? ', ' + r.side + ' side' : '') + (r.dev ? ', in ' + r.dev : '') + ')  pages/' + (r.kind === 'development' ? 'dev-' : '') + r.slug + '.txt\n' +
      'DIFFERENCES: ' + (r.diff.length ? '\n- ' + r.diff.join('\n- ') : 'none found by the script') + '\nERRORS PAGE: ' + (r.errors.join(' ; ') || 'nothing') + '\n' + (r.open ? ['asana', 'elliman', 'facts', 'dates', 'scanned', 'next', 'units', 'homes', 'pipeline', 'schedule', 'drive', 'page'].filter(k => r[k] != null).map(k => k.toUpperCase() + ': ' + (typeof r[k] === 'string' ? r[k] : JSON.stringify(r[k]))).join('\n') : 'PAGE: ' + r.page.slice(0, 400)) + '\n').join('\n'));
  }
  console.log(rows.length + ' rows, ' + rows.filter(r => r.diff.length).length + ' with a difference'); const n = {}; rows.forEach(r => r.diff.forEach(x => { const k = x.split(':')[0]; n[k] = (n[k] || 0) + 1; })); console.log(n);
  await browser.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
