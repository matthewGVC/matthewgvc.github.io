/* ============================================================
   Walk the workspace as each kind of teammate, on real rows, and photograph it.

   The pages are served from this checkout; every database read is answered from a
   local backup folder (node helper/backup.js writes one), so nothing touches the
   live database and nothing is written anywhere. The sellers' tables are private and
   are always answered empty.

     python -m http.server 8096 --bind localhost  (in the checkout)
     BASE=http://localhost:8096 node scripts/walk-roles.js [--who owner,agent-nyc] [--page overview,job] [--size desk,phone] [--out exports/walk-<stamp>]

   BACKUP=exports/supabase-backup-...   which backup to read (default: the newest in exports/)
   COVERS=<folder>                      small photos to answer the `covers` bucket with (default: none, so each listing shows its number)
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const BASE = process.env.BASE || 'http://localhost:8096';
const arg = n => { const i = process.argv.indexOf('--' + n); return i === -1 ? null : process.argv[i + 1]; };

function newestBackup() {
  const dir = path.join(ROOT, 'exports');
  const all = fs.readdirSync(dir).filter(n => /^supabase-(backup|nightly)-/.test(n) && fs.existsSync(path.join(dir, n, 'properties.json')));
  all.sort((a, b) => fs.statSync(path.join(dir, b, 'properties.json')).mtimeMs - fs.statSync(path.join(dir, a, 'properties.json')).mtimeMs);
  return path.join(dir, all[0]);
}
const BACKUP = process.env.BACKUP ? path.resolve(ROOT, process.env.BACKUP) : newestBackup();
const PRIVATE = /seller|^deal_/;   // the sellers' tables, and every table whose name starts deal_ (the team's private deal records): never read from the backup, never shown
const cache = {};
function table(name) {
  if (PRIVATE.test(name)) return [];
  if (!(name in cache)) {
    const f = path.join(BACKUP, name + '.json');
    cache[name] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  }
  return cache[name];
}

/* the people: who the members read answers as */
const WHO = {
  'owner':     { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' },
  'admin':     { name: 'Jonathan Conlon', initials: 'JC', role: 'admin' },
  'marketing': { name: 'Maya Marketing', initials: 'MM', role: 'marketing' },
  'ops-nyc':   { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] },
  'ops-nj-fl': { name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] },
  'agent-nyc': { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] },
  'john':      { name: 'John Gasdaska', initials: 'JG', role: 'team', market: 'NYC', markets: ['NYC'] },
  'agent-nj':  { name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ', markets: ['NJ'] },
  'agent-fl':  { name: 'Nicole Melveney', initials: 'NM', role: 'team', market: 'FL', markets: ['FL'] },
  'site':      { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }   // 0041: the members read is empty for him; my_member answers
};
const SIZES = { desk: { width: 1440, height: 900 }, mid: { width: 1024, height: 768 }, phone: { width: 390, height: 844 } };

/* a small stand-in for the database's filters: enough for what the pages ask */
function col(row, key) {
  const m = key.split('->>'); if (m.length === 2) { const o = row[m[0]]; return o == null ? null : o[m[1]]; }
  const j = key.split('->'); if (j.length === 2) { const o = row[j[0]]; return o == null ? null : o[j[1]]; }
  return row[key];
}
function test(v, expr) {
  let not = false;
  if (/^not\./.test(expr)) { not = true; expr = expr.slice(4); }
  const i = expr.indexOf('.'), op = expr.slice(0, i), x = expr.slice(i + 1);
  let ok;
  if (op === 'eq') ok = String(v) === x;
  else if (op === 'neq') ok = String(v) !== x;
  else if (op === 'in') ok = x.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')).indexOf(String(v)) !== -1;
  else if (op === 'is') ok = x === 'null' ? v == null : String(v) === x;
  else if (op === 'gte') ok = v != null && String(v) >= x;
  else if (op === 'gt') ok = v != null && String(v) > x;
  else if (op === 'lte') ok = v != null && String(v) <= x;
  else if (op === 'lt') ok = v != null && String(v) < x;
  else if (op === 'like' || op === 'ilike') ok = v != null && new RegExp('^' + x.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', op === 'ilike' ? 'i' : '').test(String(v));
  else return null;
  return not ? !ok : ok;
}
function answer(name, params, unknown) {
  let rows = table(name);
  if (rows === null) return null;
  rows = rows.slice();
  let order = null, limit = null, offset = 0;
  for (const [k, v] of params) {
    if (k === 'select') continue;
    if (k === 'order') { order = v; continue; }
    if (k === 'limit') { limit = +v; continue; }
    if (k === 'offset') { offset = +v; continue; }
    if (k === 'or' || k === 'and') { unknown.push(name + '?' + k + '=' + v); continue; }
    rows = rows.filter(r => { const t = test(col(r, k), v); if (t === null) { unknown.push(name + '?' + k + '=' + v); return true; } return t; });
  }
  if (order) {
    const keys = order.split(',').map(s => { const p = s.split('.'); return { k: p[0], desc: p.indexOf('desc') !== -1 }; }).reverse();
    for (const o of keys) rows.sort((a, b) => { const x = col(a, o.k), y = col(b, o.k); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (o.desc ? -1 : 1); });
  }
  if (offset) rows = rows.slice(offset);
  if (limit != null) rows = rows.slice(0, limit);
  // a column read under another name (cover:de->>cover)
  const named = [...params].filter(p => p[0] === 'select').map(p => p[1].split(',')).flat().map(s => s.match(/^(\w+):(\w+->>?\w+)$/)).filter(Boolean);
  if (named.length) rows = rows.map(r => Object.assign({}, r, ...named.map(m => ({ [m[1]]: col(r, m[2]) }))));
  return rows;
}

async function open(browser, who, size, urlPath, log) {
  const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 1, isMobile: size === 'phone', hasTouch: size === 'phone' });
  const page = await ctx.newPage();
  const unknown = [];
  page.on('pageerror', e => log.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') log.push('console: ' + m.text().slice(0, 200)); });
  await page.addInitScript(() => {
    localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 }));
    try { localStorage.setItem('gvc.tour.seen', '999'); } catch (e) { /* about:blank */ }
  });
  if (process.env.OPEN) await page.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));
  await page.route('**/rest/v1/**', r => {
    const u = new URL(r.request().url()), m = r.request().method();
    const parts = u.pathname.split('/'), name = parts.pop().replace(/_seen$/, ''), isRpc = parts.pop() === 'rpc';
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (isRpc) {
      if (name === 'my_roster_id') return json(200, null);
      if (name === 'claim_member') return json(200, WHO[who].role === 'site' ? { role: 'site' } : null);
      if (name === 'my_member') return json(200, WHO[who].role === 'site' ? [WHO[who]] : []);
      log.push('rpc ' + name);
      return json(200, null);
    }
    if (name === 'members') return json(200, WHO[who].role === 'site' ? [] : [WHO[who]]);   // a site lead cannot read the members table
    if (m !== 'GET') { log.push('WRITE ' + m + ' ' + name); return json(201, []); }
    const rows = answer(name, [...u.searchParams], unknown);
    if (rows === null) { log.push('no such table in the backup: ' + name); return json(404, { message: 'relation "public.' + name + '" does not exist' }); }
    return json(200, rows);
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'someone@example.com' }) }));
  await page.route('**/storage/v1/object/public/covers/**', r => {
    const f = process.env.COVERS && path.join(process.env.COVERS, path.basename(new URL(r.request().url()).pathname));
    return f && fs.existsSync(f) ? r.fulfill({ status: 200, contentType: 'image/webp', body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
  });
  await page.route('**/functions/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.route('http://127.0.0.1:47610/**', r => r.abort());
  await page.goto(BASE + urlPath, { waitUntil: 'networkidle' }).catch(e => log.push('goto: ' + e.message));
  await page.waitForTimeout(600);
  [...new Set(unknown)].forEach(x => log.push('filter not understood: ' + x));
  return { ctx, page };
}

module.exports = { open, WHO, SIZES, answer, table, BACKUP, BASE };

if (require.main === module) (async () => {
  /* a real live listing and a real development to open, per market, from the backup */
  const props = table('properties') || [], devs = table('dev_projects') || [];
  const pick = (mk, stage) => (props.filter(p => p.market === mk && p.stage === stage && !p.dev_project_id)[0] || {}).slug;
  const PAGES = {
    overview: () => '/workspace/',
    more: () => '/workspace/more/',
    resell: () => '/workspace/jobs/',
    newdev: () => '/workspace/new-dev/',
    calendar: () => '/workspace/calendar/',
    cheat: () => '/workspace/cheat-sheet/',
    building: () => { const b = (table('buildings') || []).filter(x => x.facts && Object.keys(x.facts).length)[0] || (table('buildings') || [])[0]; return '/workspace/building/?id=' + (b ? b.id : 'none'); },
    site: () => '/workspace/site/',
    errors: () => '/workspace/match/',
    tools: () => '/workspace/tools/',
    guide: () => '/workspace/guide/',
    'add-place': () => '/workspace/add-place/',
    job: w => { const mk = (WHO[w].markets || ['NYC'])[0]; const s = pick(mk, 'Live') || pick(mk, 'In contract') || pick('NYC', 'Live'); return '/workspace/job/?listing=' + s; },
    'job-contract': w => { const mk = (WHO[w].markets || ['NYC'])[0]; return '/workspace/job/?listing=' + (pick(mk, 'In contract') || pick('NYC', 'In contract')); },
    'job-dev': () => '/workspace/job/?dev=' + ((devs.filter(d => /casa/i.test(d.label))[0] || devs[0] || {}).slug)
  };
  const whos = (arg('who') || Object.keys(WHO).join(',')).split(',');
  const pages = (arg('page') || Object.keys(PAGES).join(',')).split(',');
  const sizes = (arg('size') || 'desk,phone').split(',');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const out = path.resolve(ROOT, arg('out') || path.join('exports', 'walk-' + stamp));
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  console.log('backup: ' + path.basename(BACKUP) + '\nout: ' + out);
  for (const w of whos) for (const p of pages) for (const s of sizes) {
    const log = [];
    const { ctx, page } = await open(browser, w, s, PAGES[p](w), log);
    const name = [w, p, s].join('_') + '.png';
    const facts = await page.evaluate(() => ({
      h1: (document.querySelector('h1') || {}).textContent || '',
      nav: [...document.querySelectorAll('.nav a')].map(a => a.textContent.trim()),
      height: document.documentElement.scrollHeight,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      words: document.body.innerText.trim().split(/\s+/).length,
      loadingLeft: [...document.querySelectorAll('body *')].filter(e => e.children.length === 0 && /^loading/i.test((e.textContent || '').trim()) && e.offsetParent !== null).length
    })).catch(e => ({ error: e.message }));
    await page.screenshot({ path: path.join(out, name), fullPage: true, clip: { x: 0, y: 0, width: SIZES[s].width, height: Math.min(facts.height || 900, +(arg('tall') || 4200)) } }).catch(e => log.push('shot: ' + e.message));
    report.push({ who: w, page: p, size: s, url: PAGES[p](w), facts, log: [...new Set(log)] });
    console.log(name + '  ' + JSON.stringify(facts) + (log.length ? '\n    ' + [...new Set(log)].join('\n    ') : ''));
    await ctx.close();
  }
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  await browser.close();
})();
