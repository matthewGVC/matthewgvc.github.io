/* ============================================================
   ONE PERSON'S WEEKLY EMAIL (stage 13). Pure but for a promise: no fetch, no file, no clock.

     await build(rows, who, { now, roster, ops?, photos? }) → { subject, html, images, sections } or null (nothing to say: no email)
       rows  what team.js read once for everybody: properties, pitches, devProjects, changes, documents, requests,
             claims, events, typed, feedback. events, typed or feedback null = that read failed
       who   { name, role, market, markets }, as GVC_PROPS.whoAmI() gives it
       ops   the ops managers an agent's buttons write to: [{ name, email, markets }]; photos: photos.js's map

   An agent: Needs you, Next two weeks, Last 7 days, then the listings not named yet. An ops manager: the same for their own states,
   with what is to fix, then every listing by stage and the developments by phase. Marketing: To make next, Next two weeks, Last 7 days.
   Nobody else has one here (the owner and admins read the every-market email, weekly-report.js).

   Needs you is in groups, one a thing to do: what to ask, how to settle it, then the homes. Most pressing first: a home on the market
   with no exclusive, a closing nobody has confirmed, feedback, a building step past its date, a detail to fix.
   Each has one next step: a button when there is one place to go, a line under each home when there are several.
   A change is said in full (which date, which piece) or not at all, and a listing is named once unless there is something new to say.

   Which listings and which are late follow the Overview's rules (workspace/index.html), from the same files. Never here:
   a price or a rent (an email gets forwarded), a client's name, a teammate's (but an ops manager's Needs you says whose listing each is), a note's or a feedback's words, a deal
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
const B = require('../../assets/js/dev-build.js');
const CH = require('./changed.js');
const { page } = require('./layout.js');

const SITE = 'https://matthewgvc.github.io/workspace/';
const UP_DAYS = 14, MOST = 12;   // lines a section holds before "and N more"
const ZONE = 'America/New_York';
const KIND_WORD = { listing_showing: 'Showing', buyer_showing: 'Buyer showing', open_house: 'Open house' };

const nyDay = at => SHOW.dayOf(at, 'NYC');
const plain = s => WORDS.plain(s);
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
const url = href => SITE + href, ASANA = 'https://app.asana.com/0/';
const many = (n, one, more) => n + ' ' + (n === 1 ? one : more || one + 's');
const timeOf = (at, market) => new Intl.DateTimeFormat('en-US', { timeZone: MK.timeZone(market), hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\u202f/g, ' ');

/* the Overview's own rule for whose showings wait for feedback (assets/js/showings-line.js, a page script), answered from
   the rows already read; `now` stands in for its clock */
function waiting(ctx, rows, now) {
  if (!rows.events || !rows.typed || !rows.feedback) return Promise.resolve(null);
  const at = new Date(now).getTime();
  class At extends Date { constructor(...a) { a.length ? super(...a) : super(at); } static now() { return at; } }
  const win = { GVC_SHOWINGS: SHOW, GVC_SEES: SEES };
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

/* what marketing has to settle before a piece is printed, from to-make.js's own line; '' when there is nothing */
function firstDo(facts) {
  if (!facts || facts.state === 'safe') return '';
  return facts.text.replace('. Its facts match Elliman', '').split(' · ').filter(t => t !== facts.gone && !(facts.gone && /^Not read from/.test(t))).map(t => t === 'Missing an agent' ? 'Needs an agent first'
    : /^Missing /.test(t) ? 'Needs ' + CH.and(t.slice(8).split(', ')) + ' first'
    : /^No Elliman/.test(t) ? 'Not linked to Elliman, so check its facts' : /^Not confirmed by Elliman: /.test(t) ? 'Check the ' + CH.and(t.slice(26).split(', ')) + ' first'
    : t === 'Not checked yet' ? 'Its facts haven\'t been checked with Elliman yet' : /^Not read from/.test(t) ? 'Check its facts: last read from Elliman ' + t.slice(28)
    : t === 'Rent not typed in' ? 'Needs the rent first' : /^Check the /.test(t) ? t + ' first: our records disagree' : t + ' first').join('. ');
}
/* one detail to fix, in a few words that say which: the Errors line's own values where the check's short name is too loose */
function fixWord(m) {
  const v = m.values || {}, miss = [].concat(v.missing || []).map(x => String(x).replace(/^AO Date$/, 'accepted offer date').toLowerCase());
  if ((m.code === 'M10' || m.code === 'M23') && miss.length) return 'No ' + CH.and(miss);
  if (m.code === 'M8' && v.piece) return cap(String(W.STALE_LABEL[v.piece] || v.piece).toLowerCase()) + ' done, not ticked in Asana';
  if (m.code === 'M7' && m.key === 'M7:elliman') return 'No Elliman link in Asana';
  if (m.code === 'M22') return 'Original price doesn\'t match Elliman';
  if (m.code === 'M45') return String(m.text).replace(/\.\s*$/, '');   // which source Asana differs from is the whole point of the line
  return WORDS.check(m.code);
}
const small = t => /^(Just|Asana's) /.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

async function build(rows, who, o) {
  const now = new Date(o.now), today = nyDay(now), roster = o.roster || [];
  const S = SEES.of(who, { roster });
  if (S.view !== 'agent' && S.view !== 'ops' && !S.can('marketingHome')) return null;
  const agent = S.view === 'agent', ops = S.view === 'ops', marketing = S.can('marketingHome');
  const D = d => CH.day(d, today);
  const me = roster.filter(p => p.name === who.name)[0], rosterId = me ? me.id : null;
  const data = { properties: rows.properties || [], pitches: rows.pitches || [], devProjects: S.devRows(rows.devProjects), changes: rows.changes || [], documents: rows.documents || [] };

  /* the jobs, cut as the Overview cuts them */
  const keep = j => j.side !== 'buy' && (!j.devProjectId || j.ownListing);
  const built = x => CH.ownNames(CH.cleanNames(W.buildJobs(data, today, x), data), data).filter(S.inList).filter(j => !/^1 Test St\b/i.test(j.name || ''));   // the test listing is nobody's work
  const all = built(), mineDev = j => j.type === 'development' && S.isMine({ agentIds: W.devAgentIds(j.id, all) });
  const theirs = j => agent ? S.isMine(j) : S.inState(j);   // a development of several homes isn't one agent's, as on the Overview
  const live = W.onceEach(all, all.filter(keep).filter(j => !j.closed && (j.type !== 'development' || W.isLiveDev(j)))).filter(theirs);
  const cu = W.comingUp(live, today, UP_DAYS), listing = j => j.type === 'listing' || j.type === 'rental';
  const sections = [], add = s => { if (s && ((s.rows && s.rows.length) || (s.groups && s.groups.length))) sections.push(s); };
  const cut = (list, href) => ({ rows: list.slice(0, MOST), more: list.length > MOST ? { text: 'and ' + (list.length - MOST) + ' more', href: url(href || '') } : null });

  /* a home's photo: its own, or for a development the first of its homes to have one */
  const picOf = j => [j.id].concat((data.devProjects.filter(d => d.id === j.id)[0] || {}).house_listing_id || [], (j.homes || []).map(h => h.id)).filter(id => o.photos && o.photos.has(id))[0], taskOf = {};
  data.properties.forEach(p => { taskOf[p.id] = p.asana_gid; });
  let making = 0, blocked = 0;
  /* marketing opens on what can be made now, then what each of the others waits for */
  if (marketing) {
    const L = MAKE.lists({ rows: data.properties, documents: data.documents, today, elliman: rows.elliman,
      jobs: built({ requests: rows.requests || [] }).filter(keep).filter(j => !j.closed) });
    const ready = [], wait = [], sure = [];   // sure: is it still on the market?
    L.make.forEach(x => {
      const pic = x.items.filter(i => /^Photos/.test(i.text))[0], rest = x.items.filter(i => i !== pic), m9 = (x.job.match || []).filter(m => m.code === 'M9')[0], ended = m9 && m9.values && m9.values.exclusiveExpiresOn;
      const have = pic && (/\((\d+) raw/.exec(pic.text) || [])[1], few = pic && (/only (\d+) edited/.exec(pic.text) || [])[1];
      const shots = !pic ? '' : have ? 'Needs photos first (' + have + ' raw, none edited)' : few ? 'Needs photos first (only ' + few + ' edited)' : 'Needs photos in its Photos folder first';
      const make = rest.filter(i => i.kind !== 'stale' && i.kind !== 'folder').map(i => i.text), old = rest.filter(i => i.kind === 'stale').map(i => 'Redo the ' + small(i.text).replace('(out of date: ', '(').replace(/\(([^)]*)\)$/, '($1 changed)').replace(' (out of date changed)', '')), folder = rest.filter(i => i.kind === 'folder').map(i => i.text);
      const first = [ended ? 'Exclusive ended ' + D(ended) : '', (x.facts || {}).gone, shots, rest.length ? firstDo(x.facts) : ''].filter(Boolean).join('. ');
      (ended || (x.facts || {}).gone ? sure : first || folder.length ? wait : ready).push(Object.assign({ name: x.job.name, href: url(x.job.href), photo: picOf(x.job), side: x.job.stage === 'Live' ? '' : plain(x.job.phase || x.job.stage), below: true,
        text: [make.length ? cap(CH.and(make.map(small))) : ''].concat(old, folder).filter(Boolean).join('. ') || first }, rest.length && first ? { then: first } : {}, first || folder.length || ended ? {} : { act: { text: 'Open it and make it', href: url(x.job.href) } }));
    });
    making = ready.length; blocked = wait.length + sure.length;
    const g = (key, title, say, l) => l.length ? [{ key, title, say, plain: key !== 'ready', rows: l.slice(0, MOST), over: Math.max(0, l.length - MOST) }] : [];
    add({ key: 'make', title: 'To make next', rows: [], groups: g('ready', 'Ready to make', 'Nothing is in the way.', ready).concat(g('sure', 'Is it still on the market?', 'Check before making anything.', sure), g('wait', 'Waiting on photos or facts', '', wait)) });
  }

  const devRow = {}, dates = {};
  data.properties.forEach(p => { dates[p.id] = p.milestones; }); data.devProjects.forEach(d => { devRow[d.id] = d; });
  /* when a development's first home is expected to list, while that is ahead */
  const listDay = j => { const row = devRow[j.id], ids = (j.homes || []).map(h => h.id).concat((row && row.house_listing_id) || []); return ids.map(id => ((dates[id] || {}).estListingOn || {}).on).filter(d => d && W.day(d) >= today).sort()[0]; };
  const listOn = j => { const on = listDay(j); return on ? 'expected to list ' + D(on) : ''; }, listSoon = j => { const on = listDay(j); return on && W.day(on) <= SHOW.addDays(today, 30) ? 1 : 0; };

  /* needs you, in groups */
  const groups = [], group = (key, title, say, rows, go) => { if (rows.length) groups.push({ key, title, say, go: go || null, rows: rows.slice(0, MOST), over: Math.max(0, rows.length - MOST) }); };
  const named = {}, name = j => { named[j.id] = true; return { id: j.id, name: j.name, href: url(j.href), photo: picOf(j) }; };
  /* an agent's next step on a date is a note to their ops manager, already addressed and started; an ops manager puts it in themselves */
  const boss = agent ? (o.ops || []).filter(p => p.email && (S.markets || []).some(m => (p.markets || []).includes(m))) : [], bossName = boss.length ? CH.and(boss.map(p => p.name.split(' ')[0])) : 'your ops manager';
  const write = (what, about, line, rows) => boss.length && rows.length ? { text: 'Email ' + bossName + ' ' + (rows.length === 1 ? what : 'about ' + (rows.length === 2 ? 'both' : 'all ' + rows.length)), href: 'mailto:' + boss.map(p => p.email).join(',') + '?subject=' + encodeURIComponent(about + ': ' + rows.map(r => r.name).join(', ')) + '&body=' + encodeURIComponent(rows.map(r => r.name + ': ' + line).join('\r\n')) } : null;
  const step = (text, rows) => ops ? rows.map(r => Object.assign(r, { act: { text, href: r.href } })) : rows;
  /* an agent asked about an exclusive is told when the home has left Elliman's site too: it changes the answer (an ops manager has it under Details to fix) */
  const left = j => agent && (j.match || []).some(m => m.code === 'M44' || (m.code === 'M9' && m.values && m.values.lastSeen)) ? { then: 'It has left Elliman\'s site too, so say if it\'s still for sale.' } : {};
  const inWeek = d => d >= today && d <= SHOW.addDays(today, 7);
  const overdue = marketing ? [] : live.filter(j => listing(j) && inDeal(j)).map(j => ({ j, k: W.closingDate(j, today) })).filter(x => x.k && x.k.on && x.k.on < today && x.k.label === 'Contract closing').sort((a, b) => a.k.on < b.k.on ? 1 : -1);   // newest first: the one somebody can still answer from memory
  /* whose listing it is, by first name, for the ops manager who has to ask them */
  const firsts = roster.map(p => p.name.split(' ')[0]), nick = p => firsts.filter(f => f === p.name.split(' ')[0]).length > 1 ? p.name.split(' ')[0] + ' ' + p.name.split(' ').pop()[0] : p.name.split(' ')[0];
  const whose = j => ops ? { text: CH.and((j.agentIds || []).map(id => roster.filter(p => p.id === id)[0]).filter(p => p && p.name !== who.name).map(nick)) } : {};
  const ending = marketing ? [] : cu.soon.filter(l => l.label === 'Exclusive expires');
  const undated = marketing ? [] : live.filter(j => CH.noClosing(j, today));
  if (!marketing) {
    const ex = step('Put in the new end date', ending.slice().sort((a, b) => a.on < b.on ? -1 : 1).map(l => Object.assign(name(l.job), whose(l.job), left(l.job), { side: 'ends ' + W.fmtWeekday(l.on), hot: inWeek(l.on) })).concat(cu.late.filter(l => l.ended).sort((a, b) => a.on < b.on ? 1 : -1).map(l => Object.assign(name(l.job), whose(l.job), left(l.job), { side: 'ended ' + D(l.on) }))));
    group('exclusive', 'Is the exclusive extended?', ops ? 'If so, put in the new end date, on the listing\'s page or in Asana. If not, take the listing off the market.' : 'Send ' + bossName + ' the signed extension. If there isn\'t one, say so.', ex, write('the extension', 'Exclusive', 'the extension is attached / there isn\'t one', ex));
    const shut = step('Put in the date', overdue.map(x => Object.assign(name(x.j), whose(x.j), { side: 'was due ' + D(x.k.on) }))), none = step('Put in the date', undated.map(j => Object.assign(name(j), whose(j))));
    group('closing', 'Did it close?', ops ? 'Put in the day it closed, or the new closing date, on the listing\'s page or in Asana.' : 'Tell ' + bossName + ' the day it closed, or the new date.', shut, write('the closing date', 'Closing', 'closed on / now closes on', shut));
    group('undated', 'When does it close?', ops ? 'In contract with no closing date. Put one in, on the listing\'s page or in Asana.' : 'In contract with no closing date. Tell ' + bossName + ' when you expect it to close.', none, write('the expected date', 'Expected closing', 'expected to close on', none));
  }
  const waits = marketing ? [] : await waiting({ S, rosterId, jobs: all.filter(j => !j.unitOf), houses: data.devProjects.map(d => d.house_listing_id).filter(Boolean) }, rows, now);
  const heard = rows.events && rows.typed && rows.feedback ? SHOW.waiting(SHOW.join(rows.events.filter(e => e.kind === 'listing_showing' && Date.parse(e.starts_at) <= now.getTime()), rows.typed), rows.feedback, today) : [];
  const showDays = x => { const d = [...new Set(heard.filter(e => e.property_id === x.id).map(e => e.day))].sort(), say = d.map((v, i) => d[i + 1] && d[i + 1].slice(0, 7) === v.slice(0, 7) ? String(+v.slice(8)) : D(v)); return d.length && d.length <= 3 ? (x.n > 1 ? x.n + ' showings, ' : 'shown ') + CH.and(say) : many(x.n, 'showing'); };
  if (waits) group('feedback', 'How did the showings go?', 'Add the feedback on the listing\'s page.', waits.map(x => Object.assign(name(x.job), { href: url(x.job.href + '#showingsCard'), act: { text: 'Add the feedback', href: url(x.job.href + '#showingsCard') } }, whose(x.job), { side: showDays(x) })));
  if (ops) {
    group('steps', 'Are these building steps done?', 'Tick them off in Asana, or move their dates.', all.filter(j => j.type === 'development' && W.isLiveDev(j) && S.inState(j) && j.next && j.next.overdue).map(j => {
      const row = data.devProjects.filter(d => d.id === j.id)[0] || {}, items = row.schedule ? B.workItems(row.schedule) : [], late = row.schedule ? items.filter(t => B.statusOf(t, today) === 'late').length : 1, due = items.filter(t => B.statusOf(t, today) === 'soon').length;
      const then = [due ? due + ' more due in the next two weeks' : '', listOn(j)].filter(Boolean).map(cap).join('. ');
      return Object.assign(name(j), { below: true, text: j.next.label.trim() + (late > 1 ? ', and ' + (late - 1) + ' more' : '') }, then ? { then } : {}, { late, side: j.next.on ? 'was due ' + D(j.next.on) : '', on: j.next.on || '', near: listSoon(j), act: row.asana_project_gid ? { text: 'Open it in Asana', href: ASANA + row.asana_project_gid } : { text: 'Open it', href: url(j.href) } });
    }).sort((a, b) => b.near - a.near || (a.on < b.on ? -1 : a.on > b.on ? 1 : a.name < b.name ? -1 : 1)));   // one about to list comes first
  }
  const asks = groups.reduce((n, g) => n + g.rows.length + g.over, 0);
  if (S.can('fixOwnErrors') && !S.can('fixErrors')) {
    const taken = {}, SAID = { M9: 1, M34: 1, M27: 1, M28: 1 };   // an exclusive or a closing is a group, or a date ahead, of its own
    (rows.claims || []).forEach(c => { if (c && (c.claimed_at || c.fixed_at)) taken[c.owner_table + '|' + c.owner_id + '|' + c.key] = true; });
    const open = j => (j.match || []).filter(m => S.errorToFix(m, j) && !SAID[m.code] &&
      !taken[(m.owner ? m.owner.table : 'properties') + '|' + (m.owner ? m.owner.id : j.id) + '|' + (m.key || m.code)]);
    group('open', 'Still open in Asana', 'Sold or rented. Mark each task complete, unless it is waiting on its commission or a review.',
      all.filter(keep).filter(j => listing(j) && S.inState(j) && (j.match || []).some(m => m.code === 'M28' && S.errorInScope(m, j) && !taken['properties|' + j.id + '|' + (m.key || m.code)])).sort(byName).map(j => Object.assign(name(j), whose(j), taskOf[j.id] ? { href: ASANA + '0/' + taskOf[j.id] } : {})));
    if (groups.length && groups[groups.length - 1].key === 'open') groups[groups.length - 1].list = true;
    // what marketing waits for that an ops manager can fill in
    const gaps = {};
    MAKE.lists({ rows: data.properties, documents: data.documents, today, jobs: built({ requests: rows.requests || [] }).filter(keep).filter(j => !j.closed && S.inState(j)) }).make.forEach(x => {
      const miss = x.facts && x.facts.text ? x.facts.text.split(' · ').filter(t => /^Missing /.test(t)).map(t => t.replace('. Its facts match Elliman', '').replace(/^Missing /, '').replace(/\ban agent\b/, 'agent'))[0] : '';
      if (miss) gaps[x.job.id] = 'No ' + CH.and(miss.split(', ')).replace(/ and (?=[^,]*$)/, ' or ') + ', so marketing can\'t start';
    });
    group('fix', 'Details to fix', '', all.filter(keep).filter(j => listing(j) && S.inState(j) && !j.closed).map(j => ({ j, m: open(j) })).filter(x => x.m.length || gaps[x.j.id]).sort((a, b) => byName(a.j, b.j))
      .map(x => ({ name: x.j.name, href: url(x.j.href), below: true, text: [gaps[x.j.id]].filter(Boolean).concat([...new Set(x.m.map(fixWord))]).join('. ') })), { text: 'Open the Errors page', href: url('match/') });
  }
  if (groups.length || !waits) add({ key: 'need', title: 'Needs you', groups, rows: waits ? [] : [{ text: 'Showings couldn\'t be checked this week.' }] });

  /* the next two weeks: dates and development steps, and an agent's own showings and open houses among them */
  // marketing isn't sent a step that stands behind a late one: which building steps they hear of is Matt's to say
  const soon = cu.soon.filter(l => aheadWords(l.label) !== 'Exclusive ends' && !(marketing && l.job.type === 'development' && l.job.next && l.job.next.overdue)).map(l => ({ sort: l.on, id: l.job.id, name: l.job.name, href: url(l.job.href),
    text: plain(aheadWords(l.label)), side: W.fmtWeekday(l.on) }));
  if (!agent && rows.events) {   // the open houses on the listings this person answers for
    const home = {}, end = SHOW.addDays(today, UP_DAYS);
    all.filter(j => S.inState(j)).forEach(j => { home[j.id] = j; (j.homes || []).forEach(h => { home[h.id] = h; }); });
    rows.events.forEach(e => {
      const on = SHOW.dayOf(e.starts_at, e.market), j = home[e.property_id];
      if (e.kind !== 'open_house' || e.cancelled || !j || Date.parse(e.starts_at) < now.getTime() || on > end) return;
      soon.push({ sort: on + ' ' + new Date(e.starts_at).toISOString(), id: j.id, name: j.name, href: url(j.href), text: 'Open house', side: W.fmtWeekday(on) + ', ' + timeOf(e.starts_at, e.market) });
    });
  }
  if (agent && rosterId && rows.events) {
    const byId = {}, end = SHOW.addDays(today, UP_DAYS);
    all.forEach(j => { byId[j.id] = j; (j.homes || []).forEach(h => { byId[h.id] = h; }); });
    rows.events.forEach(e => {
      const on = SHOW.dayOf(e.starts_at, e.market);
      if (e.cancelled || !KIND_WORD[e.kind] || (e.agent_ids || []).indexOf(rosterId) === -1 || Date.parse(e.starts_at) < now.getTime() || on > end) return;
      const j = e.property_id && byId[e.property_id];
      soon.push({ sort: on + ' ' + new Date(e.starts_at).toISOString(), id: j && j.id, name: j ? j.name : KIND_WORD[e.kind], href: url(j ? j.href : 'calendar/'),
        text: j ? KIND_WORD[e.kind] : e.property_id ? '' : 'Not linked to a listing', side: W.fmtWeekday(on) + ', ' + timeOf(e.starts_at, e.market) });
    });
  } else if (agent && !rows.events) soon.push({ sort: '9', name: 'Showings and open houses', href: url('calendar/'), text: 'Open the Calendar' });
  soon.sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
  add(Object.assign({ key: 'soon', title: 'Next two weeks' }, cut(soon)));

  /* the last 7 days: since.js's words for a stage, a price, the agents and a development's milestones; a date and a piece by name (changed.js).
     A detail tidied up is not news. Marketing hears of a new listing or a stage; a price that puts a piece out of date is under To make next */
  const made = {}, asana = {}, label = {}, from = now.getTime() - SINCE.WEEK;
  data.properties.forEach(p => { made[p.id] = p.created_at; asana[p.id] = p.asana; label[p.id] = p.label; });
  const week = data.changes.filter(c => Date.parse(c.at) >= from && Date.parse(c.at) <= now.getTime()), BIG = { stage: 1, price: !marketing, rent: !marketing, agentIds: !marketing };
  const words = { changes: week.filter(c => BIG[c.field] || (c.dev_project_id && (!marketing || c.field === 'status' || c.field === 'created') && (c.field !== 'facts' || c.new_value === ((devRow[c.dev_project_id] || {}).facts || {}).completion))),
    from, now: now.getTime(), dateKeys: [], factNames: [] };
  const devs = W.onceEach(all, all.filter(j => j.type === 'development' && S.inState(j) && (!agent || mineDev(j))));
  const mine = all.filter(keep).filter(j => listing(j) && S.inState(j) && (!agent || S.isMine(j)));
  // a unit in a building has no line of its own on the lists, but one that sold or came off is its ops manager's news
  const folded = {}; devs.forEach(d => (d.homes || []).forEach(h => { folded[h.id] = 1; }));
  const units = ops ? all.filter(j => listing(j) && S.inState(j) && j.side !== 'buy' && j.devProjectId && !j.ownListing && !folded[j.id]) : [];
  const listing1 = {}, moved = {}, news = {}, say = (l, text) => { const n = news[l.id] = news[l.id] || { id: l.id, name: l.name, href: url(l.href), at: 0, says: [] }; if (n.says.indexOf(text) === -1) n.says.push(text); n.at = Math.max(n.at, l.at); };
  const unpriced = {}; week.forEach(c => { if (c.field === 'price' && /^9{5,}$/.test(String(c.old_value))) [c.property_id].concat(devs.filter(j => devRow[j.id].house_listing_id === c.property_id || (j.homes || []).some(h => h.id === c.property_id)).map(j => j.id)).forEach(id => { unpriced[id] = true; }); });   // 999,999 stands in for no price yet
  SINCE.lines(Object.assign({ jobs: mine, asana, stageWord: W.stageWord }, words))
    .concat(SINCE.lines(Object.assign({ jobs: units, asana, stageWord: W.stageWord }, words, { changes: week.filter(c => c.field === 'stage') })))
    .concat(SINCE.devLines(Object.assign({ devs: devs.map(j => ({ id: j.id, name: j.name, href: j.href, live: W.isLiveDev(j), row: devRow[j.id], homes: (j.homes || []).map(h => ({ id: h.id, createdAt: made[h.id] })) })),
      phaseOf: r => MS.currentPhase(r) >= 0 ? MS.stageWord(r) : null, labels: W.DEV_LABEL, sees: S.seesMilestone }, words))).forEach(l => say(l, plain(unpriced[l.id] ? l.text.replace('Price changed', 'Price set') : l.text)));
  if (!marketing) mine.map(j => ({ j, ids: [j.id] })).concat(devs.filter(j => W.isLiveDev(j)).map(j => ({ j, ids: (j.homes || []).map(h => h.id).concat(devRow[j.id].house_listing_id || []) }))).forEach(x => [...new Set(x.ids)].forEach(id => {
    const got = week.filter(c => c.property_id === id && !{ seed: 1, match: 1, folder: 1, doc: 1 }[c.source]), at = Math.max(0, ...got.map(c => Date.parse(c.at)));
    if (Date.parse(made[id]) >= from) return;   // new on the board says it
    (x.j.closed ? [] : CH.dates(got, dates[id], today)).forEach(d => { (moved[x.j.id] = moved[x.j.id] || { j: x.j, at: 0, list: [] }).list.push({ label: label[id], d }); moved[x.j.id].at = Math.max(moved[x.j.id].at, at); });
    CH.made(got, x.j).concat(got.some(c => /^piece:/.test(c.field || '')) ? CH.outdated(x.j).map(p => p.text) : []).forEach(t => say({ id: x.j.id, name: x.j.name, href: x.j.href, at }, t));
  }));
  Object.keys(moved).forEach(k => { const m = moved[k]; CH.homeDates(m.list, m.j.baseName || m.j.name).forEach(d => { if (d.key === 'estListingOn' && d.short) listing1[k] = d; say({ id: m.j.id, name: m.j.name, href: m.j.href, at: m.at }, d.text); }); });
  const since = Object.keys(news).map(k => news[k]).sort(SINCE.byTime).map(n => ({ id: n.id, name: n.name, href: n.href, text: n.says.join('. ') }))
    .filter(x => !(/^Moved to (Sold|Rented)$/.test(x.text) && groups.some(g => g.key === 'open' && g.rows.some(r => r.id === x.id))));   // already asked about
  /* the same news on several homes is one row; a listing date is one row with each home's day */
  const same = {}, rowsOf = [];
  since.forEach(x => {
    const d = news[x.id].says.length === 1 && listing1[x.id], k = d ? 'Expected listing dates' : x.text;
    if (same[k]) { same[k].items.push({ name: x.name, href: x.href, text: d ? d.short : '' }); return; }
    same[k] = { name: k, items: [{ name: x.name, href: x.href, text: d ? d.short : '' }], one: x }; rowsOf.push(same[k]);
  });
  add(Object.assign({ key: 'since', title: 'Last 7 days' }, cut(rowsOf.map(r => r.items.length > 1 ? { name: r.name, items: r.items } : r.one))));

  /* what they have: an agent's jobs not named above, an ops manager's by stage */
  // a development with a late step stays in an agent's own list, wherever else it is named: only there do they read that it is late
  const behind = {}; live.forEach(j => { if (j.type === 'development' && j.next && j.next.overdue) behind[j.id] = true; });
  soon.forEach(x => { if (x.id) named[x.id] = true; });
  const stage = j => plain(j.phase || j.stage), dayOf = (j, k) => { const d = (j.dates || []).filter(x => x.key === k)[0]; return d && d.on; }, told = j => ((news[j.id] || {}).says || []).join(' ');
  const status = j => {
    if (behind[j.id]) {   // late first, then the day it lists unless this week's news has just said it
      const on = listOn(j), said = on && (' ' + told(j)).includes(' ' + on.replace('expected to list ', ''));
      return 'past due: ' + j.next.label.trim() + ', ' + D(j.next.on) + (on && !said ? '. ' + cap(on) : '');
    }
    if (j.type === 'development') return listOn(j) || (j.next ? 'next: ' + j.next.label.trim() + (j.next.on ? ', ' + D(j.next.on) : '') : '');
    if (inDeal(j)) { const k = W.closingDate(j, today); return !k || !k.on ? (j.stage === 'In contract' ? 'no closing date' : '') : k.on < today ? '' : 'closes ' + D(k.on); }
    const ex = dayOf(j, 'exclusiveExpiresOn'), up = dayOf(j, 'listedOn');
    return ex && ex >= today ? 'exclusive ends ' + D(ex) : j.stage === 'Live' && up && up <= today ? 'active since ' + D(up) : '';
  };
  if (agent) {
    const word = j => { const t = status(j); return t && !(' ' + told(j) + ' ').includes(' ' + t.replace(/^(exclusive ends|expected to list|closes) /, '')) ? cap(plain(t)) : ''; };
    const rest = live.filter(j => (!named[j.id] || behind[j.id]) && (!news[j.id] || word(j))), devsOnly = rest.length && rest.every(j => j.type === 'development');
    add({ key: 'own', title: (rest.length < live.length ? 'Your other ' : 'Your ') + (devsOnly ? 'developments' : 'listings'), rows: rest.sort(byStage).map(j => ({ name: j.name, href: url(j.href), text: word(j), side: /^Active since/.test(word(j)) ? '' : stage(j) })) });
  }
  if (ops) {
    const all1 = (word, js, says) => js.length ? { name: word + ' (' + js.length + ')', items: js.sort(byName).map(j => ({ name: j.name, href: url(j.href), text: says ? plain(says(j)) : '' })) } : null;
    const of = is => live.filter(is), phases = {};
    // from the lists above, so a development whose every home is a listing is there once, as its listing
    of(j => j.type === 'development').forEach(j => { const w = stage(j); (phases[w] = phases[w] || []).push(j); });
    add({ key: 'own', title: 'Listings', rows: [all1('In a deal', of(j => listing(j) && inDeal(j)), status), all1('Active', of(j => listing(j) && j.stage === 'Live')), all1('Prep', of(j => listing(j) && j.stage === 'Prep')),
      all1('Pitches', of(j => j.type === 'pitch'))].filter(Boolean) });
    add({ key: 'devs', title: 'Developments', rows: Object.keys(phases).sort((a, b) => (a === 'No phase set yet') - (b === 'No phase set yet') || (a < b ? -1 : 1)).map(w => all1(w, phases[w], listOn)) });
  }

  if (!(soon.some(x => x.sort !== '9') || since.length || groups.length || making || blocked || (ops && live.length) || !marketing && live.some(j => j.type === 'development' && j.next && j.next.overdue))) return null;   // nothing new to say, or only a failed read: no email
  /* the subject: the two things that matter most, then how much is ahead. '9': the line that says showings couldn't be read */
  const n = k => (groups.filter(g => g.key === k)[0] || { rows: [], over: 0 }), size = k => n(k).rows.length + n(k).over, ahead = soon.filter(x => x.sort !== '9').length;
  const first = String(who.name).split(' ')[0], shown = waits ? waits.reduce((t, x) => t + x.n, 0) : 0;
  // news of a home not already asked about above, as one phrase: "5 Wren St moved to Rented"
  const asked = {}; groups.forEach(g => g.rows.forEach(r => { asked[r.name] = 1; }));
  const fresh = since.filter(x => !asked[x.name]), head = x => x.name + ' ' + small(x.text).replace(/^new (on the board|agents)?/, (m, w) => w === 'agents' ? 'has new agents' : w ? 'is new on the board' : 'has a new ');
  const ended = size('exclusive') - ending.length, says = [making ? many(making, 'home') + ' ready to make' : '', blocked ? many(blocked, 'home') + ' waiting' : '', ending.length ? many(ending.length, 'exclusive') + ' ending' + (ended ? ', ' + ended + ' ended' : '') : ended ? many(ended, 'exclusive') + ' ended' : '', size('closing') ? many(size('closing'), 'closing') + ' to confirm' : '',
    shown ? SHOW.waitingLine(shown) : '', size('steps') ? many(size('steps'), 'development') + ' behind' : '', ahead ? many(ahead, 'date') + ' ahead' : '', fresh.length === 1 ? head(fresh[0]) : fresh.length ? many(since.length, 'update') + ' this week' : size('open') ? many(size('open'), 'task') + ' to close in Asana' : ''].filter(Boolean).slice(0, 2);
  if (!says.length) says.push(many(live.length, 'job') + ' open');
  const subject = 'Your week: ' + says.join(', ');
  /* the inbox line: the first of each kind of ask, so it adds to the subject's counts */
  const ASK = { exclusive: x => x.name + ' exclusive ' + x.side, closing: x => x.name + ' ' + x.side.replace('was due', 'was due to close'), undated: x => x.name + ' has no closing date', feedback: x => 'Feedback needed on ' + x.name,
    steps: x => x.name + ' has ' + many(x.late, 'building step') + ' past due', open: () => many(size('open'), 'sold or rented home') + ' still open in Asana', fix: x => x.name + ': ' + small(x.text), ready: x => 'Ready: ' + x.name, sure: x => x.name + ': ' + small(x.then || x.text), wait: x => x.name + ': ' + small(x.then || x.text) };
  const lead = ((sections[0] || {}).groups || []).map(g => ASK[g.key](g.rows[0])).concat(fresh.map(head)).filter(t => subject.indexOf(t) === -1);
  if (!lead.length && !groups.length && !marketing) lead.push('Nothing needs you this week');
  const needs = groups.reduce((n, g) => n + g.rows.length + g.over, 0), hm = making || blocked;
  const title = marketing ? (!hm ? 'Your week, ' + first : first + ', ' + (making ? count(making, 'home is', 'homes are') + ' ready to make' : count(blocked, 'home is', 'homes are') + ' waiting'))
    : needs ? first + ', ' + count(needs, 'thing needs', 'things need') + ' you' : waits ? 'Nothing needs you this week, ' + first : 'Your week, ' + first;
  const drawn = page({ subject, title: title + '.', photos: o.photos, day: new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(',', ''),
    kicker: (S.markets || []).map(m => MK.name(m)).join(' and '), sections, site: SITE, preview: lead.slice(0, 3).join('. '),
    foot: 'Sent on Sunday evenings. Something wrong, or don\'t want this email? Reply and it reaches Matt.' });
  return { subject, sections, html: drawn.html, images: drawn.images };
}

const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (n, one, more) => (NUMBER[n] || n) + ' ' + (n === 1 ? one : more);
const inDeal = j => j.stage === 'Accepted offer' || j.stage === 'In contract';
const ORDER = j => j.type === 'development' ? 3 : j.type === 'pitch' ? 4 : inDeal(j) ? 0 : j.stage === 'Live' ? 1 : j.stage === 'Prep' ? 2 : 5;
function byStage(a, b) { return ORDER(a) - ORDER(b) || byName(a, b); }

module.exports = { build, nyDay, SITE, UP_DAYS };
