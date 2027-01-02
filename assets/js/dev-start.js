/* ============================================================
   START A DEVELOPMENT: the rules and words the form (workspace/start-development/), the New Dev board and the desktop app
   (helper/dev-make.js) share (R12). One place, so what the page asks about is what the app stops on.

     GVC_DEV_START.KINDS                 [{ id, label }]: one house, two houses on one lot, a building
     GVC_DEV_START.offered(codes)        the markets of these a development can be started in (a development folder on Drive, and a usual
                                         kind); defaultKind(code) → 'house' in New Jersey, 'building' in Florida
     GVC_DEV_START.wordOf(sw)            the switch as sync_state says it: 'on:NJ', 'on:NJ,FL+existing', or null when it is off
     GVC_DEV_START.switchOf(row, now)    that row read back → { markets: [], existing, away }; missing, stale, off or odd is no market. away: there is
                                         a row and it is stale, so Matt's computer isn't running; quiet: the markets that row had on, when it is stale (quietExisting: and `existing` with them)
     GVC_DEV_START.problem(form, now?)   what is wrong with the form, as a sentence, or null.  form = { market, kind, address, name, town, units, startOn }
     GVC_DEV_START.rowOf(form)           the dev_requests row (migration 0054) for a form; form.pipeline [{ gid, lot }], form.listingId,
                                         form.confirmedNew too
     GVC_DEV_START.nameOf(form)          what it will be called: a building's own name, else the street address
     GVC_DEV_START.compare(form, devs)   is it here already? → { stop: { dev, say } | null, near: [dev] }.  devs are dev_projects rows
                                         (id, slug, label, market, status, archived_at, facts), or open requests drawn as such
     GVC_DEV_START.lines(form, rows)     { same: [row], like: [row] }: the free pipeline lines at this address, and the ones that only look like it
     GVC_DEV_START.twin(line, rows)      a split lot's other line ("12 Sample Ln - 1" → its "- 2"), or null
     GVC_DEV_START.fromLine(line, rows)  what a line fills in: { market, kind, address, name, town, units, pipeline }
     GVC_DEV_START.houses(form, rows, own)  the listings at this address → { stop: sentence } | { house: row } | {}.  rows as LISTING_COLS; own:
                                         the development's own id on a retry, whose listings never stop it
     GVC_DEV_START.stillOpen(asks, done)  the asks to list as not finished: a stopped one goes once a later one for the same address or
                                         development is done (done: those rows); one that may have made a project always stays
     GVC_DEV_START.stateOf(req, o)       everything the page draws for a request (below); o = { now, owner, mine: they asked for it, away: Matt's
                                         computer isn't running, behind: another is being made, since: when it was last sent, in ms }
     GVC_DEV_START.noticesOf(row, kind, now)  sync_state's `start-dev-notices` row (helper/dev-notices.js) for what is being started: { n, who: [[name, n]] }, or null when it
                                         isn't known or is over a week old
     GVC_DEV_START.warning(count)        what is said before a start that copies Asana's template: { title, lines }; with no count it says so, and no number
     GVC_DEV_START.SAY                   the sentences the app stops with

   Loads in the browser (window.GVC_DEV_START) and in Node (require). Needs address-aliases.js, places.js, markets.js, naming.js,
   drive-rules.js and dev-addresses.js, read only when a function needs them.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_DEV_START = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  function A() { return inNode ? require('./address-aliases.js') : global.GVC_ADDR; }
  function PL() { return inNode ? require('./places.js') : global.GVC_PLACES; }
  function MK() { return inNode ? require('./markets.js') : global.GVC_MARKETS; }
  function RU() { return inNode ? require('./drive-rules.js') : global.GVC_DRIVE_RULES; }
  function DA() { return inNode ? require('./dev-addresses.js') : global.GVC_DEV_ADDRESSES; }

  var KINDS = [{ id: 'house', label: 'One house' }, { id: 'two', label: 'Two houses on one lot' }, { id: 'building', label: 'A building' }];
  var SWITCH_KIND = 'start-dev', FRESH_MS = 15 * 60 * 1000, NOTICES_MS = 7 * 864e5, SLOW_MS = 2 * 60 * 1000, CLEAR_MS = 60 * 60 * 1000, SOON_MS = 90 * 1000;
  var LISTING_COLS = 'id,slug,label,stage,side,market,version,dev_project_id,place_id,drive_folder,folder_state,address:core->>address,unit:core->>unit,city:core->>city,section:asana->>section,gone:asana->>gone';
  var LISTING_CAP = 200;

  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  /* a street or a name as typed, without the full stops and commas left at its end */
  function clean(s) { return tidy(s).replace(/[.,\s]+$/, ''); }
  /* a name with its emoji, punctuation, accents and capitals off, so "🏗️ Le Rêve" and "le reve" are one */
  function plain(s) { return tidy(String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')); }
  function bare(name) { return tidy(name).replace(/^[^A-Za-z0-9\[(]+/, ''); }   // "[Duplicate] 12 Oak St" keeps its bracket
  function hasNumber(s) { return /^\d/.test(tidy(s)); }
  function number(s) { return (/^\d+/.exec(tidy(s)) || [''])[0]; }
  function marketName(code) { var m = MK().get(code); return m ? m.name : 'that market'; }

  /* ---------- the markets, the switch ---------- */
  function defaultKind(code) { return MK().usualDev(code); }   // a market with none is not offered
  function offered(codes) {
    return MK().CODES.filter(function (c) { var f = MK().folders(c); return !!(f && f.newdev && MK().usualDev(c)) && (!codes || codes.indexOf(c) !== -1); });
  }
  function wordOf(sw) {
    var m = sw && sw.on === true ? offered(sw.markets || []) : [];
    return m.length ? 'on:' + m.join(',') + (sw.existing === true ? '+existing' : '') : null;
  }
  function switchOf(row, now) {
    var seen = row ? Date.parse(row.checked_at) : NaN, clock = now == null ? Date.now() : +new Date(now);
    var off = { markets: [], existing: false, away: isFinite(seen) && clock - seen >= FRESH_MS };
    if (off.away && seen !== clock) { var was = switchOf(row, seen); off.quiet = was.markets; if (was.existing) off.quietExisting = true; }
    if (!row || row.ok !== true || typeof row.detail !== 'string') return off;
    var m = /^on:([A-Z]+(?:,[A-Z]+)*)(\+existing)?$/.exec(row.detail);
    if (!m || !isFinite(seen) || Math.abs(clock - seen) >= FRESH_MS) return off;
    var list = offered(m[1].split(','));
    return { markets: list, existing: !!m[2] && list.length > 0, away: false };
  }

  /* ---------- the form ---------- */
  function nameOf(f) { return (f.kind === 'building' && clean(f.name)) || clean(f.address); }
  function badFolder(s) { return !s || /\.\./.test(s) || /[\\/:<>|*?"\x00-\x1f]/.test(s) || /[. ]$/.test(s) || /^[\s.]/.test(s) || RU().isPaperwork(s); }
  function day(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 10) === s; }
  /* a start day no more than two years back or five ahead */
  function sensible(s, now) {
    var t = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now == null ? Date.now() : now)), y = +t.slice(0, 4), rest = t.slice(4);
    return s >= (y - 2) + rest && s <= (y + 5) + rest;
  }
  /* "12 Sample St 4B": a unit straight after the street's ending */
  var UNIT_AFTER = /^\S+\s+\S.*\s(?:street|st|avenue|ave|road|rd|lane|ln|drive|dr|court|ct|place|pl|terrace|ter|boulevard|blvd|way|circle|cir|parkway|pkwy)\.?\s+(?:\d+[a-z]?|[a-z]\d+|ph[a-z\d]*)$/i;
  function problem(f, now) {
    f = f || {};
    var address = clean(f.address);
    if (offered().indexOf(f.market) === -1) return 'Pick a market.';
    if (!KINDS.some(function (k) { return k.id === f.kind; })) return 'Say what it is.';
    if (!address) return 'Type its street address.';
    if (!hasNumber(address) || !/\s\S/.test(address)) return 'Start the address with its number, like 12 Main St.';
    var a = A().splitName(address);
    if (a.unit || a.house || a.town || /[#,]|\b(apt|unit|suite)\b/i.test(address) || UNIT_AFTER.test(address) && !/\b(county|co|cty|state|old|township|twp)\.?\s+(road|rd|route|rte|rt|highway|hwy)\.?\s+\d+$/i.test(address)) return 'Type the street address alone, like 12 Main St.';
    if (badFolder(address) || badFolder(nameOf(f))) return 'That name can’t be used for a folder on Drive. Leave out signs like / : ? and words like contract or offer.';
    if (!tidy(f.town)) return 'Type its town.';
    if (address.length > 200 || nameOf(f).length > 200 || tidy(f.town).length > 80) return 'That is too long.';
    if (f.kind === 'building' && tidy(f.units) && !(/^\d{1,9}$/.test(tidy(f.units)) && +f.units > 0)) return 'Type the number of units as a number, or leave it empty.';
    if (f.kind === 'building' && +tidy(f.units) > 5000) return 'Type a number of units up to 5,000, or leave it empty.';   // the database's own limit (0054)
    if (f.startOn && !day(f.startOn)) return 'Pick the day construction starts, or choose Not yet.';
    return f.startOn ? startProblem(f.startOn, now) : null;
  }
  /* a date that may be right, but whose year looks like a slip, is asked about once; '' = send it.  memo: an object the form keeps for that step or line alone;  days: [[label, day], ...];
     go: the button's words, pressed again to say yes. A held Enter (its first repeat can take a second), or a double click, is not a yes.
     The form clears memo.key as the date is typed in or it is cancelled, so the same day is asked about again */
  /* last year's date, more than two months back: in a new year, most often a day still to come typed with the old year */
  function oldYear(d, today) { return !!day(d) && d.slice(0, 4) < today.slice(0, 4) && Date.parse(today) - Date.parse(d) > 60 * 864e5; }
  function yearFirst(memo, kind, days, today, go) {
    var FX = global.GVC_ASANA_FIX, key = JSON.stringify(days), odd = days.filter(function (x) { return x[1] && (FX.yearOdd(kind, x[1], today) || oldYear(x[1], today)); }), t = Date.now();
    if (!odd.length) { memo.key = null; return ''; }
    if (memo.key === key && t - memo.at >= 1100) { memo.key = null; return ''; }   // one yes, one save
    memo.key = key; memo.at = t;
    return FX.yearAsk(odd) + ' If it is, press ' + go + ' again.';
  }
  /* a start day by itself: what is wrong with it, or null */
  function startProblem(s, now) { return !day(s) ? 'Pick the day construction starts.' : sensible(s, now) ? null : SAY.startRange; }
  function rowOf(f) {
    var row = { ask: 'new', market: f.market, kind: f.kind, name: nameOf(f), address: clean(f.address), town: tidy(f.town) || null,
      units: f.kind === 'building' && tidy(f.units) ? +f.units : null, start_on: f.startOn || null, confirmed_new: f.confirmedNew === true,
      pipeline: (f.pipeline || []).map(function (l) { return l.lot ? { gid: String(l.gid), lot: String(l.lot) } : { gid: String(l.gid) }; }) };
    if ((f.differentFrom || []).length) row.different_from = f.differentFrom.slice(-40);   // what the person said it isn't (near-home.js, 0108)
    if (f.listingId) row.listing_id = f.listingId;
    return row;
  }

  /* ---------- is it here already ---------- */
  function streetsOf(d) {
    var f = d.facts || {}, out = [f.address].concat(DA().of(d.slug || ''));
    if (hasNumber(d.label)) out.push(d.label);
    return out.filter(Boolean);
  }
  function status(d) { return d.archived_at ? 'archived' : d.status || 'active'; }
  function hereSay(d) {
    return 'This development is already here' + (d.label ? ': ' + d.label + '.' : '.') + (status(d) === 'dormant' ? ' Matt can set it to Active on its page.' : status(d) === 'archived' ? ' It is archived. Ask Matt.' : status(d) === 'finished' ? ' It is marked Finished. Ask Matt.' : '');
  }
  /* the same street in another town of the same state is another place: only asked about, as a near match */
  function compare(f, devs) {
    var address = clean(f.address), name = plain(nameOf(f)), stop = null, near = [];
    (devs || []).forEach(function (d) {
      var town = (d.facts || {}).town, there = PL().sameTown(f.town, town);
      var street = !!address && streetsOf(d).some(function (s) { return A().sameStreet(s, address); });
      var here = d.market === f.market, named = here && !!name && plain(d.label) === name;
      if (here && (street || named) && there) { if (!stop) stop = { dev: d, say: hereSay(d) }; return; }
      if (here && (street || named || (number(address) && streetsOf(d).some(function (s) { return number(s) === number(address); })) || (!!address && A().names(d.label, address, f.town)))) near.push(d);
    });
    return { stop: stop, near: near };
  }

  /* ---------- the pipeline ---------- */
  function free(l, market) { return !!l && !l.gone_at && !l.dev_project_id && l.state === market; }
  function lines(f, rows) {
    var out = { same: [], like: [] }, address = clean(f.address), name = plain(nameOf(f));
    if (!address) return out;
    (rows || []).forEach(function (l) {
      if (!free(l, f.market)) return;
      var n = bare(l.name);
      if ((hasNumber(n) && A().sameStreet(n, address)) && PL().sameTown(l.town, f.town)) out.same.push(l);
      else if ((hasNumber(n) ? number(n) === number(address) : plain(n) === name) || A().names(n, address, f.town)) out.like.push(l);
    });
    return out;
  }
  function lotOf(l) { var m = /\s+-\s+([12])$/.exec(tidy(l && l.name)); return m ? m[1] : null; }
  function twin(line, rows) {
    var lot = lotOf(line);
    if (!lot) return null;
    return (rows || []).filter(function (l) { return l.asana_gid !== line.asana_gid && free(l, line.state) && lotOf(l) && lotOf(l) !== lot && A().sameStreet(bare(l.name), bare(line.name)); })[0] || null;
  }
  function fromLine(line, rows) {
    var n = bare(line.name), other = twin(line, rows), lot = lotOf(line), numbered = hasNumber(n), units = +line.units || 0;
    var kind = lot && other ? 'two' : units > 2 || !numbered ? 'building' : units === 2 && !lot ? 'two' : units === 1 || lot ? 'house' : defaultKind(line.state);
    var pick = kind === 'two' && other ? [line, other].sort(function (a, b) { return lotOf(a) < lotOf(b) ? -1 : 1; }) : [line];
    return { market: line.state, kind: kind, address: numbered ? A().splitName(n).street : '', name: numbered ? '' : n, town: tidy(line.town), units: kind === 'building' && units ? units : '',
      pipeline: pick.map(function (l) { return kind === 'two' && other ? { gid: l.asana_gid, lot: lotOf(l) } : { gid: l.asana_gid }; }) };
  }

  /* ---------- the listings at the address ---------- */
  var ON_MARKET = ['Live', 'Accepted offer', 'In contract'];
  /* where a listing at the address is looked for: "12 …", and " 12 …" after an emoji or a name. → patterns, * for anything */
  function patterns(address) { var n = number(address), gap = /^\d+\s/.test(tidy(address)) ? ' ' : ''; return !n ? [] : gap ? [n + ' *', '* ' + n + ' *'] : [n + '*']; }
  function houses(f, rows, own) {
    var here = (rows || []).filter(function (p) { return p.side !== 'buy' && !p.gone && p.stage && p.market === f.market && PL().sameTown(p.city, f.town); });
    var is = function (p) { return A().sameStreet(p.address || p.label, f.address); };
    var may = here.filter(function (p) { return !is(p) && p.dev_project_id !== (own || '') && (p.stage === 'Prep' || ON_MARKET.indexOf(p.stage) !== -1) && (A().names(p.address, f.address, f.town) || A().names(p.label, f.address, f.town)); })[0];
    if (may) return { stop: 'A listing here may be this address already: ' + (tidy(may.label) || tidy(may.address)) + '. Ask Matt.' };   // its name has more in it than the address, so nobody can be sure
    var at = here.filter(is), mine = own ? at.filter(function (p) { return p.dev_project_id === own; }) : [];
    at = at.filter(function (p) { return !own || p.dev_project_id !== own; });
    if (at.some(function (p) { return ON_MARKET.indexOf(p.stage) !== -1; })) return { stop: 'This address is already a listing, on the market or under contract. Ask Matt.' };
    var prep = at.filter(function (p) { return p.stage === 'Prep'; });
    if (prep.some(function (p) { return p.dev_project_id; })) return { stop: 'A house at this address already belongs to another development. Ask Matt.' };
    if (prep.some(function (p) { return !/TJ New Dev/i.test(p.section || ''); })) return { stop: 'This address is already being prepared for sale as a listing. Ask Matt.' };   // Asana's own name for the section starts with an emoji
    if (!prep.length) { mine = mine.filter(function (p) { return p.stage === 'Prep'; }); return f.kind === 'house' && mine.length === 1 && !tidy(mine[0].unit) ? { house: mine[0] } : {}; }
    if (f.kind !== 'house' || prep.length > 1 || mine.length || tidy(prep[0].unit)) return { stop: 'Homes at this address are already in ' + marketName(f.market) + '’s list, and which one is which can’t be told here. Ask Matt.' };
    return { house: prep[0] };
  }
  function houseSay(f) { return 'This house is already in ' + marketName(f.market) + '’s list. It will become this development’s house.'; }

  /* ---------- the sentences the app stops with ---------- */
  var LOOK = '. Ask Matt to look at it. If it is for something else, Matt renames it on Drive and you press Try again. If it is this development’s, Matt adds the development by hand and you put this away.';
  var SAY = {
    off: 'Starting developments is switched off right now.',
    notHere: function (code) { return 'Starting developments isn’t on for ' + marketName(code) + '.'; },
    unwarned: 'Nothing was started. This page has to say first how many Asana notices it could send. Reload it, then try again.',
    notStartedHere: 'Projects can’t be made yet for developments that were here before.',
    deleted: 'This development was deleted after it was started. Start it again from the form.',
    movedState: 'This development is in another state now. Open its page and make its project from there.',
    notLive: 'This development isn’t active any more. Ask Matt.',
    noKind: 'Nothing here says whether this is a house or a building. Ask Matt to set it on the development’s page, then press Try again.',
    startRange: 'Pick a start day no more than two years back or five years ahead.',
    lineGone: 'The pipeline line it was started from isn’t there any more. Start it again from the form.',
    lineTaken: 'The pipeline line it was started from belongs to another development now. Ask Matt.',
    lineThere: function (n) { return 'The pipeline already has a line for this address: ' + n + '. Start it again from the form and pick that line.'; },
    tooMany: 'Too many listings start with this number to be sure. Ask Matt.',
    changed: 'Someone changed this development at the same moment. Try again.',
    slug: 'Its page link could not be made. Ask Matt.',
    noDrive: 'Google Drive isn’t there, so its folder wasn’t made. Try again later.',
    noRoot: 'The New Development folder isn’t on Google Drive, so its folder wasn’t made. Ask Matt.',
    folderLink: function (n) { return 'A folder on the way (' + n + ') is a shortcut, not a real folder. Ask Matt.'; },
    folderFull: function (p) { return 'There is already a folder with files in it: ' + p + LOOK; },
    folderLike: function (p) { return 'There is already a folder that looks like this one: ' + p + LOOK; },
    houseFolder: function (p) { return 'The house already has a folder, and it can’t be used for the development: ' + p + '. Ask Matt to link the right one on the house’s page, then press Try again.'; },
    notReady: 'Making projects isn’t set up on Matt’s computer yet. Ask Matt.',
    noTemplate: 'Asana doesn’t show the template to this account. Ask Matt.',
    wrongTemplate: 'The template in Asana has a different name than expected. Ask Matt.',
    otherDate: 'The template asks for a date this form doesn’t have. Ask Matt.',
    asanaAway: 'Asana couldn’t be reached. Try again in a few minutes.',
    manyProjects: 'Asana has too many projects to look through. Ask Matt.',
    projectThere: function (n) { return 'Asana already has a project for this address: ' + n + '. Ask Matt to link it to this development, or to rename it if it is for something else. Then press Try again.'; },
    cap: 'Three projects were made today, which is the limit. Try again tomorrow.',
    countBad: 'Today’s count of projects couldn’t be read. Ask Matt.',
    notSaved: 'The workspace couldn’t save this just now. Try again.',
    noRecords: 'The workspace couldn’t read its own records just now. Try again.',
    person: 'Whoever asked for this can’t start developments in this market any more, so it stopped. If it should still go ahead, press Try again.',
    other: 'Another ask for this development isn’t finished. Open it under “Not finished yet”, on Start a development, and finish it or put it away. If it says a project may have been made, ask Matt to clear it.',
    away: 'Matt’s computer isn’t running just now. This will carry on when it is.',
    awayRetry: 'Matt’s computer isn’t running just now. Try again when it is.',
    gaveUp: 'The workspace couldn’t save this after several tries. Ask Matt.',
    wrong: 'Something went wrong on Matt’s computer. Try again, or ask Matt.',
    refusedBy: { 401: 'Asana doesn’t let this account use the template. Ask Matt.', 403: 'Asana doesn’t let this account use the template. Ask Matt.', 404: 'Asana can’t find the template. Ask Matt.', 429: 'Asana is busy. Try again in a few minutes.', other: 'Asana didn’t accept what was sent. Ask Matt.' },
    maybe: 'The Asana project may have been made. Check Asana before trying again.',
    noCheck: 'Asana couldn’t be checked just now. Try again in a few minutes.',
    stillMaking: 'Asana is still making the project. Check again in a few minutes.',
    foundNone: 'No project with this name was found in Asana.',
    foundMany: function (n) { return n + ' projects in Asana have this name. Ask Matt to link the right one to this development, then press Check Asana again.'; },
    foundGone: 'The project is in Asana, but this development was deleted. Ask Matt.',
    otherLinked: 'Someone linked another project meanwhile, so the new one was left alone in Asana. Ask Matt which to keep.'
  };

  /* ---------- what the page draws ----------
     { state, title, lead: [sentence], steps: [{ name, state, word }] | null, next: [sentence], buttons: ['open' | 'retry' | 'check' | 'clear' | 'away'] }
     state: waiting · working · done · refused · stopped · maybe · cleared (by the owner, or put away). Try again, Check and Clear are drawn by the page only for someone who
     may press them; Try again also needs the switch. */
  var STEPS = ['Its page', 'Its folder', 'Its Asana project'];
  var WORD = { done: 'Made', doing: 'Being made', wait: 'Next', later: 'Waits for the construction schedule', stop: 'Not made', not: 'Not made', maybe: 'May have been made' };
  function mayExist(req) { return !!req && req.status === 'failed' && (req.step === 'sending' || req.step === 'making'); }
  function checking(req) { return mayExist(req) && !!req.check_asked_at && !(Date.parse(req.checked_at) > Date.parse(req.check_asked_at)); }
  function clearable(req) { return mayExist(req) && !checking(req) && req.check_found === 0 && Date.parse(req.checked_at) - Date.parse(req.sent_at) >= CLEAR_MS; }
  /* put away: ended by a person before anything reached Asana, or after Asana refused */
  function putAway(req) { return req.status === 'cleared' && req.step !== 'sending' && req.step !== 'making'; }
  var AT = { check: 0, development: 0, folder: 1, ready: 2, sending: 2, making: 2 };
  function steps(req) {
    // tried again, the step goes back to the checks: what an earlier try made (GVC_DEV_ASK.get reads it) is still there, so never "Next" or "Not made"
    var n = Math.max(AT[req.step] || 0, req.ask !== 'new' ? 0 : req.made != null ? req.made : req.dev_project_id ? 1 : 0), halted = req.status === 'failed' || putAway(req), over = req.status === 'done' || (req.status === 'cleared' && !halted), only = req.ask === 'project';
    return STEPS.map(function (name, i) {
      if (only && i < 2) return null;
      var s = i === 2 && !req.start_on && (i > n || over) ? 'later' : over && req.status === 'cleared' && i === 2 ? 'stop' : over || i < n ? 'done' : halted && i > n ? 'not' : i > n || req.status === 'waiting' ? 'wait' : halted ? (mayExist(req) ? 'maybe' : 'stop') : i === 2 && !req.start_on ? 'later' : 'doing';
      return { name: name, state: s, word: WORD[s] };
    }).filter(Boolean);
  }
  function nextSteps(req) {
    var out = [], house = req.kind === 'house' || req.kind === 'two';
    if (req.project_gid) out.push('Add it to ' + (house ? 'Single Family Homes in Asana.' : req.kind ? 'Multi-Unit in Asana.' : 'Single Family Homes or Multi-Unit in Asana, whichever it is.'));
    else out.push('Its Asana project waits. Make it from its page when the schedule is ready.');
    // the house's own task is made on the development's page, which looks for one in Asana first; only New Jersey has a list for them
    if (req.ask === 'new' && req.market === 'NJ' && req.kind === 'house' && !req.listing_id) out.push('Then make the house’s task in TJ New Dev, from the development’s page.');
    if (req.ask === 'new' && req.market === 'NJ' && req.kind === 'two') out.push('Then make each house’s task in TJ New Dev, from the development’s page.');
    return out;
  }
  function stateOf(req, o) {
    o = o || {};
    var now = o.now == null ? Date.now() : +new Date(o.now), name = req.name, out = { state: '', title: name, lead: [], steps: steps(req), next: [], buttons: [] };
    if (req.status === 'waiting') { out.state = 'waiting'; out.lead = [o.away ? SAY.away : !o.behind && now - Math.max(Date.parse(req.asked_at) || 0, o.since || 0) < SOON_MS ? 'This starts in about a minute.' : 'Waiting for another development to finish.', 'You can leave this page.']; return out; }
    if (req.status === 'working') {
      out.state = 'working';
      out.lead = (o.away ? [SAY.away] : /sending|making/.test(req.step || '') && now - Date.parse(req.sent_at) > SLOW_MS ? ['Asana is still making the project. This can take a while.'] : []).concat('You can leave this page.');
      return out;
    }
    if (req.status === 'done') { out.state = 'done'; out.title = name + ' is ready'; out.steps = null; out.lead = req.message ? [req.message] : []; out.next = nextSteps(req); out.buttons = ['open']; return out; }
    if (putAway(req)) { out.state = 'cleared'; out.lead = ['This was put away. ' + (req.step === 'ready' && req.sent_at ? 'Asana refused, so no project was made.' : 'Nothing was sent to Asana.')]; out.buttons = req.dev_project_id ? ['open'] : []; return out; }
    if (req.status === 'cleared') { out.state = 'cleared'; out.lead = ['No Asana project was made. Make it from its page when the schedule is ready.']; out.buttons = ['open']; return out; }
    if (mayExist(req)) {
      out.state = 'maybe';
      out.lead = checking(req) ? [SAY.maybe, o.away ? SAY.away : 'Asana is being checked.'] : req.checked_at ? (req.check_found === 0 ? [req.message || SAY.foundNone, clearable(req) ? (o.owner ? 'You can clear this, then make its project from its page.' : 'Matt can clear this now, so its project can be made.') : 'Check again an hour after it was started. If it is still not there, Matt can clear this.'] : [SAY.maybe, req.message || SAY.noCheck]) : [SAY.maybe].concat(req.message && req.message !== SAY.maybe ? [req.message] : []);
      out.buttons = (checking(req) ? [] : ['check']).concat(clearable(req) && o.owner ? ['clear'] : []);
      return out;
    }
    out.state = req.step === 'ready' && req.sent_at ? 'refused' : 'stopped';
    out.lead = [out.state === 'refused' ? 'Asana refused, so no project was made.' : 'Nothing was sent to Asana.', req.message || SAY.wrong].concat(o.away ? [SAY.awayRetry] : []);
    out.buttons = ['retry'].concat(o.owner || o.mine ? ['away'] : []);
    return out;
  }
  function stillOpen(asks, done) {
    return (asks || []).filter(function (a) {
      if (a.status !== 'failed' || mayExist(a)) return true;
      return !(done || []).some(function (d) {
        if (d.ask !== a.ask || !(Date.parse(d.asked_at) > Date.parse(a.asked_at))) return false;
        return a.ask === 'project' ? d.dev_project_id === a.dev_project_id : d.market === a.market && A().sameStreet(d.address, a.address) && PL().sameTown(d.town, a.town);
      });
    });
  }
  /* ---------- the notices Asana could send ---------- */
  function noticesOf(row, kind, now) {
    var clock = now == null ? Date.now() : +new Date(now), at = row ? Date.parse(row.checked_at) : NaN, d = null;
    if (!row || row.ok !== true || !(Math.abs(clock - at) < NOTICES_MS)) return null;
    try { d = JSON.parse(row.detail)[kind === 'two' ? 'house' : kind]; } catch (e) { return null; }
    if (!d || !(d.n > 0) || !Array.isArray(d.who) || !d.who.length) return null;
    return { n: d.n, who: d.who.filter(function (w) { return Array.isArray(w) && tidy(w[0]) && w[1] > 0; }) };
  }
  function warning(c) {
    var mail = 'Some may come as emails too, depending on each person’s Asana settings.';
    if (!c) return { title: 'This could send a lot of Asana notices', lines: ['How many, and to whom, couldn’t be counted. Asana may tell people about every task in its template.', mail] };
    return { title: 'This could send up to about ' + Math.ceil(c.n / 10) * 10 + ' Asana notices', who: c.who.map(function (w) { return [tidy(w[0]), 'up to ' + w[1]]; }),   // the total goes up to the next ten, never down; each person's own count is as counted
      lines: ['Asana copies its template, and may tell people about each task in it. This is an estimate, counted from the last development made from the same template.', mail] };
  }
  /* what the button will do, said above it */
  function promise(f) { return f.startOn ? ['This makes its page, its Drive folder and its Asana project.', 'You’ll see how many Asana notices that could send before it starts.'] : ['This makes its page and its Drive folder. Its Asana project waits for the construction schedule.']; }

  return { KINDS: KINDS, SWITCH_KIND: SWITCH_KIND, LISTING_COLS: LISTING_COLS, LISTING_CAP: LISTING_CAP, SAY: SAY, CLEAR_MS: CLEAR_MS, tidy: tidy, clean: clean, plain: plain, bare: bare, hasNumber: hasNumber, number: number, offered: offered, defaultKind: defaultKind, marketName: marketName,
    wordOf: wordOf, switchOf: switchOf, problem: problem, startProblem: startProblem, yearFirst: yearFirst, badFolder: badFolder, nameOf: nameOf, rowOf: rowOf, streetsOf: streetsOf, compare: compare, lines: lines, twin: twin, fromLine: fromLine, houses: houses, patterns: patterns, houseSay: houseSay,
    mayExist: mayExist, checking: checking, stillOpen: stillOpen, stateOf: stateOf, promise: promise, NOTICE_KIND: 'start-dev-notices', noticesOf: noticesOf, warning: warning };
});
