/* ============================================================
   NEAR ASK: what Add a property and Start a development show when what was typed may be something we have already (the rule is near-home.js).
   It names each one found, with a way to open it, and one second button that says ours is a different one. Until that is pressed nothing starts.
   The desktop app asks the same question again, of these and of the folders on Drive, and its stop is drawn here too.

     GVC_NEAR_ASK.load(market, done)  → what is known in that market, or null while it is being read (one light read of each list, then done()).
                                        A list that can't be read is empty: the desktop app looks again before it makes anything
     GVC_NEAR_ASK.found(typed, market, o) → the rows near it (GVC_NEAR.found); o = { dev, own }
     GVC_NEAR_ASK.html(rows, o)       → the question. o = { no: the second button's id (none: the page has one of its own), off: it can't be pressed now, lead: another first line,
                                        again: what the button does besides ("start it") }. A folder that could be this home's (`same`) has a button of its own, data-near-same
     GVC_NEAR_ASK.keys(rows)          → what the press is kept as (different_from, 0108)
   Needs property-library.js, folder-request.js or dev-start.js, places.js, address-aliases.js and near-home.js; styles in assets/css/near-ask.css.
   ============================================================ */
(function (global) {
  'use strict';
  var N = function () { return global.GVC_NEAR; }, known = {};
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function load(market, done) {
    var was = known[market];
    if (was && (!was.data || was.busy || Date.now() - was.at < 60000)) return was.data;   // read again after a minute, and ten seconds after one that failed, so a form left open doesn't ask an old list
    var mine = known[market] = { data: was ? was.data : null, busy: true, at: 0 }, whole = true, home = 'address:core->>address,unit:core->>unit,city:core->>city', m = '&market=eq.' + encodeURIComponent(market), end = '&limit=1000';
    // a thousand rows at a time, to the end
    var get = function (k, path, from) {
      return global.GVC_PROPS.call('/rest/v1/' + path + '&offset=' + (from || 0), { asStored: true }).then(function (r) { r = Array.isArray(r) ? r : []; return r.length < 1000 ? r : get(k, path, (from || 0) + 1000).then(function (x) { return r.concat(x); }); }, function () { whole = false; return (was && was.data && was.data[k]) || []; });   // what was read before stands
    };
    Promise.all([
      get('props', 'properties?select=id,slug,label,stage,kind,side,market,dev_project_id,' + home + m + '&stage=not.is.null&order=id.asc' + end),
      get('pitches', 'pitches?select=id,slug,label,market,outcome,' + home + m + '&order=id.asc' + end),
      get('devs', 'dev_projects?select=id,slug,label,market,status,archived_at,facts' + m + '&order=id.asc' + end),
      get('lines', 'dev_pipeline?select=asana_gid,name,state,dev_project_id,gone_at&state=eq.' + encodeURIComponent(market) + '&gone_at=is.null&dev_project_id=is.null&order=asana_gid.asc' + end),
      get('tasks', 'asana_tasks?select=gid,name,property_id,pitch_id,ignored,side:fields->>Deal%20Side,state:fields->>' + encodeURIComponent('📍 State') + ',rent:fields->>Sale%2FRent,section,completed_at&kind=eq.listing&ignored=is.false&property_id=is.null&order=gid.asc' + end)
    ]).then(function (r) { mine.data = { props: r[0], pitches: r[1], devs: r[2], lines: r[3], tasks: r[4] }; mine.busy = false; mine.at = Date.now() - (whole ? 0 : 50000); done(); });
    return mine.data;
  }
  function found(typed, market, o) {
    var d = (known[market] || {}).data, FR = global.GVC_FOLDER_REQUEST, DS = global.GVC_DEV_START;
    return !d ? [] : N().found(typed, o && o.dev ? Object.assign({}, d, { lines: [] }) : d, Object.assign({ market: market, state: global.GVC_MARKETS.get(market).name, readings: FR && FR.readings,
      streetsOf: DS ? DS.streetsOf : function (v) { return [(v.facts || {}).address, v.label].filter(Boolean); }, sameTown: global.GVC_PLACES.sameTown }, o));
  }
  var KIND = { listing: 'Listing', pitch: 'Pitch', dev: 'Development', line: 'In the New Dev pipeline', task: 'Task in Asana', folder: 'Folder in Drive', project: 'Project in Asana' };
  function href(r) {
    var at = r.key.slice(r.key.indexOf(':') + 1);
    return r.asked ? '?ask=' + encodeURIComponent(at) : r.sort === 'listing' || r.sort === 'pitch' || r.sort === 'dev' ? '../job/?' + r.sort + '=' + encodeURIComponent(r.slug || at) : /^\d+$/.test(at) ? 'https://app.asana.com/0/' + (r.sort === 'project' ? '' : '0/') + at : '';
  }
  function html(rows, o) {
    var n = rows.length, out = '<div class="near-ask"><p class="near-t" id="nearT">' + esc(o.lead || (n === 1 ? 'This may be here already. Is it the same one?' : 'This may be here already. Is it one of these?')) + '</p><ul>';
    out += rows.map(function (r, i) {
      var to = href(r), row = r.row || {}, more = r.sort === 'listing' && row.stage ? ', ' + global.GVC_WS.stageShown(row) : '', away = /^https/.test(to);
      return '<li><span><b>' + esc(r.label) + '</b><small>' + esc(r.asked ? 'Development, being started now' : KIND[r.sort] + more) + '</small></span>' + (to ? '<a class="tap" href="' + esc(to) + '"' + (away ? ' target="_blank" rel="noopener"' : '') + ' aria-label="Open ' + esc(r.label) + (away ? ' in Asana' : '') + '">' + (away ? 'Open in Asana' : 'Open') + '</a>'
        : r.same ? '<button class="b" type="button" data-near-same="' + i + '"' + (o.off ? ' disabled' : '') + '>It’s this home’s: use it</button>' : '') + '</li>';
    }).join('') + '</ul>';
    return !o.no ? out + '</div>' : out + '<button class="b" type="button" id="' + esc(o.no) + '" aria-describedby="nearT"' + (o.off ? ' disabled' : '') + '>' + (n === 1 ? 'No, it’s a different one' : 'No, it’s none of these') + esc(o.again ? ': ' + o.again : '') + '</button></div>';
  }
  function keys(rows) { return (rows || []).map(function (r) { return r.key; }); }
  global.GVC_NEAR_ASK = { load: load, found: found, html: html, keys: keys };
})(window);
