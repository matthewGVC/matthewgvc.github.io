/* ============================================================
   ONE PERSON'S WEEKLY EMAIL (stage 13). Pure but for a promise: no fetch, no file, no clock.

     await build(rows, who, { now, roster }) → { subject, html, sections } or null (nothing to say: no email)
       rows  what team.js read once for everybody: properties, pitches, devProjects, changes, documents, requests,
             claims, events, typed, feedback. events, typed or feedback null = that read failed
       who   { name, role, market, markets }, as GVC_PROPS.whoAmI() gives it

   An agent: Needs you, Next two weeks, Last 7 days, Your listings. An ops manager: the same for their own states, with
   the listings to fix, then the listings by stage and the developments. Marketing: To make next, Next two weeks, Last 7 days.
   Nobody else has one here (the owner and admins read the every-market email, weekly-report.js).

   Every line follows the Overview's rules (workspace/index.html), from the same files, so the two can't disagree. Never here:
   a price or a rent (an email gets forwarded), a person's name but the reader's own, a note's or a feedback's words, a deal
   record, an Errors code, or the quiet word on a job that hasn't moved (Matt, 2026-12-22: in no email).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const W = require('../../assets/js/workspace-data.js');
const SEES = require('../../assets/js/who-sees.js');
const SINCE = require('../../assets/js/since.js');
const SHOW = require('../../assets/js/showings.js');
const MAKE = require('../../assets/js/to-make.js');
const MS = require('../../assets/js/dev-milestones.js');
const FACTS = require('../../assets/js/job-facts.js');
const MK = require('../../assets/js/markets.js');
const WORDS = require('../../assets/js/words.js');
const { page } = require('./layout.js');

const SITE = 'https://matthewgvc.github.io/workspace/';
const UP_DAYS = 14, MOST = 12;   // lines a section holds before "and N more"
const ZONE = 'America/New_York';
const KIND_WORD = { listing_showing: 'Showing', buyer_showing: 'Buyer showing', open_house: 'Open house' };

const nyDay = at => SHOW.dayOf(at, 'NYC');
const plain = s => WORDS.plain(s);
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
const url = href => SITE + href;
const many = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
const timeOf = (at, market) => new Intl.DateTimeFormat('en-US', { timeZone: MK.timeZone(market), hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\u202f/g, ' ');

/* the Overview's own rule for whose showings wait for feedback (assets/js/showings-line.js, a page script), answered from
   the rows already read; `now` stands in for its clock */
function waiting(ctx, rows, now) {
  if (!rows.events || !rows.typed || !rows.feedback) return Promise.resolve(null);
  const at = new Date(now).getTime();
  class At extends Date { constructor(...a) { a.length ? super(...a) : super(at); } static now() { return at; } }
  const win = { GVC_SHOWINGS: SHOW };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'showings-line.js'), 'utf8'), { window: win, Date: At });
  const answer = { calendar_events: rows.events.filter(e => e.kind === 'listing_showing' && Date.parse(e.starts_at) <= at), typed_showings: rows.typed, showing_feedback: rows.feedback };
  return win.GVC_SHOWINGS_LINE.load(Object.assign({ call: p => Promise.resolve(answer[p.split('/')[3].split('?')[0]] || []) }, ctx));
}

/* a date in words, as the Overview's cards say it */
const DATE_KEY = {}; Object.keys(W.DATE_LABEL).forEach(k => { DATE_KEY[W.DATE_LABEL[k][1]] = k; });
function aheadWords(label) {
  const k = DATE_KEY[label];
  return k === 'ccOn' ? 'Closes' : k === 'exclusiveExpiresOn' ? 'Exclusive ends' : label;
}
const lateWords = k => k.ended ? 'Exclusive ended ' + W.fmtDay(k.on) : 'Closing was due ' + W.fmtDay(k.on);

async function build(rows, who, o) {
  const now = new Date(o.now), today = nyDay(now), roster = o.roster || [];
  const S = SEES.of(who, { roster });
  if (S.view !== 'agent' && S.view !== 'ops' && !S.can('marketingHome')) return null;
  const agent = S.view === 'agent', ops = S.view === 'ops', marketing = S.can('marketingHome');
  const me = roster.filter(p => p.name === who.name)[0], rosterId = me ? me.id : null;
  const data = { properties: rows.properties || [], pitches: rows.pitches || [], devProjects: S.devRows(rows.devProjects), changes: rows.changes || [], documents: rows.documents || [] };

  /* the jobs, cut as the Overview cuts them */
  const keep = j => j.side !== 'buy' && (!j.devProjectId || j.ownListing);
  const built = x => W.buildJobs(data, today, x).filter(S.inList).filter(j => !/^1 Test St\b/i.test(j.name || ''));   // the test listing is nobody's work
  const all = built(), mineDev = j => j.type === 'development' && S.isMine({ agentIds: W.devAgentIds(j.id, all) });
  const theirs = j => agent ? S.isMine(j) : S.inState(j);   // a development of several homes isn't one agent's, as on the Overview
  const live = W.onceEach(all, all.filter(keep).filter(j => !j.closed && (j.type !== 'development' || W.isLiveDev(j)))).filter(theirs);
  const cu = W.comingUp(live, today, UP_DAYS), listing = j => j.type === 'listing' || j.type === 'rental';
  const sections = [], add = s => { if (s && ((s.rows && s.rows.length) || s.more)) sections.push(s); };
  const cut = (list, href) => ({ rows: list.slice(0, MOST), more: list.length > MOST ? { text: 'and ' + (list.length - MOST) + ' more', href: url(href || '') } : null });

  let making = 0;
  /* marketing opens on what to make */
  if (marketing) {
    const L = MAKE.lists({ rows: data.properties, documents: data.documents, today,
      jobs: built({ requests: rows.requests || [] }).filter(keep).filter(j => !j.closed) });
    const list = L.make.map(x => ({ name: x.job.name, href: url(x.job.href), side: plain(x.job.phase || x.job.stage),
      text: x.items.slice().sort((a, b) => (b.next ? 1 : 0) - (a.next ? 1 : 0)).map(i => i.text).join(' · ') + (x.facts ? '. ' + x.facts.text : '') }));
    making = list.length;
    add(Object.assign({ key: 'make', title: 'To make next', note: many(list.length, 'listing') }, cut(list)));
  }

  /* needs you: what is late, the showings that wait for feedback, and for an ops manager what is to fix */
  const need = marketing ? [] : cu.late.map(l => ({ name: l.job.name, href: url(l.job.href), text: lateWords(l), tone: 'late' }));
  const lateOn = {}; cu.late.forEach(l => { lateOn[l.job.id] = true; });   // said once, under Needs you
  const waits = marketing ? [] : await waiting({ S, rosterId, jobs: all, houses: data.devProjects.map(d => d.house_listing_id).filter(Boolean) }, rows, now);
  if (waits) waits.forEach(x => need.push({ name: x.job.name, href: url(x.job.href + '#showingsCard'), text: SHOW.waitingLine(x.n) }));
  else need.push({ text: 'Showings couldn\'t be checked this week.' });
  let more = null;
  if (S.can('fixOwnErrors') && !S.can('fixErrors')) {
    const taken = {};
    (rows.claims || []).forEach(c => { if (c && (c.claimed_at || c.fixed_at)) taken[c.owner_table + '|' + c.owner_id + '|' + c.key] = true; });
    const open = j => (j.match || []).some(m => S.errorInScope(m, j) && !m.toMatt &&
      !taken[(m.owner ? m.owner.table : 'properties') + '|' + (m.owner ? m.owner.id : j.id) + '|' + (m.key || m.code)]);
    const n = all.filter(keep).filter(j => listing(j) && S.inState(j) && !j.closed && !lateOn[j.id] && open(j)).length;   // one named above as late isn't counted again
    if (n) more = { text: many(n, cu.late.length ? 'more listing' : 'listing') + ' to fix', href: url('match/') };
  }
  const needs = need.filter(x => x.name).length;
  add({ key: 'need', title: 'Needs you', rows: need, more });

  /* the next two weeks: dates and development steps, and an agent's own showings and open houses among them */
  const soon = cu.soon.map(l => ({ sort: l.on, name: l.job.name, href: url(l.job.href), text: plain(aheadWords(l.label)), side: W.fmtWeekday(l.on) }));
  if (agent && rosterId && rows.events) {
    const byId = {}, end = SHOW.addDays(today, UP_DAYS);
    all.forEach(j => { byId[j.id] = j; (j.homes || []).forEach(h => { byId[h.id] = h; }); });
    rows.events.forEach(e => {
      const on = SHOW.dayOf(e.starts_at, e.market);
      if (e.cancelled || !KIND_WORD[e.kind] || (e.agent_ids || []).indexOf(rosterId) === -1 || Date.parse(e.starts_at) < now.getTime() || on > end) return;
      const j = e.property_id && byId[e.property_id];
      soon.push({ sort: on + ' ' + new Date(e.starts_at).toISOString(), name: j ? j.name : KIND_WORD[e.kind], href: url(j ? j.href : 'calendar/'),
        text: j ? KIND_WORD[e.kind] : 'Not linked to a listing', side: W.fmtWeekday(on) + ', ' + timeOf(e.starts_at, e.market) });
    });
  } else if (agent && !rows.events) soon.push({ sort: '9', name: 'Showings and open houses', href: url('calendar/'), text: 'Open the Calendar' });
  soon.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
  add(Object.assign({ key: 'soon', title: 'Next two weeks' }, cut(soon)));

  /* the last 7 days: since.js's own sentences, which hold no figure and no name */
  const made = {}, asana = {}, devRow = {};
  data.properties.forEach(p => { made[p.id] = p.created_at; asana[p.id] = p.asana; }); data.devProjects.forEach(d => { devRow[d.id] = d; });
  const words = { changes: data.changes, from: now.getTime() - SINCE.WEEK, now: now.getTime(), dateKeys: Object.keys(W.DATE_LABEL), factNames: FACTS.FIELDS.map(f => f.name) };
  const devs = W.onceEach(all, all.filter(j => j.type === 'development' && S.inState(j) && (!agent || mineDev(j))));
  const since = SINCE.lines(Object.assign({ jobs: all.filter(keep).filter(j => listing(j) && S.inState(j) && (!agent || S.isMine(j))), asana, stageWord: W.stageWord }, words))
    .concat(SINCE.devLines(Object.assign({ devs: devs.map(j => ({ id: j.id, name: j.name, href: j.href, live: W.isLiveDev(j), row: devRow[j.id], homes: (j.homes || []).map(h => ({ id: h.id, createdAt: made[h.id] })) })),
      phaseOf: r => MS.currentPhase(r) >= 0 ? MS.stageWord(r) : null, labels: W.DEV_LABEL }, words)))
    .sort(SINCE.byTime).map(l => ({ name: l.name, href: url(l.href), text: plain(l.text), side: W.fmtWeekday(nyDay(l.at)) }));
  add(Object.assign({ key: 'since', title: 'Last 7 days' }, cut(since)));

  /* what they have: an agent's jobs one by one, an ops manager's by stage */
  const stage = j => plain(j.phase || j.stage), dateOf = j => { if (lateOn[j.id]) return ''; const k = W.closingDate(j, today); return k && k.text ? k.text : ''; };
  const step = j => !j.next ? '' : (j.next.overdue ? 'Late step: ' : 'Next: ') + j.next.label + (j.next.on ? (j.next.overdue ? ', was due ' : ', ') + W.fmtDay(j.next.on) : '');
  if (agent) add({ key: 'own', title: 'Your listings', rows: live.slice().sort(byStage).map(j => ({ name: j.name, href: url(j.href), text: plain(j.type === 'development' ? step(j) : dateOf(j)), side: stage(j) })) });
  if (ops) {
    const group = (word, is, says) => { const js = live.filter(is).sort(byName); return js.length ? { name: word + ' (' + js.length + ')', items: js.map(j => ({ name: j.name, href: url(j.href), text: says ? says(j) : '' })) } : null; };
    add({ key: 'own', title: 'Listings', rows: [group('Prep', j => listing(j) && j.stage === 'Prep'), group('Active', j => listing(j) && j.stage === 'Live'),
      group('In a deal', j => listing(j) && inDeal(j), dateOf), group('Pitches', j => j.type === 'pitch')].filter(Boolean) });
    add({ key: 'devs', title: 'Developments', rows: live.filter(j => j.type === 'development').sort(byName).map(j => ({ name: j.name, href: url(j.href), text: plain(step(j)), side: stage(j) })) });
  }

  if (!(live.length || soon.some(x => x.sort !== '9') || since.length || needs || making)) return null;   // nothing but a failed read isn't a reason to write to someone
  const first = String(who.name).split(' ')[0], ahead = soon.filter(x => x.sort !== '9').length;   // '9': the line that says showings couldn't be read
  const says = [making ? many(making, 'listing needs a piece', 'listings need a piece') : '', needs ? many(needs, 'thing needs you', 'things need you') : '', ahead ? many(ahead, 'date') + ' ahead' : ''].filter(Boolean);
  if (!says.length) says.push(since.length ? many(since.length, 'change') + ' this week' : many(live.length, 'job') + ' open');
  const subject = 'Your week' + (says.length ? ': ' + says.join(', ') : '');
  return { subject, sections, html: page({ subject, title: 'Your week, ' + first, day: new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(',', ''),
    kicker: (S.markets || []).map(m => MK.name(m)).join(' and '), sections, site: SITE,
    preview: (need[0] || soon[0] || since[0] || {}).name ? [need[0], soon[0], since[0]].filter(x => x && x.name).slice(0, 2).map(x => x.name + ': ' + x.text).join(' · ') : subject,
    foot: 'Sent on Sunday evenings. Something wrong, or don\'t want this email? Reply and it reaches Matt.' }) };
}

const inDeal = j => j.stage === 'Accepted offer' || j.stage === 'In contract';
const ORDER = j => j.type === 'development' ? 3 : j.type === 'pitch' ? 4 : inDeal(j) ? 0 : j.stage === 'Live' ? 1 : j.stage === 'Prep' ? 2 : 5;
function byStage(a, b) { return ORDER(a) - ORDER(b) || byName(a, b); }

module.exports = { build, nyDay, SITE, UP_DAYS };
