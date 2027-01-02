/* ============================================================
   FOLDER LINK — "Link folder" / "Relink" on a job (spec §2.7).

     GVC_LINK.open({ table, row, job }) → Promise<boolean>  (true once saved)
       table  'properties' | 'pitches' | 'dev_projects'
       row    the job's database row (id, version, drive_folder, core/label, market)
       job    the GVC_WS job (name, type)

   Shows up to five suggestions — the job's address run through the alias
   matcher against the market's folder names — and a Browse button (the
   folder picker, which must land inside the connected Drive root). Saving
   writes drive_folder + folder_state 'linked' with the version check, and a
   change-log row (source Matt). Nothing on Drive is created, moved or
   renamed (D7, D10). Needs Drive connected; says so otherwise.
   Needs: property-library.js, drive.js, address-aliases.js, workspace-shell.js.

   suggest(D, A, table, row) also runs in Node (require), with D a lister
   over G: (helper/scan.js): the nightly scan uses the same matching to find
   an unlinked job's folder (Match's M18). A house of a development (a
   listing with dev_project_id) is also looked for under New Development.
   Every NJ listing is too, with or without a development row (a TJ New Dev
   house such as "New Development/619 Bradley Ave"): the top level, and one
   level inside a development's folder ("New Development/Westwood/<house>").

   The dialog also offers the nightly scan's candidate (row.scan.candidate)
   first; one the AI pass picked (candidateBy 'ai', D123) is marked "AI
   guess" with its reason, and is linked only if Matt picks it.
   ============================================================ */
(function (global) {
  'use strict';

  var MK = typeof module === 'object' && module.exports && typeof require === 'function' ? require('./markets.js') : global.GVC_MARKETS;   // the folder roots are markets.js's
  var NY = MK.folders('NYC').resale;
  var NJ = MK.folders('NJ').resale;
  var PLACES = {
    NYC: [NY], NJ: [NJ, MK.folders('NJ').rental], FL: [MK.folders('FL').resale],
    pitch: [MK.PITCHES], devNJ: [MK.folders('NJ').newdev], devFL: [MK.folders('FL').newdev]
  };
  var OWNER = { properties: 'property_id', pitches: 'pitch_id', dev_projects: 'dev_project_id' };

  function addrOf(row) {
    var core = row.core || {}, a = String(core.address || row.label || '').trim(), u = String(core.unit || '').trim();
    if (!u && a.indexOf(',') !== -1) { u = a.slice(a.lastIndexOf(',') + 1).trim().replace(/^residence\s+/i, ''); a = a.slice(0, a.lastIndexOf(',')).trim(); }
    return { street: a, unit: u };
  }

  /* folder names only (GVC_DRIVE.list); nothing is opened */
  function suggest(D, A, table, row) {
    var au = addrOf(row), out = [];
    var dirs = function (p) { return D.list(p).then(function (xs) { return xs.filter(function (x) { return x.kind === 'directory'; }).map(function (x) { return x.name; }); }, function () { return []; }); };
    var nameMatches = function (n) {
      var base = n.split(',')[0].replace(/^\d{4}-\d{1,2}-\d{1,2}\s+/, '').split(' - ')[0].trim();
      return A.same(base, au.street) || A.startsWithAddress(base, au.street);
    };
    if (table === 'properties' && MK.buildings(row.market)) {
      return dirs(NY).then(function (bs) {
        return Promise.all(bs.filter(function (b) { return A.same(b, au.street); }).map(function (b) {
          return dirs(NY + '/' + b).then(function (us) {
            var hit = au.unit ? A.matchFolder(au.street, au.unit, us.map(function (u) { return { name: u, path: NY + '/' + b + '/' + u }; })) : null;
            if (hit) out.push(hit.path);
            out.push(NY + '/' + b);
          });
        }));
      }).then(function () { return out.slice(0, 5); });
    }
    var places = table === 'pitches' ? PLACES.pitch : table === 'dev_projects' ? PLACES['dev' + row.market] || [] : PLACES[row.market] || [];
    var devPlaces = table === 'properties' ? PLACES['dev' + row.market] || [] : [];
    if (table === 'properties' && (row.dev_project_id || MK.devHousesOnResale(row.market))) places = places.concat(devPlaces);
    return Promise.all(places.map(function (p) {
      return dirs(p).then(function (names) {
        if (p === NJ) {   // NJ resale is filed by town
          return Promise.all(names.map(function (town) {
            return dirs(p + '/' + town).then(function (xs) { xs.filter(nameMatches).forEach(function (x) { out.push(p + '/' + town + '/' + x); }); });
          }));
        }
        var flat = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };   // "Le Rêve" is the folder "3 - Le Reve"
        var hits = names.filter(table === 'dev_projects' ? function (n) { return flat(n.replace(/^\d+\s*-\s*/, '')) === flat(row.label); } : nameMatches);
        var unitKey = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
        return Promise.all(hits.map(function (x) {
          // one address, several houses ("405 Old Bridge Rd/House 1"): the unit's own folder first (Matt, 10-30)
          if (!(table === 'properties' && au.unit && devPlaces.indexOf(p) !== -1)) { out.push(p + '/' + x); return null; }
          return dirs(p + '/' + x).then(function (xs) {
            xs.filter(function (u) { return unitKey(u) === unitKey(au.unit); }).forEach(function (u) { out.push(p + '/' + x + '/' + u); });
            out.push(p + '/' + x);
          });
        })).then(function () {
          if (devPlaces.indexOf(p) !== -1) {   // a house inside a development's folder; a house folder that matched is not looked into
            return Promise.all(names.filter(function (n) { return !nameMatches(n); }).map(function (dev) {
              return dirs(p + '/' + dev).then(function (xs) { xs.filter(nameMatches).forEach(function (x) { out.push(p + '/' + dev + '/' + x); }); });
            }));
          }
        });
      });
    })).then(function () {
      // filed on the wrong drive (3 Crosby Ln, NJ, sits in New York's Building Information): looked for there
      // only when the job's own drive has nothing, and suggested where it is, never moved (Matt, 10-30)
      if (out.length || table !== 'properties' || MK.buildings(row.market)) return null;
      return dirs(NY).then(function (bs) { bs.filter(nameMatches).forEach(function (b) { out.push(NY + '/' + b); }); });
    }).then(function () { return out.slice(0, 5); });
  }

  function save(table, row, folder) {
    var P = global.GVC_PROPS;
    return P.call('/rest/v1/' + table + '?id=eq.' + encodeURIComponent(row.id) + '&version=eq.' + encodeURIComponent(row.version), {
      method: 'PATCH', prefer: 'return=representation', body: JSON.stringify({ drive_folder: folder, folder_state: 'linked' })
    }).then(function (rows) {
      if (!rows || !rows.length) { var e = new Error('Someone else changed this meanwhile. Reload the page and link it again.'); e.conflict = true; throw e; }
      var c = { field: 'drive_folder', old_value: row.drive_folder || null, new_value: folder, source: 'Matt' };
      c[OWNER[table]] = row.id;
      // the folder is saved by now; if only the log entry fails, say so rather than invite a retry that can only conflict
      return P.call('/rest/v1/changes', { method: 'POST', body: JSON.stringify(c) }).then(function () { return rows[0]; }, function (err) {
        var e = new Error('Linked, but the change log didn\'t save (' + err.message + '). The folder is remembered; there\'s nothing to redo.');
        e.linked = true; throw e;
      });
    });
  }

  function open(o) {
    var doc = global.document, D = global.GVC_DRIVE, A = global.GVC_ADDR, esc = global.GVC_ESC;
    return new Promise(function (resolve) {
      var d = doc.createElement('dialog');
      d.className = 'gvc-link';
      d.style.cssText = 'margin:auto;border:1px solid var(--rule);border-radius:10px;padding:22px 24px;max-width:560px;width:calc(100% - 32px);background:var(--paper);color:var(--ink)';
      d.innerHTML = '<h2 style="font-size:22px;margin:0 0 4px">' + (o.row.folder_state === 'broken' ? 'Relink the folder' : 'Link the Drive folder') + '</h2>' +
        '<p class="soft" style="margin:0 0 14px;font-size:13.5px" id="lkWhat"></p><div id="lkList"><p class="soft skel-wait">Looking for the folder…</p></div>' +
        '<form id="lkForm" style="display:flex;gap:8px;margin-top:12px"><input id="lkUrl" type="url" placeholder="Or paste the folder\'s Google Drive link" aria-label="The folder\'s Google Drive link" style="flex:1;min-width:0;font:inherit;font-size:13.5px;padding:7px 10px;border:1px solid var(--rule);border-radius:8px;background:var(--paper);color:var(--ink)"><button type="submit" class="b" id="lkUse">Use link</button></form>' +
        '<p id="lkMsg" role="alert" style="min-height:1.2em;color:var(--danger);font-size:13px;margin:10px 0 0"></p>' +
        '<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px"><button type="button" class="b" id="lkCancel">Cancel</button></div>';
      d.querySelector('#lkWhat').textContent = o.job.name + '. Nothing on Drive is moved or renamed; the workspace just remembers where its folder is.';
      var msg = d.querySelector('#lkMsg'), list = d.querySelector('#lkList');
      var opener = doc.activeElement, saved = false, busy = false;
      var done = function (ok) { d.close(); d.remove(); if (opener && opener.focus) opener.focus(); resolve(ok); };
      // while saving, Cancel and Escape wait: closing early would miss the save and leave the page on an old version
      var lock = function (on) { d.querySelectorAll('#lkUrl, #lkUse, #lkCancel, button[data-i]').forEach(function (b) { b.disabled = on; }); };
      d.querySelector('#lkCancel').addEventListener('click', function () { done(saved); });
      d.addEventListener('cancel', function (e) { e.preventDefault(); if (!busy || saved) done(saved); });
      var pick = function (folder) {
        if (busy) return;   // a double click saves once
        busy = true; lock(true);
        msg.textContent = 'Saving…';
        save(o.table, o.row, folder).then(function () { done(true); }, function (e) {
          msg.textContent = e.message;
          if (e.linked) { saved = true; var c = d.querySelector('#lkCancel'); c.textContent = 'Close'; c.disabled = false; return; }
          busy = false; lock(false);
        });
      };
      // the folder's own Drive link (Share → Copy link, or the address bar) → its path, then saved like a suggestion
      d.querySelector('#lkForm').addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy) return;
        var url = d.querySelector('#lkUrl').value.trim();
        if (!url) { msg.textContent = 'Paste the folder\'s Google Drive link first.'; return; }
        msg.textContent = 'Finding the folder…';
        D.pathOfLink(url).then(pick, function (er) { msg.textContent = er.message; });
      });
      doc.body.appendChild(d);
      d.showModal();

      (D ? D.state() : Promise.resolve('not-connected')).then(function (s) {
        if (s !== 'connected') {
          list.innerHTML = '<p class="soft">Connect Drive (top right) to look for its folder.</p>';
          d.querySelector('#lkUrl').disabled = true; d.querySelector('#lkUse').disabled = true;
          return;
        }
        return suggest(D, A, o.table, o.row).then(function (paths) {
          var sc = o.row.scan || {}, note = {};
          if (typeof sc.candidate === 'string' && sc.candidate) {
            if (paths.indexOf(sc.candidate) === -1) paths = [sc.candidate].concat(paths);
            if (sc.candidateBy === 'ai') note[sc.candidate] = 'AI guess' + (sc.candidateWhy ? ': ' + String(sc.candidateWhy).replace(/\.\s*$/, '') : '') + '. Check it before you pick it.';
          }
          list.innerHTML = paths.length ? '<p class="lbl" style="margin:0 0 8px">Suggestions</p>' + paths.map(function (p, i) {
            return '<button type="button" class="b" style="display:flex;flex-direction:column;align-items:flex-start;width:100%;margin-bottom:6px;white-space:normal;text-align:left" data-i="' + i + '">' + esc(p) +
              (note[p] ? '<span class="soft" style="font-size:12.5px;margin-top:2px">' + esc(note[p]) + '</span>' : '') + '</button>';
          }).join('') : '<p class="soft">No folder with this address turned up. Paste its Drive link below.</p>';
          list.querySelectorAll('button[data-i]').forEach(function (b) { b.addEventListener('click', function () { pick(paths[+b.dataset.i]); }); });
        });
      }).catch(function () { list.innerHTML = '<p class="soft">Couldn\'t look through Drive just now. Paste the folder\'s Drive link below.</p>'; });
    });
  }

  global.GVC_LINK = { open: open, suggest: suggest, save: save };
  if (typeof module === 'object' && module.exports) module.exports = global.GVC_LINK;
})(typeof window !== 'undefined' ? window : globalThis);
