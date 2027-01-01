/* ============================================================
   GUIDE — the "How we name and file" page (workspace/guide/, stage 6, decision 37).

   One card per kind of place: where its name is set in Asana, an example name, the Drive folder it
   lives in, and the folders inside it. Nothing here is typed twice: the example names are written as the
   naming rule writes them (scripts/test-guide.js proves each with GVC_NAME.ruleName), the folder paths come
   from the place-folder table and markets.js's roots, and the trees are the folder standard's layout().

     GVC_GUIDE.CARDS               → [{ id, title, asanaWhere, type, rules: [], examples: [{ name, market,
                                      rental, devHouse, cityHood, projectTitle, path }] }], in the page's order.
                                      The ids are what the Errors lines link to (match-check.js cardOf).
                                     The 'showing' card (stage 10) is a card of words with no folders: plain:true, no type, and examples
                                     of { name: the event's title, where: its Location }.
     GVC_GUIDE.tree(type)          → the standard's folders as indented lines ("Photos", "  1 Raw", ...)
     GVC_GUIDE.PROPERTY_TYPES      → the Property Types Asana offers (decision 17)
     GVC_GUIDE.HOWTOS, howtosFor(view) → the team's other how-tos, and the ones a view of who-sees.js is shown
     GVC_GUIDE.render(el, view)    → draws the cards into el (browser), then scrolls to the card the hash names

   Loads in the browser (window.GVC_GUIDE) and in Node (require). Needs naming.js, drive-rules.js, showing-name.js,
   place-folder.js and markets.js (the page loads them first).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_GUIDE = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  var RULES = inNode ? require('./drive-rules.js') : global.GVC_DRIVE_RULES;
  var PF = inNode ? require('./place-folder.js') : global.GVC_PLACE_FOLDER;
  var MK = inNode ? require('./markets.js') : global.GVC_MARKETS;
  var SHOW = inNode ? require('./showing-name.js') : global.GVC_SHOWING_NAME;

  var PROPERTY_TYPES = ['Co-op', 'Condo', 'Cond-op', 'Townhouse', 'Single Family Home', 'Land', 'Commercial', 'Industrial', 'Mixed Use'];

  /* the rules every place shares, as short sentences (spec 1B, 1C, decisions 17, 23, 75) */
  var COMMON = [
    'Never in the name: the town, a zip code, "Apt." or "Unit", or a neighbourhood tag.',
    'A combined unit is written as one (18/19E, 10BCD). In a folder name the / becomes a space (18 19E).',
    'Empty folders aren\'t required. A new place starts with Photos/1 Raw and Floorplan, and the rest are made when first needed.',
    'Photos: the workspace shows the ones in Selects (the short list). If Selects is empty it shows Finals, and if that is empty too, Edits.',
    'Property Type is exactly one of ' + PROPERTY_TYPES.join(', ') + '.'
  ];

  function pathOf(o) { return PF.placeFolder(o).path; }

  var NJ_DEV = MK.folders('NJ').newdev, FL_DEV = MK.folders('FL').newdev;

  var CARDS = [
    { id: 'nyc-unit', title: 'NYC unit', asanaWhere: 'The listing task\'s name.', type: 'resale',
      rules: ['The building, then the unit after " - ". Avenues and numbered streets are written the team\'s short way (E59, W23).',
        'In Drive it sits in its building\'s folder, then its own unit folder. A townhouse with no unit is the building folder itself.'],
      examples: [{ name: '400 E59 - 3H', market: 'NYC', path: pathOf({ market: 'NYC', type: 'resale', name: '400 E59 - 3H' }) }] },
    { id: 'nj-resale', title: 'NJ resale', asanaWhere: 'The listing task\'s name. The town goes in the task\'s City/Hood field, never in the name.', type: 'resale',
      rules: ['House number, street and its short type (St, Ave, Rd).',
        'In Drive it is filed under its town\'s folder, so a listing with no town in City/Hood can\'t be filed.'],
      examples: [{ name: '401 Brown St', market: 'NJ', cityHood: 'Red Bank', path: pathOf({ market: 'NJ', type: 'resale', name: '401 Brown St', town: 'Red Bank' }) }] },
    { id: 'fl-resale', title: 'FL resale', asanaWhere: 'The listing task\'s name.', type: 'resale',
      rules: ['The building or house, and a unit after " - " when there is one.',
        'Florida resales have their own parent folder, Resale, with each place directly inside it.'],
      examples: [{ name: '102 SE 5th Ave - 8', market: 'FL', path: pathOf({ market: 'FL', type: 'resale', name: '102 SE 5th Ave - 8' }) }] },
    { id: 'rental', title: 'Rental', asanaWhere: 'The task\'s name ends in " (Rental)", and nothing else follows it.', type: 'rental',
      rules: ['In New Jersey a rental has its own Rentals folder.',
        'In New York a rental sits in its building like a sale. In Florida it is filed under Resale.'],
      examples: [
        { name: '84 Diane Dr (Rental)', market: 'NJ', rental: true, path: pathOf({ market: 'NJ', type: 'rental', name: '84 Diane Dr (Rental)' }) },
        { name: '106 CPS - 8A (Rental)', market: 'NYC', rental: true, path: pathOf({ market: 'NYC', type: 'rental', name: '106 CPS - 8A (Rental)' }) }] },
    { id: 'single-build', title: 'Single build', asanaWhere: 'A house inside a development: the house\'s own task, named by its address.', type: 'sfh',
      rules: ['A single house uses its development\'s folder. Don\'t make another folder inside it for the house.',
        'It also holds the build folders (Architecturals & Site Plan, Finishes, Final Renders).'],
      examples: [{ name: '619 Bradley Ave', market: 'NJ', path: pathOf({ type: 'build', devFolder: NJ_DEV + '/619 Bradley Ave' }) }] },
    { id: 'multi-build', title: 'Multi-house build', asanaWhere: 'Each house\'s own task, with its number after the address, like (House 2).', type: 'sfh',
      rules: ['The development has one folder, and each house has its own folder inside it, like House 2.',
        'The number in the name and the number in the folder match.'],
      examples: [{ name: '315 Forman Ave (House 2)', market: 'NJ', devHouse: true, path: pathOf({ type: 'build', devFolder: NJ_DEV + '/315 Forman Ave', house: '2' }) }] },
    { id: 'development', title: 'Multi-unit development', asanaWhere: 'The Asana project\'s title is the development\'s name; its address is the first line of the project description.', type: 'newdev',
      rules: ['The development has one folder in its market\'s New Development folder. Florida\'s are numbered.',
        'Its units have no folders of their own: everything for them is kept in the development\'s folder.'],
      examples: [{ name: '200 E Boca Raton Rd', market: 'FL', projectTitle: 'Le Reve', path: FL_DEV + '/3 - Le Reve' }] }
  ];
  CARDS.forEach(function (c) { c.rules = c.rules.concat(COMMON); });

  /* how a showing is written on the shared calendar (stage 10, decision 68); the Errors page's "Showings we couldn't
     match" links here. A card of words: no folders, so it skips COMMON's folder and Property Type lines. */
  CARDS.push({ id: 'showing', title: 'Showings on the calendar', plain: true, type: null,
    asanaWhere: 'The event on the team\'s shared calendar, not an Asana task.', rules: SHOW.RULES, examples: SHOW.EXAMPLES });

  /* the team's other how-tos, each where it is kept. This file is public: a document that opens for anyone with its link is
     never linked here, only the private folder it sits in. who: the views of who-sees.js that are shown the line (none = all) */
  var HOWTOS = [
    { id: 'open-house', name: 'Open house playbook', where: 'Drive', url: 'https://drive.google.com/file/d/1rxvHaLmjg1jBwbGw8Y3TkA42a8wqTjoK/view',
      what: 'Every piece an open house needs, who approves it and when to start it. Written from 619 Bradley Ave, November 2026.' },
    { id: 'upload', name: 'Putting photos and files in Drive', where: 'Drive', url: 'https://docs.google.com/document/d/1Jz-p2UiJRrkl7ia2xUsp9422TviUn_D08qAmEVFOhoY/view',
      what: 'Step by step, for anyone new to shared drives. Written in 2024.' },
    { id: 'new-person', name: 'Setting up a new person', where: 'Drive folder', url: 'https://drive.google.com/drive/folders/1mjECx_yNG2yVA1Tv3DC56TNkxwJYizUq',
      what: 'The team calendar, the Elliman calendar and email signature, Follow Up Boss training, and the branding launch plan.' },
    { id: 'sops', name: 'The team\'s SOPs', where: 'Asana', url: 'https://app.asana.com/1/1209165478401017/project/1209551036768726', who: ['owner', 'full'],
      what: 'Calendar sync, new employees, footage, website domains and more. Some are still empty. Opens for Jonathan, Karen, Sydney, Ilin and Matt.' }
  ];
  function howtosFor(view) { return HOWTOS.filter(function (h) { return !h.who || h.who.indexOf(view) !== -1; }); }

  function tree(type) {
    var lay = RULES.layout(type), out = [];
    (lay || []).forEach(function (f) {
      out.push(f.name);
      f.children.forEach(function (k) { out.push('  ' + k); });
    });
    return out;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function showingHtml(c) {
    var ex = c.examples.map(function (e) {
      return '<div class="gex"><div class="gname"><b>' + esc(e.name) + '</b></div>' +
        '<div class="gpath" title="What goes in Location">Location: ' + esc(e.where) + '</div></div>';
    }).join('');
    return '<article class="card gcard" id="' + esc(c.id) + '">' +
      '<div class="card-h"><div><h2>' + esc(c.title) + '</h2><p>' + esc(c.asanaWhere) + '</p></div></div>' +
      '<div class="gbody one"><div class="gleft"><h3>Example</h3>' + ex +
        '<h3>The rules</h3><ul class="grules">' + c.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
      '</div></div></article>';
  }

  /* the rules every place shares are said once, on their own card at the top; a place's card lists only its own
     (c.rules still holds both: scripts and tests read the full list) */
  function ownRules(c) { return c.rules.filter(function (r) { return COMMON.indexOf(r) === -1; }); }
  function commonHtml() {
    return '<article class="card gcard" id="every-job"><div class="card-h"><div><h2>Rules for every folder</h2><p>These hold for every kind of place below.</p></div></div>' +
      '<div class="gbody one"><div class="gleft"><ul class="grules">' + COMMON.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></div></div></article>';
  }
  /* folders drawn once: a card whose folders are the same as an earlier card's says so instead of repeating them */
  function sameAs(c) {
    var mine = tree(c.type).join('\n');
    for (var i = 0; i < CARDS.length && CARDS[i] !== c; i++) if (!CARDS[i].plain && tree(CARDS[i].type).join('\n') === mine) return CARDS[i];
    return null;
  }
  function cardHtml(c) {
    if (c.plain) return showingHtml(c);
    var twin = sameAs(c);
    var ex = c.examples.map(function (e) {
      return '<div class="gex"><div class="gname"><b>' + esc(e.name) + '</b>' +
        (e.projectTitle ? '<span class="gnote">the project is titled ' + esc(e.projectTitle) + '</span>' : '') +
        (e.cityHood ? '<span class="gnote">City/Hood: ' + esc(e.cityHood) + '</span>' : '') +
        '<span class="chip">' + esc(e.market) + '</span></div>' +
        '<div class="gpath" title="Where it lives on the shared drive">In Drive: ' + esc(e.path) + '</div></div>';
    }).join('');
    return '<article class="card gcard" id="' + esc(c.id) + '">' +
      '<div class="card-h"><div><h2>' + esc(c.title) + '</h2><p>' + esc(c.asanaWhere) + '</p></div></div>' +
      '<div class="gbody"><div class="gleft">' +
        '<h3>Example</h3>' + ex +
        '<h3>The rules</h3><ul class="grules">' + ownRules(c).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
      '</div><div class="gright"><h3>Folders inside</h3>' +
        (twin ? '<p class="gsame">The same folders as <a class="link" href="#' + esc(twin.id) + '">' + esc(twin.title) + '</a>.</p>'
          : '<ul class="gtree">' + tree(c.type).map(function (l) { return '<li' + (l.charAt(0) === ' ' ? ' class="sub"' : '') + '>' + esc(l.trim()) + '</li>'; }).join('') + '</ul>') +
      '</div></div></article>';
  }

  /* after the cards draw: the card the hash names scrolls into view and is marked; any other hash does nothing */
  function goToHash() {
    var doc = global.document, id = String(global.location.hash || '').replace(/^#/, ''), el = id && doc.getElementById(id);
    doc.querySelectorAll('.gcard.on').forEach(function (n) { n.classList.remove('on'); });
    if (!el || !el.classList.contains('gcard')) return;
    el.classList.add('on');
    el.scrollIntoView({ block: 'start' });
  }

  function howtosHtml(view) {
    return '<article class="card gcard" id="how-tos"><div class="card-h"><div><h2>Other how-tos</h2><p>Kept in Drive and Asana.</p></div></div><ul class="ghow">' +
      howtosFor(view).map(function (h) { return '<li><a class="link" href="' + esc(h.url) + '" target="_blank" rel="noopener">' + esc(h.name) + '</a><span class="chip">' + esc(h.where) + '</span><p>' + esc(h.what) + '</p></li>'; }).join('') + '</ul></article>';
  }

  function render(el, view) {
    el.innerHTML = howtosHtml(view) + commonHtml() + CARDS.map(cardHtml).join('');
    goToHash();
    global.addEventListener('hashchange', goToHash);
  }

  return { CARDS: CARDS, HOWTOS: HOWTOS, howtosFor: howtosFor, tree: tree, render: render, PROPERTY_TYPES: PROPERTY_TYPES };
});
