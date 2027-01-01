/* ============================================================
   ADDRESS WRITE: the desktop app's half of "Fix the address". One row of asana_writes (field 'name', value { from, to, address, unit },
   left by ask_name) renames ONE Asana task, once, or says in one stored sentence why not. The rules and every sentence are
   assets/js/address-fix.js; helper/asana-write.js takes the row from its queue and is the only caller.
     - The switch is fix-write.json's markets, only while its `names` is exactly true (as `steps`); anything else is off. Its word goes to
       sync_state (kind 'name-write'), which the page and ask_name need. No code makes the file.
     - Nothing is sent before everything has passed, in this order: too old, the listing still linked and fit, the switch, the name built
       again, no other deal on the home, the task as Asana has it now, not a development's street, and the new address no home we know
       (every listing and pitch of that market, or of none, at any stage, the open folder and listing requests, and the whole of the market's listings
       project in Asana). The database can't do the last: the matching rules are not in it.
     - Then 30 a New York day (name-write-count.json, counted first), the people told (notices.js), ONE PUT of { name } and nothing else,
       and the read back. No comment. The log's note holds neither name.
     - A row left half-done is never sent again: Asana is asked at the next start and at ten minutes.
   ============================================================ */
'use strict';

const F = require('../assets/js/address-fix.js');
const ADDR = require('../assets/js/address-aliases.js');
const DA = require('../assets/js/dev-addresses.js');
const FR = require('../assets/js/folder-request.js');
const MK = require('../assets/js/markets.js');
const GP = require('../assets/js/places.js');
const MAP = require('../assets/js/asana-map.js');
const LINK = require('./asana/link.js');
const FF = require('./fresh-folder.js');
const { knownHomes } = require('./asana/homes.js');
const { findField } = require('./asana/allow.js');
const AW = () => require('./asana-write.js');   // asked for when used: that file requires this one

const NAME_DAILY = 30;             // renames in a New York day, over every market
const OLD_READ = 50;               // the old and half-done rows looked at in a run
const HOMES_CAP = 5000;            // a market's listings, or its pitches: as many as this is too many to be sure of
const DEVS_CAP = 200, REQUESTS_CAP = 200;
const PAGES = 60;                  // of the listings project's tasks, 100 each
const STATE = { at: 0 };           // when the switch's word last went to sync_state
const NOTE = 'Address changed in Asana';
const TASK_READ = '?opt_fields=name,completed,memberships.project.gid,memberships.section.name,custom_fields.name,custom_fields.display_value';
const LIST_FIELDS = 'name,custom_fields.name,custom_fields.display_value';
const taskPath = gid => '/tasks/' + encodeURIComponent(gid) + TASK_READ;

/* a refusal: its reason is both the row's and the log's (none of them holds a name) */
function stop(said) { const e = new Error(said); e.said = said; return e; }

/* { on, markets }: fix-write.json's markets, only while its `names` is exactly true; anything else is off */
function readNameSwitch(file) {
  const off = { on: false, markets: [] };
  try { if (JSON.parse(require('fs').readFileSync(typeof file === 'function' ? file() : file, 'utf8')).names !== true) return off; } catch (e) { return off; }
  return AW().readStartSwitch(file);
}
/* the word, at most once a minute (the same one again after three); off is said once, over a row that is there, as the steps' is */
async function sayNameSwitch(db, sw, at, state) {
  const word = AW().startWord(sw) || 'off', gap = state.said === word ? 3 * 60000 : 60000;
  if (typeof db.upsert !== 'function' || (state.at && Math.abs(at.getTime() - state.at) < gap) || (word === 'off' && state.said === 'off')) return false;
  state.at = at.getTime();
  const row = { checked_at: at.toISOString(), ok: true, detail: word };
  try {
    if (word === 'off') await db.update('sync_state', { kind: F.KIND }, row);
    else await db.upsert('sync_state', [Object.assign({ kind: F.KIND }, row)], 'kind', { quiet: true });
    state.said = word; return true;
  } catch (e) { state.at = 0; return false; }
}

const tooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > F.WAIT_MS; };
/* waiting over ten minutes: failed whatever the switch says, nothing was sent for them */
async function failOldNameRows(db, at) {
  let n = 0;
  for (const w of (await db.select('asana_writes', { field: F.FIELD, status: 'waiting' }, 'id,status,asked_at', { order: 'asked_at.asc', limit: OLD_READ })) || []) {
    if (!tooOld(w, at)) continue;
    const hit = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'failed', done_at: at.toISOString(), error: F.SAY.old });
    if (hit && hit.length) n++;
  }
  return n;
}

/* the row is done, and the listing's log says so once when this app wrote it */
async function nameDone(db, w, at, wrote) {
  const hit = await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'done', done_at: at.toISOString(), error: null });
  if (!wrote || !hit || !hit.length) return;
  try { await db.insert('changes', [{ property_id: w.property_id, field: null, note: NOTE, asked_by: w.asked_by || null, source: 'Helper' }]); }
  catch (e) { /* the rename landed: a missing note is never why it looks failed */ }
}

/* a row left working (the app stopped part-way) is never sent again: Asana is asked on the first run after a start and at ten minutes */
async function finishHalfDoneNames(db, x) {
  let done = 0, failed = 0;
  for (const w of (await db.select('asana_writes', { field: F.FIELD, status: 'working' }, '*', { order: 'asked_at.asc', limit: OLD_READ })) || []) {
    const old = tooOld(w, x.at);
    if (x.looked.has(w.id) && !old) continue;
    x.looked.add(w.id);
    let there = false;
    try { const t = await x.call('GET', taskPath(w.task_gid)); there = !!(w.value && w.value.to) && t.name === w.value.to; } catch (e) { /* no answer */ }
    if (there) {
      if (x.sent) x.sent(w);
      await nameDone(db, w, x.at, true); done++;
    } else if (old) {
      await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'failed', done_at: x.at.toISOString(), error: F.SAY.unsure }); failed++;
    }
  }
  return { done, failed };
}

/* ---------- is the new address somebody's already ---------- */
const HOME_COLS = 'address:core->>address,unit:core->>unit,city:core->>city';

/* one street, however spelled, as the sync matches it (link.js matchTask, D169) */
const matches = (name, core) => LINK.sameAddress(name, core) ||
  LINK.sameAddress(LINK.oneSpelling(name), Object.assign({}, core, { address: LINK.oneSpelling(core.address) }));

/* a penthouse or a townhouse spelled out is the short form here ("Penthouse A" is PHA). Only for this look: the sync's own matching, and the
   places keyed by it, stay as they are */
const short = s => (s == null ? s : String(s).replace(/\bpent\s*house\b/gi, 'PH').replace(/\btown\s*house\b/gi, 'TH'));
const shortRow = r => Object.assign({}, r, { address: short(r.address), unit: short(r.unit), label: short(r.label) }, r.asana ? { asana: Object.assign({}, r.asana, { name: short(r.asana.name) }) } : {});

/* a development's street: its own streets (dev-addresses.js, its facts, a label that is an address), or a house of it (homes.js devAt) */
async function devStreet(db, p, home, props) {
  const devs = (await db.select('dev_projects', {}, 'id,slug,label,market,archived_at,house_listing_id,facts', { limit: DEVS_CAP })) || [];
  if (devs.length >= DEVS_CAP) throw stop(F.SAY.many);
  const rows = props.map(r => Object.assign({}, r, { core: { address: r.address, unit: r.unit, city: r.city } }));
  if (knownHomes({ devs }).devAt({ address: home.address, unit: home.unit, city: home.town }, rows)) return true;
  const slugs = new Set(Object.keys(DA.BY_SLUG).concat(devs.filter(d => !d.archived_at).map(d => d.slug)));
  return Array.from(slugs).some(slug => {
    const d = devs.find(x => x.slug === slug), town = (d && d.facts && d.facts.town) || DA.townOf(slug);
    if (d && d.market && d.market !== p.market) return false;
    if (MK.townMatters(p.market) && town && !GP.sameTown(town, home.town)) return false;
    return DA.of(slug).concat(DA.ofDev(d), d && /^\d/.test(d.label || '') ? [d.label] : [])
      .some(s => ADDR.sameStreet(LINK.oneSpelling(s), LINK.oneSpelling(home.address)));
  });
}

/* the listings and pitches here, every stage, sale and rental both: this listing alone is left out */
function ourHome(p, v, home, rows) {
  const byTown = MK.townMatters(p.market);
  return rows.some(r => {
    if (r.id === p.id) return false;
    const h = FF.homeOf(r), town = LINK.rowTown(r) || h.town;
    if (byTown && !GP.sameTown(town, home.town)) return false;
    const named = String((r.asana && r.asana.name) || '');
    return matches(short(v.to), { address: r.address, unit: r.unit }) || FF.sameHome(Object.assign({}, h, { town: '' }), Object.assign({}, home, { town: '' })) ||
      (!!named && matches(LINK.withoutDuplicate(named), { address: home.address, unit: home.unit }));
  });
}
/* the folder and listing asks still open */
async function askedFor(db, p, home) {
  const rows = (await db.select('folder_requests', { market: p.market }, 'id,address,unit,town,type,status', { where: ['status=in.(waiting,working)'], limit: REQUESTS_CAP })) || [];
  if (rows.length >= REQUESTS_CAP) throw stop(F.SAY.many);
  return rows.map(shortRow).some(r => {
    const t = FR.homeTyped(r), x = t.clash || t.townClash ? r : t;
    return FF.sameHome(FF.homeOf({ address: x.address, unit: x.unit || '', city: x.town || '' }), home);
  });
}
/* the whole of the market's listings project, every section and finished tasks too, page by page: this task and a [Duplicate] are passed by.
   → null, or the reason: a listing or pitch of ours at that address, or a task that may be one (its fields blank, a buyer's, its unit unmarked) */
async function inAsana(call, project, p, gid, home) {
  const base = '/projects/' + encodeURIComponent(project) + '/tasks?limit=100&opt_fields=' + LIST_FIELDS;
  let offset = null, maybe = null;
  for (let page = 0; page < PAGES; page++) {
    const got = await call('GET', base + (offset ? '&offset=' + encodeURIComponent(offset) : ''), undefined, undefined, undefined, true);
    for (const t of (got && got.data) || []) {
      if (!t || String(t.gid) === gid || LINK.isDuplicate(t.name)) continue;
      const fields = {};
      ['Deal Side', 'Sale/Rent', '📍 City/Hood'].forEach(n => { const f = findField(t.custom_fields, n); if (f) fields[n] = f.display_value; });
      const task = { gid: String(t.gid), name: short(t.name || ''), market: p.market, fields };
      if (!LINK.townsAgree(task, home.town)) continue;
      const exact = matches(task.name, { address: home.address, unit: home.unit, city: home.town });
      if (!exact && !FF.sameHome(FF.homeOf({ label: task.name, market: p.market }), home)) continue;
      if (exact && MAP.isGvcListing(task) && LINK.saleRentOf(task)) return F.SAY.taken;
      maybe = F.SAY.unclear;   // a later page may still name it outright
    }
    offset = got && got.next_page && got.next_page.offset;
    if (!offset) return maybe;
  }
  return F.SAY.many;
}

/* one name row, already claimed → { wrote } once Asana holds the new name; throws a stop otherwise.
   x: { db, call (with who is asking), at, sw, listings, countFile } */
async function writeNameRow(w, x) {
  const S = F.SAY, v = w.value || {}, db = x.db;
  if (tooOld(w, x.at)) throw stop(S.old);
  const p = w.property_id ? (await db.select('properties', { id: w.property_id }, 'id,market,kind,side,stage,dev_project_id,place_id,asana_gid,asana,city:core->>city', { limit: 1 }))[0] : null;
  const gid = String(w.task_gid || '');
  if (!p || !gid || String(p.asana_gid || '') !== gid) throw stop(S.link);
  // what ask_name refused when it was asked may have changed since. Judged by the name the person saw: Asana's own is read below
  const row = Object.assign({}, p, { asana: p.asana && Object.assign({}, p.asana, { name: v.from }) });
  if (F.fits(row)) throw stop(S.fit);
  if (((await db.select('dev_projects', { house_listing_id: p.id }, 'id', { limit: 1 })) || []).length) throw stop(S.fit);
  if (((await db.select('dev_pipeline', { asana_gid: gid }, 'asana_gid,gone_at', { limit: 5 })) || []).some(l => !l.gone_at)) throw stop(S.fit);
  if (!x.sw.on || x.sw.markets.indexOf(p.market) === -1) throw stop(S.dark);
  if (v.to !== F.nameFrom({ address: v.address, unit: v.unit, kind: p.kind }) || F.refuse(row, v.address, v.unit, [])) throw stop(S.wrong);
  if (p.place_id && ((await db.select('properties', { place_id: p.place_id }, 'id', { limit: 5 })) || []).some(o => o.id !== p.id)) throw stop(S.shared);

  const project = x.listings[p.market], at = taskPath(gid), task = await x.call('GET', at);
  const inside = ((task && task.memberships) || []).find(m => m && m.project && String(m.project.gid) === String(project));
  if (!project || !inside) throw stop(S.link);
  if (task.completed || /TJ New Dev/i.test(String((inside.section && inside.section.name) || ''))) throw stop(S.fit);
  if (LINK.isDuplicate(task.name)) throw stop(S.duplicate);
  if (task.name === v.to) return { wrote: false };
  if (task.name !== v.from) throw stop(S.renamed);

  const hood = findField(task.custom_fields, '📍 City/Hood');
  const home = { address: short(v.address), unit: short(v.unit), town: MK.townMatters(p.market) ? FR.tidy((hood && hood.display_value) || LINK.rowTown(p)) : '' };
  const here = r => !r.market || r.market === p.market;   // an old row that names no market may be this one's
  const props = ((await db.select('properties', {}, 'id,label,market,kind,side,stage,dev_project_id,asana,' + HOME_COLS)) || []).filter(here).map(shortRow);
  // a pitch won into this listing, or held by this same task, is this home's own
  const pitches = ((await db.select('pitches', {}, 'id,label,market,asana_gid,won_property_id,' + HOME_COLS)) || [])
    .filter(r => here(r) && r.won_property_id !== p.id && String(r.asana_gid || '') !== gid).map(shortRow);
  if (props.length >= HOMES_CAP || pitches.length >= HOMES_CAP) throw stop(S.many);
  if (await devStreet(db, p, home, props)) throw stop(S.dev);
  if (ourHome(p, v, home, props.concat(pitches)) || await askedFor(db, p, home)) throw stop(S.taken);
  const there = await inAsana(x.call, project, p, gid, home);
  if (there) throw stop(there);

  const c = AW().readCount(x.countFile, x.at);
  if (c.bad) throw stop(S.count);
  if (c.n >= NAME_DAILY) throw stop(S.cap);
  try { AW().writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(S.count); }
  // Asana was busy: the name is looked at again before the same write is sent once more, since a teammate may have typed one in that wait
  const again = async () => { if ((await x.call('GET', at)).name !== v.from) throw Object.assign(stop(S.renamed), { notSent: true }); };
  await again();   // all that looking took a while: a name typed in Asana meanwhile is never written over
  let answer = null;
  try { answer = await x.call('PUT', at, { data: { name: v.to } }, undefined, again); }
  catch (e) { if (e.notSent || e.status >= 400 && e.status < 500) throw e; }   // refused: nothing was written. Anything else may have landed
  if (answer && answer.name === v.to) return { wrote: true };
  let back;
  try { back = await x.call('GET', at); } catch (e) { throw stop(S.maybe); }
  if (back && back.name === v.to) return { wrote: true };
  throw stop(back && back.name === v.from ? S.unsaved : S.maybe);
}

/* one waiting name row: claimed, written, marked → 'done' | 'failed' | null (someone else had it)
   x: writeNameRow's, and { clock, sent(w), log, fullReason } */
async function runNameRow(w, x) {
  const db = x.db, got = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
  if (!got || !got.length) return null;
  let res = null;
  try {
    res = await writeNameRow(w, Object.assign({}, x, { at: x.clock() }));
    x.sent(w);
    await nameDone(db, w, x.clock(), res.wrote);
    return 'done';
  } catch (e) {
    if (!res) x.sent(w);   // it may have landed, or a person changed it: read what Asana says now
    if (res) return 'failed';   // Asana has it and only our own row could not be marked: it stays half-done, and the next run finds it there
    const said = e && e.said && Object.values(F.SAY).indexOf(e.said) !== -1 ? e.said : AW().fixReason(e);
    const patch = { status: 'failed', done_at: x.clock().toISOString(), error: said };
    if (x.fullReason(e) !== said) { try { x.log('A change of address failed (' + said + '): ' + x.fullReason(e)); } catch (y) { /* the log is never why a row is left working */ } }
    await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
    return 'failed';
  }
}

module.exports = { NAME_DAILY, PAGES, STATE, readNameSwitch, sayNameSwitch, failOldNameRows, finishHalfDoneNames, writeNameRow, runNameRow };
