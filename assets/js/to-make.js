/* ============================================================
   TO MAKE — marketing's opening list (rework design, section 5).

   For each open listing, two answers: which piece to make next, and whether
   its facts can go on it. Pure: no page, no read, no save. The Overview draws
   it for the people GVC_SEES gives marketingHome.

     GVC_TOMAKE.items(row, job, docs, today) → [{ kind, text, next }]
        kind: folder · missing · ticked · stale · making · post
        next: true on the one thing to do next (never a folder line, never one being made)
     GVC_TOMAKE.facts(row, job, today, missed?) → { state, text, gone } or null (a deal under contract)
        state: check · missing · unconfirmed · safe. gone: the sentence for an Active home Elliman's latest read didn't show ('' for the rest),
        which also opens text. Such a home is never safe: its facts match a page that may be gone. This is the one place that says so, for the
        Overview's card and marketing's Sunday email. Errors flags the same home after three days (M44)
     GVC_TOMAKE.missed(elliman) → { a de_listings id: the day it was last shown } for the ones the latest read didn't show
        elliman: de_listings rows (de_listing_id, last_seen), or null when they couldn't be read: then nothing is said of any home
     GVC_TOMAKE.LAST_SHOWN     the read the page makes for it
     GVC_TOMAKE.day(date, today) → "Dec 20", with its year when that isn't today's
     GVC_TOMAKE.lists({ jobs, rows, documents, today, elliman? }) → { make, none, readOn }
        make / none: [{ job, items, facts }] in the order they are shown; readOn: the newest folder read among them

   job is a built job (GVC_WS.buildJobs), row its database row, docs its pieces' records.
   A file or a record made here is the proof; Asana's tick alone is said as such.
   In a fresh folder (D166) a record made or a step ticked before it began is the old listing's, and doesn't count.
   A folder nobody could read never makes a piece "missing", and a fact that was
   never checked is never called safe.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_TOMAKE = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';
  var node = typeof module === 'object' && module.exports && typeof require === 'function';
  var KIT = node ? require('./kit-track.js') : global.GVC_KIT;
  var F = node ? require('./job-facts.js') : global.GVC_FACTS;
  var SJ = node ? require('./sheet-job.js') : global.GVC_SHEETJOB;
  var W = node ? require('./workspace-data.js') : global.GVC_WS;
  var ST = node ? require('./piece-stale.js') : global.GVC_STALE;
  var R = node ? require('./drive-rules.js') : global.GVC_DRIVE_RULES;
  if (!KIT || !F || !SJ || !W || !ST || !R) return undefined;   // a script that didn't arrive: no card, and the page is as it was

  var MAKING = ['Prep', 'Live'], DEAL = ['Accepted offer', 'In contract'];
  var PHOTOS_ENOUGH = 3, POST_DAYS = 30;
  var PRINTS = /\.(pdf|png|jpe?g|webp|tiff?|gif)$/i, PLAN = /\.(pdf|png|jpe?g|webp|tiff?|gif|svg)$/i;
  var TOOL_OF = { showsheet: 'showsheet', postcard: 'postcard-listed' };   // a needed piece → the tool that makes it

  function empty(v) { return v === null || v === undefined || v === ''; }
  function making(job) { return MAKING.indexOf(job.stage) !== -1; }
  function hasStage(job) { return making(job) || DEAL.indexOf(job.stage) !== -1; }

  /* ---------- what to make ---------- */

  function current(row, key) {
    var pieces = (row.scan && row.scan.pieces) || {};
    return KIT.realFiles(pieces[key], key).filter(function (f) { return !f.archived; });
  }
  function madeHere(row, docs, tool) { return (docs || []).some(function (d) { return d.tool === tool && (ST.added(d, row) || (!!d.built_from && ST.counts(d, row))); }); }
  function stepsOf(row) {
    return ((row.asana && row.asana.checklist) || []).reduce(function (out, b) { return out.concat(b.steps || []); }, []);
  }

  /* does Asana still ask for it? A tick from before the listing's fresh folder is the old listing's */
  function asks(row, re) { var fresh = R.freshOf(row); return stepsOf(row).some(function (s) { return re.test(s.name || '') && (!s.done || KIT.tickedBefore(s, fresh)); }); }

  /* why the folder can't answer, or '' when it can */
  function folderLine(row) {
    if (row.folder_state === 'unlinked') return 'No Drive folder linked, so its pieces can\'t be checked';
    if (row.folder_state === 'broken') return 'Its Drive folder moved, so its pieces can\'t be checked';
    return row.scan && row.scan.scannedAt ? '' : 'Its folder hasn\'t been read yet';
  }

  function photosLine(row, track) {
    var c = ((((row.scan || {}).health || {}).counts) || {}).photos;
    if (!c || empty(c.usable)) return track.photos.file ? '' : 'Photos';
    if (c.usable >= PHOTOS_ENOUGH) return '';
    // photos already picked for its pieces are photos, whatever their folder is called ("Virtual Staging - Edits" isn't in the count)
    if ((row.photo_order || []).filter(function (p) { return !/raw/i.test(String(p).split('/').slice(0, -1).join('/')); }).length >= PHOTOS_ENOUGH) return '';
    if (c.usable > 0) return 'Photos (only ' + c.usable + ' edited)';
    return c.raw > 0 ? 'Photos (' + c.raw + ' raw, none edited)' : 'Photos (none in the Photos folder)';
  }

  function staleText(s) {
    var w = s.words || [], more = w.length - 3;
    return s.label + ' (out of date' + (w.length ? ': ' + w.slice(0, 3).join(', ') + (more > 0 ? ' and ' + more + ' more' : '') : '') + ')';
  }

  /* the pieces every listing in Prep or Active needs, as { key, kind, text } for each one not there */
  function gaps(row, docs) {
    var out = [], track = {}, fresh = R.freshOf(row);
    KIT.track({ kind: row.kind, market: row.market, pieces: (row.scan || {}).pieces, checklist: (row.asana || {}).checklist, match: row.match, fresh: fresh })
      .rows.forEach(function (r) { track[r.key] = r; });
    var gap = function (key, label) {
      var step = track[key].step, ticked = !!(step && step.done) && !KIT.tickedBefore(step, fresh);
      out.push({ key: key, kind: ticked ? 'ticked' : 'missing', text: label + (ticked ? ' (ticked in Asana, no file in the folder)' : '') });
    };
    var photos = photosLine(row, track);
    if (photos) out.push({ key: 'photos', kind: 'missing', text: photos });
    if (!current(row, 'floorplan').some(function (f) { return PLAN.test(f.name); })) gap('floorplan', 'Floorplan');
    if (!madeHere(row, docs, 'showsheet') && !current(row, 'showsheet').some(function (f) { return PRINTS.test(f.name); })) gap('showsheet', 'Showsheet');
    // only while Asana asks for it, and only a sale on the market; a Just Sold card is not a Just Listed one
    var asked = asks(row, /just listed postcard/i);
    if (row.kind !== 'rental' && row.stage === 'Live' && asked && !madeHere(row, docs, 'postcard-listed') &&
        !current(row, 'postcard').some(function (f) { return PRINTS.test(f.name) && !/sold/i.test(f.name); })) out.push({ key: 'postcard', kind: 'missing', text: 'Just Listed postcard' });
    return out;
  }

  function dayBefore(today, n) {
    var d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n);   // a day is a day: no clock comes into it
    return d.toISOString().slice(0, 10);
  }
  function dateOf(row, key) {
    var m = (row.milestones || {})[key], on = typeof m === 'string' ? m : m && m.on;
    return on ? String(on).slice(0, 10) : '';
  }
  function WD() { return typeof module === 'object' && module.exports && typeof require === 'function' ? require('./words.js') : window.GVC_WORDS; }   // writes every date
  function dayWords(d, today) { return WD().date(d, { year: String(d).slice(0, 4) !== String(today).slice(0, 4) }); }

  function items(row, job, docs, today) {
    var out = [];
    if (job.stage === 'In contract') {
      var on = dateOf(row, 'contractOn');
      var open = asks(row, /discuss contract signed post/i);
      if (open && on && on <= today && on >= dayBefore(today, POST_DAYS)) out.push({ kind: 'post', text: 'Contract signed post (signed ' + dayWords(on, today) + ')' });
    } else if (making(job)) {
      var folder = folderLine(row), asked = {};
      if (folder) out.push({ kind: 'folder', text: folder });
      else out = gaps(row, docs);
      (job.stalePieces || []).forEach(function (s) { out.push({ tool: s.tool, kind: 'stale', text: staleText(s) }); });
      // a piece being made is said once, where its line already stood
      (job.requests || []).forEach(function (q) {
        if (asked[q.tool]) return;
        asked[q.tool] = true;
        var line = { tool: q.tool, kind: 'making', text: (W.STALE_LABEL[q.tool] || q.tool) + ', being made' }, at = -1;
        out.forEach(function (x, i) { if (at === -1 && (x.tool === q.tool || TOOL_OF[x.key] === q.tool)) at = i; });
        if (at === -1) out.push(line); else out[at] = line;
        out = out.filter(function (x, i) { return x === line || !(x.tool === q.tool || TOOL_OF[x.key] === q.tool); });
      });
    }
    var first = out.filter(function (x) { return x.kind !== 'making' && x.kind !== 'folder'; })[0];
    return out.map(function (x) { return { kind: x.kind, text: x.text, next: x === first }; });
  }

  /* ---------- whether the facts can be used ---------- */

  var WORD = { price: 'price', rent: 'rent', beds: 'beds', baths: 'baths', halfBaths: 'half baths', yearBuilt: 'year built', sqft: 'sq ft', lotSize: 'lot size',
    propertyType: 'property type', maintenance: 'maintenance', taxesMonthly: 'taxes', neighborhood: 'neighborhood', city: 'city', parking: 'parking',
    maxFinancing: 'max financing', flipTax: 'flip tax', assessments: 'assessments', headline: 'headline', interiorFeatures: 'features', buildingFeatures: 'building features' };

  /* What Elliman says now, or null. The facts keep the last value Elliman ever gave, so one it has since dropped would still look like
     its word: the feed's facts are read from the last sync itself (row.de), and the public page's count only if that page still gives them.
     A 0 that only means blank is no value */
  var FEED = ['price', 'beds', 'baths', 'halfBaths', 'sqft'];
  function ellimanOf(row, name) {
    var de = row.de || {}, v;
    if (name === 'rent') v = de.price;
    else if (FEED.indexOf(name) !== -1) v = de[name];
    else {
      v = ((((row.core || {}).facts || {})[name] || {}).bySource || {}).DE;
      if (!de.pageFactsAt || (de.pageFactsHas && de.pageFactsHas.indexOf(name) === -1)) return null;
    }
    return empty(v) || F.deBlank(name, v, de.baths) ? null : v;
  }

  /* A listing in Elliman's feed has its page read again every week (helper/de/page-facts.js). One not read for longer has dropped out of
     the feed, so what is kept here may be old */
  var READ_DAYS = 10;

  /* the homes Elliman's latest read didn't show. Days are New York's: a home missed by a second read the same day waits for the next day's */
  var LAST_SHOWN = '/de_listings?select=de_listing_id,last_seen&property_id=not.is.null&order=last_seen.desc';   // newest first: a cut list loses the oldest, never the latest read
  function nyDay(at) {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at)).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }
  function missed(elliman) {
    var at = {}, days = {}, latest = 0, out = {};
    (elliman || []).forEach(function (d) { var t = Date.parse(d.last_seen); if (!isNaN(t)) { at[d.de_listing_id] = t; if (t > latest) latest = t; } });
    Object.keys(at).forEach(function (id) {
      var d = days[at[id]] || (days[at[id]] = nyDay(at[id]));
      if (d < (days[latest] || (days[latest] = nyDay(latest)))) out[id] = d;
    });
    return out;
  }

  function facts(row, job, today, off) {
    if (!making(job)) return null;
    var core = row.core || {}, rental = row.kind === 'rental', kind = F.homeKind(row, row.market), printed = SJ.FIELDS(row);
    var costs = rental ? [] : F.costsFor(row.market, row.core && row.core.propertyType), costWord = {};
    costs.forEach(function (c) { costWord[c.name] = c.label === 'HOA' ? 'HOA' : WORD[c.name] || c.label.toLowerCase(); });
    var word = function (n) { return costWord[n] || WORD[n] || n; };
    var value = function (n) { return F.shownValue(core, row, n); };
    var price = rental ? 'rent' : 'price', agents = (core.agentIds || []).length, suggested = (core.suggestedAgentIds || []).length;
    var parts = [], state = 'safe';
    var say = function (s, text) { parts.push(text); if (state === 'safe') state = s; };
    var last = job.stage === 'Live' && row.de_listing_id && (off || {})[row.de_listing_id];
    var gone = last ? 'Last on Elliman\'s site ' + dayWords(last, today) + ', so check it\'s still for ' + (rental ? 'rent' : 'sale') : '';
    if (gone) say('check', gone);

    /* check: somebody disagrees */
    var check = [], flag = function (n) { if (check.indexOf(n) === -1) check.push(n); };
    (job.match || []).forEach(function (m) {
      var v = m.values || {};
      if (m.code === 'M3') flag(price);
      else if (m.code === 'M4') Object.keys(v).forEach(function (n) { if (n !== 'sqft' || printed.indexOf(n) !== -1) flag(n); });
      else if (m.code === 'M17' && (v.field === 'propertyType' || printed.indexOf(v.field) !== -1)) flag(v.field);
      else if (m.code === 'M31') flag('propertyType');
      else if (m.code === 'M11' || m.code === 'M16') flag('agents');
    });
    var rent = rental ? value('rent') : null, asked = ellimanOf(row, 'rent');
    if (!empty(rent) && !empty(asked) && !F.factSame(rent, asked)) flag('rent');
    if (!agents && suggested) flag('agents');
    if (check.length) say('check', 'Check the ' + check.map(function (n) { return n === 'agents' ? n : word(n); }).join(', '));

    /* missing: nothing to print */
    var need = ['beds', 'baths'];
    if (!rental) need.unshift('price');
    var none = function (n) { return empty(value(n)) || (n !== 'beds' && Number(value(n)) === 0); };   // a studio has 0 beds; a $0 price or cost is a blank
    var missing = need.filter(none).map(word);
    if (!rental && !kind) missing.push(word('propertyType'));
    // a house may have no HOA or common charges at all
    else costs.forEach(function (c) { if (!(kind === 'house' && c.name === 'commonCharges') && none(c.name)) missing.push(word(c.name)); });
    if (!agents && !suggested) missing.push('an agent');
    if (rental && (empty(rent) || Number(rent) === 0) && check.indexOf('rent') === -1) say('missing', 'Rent not typed in');
    missing = missing.filter(function (w) { return !check.some(function (n) { return word(n) === w || (n === 'agents' && w === 'an agent'); }); });
    if (missing.length) say('missing', 'Missing ' + missing.join(', '));

    /* not confirmed: nobody could check it. Only the first reason is said */
    if (!row.de_listing_id) say('unconfirmed', 'No Elliman listing linked: check the facts before printing');
    // never synced, never read, or relinked since: what is here is another listing's
    else if (!row.match || !(row.de || {}).pageFactsAt || !F.isListingUrl((row.de || {}).listingUrl, row.de_listing_id)) say('unconfirmed', 'Not checked yet');
    else if (String(row.de.pageFactsAt).slice(0, 10) < dayBefore(today, READ_DAYS)) say('unconfirmed', 'Not read from Elliman since ' + dayWords(row.de.pageFactsAt, today));
    else {
      var confirm = [price, 'beds', 'baths', 'halfBaths'].concat(costs.map(function (c) { return c.name; }),
        ['yearBuilt', 'sqft', 'lotSize'].filter(function (n) { return printed.indexOf(n) !== -1; }));
      var unsure = confirm.filter(function (n) {
        var v = value(n), de = ellimanOf(row, n);
        if (check.indexOf(n) !== -1) return false;
        if (n === 'halfBaths' && !Number(v)) return Number(de) > 0;   // none here is right unless Elliman has one
        if (empty(v) || missing.indexOf(word(n)) !== -1) return false;
        return empty(de) || !F.factSame(v, de);
      });
      if (unsure.length) say('unconfirmed', 'Not confirmed by Elliman: ' + unsure.map(word).join(', '));
    }

    return { state: state, text: state === 'safe' ? 'Facts match Elliman' : parts.join(' · ') + (parts.length === 1 && missing.length === 1 && missing[0] === 'an agent' ? '. Its facts match Elliman' : ''), gone: gone };
  }

  /* ---------- the two lists ---------- */

  var RANK = { Live: 0, Prep: 1, 'Accepted offer': 2, 'In contract': 3 };
  function sorted(rows) {
    var key = { Live: 'listedOn', Prep: 'estListingOn', 'Accepted offer': 'contractOn', 'In contract': 'contractOn' };
    return rows.sort(function (a, b) {
      var s = a.job.stage;
      if (s !== b.job.stage) return RANK[s] - RANK[b.job.stage];
      var x = dateOf(a.row, key[s]), y = dateOf(b.row, key[s]);
      if (x !== y) return !x ? 1 : !y ? -1 : (x < y ? -1 : 1) * (s === 'Prep' ? 1 : -1);   // Prep: the soonest first; the rest: the newest
      return String(a.job.name).localeCompare(String(b.job.name));
    });
  }

  function lists(o) {
    var byId = {}, docs = {}, all = [], readOn = '', off = missed(o.elliman);
    (o.rows || []).forEach(function (r) { byId[r.id] = r; });
    (o.documents || []).forEach(function (d) { if (d.property_id) (docs[d.property_id] = docs[d.property_id] || []).push(d); });
    (o.jobs || []).forEach(function (j) {
      var row = byId[j.id];
      if (!row || (j.type !== 'listing' && j.type !== 'rental') || !hasStage(j)) return;
      var at = String((row.scan || {}).scannedAt || '');
      if (at > readOn) readOn = at;
      all.push({ job: j, row: row, items: items(row, j, docs[j.id], o.today), facts: facts(row, j, o.today, off) });
    });
    sorted(all);
    var out = function (x) { return { job: x.job, items: x.items, facts: x.facts }; };
    return { make: all.filter(function (x) { return x.items.length; }).map(out), none: all.filter(function (x) { return !x.items.length; }).map(out), readOn: readOn || null };
  }

  return { items: items, facts: facts, missed: missed, LAST_SHOWN: LAST_SHOWN, day: dayWords, lists: lists };
});
