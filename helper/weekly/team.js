/* ============================================================
   THE TEAM'S WEEKLY EMAILS (stage 13): who gets one, the one read behind them, the switch and the sending.

   OFF until team-emails.json is in the helper's home (made by hand, on Matt's word):
     { "on": true, "from": "2027-01-10", "people": "all", "not": ["Name"] }  or  "people": ["Katie Cook"]
   "from" is the first Sunday an email may go. No file, one that can't be read, no such date, or anything but on:true is off, and
   the runner then has no such job; before the date nothing is read and nothing goes.

     setting(home)                    → { on, from, people, not }
     recipients(members, set)         → the people an email may go to: signed in at least once, active, with a team address,
                                        an agent, an ops manager, marketing or an admin. Never the owner (his own Sunday email), a site
                                        lead, the shared sign-in or the app's own account
     readRows(db, now)                → every table once, for everybody. Showings that can't be read are null, never "none"
     fromBackup(dir)                  → a db that answers from a backup folder (the preview and the tests)
     sendTeam({ cfg, client, mail, now?, clock? }) → { ok, sent, quiet, failed }

   One email a person a week: the week and the name are written to team-emails-sent.json before each send, so a send that failed or
   can't be told from a sent one is not tried again. At most MOST a run. No address is ever logged.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { build, nyDay } = require('./person.js');
const SHOW = require('../../assets/js/showings.js');
const { teamWeeklySlot } = require('../schedule.js');
const { waiting } = require('./wait.js');
const PH = require('./photos.js');
const NT = require('../notices.js');
const DRIVE = 'G:\\Shared drives';   // the photos our team picked, read only

const MOST = 25, TEAM = /^[^@\s,<>]+@gvcrealestateteam\.com$/i, ROLES = ['team', 'ops', 'marketing', 'admin'];
const file = (home, n) => path.join(home || '', n);

const homeOf = cfg => cfg.home || require('../config.js').home();

function setting(home) {
  try {
    const s = JSON.parse(fs.readFileSync(file(home, 'team-emails.json'), 'utf8').replace(/^\uFEFF/, ''));
    const list = x => Array.isArray(x) ? x.map(String) : [];
    if (s.on !== true || !/^\d{4}-\d\d-\d\d$/.test(s.from || '') || !(s.people === 'all' || list(s.people).length)) return { on: false, people: [], not: [] };
    return { on: true, from: s.from, people: s.people === 'all' ? 'all' : list(s.people), not: list(s.not) };
  } catch (e) { return { on: false, people: [], not: [] }; }
}

function recipients(members, set) {
  return (members || []).filter(m => m && m.active !== false && ROLES.includes(m.role) && TEAM.test(m.email || '') &&
    set.on && (set.people === 'all' || set.people.includes(m.name)) && !set.not.includes(m.name));
}

/* who an agent's buttons write to: the ops managers, at their team address */
const opsOf = members => (members || []).filter(m => m && m.active !== false && m.role === 'ops' && TEAM.test(m.email || '')).map(m => ({ name: m.name, email: m.email, markets: m.markets || [].concat(m.market || []) }));

/* every read must work: with one missing, an email could tell somebody they have nothing to do (sendTeam tries again) */
async function readRows(db, now) {
  const at = new Date(now), from = new Date(at.getTime() - 8 * 864e5).toISOString();
  const first = SHOW.addDays(nyDay(at), -15), last = new Date(at.getTime() + 16 * 864e5).toISOString();
  const [properties, pitches, devProjects, changes, documents, waiting, working, claims, events, typed, elliman] = await Promise.all([
    db.select('properties'), db.select('pitches'), db.select('dev_projects'),
    db.select('changes', null, 'id,property_id,pitch_id,dev_project_id,at,field,old_value,new_value,source', { order: 'at.desc', where: ['at=gte.' + from] })   // no limit: the server cuts any one request at 1,000 rows, so a busy week is read in pages
    ,
    db.select('documents'),
    db.select('piece_requests', { status: 'waiting' }, 'property_id,tool,status'), db.select('piece_requests', { status: 'working' }, 'property_id,tool,status'),
    db.select('match_claims', null, 'owner_table,owner_id,key,claimed_at,fixed_at'),
    db.select('calendar_events', null, 'event_key,kind,starts_at,ends_at,cancelled,market,property_id,agent_ids,notes_feedback,hidden_at', { limit: 1000, order: 'starts_at.desc', where: ['starts_at=gte.' + first, 'starts_at=lte.' + last] }),
    db.select('typed_showings', null, 'id,event_key,property_id,shown_on,separate,created_at', { limit: 500, order: 'shown_on.desc', where: ['shown_on=gte.' + first] }),
    db.select('de_listings', null, 'de_listing_id,last_seen')   // the day Elliman last showed each, so a home gone from it isn't called ready
  ]);
  // only that a showing has feedback, never its words (a line is never blank, 0032)
  const feedback = await db.select('showing_feedback', null, 'id,event_key,created_at', { limit: 1000, order: 'created_at.desc', where: ['created_at=gte.' + first] });
  return { properties: properties.filter(p => p.stage), pitches, devProjects, changes, documents, requests: waiting.concat(working), claims, events: events && events.filter(e => !e.hidden_at), typed, feedback, elliman };
}

/* answers select() from a backup folder's files: equals, gte, lte, in key order as given, limit. The private deal tables are refused */
function fromBackup(dir) {
  return { async select(table, match, cols, o) {
    if (/seller|^deal_/.test(table)) throw new Error('Not read here: ' + table);
    let rows = JSON.parse(fs.readFileSync(path.join(dir, table + '.json'), 'utf8')).filter(r => Object.keys(match || {}).every(k => String(r[k]) === String(match[k])));
    ((o && o.where) || []).forEach(w => {
      const m = /^(\w+)=(gte|lte)\.(.+)$/.exec(w), v = x => /T/.test(m[3]) || /T/.test(String(x)) ? Date.parse(x) : String(x), lim = v(m[3]);
      rows = rows.filter(r => r[m[1]] != null && (m[2] === 'gte' ? v(r[m[1]]) >= (typeof v(r[m[1]]) === 'number' ? Date.parse(m[3]) : lim) : v(r[m[1]]) <= (typeof v(r[m[1]]) === 'number' ? Date.parse(m[3]) : lim)));
    });
    if (o && o.order) { const k = o.order.split('.')[0]; rows.sort((a, b) => a[k] < b[k] ? 1 : a[k] > b[k] ? -1 : 0); }
    return o && o.limit ? rows.slice(0, o.limit) : rows;
  } };
}

/* which week an email is for: the New York day of its Sunday */
function weekOf(now) { const d = nyDay(now), n = new Date(d + 'T12:00:00Z').getUTCDay(); return SHOW.addDays(d, -n); }
function readSent(home) {
  let raw;
  try { raw = fs.readFileSync(file(home, 'team-emails-sent.json'), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { week: '', names: [], at: null }; throw e; }
  return JSON.parse(raw);   // a damaged file throws: nobody is emailed twice for it
}
function lastSent(home) { try { const s = readSent(home); return s.at ? new Date(s.at) : null; } catch (e) { return null; } }

const LAST_TRY_MS = 15 * 60000;   // a failure is told from a quarter of an hour before the slot ends, not after it

async function sendTeam(o) {
  const home = homeOf(o.cfg), set = setting(home), now = o.now || new Date();
  if (!set.on || nyDay(now) < set.from) return { ok: true, off: true, sent: 0, quiet: 0, failed: 0 };
  const open = o.clock || (() => o.now || new Date()), late = { ok: false, sent: 0, quiet: 0, failed: 0, aborted: 'Too late for this Sunday\'s team emails' };
  const began = open(), slot = teamWeeklySlot(began);
  if (!slot) return late;   // jobs run one after another, so this one can start long after it was due
  const out = { ok: true, sent: 0, quiet: 0, failed: 0 }, held = Object.assign({}, out, { held: true });
  const w = waiting(o.waits, 'the team\'s Sunday emails', slot, began);
  if (w.resting()) return held;
  // nobody has been counted or emailed: tried again every ten minutes, then a failure
  const again = (what, e) => { w.failed(what); if (teamWeeklySlot(new Date(+began + LAST_TRY_MS))) return held; w.over(); throw e; };
  if (await NT.holding(o.client)) return held;   // stopped at 50 in an hour: this slot isn't used up
  const has = [].concat(o.cfg.weeklyTo || []).join(',').toLowerCase().split(/[\s,;<>]+/);   // whoever already gets the every-market email
  const week = weekOf(now), was = readSent(home), sent = was.week === week ? was : { week, names: [] };
  const save = () => { const f = file(home, 'team-emails-sent.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(Object.assign(sent, { at: now.toISOString() }))); fs.renameSync(f + '.tmp', f); };
  let members;
  try { members = await o.client.select('members'); } catch (e) { return again('the list of people', e); }
  const people = recipients(members, set).filter(m => !sent.names.includes(m.name) && !(m.role === 'admin' && has.includes(m.email.toLowerCase()))).slice(0, MOST);
  if (!people.length) { save(); w.over(); return out; }
  const roster = o.roster || require('../roster.js').roster(), R = require('../weekly-report.js');
  let rows = null, all = null;
  try {
    rows = people.some(m => m.role !== 'admin') ? await readRows(o.client, now) : null;
    all = people.some(m => m.role === 'admin') ? await R.readRows(o.client, now) : null;
    if (all && all.unread.length) throw new Error(all.unread.join(', ') + ' could not be read');
  } catch (e) { return again('the week\'s work', e); }
  const got = await NT.chunk(o.client, 'the Sunday emails', { emails: people.length }, true);   // the whole list, before anything is saved
  if (got.away) return again('the count of emails', new Error('The count of emails could not be reached, so the team\'s emails didn\'t go'));
  if (got.held) return held;
  w.over();
  const ops = opsOf(members), photos = await PH.load((rows || all).properties, { driveRoot: DRIVE, fetch: o.fetch });
  save();
  let every = null;
  for (const m of people) {
    let mail = null;
    try {
      if (m.role === 'admin') {   // the every-market email, the one Matt reads
        if (!every) { every = R.build(all, { now, today: nyDay(now), nyToday: nyDay(now), photos }); }
        mail = every;
      } else mail = await build(rows, m, { now, roster, ops, photos });
    } catch (e) { out.failed++; continue; }   // one person's email that can't be built never stops the others
    if (!mail) { out.quiet++; continue; }
    if (!teamWeeklySlot(open())) { out.ok = false; out.aborted = late.aborted + ' after ' + out.sent + ' went'; return out; }
    sent.names.push(m.name); save();
    try { await o.mail.send({ to: m.email, subject: mail.subject, html: mail.html, images: mail.images, tells: got.tells }); out.sent++; } catch (e) { out.failed++; }
  }
  out.ok = !out.failed;
  if (out.failed) out.aborted = out.failed + ' of the team\'s weekly emails didn\'t go';
  return out;
}

module.exports = { homeOf, setting, recipients, opsOf, readRows, fromBackup, sendTeam, weekOf, lastSent, MOST };
