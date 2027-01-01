/* ============================================================
   JOB PAGE: the Facts card (spec §2.2, S1 to S3, D78).

     GVC_JP.facts.html(ctx)       → the card's HTML: the few facts asked for most, in two columns; "All facts" opens every one, as a table to
                                    read and edit. The same table with only the blanks, only the facts Elliman has another value for, or only what
                                    the earlier listing had, each has its own button, whose count is of the rows it opens (for the people who can
                                    fill them in). Beside a figure, a short line says when Elliman has another one
     ctx.factsLead, ctx.factsExtra: more [name, value] rows, first in the first column and last in the second; ctx.factsMore(): what else opens
                                    with the table, and ctx.wireMore() its controls (a development that is one house)
     GVC_JP.facts.wire(host, ctx) → its clicks
     The header links to "The building" (workspace/building/?id=<building id>) on a New York listing (GVC_MARKETS.cheatSheet) whose place has a
     building (ctx.row.building); the Cheat Sheet's own button is in the row at the top of the page (workspace/job/index.html). Grouped extras
     (GVC_FACTS.GROUPS: board rules, money, building) each get their own closed section after Extras.
       ctx = { kind, table, row, job, canFacts, factWrites, W, I, esc }   canFacts: owner, admin and ops (stage 5, decision 43)

   Stage 5 (migration 0028, decisions 41-43):
     - price, original price, beds, baths, half baths, sq ft and the description (GVC_FACTS.READONLY) are read-only
       while Elliman or Asana holds a value: no editor for anyone, one line saying where to change it
       (GVC_FACTS.homeOf: "Change it in Elliman first" or "Change it in Asana"). A fact neither holds
       (shown() marks it firstHand) has an editor for the three roles: "Typed here until Elliman or Asana
       has it", saved as a `form` entry (a feed value outranks it), never as Matt's.
     - the 34 building facts (GVC_FACTS.BUILDING_FACTS) on a unit whose place has a building (ctx.row.building,
       loaded by the page): the "Building" chip, and an editor with two buttons, "Save for the whole building"
       (save_building, logged in building_changes) and "Only this unit" (the unit's own value, kept as Matt's).
       A unit's own value shows "Overrides the building's …" and a "Use the building's" button that drops it.
       A unit with no building shows none of this.

   A zip or lot size goes on to Asana. When the newest send failed (ctx.factWrites, asana_writes newest first), the fact says so in one plain line
   (GVC_ASANA_FIX.failedText) to the people who can change it, for a day, until a later send lands or Asana holds the value (R9, D171).

   From the earlier listing (R7, D166): on a live listing, for the same three roles, the home's facts this listing lacks and
   the newest closed listing of ours made before it has, each with Use it (the card's own save). Nothing is copied unasked.

   Each fact: its value, its source badge, the other sources' different
   values on a quiet line, and the warning sign while Matt's value differs
   from DE's (else Asana's). Owner, admin and ops click a value to edit it inline:
   Save keeps it as Matt's (GVC_FACTS.applyFact), Clear drops Matt's value
   (the next source shows), empty text means Clear. "Only a typo"
   marks the change-log row. What was typed survives a conflict reload.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var F = function () { return global.GVC_FACTS; };
  var earlierOpen = false;   // the earlier listing's facts, kept open while they are used one by one
  var open = null;   // { name, text, was, typo, msg } the field being edited, kept across a reload; was: its text when it opened
  var groups = {};   // a group the person opened or shut stays that way when the card is drawn again: { title: true | false }

  function words(kind, v, W) {
    if (v === null || v === undefined || v === '') return '';
    if (kind === 'money') return W.money(v);
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }
  function asText(kind, v) {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) return v.join('\n');
    return String(v);
  }

  /* the source a hand edit of this fact is kept under: form for a first-hand read-only fact (a feed value outranks it), else Matt */
  function ownSource(f) { return f.firstHand ? 'form' : 'Matt'; }
  /* a building's value for one fact (a plain value, or a record { value }) */
  function buildingValue(b, name) {
    var v = b && b.facts ? b.facts[name] : null;
    return v && typeof v === 'object' && !Array.isArray(v) && 'value' in v ? v.value : v;
  }

  /* why the newest send of this fact to Asana failed, or '' ('fix' rows are the Errors page's sends: one of those can be the good one) */
  function unsent(f, ctx) {
    var FX = global.GVC_ASANA_FIX, w = (ctx.factWrites || []).filter(function (x) { return x.field === f.name || (x.field === 'fix' && x.value && x.value[f.name]); })[0];
    if (!FX || !w || w.field === 'fix' || w.status !== 'failed' || FX.stale(w, Date.now())) return '';
    var rec = ((ctx.row.core || {}).facts || {})[f.name], asana = rec && rec.bySource && rec.bySource.Asana;
    return asana !== null && asana !== undefined && String(asana) === String(w.value) ? '' : FX.failedText(w.error);
  }

  /* a fact the workspace is still sending to Asana, from here or by Fix it here on the Errors page: nobody has to change it there */
  function sending(f, ctx) {
    var w = (ctx.factWrites || []).filter(function (x) { return x.field === f.name || (x.field === 'fix' && x.value && x.value[f.name]); })[0];
    return !!w && (w.status === 'waiting' || w.status === 'working') && !(global.GVC_ASANA_FIX && global.GVC_ASANA_FIX.stale(w, Date.now()));
  }

  /* the job's own page on Elliman and its Asana task, '' when there is none to open */
  function onElliman(ctx) { return (ctx.job && ctx.W.ellimanPage && ctx.W.ellimanPage(ctx.job)) || ''; }
  function inAsanaAt(ctx) {
    var u = String((ctx.row.asana || {}).permalink || (ctx.job || {}).asanaUrl || '');
    return /^https:\/\/app\.asana\.com\//.test(u) && !(ctx.row.asana || {}).gone ? u : '';
  }
  /* who says it, to start a line. A document is named when it is the listing's details doc; its file is in the hover */
  function sayer(o, warned, f, ctx) {
    var d = ctx.row.details_doc || {};
    if (o.source !== 'doc') return ctx.esc(warned ? o.source : o.badge);
    return d.file && (d.found || []).indexOf(f.name) !== -1 ? '<span title="' + ctx.esc(d.file) + '">The details doc</span>' : 'A document';
  }
  function away(ctx, href, text) { return '<a class="fl" target="_blank" rel="noopener" href="' + ctx.esc(href) + '">' + text + '</a>'; }

  /* what Elliman or Asana has otherwise than the value shown, for the people who can put it right: the one list behind the count, the row's own
     lines and the note on the card. One the workspace is still sending to Asana is not in it */
  function disagree(f, ctx) {
    return ctx.canFacts ? F().differing(f).filter(function (o) { return !(o.source === 'Asana' && (sending(f, ctx) || otherDeal(f, ctx))); }) : [];
  }
  /* a home for sale and for rent at once has one task in Asana, so its Current Price there can be the other deal's (D173): that is no difference, as
     the Errors page's price line has it. What the price is instead, 'rent' or 'sale price', else '' */
  function otherDeal(f, ctx) {
    var sr = String((((ctx.row.asana || {}).fields) || {})['Sale/Rent'] || ''), is = /sale/i.test(sr) && !/rent/i.test(sr) ? 'sale' : /rent/i.test(sr) && !/sale/i.test(sr) ? 'rental' : '';
    return (f.name === 'price' || f.name === 'rent') && is && ctx.row.kind && ctx.row.kind !== is ? (is === 'rental' ? 'rent' : 'sale price') : '';
  }
  /* nobody goes back to change Asana on a listing that is over, so those aren't counted; each row still says them */
  function counts(f, ctx) {
    var over = /^(Sold|Rented|Archived)$/.test(ctx.row.stage || '');
    return disagree(f, ctx).some(function (o) { return !(over && o.source === 'Asana'); });
  }

  /* Asana's old value while the workspace is still changing it, or null */
  function going(f, ctx) { return (sending(f, ctx) && F().differing(f).filter(function (o) { return o.source === 'Asana'; })[0]) || null; }

  function row(f, ctx) {
    var W = ctx.W, esc = ctx.esc, I = ctx.I, rec = ((ctx.row.core || {}).facts || {})[f.name];
    var editing = open && open.name === f.name;
    var v = words(f.kind, f.value, W);
    var shown = v ? '<span class="fv">' + esc(v) + '</span>' : '<span class="soft">Not set</span>';
    // a reader (an agent, marketing, the shared sign-in) gets the facts that are known and nothing about where they came from (stage 11b)
    if (!ctx.canFacts) return v ? '<tr data-fact="' + esc(f.name) + '"><th>' + esc(f.label) + '</th><td><span class="fv">' + esc(v) + '</span></td></tr>' : '';
    var badge = f.badge ? ' <span class="chip de" data-src="' + esc(f.source) + '">' + esc(f.badge) + '</span>' : '';
    var lines = '';
    var old = going(f, ctx);
    if (old) lines += '<div class="fo" role="note" data-sending>' + esc('Asana still says ' + words(f.kind, old.value, W) + '. The workspace is updating it, so there is nothing for you to do.') + '</div>';
    var ways = disagree(f, ctx), link = inAsanaAt(ctx), deal = otherDeal(f, ctx), its = deal && F().differing(f).filter(function (o) { return o.source === 'Asana'; })[0];
    if (its && !old) lines += '<div class="fo" data-otherdeal>' + esc('Asana has the ' + deal + ', ' + words(f.kind, its.value, W) + (deal === 'rent' ? ' a month' : '')) + '</div>';
    // a deal with an Asana task takes its address and unit from the task, so nobody edits them here
    var locked = ctx.row.asana_gid && (f.name === 'address' || f.name === 'unit');
    // who has what; where Asana is the one to put right and the line under it won't say so, the way there is beside it
    var saysAsana = locked || (f.readonly === true && F().homeOf(f.name, ctx.row) !== 'Elliman');
    ways.concat(f.others.filter(function (o) { return o.source !== 'DE' && o.source !== 'Asana'; })).forEach(function (o) {
      var warned = f.warn && o.source === f.warn.source;
      lines += '<div class="' + (warned ? 'fw' : 'fo') + '"' + (warned ? ' role="note"' : '') + '>' + (warned ? I('alert') : '') + '<span>' + sayer(o, warned, f, ctx) + esc(' says ' + words(f.kind, o.value, W)) +
        (o.source === 'Asana' && link && !saysAsana ? '. ' + away(ctx, link, 'Change it in Asana') : '') + '</span></div>';
    });
    // the same words as the Errors page's line (M3, M4): Asana follows Elliman
    var saysOther = ways.some(function (o) { return o.source === 'Asana'; }) || !!old;
    // a task that is the home's other deal is not where this figure is changed
    var inAsana = deal && !locked ? '' : '<div class="fw hint" role="note">' + (link ? '<a target="_blank" rel="noopener" href="' + esc(link) + '">Change it in Asana</a>' : 'Change it in Asana') + '</div>';
    if (locked) lines += inAsana;
    // stage 5: Elliman and Asana own these; where a new value starts is GVC_FACTS.homeOf
    if (f.readonly === true) {
      locked = true;
      lines += F().homeOf(f.name, ctx.row) === 'Elliman' ? '<div class="fw" role="note" data-home="Elliman"><span>' + (saysOther ? 'If Elliman is the wrong one, change it there first' : 'Change it in Elliman first') + (onElliman(ctx) ? '. ' + away(ctx, onElliman(ctx), 'See it on Elliman') : '') + '</span></div>' : inAsana.replace('<div ', '<div data-home="Asana" ');
    } else if (f.firstHand && ctx.canFacts) {
      lines += '<div class="fo" data-firsthand>Typed here until Elliman or Asana has it</div>';
    }
    var bld = ctx.row.building && F().BUILDING_FACTS.indexOf(f.name) !== -1 ? ctx.row.building : null;
    if (bld && f.override) {
      var bv0 = buildingValue(bld, f.name);
      lines += '<div class="fo" data-override>' + esc('Overrides the building\'s ' + words(f.kind, bv0, W)) + '</div>' +
        (ctx.canFacts && !editing ? '<div class="fbtn"><button class="b sm" type="button" data-usebuilding="' + esc(f.name) + '">Use the building\'s</button></div>' : '');
    }
    var no = unsent(f, ctx);
    if (no) lines += '<div class="fw" role="note" data-unsent>' + esc(no) + '</div>';
    var cell = ctx.canFacts && !editing && !locked
      ? '<button class="fe" type="button" data-edit="' + esc(f.name) + '" aria-label="Edit ' + esc(f.label) + '">' + shown + '</button>' + badge
      : shown + badge;
    var ed = '';
    if (editing) {
      var big = f.kind === 'list' || f.kind === 'long';
      var hint = f.kind === 'list' ? 'One item per line.' : f.kind === 'money' ? 'Like 2250000 or $2.25M.' : f.kind === 'baths' ? 'End in .5 for a half bath, like 3.5.' : '';
      var deHas = rec && rec.bySource && rec.bySource.DE != null && rec.bySource.DE !== '' && !F().deBlank(f.name, rec.bySource.DE);
      ed = '<div class="fed" data-for="' + esc(f.name) + '">' +
        (big ? '<textarea class="inp" id="fIn" rows="' + (f.kind === 'long' ? 5 : 4) + '" aria-label="' + esc(f.label) + '">' + esc(open.text) + '</textarea>'
             : '<input class="inp" id="fIn" aria-label="' + esc(f.label) + '" value="' + esc(open.text) + '">') +
        (hint ? '<div class="fo">' + esc(hint) + '</div>' : '') +
        (deHas ? '<div class="fo">DE has this. Yours holds until DE\'s own value changes, with a warning meanwhile.</div>' : '') +
        /* the owner's alone: the tick updates the made pieces' records (documents), which only the owner may write (0035);
           from anyone else the database would save the fact and quietly leave the pieces marked out of date */
        (ctx.canEdit ? '<label class="ftypo"><input type="checkbox" id="fTypo"' + (open.typo ? ' checked' : '') + '> Only a typo: the made pieces stay up to date</label>' : '') +
        '<div class="fbtn">' + (bld && !f.override ? '<button class="b primary sm" type="button" id="fSaveBuilding">Save for the whole building</button><button class="b sm" type="button" id="fSave">Only this unit</button>'
          : '<button class="b primary sm" type="button" id="fSave">' + (bld ? 'Only this unit' : 'Save') + '</button>') + '<button class="b sm" type="button" id="fCancel">Cancel</button>' +
        (f.source === ownSource(f) && !f.fromBuilding ? '<button class="b sm" type="button" id="fClear">Clear</button>' : '') + '</div>' +
        '<p class="fmsg" id="fMsg" role="alert">' + esc(open.msg || '') + '</p></div>';
    }
    return '<tr data-fact="' + esc(f.name) + '"' + (v || editing ? (differs[f.name] ? ' class="differs"' : '') : ' class="unset' + (differs[f.name] ? ' differs' : '') + '"') + '><th>' + esc(f.label) + '</th><td>' + cell + lines + ed + '</td></tr>';
  }

  function section(cls, title, list, ctx) {
    var filled = list.filter(function (f) { return f.value !== null && f.value !== undefined && f.value !== ''; }).length;
    var isOpen = open && list.some(function (f) { return f.name === open.name; });
    // the blanks, or what Elliman has otherwise: a group that holds one is open, so nothing is a second click away
    if (!isOpen && title in groups) isOpen = groups[title];
    if (JP.fold.is('facts') && list.some(function (f) { return mode === 'missing' ? !has(f) : mode === 'check' && differs[f.name]; })) isOpen = true;
    if (!ctx.canFacts && !filled) return '';   // nothing known in this group: a reader has nothing to open
    return '<details class="' + cls + '" data-title="' + ctx.esc(title) + '"' + (isOpen ? ' open' : '') + '><summary>' + ctx.esc(title) + ' · ' + filled + ' filled</summary><table class="ft"><tbody>' +
      list.map(function (f) { return row(f, ctx); }).join('') + '</tbody></table></details>';
  }

  /* what the newest closed, sell-side listing made before this one can still tell about the home: { deal, facts: [{ name, label, kind, value }] } or null */
  function earlier(ctx, list) {
    var GP = global.GVC_PLACES, r = ctx.row, live = function (d) { return GP.LIVE.indexOf(d.stage) !== -1; };
    if (!ctx.canFacts || ctx.kind !== 'listing' || r.side === 'buy' || !live(r)) return null;
    var deal = (ctx.deals || []).filter(function (d) { return d.id !== r.id && d.stage && !live(d) && d.side !== 'buy' && !GP.lostPitch(d) && d.created_at < r.created_at; })
      .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
    if (!deal) return null;
    var blank = function (v) { return v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length); };
    var names = GP.placeFacts(), was = deal.core || {};
    var facts = list.filter(function (f) {
      return names.indexOf(f.name) !== -1 && f.name !== 'keys' && !(r.building && F().BUILDING_FACTS.indexOf(f.name) !== -1) && blank(f.value) && !blank(was[f.name]);
    }).map(function (f) { return { name: f.name, label: f.label, kind: f.kind, value: was[f.name] }; });
    return facts.length ? { deal: deal, facts: facts } : null;
  }
  function earlierHtml(ctx, list) {
    var e = earlier(ctx, list), W = ctx.W, esc = ctx.esc;
    if (!e) return '';
    var ms = e.deal.milestones || {}, on = ms.closedOn || ms.listedOn, year = String((on && on.on) || on || e.deal.created_at).slice(0, 4);
    return '<details class="fx" id="earlierFacts"' + (earlierOpen || mode === 'earlier' ? ' open' : '') + '><summary>' + esc('From the earlier listing (' + W.stageWord(e.deal.stage, e.deal.kind) + ', ' + year + ')') + '</summary>' +
      '<p class="fo">These may be out of date. Check each one before you use it.</p><table class="ft"><tbody>' + e.facts.map(function (f) {
        return '<tr data-earlier-fact="' + esc(f.name) + '"><th>' + esc(f.label) + '</th><td><span class="fv">' + esc(words(f.kind, f.value, W)) + '</span><div class="fbtn"><button class="b sm tap" type="button" data-use="' + esc(f.name) + '" aria-label="Use ' + esc(f.label) + ' from the earlier listing">Use it</button></div></td></tr>';
      }).join('') + '</tbody></table><p class="fmsg" id="earlierMsg" role="alert"></p></details>';
  }

  /* ---------- what shows first ----------
     The facts asked for most, money first and the home after it; one with no value is left out, and each column stops at four. */
  var LEFT = ['price', 'rent', 'maintenance', 'commonCharges', 'taxesMonthly', 'maxFinancing', 'flipTax', 'lotSize', 'petPolicy', 'yearBuilt'];
  var RIGHT = ['mlsBoard', 'propertyType', 'beds', 'sqft', 'assessments', 'lotSize', 'yearBuilt', 'floor', 'exposures', 'outdoorSpace'];
  var SAY = { taxesMonthly: 'Taxes a month', maxFinancing: 'Max financing', propertyType: 'Type', beds: 'Beds and baths', sqft: 'Size', rent: 'Rent a month', mlsBoard: 'MLS' };
  function has(f) { return !!f && f.value !== null && f.value !== undefined && f.value !== '' && !(Array.isArray(f.value) && !f.value.length); }
  function said(f, by, W) {
    if (f.name === 'sqft') { var n = Number(String(f.value).replace(/,/g, '')); return n ? n.toLocaleString('en-US') + ' sq ft' : ''; }
    if (f.name === 'maxFinancing') return f.value + '%';
    if (f.name === 'beds') return bedsBaths(function (k) { return has(by[k]) ? by[k].value : null; });
    return words(f.kind, f.value, W);
  }
  /* "4 bed, 4 bath, 1 half": of(name) gives the value or null */
  function bedsBaths(of) {
    return [of('beds') != null ? (Number(of('beds')) === 0 ? 'Studio' : of('beds') + ' bed') : '', of('baths') ? of('baths') + ' bath' : '', of('halfBaths') ? of('halfBaths') + ' half' : ''].filter(Boolean).join(', ');
  }
  /* what Elliman has instead, for the people who can put it right */
  function other(f, ctx) {
    var all = disagree(f, ctx), o = all.filter(function (x) { return f.warn && x.source === f.warn.source; })[0] || all.filter(function (x) { return x.source === 'DE'; })[0];
    return o ? o.source + ' has ' + words(f.kind, o.value, ctx.W) : '';
  }
  function line(k, v, note) { return '<div class="ln fk"' + (note ? ' data-differs' : '') + '><span>' + global.GVC_ESC(k) + '</span><span class="ln-v"><b>' + global.GVC_ESC(v) + '</b>' + (note ? '<span class="ln-b soon">' + global.GVC_ESC(note) + '</span>' : '') + '</span></div>'; }
  /* two columns; when the second is longer, or the first far longer, the lines are shared out evenly, in the same order */
  function columns(left, right) {
    if (left.length < right.length || left.length - right.length > 1) { var all = left.concat(right), half = Math.ceil(all.length / 2); left = all.slice(0, half); right = all.slice(half); }
    return left.length || right.length ? '<div class="ln-2 fk-2"><div>' + left.join('') + '</div><div>' + right.join('') + '</div></div>' : '';
  }
  /* used: takes the names of the facts it shows */
  function summary(ctx, used) {
    var by = {};
    F().shown(ctx.row.core || {}, ctx.row).forEach(function (f) { by[f.name] = f; });
    if (!has(by.beds) && has(by.baths)) by.beds = by.baths && Object.assign({}, by.baths, { name: 'beds', label: 'Beds and baths' });
    var col = function (names, max) {
      return names.filter(function (n) { return has(by[n]) && !used[n] && said(by[n], by, ctx.W); }).slice(0, max).map(function (n) {
        used[n] = true;
        return line(n === 'price' && /^(Sold|Rented)$/.test(ctx.row.stage || '') ? 'Asking price' : SAY[n] || by[n].label, said(by[n], by, ctx.W), other(by[n], ctx));
      });
    };
    var lead = ctx.factsLead || [], extra = ctx.factsExtra || [], plain = function (x) { return line(x[0], x[1]); };
    var left = lead.map(plain).concat(col(LEFT, 4 - lead.length)), right = col(RIGHT, 4 - extra.length).concat(extra.map(plain));
    return columns(left, right);
  }
  // what the open table shows: every fact with a value, only the blanks ('missing'), what Elliman or Asana has otherwise ('check') or what the earlier listing had ('earlier')
  var mode = JP.fold && JP.fold.all ? 'both' : 'all', differs = {};   // differs: the facts Elliman or Asana has another value for
  function blanksIn(html) { return (html.match(/class="unset( differs)?"/g) || []).length; }   // what "Add a fact" opens

  /* the ways in to one table. o: { want: is it open anyway, all, check, early (words; '' leaves one out), missing (are there blanks) } */
  function ways(o) {
    if (mode !== 'both' && !o[mode === 'earlier' ? 'early' : mode]) mode = 'all';   // the last one was dealt with
    var now = JP.fold.is('facts', o.want) ? mode : '', btn = function (id, show, text, cls) {
      return text ? '<button class="linkq' + cls + '" type="button" id="' + id + '" data-show="' + show + '" aria-controls="fold-facts" aria-expanded="' + (now === show) + '">' + text + '</button>' : ''; };
    return '<div class="fk-foot">' + btn('factsAll', 'all', o.all, '') + btn('factsCheck', 'check', o.check, ' soon') + btn('factsEarly', 'earlier', o.early, '') + btn('factsMissing', 'missing', o.missing ? 'Add a fact' : '', ' end') + '</div>';
  }
  function panel(html, want, show) { return JP.fold.panel('facts', html, want, ' class="fk-all" data-show="' + (show || mode) + '"'); }
  /* pressing the one that is showing shuts it */
  function wireWays(host, again) {
    host.querySelectorAll('.fk-foot [data-show]').forEach(function (b) {
      b.addEventListener('click', function () {
        var shut = b.getAttribute('aria-expanded') === 'true', id = b.id;
        mode = b.dataset.show;
        JP.fold.set('facts', !shut);
        again();
        var now = global.document.getElementById(id); if (now) now.focus();
      });
    });
  }

  function html(ctx) {
    var list = F().shown(ctx.row.core || {}, ctx.row);
    var core = list.filter(function (f) { return f.tier === 'core'; }), extra = list.filter(function (f) { return f.tier !== 'core' && !f.group; });
    var sum = summary(ctx, {});
    differs = {};
    list.forEach(function (f) { if (counts(f, ctx)) differs[f.name] = true; });
    var groups = (F().GROUPS || []).map(function (g) {
      var mine = list.filter(function (f) { return f.tier !== 'core' && f.group === g.key; });
      return mine.length ? section('fx fg', g.label, mine, ctx).replace('<details ', '<details data-group="' + g.key + '" ') : '';
    }).join('');
    var every = (core.map(function (f) { return row(f, ctx); }).join('')) ? '<table class="ft"><tbody>' + core.map(function (f) { return row(f, ctx); }).join('') + '</tbody></table>' : '';
    var rest = section('fx', 'Extras', extra, ctx) + groups + earlierHtml(ctx, list), more = ctx.factsMore ? ctx.factsMore() : '', many = Object.keys(differs).length;
    var want = !!open;   // editing keeps the table open
    // the Errors page's lines for this listing stay in the Asana card; from the facts that disagree there is a way to them
    var toFix = many && ctx.toFix ? '<p class="fk-fix"><button class="linkq" type="button" id="factsFix">' + ctx.toFix + ' to fix under Asana tasks</button></p>' : '';
    var foot = ways({ want: want, all: every || rest || more ? (more ? 'All facts and milestones' : 'All facts') : '', check: many ? many + (many === 1 ? ' fact disagrees' : ' facts disagree') : '',
      early: rest.indexOf('id="earlierFacts"') !== -1 ? 'From the earlier listing' : '', missing: blanksIn(every + rest + more) });
    return '<div class="card" id="factsCard"' + (ctx.dev ? ' data-open' : ' data-collapse="off"') + '><div class="card-h"><div><h2 tabindex="-1">Facts</h2></div>' + (global.GVC_MARKETS && global.GVC_MARKETS.cheatSheet(ctx.row.market) && ctx.row.building && ctx.row.building.id ? '<a class="linkq" id="buildingLink" href="../building/?id=' + encodeURIComponent(ctx.row.building.id) + '">The building</a>' : '') + '</div>' +
      (sum || '<p class="soft" id="noFacts">No facts on file yet.</p>') + foot +
      (ctx.slim && !ctx.shared ? '<p class="fnote" id="factsWrong">Something wrong here? Tell Matt or an ops manager.</p>' : '') +
      panel((ctx.onElliman ? '<p class="fo" id="onElliman">' + ctx.esc(ctx.onElliman) + '</p>' : '') + toFix + every + rest + more, want, open ? 'both' : '') + '</div>';
  }

  /* the new core with Matt's value for one field (and half baths when the baths text gave one); for one of
     the seven read-only facts a form entry instead (a first-hand correction: Elliman's or Asana's value outranks it) */
  function withValue(core, name, value, row) {
    var ro = F().READONLY.indexOf(name) !== -1, src = ro ? 'form' : 'Matt';
    var facts = ro ? F().adoptEdit(core.facts || {}, name, core[name], 'form') : F().adoptEdit(core.facts || {}, name, core[name]);
    facts = F().applyFact(facts, name, src, value).facts;
    core.facts = facts;
    core[name] = ro ? F().shownValue(Object.assign({}, core, { facts: facts }), row, name) : facts[name].value;
  }

  function wire(host, ctx) {
    var r = ctx.row, table = ctx.table, all = F().shown(r.core || {}, r);
    var byName = {}; all.forEach(function (f) { byName[f.name] = f; });
    var rerender = function () { host.innerHTML = html(ctx); wire(host, ctx); };
    if (ctx.wireMore) ctx.wireMore();
    wireWays(host, rerender);
    var fix = host.querySelector('#factsFix');
    if (fix) fix.addEventListener('click', function () {
      var card = global.document.getElementById('asanaCard'), shut = card && card.querySelector('.cz-btn[aria-expanded="false"]'), at = card && card.querySelector('.as-mm');
      if (shut) shut.click();
      if (at) { at.scrollIntoView({ block: 'center' }); at.focus({ preventScroll: true }); }
    });
    host.querySelectorAll('details[data-title] > summary').forEach(function (s) {
      s.addEventListener('click', function () { groups[s.parentNode.dataset.title] = !s.parentNode.open; });
    });
    host.querySelectorAll('.ft [data-edit]').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = byName[b.dataset.edit], now = host.querySelector('#fIn'), box = b.closest('details[data-title]');
        // one box at a time: words typed in another one are never thrown away by opening this one
        if (open && now && open.name !== f.name && open.text !== open.was) {
          open.msg = 'Save or cancel this one first.';
          host.querySelector('#fMsg').textContent = open.msg;
          for (var shut = now.closest('details'); shut; shut = shut.parentElement && shut.parentElement.closest('details')) { shut.open = true; if (shut.dataset.title) groups[shut.dataset.title] = true; }   // its group may have been closed by hand
          now.scrollIntoView({ block: 'center' }); now.focus();
          return;
        }
        if (box) groups[box.dataset.title] = true;
        var text = asText(f.kind, f.value);
        open = { name: f.name, text: text, was: text, typo: false, msg: '' };
        rerender();
        var inp = host.querySelector('#fIn'); if (inp) inp.focus();
      });
    });
    host.querySelectorAll('[data-usebuilding]').forEach(function (b) {
      b.addEventListener('click', function () {
        var name = b.dataset.usebuilding, core = JP.clone(r.core || {}), before = core[name];
        delete core[name];
        if (core.facts) delete core.facts[name];
        host.querySelectorAll('button').forEach(function (x) { x.disabled = true; });
        JP.save(table, r, { core: core }, [{ field: name, old_value: before === undefined ? null : before, new_value: null, note: 'Back to the building\'s value.' }])
          .then(function () { return JP.reload(); }, function (e) {
            host.querySelectorAll('button').forEach(function (x) { x.disabled = false; });
            // the message once: in the card's own line when it has one, else a new line at its foot
            var m = global.document.getElementById('fMsg');
            if (m) m.textContent = e.message;
            else if (!e.conflict) host.querySelector('#factsCard').insertAdjacentHTML('beforeend', '<p class="fmsg" role="alert">' + ctx.esc(e.message) + '</p>');
          });
      });
    });
    var was = host.querySelector('#earlierFacts');
    if (was) was.addEventListener('toggle', function () { earlierOpen = was.open; });
    host.querySelectorAll('[data-use]').forEach(function (b) {
      b.addEventListener('click', function () {
        var e = earlier(ctx, all), f = e && e.facts.filter(function (x) { return x.name === b.dataset.use; })[0];
        if (!f) return;
        var core = JP.clone(r.core || {}), off = function (on) { host.querySelectorAll('[data-use]').forEach(function (x) { x.disabled = on; }); };
        withValue(core, f.name, f.value, r);
        var nth = Array.prototype.indexOf.call(host.querySelectorAll('[data-use]'), b);
        // the row that was pressed is gone after a save: go on to the next one, or to the card when that was the last
        var next = function () {
          var left = global.document.querySelectorAll('#factsCard [data-use]'), to = left[Math.min(nth, left.length - 1)] || global.document.querySelector('#factsCard h2');
          if (to) to.focus();
        };
        earlierOpen = true; off(true);
        JP.save(table, r, { core: core }, [{ field: f.name, old_value: null, new_value: f.value, note: 'From the earlier listing.' }])
          .then(function () { return JP.reload().then(next); }, function (er) {
            var m = global.document.getElementById('earlierMsg');
            if (m) m.textContent = er.message;
            if (!er.conflict) off(false);
          });
      });
    });
    if (!open || !byName[open.name] || !host.querySelector('#fIn')) return;
    var f = byName[open.name], inp = host.querySelector('#fIn'), msg = host.querySelector('#fMsg'), typo = host.querySelector('#fTypo') || { checked: false, addEventListener: function () {} };
    var keep = function () { open.text = inp.value; open.typo = typo.checked; };
    inp.addEventListener('input', keep); typo.addEventListener('change', keep);
    var busy = function (on) { host.querySelectorAll('.fed button').forEach(function (b) { b.disabled = on; }); };
    var fail = function (e) {
      keep();
      open.msg = e.message;
      // a conflict has already reloaded and redrawn the card, with the typed value still open
      var m = e.conflict ? global.document.getElementById('fMsg') : msg;
      if (m) m.textContent = e.message;
      if (!e.conflict) busy(false);
    };
    var send = function (core, changes) {
      busy(true); msg.textContent = 'Saving…';
      return JP.save(table, r, { core: core }, changes).then(function () { open = null; return JP.reload(); }, fail);
    };
    var doClear = function () {
      var core = JP.clone(r.core || {}), before = core[f.name];
      core.facts = F().forget(core.facts || {}, f.name, ownSource(f));
      var rec = core.facts[f.name];
      if (rec) core[f.name] = F().READONLY.indexOf(f.name) !== -1 ? F().shownValue(core, r, f.name) : rec.value; else delete core[f.name];
      send(core, [{ field: f.name, old_value: before === undefined ? null : before, new_value: rec ? rec.value : null,
        note: rec ? 'Cleared; back to ' + ({ form: 'the form', doc: 'the document', legacy: 'the earlier tool' }[rec.source] || F().BADGE[rec.source] || rec.source) + '\'s value.' : 'Cleared.', no_rebuild: typo.checked }]);
    };
    host.querySelector('#fCancel').addEventListener('click', function () { open = null; rerender(); });
    if (host.querySelector('#fClear')) host.querySelector('#fClear').addEventListener('click', doClear);
    host.querySelector('#fSave').addEventListener('click', function () {
      keep();
      var p = F().parseValue(f.kind, inp.value);
      if (!p.ok) { msg.textContent = p.error; return; }
      if (p.value === null) {
        if (f.source === ownSource(f) && !f.fromBuilding) return doClear();
        msg.textContent = 'Type a value, or Cancel.'; return;
      }
      var core = JP.clone(r.core || {}), changes = [], tick = typo.checked;
      var put = function (name, value) {
        var before = core[name] === undefined ? null : core[name];
        var own = F().READONLY.indexOf(name) !== -1 ? 'form' : 'Matt';
        if (JSON.stringify(before) === JSON.stringify(value) && ((core.facts || {})[name] || {}).source === own) return;
        withValue(core, name, value, r);
        changes.push({ field: name, old_value: before, new_value: value, no_rebuild: tick });
      };
      // a rent read from the rental's own price, saved as it stands, would stop following that price: nothing was typed
      if (f.name === 'rent' && (r.core || {}).rent == null && Number(p.value) === Number(f.value)) { msg.textContent = 'That is already the value.'; return; }
      put(f.name, p.value);
      if (f.kind === 'baths' && p.halfBaths != null) put('halfBaths', p.halfBaths);
      if (!changes.length) { msg.textContent = 'That is already the value.'; return; }
      send(core, changes);
    });
    // the whole building: one value for every unit in it (save_building, logged in building_changes)
    var wb = host.querySelector('#fSaveBuilding');
    if (wb) wb.addEventListener('click', function () {
      keep();
      var p = F().parseValue(f.kind, inp.value), b = r.building;
      if (!p.ok) { msg.textContent = p.error; return; }
      if (p.value === null) { msg.textContent = 'Type a value, or Cancel.'; return; }
      var old = buildingValue(b, f.name);
      if (JSON.stringify(old === undefined ? null : old) === JSON.stringify(p.value)) { msg.textContent = 'That is already the value.'; return; }
      busy(true); msg.textContent = 'Saving…';
      var set = {}; set[f.name] = p.value;
      JP.saveBuilding(b, set, [{ field: f.name, old_value: old === undefined ? null : old, new_value: p.value }]).then(function () { open = null; return JP.reload(); }, fail);
    });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { open = null; rerender(); }
      if (e.key === 'Enter' && inp.tagName === 'INPUT') (host.querySelector('#fSaveBuilding') || host.querySelector('#fSave')).click();
    });
  }

  JP.facts = { blanksIn: blanksIn, html: html, line: line, columns: columns, ways: ways, wireWays: wireWays, panel: panel, bedsBaths: bedsBaths, wire: wire, words: words };
})(window);
