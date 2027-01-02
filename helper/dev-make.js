/* ============================================================
   START A DEVELOPMENT, the desktop app's side (R12, migration 0054). A person's ask (a dev_requests row) becomes the development's
   row, its Drive folder and, when it has a construction start, its Asana project: one ask at a time, one step at a time, each step
   saved as it happens. helper/server.js starts it once the app has its port, so only one copy ever works the asks.

     startDevMaker(cfg)  the real one, or null with no account: start-dev.json and start-dev-count.json in the app's home, the one Asana write from
                         helper/asana-write.js (projectMaker), a look every EVERY_MS, and the switch's row on a timer of its own

     const m = createDevMaker({ db, driveRoot, asana, instantiate, switchFile, countFile, now?, sleep?, log? })
       db            the helper's Supabase client (helper/supabase.js)
       asana         the read-only door, { get(path, query, { maxPages }) } (helper/asana/client.js), or null with no token
       instantiate   the ONE write, handed in: async (templateGid, data) → the job Asana answers with ({ gid, status, new_project }).
                     It sends one request, never repeats it, and an error carries .status when Asana answered
       switchFile    start-dev.json (off with no file); countFile: today's count of projects, { day, n }
     await m.runAll()    look at everything there is to do, once; a second call while one runs only asks for another look
     m.poke(), m.start(), m.stop(); m.look() is what the timer does every EVERY_MS: a round, or nothing when the last one, under IDLE_MS ago,
                         found nothing open

     readDevSwitch(file) → { on, markets, existing, templates: { house, building }, privacy }.  The file:
       { "on": true, "markets": ["NJ"], "existing": false, "privacy": "<the value two real projects have>",
         "templates": { "house": { "gid": "<number>", "name": "<its name in Asana>" }, "building": { … } } }
     switchWord(sw)      → what sync_state's `start-dev` row says ('on:NJ'), or null when off (dev-start.js wordOf)
     switchSayer(db, file, now) → say(): writes that row at most once a minute while on, and 'off' once when it is off

   Every save names the claim it belongs to (the row's status, step and started_at), so of two copies of the app only one goes on. A save that
   keeps failing is tried less and less often and given up after TRIES, in words. With nothing open the timer makes one small read a minute.

   One ask, one project. The request to Asana is sent once. Only an answer in REFUSED means nothing was made; after anything else the
   ask stops as "may have been made" and is never sent again: "Check Asana again" only reads. A stop at 'sending' with no job number
   is read the same way. An ask's development has the ask's own id, so a second try can't make a second one.

   It only ever makes folders: nothing on Drive is moved, renamed or deleted. The rules and sentences are assets/js/dev-start.js.
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const JS = path.join(__dirname, '..', 'assets', 'js');
const F = require(path.join(JS, 'dev-start.js'));
const A = require(path.join(JS, 'address-aliases.js'));
const NEAR = require(path.join(JS, 'near-home.js'));
const GP = require(path.join(JS, 'places.js'));
const FR = require(path.join(JS, 'folder-request.js'));
const MK = require(path.join(JS, 'markets.js'));
const RULES = require(path.join(JS, 'drive-rules.js'));
const DA = require(path.join(JS, 'dev-addresses.js'));
const DP = require(path.join(JS, 'dev-pipeline.js'));
const W = require(path.join(JS, 'workspace-data.js'));
const { slugOf } = require(path.join(JS, 'property-library.js'));
const { linked, under, slashes } = require('./fresh-folder.js');
const NT = require('./notices.js');
const { nearData, nearStop } = require('./near-check.js');
const { stillMay } = require('./asana-write.js');
const JOBF = require('../scripts/job-folders.js');

const T = 'dev_requests';
const EVERY_MS = 15 * 1000, IDLE_MS = 60 * 1000, SAY_MS = 60 * 1000, SAME_MS = 3 * 60 * 1000;   // a new word within the minute, the same one every 3 (a page believes it for 15)
const TRIES = 8, LONGEST_WAIT = 10 * 60 * 1000;   // a save that keeps failing: 30 s, 1 min, 2 min … 10 min between tries, then no more
const LOOK_COLS = 'id,status,step,check_asked_at,checked_at,started_at,asked_at', LOOK_CAP = 200;
const REFUSED = [400, 401, 403, 404, 409, 422, 429];   // Asana answered and made nothing
const DAILY = 3, LIST_PAGES = 5, MAX_LOOKS = 60;
const FAST_MS = 5 * 1000, FAST_FOR = 2 * 60 * 1000, SLOW_MS = 60 * 1000, GIVE_UP = 30 * 60 * 1000, EARLY_MS = 5 * 60 * 1000;
const PRIVACY = ['private', 'private_to_team', 'public_to_workspace'];
const JOB_FIELDS = 'status,new_project.gid,new_project.name';
const DEV_COLS = 'id,slug,label,market,status,archived_at,facts,drive_folder,folder_state,asana_project_gid,house_listing_id,version';

const lc = s => String(s).toLowerCase();
/* a stop whose sentence a person reads */
const stop = say => Object.assign(new Error(say), { say });
/* the row is no longer as this run left it: whoever moved it goes on with it */
const moved = () => Object.assign(new Error('the ask was moved meanwhile'), { moved: true });

/* ---------- the switch and the day's count ---------- */
function readDevSwitch(file) {
  const off = { on: false, markets: [], existing: false, templates: {}, privacy: null };
  try {
    const j = JSON.parse(fs.readFileSync(typeof file === 'function' ? file() : file, 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.on !== true || !Array.isArray(j.markets)) return off;
    const markets = F.offered(j.markets.filter(m => typeof m === 'string'));
    if (!markets.length) return off;
    const templates = {};
    ['house', 'building'].forEach(k => {
      const t = j.templates && j.templates[k];
      if (t && /^\d{1,30}$/.test(String(t.gid)) && F.plain(t.name)) templates[k] = { gid: String(t.gid), name: String(t.name) };
    });
    return { on: true, markets, existing: j.existing === true, templates, privacy: PRIVACY.indexOf(j.privacy) !== -1 ? j.privacy : null };
  } catch (e) { return off; }
}
const switchWord = sw => F.wordOf(sw);

/* today's count: { n }, or { bad } when the file is there and can't be trusted (that is the cap reached) */
function readCount(file, today) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { n: 0 } : { bad: true }; }
  try {
    const j = JSON.parse(raw);
    if (!j || !/^\d{4}-\d{2}-\d{2}$/.test(j.day) || !Number.isInteger(j.n) || j.n < 0 || j.day > today) return { bad: true };
    return { n: j.day === today ? j.n : 0 };
  } catch (e) { return { bad: true }; }
}

/* ---------- pure bits ---------- */
/* every short name the code's own lists give a development: a new row with one of them would take on its settings */
function codeSlugs() {
  return Object.keys(W.HOMES).concat(Object.keys(DP.LINKS).map(g => DP.LINKS[g].slug), Object.keys(DA.BY_SLUG));
}
/* the short names to try, best first: the name (or street), then with the town, then numbered */
function slugsFor(name, town, taken) {
  const base = slugOf(name).slice(0, 80), long = town ? slugOf(base + '-' + town) : base, out = [];
  const has = s => taken.indexOf(s) !== -1 || out.indexOf(s) !== -1;
  [base, long].forEach(s => { if (!has(s)) out.push(s); });
  for (let n = 2; out.length < 5; n++) if (!has(long + '-' + n)) out.push(long + '-' + n);
  return out;
}
/* does this Asana project's name hold the address, or is it the name? */
function namesPlace(project, address, name) {
  const s = String(project || '');
  if (name && F.plain(s) === F.plain(name)) return true;
  if (!address) return false;
  if ((' ' + F.plain(s) + ' ').indexOf(' ' + F.plain(address) + ' ') !== -1) return true;
  for (const m of s.matchAll(/(^|[^0-9A-Za-z])(\d+)/g)) {
    const from = s.slice(m.index + m[1].length);
    if (A.sameStreet(from.split(/\s+[-–—|]\s+|[,(:|]/)[0], address) || A.startsWithAddress(from, address)) return true;
  }
  return false;
}
/* "4 - Amalfi", "6A - 12 Sample St" and "1. Old" without their number */
const unnumbered = s => String(s).replace(/^\s*\d{1,3}[A-Za-z]?\s*[-–—.)]\s+(?=\S)/, '');
/* the folders of a new development, by what it is, as paths inside its own */
function shapeOf(kind) {
  if (kind === 'building') return RULES.layout('newdev').map(f => f.name);
  if (kind === 'two') return ['House 1', 'House 2'].reduce((out, h) => out.concat([h], RULES.STARTER.map(s => h + '/' + s)), []);
  return RULES.STARTER.slice();
}
/* holds nothing but empty folders of that shape? */
function onlyShape(abs, shape) {
  const ok = shape.map(lc);
  return (function walk(dir, rel) {
    return fs.readdirSync(dir, { withFileTypes: true }).every(e => {
      if (e.isFile() && (RULES.isJunk(e.name) || e.name.startsWith('.'))) return true;
      const r = rel ? rel + '/' + e.name : e.name;
      return e.isDirectory() && ok.indexOf(lc(r)) !== -1 && walk(path.join(dir, e.name), r);
    });
  })(abs, '');
}

function createDevMaker(o) {
  const db = o.db, root = path.resolve(o.driveRoot);
  const clock = o.now || (() => new Date());
  const ms = () => +clock(), iso = () => clock().toISOString();
  const sleep = o.sleep || (n => new Promise(r => setTimeout(r, n)));
  const log = o.log || (() => {});
  const sw = () => readDevSwitch(o.switchFile);
  let running = null, again = false, timer = null, open = true, last = -Infinity, taken = false;
  const trouble = new Map();   // ask id → { n, next, over, key }: the asks whose saves keep failing

  /* ---------- saving the ask ---------- */
  /* one save, tried twice, only while the row is still as this run left it: its status, its step and, while it is worked on, this claim's own
     stamp. No row: someone moved it, unless a first save whose answer was lost had landed */
  async function save(req, patch) {
    let err = null;
    const mine = { id: req.id, status: req.status }, working = req.status === 'working';
    if (req.step) mine.step = req.step;
    if (working && req.started_at) mine.started_at = req.started_at;
    for (let i = 0; i < 2; i++) {
      try {
        const rows = await db.update(T, mine, patch);
        if (rows.length) return Object.assign(req, rows[0]);
        const now = err ? (await db.select(T, { id: req.id }, '*', { limit: 1 }))[0] : null;
        if (now && (!working || Date.parse(now.started_at) === Date.parse(req.started_at)) && Object.keys(patch).every(k => k === 'finished_at' || String(now[k]) === String(patch[k]) || Date.parse(now[k]) === Date.parse(patch[k]))) return Object.assign(req, now);
      } catch (e) { err = e; continue; }
      throw moved();
    }
    throw err;
  }
  const failed = (req, message, more) => save(req, Object.assign({ status: 'failed', message: String(message).slice(0, 500), finished_at: iso() }, more || {}));
  const done = (req, more) => save(req, Object.assign({ status: 'done', message: null, finished_at: iso() }, more || {}));
  const devRow = async id => (await db.select('dev_projects', { id }, DEV_COLS, { limit: 1 }))[0] || null;
  const note = (id, field, was, is) => ({ dev_project_id: id, at: iso(), field, old_value: was || null, new_value: is, source: 'Helper' });
  async function noted(rows) { try { await db.insert('changes', rows); } catch (e) { log('start a development: the change could not be logged: ' + e.message); } }
  const devId = req => req.ask === 'new' ? req.id : req.dev_project_id;

  /* write to the development's row only as it was read, up to three times. pick(row) → a patch, or null when there is nothing to do */
  async function patchDev(id, pick) {
    for (let i = 0; i < 3; i++) {
      const row = await devRow(id);
      if (!row) return { gone: true };
      const patch = pick(row);
      if (!patch) return { row };
      try { const rows = await db.update('dev_projects', { id }, patch, { version: row.version }); return { row: rows[0] || Object.assign(row, patch), was: row, wrote: true }; }
      catch (e) { if (e.name !== 'ConflictError') throw e; }
    }
    throw stop(F.SAY.changed);
  }

  /* ---------- the switch, before every step up to the send ---------- */
  function mayGo(req, existing) {
    const s = sw();
    if (!s.on) throw stop(F.SAY.off);
    if (s.markets.indexOf(req.market) === -1) throw stop(F.SAY.notHere(req.market));
    if (existing && !s.existing) throw stop(F.SAY.notStartedHere);
    return s;
  }
  /* whoever asked may still ask: a request can wait for days while the computer is off. Try again makes it the ask of whoever presses it (0082) */
  async function asker(req) {
    mayGo(req);   // switched off is said first: it is so whoever asked
    let ok; try { ok = !!req.asked_by && await stillMay(db, { user_id: req.asked_by }, req.market); } catch (e) { throw stop(F.SAY.noRecords); }
    if (!ok) throw stop(F.SAY.person);
  }
  async function step(req, name, existing) { mayGo(req, existing); await save(req, { step: name }); }

  /* ---------- 1. the checks ---------- */
  const formOf = req => ({ market: req.market, kind: req.kind, address: req.address, name: req.name, town: req.town, units: req.units, startOn: req.start_on, pipeline: req.pipeline });
  /* another ask for this development that may have made a project */
  async function otherAsk(req) {
    const rows = await db.select(T, { dev_project_id: devId(req) }, 'id,status,step', { limit: 50 });
    if (rows.some(r => r.id !== req.id && (r.step === 'sending' || r.step === 'making') && r.status !== 'done' && r.status !== 'cleared')) throw stop(F.SAY.other);
  }
  async function listingsAt(req) {
    const seen = new Map();
    for (const like of F.patterns(req.address).map(s => s.replace(/\*/g, '%'))) for (const col of ['core->>address', 'label']) {
      const rows = await db.select('properties', { market: req.market }, F.LISTING_COLS, { where: [col + '=ilike.' + like], limit: F.LISTING_CAP + 1 });
      if (rows.length > F.LISTING_CAP) throw stop(F.SAY.tooMany);
      rows.forEach(r => seen.set(r.id, r));
    }
    return Array.from(seen.values());
  }
  async function pipelineLines(req) {
    const picked = req.pipeline || [];
    for (const l of picked) {
      const row = (await db.select('dev_pipeline', { asana_gid: l.gid }, 'asana_gid,name,state,dev_project_id,gone_at', { limit: 1 }))[0];
      if (!row || row.gone_at || row.state !== req.market) throw stop(F.SAY.lineGone);
      if (row.dev_project_id && row.dev_project_id !== req.id) throw stop(F.SAY.lineTaken);
    }
    if (picked.length || req.confirmed_new) return;
    const same = F.lines(formOf(req), await db.select('dev_pipeline', { state: req.market }, 'asana_gid,name,town,state,units,dev_project_id,gone_at', { limit: 500 })).same;
    if (same.length) throw stop(F.SAY.lineThere(F.bare(same[0].name)));
  }
  async function checkNew(req) {
    const bad = F.problem(formOf(req), ms());
    if (bad) throw stop(bad);
    const own = await devRow(req.id);
    if (!own && req.dev_project_id) throw stop(F.SAY.deleted);
    if (own && own.archived_at) throw stop(F.SAY.notLive);
    const devs = await db.select('dev_projects', {}, 'id,slug,label,market,status,archived_at,facts,drive_folder');
    const here = F.compare(formOf(req), devs.filter(d => d.id !== req.id)).stop;   // a near match: nearHere, below
    if (here) throw stop(here.say);
    if (!own) await pipelineLines(req);   // once its development is there, a line that has moved on is left where it is (development)
    const at = await listingsAt(req), h = F.houses(formOf(req), at, req.id);
    if (h.stop) throw stop(h.stop);
    await otherAsk(req);
    if (!own) await nearHere(req, devs, h.house);   // its page is there already: it was asked before that was made
    const seen = { own, devs, house: h.house || null };
    seen.homes = seen.house || (own && at.find(p => p.id === own.house_listing_id)) || null;   // whose own folder counts, whatever its stage by now
    if (!own || !linked(own)) whereFolder(req, seen);   // a folder in the way stops it now, before anything is made
    return seen;
  }
  /* may it be something we have already, spelled a way the checks above don't know? Asked until the person has said each is a different one (near-home.js) */
  async function nearHere(req, devs, house) {
    const all = { props: await db.select('properties', { market: req.market }, 'id,slug,label,market,stage,side,dev_project_id,address:core->>address,unit:core->>unit,city:core->>city'), pitches: await db.select('pitches', { market: req.market }, 'id,slug,label,market,address:core->>address,unit:core->>unit,city:core->>city') };
    const d = await nearData(db, req.market, all), picked = (req.pipeline || []).map(l => String(l.gid));
    d.props = d.props.filter(p => p.stage && !(house && p.id === house.id) && p.id !== req.listing_id);
    d.devs = devs;
    d.lines = picked.length || req.confirmed_new ? [] : d.lines;   // the form's own question about the pipeline was answered
    nearStop(NEAR.found({ address: req.address, town: req.town }, d, { market: req.market, state: (MK.get(req.market) || {}).name, dev: true, own: req.id, readings: FR.readings, streetsOf: F.streetsOf, sameTown: GP.sameTown }), req);
  }
  async function checkProject(req) {
    const dev = await devRow(req.dev_project_id);
    if (!dev) throw stop(F.SAY.deleted);
    if (dev.market !== req.market) throw stop(F.SAY.movedState);
    if (dev.archived_at || (dev.status && dev.status !== 'active')) throw stop(F.SAY.notLive);
    const maker = (await db.select(T, { id: dev.id }, 'id,ask,status', { limit: 1 }))[0];
    if (maker && maker.status !== 'done' && maker.status !== 'cleared') throw stop(F.SAY.other);
    mayGo(req, !maker);
    await otherAsk(req);
    return { dev, existing: !maker };
  }

  /* ---------- 2. the development ---------- */
  function factsOf(req) {
    const f = { kind: req.kind === 'building' ? 'multi' : 'sfh', address: req.address };
    if (req.town) f.town = req.town;
    if (req.units) f.units = req.units;
    if (req.homes) f.homes = req.homes;
    // who typed them, as a fact typed on the page says it
    const on = DP.nyDay(Date.parse(req.asked_at) || ms()), s = { from: 'Matt', by: req.asked_name || 'the start form', on };
    f.sources = {}; ['kind', 'address', 'town', 'units'].forEach(k => { if (f[k]) f.sources[k] = s; });
    if ((req.pipeline || []).length) f.pipeline = req.pipeline;
    return f;
  }
  async function development(req, seen) {
    if (!seen.own) {
      const facts = factsOf(req);
      let made = false;
      for (const slug of slugsFor(req.name, req.town, seen.devs.map(d => d.slug).concat(codeSlugs()))) {
        try { await db.insert('dev_projects', { id: req.id, slug, label: req.name, market: req.market, status: 'active', facts }); made = true; break; }
        catch (e) {
          if (await devRow(req.id)) { made = true; break; }   // it landed and the answer was lost
          if (e.status !== 409) throw e;                      // 409: someone took that short name in the same moment
        }
      }
      if (!made) throw stop(F.SAY.slug);
    }
    if (req.dev_project_id !== req.id) await save(req, { dev_project_id: req.id });
    for (const l of req.pipeline || []) {
      const row = (await db.select('dev_pipeline', { asana_gid: l.gid }, 'asana_gid,dev_project_id', { limit: 1 }))[0];
      if (row && !row.dev_project_id) await db.update('dev_pipeline', { asana_gid: l.gid }, { dev_project_id: req.id, lot: l.lot || null });
      else if (row && row.dev_project_id !== req.id) {
        if (!seen.own) throw stop(F.SAY.lineTaken);
        await patchDev(req.id, d => {   // another development has it now: this one no longer claims it
          const facts = Object.assign({}, d.facts), was = Array.isArray(facts.pipeline) ? facts.pipeline : [], left = was.filter(x => String(x.gid) !== String(l.gid));
          if (left.length === was.length) return null;
          if (left.length) facts.pipeline = left; else delete facts.pipeline;
          return { facts };
        });
      }
    }
    if (seen.house) {
      const h = seen.house;
      if (h.dev_project_id !== req.id) {
        try { await db.update('properties', { id: h.id }, { dev_project_id: req.id }, { version: h.version }); }
        catch (e) { if (e.name === 'ConflictError') throw stop(F.SAY.changed); throw e; }
      }
      const w = await patchDev(req.id, d => d.house_listing_id ? null : { house_listing_id: h.id });
      // said as the Asana read says it: a link whose last word in the history is that moves by itself when the house is listed again
      if (w.wrote) await noted([Object.assign(note(req.id, 'house_listing_id', null, h.id), { source: 'Asana' })]);
      if (req.listing_id !== h.id) await save(req, { listing_id: h.id });
    }
  }

  /* ---------- 3. the folder ---------- */
  const abs = p => path.resolve(root, ...p.split('/'));
  /* every folder on the way that exists is a real one */
  function realWay(p) {
    let cur = root;
    for (const seg of p.split('/')) {
      cur = path.join(cur, seg);
      let st;
      try { st = fs.lstatSync(cur); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
      if (st.isSymbolicLink() || !st.isDirectory()) throw stop(F.SAY.folderLink(seg));
    }
  }
  const mkdir = p => { try { fs.mkdirSync(abs(p)); } catch (e) { if (e.code !== 'EEXIST') throw e; } };
  /* where its folder is or goes, reading only: { at, adopt }. Anything in the way is a stop. seen: checkNew's */
  function whereFolder(req, seen) {
    const m = MK.get(req.market), base = m.folders.newdev, name = req.name, devs = seen.devs;
    if (!fs.existsSync(path.join(root, m.drive))) throw stop(F.SAY.noDrive);
    if (!fs.existsSync(abs(base))) throw stop(F.SAY.noRoot);
    realWay(base);
    if (seen.homes && linked(seen.homes)) {   // its house brings its own folder: used as it stands, or a stop, never a second one
      const at = slashes(seen.homes.drive_folder), a = abs(at);
      const inside = under(at, base) && a.indexOf(abs(base) + path.sep) === 0, taken = devs.some(d => d.id !== req.id && lc(slashes(d.drive_folder)) === lc(at));
      if (!inside || taken) throw stop(F.SAY.houseFolder(at));
      realWay(at);
      if (!fs.existsSync(a)) throw stop(F.SAY.houseFolder(at));
      return { at, adopt: true };
    }
    if (F.badFolder(name) || path.dirname(abs(base + '/' + name)) !== abs(base)) throw stop(F.problem(Object.assign(formOf(req), { name: '' })) || F.SAY.wrong);
    const top = fs.readdirSync(abs(base), { withFileTypes: true }).filter(e => !e.isFile()), there = top.map(e => e.name);
    const exact = there.find(n => lc(n) === lc(name)), at = base + '/' + (exact || name), shape = shapeOf(req.kind);
    const looks = n => [n, unnumbered(n)].some(x => F.plain(x) === F.plain(name) || namesPlace(x, req.address));
    // beside it, and one level down in the others (New Development/Westwood/<house>)
    const like = there.find(n => n !== exact && looks(n)) || top.filter(e => e.isDirectory() && e.name !== exact).reduce((hit, e) => {
      if (hit) return hit;
      const inIt = fs.readdirSync(abs(base + '/' + e.name), { withFileTypes: true }).find(x => !x.isFile() && looks(x.name));
      return inIt ? e.name + '/' + inIt.name : null;
    }, null);
    if (like) throw stop(F.SAY.folderLike(base + '/' + like));
    // spelled a way the rule doesn't know; one that is another development's was asked about as that development
    const theirs = p => devs.some(d => d.id !== req.id && d.drive_folder && (under(slashes(d.drive_folder), p) || under(p, slashes(d.drive_folder)))), near = [];
    const look = (n, p) => { if (p !== base + '/' + exact && !theirs(p) && NEAR.near({ address: req.address }, { text: unnumbered(n) })) near.push(NEAR.folder(p, n)); };
    top.forEach(e => { look(e.name, base + '/' + e.name); if (e.isDirectory() && e.name !== exact) fs.readdirSync(abs(base + '/' + e.name), { withFileTypes: true }).forEach(x => { if (!x.isFile()) look(x.name, base + '/' + e.name + '/' + x.name); }); });
    nearStop(near, req, 'If it is this development\'s, ask Matt to rename it to ' + name + ', then press Try again. If it is another one\'s, say so here.', seen.own ? 'No folder was made.' : '');
    realWay(at);
    if (exact && (!onlyShape(abs(at), shape) || devs.some(d => d.id !== req.id && lc(d.drive_folder || '') === lc(at)))) throw stop(F.SAY.folderFull(at));
    return { at, adopt: false };
  }
  function makeFolder(req, seen) {
    const { at, adopt } = whereFolder(req, seen);
    if (adopt) return at;
    mkdir(at);
    if (req.kind === 'house') JOBF.run('sfh', abs(at), true);
    else if (req.kind === 'two') ['House 1', 'House 2'].forEach(h => { mkdir(at + '/' + h); JOBF.run('sfh', abs(at + '/' + h), true); });
    else shapeOf(req.kind).forEach(f => mkdir(at + '/' + f));
    return at;
  }
  async function folder(req, seen) {
    const dev = await devRow(req.id);
    if (!dev) throw stop(F.SAY.deleted);
    if (linked(dev)) return;   // whatever is in it
    const at = makeFolder(req, seen);
    const w = await patchDev(req.id, d => linked(d) ? null : { drive_folder: at, folder_state: 'linked' });
    if (w.gone) throw stop(F.SAY.deleted);
    if (w.wrote) await noted([note(req.id, 'drive_folder', w.was.drive_folder, at)]);
  }

  /* ---------- 4. the project ---------- */
  const today = () => DP.nyDay(ms());
  async function read(p, query, opts) {
    if (!o.asana) throw stop(F.SAY.notReady);
    return o.asana.get(p, query, opts);
  }
  /* the template for what it is: there, and named as expected. → { gid, team, privacy } */
  async function template(req, house) {
    const over = NT.refusedPress('start a development', req.notices_ok);   // said before anything is made: nobody was warned, or the one exception is switched off
    if (over) throw stop(over.message);
    const s = mayGo(req), t = s.templates[house ? 'house' : 'building'];
    if (!t || !s.privacy || !o.asana || !o.instantiate) throw stop(F.SAY.notReady);
    let row;
    try { row = (await read('/project_templates/' + t.gid, { limit: null, opt_fields: 'name,team.gid,requested_dates.gid,requested_dates.name' }))[0]; }
    catch (e) { throw stop([401, 403, 404].indexOf(e.status) !== -1 ? F.SAY.noTemplate : F.SAY.asanaAway); }
    if (!row || F.plain(row.name) !== F.plain(t.name)) throw stop(F.SAY.wrongTemplate);
    if (!row.team || !row.team.gid) throw stop(F.SAY.noTemplate);
    const dates = row.requested_dates || [];
    if (dates.some(d => String(d.gid) !== '1')) throw stop(F.SAY.otherDate);   // 1 is the start; 2 is a due date
    return { gid: t.gid, team: String(row.team.gid), dated: dates.length > 0, privacy: s.privacy };
  }
  function countLeft() {
    const c = readCount(o.countFile, today());
    if (c.bad) throw stop(F.SAY.countBad);
    if (c.n >= DAILY) throw stop(F.SAY.cap);
    return c.n;
  }
  function putCount(day, n) {
    try { fs.writeFileSync(o.countFile, JSON.stringify({ day, n })); } catch (e) { throw stop(F.SAY.countBad); }
  }
  function giveBack(day) {
    const c = readCount(o.countFile, day);
    if (!c.bad && c.n > 0) try { fs.writeFileSync(o.countFile, JSON.stringify({ day, n: c.n - 1 })); } catch (e) { log('start a development: the count could not be handed back'); }
  }
  /* what it is: the form said for a new one; for one already here its facts, its homes, its house. Nothing says: a stop */
  function kindOf(req, dev) {
    if (req.ask === 'new') return req.kind;
    const k = (dev.facts || {}).kind, n = W.homesOf(dev);
    if (k === 'multi') return 'building';
    if (k === 'sfh' || n || dev.house_listing_id) return n === 2 ? 'two' : 'house';
    throw stop(F.SAY.noKind);
  }
  const teamList = (team) => read('/teams/' + team + '/projects', { opt_fields: 'name,created_at' }, { maxPages: LIST_PAGES });

  async function project(req, existing) {
    const dev = await devRow(devId(req));
    if (!dev) throw stop(F.SAY.deleted);
    if (dev.asana_project_gid) return done(req, { project_gid: String(dev.asana_project_gid) });
    if (dev.archived_at) throw stop(F.SAY.notLive);
    await otherAsk(req);
    countLeft();
    const t = await template(req, kindOf(req, dev) !== 'building');
    const streets = [req.address].concat(F.streetsOf(dev)).filter(Boolean);
    let list;
    try { list = await teamList(t.team); }
    catch (e) { throw stop(/more than \d+ pages/.test(e.message) ? F.SAY.manyProjects : F.SAY.asanaAway); }
    const same = list.filter(p => namesPlace(p.name, null, dev.label) || streets.some(s => namesPlace(p.name, s)));
    // one that is another development's already (the same street in another town) is not this one's
    const taken = list.length ? (await db.select('dev_projects', {}, 'id,asana_project_gid')).filter(d => d.id !== dev.id && d.asana_project_gid).map(d => String(d.asana_project_gid)) : [];
    const there = same.find(p => taken.indexOf(String(p.gid)) === -1);
    if (there) throw stop(F.SAY.projectThere(F.bare(there.name)));
    nearStop(list.filter(p => taken.indexOf(String(p.gid)) === -1 && streets.some(s => NEAR.near({ address: s }, { text: p.name }))).map(p => ({ key: NEAR.key('project', p.gid), sort: 'project', label: F.bare(p.name) })), req, 'If it is this development\'s, ask Matt to link it. If it is another one\'s, say so here.', 'No project was made.');

    // the last look at the switch, then the count, then 'sending': from here a stop says a project may exist
    await asker(req);
    mayGo(req, existing);
    const day = today();
    putCount(day, countLeft() + 1);
    const data = { name: dev.label, team: t.team, privacy_setting: t.privacy, is_strict: true };
    if (t.dated) data.requested_dates = [{ gid: '1', value: req.start_on }];
    try { await save(req, { step: 'sending', sent_name: dev.label, team_gid: t.team, sent_at: iso() }); }
    catch (e) { giveBack(day); if (e.moved) throw e; throw stop(F.SAY.notSaved); }

    let job = null, err = null;
    try { job = await o.instantiate(t.gid, data); } catch (e) { err = e; }
    if (err && (err.notSent || REFUSED.indexOf(err.status) !== -1)) {
      log('start a development: Asana refused (' + err.status + ')');
      await failed(req, err.notSent ? err.message : F.SAY.refusedBy[err.status] || F.SAY.refusedBy.other, { step: 'ready' });   // if this can't be saved it stays "may exist"
      giveBack(day);
      return;
    }
    if (err || !job || !/^\d+$/.test(String(job.gid || ''))) {
      log('start a development: no plain answer from Asana' + (err ? ': ' + err.message : ''));
      await failed(req, F.SAY.maybe);
      return;
    }
    try { await save(req, { step: 'making', job_gid: String(job.gid) }); }
    catch (e) { if (e.moved) throw e; return failed(req, F.SAY.maybe, { step: 'making', job_gid: String(job.gid) }); }
    return follow(req, job);
  }

  /* where Asana's job is: { gid } the project, { dead } failed or not there, { busy } not finished, { away } can't be told now */
  function jobSays(job) {
    if (!job) return { dead: true };
    if (job.status === 'succeeded') return job.new_project && /^\d+$/.test(String(job.new_project.gid)) ? { gid: String(job.new_project.gid) } : { dead: true };
    return job.status === 'failed' ? { dead: true } : job.status === 'not_started' || job.status === 'in_progress' ? { busy: true } : { away: true };
  }
  async function lookAt(gid) {
    try { return jobSays((await read('/jobs/' + gid, { limit: null, opt_fields: JOB_FIELDS }))[0]); }
    catch (e) { return e.status === 404 ? { dead: true } : { away: true }; }
  }
  /* follow the job until it ends, for 30 minutes after the send; a restart later than that looks once */
  async function follow(req, first) {
    const from = Date.parse(req.sent_at);
    let says = first && first.status ? jobSays(first) : null;
    if (says && !says.gid && !says.dead) says = null;
    for (let looks = 0; !says; looks++) {
      const s = await lookAt(req.job_gid);
      if (s.gid || s.dead) { says = s; break; }
      const gone = ms() - from;
      if (gone >= GIVE_UP || looks + 1 >= MAX_LOOKS) break;
      await sleep(gone < FAST_FOR ? FAST_MS : SLOW_MS);
    }
    if (says && says.gid) return link(req, says.gid);
    return failed(req, F.SAY.maybe);
  }

  /* ---------- 5. the link ---------- */
  async function link(req, gid, more) {
    const w = await patchDev(devId(req), d => d.asana_project_gid ? null : { asana_project_gid: gid });
    if (w.gone) return failed(req, F.SAY.foundGone, Object.assign({ project_gid: gid }, more || {}));
    if (w.wrote) await noted([note(devId(req), 'asana_project_gid', null, gid)]);
    const other = String(w.row.asana_project_gid) !== gid;
    return done(req, Object.assign({ project_gid: String(w.row.asana_project_gid), message: other ? F.SAY.otherLinked : null }, more || {}));
  }

  /* ---------- Check Asana again: reads only ---------- */
  const checkedAt = req => new Date(Math.max(ms(), Date.parse(req.check_asked_at) + 1)).toISOString();
  async function check(req) {
    await save(req, { check_found: null });
    const at = () => ({ checked_at: checkedAt(req) });
    const unfinished = say => save(req, Object.assign(at(), { check_found: null, message: say }));
    const dev = await devRow(devId(req));
    if (dev && dev.asana_project_gid) return done(req, Object.assign(at(), { project_gid: String(dev.asana_project_gid) }));   // linked by hand
    if (req.job_gid) {
      const s = await lookAt(req.job_gid);
      if (s.gid) return link(req, s.gid, Object.assign(at(), { check_found: 1 }));
      if (s.busy) return unfinished(F.SAY.stillMaking);
      if (s.away) return unfinished(F.SAY.noCheck);
    }
    if (!req.team_gid || !req.sent_name) return unfinished(F.SAY.noCheck);
    let hits;
    try { hits = (await teamList(req.team_gid)).filter(p => p.name === req.sent_name && !(Date.parse(p.created_at) < Date.parse(req.sent_at) - EARLY_MS)); }
    catch (e) { return unfinished(/more than \d+ pages/.test(e.message) ? F.SAY.manyProjects : F.SAY.noCheck); }
    if (hits.length === 1) {
      const taken = (await db.select('dev_projects', { asana_project_gid: String(hits[0].gid) }, 'id', { limit: 1 }))[0];
      if (!taken) return link(req, String(hits[0].gid), Object.assign(at(), { check_found: 1 }));
      hits = [];   // it is another development's
    }
    return save(req, Object.assign(at(), { check_found: hits.length, message: hits.length ? F.SAY.foundMany(hits.length) : F.SAY.foundNone }));
  }

  /* ---------- one ask ---------- */
  async function work(req) {
    let existing = false, seen = null;
    await asker(req);   // before the step goes back to the check: a start taken up again may have its page and folder, and the card says so
    const over = req.start_on && NT.refusedPress('start a development', req.notices_ok);   // with a day it copies Asana's template: nothing at all is made for somebody the page didn't warn
    if (over) throw stop(over.message);
    await step(req, 'check');
    if (req.ask === 'new') seen = await checkNew(req); else existing = (await checkProject(req)).existing;
    if (req.start_on) {
      const dev = await devRow(devId(req));
      if (!dev || !dev.asana_project_gid) {
        const kind = kindOf(req, dev);
        if (req.kind !== kind) await save(req, { kind });   // so the page can say which portfolio it goes in
        countLeft(); await template(req, kind !== 'building');
      }
    }
    if (seen) {
      await step(req, 'development');
      await development(req, seen);
      await step(req, 'folder');
      await folder(req, seen);
      if (!req.start_on) {
        const dev = await devRow(req.id);
        return done(req, dev && dev.asana_project_gid ? { project_gid: String(dev.asana_project_gid) } : {});
      }
    }
    await step(req, 'ready', existing);
    return project(req, existing);
  }
  /* ---------- an ask whose save failed: later, less and less often, then no more ---------- */
  // what a person changes by pressing something: a new wait, or a new check. Then the count starts again
  const pressed = r => (r.status === 'waiting' && !r.started_at ? 'w' : '') + '|' + (r.check_asked_at || '');
  function resting(r) {
    const t = trouble.get(r.id), k = pressed(r);
    if (!t) return false;
    if (k !== t.key && (k[0] === 'w' || k.split('|')[1] !== t.key.split('|')[1])) { trouble.delete(r.id); return false; }
    return t.over || ms() < t.next;
  }
  async function later(req) {
    const t = trouble.get(req.id) || { n: 0, key: pressed(req) };
    t.n++; t.next = ms() + Math.min(EVERY_MS * Math.pow(2, t.n), LONGEST_WAIT); trouble.set(req.id, t);
    if (t.n < TRIES) return;
    t.over = true;
    log('start a development, ask ' + req.id + ' given up after ' + TRIES + ' tries');
    try {
      if (req.status === 'failed') await save(req, { checked_at: checkedAt(req), check_found: null, message: F.SAY.gaveUp });
      else await failed(req, F.SAY.gaveUp);
    } catch (x) { if (!x.moved) log('start a development, ask ' + req.id + ': that could not be saved either: ' + x.message); }
  }
  /* run one part of the work; a stop becomes the ask's own words. Past the send a stop never says "nothing was sent" */
  async function guarded(req, fn) {
    try { await fn(req); trouble.delete(req.id); }
    catch (e) {
      if (e.moved) { taken = true; return; }   // another copy has it: this one looks again at the next look, not at once
      if (!e.say) log('start a development, ask ' + req.id + ': ' + e.message);
      if (req.status === 'failed') return later(req);   // a check that stopped: asked for still, so it is tried again
      const sent = req.step === 'sending' || req.step === 'making';
      if (req.step === 'making') return later(req);     // still 'working': the next look follows the same job
      try { await failed(req, sent ? F.SAY.maybe : e.say || F.SAY.wrong, e.near ? { near_found: e.near } : null); trouble.delete(req.id); }
      catch (x) { if (x.moved) return; log('start a development, ask ' + req.id + ' could not be marked: ' + x.message); await later(req); }
    }
  }

  /* an ask left 'working' (the app stopped, or its save was lost): this run's to pick up. Should another copy be at it, that one's next save
     no longer fits the row and it stops there */
  async function pickUp(req) {
    if ((req.step === 'sending' || req.step === 'making') && req.job_gid) return guarded(req, r => follow(r));
    if (req.step === 'sending' || req.step === 'making') return guarded(req, r => failed(r, F.SAY.maybe));
    return guarded(req, r => save(r, { status: 'waiting' }));
  }
  async function oneRound() {
    let did = false;
    taken = false;
    // one small read says what there is; the whole row only for what is worked on
    const list = (await db.select(T, {}, LOOK_COLS, { order: 'asked_at.desc', limit: LOOK_CAP, where: ['status=in.(waiting,working,failed)'] })).reverse();
    const todo = list.filter(r => r.status !== 'failed' || F.checking(r)).filter(r => !(resting(r) && trouble.get(r.id).over));
    open = todo.length > 0;
    const whole = async r => (await db.select(T, { id: r.id, status: r.status }, '*', { limit: 1 }))[0];
    for (const x of todo.filter(r => r.status === 'working' && !resting(r))) { const r = await whole(x); if (r) { did = true; await pickUp(r); } }
    for (const x of todo.filter(r => r.status === 'failed' && !resting(r))) { const r = await whole(x); if (r && F.checking(r)) await guarded(r, check); }
    for (const next of todo.filter(r => r.status === 'waiting' && !resting(r))) {
      // the stamp is this claim's own, always later than the one before
      const started_at = new Date(Math.max(ms(), (Date.parse(next.started_at) || 0) + 1)).toISOString();
      let got = null;
      try { got = (await db.update(T, { id: next.id, status: 'waiting' }, { status: 'working', started_at }))[0]; }
      catch (e) { log('start a development, ask ' + next.id + ' could not be taken: ' + e.message); await later(next); continue; }
      if (got) { did = true; await guarded(got, work); break; }
    }
    return did && !taken;
  }
  function runAll() {
    if (running) { again = true; return running; }
    last = ms();
    running = (async () => {
      try { for (let n = 0; n < 50; n++) { again = false; if (!(await oneRound()) && !again) break; } }
      catch (e) { open = false; if (e.status !== 404) log('start a development: the asks could not be read: ' + e.message); }   // 404: 0054 isn't there yet
      finally { running = null; }
    })();
    return running;
  }

  function look() { return running || (!open && ms() - last < IDLE_MS) ? Promise.resolve() : runAll(); }

  return {
    runAll, poke() { runAll(); return { ok: true }; },
    look,
    /* look (look.js): the app's one look; an ask that is waiting, half done or to be checked again is worked at once */
    start(every, one) { runAll(); if (one) { one.add(r => (!r ? look() : r.devs && !running ? runAll() : null)); return null; } timer = setInterval(look, every || EVERY_MS); return timer; },
    stop() { clearInterval(timer); }
  };
}

/* the switch's word for the pages: one row, no read. A look at a project being made can last half an hour, so this never waits for one */
function switchSayer(db, file, now, everyMs) {
  const gap = everyMs === undefined ? SAY_MS : everyMs;
  let at = -Infinity, was = null;
  return async () => {
    const t = +now(), word = switchWord(readDevSwitch(file)) || 'off';
    if (t - at < (word === was && gap ? Math.max(gap, SAME_MS - gap) : gap) || (word === 'off' && was === 'off')) return false;
    at = t;
    try { await db.upsert('sync_state', [{ kind: 'start-dev', checked_at: new Date(t).toISOString(), ok: true, detail: word }], 'kind', { quiet: true }); was = word; return true; }
    catch (e) { at = -Infinity; return false; }
  };
}

/* the real one. x: a test's own db, asana, instantiate and timers */
function startDevMaker(cfg, x) {
  x = x || {};
  const db = x.db || require('./supabase.js').createClient(cfg);
  if (!db.ready()) return null;
  const home = cfg.home || require('./config.js').home(), file = path.join(home, 'start-dev.json'), countFile = path.join(home, 'start-dev-count.json');
  const asana = x.asana || (cfg.asanaToken ? require('./asana/client.js').createAsana(cfg) : null);
  const m = createDevMaker({
    db, driveRoot: 'G:\\Shared drives', switchFile: file, countFile, asana,
    instantiate: x.instantiate || require('./asana-write.js').projectMaker(cfg),
    log: t => console.log(new Date().toISOString() + ' ' + t)
  });
  const say = switchSayer(db, file, () => new Date(), x.sayMs === undefined ? SAY_MS / 2 : x.sayMs);   // the timer is the minute; a tick a moment early still counts
  say();
  const notices = require('./dev-notices.js').noticeSayer({ db, asana: x.noticesAsana || asana, read: () => readDevSwitch(file), log: t => console.log(new Date().toISOString() + ' ' + t) });
  notices();
  const timer = setInterval(() => { say(); notices(); }, x.sayEvery || SAY_MS);
  m.start(x.every, x.look);
  return { files: [file, countFile], poke: m.poke, stop() { clearInterval(timer); m.stop(); } };
}

module.exports = { startDevMaker, switchSayer, createDevMaker, readDevSwitch, switchWord, readCount, slugsFor, codeSlugs, namesPlace, shapeOf, onlyShape, unnumbered, REFUSED, DAILY, EVERY_MS, IDLE_MS, TRIES };
