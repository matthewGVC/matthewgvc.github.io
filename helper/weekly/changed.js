/* ============================================================
   WHAT CHANGED THIS WEEK, IN WORDS (stage 13): the sentences the weekly emails say about a listing's last 7 days. Pure.

     dates(rows, milestones, today)  → [{ key, on, text, short }], from a listing's date changes in the window and the dates it holds now: text says
                                which date and what it was, short is for a line that names the date for several homes at once. A date put in
                                and taken out again, put back as it was, or moved from Listed to Expected to list unchanged, says nothing.
     homeDates(list, name)    → dates() of a development's homes as one list, from [{ label, d }]: homes that agree are said once; where they
                                differ each says its home ("House 2: Expected to list 1 Apr 2027")
     cleanNames(jobs, rows)   → the jobs, a name Errors flags for the name rule cut to its address ("18 Clay Ct - Smith" → "18 Clay Ct"):
                                what follows the dash there can be a seller's name
     ownNames(jobs, rows)     → the jobs, where two places in different towns go by one street name each with its town ("12 Sample Ct, Rumson"), so that
                                neither's news is ever read as the other's. baseName keeps the name without it
     outdated(job)            → "Showsheet out of date (flip tax changed)" for each stale piece, and [] for none
     noClosing(job, today)    → true for a sale in contract with no closing day, planned or passed
     elliman(job, changes, today) → what Elliman shows where the Errors page has a line for it, else '': "Last seen on Elliman Dec 23", "Elliman shows it as
                                Sold, first seen Dec 30", "Elliman still shows it as Active". The same lines as that page (a dismissed one says nothing), so the
                                two never disagree. A day it was last seen is a day a whole read of Elliman showed it: a read that fails writes nothing. The first-seen day is the day that stage was read, from the changes given; with none there, no day is said
     day(d, today)            → '8 Sep', with the year when it isn't this one or is over half a year off (a step due last January isn't next month's)
     made(rows)               → ['New showsheet'], each piece once, however often it was made
     and(list)                → 'a, b and c'
   ============================================================ */
'use strict';
const W = require('../../assets/js/workspace-data.js');
const NAMING = require('../../assets/js/naming.js');
const MK = require('../../assets/js/markets.js');
const PL = require('../../assets/js/places.js');
const L = require('../../assets/js/leads.js');

const and = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
const on = v => { const x = v && typeof v === 'object' ? v.on : v; return x ? W.day(x) : ''; };
const WORDS = require('../../assets/js/words.js');
function day(d, today) {
  const y = +String(d).slice(0, 4), far = Math.abs(Date.parse(String(d).slice(0, 10)) - Date.parse(today)) > 180 * 864e5;
  return WORDS.date(d, { year: far || y !== +today.slice(0, 4) });
}
/* the dates worth a line. Not here: when a pitch or an exclusive began, and what a stage move already says */
const NAME = { estListingOn: 'Expected to list', listedOn: 'Listing date', exclusiveExpiresOn: 'Exclusive now ends', ccOn: 'Contract closing', contractOn: 'Contract signed',
  boardPackageOn: 'Board package', boardInterviewOn: 'Board interview', boardApprovedOn: 'Board approval' };
const GONE = { estListingOn: 'Expected listing date taken out', exclusiveExpiresOn: 'Exclusive\'s end date taken out', ccOn: 'Contract closing date taken out',
  boardPackageOn: 'Board package date taken out', boardInterviewOn: 'Board interview date taken out', boardApprovedOn: 'Board approval date taken out' };

function dates(rows, milestones, today) {
  const first = {}, now = milestones || {};
  (rows || []).filter(r => NAME[r.field]).sort((a, b) => a.at < b.at ? -1 : 1).forEach(r => { if (!(r.field in first)) first[r.field] = on(r.old_value); });
  if (first.listedOn && !first.estListingOn && first.listedOn === on(now.estListingOn)) { delete first.estListingOn; delete first.listedOn; }   // the same day, kept in another field
  return Object.keys(NAME).filter(k => k in first && first[k] !== on(now[k])).map(k => {
    const d = on(now[k]), was = first[k];
    if (!d) return GONE[k] && { key: k, on: '', text: GONE[k], short: '' };
    const short = day(d, today) + (was && k !== 'exclusiveExpiresOn' ? ', was ' + day(was, today) : '');
    return { key: k, on: d, short, text: NAME[k] + ' ' + day(d, today) + (was && k !== 'exclusiveExpiresOn' ? ' (was ' + day(was, today) + ')' : '') };
  }).filter(Boolean);
}
function elliman(job, changes, today) {
  const list = (job && job.match) || [], as = m => WORDS.plain(W.stageWord(m.values.de, job.kind)), stage = list.filter(m => m.code === 'M1' && m.values && m.values.de)[0], left = list.filter(m => (m.code === 'M44' || m.code === 'M9') && m.values && m.values.lastSeen)[0];
  if (left) return 'Last seen on Elliman ' + day(left.values.lastSeen, today) + (stage ? ', as ' + as(stage) : '');
  if (!stage) return '';
  const read = (changes || []).filter(c => c.property_id === job.id && c.field === 'de_stage').sort((a, b) => a.at < b.at ? 1 : -1)[0];   // the newest: the stage it has now
  // the line's own day can be older than this stage (it stays from one difference to the next), so it isn't used
  return stage.fixAt === 'DE' ? 'Elliman still shows it as ' + as(stage) : 'Elliman shows it as ' + as(stage) + (read && read.new_value === stage.values.de ? ', first seen ' + day(L.nyDay(new Date(read.at)), today) : '');
}
function made(rows, job) {   // a piece already out of date isn't announced as new
  const old = outdated(job || {}).map(p => p.tool), tools = [...new Set((rows || []).filter(r => /^piece:/.test(r.field || '')).map(r => r.field.slice(6)))].filter(t => old.indexOf(t) === -1);
  const word = t => (W.STALE_LABEL[t] || t).replace(/^(Showsheet|Brochure)$/, x => x.toLowerCase());
  return tools.length ? ['New ' + and(tools.map(word))] : [];
}
function homeDates(list, name) {
  const out = [], keys = [...new Set(list.map(x => x.d.key))];
  keys.forEach(k => {
    const of = list.filter(x => x.d.key === k), agree = new Set(of.map(x => x.d.text)).size === 1;
    if (agree) { out.push(of[0].d); return; }
    of.forEach(x => { const l = String(x.label || ''), home = (l.indexOf(name) === 0 ? l.slice(name.length) : l).replace(/^[\s\-(]+|[)\s]+$/g, '') || l; out.push(Object.assign({}, x.d, { text: home + ': ' + x.d.text, short: '' })); });
  });
  return out;
}
/* a Lead's address and nothing after it, for one the naming rule can't read: what stands before the join when the rule reads that, else up to the street's type, or New York's E57; with neither, the number and one word */
const STREET = /^\d[\d-]*[A-Z]?\s+(?:[EW]\s?\d+(?:st|nd|rd|th)?\b|(?:[^\s,()\/:\u2013\u2014-]+\s+){1,4}?(?:st|street|ave?|avenue|rd|road|ln|lane|dr|drive|ct|court|pl|place|way|blvd|boulevard|ter|terrace|cir|circle|pkwy|parkway|hwy|highway|sq|square|row|loop|trl|trail)\b)/i;
const leadName = (n, market) => { const s = String(n || '').trim(), h = NAMING.ruleName(s.split(/\s+[-\u2013\u2014]|[-\u2013\u2014]\s|[,(]/)[0].trim(), { market });
  if (h && h.sure && !h.town) return h.base;
  const m = STREET.exec(s) || /^\d[\d-]*[A-Z]?\s+[^\s,()\/:\u2013\u2014-]+/i.exec(s); return m ? m[0] : 'A lead'; };
function cleanNames(jobs, rows) {
  const flagged = {}, leads = {};
  [].concat(rows.properties || [], rows.pitches || []).forEach(p => { if (((p.match || {}).list || []).some(m => m.code === 'M30')) flagged[p.id] = true; });
  // a Lead gets no such line until it is a listing (2026-12-28), so its name is put to the rule here
  (rows.properties || []).forEach(p => {
    if (p.stage !== 'Pitch') return;
    const name = (p.asana || {}).name || p.label;
    const n = NAMING.ruleName(name, { market: p.market, cityHood: ((p.asana || {}).fields || {})['📍 City/Hood'], rental: p.kind === 'rental', devHouse: !!p.dev_project_id });
    if (!n || !n.sure) leads[p.id] = leadName(name, p.market); else if (n.town) leads[p.id] = n.base;   // a word it read as a town can be a surname: the rule's name without it
  });
  return jobs.map(j => leads[j.id] ? Object.assign({}, j, { name: leads[j.id] })
    : flagged[j.id] && / - /.test(j.name || '') ? Object.assign({}, j, { name: j.name.split(' - ')[0] }) : j);
}
/* one street name in two towns: each says its town. Where the town doesn't tell homes apart (New York) or only one is known, nothing is added.
   A development, its house and its homes are one place, so they share its town; one town spelled two ways is written one way, the shortest.
   What follows the address in a task's name is saved as its city when Asana's own field is empty, and that can be a person's name: it counts only when it is a town we
   already hold, from that field, from Elliman (a home with no task) or on a development */
const HOOD = '\ud83d\udccd City/Hood';
/* a town without what follows it: a comma or a bracket and the rest, then NJ, NY or FL and a zip at its end. Never from inside a name: West New York and Florida City are
   towns. '' for a state alone, or when nothing is left */
function townName(t) {
  const x = String(t == null ? '' : t).split(/[,(]/)[0].replace(/\s+/g, ' ').trim().replace(/[\s.]*\b\d{5}(?:-\d{4})?\W*$/, '').replace(/\s+(?:N\.?\s?J|N\.?\s?Y|F\.?\s?L|new jersey)\.?$/i, '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  return /^(?:n\.?\s?j|n\.?\s?y|f\.?\s?l|new jersey|new york|florida)$/i.test(x) ? '' : x;
}
const shouts = x => x === x.toUpperCase() || x === x.toLowerCase();
/* one typed in capitals, or with none, as a town is written: "AVON-BY-THE-SEA" is Avon-by-the-Sea */
const cased = x => !shouts(x) ? x : x.toLowerCase().replace(/(^|[\s-])([a-z]+)/g, (m, a, w) => a + (a && /^(by|the|in|of|on)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
function ownNames(jobs, rows) {
  const core = {}, kin = {}, devOf = {}, facts = {}, by = {}, key = n => String(n || '').trim().toLowerCase();
  const known = [].concat((rows.properties || []).map(p => ((p.asana || {}).fields || {})[HOOD] || (p.asana_gid || (p.asana || {}).name ? '' : (p.core || {}).town || (p.core || {}).city)),
    (rows.devProjects || []).map(d => (d.facts || {}).town), jobs.map(j => j.type === 'development' ? (j.facts || {}).town : '')).map(townName).filter(Boolean);
  const held = t => { const x = townName(t); return x && known.some(k => PL.sameTown(k, x)) ? x : ''; };
  const own = id => held((core[id] || {}).town) || held((core[id] || {}).city);
  const ties = (dev, id) => { devOf[id] = dev; (kin[dev] = kin[dev] || []).push(id); };
  jobs.forEach(j => { if (j.type === 'development') facts[j.id] = j.facts || {}; });
  (rows.devProjects || []).forEach(d => { facts[d.id] = facts[d.id] || d.facts || {}; if (d.house_listing_id) ties(d.id, d.house_listing_id); });   // its own house speaks first
  (rows.properties || []).forEach(p => { core[p.id] = p.core || {}; if (p.dev_project_id && devOf[p.id] !== p.dev_project_id) ties(p.dev_project_id, p.id); });
  const devTown = id => townName((facts[id] || {}).town) || (kin[id] || []).map(own).filter(Boolean)[0] || '';
  const townOf = (j, dev) => !MK.townMatters(j.market || (dev || {}).market) ? '' : dev ? devTown(dev.id) || own(j.id) : j.type === 'development' ? devTown(j.id) : (devOf[j.id] && devTown(devOf[j.id])) || own(j.id);
  const note = (j, dev) => { const t = townOf(j, dev); if (t) (by[key(j.name)] = by[key(j.name)] || []).push(t); };
  jobs.forEach(j => { note(j); (j.homes || []).forEach(h => note(h, j)); });
  const plain = (a, b) => shouts(a) - shouts(b) || a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  const named = (j, dev) => {
    const t = townOf(j, dev), l = by[key(j.name)] || [];
    return t && l.some(x => !PL.sameTown(x, l[0])) ? Object.assign({}, j, { name: j.name + ', ' + cased(l.filter(x => PL.sameTown(x, t)).sort(plain)[0]), baseName: j.name }) : j;
  };
  return jobs.map(j => { const n = named(j); return (j.homes || []).length ? Object.assign({}, n, { homes: j.homes.map(h => named(h, j)) }) : n; });
}
/* in contract with no day to close on, planned or passed: worth asking about. today: the reader's day */
const noClosing = (j, today) => j.type === 'listing' && j.stage === 'In contract' && !(W.closingDate(j, today) || {}).on && !(j.dates || []).some(d => d.key === 'closedOn' && d.on);
const outdated = j => (j.stalePieces || []).map(p => ({ tool: p.tool, text: (W.STALE_LABEL[p.tool] || p.label) + ' out of date (' + and(p.words) + ' changed)' }));
module.exports = { elliman, dates, made, and, day, cleanNames, ownNames, noClosing, outdated, homeDates };
