/* ============================================================
   THE BUILDING PAGE (workspace/building/?id=<building id>, plan R2 section 2c): what an agent standing in a lobby
   with a buyer needs to answer about the building: its costs, its rules, its keys, and who in it is for sale.
   Read-only. A building is a thing we know, not a field on a listing, so the page does not go away when a listing closes.

     GVC_BUILDING.mount(host, id)   draws the page into host; resolves with what it drew
                                    { found, label, here, before, known, unknown } or rejects when a read fails (the page says so)
     GVC_BUILDING.isId(id)          true when id is shaped like a uuid (a malformed one makes no request at all)

   THE CUT IS THE WHOLE SAFETY OF THIS PAGE. The building's listings are read with the Cheat Sheet's own columns, built with
   buildJobs ({ archived: true }, so closed ones carry their closed date), kept only on the sell side, then cut by
   GVC_SEES inList. Every part of the page uses ONLY the rows left after that cut: the building's rows (GVC_CHEAT.buildingRows),
   Our listings here now (the Cheat Sheet's LIVE rule) and Our past listings. An agent's cut leaves live listings only, so nothing from a closed listing
   reaches an agent. The rows carry a price; it is never drawn. Never on this page: sellers, attorneys, buyers, prices, offers.
   The building's management and staff contacts are building facts and are shown, as the Cheat Sheet shows them to the same people.
   It reads buildings, places and properties and nothing else (scripts/test-seller-readers.js keeps it off the seller table).

   Unknown facts are quiet: the known ones are drawn, and each section's unknown ones are one muted line ("Not known yet: flip tax, pets, and 3 more", at most four named), so a mostly empty building does not read as a broken page. A building with nothing known says so in one line.
   Needs: markets.js, who-sees.js, job-facts.js, cheat-sheet.js, workspace-data.js, skeleton.js, supabase-config.js.
   ============================================================ */
(function (global) {
  'use strict';

  // the Cheat Sheet's columns (workspace/cheat-sheet/index.html): what buildJobs reads of a listing
  var COLS = 'id,slug,label,kind,market,stage,stage_source,core,place_id,dev_project_id,milestones,de,side,asana_gid';
  // the order a buyer asks in: these come first in a section's unknown line, the rest follow in the model's order
  var ASKED = ['flipTax', 'maxFinancing', 'petPolicy', 'subletPolicy', 'storage', 'bikes'];
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var esc = function (s) { return global.GVC_ESC ? global.GVC_ESC(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function isId(id) { return typeof id === 'string' && UUID.test(id); }
  function rest(path) { return global.GVC_PROPS.call('/rest/v1' + path); }
  function unitOf(r) { var c = r.core || {}; return String(c.unit || r.label || r.slug || '').trim(); }
  var byName = function (a, b) { return unitOf(a).localeCompare(unitOf(b), 'en', { numeric: true, sensitivity: 'base' }); };
  // "Pets" reads as "pets" in the muted line; a word that opens with a capital and carries another ("WiFi", "ACRIS") stays as it is
  function lower(s) { return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  function none() {
    return '<div class="card empty" id="bdNone"><b>We don\'t have this building yet.</b><a class="link" href="../cheat-sheet/">Back to the Cheat Sheet</a></div>';
  }

  /* the listings this person may see in that building, cut by who-sees: the only rows the rest of the page may use */
  function listingsOf(S, rows) {
    var W = global.GVC_WS;
    var built = W.buildJobs({ properties: rows, pitches: [], devProjects: [] }, W.today(new Date()), { archived: true });
    var keep = {};
    built.forEach(function (j) { if (j.side === 'list' && S.inList(j)) keep[j.id] = j; });   // sell side only, then the cut
    return rows.filter(function (r) { return keep[r.id]; }).map(function (r) { return { row: r, job: keep[r.id] }; });
  }

  function sectionHtml(sec, i) {
    var known = sec.rows.filter(function (r) { return !r.blank; }), unk = sec.rows.filter(function (r) { return r.blank; });
    var rank = function (r) { var k = ASKED.indexOf(r.name); return k === -1 ? ASKED.length : k; };
    unk = unk.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) { return rank(a.r) - rank(b.r) || a.i - b.i; }).map(function (x) { return x.r; });
    return '<section class="bd-sec' + (sec.title === 'Building costs' ? ' is-costs' : '') + '" data-sec="' + esc(sec.title) + '"><h2>' + esc(sec.title) + '</h2>' +
      (known.length ? '<dl>' + known.map(function (r) { return '<div class="bd-row" data-name="' + esc(r.name) + '"><dt>' + esc(r.label) + '</dt><dd>' + esc(r.text) + '</dd></div>'; }).join('') + '</dl>' : '') +
      (unk.length ? '<p class="bd-unk">Not known yet: ' + esc(unk.map(function (r) { return lower(r.label); }).join(', ')) + '</p>' : '') + '</section>';
  }

  // "Co-op · 1931 · 14 stories · 120 units": the known ones among the four, in that order
  function subLine(secs) {
    var by = {};
    secs.forEach(function (s) { s.rows.forEach(function (r) { if (!r.blank) by[r.name] = String(r.text).trim(); }); });
    var plural = function (v, one, many) { return v + ' ' + (v === '1' ? one : many); };
    return [by.propertyType, by.yearBuilt, by.stories ? plural(by.stories, 'story', 'stories') : '', by.buildingUnits ? plural(by.buildingUnits, 'unit', 'units') : ''].filter(Boolean).join(' \u00b7 ');
  }

  function draw(S, building, cut) {
    var C = global.GVC_CHEAT, W = global.GVC_WS;
    var listings = cut.map(function (x) { return x.row; });
    var secs = C.buildingRows(building, listings);
    var knownN = 0, unkN = 0;
    secs.forEach(function (s) { s.rows.forEach(function (r) { if (r.blank) unkN++; else knownN++; }); });
    var live = cut.filter(function (x) { return C.LIVE.indexOf(x.row.stage) !== -1; }).sort(function (a, b) { return byName(a.row, b.row); });
    var before = S.archived ? cut.filter(function (x) { return C.CLOSED.indexOf(x.row.stage) !== -1 && !global.GVC_PLACES.lostPitch(x.row); }).sort(function (a, b) { return byName(a.row, b.row); }) : [];
    var href = function (r) { return '../job/?listing=' + encodeURIComponent(r.slug); };
    var hereHtml = '<section class="bd-sec bd-now" id="bdHere"><h2>Our listings here now</h2>' +
      (live.length ? '<ul>' + live.map(function (x) {
        return '<li><a class="bd-unit" href="' + esc(href(x.row)) + '"><b>' + esc(unitOf(x.row)) + '</b><small>' + esc(W.stageWord(x.row.stage, x.row.kind)) + '</small></a>' +
          '<a class="bd-cs" href="../cheat-sheet/?listing=' + encodeURIComponent(x.row.slug) + '">Cheat Sheet</a></li>';
      }).join('') + '</ul>' : '<p class="bd-unk">Nothing for sale here right now.</p>') + '</section>';
    var beforeHtml = before.length ? '<section class="bd-sec bd-before" id="bdBefore"><h2>Our past listings</h2><ul>' + before.map(function (x) {
        var yr = x.job.closedOn ? String(x.job.closedOn).slice(0, 4) : '';
        return '<li><a href="' + esc(href(x.row)) + '">' + esc(unitOf(x.row)) + '</a>' + (yr ? '<span>' + esc(yr) + '</span>' : '') + '</li>';
      }).join('') + '</ul></section>' : '';
    var sub = subLine(secs);
    var html = '<div class="bd" id="bdMain"><header class="bd-head">' + (S.pageAllowed('cheat') ? '<a class="bd-back" id="bdBack" href="../cheat-sheet/"><i class="ph ph-caret-left" aria-hidden="true"></i>Cheat Sheet</a>' : '') + '<h1>' + esc(building.label || building.key || 'Building') + '</h1>' + (sub ? '<p class="bd-sub" id="bdSub">' + esc(sub) + '</p>' : '') + '</header>' +
      (knownN ? secs.map(sectionHtml).join('') + hereHtml + beforeHtml + (S.can('editFacts') ? '<p class="bd-edit" id="bdEdit">To change a fact, open a listing above and change it on that listing\'s page.</p>' : '')
        : hereHtml + '<p class="bd-empty" id="bdNoFacts">' + (S.can('editFacts') ? 'Nothing on file yet. Open one of its listings and add what you learn: flip tax, financing, pets.' : 'Nothing on file for this building yet. If you learn something, tell your ops manager.') + '</p>' + beforeHtml) + '</div>';
    return { html: html, known: knownN, unknown: unkN, here: live.length, before: before.length };
  }

  function mount(host, id) {
    if (!isId(id)) { host.innerHTML = none(); return Promise.resolve({ found: false }); }   // checked before any request
    if (global.GVC_SKEL) global.GVC_SKEL.show(host, 'card', 3);
    return global.GVC_PROPS.whoAmI().then(function (me) {
      var S = global.GVC_SEES.of(me);
      if (!S.pageAllowed('building')) return { found: false };   // the shell shows its own line for a page that isn't theirs
      return rest('/buildings?id=eq.' + encodeURIComponent(id) + '&select=id,key,label,facts,version').then(function (bs) {
        var b = bs && bs[0];
        if (!b) { host.removeAttribute('aria-busy'); host.innerHTML = none(); return { found: false }; }
        return rest('/places?building_id=eq.' + encodeURIComponent(id) + '&select=id').then(function (pl) {
          var ids = (pl || []).map(function (p) { return p.id; }), chunks = [];
          for (var i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
          return Promise.all(chunks.map(function (c) { return rest('/properties?place_id=in.(' + c.map(encodeURIComponent).join(',') + ')&select=' + COLS); }));
        }).then(function (parts) {
          var rows = [].concat.apply([], parts.map(function (p) { return p || []; }));
          var out = draw(S, b, listingsOf(S, rows));
          host.removeAttribute('aria-busy'); host.innerHTML = out.html;
          if (global.GVC_WORDS) global.GVC_WORDS.tidy(host);
          return { found: true, label: b.label || b.key, here: out.here, before: out.before, known: out.known, unknown: out.unknown };
        });
      });
    });
  }

  global.GVC_BUILDING = { mount: mount, isId: isId, COLS: COLS };
})(typeof window !== 'undefined' ? window : globalThis);
