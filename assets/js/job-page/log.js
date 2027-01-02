/* ============================================================
   JOB PAGE: the Change log card (spec §2.5, S19).

     GVC_JP.log.html(ctx)       → the card's HTML
     GVC_JP.log.wire(host, ctx) → the note box
       ctx.changes  the job's change rows, newest first
       ctx.me       { name, role } (any team member may add a note; the shared sign-in reads only)
       ctx.slim     an agent or the shared sign-in (stage 8): the card is "Notes", the notes alone, no change history

     GVC_JP.log.plain(text, names) → a stored line in plain words: places by name ({ slug: name }), Errors checks by theirs, no ids
     GVC_JP.log.by(change)         → who did it: a person's name, "Asana", "Elliman" or "the workspace"

   Each line is worded by GVC_WS.changeTitle (shared with the overview),
   with its note, who did it and "Only a typo". The "What changed, who
   asked" box saves a change row with no field through save_job. Entries
   are never edited or deleted.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var draft = null;   // { text, asked, msg } kept across a reload

  /* a slug as a place's name when nobody here knows it: "100-example-st-4a" → "100 Example St 4A" */
  function placeOf(slug) {
    return slug.split('-').map(function (w) { return /^(\d+[a-z]|[a-z])$/.test(w) ? w.toUpperCase() : /^(nyc|nj|fl|ny|e|w|n|s|ne|nw|se|sw)$/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
  }
  function plain(text, names) {
    var WORDS = global.GVC_WORDS, code = function (m, c) { var w = WORDS ? WORDS.check(c) : c; return w === c ? '' : w; };
    return String(text == null ? '' : text)
      .replace(/^Mismatch (found|cleared)\b/, 'Error $1').replace(/^Mismatch (dismissed|brought back)\b/, function (m, w) { return w.charAt(0).toUpperCase() + w.slice(1); })   // the word the first entries were saved with
      .replace(/^(places )?backfill\b.*$/i, '').replace(/^stage list v.*$/i, '')               // how it was loaded, not what happened
      // our own working notes: who checked it and when, a decision's number, a sheet's id
      .replace(/\s*\b(?:Set|Corrected|Added|Checked|Linked) by Claude(?: in the [\w -]+ of|,) [\w ]+(?:\.|$)/g, '').replace(/\s+by Claude on Matt's word(?: \([\d-]+\))?/g, '')
      .replace(/\s*\(?\bMatt,? \d\d-\d\d(?:, D\d{2,3}\b)?\)?\.?\s*$/, '').replace(/(?:\s*\(|,\s*)D\d{3}\b\)?(?=[\s.,;)]|$)/g, '')   // three figures: D12 is a unit
      .replace(/(^|[\s(:])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])(?=[\w-]*\d)[\w-]{33,}(?=[\s,;)]|\.(?!\w)|$)/g, '$1')   // as long as a sheet's id, and not a file's name
      .replace(/(\b(?:[Uu]nit|[Aa]pt|[Hh]ouse|[Ll]ot|[Pp]hase|[Ff]loor) |#)?\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: (20\d\d)\b)?(?! (?:St|Street|Ave|Avenue|Rd|Road|Ln|Lane|Dr|Drive|Ct|Court|Pl|Place|Way|Ter|Terrace|Blvd|Cir|Circle)\b)/g, function (m, unit, d, mo, y) { if (unit) return m; return +d >= 1 && +d <= 31 ? mo + ' ' + +d + (y ? ', ' + y : '') : m; })   // month first, as everywhere
      .replace(/\s*\((?:M\d{1,2})(?::[\w-]+)?\)/g, '').replace(/\bErrors?\s+(M\d{1,2})(?::[\w-]+)?\b/g, code).replace(/\b(M\d{1,2})(?::[\w-]+)?\b/g, function (m, c) { return code(m, c) || m; })
      .replace(/\(?\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b\)?/gi, '')
      .replace(/\b(\d+[a-z]?(?:-[a-z0-9]+)*-[a-z]{2,}[a-z0-9-]*)\b/g, function (m) { return (names && names[m]) || (m.split('-').length > 2 && !/-old$/.test(m) ? placeOf(m) : m); })   // "6-month" and "2-family" are words, not places
      .replace(/\(?#?\b\d{7,}\b\)?/g, '')
      .replace(/\b20\d\d-\d\d-\d\d\b/g, function (d) { return global.GVC_WS.fmtDay(d) || d; })          // "2026-11-05" is "Nov 5"
      .replace(/\b(?:propertyType|yearBuilt|buildingUnits|halfBaths|maxFinancing|flipTax|taxesMonthly|listingUrl)\b/g, function (f) { return global.GVC_WS.fieldLabel(f).toLowerCase(); })
      .replace(/\bthe helper\b/gi, 'the workspace').replace(/\bDE\b/g, 'Elliman')
      .replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').replace(/[:\s]+$/, '').replace(/^(\w[\w ]*) set to$/, '$1 changed').trim();   // what it was set to was only an id
  }
  var FROM = { DE: 'Elliman', Asana: 'Asana', folder: 'the South Street folder' };
  function by(c) {
    if (FROM[c.source]) return FROM[c.source];
    var who = c.asked_by && !/^helper$/i.test(c.asked_by) ? c.asked_by : '';
    return who || (c.source === 'Matt' ? 'Matt' : 'the workspace');
  }
  // an agent who has left the roster still has a name: their id is it
  function nameOf(id) { var a = global.GVC_AGENT && global.GVC_AGENT(id); return a ? a.name : String(id).split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); }

  function html(ctx) {
    var W = ctx.W, esc = ctx.esc, names = {};
    [ctx.row].concat(ctx.deals || [], ctx.houses || [], ctx.dev ? [ctx.dev] : [], ctx.parent ? [ctx.parent] : []).forEach(function (r) { if (r && r.slug && r.label) names[r.slug] = r.label; });
    // a note is a change row with no field (save_job's note branch); the history is every other row
    var shown = ctx.slim ? (ctx.changes || []).filter(function (c) { return !c.field && !c.building_id && c.note; }) : (ctx.changes || []).filter(function (c) { return c.field !== 'milestone_hints'; });   // a count of suggestions is no change to the job
    var items = shown.map(function (c) {
      var cls = c.source === 'DE' ? 'de' : c.source === 'Matt' ? 'm' : '';
      // a note a person wrote is theirs, word for word; who asked for it is who they chose
      var typed = !c.field && (c.source === 'Matt' || !c.source), t = W.changeTitle(c, nameOf), small = [];
      if (!typed) t = plain(t, names) || 'Changed';
      var note = c.note && c.field ? plain(c.note, names) : '';
      if (note && note !== t) small.push(note);
      if (typed && c.asked_by) small.push('From ' + c.asked_by + '.');
      if (c.no_rebuild) small.push('Only a typo, so the made pieces stayed up to date.');
      return '<li><span class="dt ' + cls + '"></span><div>' + esc(t) + small.map(function (s) { return '<small>' + esc(s) + '</small>'; }).join('') +
        '</div><span class="w">' + esc([W.fmtDay(c.at), typed && c.asked_by ? '' : by(c)].filter(Boolean).join(' · ')) + '</span></li>';
    });
    var box = '';
    if (global.GVC_SEES && global.GVC_SEES.can(ctx.me, 'addNote')) {
      var d = draft || { text: '', asked: '', msg: '' };
      var opts = ['<option value="">From me</option>', '<option value="Matt"' + (d.asked === 'Matt' ? ' selected' : '') + '>Matt</option>']
        .concat((global.GVC_ROSTER || []).map(function (a) { return '<option value="' + esc(a.name) + '"' + (d.asked === a.name ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }));
      box = '<div class="logf"><input class="inp" id="noteText" placeholder="Write a note" aria-label="Write a note" value="' + esc(d.text) + '">' +
        '<select class="inp" id="noteWho" aria-label="Who the note is from">' + opts.join('') + '</select>' +
        '<button class="b primary sm" type="button" id="noteAdd">Save note</button></div><p class="fmsg" id="noteMsg" role="alert">' + esc(d.msg || '') + '</p>';
    }
    return '<div class="card" id="logCard"><div class="card-h"><div><h2>' + (ctx.slim ? 'Notes' : 'Notes and changes') + '</h2></div><span class="card-n">' + (!shown.length ? 'None yet' : ctx.slim ? shown.length : 'Last ' + esc(W.fmtDay(shown[0].at))) + '</span></div>' + box +
      (items.length ? '<ul class="log" id="changeLog">' + items.join('') + '</ul>' : '<p class="soft">' + (ctx.slim ? 'No notes yet.' : 'No notes or changes yet.') + '</p>') + '</div>';
  }

  function wire(host, ctx) {
    var add = host && host.querySelector('#noteAdd');
    if (!add || (ctx && ctx.shared)) return;
    var text = host.querySelector('#noteText'), who = host.querySelector('#noteWho'), msg = host.querySelector('#noteMsg');
    var keep = function () { draft = { text: text.value, asked: who.value, msg: '' }; };
    text.addEventListener('input', keep); who.addEventListener('change', keep);
    var go = function () {
      var t = text.value.trim();
      if (!t) { msg.textContent = 'Write the note first.'; return; }
      keep(); add.disabled = true; msg.textContent = 'Saving…';
      JP.save(ctx.table, ctx.row, {}, [{ note: t, asked_by: who.value || null }]).then(function () {   // a note row carries no field (save_job)
        draft = null; return JP.reload();
      }, function (e) {
        var m = global.document.getElementById('noteMsg');
        if (m) m.textContent = e.message;
        if (!e.conflict) add.disabled = false;
      });
    };
    add.addEventListener('click', go);
    text.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
  }

  JP.log = { html: html, wire: wire, plain: plain, by: by };
})(window);
