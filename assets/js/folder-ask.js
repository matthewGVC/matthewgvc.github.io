/* ============================================================
   FOLDER ASK: the browser side of asking Matt's desktop to make a property's Drive folder, shared by the job
   page's Make its folder and the Add a property/building page (stage 9; the Errors page's Make it does the same
   by itself). Words match the Errors page's M35 line.

     GVC_FOLDER_ASK.send(row)        → Promise<{ req, joined }>: queues the folder_requests row (GVC_FOLDER_REQUEST.rowOf);
                                       a 409 means one is already open for the place, so it is found and shown (joined: true)
                                       A fresh folder's 409 (o.fresh) shows the open request only when it is a fresh folder for
                                       this same listing; any other says ANOTHER (a sale and its rental share an address)
                                       an answer lost on the way is looked for first; not found, the error says it may have been sent
     GVC_FOLDER_ASK.fresh(row, existing) → what a page says before a listing already here gets a fresh year folder (D166):
                                       null when it may not have one (only a sell-side listing in Prep, no development's house),
                                       { stop } when its linked folder isn't one home's by the standard, else { confirm, folder }:
                                       the paragraphs, and the folder "this one" is (null when none is meant or it is named in them).
                                       existing: the folder Make its folder stopped at, for a listing with none linked
     GVC_FOLDER_ASK.find(o)          → Promise<request | null>, the newest for { propertyId } or { market, address, unit, town }; the town counts
                                       only where GVC_MARKETS.townMatters says so, and a missing one matches
     GVC_FOLDER_ASK.backMarkets()    → Promise<markets[]>: where Bring it back is switched on just now (stage-moves.js names each market's row)
     GVC_FOLDER_ASK.get(id)          → Promise<request | null>
     GVC_FOLDER_ASK.startSwitch()    → Promise<markets[]>: the markets Start a listing is on for, from the sync_state row
                                       'start-listing' (one small read, made by the page only for someone who may ask; [] when it is missing, stale, off or unreadable).
                                       .pitch on the answer: the ones of them where a pitch can be added too ('start-pitch', the same read).
                                       send() carries startListing and pointPerson to the row only when the page passes them,
                                       which it does only for a market this names
                                       .unsure on the answer: the read failed, so nobody knows (unsure() is that answer, for a page that stops waiting)
     GVC_FOLDER_ASK.unfinished(markets) → Promise<request[]>: listings and pitches asked for there in the last two days and not there yet
     GVC_FOLDER_ASK.open(req)        → true while waiting or working
     GVC_FOLDER_ASK.stateWord(req)   → "Waiting to be made" · "Making the folder" · "Made" · "Not made"
     GVC_FOLDER_ASK.freshState(req, earlier) → a fresh request's state line, [said first, the rest]; null for any other request and
                                       for one that failed. earlier: does the page draw an Earlier files button
     GVC_FOLDER_ASK.result(req)      → the request's result, or {} while a listing ask is still going and holds only its half-made one (`partial`)
     GVC_FOLDER_ASK.notes(req)       → the sentences under a finished request (its message, "The Drive link isn't ready yet.",
                                       "Asana's folder step is still open: tick it when you like.")
   Needs property-library.js (GVC_PROPS) and folder-request.js. A table that isn't there yet (migration 0033) reads as no request.
   ============================================================ */
(function (global) {
  'use strict';
  var FR = function () { return global.GVC_FOLDER_REQUEST; }, P = function () { return global.GVC_PROPS; };
  var NO_LINK = 'The Drive link isn\'t ready yet.';

  var LOST = 'No answer came back, so it may have been sent. ';

  function fresh(row, existing) {
    var R = global.GVC_DRIVE_RULES, rental = row.kind === 'rental', word = rental ? 'rental' : 'sale', c = row.core || row;
    var folder = row.folder_state === 'linked' && row.drive_folder ? row.drive_folder : existing;
    if (!folder || row.stage !== 'Prep' || row.side === 'buy' || row.dev_project_id || !row.market) return null;
    var fit = FR().fits({ market: row.market, type: rental ? 'rental' : 'resale', unit: P().unitOf({ address: c.address, unit: c.unit }).unit }, folder);
    if (fit === 'no') return { stop: 'The folder this listing is linked to isn\'t where the standard keeps a ' + word + ': ' + folder + '. Ask Matt.' };
    var name = R.freshName(row.kind, FR().nyYear()), base = R.freshBase(folder);
    if (folder === existing) return { folder: null, confirm: ['This makes a new ' + name + ' folder inside ' + base + ' and links the listing to it.', 'Files already there stay where they are.', 'The new folder starts empty.'] };
    return { folder: fit === 'other' ? null : base, confirm: ['This makes a new, empty ' + name + ' folder ' + (fit === 'other' ? 'in this home\'s ' + word + ' folder' : 'inside this one') + ' and points the listing at it.',
      'Nothing is moved or deleted.', 'Photos and pieces already made will leave this page. Open them with Earlier files.'] };
  }
  function freshState(req, earlier) {
    if (!req || req.fresh_folder !== true || req.status === 'failed') return null;
    return open(req) ? ['Making a fresh folder.', 'You can leave this page; it carries on.']
      : ['Fresh folder made.', 'It starts empty: copy the new photos in, then make the pieces again.' + (earlier ? ' The old files are under Earlier files.' : '')];
  }
  function open(req) { return !!req && (req.status === 'waiting' || req.status === 'working'); }
  function stateWord(req) { return req ? FR().STATES[req.status] || '' : ''; }
  /* what a request's result says: the half-made kept by a listing ask while it is still going (`partial`) is nothing to the page until it is done */
  function result(req) {
    var res = (req && req.result) || {};
    return res.partial && req.status !== 'done' ? {} : res;
  }
  function notes(req) {
    if (!req) return [];
    var res = result(req);
    if (req.status === 'failed') return [req.message || 'The folder wasn\'t made.'];
    if (req.status !== 'done') return [];
    return [req.message, res.url ? '' : NO_LINK].filter(Boolean);
  }
  /* one nobody began in time reads as not made from then on, also while Matt's computer is still off (the desktop app marks the row when it is back) */
  function asNow(r) { return r && FR().lapsed(r) ? Object.assign({}, r, { status: 'failed', message: FR().lapsedSay(r, true), lapsed: true }) : r || null; }
  function get(id) {
    return P().call('/rest/v1/folder_requests?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1').then(function (r) { return asNow(r && r[0]); }, function () { return null; });
  }
  function find(o) {
    if (o.propertyId) {
      return P().call('/rest/v1/folder_requests?property_id=eq.' + encodeURIComponent(o.propertyId) + '&select=*&order=asked_at.desc&limit=1')
        .then(function (r) { return asNow(r && r[0]); }, function () { return null; });
    }
    var tidy = FR().tidy, a = tidy(o.address).toLowerCase(), u = tidy(o.unit).toLowerCase();
    return P().call('/rest/v1/folder_requests?market=eq.' + encodeURIComponent(o.market) + '&select=*&order=asked_at.desc&limit=40').then(function (r) {
      return asNow((r || []).filter(function (x) { return tidy(x.address).toLowerCase() === a && tidy(x.unit).toLowerCase() === u && (!global.GVC_MARKETS.townMatters(o.market) || global.GVC_PLACES.sameTown(x.town, o.town)); })[0]);
    }, function () { return null; });
  }
  function startSwitch() {
    return P().call('/rest/v1/sync_state?kind=in.(' + FR().START_KIND + ',' + FR().PITCH_KIND + ')&select=kind,checked_at,ok,detail')
      .then(function (r) {
        var of = function (k) { return (r || []).filter(function (x) { return x.kind === k; })[0]; }, row = of(FR().START_KIND), on = FR().startMarkets(row);
        on.pitch = FR().startMarkets(of(FR().PITCH_KIND)).filter(function (c) { return on.indexOf(c) !== -1; });
        on.paused = on.length || !row ? [] : FR().startMarkets(row, row.checked_at);   // switched on there, but the desktop app has gone quiet
        return on;
      }, function () { return unsure(); });
  }
  function unsure() { var none = []; none.unsure = true; return none; }   // the switch could not be read: the page says so, and never just leaves the choice out
  /* the listings and pitches asked for in these markets in the last two days that are not there yet, newest first: waiting, being made, or failed with
     nothing asked for that home since; never one refused because the home is here already. One still waiting stays however old it is. → Promise<requests[]>, [] when it can't be read */
  var ASKED_MS = 2 * 24 * 60 * 60 * 1000;
  var HERE = /already (?:exists|a pitch)/;   // the desktop app's own words (asana-write.js)
  function homeKey(r) { return [r.market, r.type, FR().tidy(r.address), FR().tidy(r.unit), FR().tidy(r.town)].join('|').toLowerCase(); }
  function missing(r) { return open(r) || (r.status === 'failed' && (r.step === 'sending' || !HERE.test(r.message || ''))); }
  function unfinished(markets) {
    var since = Date.now() - ASKED_MS, seen = {};
    if (!markets.length) return Promise.resolve([]);
    return P().call('/rest/v1/folder_requests?start_listing=is.true&market=in.(' + markets.join(',') + ')&or=(asked_at.gte.' + new Date(since).toISOString() + ',finished_at.gte.' + new Date(since).toISOString() + ',status.in.(waiting,working))&select=*&order=asked_at.desc&limit=30').then(function (rows) {
      return (rows || []).map(asNow).filter(function (r) {
        var k = homeKey(r), first = !seen[k];
        seen[k] = true;
        return first && r.start_listing === true && markets.indexOf(r.market) !== -1 && (open(r) || r.lapsed === true || Math.max(Date.parse(r.asked_at) || 0, Date.parse(r.finished_at) || 0) >= since) && missing(r);
      });
    }, function () { return []; });
  }
  function backMarkets() {
    var SM = global.GVC_STAGE_MOVES, codes = global.GVC_MARKETS.CODES.filter(function (c) { return SM.switchKind(c); });
    return P().call('/rest/v1/sync_state?kind=in.(' + codes.map(SM.switchKind).join(',') + ')&select=kind,checked_at,ok,detail').then(function (rows) {
      return codes.filter(function (c) {
        return (rows || []).some(function (r) {
          return r.kind === SM.switchKind(c) && r.ok === true && SM.isOn(r.detail, 'back-prep') && Math.abs(Date.now() - Date.parse(r.checked_at)) < FR().START_FRESH_MS;
        });
      });
    }, function () { return []; });
  }
  function send(o) {
    var row = FR().rowOf(o);
    if (global.crypto && global.crypto.randomUUID) row.id = global.crypto.randomUUID();   // its number, made here
    var post = { method: 'POST', prefer: 'return=representation', body: JSON.stringify(row) };
    return P().call('/rest/v1/folder_requests', post).then(function (r) {
      var made = r && r[0];
      return made ? { req: made, joined: false } : find({ propertyId: row.property_id, market: row.market, address: row.address, unit: row.unit, town: row.town }).then(function (q) { return { req: q, joined: false }; });
    }, function (e) {
      // one open ask per place: show where that one stands
      if (e && e.status === 409 && row.fresh_folder) {
        return find({ propertyId: row.property_id }).then(function (q) {
          if (q && q.lapsed) throw new Error(FR().STILL_OFF);
          if (open(q) && q.fresh_folder === true) return { req: q, joined: true };
          if (open(q)) throw new Error(FR().ANOTHER);
          return find({ market: row.market, address: row.address, unit: row.unit, town: row.town }).then(function (x) { throw new Error(x && x.lapsed ? FR().STILL_OFF : FR().ANOTHER); });   // the home's other listing's
        });
      }
      var home = { market: row.market, address: row.address, unit: row.unit, town: row.town };
      if (e && e.status === 409) return find(Object.assign({ propertyId: row.property_id }, home)).then(function (q) {
        if (!row.property_id || open(q) || (q && q.lapsed)) return q;
        // nothing open for this listing: the open ask is the home's other listing's (a sale and its rental share an address)
        return find(home).then(function (x) { if (open(x)) throw new Error(FR().ANOTHER); return x && x.lapsed ? x : null; });
      }).then(function (q) {
        // the one open ask is for the same street and unit in another town
        if (!q) throw new Error('The same address was just asked for in another town. Try again in a few minutes.');
        if (q.lapsed) throw new Error(FR().STILL_OFF);
        return { req: q, joined: true };
      });
      if (e && e.status === 401) throw new Error('Your sign-in has ended. Reload the page, sign in, and try again.');
      if (e && (e.status === 403 || /row-level security|permission/i.test(e.message || ''))) throw new Error('Only the owner, admins and ops managers can make a folder.');
      if (!post.sent || (e && e.status && e.status < 500)) throw e;   // refused, or stopped before it was sent: its own words
      // the answer was lost, and the ask may be there all the same: looked for by its own number before anything is said, so nobody asks twice
      return (row.id ? get(row.id) : Promise.resolve(null)).then(function (q) {
        if (q) return { req: q, joined: false };
        throw new Error(LOST + (row.start_listing ? 'Load the page again to see.' : 'Wait a few minutes, then look for the folder in Drive.'));
      });
    });
  }
  global.GVC_FOLDER_ASK = { send: send, fresh: fresh, freshState: freshState, find: find, get: get, startSwitch: startSwitch, unsure: unsure, unfinished: unfinished, missing: missing, homeKey: homeKey, backMarkets: backMarkets, open: open, stateWord: stateWord, result: result, notes: notes, NO_LINK: NO_LINK };
})(window);
