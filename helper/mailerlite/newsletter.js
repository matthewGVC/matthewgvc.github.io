/* helper/mailerlite/newsletter.js: who is tagged "Delray Newsletter" in Follow Up Boss and not on the list in MailerLite.

   Matt, 2026-12-21: only people who signed up for the emails may ever be added, and nobody before he has seen the count.
   This file counts. It adds no one, and it changes nothing in either service.

     node helper/mailerlite/newsletter.js match     prints counts only: never a name, an address or an id

   sort(people, ml, state) puts each tagged person on the first line that fits (LINES, in order). "sent" and "held" come
   from newsletter-people.json in the helper's home ({ "<Follow Up Boss id>": "held" | "sent" | "added" }), which match
   makes, with everyone held, when it isn't there or can't be read. scripts/test-newsletter.js checks all of it. */
'use strict';
const fs = require('fs');
const path = require('path');

const GROUPS = { delray: '170238093485409379', team: '169447831118021824' };   // the two lists the email goes to
const PEOPLE_FILE = 'newsletter-people.json';

/* The sources that show a sign-up: { source, form, words, seen }. A source goes here only once its form has been looked
   at and asked about the emails. Empty means nobody can be added. */
const ASKED = [];

const LINES = ['noaddress', 'sent', 'unsubscribed', 'bounced', 'receiving', 'otherlist', 'unconfirmed', 'fubbounced', 'duplicate', 'notshown', 'signedup'];
const SAY = { noaddress: 'no usable email address', sent: 'already added by this job', unsubscribed: 'unsubscribed in MailerLite', bounced: 'bounced or marked as junk in MailerLite',
  receiving: 'already receiving it', otherlist: 'on another of our MailerLite lists only', unconfirmed: 'never confirmed in MailerLite', fubbounced: 'marked Bounced in Follow Up Boss',
  duplicate: 'the same address as someone already counted', notshown: 'missing, sign-up not shown', signedup: 'missing, signed up' };

const norm = v => String(v == null ? '' : v).trim().toLowerCase();
const homeDir = () => process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
const arrived = p => (norm(p.createdVia) === 'api' ? 'by themselves' : norm(p.createdVia) === 'import' ? 'imported' : 'by hand');

function sort(people, ml, state, asked) {
  const ask = new Set((asked || ASKED).map(a => norm(a.source))), sets = {};
  Object.keys(ml).forEach(k => { sets[k] = new Set(ml[k]); });
  const all = p => p.emails.map(e => e.value), any = (p, set) => all(p).some(e => set.has(e));
  const carried = test => new Set([].concat(...people.filter(test).map(all)));
  const sent = carried(p => ['sent', 'added'].includes(state[p.id])), held = carried(p => state[p.id] === 'held');
  const fubBounced = carried(p => p.tags.some(t => norm(t) === 'bounced'));
  const seen = new Set();
  return people.map(p => {
    const main = p.emails.find(e => e.primary) || p.emails[0];
    const line = !main || !main.valid ? 'noaddress'
      : ['sent', 'added'].includes(state[p.id]) || any(p, sent) ? 'sent'
      : any(p, sets.unsubscribed) ? 'unsubscribed'
      : any(p, sets.bounced) || any(p, sets.junk) ? 'bounced'
      : any(p, sets.receiving) ? 'receiving'
      : any(p, sets.active) ? 'otherlist'
      : any(p, sets.unconfirmed) ? 'unconfirmed'
      : any(p, fubBounced) ? 'fubbounced'
      : any(p, seen) ? 'duplicate'
      : norm(p.createdVia) === 'api' && ask.has(norm(p.source)) ? 'signedup' : 'notshown';
    all(p).forEach(e => seen.add(e));
    return { id: p.id, line, held: state[p.id] === 'held' || any(p, held), source: p.source || 'no source', arrived: arrived(p) };
  });
}

function readState(home) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(home, PEOPLE_FILE), 'utf8'));
    if (d && typeof d === 'object' && !Array.isArray(d) && Object.values(d).every(v => ['held', 'sent', 'added'].includes(v))) return d;
  } catch (e) { /* none, or damaged */ }
  return null;
}
function writeState(home, state) {
  const f = path.join(home, PEOPLE_FILE);
  fs.writeFileSync(f + '.tmp', JSON.stringify(state));
  fs.renameSync(f + '.tmp', f);
}

/* everything MailerLite knows, whole: five statuses, and who receives the email today */
async function readLists(ml) {
  const { STATUSES } = require('./client'), out = {};
  for (const s of STATUSES) out[s] = await ml.subscribers(s);
  out.receiving = [...new Set([...await ml.groupMembers(GROUPS.delray, 'active'), ...await ml.groupMembers(GROUPS.team, 'active')])];
  return out;
}

async function match(o) {
  o = o || {};
  const log = o.log || (m => console.log(m)), home = o.home || homeDir();
  const ml = o.ml || require('./client').createMailerLite({ home }), fub = o.fub || require('../fub/read').createFub({ home, perRun: 10 });
  const people = await fub.taggedEmails(), lists = await readLists(ml);
  const autos = [...await ml.automationsFor(GROUPS.delray), ...await ml.automationsFor(GROUPS.team)];
  let state = readState(home), made = false;
  if (!state) { state = {}; people.forEach(p => { state[p.id] = 'held'; }); writeState(home, state); made = true; }
  const rows = sort(people, lists, state, o.asked), count = f => rows.filter(f).length;
  log('Tagged in Follow Up Boss: ' + rows.length);
  LINES.forEach(l => log('  ' + SAY[l] + ': ' + count(r => r.line === l)));
  const missing = rows.filter(r => ['notshown', 'signedup'].includes(r.line)), by = {};
  missing.forEach(r => { const k = r.source + ', ' + r.arrived + (r.line === 'signedup' ? ', signed up' : ''); by[k] = (by[k] || 0) + 1; });
  log('Missing in all: ' + missing.length + ' (held ' + missing.filter(r => r.held).length + ')');
  Object.keys(by).sort((a, b) => by[b] - by[a]).forEach(k => log('  ' + k + ': ' + by[k]));
  log('In MailerLite: ' + Object.keys(lists).map(k => k + ' ' + lists[k].length).join(', '));
  log('Automations that start on joining either list: ' + (autos.length ? autos.map(a => a.name + (a.on ? ' (on)' : ' (off)')).join('; ') : 'none'));
  log((made ? 'Everyone tagged now is held. ' : '') + 'Requests: MailerLite ' + ml.used() + ', Follow Up Boss ' + fub.status().thisRun + '. Nothing was changed in either.');
  return { rows, autos };
}

if (require.main === module) {
  if (process.argv[2] === 'match') match().catch(e => { console.log('Stopped (' + (e.code || 'other') + (e.status ? ', HTTP ' + e.status : '') + ').'); process.exit(1); });
  else { console.log('Usage: node helper/mailerlite/newsletter.js match'); process.exit(1); }
}

module.exports = { sort, match, readState, writeState, readLists, GROUPS, ASKED, LINES, PEOPLE_FILE };
