/* ============================================================
   Browser tests for the job page's database cards (Slice 3, Task 7):
   facts, agents, archive, change-log notes, development ticks, pitch view.
   Supabase and the desktop helper are mocked by request interception
   (made-up rows and names; nothing real). Every save_job call is captured.

     BASE=http://127.0.0.1:8096 node scripts/test-job-page.js
   ============================================================ */
'use strict';
require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');   // the words below hold fixed dates, so the day is fixed too

const { chromium } = require('playwright');
const SJ = require('../assets/js/sheet-job.js');
const ST = require('../assets/js/piece-stale.js');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const iso = d => new Date(d).toISOString();
const NOW = Date.now();
const ymd = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };

function rowsFor() {
  return {
    properties: [
      { id: 'p1', slug: '100-example-st-4a', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 7,
        // stage 5: price, beds, baths, half baths, sq ft, original price and description are read-only here (Elliman and Asana hold them);
        // zip and rooms are editable and hold a Matt value over Asana's, with a doc value as a third source
        core: { address: '100 Example St', unit: '4A', neighborhood: 'Testville', propertyType: 'Co-op', price: 2250000, beds: 3, baths: 3, halfBaths: 1, sqft: 1500,
          originalPrice: 2500000, description: 'Bright corner home', zip: '10001', rooms: 6,
          suggestedAgentIds: ['john-gasdaska', 'katie-cook'],
          facts: {
            price: { value: 2250000, source: 'DE', bySource: { DE: 2250000, Asana: 2300000 } },
            beds: { value: 3, source: 'Asana', bySource: { Asana: 3 } },
            baths: { value: 3, source: 'DE', bySource: { DE: 3 } },
            halfBaths: { value: 1, source: 'DE', bySource: { DE: 1 } },
            sqft: { value: 1500, source: 'Asana', bySource: { Asana: 1500 } },
            originalPrice: { value: 2500000, source: 'Asana', bySource: { Asana: 2500000 } },
            description: { value: 'Bright corner home', source: 'Asana', bySource: { Asana: 'Bright corner home' } },
            zip: { value: '10001', source: 'Matt', bySource: { Asana: '10002', Matt: '10001', doc: '10003' } },
            rooms: { value: 6, source: 'Matt', bySource: { Asana: 5, Matt: 6, doc: 7 } }
          } },
        de: { price: 2250000, beds: 4, baths: 3 }, de_listing_id: '9001', drive_folder: 'GVC - New York/Building Information/100 Example St/4A', folder_state: 'linked',
        asana_gid: '1201', asana: { gid: '1201', permalink: 'https://app.asana.com/0/1/1201', status: 'Active', stageFromStatus: 'Live', pointPerson: 'JG/KC/CB', checklist: [
          { block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn: '2026-10-12', who: 'Ayuen' }, { name: 'Brand Floor Plan', done: false },
            { name: 'Advertising Spots', done: true, doneOn: '2026-10-13' }, { name: 'Send Just Listed Email', done: false }] }] },
        match: { list: [], dismissed: {} },
        details_doc: { file: '100 Example St 4A details.docx', size: 1234, modified: '2026-10-10T10:00:00.000Z', readAt: '2026-10-11T09:00:00.000Z', found: ['price'] },
        photo_hero: 'Photos/Edited/03.jpg', photo_order: ['Photos/Edited/03.jpg', 'Photos/Edited/99.jpg'],
        scan: { weeks: [], found: {}, scannedAt: iso(NOW - 0.4 * 864e5), folderUrl: 'https://drive.google.com/drive/folders/FOLDER1',
          pieces: { showsheet: [{ name: 'Showsheet - 100 Example St 4A - 2026-10-12.pdf', modified: '2026-10-12T10:00:00.000Z', archived: false, url: 'https://drive.google.com/file/d/SS1/view' }],
            floorplan: [{ name: 'Floorplan - 100 Example St 4A v2.pdf', modified: '2026-10-09T10:00:00.000Z', archived: false, url: 'https://drive.google.com/file/d/FP2/view' },
              { name: 'ref v9.pdf', modified: '2026-10-08T10:00:00.000Z', archived: false, design: true, url: null }] },
          health: { notes: [{ code: 'pieceAtTop', text: 'A brochure file sits loose at the top of the folder. The standard keeps it in its own folder.' }],
            counts: { photos: { edited: 6, staged: 1, print: 0, web: 0, raw: 2 }, looseTop: 1 } },
          detailsDoc: { name: '100 Example St 4A details.docx', size: 1234, modified: '2026-10-10T10:00:00.000Z' } } },
      { id: 'p2', slug: '20-sample-ave-7b', label: '20 Sample Ave 7B', kind: 'sale', market: 'NYC', stage: 'Archived', stage_source: 'Matt', version: 2,
        core: { address: '20 Sample Ave', unit: '7B', agentIds: ['katie-cook', 'gone-agent'], agentsConfirmed: { from: ['katie-cook'], on: '2026-09-01', by: 'Matt Bloomfield' } },
        folder_state: 'unlinked', asana_gid: '1202', asana: { gid: '1202', stageFromStatus: 'Live', pointPerson: 'KC' } },
      { id: 'p3', slug: 'evil', label: 'e', kind: 'sale', market: 'FL', stage: 'Prep', stage_source: 'seed', version: 1,
        core: { address: '<img src=x onerror="window.__xss=1">', unit: '"><b>', agentIds: ['<img src=y onerror="window.__xss=2">'],
          facts: { headline: { value: '<script>window.__xss=3</script>', source: 'Matt', bySource: { Matt: '<script>window.__xss=3</script>' } } } },
        folder_state: 'linked', drive_folder: 'q' },
      // a library-only listing: no Elliman link, no Asana task; its baths come from the details doc only
      { id: 'p4', slug: '30-first-ave-2c', label: '30 First Ave 2C', kind: 'sale', market: 'NYC', stage: 'Prep', stage_source: 'Matt', version: 4,
        core: { address: '30 First Ave', unit: '2C', baths: 2, facts: { baths: { value: 2, source: 'doc', bySource: { doc: 2 } } } }, folder_state: 'unlinked' },
      // a unit in a building that holds facts: it holds none of its own (inherits by reading), another overrides one
      { id: 'p5', slug: '40-sample-blvd-3a', label: '40 Sample Blvd 3A', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 2, place_id: 'pl5',
        core: { address: '40 Sample Blvd', unit: '3A', propertyType: 'Condo' }, folder_state: 'unlinked' },
      { id: 'p6', slug: '40-sample-blvd-9c', label: '40 Sample Blvd 9C', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 5, place_id: 'pl5',
        core: { address: '40 Sample Blvd', unit: '9C', propertyType: 'Condo', petPolicy: 'Cats only',
          facts: { petPolicy: { value: 'Cats only', source: 'Matt', bySource: { Matt: 'Cats only' } } } }, folder_state: 'unlinked' },
      // an NJ house: its place has no building; an NYC townhouse whose place does
      { id: 'p7', slug: '5-shore-rd', label: '5 Shore Rd', kind: 'sale', market: 'NJ', stage: 'Live', stage_source: 'Asana', version: 1, place_id: 'pl7',
        core: { address: '5 Shore Rd', propertyType: 'Single family' }, folder_state: 'unlinked' },
      { id: 'p8', slug: '12-row-st', label: '12 Row St', kind: 'sale', market: 'NYC', stage: 'Live', stage_source: 'Asana', version: 1, place_id: 'pl8',
        core: { address: '12 Row St', propertyType: 'Townhouse' }, folder_state: 'unlinked' }
    ],
    places: [
      { id: 'pl5', building_id: 'b1', buildings: { id: 'b1', key: '40 sample blvd', label: '40 Sample Blvd', version: 3, facts: { petPolicy: 'No pets', storage: 'Cage in the basement' } } },
      { id: 'pl7', building_id: null, buildings: null },
      { id: 'pl8', building_id: 'b2', buildings: { id: 'b2', key: '12 row st', label: '12 Row St', version: 1, facts: {} } }
    ],
    building_changes: [{ id: 'bc1', building_id: 'b1', at: iso(NOW - 5 * 864e5), field: 'petPolicy', old_value: null, new_value: 'No pets', asked_by: 'Ops Manager' }],
    asana_writes: [],
    pitches: [{ id: 'q1', slug: '90-pitch-st-11b', label: '90 Pitch St 11B', market: 'NYC', pitched_on: '2026-08-04', outcome: 'open', version: 3,
      asana_gid: '1301', core: { address: '90 Pitch St', unit: '11B', suggestedAgentIds: ['elyse-gutman'] }, folder_state: 'linked', drive_folder: 'z' }],
    dev_projects: [{ id: 'd1', slug: '619-example-ave', label: '619 Example Ave', market: 'NJ', version: 4, folder_state: 'linked', drive_folder: 'v', asana_project_gid: '1300',
      milestones: { agreement: { done: true, on: '2026-01-10', source: 'Matt' }, landClosed: { done: true, on: '2026-02-01', asanaGid: 'g1', confirmedBy: 'Matt Bloomfield' } },
      asana_map: {}, milestone_hints: [],
      next_milestone: { key: 'permits', dueOn: ymd(NOW + 12 * 864e5), slips: { g1: { count: 2, days: 9 } } },
      schedule: { tasks: [
        { gid: 't1', name: 'Groundbreaking', section: 'Construction', milestone: true, dueOn: ymd(NOW - 90 * 864e5), completed: true, link: 'https://app.asana.com/0/1/t1' },
        { gid: 't2', name: 'Site Work', section: 'Construction', completed: false },
        { gid: 'w1', name: 'Excavation', parentGid: 't2', startOn: ymd(NOW - 80 * 864e5), dueOn: ymd(NOW - 75 * 864e5), completed: true, deps: [] },
        { gid: 'w2', name: 'Roofing', parentGid: 't2', startOn: ymd(NOW - 30 * 864e5), dueOn: ymd(NOW - 5 * 864e5), completed: false, deps: ['w1'] },
        { gid: 'w3', name: 'Stairs', parentGid: 't2', startOn: ymd(NOW + 2 * 864e5), dueOn: ymd(NOW + 9 * 864e5), completed: false, deps: ['w2'] },
        { gid: 't3', name: 'Cleanup', section: 'Closeout', completed: false }] } }],
    dev_budgets: [{ dev_project_id: 'd1', sheet_id: '1_exampleSheetId0123456789', version: 2, synced_at: iso(NOW - 3600e3), error: null, budget: {
      title: 'Pro-forma 619 Example Ave',
      lines: [{ name: 'Architect', estimate: 10000, actual: 6000, upgrade: false }, { name: 'Lumber', estimate: 40000, actual: 52500, upgrade: false },
        { name: 'Landscaping', estimate: null, actual: null, upgrade: false }, { name: 'Pool', estimate: 30000, actual: null, upgrade: true }],
      sheetTotal: { estimate: 50000, actual: 60000, remaining: -10000 },
      payments: [{ date: '2026-05-20', category: 'Lumber', vendor: 'Example Lumber', description: 'Deposit', amount: 52500, status: 'Paid', receipt: false },
        { date: '2025-12-16', category: 'Architect', vendor: 'Example Design', description: 'Permit set', amount: 6000, status: 'Paid', receipt: true }] } }],
    floorplans: [{ id: 'f1', property_id: 'p1', version: 3, layout: 'current', note: 'Move the kitchen door', asked_by: 'Katie Cook', created_at: iso(NOW - 2 * 864e5) }],
    changes: [
      { id: 'c1', property_id: 'p1', at: iso(NOW - 3 * 864e5), field: 'beds', old_value: 3, new_value: 4, source: 'Matt', no_rebuild: true },
      { id: 'c2', property_id: 'p1', at: iso(NOW - 2 * 864e5), field: null, note: 'Katie says the price drops Friday', asked_by: 'Katie Cook', source: 'Matt' },
      { id: 'c3', property_id: 'p1', at: iso(NOW - 864e5), field: 'agentIds', old_value: [], new_value: ['katie-cook'], source: 'Matt' }
    ]
  };
}

/* A fake GVC_DRIVE served in place of assets/js/drive.js: a made-up job folder, deliberately RAW
   (paperwork loose at the top, an Offers folder, paperwork files inside Marketing and Photos), so the
   page's own filtering is what keeps paperwork names off the page. One file never arrives. */
const FAKE_DRIVE = `(function () {
  var cfg = window.__FAKE_DRIVE || {};
  var PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), function (c) { return c.charCodeAt(0); });
  function f(name, day, size) { return { name: name, kind: 'file', size: size || 1000, modified: '2026-10-' + day + 'T10:00:00.000Z' }; }
  function d(name, children) { return { name: name, kind: 'directory', children: children }; }
  var tree = d('4A', [
    f('Exclusive - Jane Client.pdf', '02'), f('Brochure draft.pdf', '03'), f('100 Example St 4A details.docx', '10', 1234),
    d('Offers', [f('Offer from Jane Client.pdf', '05')]), d('Docs', [f('Contract.pdf', '01')]),
    d('Marketing', [f('Offer from Jane Client.pdf', '06'), d('Showsheet', [f('Showsheet - 100 Example St 4A - 2026-10-12.pdf', '12'),
      d('Archive', [f('Showsheet - 100 Example St 4A - 2026-09-14.pdf', '01')])])]),
    d('Floorplan', [d('v1', [f('Floorplan - 100 Example St 4A.pdf', '04')]), d('v2', [f('Floorplan - 100 Example St 4A v2.pdf', '09'), f('Floorplan unbranded v2.pdf', '09'), f('Floorplan unbranded v2 - 1ST FLOOR.png', '09'), f('Floorplan unbranded v2 - 2ND FLOOR.png', '09')])]),
    d('Video', [f('GVC Video Clips.m4v', '05'), f('GVC Video Clips.m4v.xmpses.xmp', '11'), f('desktop.ini', '11')]),
    d('Photos', [d('Edited', ['01', '02', '03', '04', '05', '06'].map(function (n) { return f(n + '.jpg', '08'); }).concat([f('Signed contract Jane Client.jpg', '08'), f('Thumbs.db', '12'), f('._01.jpg', '12'), f('03.jpg.xmp', '12')])),
      d('Staged', [f('03.jpg', '09')]), d('Raw', [f('IMG_1.CR3', '07'), f('IMG_2.CR3', '07')])])
  ]);
  if (cfg.numbered) tree.children.filter(function (c) { return c.name === 'Photos'; })[0].children = [d('2 Edits', ['01', '02', '03', '04', '05'].map(function (n) { return f(n + '.jpg', '08'); })),
    d('6 Selects', [f('s1.jpg', '09'), f('s2.jpg', '09')]), d('1 Raw', [f('IMG_9.CR3', '07')])];
  if (cfg.many) tree.children.filter(function (c) { return c.name === 'Photos'; })[0].children = [d('Edited', Array.from({ length: 14 }, function (x, i) { return f('p' + (10 + i) + '.jpg', '08'); }))];
  if (cfg.stagedOnly) tree.children.filter(function (c) { return c.name === 'Photos'; })[0].children = [d('Staged', [f('03.jpg', '09')]), d('Raw', [f('IMG_1.CR3', '07')])];
  if (cfg.noSheet) tree.children = tree.children.filter(function (c) { return c.name !== 'Marketing'; });
  if (cfg.openHouse) tree.children.filter(function (c) { return c.name === 'Marketing'; })[0].children.push(d('Open House', [f('notes.md', '14'), f('buydown-report.pdf', '15'),
    d('Trifold', [f('Trifold v2.pdf', '14'), f('Trifold (small) v2.pdf', '16'), f('preview.png', '14'), d('Archive', [f('Trifold v1.pdf', '13')])]),
    d('E-invite draft', [f('email.html', '15'), f('E-invite for compliance.pdf', '12')])]));
  if (cfg.design) tree.children.filter(function (c) { return c.name === 'Floorplan'; })[0].children.push(d('Design', [f('cubicasa.png', '20'), f('architect.pdf', '22'), f('Signed contract plan.pdf', '22')]));
  if (cfg.files) (function () {   // the files on the page (part 12b): private names in shown folders, a long folder, a folder read only when opened
    var T = 'https://lh3.googleusercontent.com/', top = function (n) { return tree.children.filter(function (c) { return c.name === n; })[0]; };
    var pic = function (n, day) { var x = f(n, day); x.thumb = T + encodeURIComponent(n) + '=s220'; return x; };
    top('Photos').children = [d('5 Finals', Array.from({ length: 30 }, function (x, i) { return pic('Room ' + (i + 1) + '.jpg', '08'); }).concat([pic('Newest <b>one</b>.jpg', '20'), pic('Invoice 4471.jpg', '21'), f('Price List.xlsx', '21')])),
      d('1 Raw', [f('IMG_1.CR3', '07')]), d('Deep', [d('Deeper', [])])];
    top('Photos').children[2].children[0].more = true;
    tree.children.push(d('Brochure', [pic('Room 1 plan.pdf', '09'), f('Smith POF.pdf', '10'), f('Seller Net Sheet.pdf', '13'), d('Smith CMA', [pic('Room 1.jpg', '14')])]), d('Pitch', [f('Jane Client deck.pdf', '10')]));
    if (cfg.odd) {   // names Drive allows: a slash, a quote, HTML, two folders of one name, and folders whose files are all held
      top('Photos').children.push(d('10/12 shoot', [pic('Slash.jpg', '11')]), d('Final', [pic('First.jpg', '11')]), d('Final', [pic('Second.jpg', '12')]), d('"<i>Ω</i>\\'s', [pic('Marks.jpg', '12')]), Object.assign(d('Twin', []), { more: true }), Object.assign(d('Twin', []), { more: true }));
      tree.children.push(d('Signage', [f('Signed permit.pdf', '10')]));
      top('Photos').children[0].children.push(pic('A very long photo name from the photographer that goes on 100 Example Street Apartment 4A final v2.jpg', '22'));
    }
    window.__deep = [pic('Terrace.jpg', '11'), f('Seller Report.pdf', '11')];
  })();
  if (cfg.html) tree.children.filter(function (c) { return c.name === 'Video'; })[0].children.push(f('Video page - 100 Example St 4A.html', '13'), f('Video - 100 Example St 4A.wmv', '12'));   // a web page is no video, and a browser can't open the other
  if (cfg.noSheet) (function cut(n) { n.children = (n.children || []).filter(function (c) { return c.name !== 'Showsheet'; }); n.children.forEach(cut); })(tree);
  // Drive through Google: every file and folder carries its real Drive link
  if (cfg.web) (function link(n) { n.url = 'https://drive.google.com/' + (n.kind === 'directory' ? 'drive/folders/' : 'file/d/') + encodeURIComponent(n.name) + (n.kind === 'directory' ? '' : '/view'); (n.children || []).forEach(link); })(tree);
  var log = window.__driveLog ={ tree: 0, list: [], read: [], fin: [], inflight: 0, max: 0 };
  function find(path) {
    var node = tree;
    String(path).split('/').filter(Boolean).forEach(function (seg) {
      node = node && (node.children || []).filter(function (c) { return c.name === seg; })[0];
    });
    return node;
  }
  window.GVC_DRIVE = {
    supported: function () { return true; },
    state: function () { return Promise.resolve(cfg.state || 'connected'); },
    connect: function () { return Promise.resolve([]); }, reconnect: function () { return Promise.resolve(true); },
    list: function () { return Promise.resolve([]); },
    listFinishes: function (folder, sub) { log.fin.push(sub); return Promise.resolve(((cfg.finishes || {})[sub]) || []); },
    // cfg.treeHold: the folder read lands only when the test calls window.__releaseTree() (the redraw tests open a menu first;
    // a timer here lost the race on a busy machine); cfg.noPlan: the live tree has no Floorplan folder; cfg.noDoc: no details doc
    tree: function () {
      log.tree++;
      var t = JSON.parse(JSON.stringify(tree));
      if (cfg.noDrive) { var no = new Error(window.GVC_MARKETS.driveAccess(cfg.noDrive)); no.name = 'NoDriveError'; return Promise.reject(no); }
      if (cfg.refused) return Promise.reject(new Error('Drive said no.'));
      if (cfg.broken) t = { broken: true };
      if (cfg.noDoc) t.children = t.children.filter(function (c) { return !/docx$/.test(c.name); });
      if (cfg.noPlan) t.children = t.children.filter(function (c) { return c.name !== 'Floorplan'; });
      if (!cfg.treeHold) return Promise.resolve(t);
      return new Promise(function (res) {
        var held = window.__treeHeld = window.__treeHeld || [];
        held.push(function () { res(t); });
        window.__releaseTree = function () { while (window.__treeHeld.length) window.__treeHeld.shift()(); };
      });
    },
    // Add files (part 37): the test sets window.__piece to what the folder holds; held() is the page's own rule, tried here on every name
    pieceFolder: function (folder, spec) {
      log.piece = (log.piece || 0) + 1;
      if (window.__pieceFail) return Promise.reject(new Error(typeof window.__pieceFail === 'string' ? window.__pieceFail : 'Google Drive answered 500.'));
      var P = JSON.parse(JSON.stringify(window.__piece || { state: 'none' })), held = { private: 0, other: 0 };
      P.jobUrl = 'https://drive.google.com/drive/folders/JOB';
      if (P.files) P.files = P.files.filter(function (x) { var w = spec.held(x.name); if (w) held[w]++; return !w; });
      return new Promise(function (ok) { setTimeout(function () { ok(Object.assign({ held: held, loose: 0 }, P)); }, window.__pieceWait || 0); });
    },
    listJob: function (folder, sub) {
      log.list.push(sub);
      if (/Deeper$/.test(sub)) return window.__deepFail ? Promise.reject(new Error('Google Drive answered 500.')) : new Promise(function (ok) { setTimeout(ok, window.__deepWait || 0); }).then(function () { return window.__deep.map(function (x) { return Object.assign({ url: 'https://drive.google.com/file/d/' + encodeURIComponent(x.name) + '/view' }, x); }); });
      var n = find(sub);
      if (!n || n.kind !== 'directory') { var e = new Error('not found'); e.name = 'NotFoundError'; return Promise.reject(e); }
      return Promise.resolve(n.children.map(function (c) { return { name: c.name, kind: c.kind, size: c.size, modified: c.modified }; }));
    },
    readJobFile: function (folder, path) {
      log.read.push(path);
      if (path === (cfg.slow || 'Photos/Edited/05.jpg')) return new Promise(function () {});
      log.inflight++; log.max = Math.max(log.max, log.inflight);
      return new Promise(function (res) {
        setTimeout(function () {
          log.inflight--;
          res(/docx$/.test(path) ? new File([new Uint8Array([80, 75, 3, 4])], path) : new File([PNG], path.split('/').pop(), { type: 'image/png' }));
        }, 60);
      });
    }
  };
})();`;
/* mammoth: the CDN is never asked (SRI would refuse a fake body anyway); an init script stands in for it */
const DOC_HTML = '<p>100 Example St - 4A</p><table><tr><td>Price</td><td>$2,350,000</td></tr><tr><td>Maintenance/CC</td><td>$1,900/mo</td></tr></table>';
const MAMMOTH_URL = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';

async function open(browser, opts) {
  const ctx = await browser.newContext(opts.phone ? { viewport: { width: 375, height: 812 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 } : process.env.SHOTS ? { deviceScaleFactor: 2 } : {});
  if (opts.drive) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [], saves = [], writes = [], bsaves = [], ssaves = [], reads = [], asks = [], fixes = [], urls = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
  if (!opts.firstVisit) await page.addInitScript(() => localStorage.setItem('gvc.collapse.all', 'open'));   // every card open: these tests read inside them (firstVisit: the page's own defaults)
  await page.addInitScript(() => { delete window.showDirectoryPicker; });
  if (opts.init) await page.addInitScript(opts.init);
  await page.route(MAMMOTH_URL, r => r.abort());
  // listing photos: opts.photos = the ones whose small copy exists; every other photo, ours or Elliman's, is a 404
  if (opts.photos) await page.route(u => /\/public\/covers\/|^https:\/\/media\.elliman\.com\//.test(u.href), async r => {
    const has = await page.evaluate(l => l.reduce((a, c) => a.concat([240, 480, 960].map(w => GVC_PHOTO.src(c, w))), []), opts.photos).catch(() => []);
    return has.includes(r.request().url()) ? r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }) : r.fulfill({ status: 404, body: '' });
  });
  if (opts.noSheetJob) await page.route('**/assets/js/sheet-job.js', r => r.abort());
  if (opts.noShell) await page.route('**/assets/js/workspace-shell.js', r => r.abort());
  if (opts.staleThrows) await page.route('**/assets/js/piece-stale.js', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.GVC_STALE = { stale: function () { throw new Error("bad record"); }, words: function () { return ""; } };' }));
  if (opts.drive) {
    await page.addInitScript(([cfg, html, timeoutMs]) => {
      window.__FAKE_DRIVE = cfg;
      window.GVC_JP_TIMEOUT_MS = timeoutMs;
      window.__mammothCalls = 0;
      window.mammoth = { convertToHtml: () => { window.__mammothCalls++; return Promise.resolve({ value: html }); } };
    }, [opts.drive, opts.docHtml || DOC_HTML, opts.timeoutMs || 300]);
    await page.route('**/assets/js/drive.js', r => r.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_DRIVE }));
  }
  const T = opts.rows || rowsFor();
  await page.route('**/rest/v1/**', async r => {
    const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, ''), m = r.request().method();
    reads.push(m + ' ' + table);
    urls.push(table + u.search);   // the whole request, for the checks that must prove what was asked for (the answers below look at eq. only)
    if ((opts.abortTables || []).indexOf(table) !== -1) return r.abort();
    if ((opts.refuseTables || []).indexOf(table) !== -1) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"no"}' });   // a read that fails at once (a dropped one is tried again for 5.5 seconds)
    if (table === 'properties' && m === 'GET' && /section:asana->>section/.test(decodeURIComponent(r.request().url()))) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T.properties.filter(p => decodeURIComponent(r.request().url()).includes('id=eq.' + p.id + '&')).map(p => ({ stage: p.stage, section: (p.asana || {}).section || null }))) });   // the one read that names a value inside a column
    if (opts.readAborted && table === 'properties') return r.abort();   // the connection drops mid-read
    if (opts.readRefused && table === 'properties') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'The library said no to that.' }) });
    // stage 8: an agent or an ops manager is scoped to their own state, so the stub gives them New York unless a test says otherwise
    if (table === 'members') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify((opts.members || [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }]).map(m => (m.role === 'team' || m.role === 'ops') && !m.market && !m.markets ? Object.assign({ market: 'NYC' }, m) : m)) });
    if (table === 'my_roster_id') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.rosterId === undefined ? null : opts.rosterId) });
    if (table === 'streeteasy' && m === 'GET' && opts.streeteasyFail) return r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'relation "public.streeteasy" does not exist' }) });
    if (table === 'streeteasy' && m !== 'GET' && opts.streeteasyRefused) { writes.push(m + ' ' + table + ' ' + (r.request().postData() || '')); return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: 'new row violates row-level security policy for table "streeteasy"' }) }); }
    // stage 11d: the lead counts (0038): a read that can be made to fail, and the function the page calls to read the places (a POST that is no write)
    if (/^lead_/.test(table) && (opts.failTables || []).indexOf(table) !== -1) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
    if (table === 'lead_door_names') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(T.lead_door_names || []) });
    if (table === 'documents' && opts.documentsFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'column documents.built_from does not exist' }) });
    if (table === 'save_building') {
      const body = JSON.parse(r.request().postData() || '{}');
      bsaves.push(body);
      if (opts.buildingNotAllowed) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'not allowed' }) });
      if (opts.buildingConflict) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'conflict' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: body.p_id, version: 99 }) });
    }
    if (table === 'save_deal_sellers') {   // stage 7: the seller and attorney card (0031)
      const body = JSON.parse(r.request().postData() || '{}');
      ssaves.push(body);
      if (opts.rpcSlow) await new Promise(res => setTimeout(res, opts.rpcSlow));
      if (opts.sellerNotAllowed) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'not allowed' }) });
      if (opts.sellerConflict) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'conflict' }) });
      const cur = (T.deal_sellers || []).find(x => x.property_id === body.p_property);
      if (cur) Object.assign(cur, body.p_set, { version: cur.version + 1 }); else (T.deal_sellers = T.deal_sellers || []).push(Object.assign({ property_id: body.p_property, version: 1 }, body.p_set));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 1 }) });
    }
    if (table === 'ask_stage' || table === 'ask_forward' || table === 'ask_house') {   // R3 (0043): the one call "Take it off the market" makes; the answer is the row it added (a made-up asker)
      const body = JSON.parse(r.request().postData() || '{}');
      asks.push(body);
      if (opts.askFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: opts.askFail }) });
      const row = { id: 'sw' + asks.length, property_id: body.p_id, field: 'stage', asana_field: 'Listing Status', value: body.p_move, asked_by: 'Avery Sample', status: 'waiting', error: null, asked_at: new Date().toISOString(), done_at: null };
      if (table === 'ask_forward') Object.assign(row, { stage_on: body.p_on, stage_from: body.p_from });   // 0075
      (T.asana_writes = T.asana_writes || []).unshift(row);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
    }
    if (table === 'ask_fix') {   // R9 (0051): the dates form's one call; the answer is the row it added
      const body = JSON.parse(r.request().postData() || '{}');
      fixes.push(body);
      if (opts.rpcSlow) await new Promise(res => setTimeout(res, opts.rpcSlow));
      if (opts.fixFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: opts.fixFail }) });
      const row = { id: 'fx' + fixes.length, property_id: body.p_id, field: 'fix', asana_field: 'Dates and links', value: body.p_set, asked_by: 'Owner Sample', status: 'waiting', error: null, seen: null, asked_at: new Date().toISOString(), done_at: null };
      (T.asana_writes = T.asana_writes || []).unshift(row);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
    }
    if (table === 'ask_step' || table === 'undo_step' || table === 'ask_listing_step') {   // 0070, 0099: a finished step ticked in Asana, or the tick taken back
      const body = JSON.parse(r.request().postData() || '{}'), all = T.asana_writes = T.asana_writes || [];
      writes.push('POST ' + table + ' ' + JSON.stringify(body));
      if (opts.stepFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: opts.stepFail }) });
      const was = all.find(x => x.id === body.p_write), undo = table === 'undo_step';
      const row = { id: 'st' + (all.length + 1), property_id: undo ? was.property_id : body.p_listing || null, dev_project_id: undo ? was.dev_project_id : body.p_dev || null, task_gid: undo ? was.task_gid : body.p_gid, field: 'step', value: { done: !undo },
        asana_field: undo ? was.asana_field : body.p_listing ? T.properties.find(x => x.id === body.p_listing).asana.checklist.flatMap(b => b.steps).find(x => x.gid === body.p_gid).name : T.dev_projects[0].schedule.tasks.find(x => x.gid === body.p_gid).name, asked_by: 'Owner Sample', status: 'waiting', error: null, seen: undo ? was.seen : null, asked_at: new Date().toISOString(), done_at: null };
      all.unshift(row);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
    }
    if (table === 'mark_files' || table === 'cancel_file_mark') {   // 0096: Add files' two calls
      const body = JSON.parse(r.request().postData() || '{}'), all = T.file_marks = T.file_marks || [];
      writes.push('POST ' + table + ' ' + JSON.stringify(body));
      if (opts.markFail) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: opts.markFail }) });
      if (table === 'cancel_file_mark') { const c = all.find(x => x.id === body.p_id); if (c.status === 'working') Object.assign(c, { status: 'failed', done_at: new Date().toISOString(), error: 'Stopped partway. Some files may have moved: look in the folder and its Archive.' }); else c.status = 'cancelled'; return r.fulfill({ status: 200, contentType: 'application/json', body: 'true' }); }
      const row = { id: 'fm' + (all.length + 1), property_id: body.p_property, tool: body.p_tool, status: 'waiting', result: null, error: null, asked_name: 'Matt Bloomfield', asked_at: new Date().toISOString(), done_at: null };
      all.unshift(row);
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
    }
    if (table === 'folder_also') {   // 0096: the other open job on this listing's folder; a POST that is no write
      const b = JSON.parse(r.request().postData() || '{}'), me = T.properties.find(x => x.id === b.p_property) || {}, o = T.properties.find(x => x.id !== me.id && x.drive_folder === me.drive_folder && x.side !== 'buy' && ['Archived', 'Sold', 'Rented'].indexOf(x.stage) === -1 && !(x.stage === 'Off market' && x.kind === me.kind));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me.drive_folder && o ? o.label : null) });
    }
    if (table === 'asks_of' && opts.asksWait) await opts.asksWait;
    if (table === 'asks_of' && opts.asksDown && opts.asksDown()) return r.abort('failed');
    if (table === 'asks_of') return r.fulfill({ status: opts.asksFail ? 500 : 200, contentType: 'application/json', body: JSON.stringify(opts.asksFail ? { message: 'down' } : T.piece_asks || []) });   // 0097: a POST that is no write
    if (table === 'asks_word') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.askWord || 'off') });   // 0098: a POST that is no write
    if (table === 'press_ask' || table === 'want_ask') {
      const b = JSON.parse(r.request().postData() || '{}'), a = (T.piece_asks || []).find(x => x.id === b.p_id), me = ((opts.members || [])[0] || {}).name || 'Matt Bloomfield', at = new Date().toISOString();
      writes.push('POST ' + table + ' ' + JSON.stringify(b));
      if (table === 'want_ask') Object.assign(a, { unwanted_at: b.p_wanted ? null : at, unwanted_name: b.p_wanted ? null : me });
      else a.task.press = { action: b.p_action, by: me, at, state: 'waiting', say: null };
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ask: a }) });
    }
    if (table === 'ask_piece' || table === 'work_piece_ask') {
      const b = JSON.parse(r.request().postData() || '{}'), all = T.piece_asks = T.piece_asks || [], at = new Date().toISOString(), me = ((opts.members || [])[0] || {}).name || 'Matt Bloomfield';
      const out = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      writes.push('POST ' + table + ' ' + JSON.stringify(b));
      if (opts.askHold) { const h = opts.askHold; await h(table); }
      if (opts.askDrop && !opts.askDropped) { opts.askDropped = true; return r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"The line dropped."}' }); }
      if (table === 'ask_piece') {
        const same = all.find(x => x.id === b.p_id); if (same) return out({ ask: same });   // 0103: the one sent before, and any number of "other"
        const was = b.p_what !== 'other' && all.find(x => x.what === b.p_what && x.change === b.p_change && x.asked_name === me && /open|taken/.test(x.status));
        if (was) return out({ already: true, ask: was });
        all.unshift({ id: b.p_id, what: b.p_what, change: b.p_change, note: b.p_note, need_by: b.p_need_by, asked_name: me, asked_at: at, status: 'open' });
        return out({ ask: all[0] });
      }
      const a = all.find(x => x.id === b.p_id);
      if (opts.askTaken) { Object.assign(a, { status: 'taken', taken_name: 'Somebody Else', taken_at: at }); return out({ ok: false, ask: a }); }
      Object.assign(a, b.p_action === 'take' ? { status: 'taken', taken_name: me, taken_at: at } : b.p_action === 'back' ? { status: 'open', taken_name: null } : { status: { done: 'done', close: 'closed', cancel: 'cancelled' }[b.p_action], ended_name: me, ended_at: at, answer: b.p_answer });
      return out({ ok: true, ask: a });
    }
    if (table === 'set_job_video') {   // 0087
      const b = JSON.parse(r.request().postData() || '{}'), was = (T.job_video || [])[0] || null;
      writes.push('POST set_job_video ' + JSON.stringify(b));
      if (opts.videoSlow) await new Promise(ok => setTimeout(ok, 700));
      if (opts.videoDrop && !opts.videoDropped) { opts.videoDropped = true; return r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"The line dropped."}' }); }
      if (opts.videoHang) return;   // it never answers
      if (opts.videoTheirs && !opts.videoTold) { opts.videoTold = true; T.job_video = [opts.videoTheirs]; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, row: opts.videoTheirs }) }); }
      const row = b.p_footage || b.p_note || b.p_ok_by ? { property_id: b.p_property, footage: b.p_footage, note: b.p_note, ok_by: b.p_ok_by, ok_on: b.p_ok_on, ok_noted_by: b.p_ok_by ? 'XX' : null, updated_at: new Date().toISOString() } : null;
      const same = was && row && ['footage', 'note', 'ok_by', 'ok_on'].every(k => (was[k] || null) === (row[k] || null));   // saying what is there already is no clash (0087)
      if (opts.videoLost !== undefined && was && !same && b.p_seen !== was.updated_at) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, row: was }) });
      T.job_video = row ? [same ? was : row] : [];
      if (opts.videoLost > 0) { opts.videoLost--; return r.abort(); }   // saved, and the answer is lost
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, row: row, was: was }) });
    }
    if (table === 'save_job') {
      const body = JSON.parse(r.request().postData() || '{}');
      saves.push(body);
      if (opts.notAllowed) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'not allowed' }) });
      if (opts.ranOut) return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST301', message: 'JWT expired' }) });
      if (typeof opts.conflict === 'function' ? opts.conflict(T, saves.length) : opts.conflict) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'conflict' }) });   // a function: what the other person saved goes on the rows first
      const row = (T[body.p_table] || []).find(x => x.id === body.p_id) || {};
      if (opts.keepSaves) Object.assign(row, body.p_set, { version: row.version + 1 });   // the page's next read has what was saved
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({}, row, body.p_set, { version: row.version + 1 })) });
    }
    if (/^(add_showing|remove_showing|add_feedback)$/.test(table)) {   // stage 11d (0047): the three functions the Showings card calls; what they save is there on the next read
      const body = JSON.parse(r.request().postData() || '{}'), no = (opts.rpcFail || {})[table];
      writes.push(m + ' ' + table + ' ' + r.request().postData());
      if (opts.rpcSlow) await new Promise(res => setTimeout(res, opts.rpcSlow));
      if (no) return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: no }) });
      const at = new Date().toISOString(), fb = (key, pid, words) => (T.showing_feedback = T.showing_feedback || []).push({ id: 'fb' + T.showing_feedback.length, event_key: key, property_id: pid, text: words, by_initials: 'MB', by_user: 'u1', created_at: at });
      if (table === 'add_showing') {
        const n = 'n' + (T.typed_showings = T.typed_showings || []).length;
        T.typed_showings.push({ id: n, event_key: 'typed:' + n, property_id: body.p_property, shown_on: body.p_day, shown_by: body.p_shown_by || null, separate: body.p_separate, by_initials: 'MB', by_user: 'u1', created_at: at });
        if (body.p_text) fb('typed:' + n, body.p_property, body.p_text);
      } else if (table === 'remove_showing') T.typed_showings = T.typed_showings.filter(x => x.id !== body.p_id);
      else fb(body.p_event_key, 'p1', body.p_text);
      return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }
    if (m !== 'GET') {
      writes.push(m + ' ' + table + ' ' + (r.request().postData() || '').replace(/,"id":"[0-9a-f-]{36}"(?=}$)/, ''));   // a folder request's own number is new each time
      if (table === 'piece_requests') {   // 0017: an ask is kept, waiting, in the asker's name
        const body = JSON.parse(r.request().postData() || '{}');
        T.piece_requests = T.piece_requests || [];
        if (T.piece_requests.some(x => x.tool === body.tool && (x.property_id || x.pitch_id) === (body.property_id || body.pitch_id) && /waiting|working/.test(x.status))) {
          return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: '23505', message: 'duplicate key' }) });
        }
        T.piece_requests.unshift(Object.assign({ id: 'req' + T.piece_requests.length, status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield' }, body));
        return r.fulfill({ status: 201, contentType: 'application/json', body: '' });
      }
      if (table === 'folder_requests') {   // 0033: Make its folder; an open ask for the same job is refused (one open ask per place)
        const body = JSON.parse(r.request().postData() || '{}'); delete body.id;
        T.folder_requests = T.folder_requests || [];
        if (T.folder_requests.some(x => (x.property_id === body.property_id || (x.address && x.address === body.address && x.unit === body.unit)) && /waiting|working/.test(x.status))) {
          return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: '23505', message: 'duplicate key' }) });
        }
        const row = Object.assign({ id: 'fq' + (T.folder_requests.length + 1), status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield', message: null, result: {} }, body);
        T.folder_requests.unshift(row);
        return r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify([row]) });
      }
      return r.fulfill({ status: 201, contentType: 'application/json', body: table === 'dev_budgets' ? '[' + r.request().postData() + ']' : '[]' });
    }
    const eqs = [...u.searchParams].filter(([, v]) => /^eq\./.test(v)).map(([k, v]) => [k, v.slice(3)]);
    const neqs = [...u.searchParams].filter(([, v]) => /^neq\./.test(v)).map(([k, v]) => [k, v.slice(4)]);
    const hit = row => eqs.every(([k, v]) => String(row[k]) === v) && neqs.every(([k, v]) => String(row[k]) !== v);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify((T[table] || []).filter(hit)) });
  });
  await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'matt@example.com' }) }));
  await page.route('http://localhost:47610/**', r => r.abort());
  await page.addInitScript(() => { window.__jobPollMs = 100; window.__stepPollMs = 100; });
  // opts.noSettle: don't wait for the page to go quiet (a redraw test opens a menu before the folder read lands)
  await page.goto(BASE + opts.path, opts.noSettle ? {} : { waitUntil: 'networkidle' });
  if (!opts.noSettle) await page.waitForTimeout(300);
  return { page, errors, saves, bsaves, ssaves, reads, writes, asks, fixes, urls, ctx, T };
}
const pressed = (page, sel) => page.$eval(sel, e => e.getAttribute('aria-pressed')).catch(() => null);
const text = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
const settle = page => page.waitForTimeout(400);
/* a piece's row opens in place: open it when it is shut (these tests open everything first, unless a visit is a first one).
   It first waits until the live Drive read has redrawn the card. */
async function openKit(page, key, root) {
  root = root || '#kitCard';
  await page.waitForFunction(() => ![...document.querySelectorAll('#kitCard > [data-reading]')].some(e => !/^Link the job's Drive folder/.test(e.textContent.trim())));
  const line = page.locator(root + ' [data-kit="' + key + '"] > button.kt-row').first();
  if (await line.count() && await line.getAttribute('aria-expanded') !== 'true') await line.click();
}
/* the header's More menu (stage 11b): open it before clicking what sits inside it (Archive, Relink, Edit StreetEasy link) */
async function openMore(page) {
  if (!(await page.$('#moreMenu'))) return false;
  if (!(await page.$eval('#moreMenu', m => m.open))) await page.click('#moreMenu > summary');
  return true;
}
const LISTING = '/workspace/job/?listing=100-example-st-4a';

/* Parts: scripts/run-tests.js runs this file as SHARDS copies at once (SHARD=1/9 ... 9/9), each running the
   sections PART_OF gives it; with no SHARD every section runs, in order. A new section takes the next
   number and a shard in PART_OF. PART_TIMES=1 prints each section's seconds, to rebalance the shards. */
const SHARDS = 9;
/* section:      0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24   (seconds alone, 2026-12-14:
                 7  4  4 15 24 12  1  3  2  4  5 36 22  3 12  4 18 25  2 11 16 29 23 59  4    about a minute a shard) */
const PART_OF = [2, 2, 2, 5, 4, 6, 2, 2, 2, 4, 4, 2, 4, 6, 6, 6, 5, 3, 6, 6, 6, 3, 5, 1, 6, 3, 7, 1, 5, 4, 1, 8, 9, 8, 5, 7, 3, 1, 2, 2, 1, 4, 7];   // (26, "Take it off the market", is about 90 seconds, 32, back to In Prep to relist, about 95, and 31, New Jersey and Florida, about 80: a shard each; 27, the Deal sheet line, about 25)
const SHARD = /^(\d+)\/(\d+)$/.exec(process.env.SHARD || '');
let partAt = 0, partNow = -1;
function part(n) {
  if (process.env.PART_TIMES && partNow >= 0) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  partAt = Date.now(); partNow = n;
  if (PART_OF[n] === undefined) throw new Error('section ' + n + ' has no shard in PART_OF');
  return !SHARD || PART_OF[n] === +SHARD[1];
}

(async () => {
  const browser = await chromium.launch();
  // the pages' text as the code writes it; words.js's swaps have their own test (test-words.js)
  const newContext0 = browser.newContext.bind(browser);
  browser.newContext = async o => { const c = await newContext0(o); await c.addInitScript(() => { try { localStorage.setItem('gvc.words.raw', '1'); } catch (e) { /* about:blank */ } }); return c; };
  let t, p, s;
  // the Showings card's rows (stage 10); stage 8's who-sees part uses them too, so they sit here for every part
  const SH = () => {
    const R = rowsFor(), ev = (key, o) => Object.assign({ id: 'id-' + key, event_key: key, location: null, ends_at: null, all_day: false, kind: 'listing_showing', cancelled: false,
      market: 'NYC', agent_ids: [], property_id: 'p1', notes_feedback: [] }, o);
    R.calendar_events = [
      ev('s-past', { title: 'GK: Showing - past [DE - John]', starts_at: iso(NOW - 3 * 864e5), agent_ids: ['gary-kasparov'], notes_feedback: [{ text: 'Liked it; thinks the price is high.', at: iso(NOW - 2 * 864e5) }] }),
      ev('s-next', { title: 'KC - Showing - next', starts_at: iso(NOW + 2 * 864e5), agent_ids: ['katie-cook'], location: '100 Example, 4A' }),
      ev('s-next2', { title: 'Open house', kind: 'open_house', starts_at: iso(NOW + 5 * 864e5), agent_ids: ['john-gasdaska'], cancelled: true }),
      ev('s-other-deal', { title: 'Showing on another deal', starts_at: iso(NOW + 9 * 864e5), property_id: 'p9' })
    ];
    R.showing_feedback = [
      { id: 'a1', event_key: 's-past', property_id: 'p1', text: 'Buyer asked about the board package [helper]', by_initials: 'GK', by_user: 'other', created_at: iso(NOW - 864e5) },
      { id: 'a2', event_key: 'gone-here', property_id: 'p1', text: 'Feedback on a date that left the calendar [DE]', by_initials: 'KC', by_user: 'other', created_at: iso(NOW - 20 * 864e5) },
      { id: 'a3', event_key: 'elsewhere', property_id: 'p9', text: 'Not this deal', by_initials: 'KC', by_user: 'other', created_at: iso(NOW - 864e5) }
    ];
    return R;
  };

  /* ---------- facts ---------- */
  if (part(0)) {
  /* a script that didn't arrive (a new version being published as the page opened: Jonathan, 2026-12-17, 69 W9 - 12E) never shows a code message:
     one plain line and a way to reload */
  {
    const t0 = await open(browser, { path: '/workspace/job/?listing=100-example-st-4a', init: () => {} , noSheetJob: true });
    const said = await text(t0.page, '#couldntLoad');
    check('a missing script: plain words and a reload link, no code message',
      [said, /undefined|Cannot read|alternateFiles/.test(said || ''), await t0.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null)],
      ['This page couldn\'t loadPart of the page didn\'t arrive. Reload the page', false, '/workspace/job/?listing=100-example-st-4a']);
    await t0.ctx.close();
  }
  {
    const t0 = await open(browser, { path: '/workspace/job/?listing=100-example-st-4a', init: () => {}, readRefused: true });
    check('a read the database refused: its own words are still shown', await text(t0.page, '#couldntLoad'), 'This page couldn\'t loadThe library said no to that.');
    await t0.ctx.close();
  }
  {
    const t0 = await open(browser, { path: '/workspace/job/?listing=100-example-st-4a', init: () => {}, readAborted: true });
    await t0.page.waitForSelector('#couldntLoad', { timeout: 15000 }).catch(() => {});   // a read is tried again after 1.5 s and 4 s before it gives up
    const said = await text(t0.page, '#couldntLoad');
    check('a dropped connection: it says so in plain words with a reload link, no code message',
      [said, /Failed to fetch|TypeError|Cannot read/.test(said || ''), await t0.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null)],
      ['This page couldn\'t loadWe couldn\'t reach the workspace. Check your connection. Reload the page', false, '/workspace/job/?listing=100-example-st-4a']);
    await t0.ctx.close();
  }
  {
    const t0 = await open(browser, { path: '/workspace/job/?listing=100-example-st-4a', init: () => {}, readAborted: true, noSheetJob: true });
    check('a missing script and a dropped connection together: the missing script is what it says', await text(t0.page, '#couldntLoad'), 'This page couldn\'t loadPart of the page didn\'t arrive. Reload the page');
    await t0.ctx.close();
  }
  {
    const t0 = await open(browser, { path: '/workspace/job/?listing=100-example-st-4a', init: () => {}, noShell: true });
    check('the shell itself missing: the page\'s own inline line, the same words and reload link', [await text(t0.page, '#couldntLoad'), await t0.page.$eval('#reloadBtn', a => a.getAttribute('href')).catch(() => null)],
      ['This page couldn\'t loadPart of the page didn\'t arrive. Reload the page', '']);
    await t0.ctx.close();
  }
  t = await open(browser, { path: LISTING });
  p = t.page;
  check('facts: no page errors', t.errors, []);
  check('facts: zip is the editable fact with a warning: Asana says', await text(p, 'tr[data-fact="zip"] .fw'), 'Asana says 10002. Change it in Asana');
  check('facts: the third source on a quiet line (raw words)', await text(p, 'tr[data-fact="zip"] .fo'), 'A document says 10003');
  check('facts: badges', [await text(p, 'tr[data-fact="zip"] .chip'), await text(p, 'tr[data-fact="sqft"] .chip'), await text(p, 'tr[data-fact="price"] .chip')], ['Team', 'Asana', 'DE']);
  check('facts: the header shows the price the job now shows, with no says-warning', [(await text(p, '#price')).includes('$2,250,000'), (await text(p, '.hd')).includes(' says ')], [true, false]);
  check('facts: extras closed with a count', [await p.$eval('details.fx', d => d.open), (await text(p, 'details.fx summary'))], [false, 'Extras · 1 filled']);
  check('facts: address and unit cannot be edited on a linked deal', [await p.$$eval('[data-edit="address"], [data-edit="unit"]', e => e.length),
    await p.$$eval('tr[data-fact="address"] a, tr[data-fact="unit"] a', as => as.map(x => [x.textContent.trim(), x.getAttribute('href'), x.target, x.rel]))],
    [0, [['Change it in Asana', 'https://app.asana.com/0/1/1201', '_blank', 'noopener'], ['Change it in Asana', 'https://app.asana.com/0/1/1201', '_blank', 'noopener']]]);
  // the seven read-only facts: Elliman or Asana holds them, so nobody edits them here; each says where to change it
  check('read-only: no editor for any of the seven when Elliman or Asana holds a value', await p.$$eval('[data-edit="price"], [data-edit="sqft"], [data-edit="beds"], [data-edit="baths"], [data-edit="halfBaths"], [data-edit="originalPrice"], [data-edit="description"]', e => e.length), 0);
  check('read-only: a linked deal says Change it in Elliman first for beds, baths, half baths and sq ft; for the price, where Asana says something else, which one may be wrong', await Promise.all(['price', 'beds', 'baths', 'halfBaths', 'sqft'].map(n => text(p, 'tr[data-fact="' + n + '"] [data-home]'))),
    ['If Elliman is the wrong one, change it there first'].concat(Array(4).fill('Change it in Elliman first')));
  check('read-only: original price and description say Change it in Asana, with the task\'s link', await p.$$eval('tr[data-fact="originalPrice"] [data-home] a, tr[data-fact="description"] [data-home] a', as => as.map(x => [x.textContent.trim(), x.getAttribute('href'), x.target])),
    [['Change it in Asana', 'https://app.asana.com/0/1/1201', '_blank'], ['Change it in Asana', 'https://app.asana.com/0/1/1201', '_blank']]);
  check('facts: zip, lot size, rent and the others still edit', await p.$$eval('tr[data-fact="zip"] [data-edit], tr[data-fact="neighborhood"] [data-edit]', e => e.length), 2);
  await p.click('tr[data-fact="zip"] [data-edit]');
  await p.fill('#fIn', '10005');
  await p.click('#fSave');
  await settle(p);
  check('facts: one save_job call', t.saves.length, 1);
  s = t.saves[0] || {};
  check('facts: zip save', [s.p_table, s.p_id, s.p_version, s.p_set && s.p_set.core.zip, s.p_set && s.p_set.core.facts.zip.source, s.p_set && s.p_set.core.facts.zip.bySource.Asana],
    ['properties', 'p1', 7, '10005', 'Matt', '10002']);
  check('facts: one change, the zip', (s.p_changes || []).map(c => [c.field, c.old_value, c.new_value, c.no_rebuild]), [['zip', '10001', '10005', false]]);
  check('facts: only core is sent', Object.keys(s.p_set || {}), ['core']);
  check('facts: editor closed after the save', await p.$$eval('#fIn', e => e.length), 0);
  // rooms (an extra, a number): a weird value is refused, then the typo tick
  await p.click('details.fx summary');
  await p.click('tr[data-fact="rooms"] [data-edit]');
  await p.fill('#fIn', 'lots');
  await p.click('#fSave');
  check('facts: a weird value is refused with a sentence', [await text(p, '#fMsg'), t.saves.length], ['Type a number, like 2 or 1200.', 1]);
  await p.fill('#fIn', '8');
  await p.check('#fTypo');
  await p.click('#fSave');
  await settle(p);
  s = t.saves[1] || {};
  check('facts: Only a typo', (s.p_changes || []).map(c => [c.field, c.new_value, c.no_rebuild]), [['rooms', 8, true]]);
  // Clear: Matt's zip dropped, Asana's back
  await p.click('tr[data-fact="zip"] [data-edit]');
  await p.click('#fClear');
  await settle(p);
  s = t.saves[2] || {};
  check('facts: Clear sends Asana\'s value back', s.p_set && [s.p_set.core.zip, s.p_set.core.facts.zip.source, 'Matt' in s.p_set.core.facts.zip.bySource], ['10002', 'Asana', false]);
  check('facts: Clear logged', (s.p_changes || []).map(c => [c.field, c.old_value, c.new_value, c.note]), [['zip', '10001', '10002', 'Cleared; back to Asana\'s value.']]);
  // empty text means Clear
  await p.click('tr[data-fact="zip"] [data-edit]');
  await p.fill('#fIn', '');
  await p.click('#fSave');
  await settle(p);
  s = t.saves[3] || {};
  check('facts: empty text is Clear', s.p_set && s.p_set.core.zip, '10002');
  // change log words
  check('log: worded by changeTitle, newest first', await p.$$eval('#changeLog li > div', els => els.map(e => e.childNodes[0].textContent)),
    ['Agents: Katie Cook', 'Katie says the price drops Friday', 'Beds 3 → 4']);
  {
    /* an admin edits facts but may not write the made pieces' records: no typo tick for them, and the save still goes */
    const ta = await open(browser, { path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'admin' }] });
    await ta.page.click('tr[data-fact="zip"] [data-edit]');
    check('facts: the "Only a typo" tick is the owner\'s alone (an admin gets the editor without it)', [await ta.page.$$eval('#fIn', e => e.length), await ta.page.$$eval('#fTypo', e => e.length)], [1, 0]);
    await ta.page.waitForSelector('#fpCard', { state: 'attached' });
    check('floorplans: Make Floorplan is the owner\'s alone (an admin sees the versions, no button)', await ta.page.$$eval('#fpCard #fpMake', e => e.length), 0);
    await ta.page.context().close().catch(() => {});
  }
  check('log: who asked and the typo mark', [(await text(p, '#changeLog')).includes('From Katie Cook.'), (await text(p, '#changeLog')).includes('Only a typo, so the made pieces stayed up to date.')], [true, true]);
  // a note
  await p.fill('#noteText', 'Katie says the price drops Friday');
  await p.selectOption('#noteWho', 'Katie Cook');
  await p.click('#noteAdd');
  await settle(p);
  s = t.saves[4] || {};
  check('note: a change with no field', [s.p_table, JSON.stringify(s.p_set), (s.p_changes || []).map(c => [c.field, c.note, c.asked_by])],
    ['properties', '{}', [[null, 'Katie says the price drops Friday', 'Katie Cook']]]);
  // the header (tune-ups 3): Link Google Drive / Asana / DE, green Relink once linked; no Copy button; Archive is back (Matt, 10-30)
  check('header: Open in Asana, no copy button, an Archive button', [await p.$eval('#asanaLink', a => a.getAttribute('href')), await p.$$eval('#copyLink, #copy', e => e.length), await text(p, '#archive')],
    ['https://app.asana.com/0/1/1201', 0, 'Archive']);
  check('header: the three link buttons, settled, so behind More', await p.$$eval('#moreMenu #link, #moreMenu #linkAsana, #moreMenu #linkDe', bs => bs.map(b => [b.id, b.textContent.trim()])),
    [['link', 'Relink Google Drive'], ['linkAsana', 'Relink Asana'], ['linkDe', 'Relink Elliman']]);
  check('facts: no page errors after saving', t.errors, []);
  await t.ctx.close();

  /* conflict keeps the typed value */
  t = await open(browser, { path: LISTING, conflict: true });
  p = t.page;
  await p.click('tr[data-fact="zip"] [data-edit]');
  await p.fill('#fIn', '10009');
  await p.click('#fSave');
  await settle(p);
  check('conflict keeps the typed value', [await text(p, '#fMsg'), await p.$eval('#fIn', i => i.value).catch(() => null)],
    ['This page changed a moment ago. Reloaded; try again.', '10009']);
  check('conflict: the job was read again', t.saves.length, 1);
  await t.ctx.close();

  /* a sign-in that ran out is said in words, and what was typed stays */
  t = await open(browser, { path: LISTING, ranOut: true }); p = t.page;
  await p.click('tr[data-fact="zip"] [data-edit]'); await p.fill('#fIn', '10009'); await p.click('#fSave'); await settle(p);
  check('a save with the sign-in run out', [await text(p, '#fMsg'), await p.$eval('#fIn', i => i.value).catch(() => null)], ['Not saved: your sign-in had run out. Sign out, sign in again, then try once more.', '10009']);
  await t.ctx.close();
  }

  /* ---------- agents ---------- */
  if (part(1)) {
  t = await open(browser, { path: LISTING });
  p = t.page;
  check('agents: Asana suggests, with the initials', (await text(p, '#agentsCard .asug')), 'Asana suggests John Gasdaska, Katie Cook (from JG/KC/CB). Confirm?');
  check('agents: why CB is not suggested', (await text(p, '#agentsCard .awhy')).includes('CB could be more than one person'), true);
  await p.click('#agConfirm');
  await settle(p);
  s = t.saves[0] || {};
  const c0 = (s.p_set && s.p_set.core) || {};
  check('agents: Confirm saves the suggestion', [c0.agentIds, c0.agentsConfirmed && c0.agentsConfirmed.from, c0.agentsConfirmed && c0.agentsConfirmed.by, c0.agentsConfirmed && c0.agentsConfirmed.on],
    [['john-gasdaska', 'katie-cook'], ['john-gasdaska', 'katie-cook'], 'Matt Bloomfield', ymd(NOW)]);
  check('agents: logged', (s.p_changes || []).map(c => [c.field, c.new_value]), [['agentIds', ['john-gasdaska', 'katie-cook']]]);
  // change the list: reorder, add someone from another market
  await p.click('#agChange');
  await p.click('#agentsCard [data-down="0"]');
  check('agents: picker shows the job market first', [(await text(p, '.apick')).includes('Elyse B. Gutman'), (await text(p, '.apick')).includes('Marli Silver')], [true, false]);
  await p.click('#agAll');
  await p.click('#agentsCard [data-add="marli-silver"]');
  await p.fill('#agSearch', 'gut');
  check('agents: search narrows the list', await p.$$eval('.apick [data-add]', els => els.map(e => e.dataset.add)), ['elyse-gutman']);
  await p.click('#agSave');
  await settle(p);
  s = t.saves[1] || {};
  check('agents: change list reorder', s.p_set && s.p_set.core.agentIds, ['katie-cook', 'john-gasdaska', 'marli-silver']);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/job/?listing=20-sample-ave-7b' });
  p = t.page;
  check('agents: unknown id shown with ×', [(await text(p, '#agentsCard')).includes('Unknown agent (gone-agent)'), await p.$$eval('[data-drop="gone-agent"]', e => e.length)], [true, 1]);
  await p.click('[data-drop="gone-agent"]');
  await settle(p);
  check('agents: × removes the unknown id', t.saves[0] && t.saves[0].p_set.core.agentIds, ['katie-cook']);
  await t.ctx.close();

  // someone else saves the listing while the agents are being changed (2026-12-27): nothing chosen here is lost, and theirs is not written over
  const agentRows = () => { const R = rowsFor(); R.properties[0].core.agentIds = ['john-gasdaska', 'katie-cook']; R.properties[0].core.agentsConfirmed = { from: ['john-gasdaska', 'katie-cook'], on: ymd(NOW), by: 'Matt Bloomfield' }; return R; };
  const listed = () => p.$$eval('#agentsCard .agent', e => e.map(x => x.dataset.id));
  t = await open(browser, { path: LISTING, rows: agentRows(), conflict: (T, n) => { if (n !== 1) return false; const r = T.properties[0]; r.core.agentIds = ['john-gasdaska', 'katie-cook', 'marli-silver']; r.version++; return true; } });
  p = t.page;
  check('agents: the first is named as the point person, and only the first', await p.$$eval('#agentsCard .agent .chip', e => e.map(x => [x.closest('.agent').dataset.id, x.textContent])), [['john-gasdaska', 'Point person']]);
  await p.click('#agChange'); await p.click('#agentsCard [data-rm="1"]'); await p.click('#agentsCard [data-add="elyse-gutman"]'); await p.click('#agSave'); await settle(p);
  check('agents: someone else changed them first: their list with these changes, still open, and it says so', [await listed(), await text(p, '#agMsg'), await p.isEnabled('#agSave')],
    [['john-gasdaska', 'marli-silver', 'elyse-gutman'], 'Someone else changed the agents. This is their list with your changes. Check it, then save.', true]);
  await p.click('#agSave'); await settle(p);
  check('agents: then Save keeps both people\'s changes', t.saves[1] && t.saves[1].p_set.core.agentIds, ['john-gasdaska', 'marli-silver', 'elyse-gutman']);
  await t.ctx.close();

  t = await open(browser, { path: LISTING, rows: agentRows(), conflict: (T, n) => { if (n !== 1) return false; T.properties[0].version++; return true; } });
  p = t.page;
  await p.click('#agChange'); await p.click('#agentsCard [data-add="elyse-gutman"]'); await p.click('#agSave'); await settle(p);
  check('agents: something else on the listing changed first: the list is as it was left, and it says to save again', [await listed(), await text(p, '#agMsg')], [['john-gasdaska', 'katie-cook', 'elyse-gutman'], 'This page changed while you were choosing. Your list is still here: save it again.']);
  await t.ctx.close();

  // taking the lead off isn't choosing the next name as the lead: the one the other person put first stays first; and a new order below the lead is kept
  t = await open(browser, { path: LISTING, rows: agentRows(), conflict: (T, n) => { if (n !== 1) return false; const r = T.properties[0]; r.core.agentIds = ['marli-silver', 'john-gasdaska', 'katie-cook']; r.version++; return true; } });
  p = t.page;
  await p.click('#agChange'); await p.click('#agentsCard [data-rm="0"]'); await p.click('#agSave'); await settle(p);
  check('agents: the lead someone else chose stays, when only a name was taken off here', await listed(), ['marli-silver', 'katie-cook']);
  await t.ctx.close();

  // the lead chosen here was taken off by someone else meanwhile: they stay off
  t = await open(browser, { path: LISTING, rows: agentRows(), conflict: (T, n) => { if (n !== 1) return false; const r = T.properties[0]; r.core.agentIds = ['john-gasdaska']; r.version++; return true; } });
  p = t.page;
  await p.click('#agChange'); await p.click('#agentsCard [data-rm="0"]'); await p.click('#agentsCard [data-add="john-gasdaska"]'); await p.click('#agSave'); await settle(p);
  check('agents: a lead someone else took off never comes back', await listed(), ['john-gasdaska']);
  await t.ctx.close();

  // the same while Asana's suggestion was being changed: the other person's list is not joined by names only Asana suggested
  t = await open(browser, { path: LISTING, conflict: (T, n) => { if (n !== 1) return false; const r = T.properties[0]; r.core.agentIds = ['marli-silver']; r.version++; return true; } });
  p = t.page;
  await p.click('#agChange'); await p.click('#agentsCard [data-add="elyse-gutman"]'); await p.click('#agSave'); await settle(p);
  check('agents: a suggestion being changed never adds its own names to a list someone saved', await listed(), ['marli-silver', 'elyse-gutman']);
  await t.ctx.close();
  }

  /* ---------- a teammate: read-only, note box ---------- */
  if (part(2)) {
  t = await open(browser, { path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  p = t.page;
  // stage 5 (decision 43): the team and marketing read the facts and the agents; only owner, admin and ops edit
  check('team: reads the facts, nothing else', [await p.$$eval('[data-edit]', e => e.length) > 0, await p.$$eval('#agConfirm, #agChange, #archive, [data-drop], [data-usebuilding]', e => e.length)], [false, 0]);
  check('team: note box present', await p.$$eval('#noteText', e => e.length), 1);
  await p.fill('#noteText', 'Seller asked about Friday');
  await p.click('#noteAdd');
  await settle(p);
  check('team: a note saves', t.saves.map(x => [JSON.stringify(x.p_set), x.p_changes[0].field, x.p_changes[0].note]), [['{}', null, 'Seller asked about Friday']]);
  check('team: the note row is a note and nothing else (save_job refuses more)', t.saves.map(x => Object.keys(x.p_changes[0]).sort()), [['asked_by', 'note']]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, members: [] });
  check('not on the team: no note box, no edits', await t.page.$$eval('#noteText, [data-edit], #agConfirm', e => e.length), 0);
  await t.ctx.close();

  /* the team never sees a bare Errors code (M3, M6, M11): a mismatch shows its short name, the code only in the hover */
  {
    const RM = rowsFor();
    RM.properties[0].match = { list: [{ code: 'M3', key: 'M3', text: 'The price differs.' }, { code: 'M6', key: 'M6', text: 'No folder is linked.' }, { code: 'M11', key: 'M11', text: 'The agents differ.' }], dismissed: {} };
    t = await open(browser, { rows: RM, path: LISTING });
    const seen = await t.page.evaluate(() => document.body.innerText);
    check('no Errors code shows on a job page with mismatches', seen.match(/\bM\d{1,2}\b/g), null);
    check('the mismatch lines (the Asana card and the agents and folder cards) show the check\'s short name, the code in the hover', await t.page.$$eval('.code', els => els.map(e => e.textContent + '|' + e.title).sort()), ['Agents|M11', 'Agents|M11', 'Folder|M6', 'Folder|M6', 'Price|M3']);
    await t.ctx.close();
  }
  }

  /* ---------- stage 5: roles, library-only facts, buildings, refusals ---------- */
  if (part(3)) {
  // who edits (decision 43): owner, admin and ops; marketing, team and the shared sign-in read, with no Edit, Change or Add anywhere
  for (const [role, edits] of [['owner', true], ['admin', true], ['ops', true], ['marketing', false], ['team', false], ['shared', false]]) {
    t = await open(browser, { path: LISTING, members: [{ name: 'Someone', initials: 'S', role }] });
    check('roles ' + role + ': fact values ' + (edits ? 'are buttons' : 'are not buttons') + ', the Agents card ' + (edits ? 'offers Confirm and Change' : 'offers nothing'),
      [await t.page.$$eval('[data-edit]', e => e.length > 0), await t.page.$$eval('#agConfirm, #agChange', e => e.length > 0)], [edits, edits]);
    check('roles ' + role + ': the seven read-only facts are never buttons', await t.page.$$eval('[data-edit="price"], [data-edit="sqft"], [data-edit="beds"], [data-edit="baths"], [data-edit="halfBaths"]', e => e.length), 0);
    await t.ctx.close();
  }
  // the tour: each role gets the right one of the two Facts steps
  for (const [role, id] of [['owner', 'facts'], ['admin', 'facts'], ['ops', 'facts'], ['marketing', 'factsRead'], ['team', 'factsRead'], ['shared', 'factsRead']]) {
    t = await open(browser, { path: LISTING, members: [{ name: 'Someone', initials: 'S', role }] });
    check('tour: ' + role + ' gets ' + id, await t.page.evaluate(r => GVC_WALK.steps('job', { role: r }).map(s => s.id).filter(x => /^facts/.test(x)), role), [id]);
    check('tour: ' + role + ' finds every step on the page', await t.page.evaluate(r => GVC_WALK.missing('job', { role: r }), role), []);
    await t.ctx.close();
  }
  // the database says no: a plain sentence
  t = await open(browser, { path: LISTING, notAllowed: true });
  await t.page.click('tr[data-fact="zip"] [data-edit]');
  await t.page.fill('#fIn', '10005');
  await t.page.click('#fSave');
  await settle(t.page);
  check('save: a refusal for the role says the three roles, not "owner account"', await text(t.page, '#fMsg'), 'Only the owner, admins and ops managers can change this.');
  await t.ctx.close();

  // a library-only listing: nothing from Elliman or Asana, so the editor opens, saved as a form entry, never Matt's
  t = await open(browser, { path: '/workspace/job/?listing=30-first-ave-2c' });
  p = t.page;
  check('library-only: price and baths have an editor, the line says why, and no read-only line',
    [await p.$$eval('tr[data-fact="baths"] [data-edit], tr[data-fact="price"] [data-edit], tr[data-fact="description"] [data-edit]', e => e.length), await text(p, 'tr[data-fact="price"] [data-firsthand]'), await p.$$eval('[data-home]', e => e.length)],
    [3, 'Typed here until Elliman or Asana has it', 0]);
  await p.click('tr[data-fact="baths"] [data-edit]');
  await p.fill('#fIn', '3.5');
  await p.click('#fSave');
  await settle(p);
  s = t.saves[0] || {};
  check('library-only: 3.5 baths saves baths 3 and half baths 1 as form entries', [(s.p_changes || []).map(c => [c.field, c.new_value]), s.p_set && [s.p_set.core.baths, s.p_set.core.halfBaths, s.p_set.core.facts.baths.source, s.p_set.core.facts.halfBaths.source]],
    [[['baths', 3], ['halfBaths', 1]], [3, 1, 'form', 'form']]);
  await p.click('tr[data-fact="price"] [data-edit]');
  await p.fill('#fIn', '$2.1M');
  await p.click('#fSave');
  await settle(p);
  s = t.saves[1] || {};
  check('library-only: a price saves as a form entry, not Matt\'s', s.p_set && [s.p_set.core.price, s.p_set.core.facts.price.source, JSON.stringify(s.p_set.core.facts.price.bySource)], [2100000, 'form', '{"form":2100000}']);
  await t.ctx.close();
  }

  /* ---------- stage 7: the Seller and attorney card (0031): NYC deals only, never the shared sign-in, never printed ---------- */
  if (part(4)) {
  const SELL = { property_id: 'p1', sellers: 'Pat Example\nSam Example', attorney_name: 'Alex Lawyer', attorney_firm: 'Example & Sample LLP', attorney_phone: '212-555-0100', attorney_email: 'alex@example.com', version: 3, updated_at: iso(NOW - 864e5) };
  const sellerRows = () => Object.assign(rowsFor(), { deal_sellers: [Object.assign({}, SELL)], deal_seller_changes: [{ id: 'sc1', property_id: 'p1', at: iso(NOW - 864e5), field: 'attorney_name', old_value: 'Old Attorney', new_value: 'Alex Lawyer', asked_by: 'Olly Ops' }] });
  const MADE = /Pat Example|Sam Example|Alex Lawyer|Sample LLP|212-555-0100|alex@example\.com|Old Attorney/;
  t = await open(browser, { path: LISTING, rows: sellerRows(), members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] });
  p = t.page;
  check('sellers: an NYC listing has the card under the Facts, with its values and its line', [await text(p, '#sellersCard h2'), (await text(p, '#sellersCard')).includes('Pat Example'), (await text(p, '#sellersCard')).includes('Alex Lawyer'),
    (await text(p, '#sellersCard')).includes('Shown on the Cheat Sheet. Never printed.'), await p.evaluate(() => document.getElementById('factsHost').nextElementSibling.id)], ['Seller and attorney', true, true, true, 'sellersHost']);
  check('sellers: its history shows who and when, and the values to an editor', [(await text(p, '#sellersLog')).includes('Olly Ops'), (await text(p, '#sellersLog')).includes('Old Attorney')], [true, true]);
  check('sellers: not in the job page\'s change log, and no changes read for it', [(await text(p, '#changeLog')).includes('Alex Lawyer'), t.reads.filter(x => /deal_seller/.test(x))],
    [false, ['GET deal_sellers', 'GET deal_seller_changes']]);
  await p.emulateMedia({ media: 'print' });
  check('sellers: Ctrl+P prints none of it', [await p.isVisible('#sellersCard'), MADE.test(await p.evaluate(() => document.body.innerText))], [false, false]);
  await p.emulateMedia({ media: 'screen' });
  await p.click('#sellersEdit');
  await p.fill('[data-f="sellers"]', 'Pat Example\nRobin Example');
  await p.fill('[data-f="attorney_phone"]', '212-555-0111');
  await p.click('#sellersSave');
  await settle(p);
  check('sellers: ops saves through save_deal_sellers with the version, only what changed', t.ssaves, [{ p_property: 'p1', p_version: 3, p_set: { sellers: 'Pat Example\nRobin Example', attorney_phone: '212-555-0111' } }]);
  check('sellers: the card shows the saved values, no raw error', [(await text(p, '#sellersCard')).includes('Robin Example'), (await text(p, '#sellersCard')).includes('212-555-0111'), (await text(p, '#sellersCard')).includes('Saved.')], [true, true, true]);
  check('sellers: a seller save is not a job save (no save_job, no write to changes)', [t.saves.length, t.writes.filter(x => /changes/.test(x))], [0, []]);
  check('sellers: no page errors', t.errors, []);
  await t.ctx.close();

  t = await open(browser, { path: LISTING, rows: sellerRows(), sellerNotAllowed: true, members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] });
  await t.page.click('#sellersEdit'); await t.page.fill('[data-f="attorney_name"]', 'Someone Else'); await t.page.click('#sellersSave'); await settle(t.page);
  check('sellers: a refusal is the plain-words sentence, never the database text', [await text(t.page, '#sellersMsg'), await t.page.evaluate(() => GVC_WORDS.REFUSED)].map((x, i, a) => i === 0 ? [x === a[1], /not allowed/i.test(x)] : null).slice(0, 1), [[true, false]]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: sellerRows(), sellerConflict: true, members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] });
  await t.page.click('#sellersEdit'); await t.page.fill('[data-f="attorney_name"]', 'Someone Else'); await t.page.click('#sellersSave'); await settle(t.page);
  check('sellers: a stale version says someone else changed it, and what was typed stays', [(await text(t.page, '#sellersMsg')).startsWith('Someone else changed this while you were typing. What you typed is still here'), await t.page.inputValue('[data-f="attorney_name"]')], [true, 'Someone Else']);
  await t.ctx.close();
  // the page draws itself again while a save is on its way: the new card waits with it, and a second press sends nothing
  for (const no of [false, true]) {
    t = await open(browser, { path: LISTING, rows: sellerRows(), rpcSlow: 800, sellerConflict: no, members: [{ name: 'Olly Ops', initials: 'OO', role: 'ops', market: 'NYC' }] }); p = t.page;
    await p.click('#sellersEdit'); await p.fill('[data-f="attorney_name"]', 'Someone Else'); await p.click('#sellersSave');
    await p.evaluate(() => GVC_JP.redraw());
    const mid = await p.evaluate(() => { const b = document.querySelector('#sellersSave'), was = [b.disabled, document.querySelector('#sellersMsg').textContent]; b.disabled = false; b.click(); return was; });
    await p.waitForTimeout(1200);
    check('sellers: drawn again mid-save (' + (no ? 'refused' : 'saved') + '): Save waits, one save is sent, and the card on the page ends right', [mid, t.ssaves.length, no ? [await p.inputValue('[data-f="attorney_name"]'), await p.isEnabled('#sellersSave'), /^Someone else changed this/.test(await text(p, '#sellersMsg'))] : [/Someone Else/.test(await text(p, '#sellersCard')), await p.$('#sellersSave')], t.errors],
      [[true, 'Saving…'], 1, no ? ['Someone Else', true, true] : [true, null], []]);
    await t.ctx.close();
  }

  for (const [who, member] of [['marketing', { name: 'Mark Keting', initials: 'MK', role: 'marketing', market: 'NYC' }], ['team', { name: 'Nina Newyork', initials: 'NN', role: 'team', market: 'NYC' }]]) {
    t = await open(browser, { path: LISTING, rows: sellerRows(), members: [member] });
    check('sellers: ' + who + ' reads the card, no Edit button, no values in the history', [(await text(t.page, '#sellersCard')).includes('Pat Example'), await t.page.$('#sellersEdit'), (await text(t.page, '#sellersLog')).includes('Old Attorney'), (await text(t.page, '#sellersLog')).includes('Olly Ops')], [true, null, false, true]);
    await t.ctx.close();
  }
  t = await open(browser, { path: LISTING, rows: sellerRows(), members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('sellers: the shared sign-in sees no card and nothing is requested', [await t.page.$('#sellersCard'), await t.page.$('#sellersHost'), t.reads.filter(x => /deal_seller/.test(x)), MADE.test(await t.page.evaluate(() => document.body.innerText))], [null, null, [], false]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd', rows: sellerRows() });
  check('sellers: an NJ listing has no card and asks for nothing', [await t.page.$('#sellersCard'), t.reads.filter(x => /deal_seller/.test(x))], [null, []]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b', rows: sellerRows() });
  check('sellers: a pitch has no card', [await t.page.$('#sellersCard'), t.reads.filter(x => /deal_seller/.test(x))], [null, []]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING });
  check('sellers: with no row on file the card says so, and the tour step\'s target is there', [(await text(t.page, '#sellersCard')).includes('No seller or attorney on file'), await t.page.evaluate(() => GVC_WALK.missing('job', { role: 'ops' }))], [true, []]);
  await t.ctx.close();
  // a unit in a known building shows the building's pied-a-terre inputs; an NJ house none
  const rb = rowsFor();
  rb.places[0].buildings.facts = Object.assign({}, rb.places[0].buildings.facts, { totalShares: 45605, buildingTaxBase: 19170000, taxYear: 2025 });
  rb.properties.find(x => x.id === 'p5').core.propertyType = 'Co-op';
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a', rows: rb });
  const names2 = await t.page.$$eval('tr[data-fact]', trs => trs.map(tr => tr.dataset.fact));
  check('pied-a-terre: a co-op unit in a building shows its four inputs', ['totalShares', 'buildingTaxBase', 'taxYear', 'unitShares'].map(n => names2.includes(n)), [true, true, true, true]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd' });
  const names3 = await t.page.$$eval('tr[data-fact]', trs => trs.map(tr => tr.dataset.fact));
  check('pied-a-terre: an NJ house shows none of them', ['totalShares', 'buildingTaxBase', 'taxYear', 'unitShares'].map(n => names3.includes(n)), [false, false, false, false]);
  await t.ctx.close();

  // the Cheat Sheet button in the row at the top opens the screen Cheat Sheet in the same tab, on New York listings only, and is the only one on the page
  t = await open(browser, { path: LISTING });
  check('cheat sheet button: an NYC listing goes to the screen page, same tab', await t.page.$eval('#cheatLink', a => [a.getAttribute('href'), a.getAttribute('target'), a.textContent.trim()]), ['../cheat-sheet/?listing=100-example-st-4a', null, 'Cheat Sheet']);
  check('cheat sheet button: one on the page, right after Open folder, drawn as More is, and as tall', await t.page.$eval('#cheatLink', a => { const m = document.querySelector('#moreMenu > summary'), o = document.getElementById('open'); return [document.querySelectorAll('main a[href*="cheat-sheet/"]').length, a.previousElementSibling === o, getComputedStyle(a).backgroundColor === getComputedStyle(m).backgroundColor && getComputedStyle(o).backgroundColor !== getComputedStyle(a).backgroundColor, a.getBoundingClientRect().height === m.getBoundingClientRect().height]; }), [1, true, true, true]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd' });
  check('cheat sheet button: an NJ listing has none', [await t.page.$('#factsCard') !== null, await t.page.$('#cheatLink'), t.errors], [true, null, []]);
  await t.ctx.close();

  // R2: on the Facts card, a New York listing in a building gets "The building", a link to its page; a listing with no building gets none; an NJ listing has neither
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a' });
  check('the building link: a listing in a building has "The building" on its Facts card, to the building page, same tab', [await t.page.$eval('#buildingLink', a => [a.getAttribute('href'), a.getAttribute('target'), a.textContent.trim()]), await t.page.$eval('#buildingLink', a => !!a.closest('#factsCard'))], [['../building/?id=b1', null, 'The building'], true]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING });
  check('the building link: an NYC listing with no building has none, and keeps its Cheat Sheet button', [await t.page.$('#buildingLink'), await t.page.$('#cheatLink') !== null], [null, true]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd' });
  check('the building link: an NJ listing has none', [await t.page.$('#buildingLink'), await t.page.$('#cheatLink')], [null, null]);
  await t.ctx.close();

  // buildings: a unit in a building shows the building's facts (nothing copied onto the unit), with the Building chip
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a' });
  p = t.page;
  await p.click('details[data-group="rules"] summary');
  check('building: the unit shows the building\'s value with the Building chip', [await text(p, 'tr[data-fact="petPolicy"] .fv'), await text(p, 'tr[data-fact="petPolicy"] .chip')], ['No pets', 'Building']);
  await p.click('tr[data-fact="petPolicy"] [data-edit]');
  check('building: the editor has the two buttons', await p.$$eval('.fed .fbtn button', bs => bs.map(b => b.textContent.trim())), ['Save for the whole building', 'Only this unit', 'Cancel']);
  await p.fill('#fIn', 'Dogs ok');
  await p.click('#fSaveBuilding');
  await settle(p);
  check('building: the whole building saves through save_building with its version and a log row, and no save_job', [t.saves.length, t.bsaves.length, t.bsaves[0] && [t.bsaves[0].p_id, t.bsaves[0].p_version, t.bsaves[0].p_set, t.bsaves[0].p_changes.map(c => [c.field, c.old_value, c.new_value])]],
    [0, 1, ['b1', 3, { petPolicy: 'Dogs ok' }, [['petPolicy', 'No pets', 'Dogs ok']]]]);
  await p.click('tr[data-fact="petPolicy"] [data-edit]');   // the group opened above is still open after the save
  await p.fill('#fIn', 'Birds only');
  await p.click('#fSave');
  await settle(p);
  s = t.saves[0] || {};
  check('building: Only this unit saves the unit\'s own value as Matt\'s, and nothing to the building', [t.saves.length, t.bsaves.length, s.p_set && [s.p_set.core.petPolicy, s.p_set.core.facts.petPolicy.source]], [1, 1, ['Birds only', 'Matt']]);
  check('building: the building\'s own log line reads Building: and has the Building word', [(await text(p, '#changeLog')).includes('Building: Pets set to No pets'), (await text(p, '#changeLog')).includes('Building')], [true, true]);
  check('building: no page errors', t.errors, []);
  await t.ctx.close();
  // a unit that holds its own value overrides the building's: the line and the way back
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-9c' });
  p = t.page;
  await p.click('details[data-group="rules"] summary');
  check('building: an override says so and offers Use the building\'s', [await text(p, 'tr[data-fact="petPolicy"] [data-override]'), await text(p, 'tr[data-fact="petPolicy"] [data-usebuilding]')], ['Overrides the building\'s No pets', 'Use the building\'s']);
  await p.click('tr[data-fact="petPolicy"] [data-usebuilding]');
  await settle(p);
  s = t.saves[0] || {};
  check('building: Use the building\'s drops the unit\'s own value (core and record) and logs it', [s.p_set && 'petPolicy' in s.p_set.core, s.p_set && s.p_set.core.facts && 'petPolicy' in s.p_set.core.facts, (s.p_changes || []).map(c => [c.field, c.old_value, c.new_value])],
    [false, false, [['petPolicy', 'Cats only', null]]]);
  await t.ctx.close();
  // a stale building version, and a refusal
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a', buildingConflict: true });
  p = t.page;
  await p.click('details[data-group="rules"] summary');
  await p.click('tr[data-fact="petPolicy"] [data-edit]');
  await p.fill('#fIn', 'Dogs ok');
  await p.click('#fSaveBuilding');
  await settle(p);
  check('building: a stale version shows the job conflict sentence and keeps what was typed', [await text(p, '#fMsg'), await p.$eval('#fIn', i => i.value).catch(() => null)], ['This page changed a moment ago. Reloaded; try again.', 'Dogs ok']);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a', buildingNotAllowed: true });
  p = t.page;
  await p.click('details[data-group="rules"] summary');
  await p.click('tr[data-fact="petPolicy"] [data-edit]');
  await p.fill('#fIn', 'Dogs ok');
  await p.click('#fSaveBuilding');
  await settle(p);
  check('building: a refusal is plain', await text(p, '#fMsg'), 'Only the owner, admins and ops managers can change a building\'s facts.');
  await t.ctx.close();
  // marketing: the building's facts show, nothing to edit
  t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a', members: [{ name: 'Sydney', initials: 'S', role: 'marketing' }] });
  await t.page.click('details[data-group="rules"] summary');
  check('building: marketing reads it, with no button', [await text(t.page, 'tr[data-fact="petPolicy"] .fv'), await t.page.$$eval('[data-edit], #fSaveBuilding, [data-usebuilding]', e => e.length)], ['No pets', 0]);
  await t.ctx.close();
  // no building on the row: an NJ house shows no building controls; an NYC townhouse whose place is in a building does
  t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd' });
  p = t.page;
  await p.click('details[data-group="building"] summary');
  await p.click('tr[data-fact="storage"] [data-edit]');
  check('building: an NJ unit has no building controls, just Save', [await p.$$eval('.fed .fbtn button', bs => bs.map(b => b.textContent.trim())), await text(p, 'tr[data-fact="storage"] .chip')], [['Save', 'Cancel'], null]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?listing=12-row-st' });
  p = t.page;
  await p.click('details[data-group="building"] summary');
  await p.click('tr[data-fact="storage"] [data-edit]');
  check('building: an NYC townhouse in a building has them', await p.$$eval('.fed .fbtn button', bs => bs.map(b => b.textContent.trim())), ['Save for the whole building', 'Only this unit', 'Cancel']);
  await t.ctx.close();
  }

  /* ---------- stage 5: the agents card writes to Asana's Point Person ---------- */
  if (part(5)) {
  {
    const RW = (rows, over) => {
      const R = rowsFor(), d = R.properties[1];
      d.core = Object.assign({ address: '20 Sample Ave', unit: '7B', agentIds: ['katie-cook', 'tj-verdiglione'], suggestedAgentIds: ['katie-cook', 'john-gasdaska'],
        agentsConfirmed: { from: ['katie-cook', 'tj-verdiglione'], on: '2026-09-01', by: 'Matt Bloomfield' } }, over || {});
      R.asana_writes = rows;
      return R;
    };
    const wr = (status, over) => Object.assign({ id: 'w' + Math.random(), property_id: 'p2', field: 'agentIds', status, asked_at: iso(NOW - 3600e3), done_at: iso(NOW - 3000e3), error: null }, over || {});
    const P2 = '/workspace/job/?listing=20-sample-ave-7b';
    const card = async (R, members) => { const x = await open(browser, { rows: R, path: P2, members }); const out = { note: await x.page.$$eval('#agentsCard .aw-n', e => e.length), line: await text(x.page, '#agWrite'), retry: await x.page.$$eval('#agRetry', e => e.length), x }; return out; };
    let c = await card(RW([]));
    check('agents: no write yet: the note says Asana suggests something else, no status line', [c.note, c.line], [1, null]);
    await c.x.ctx.close();
    c = await card(RW([wr('waiting')]));
    check('agents: a waiting write: the status line, no "ask the team" note', [c.note, c.line], [0, 'Waiting to go to Asana']);
    await c.x.ctx.close();
    c = await card(RW([wr('done', { done_at: iso(Date.now() - 60e3) })]));   // the real clock, not NOW (the script's start): the card's 5-minute window runs on the real clock
    check('agents: written a minute ago: sent, and the note held while Asana\'s read-back lands', [c.note, (c.line || '').startsWith('Sent to Asana\'s Point Person ')], [0, true]);
    await c.x.ctx.close();
    c = await card(RW([wr('done', { done_at: iso(NOW - 3600e3) })]));
    check('agents: written an hour ago and Asana says something else: the note shows (a later change in Asana)', [c.note, (c.line || '').startsWith('Sent to Asana\'s Point Person ')], [1, true]);
    await c.x.ctx.close();
    c = await card(RW([wr('failed', { error: 'Karen Conlon has no Asana initials yet. Ask Matt to add them.' })]));
    check('agents: a failed write reads the failure line and offers Try again, no note', [c.note, c.line, c.retry], [0, 'Asana could not be updated: something went wrong. Tell Matt.', 1]);
    { const day = await card(RW([wr('failed', { error: 'Karen Conlon has no Asana initials yet. Ask Matt to add them.', asked_at: iso(NOW - 25 * 3600e3), done_at: iso(NOW - 25 * 3600e3) })]));
      check('agents: a failure more than a day old is not shown', [day.line, day.retry], [null, 0]); await day.x.ctx.close(); }
    await c.x.page.click('#agRetry');
    await settle(c.x.page);
    check('agents: Try again saves the same list again (which queues a new row)', c.x.saves.map(x => [x.p_set.core.agentIds, x.p_set.core.agentsConfirmed.from]), [[['katie-cook', 'tj-verdiglione'], ['katie-cook', 'tj-verdiglione']]]);
    await c.x.ctx.close();
    c = await card(RW([wr('done', { done_at: iso(NOW - 3600e3) }), { id: 'wz', property_id: 'p2', field: 'zip', status: 'failed', asked_at: iso(NOW - 60e3), error: 'x' }]));
    check('agents: a newer zip row never replaces the agents line', [c.line && c.line.startsWith('Sent to Asana'), c.retry], [true, 0]);
    await c.x.ctx.close();
    c = await card(RW([wr('waiting')]), [{ name: 'Sydney', initials: 'S', role: 'marketing' }]);
    check('agents: marketing sees the line and no Try again, Change or Add', [c.line, await c.x.page.$$eval('#agChange, #agRetry, #agConfirm', e => e.length)], ['Waiting to go to Asana', 0]);
    await c.x.ctx.close();
    // New Jersey and Florida: Asana has no Point Person field there, so the card says nothing of Asana
    for (const market of ['NJ', 'FL']) for (const w of [[], [wr('waiting')], [wr('done')], [wr('failed', { error: 'x' })]]) {
      const R = RW(w); R.properties[1].market = market; c = await card(R);
      check('agents: ' + market + ', ' + (w.length ? 'a ' + w[0].status : 'no') + ' write: no line, no Try again and no Point Person note', [c.line, c.retry, c.note, await c.x.page.$$eval('#agChange', e => e.length)], [null, 0, 0, 1]);
      await c.x.ctx.close();
    }
    // the card compares the people and the lead, not the order after the lead
    const SAME = ['john-gasdaska', 'tj-verdiglione', 'katie-cook'];
    for (const [name, from, sug, notes] of [['same people and lead, tail in another order', SAME, ['john-gasdaska', 'katie-cook', 'tj-verdiglione'], 0],
      ['a different lead', ['john-gasdaska', 'katie-cook'], ['katie-cook', 'john-gasdaska'], 1], ['a different set', ['john-gasdaska', 'katie-cook'], ['john-gasdaska', 'tj-verdiglione'], 1]]) {
      c = await card(RW([], { agentIds: from, agentsConfirmed: { from, on: '2026-09-01', by: 'M' }, suggestedAgentIds: sug }));
      check('agents: ' + name + ': ' + (notes ? 'the note shows' : 'no note'), c.note, notes);
      await c.x.ctx.close();
    }
    // a save records `from` as the list being written, so Asana's Point Person, once it says the same, raises no M11
    t = await open(browser, { rows: RW([]), path: P2 });
    await t.page.click('#agChange');
    await t.page.click('#agentsCard [data-down="0"]');
    await t.page.click('#agSave');
    await settle(t.page);
    s = t.saves[0] || {};
    check('agents: a save writes from = the saved list', s.p_set && [s.p_set.core.agentIds, s.p_set.core.agentsConfirmed.from], [['tj-verdiglione', 'katie-cook'], ['tj-verdiglione', 'katie-cook']]);
    await t.ctx.close();
  }
  }

  /* ---------- pitch ---------- */
  if (part(6)) {
  t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b' });
  p = t.page;
  check('pitch: date and outcome read-only', [(await text(p, '#pitchCard')).includes('Aug 4, 2026'), (await text(p, '#pitchCard')).includes('Open'), await p.$$eval('[data-edit], #factsCard', e => e.length)], [true, true, 0]);
  check('pitch: no Archive', await p.$$eval('#archive', e => e.length), 0);
  await p.click('#agConfirm');
  await settle(p);
  check('pitch: agents editable', t.saves[0] && [t.saves[0].p_table, t.saves[0].p_version, t.saves[0].p_set.core.agentIds], ['pitches', 3, ['elyse-gutman']]);
  check('pitch: no page errors', t.errors, []);
  await t.ctx.close();
  }

  /* ---------- development ---------- */
  if (part(7)) {
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  p = t.page;
  check('dev: 18 milestones', await p.$$eval('#msList li', e => e.length), 18);
  check('dev: slips on the milestone', (await text(p, 'li[data-ms="landClosed"]')).includes('re-dated 2 times, +9 days'), true);
  await p.click('[data-tick="permits"]');
  check('dev: the date starts at today', await p.$eval('#msDate', i => i.value), ymd(NOW));
  await p.fill('#msDate', '2026-10-03');
  await p.click('#msSave');
  await settle(p);
  s = t.saves[0] || {};
  const pm = (s.p_set && s.p_set.milestones && s.p_set.milestones.permits) || {};
  check('dev: tick by hand with a date', [s.p_table, s.p_version, pm.done, pm.on, pm.source, pm.confirmedBy, s.p_set && !!s.p_set.milestones.agreement],
    ['dev_projects', 4, true, '2026-10-03', 'Matt', 'Matt Bloomfield', true]);
  check('dev: tick logged', (s.p_changes || []).map(c => [c.field, c.note]), [['milestones', 'Permits / zoning ticked by hand: Oct 3.']]);
  await p.click('[data-untick="agreement"]');
  await settle(p);
  s = t.saves[1] || {};
  check('dev: untick turns it down (no source fills it again)', [s.p_set && s.p_set.milestones.agreement && [s.p_set.milestones.agreement.done, s.p_set.milestones.agreement.off, s.p_set.milestones.agreement.by], s.p_set && !!s.p_set.milestones.landClosed, (s.p_changes || []).map(c => [c.field, c.new_value && c.new_value.off, c.note])],
    [[false, true, 'Matt Bloomfield'], true, [['milestones', true, 'Agreement turned down.']]]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  check('dev: no ticks for a teammate', await t.page.$$eval('[data-tick], [data-untick]', e => e.length), 0);
  check('dev: a teammate sees no Turned down line', (await text(t.page, '#msCard')).includes('Turned down'), false);
  check('archive: no button for a teammate', await t.page.$('#archive'), null);
  await t.ctx.close();
  }

  /* ---------- new developments (2026-12): where each milestone came from, the Facts card, the nightly unit count ---------- */
  if (part(8)) {
  {
    const RN = rowsFor(), dn = RN.dev_projects[0];
    Object.assign(dn.milestones, {
      renders: { done: true, on: '2026-03-01', approx: true, source: 'Elliman', auto: true },
      architecturals: { done: false, inProgress: true, seen: '2026-04-02', source: 'SSDG', auto: true },
      permits: { done: false, off: true, by: 'Matt Bloomfield', at: '2026-05-01T12:00:00Z' },
      floorplans: { done: true, on: '2026-03-05', source: 'Asana', asanaGid: 'g9', auto: true } });
    dn.facts = { town: 'Brielle', units: 6, completion: 'Q4 2027', kind: 'multi', source: 'fact-sheet', checkedOn: ymd(NOW - 5 * 864e5) };
    dn.overview = { units: { total: 6, seen: 4, listed: 4, contract: 1, sold: 2, offElliman: 2, left: 3, approx: true } };
    t = await open(browser, { rows: RN, path: '/workspace/job/?dev=619-example-ave' });
    p = t.page;
    const said = k => text(p, 'li[data-ms="' + k + '"]');
    check('new dev: each milestone says where it came from', [(await said('renders')).includes('From Elliman'), (await said('renders')).includes('about'), (await said('floorplans')).includes('From Asana'),
      (await said('architecturals')).includes('From the South Street folder'), /in progress(?! since)/.test(await said('architecturals')) && /newest file Apr 2/.test(await said('architecturals')), (await said('agreement')).includes('Ticked by')], [true, true, true, true, true, true]);
    check('new dev: an in-progress milestone is no planned date', (await said('architecturals')).includes('(planned)'), false);
    check('new dev: an in-progress milestone has the ring dot; a done one the full dot; a turned-down one neither', await p.evaluate(() => ['architecturals', 'agreement', 'permits'].map(k => document.querySelector('li[data-ms="' + k + '"] .dt').className)), ['dt ip', 'dt m', 'dt']);
    await p.setViewportSize({ width: 375, height: 800 });
    check('new dev, phone: the Facts heading keeps its room; the status control drops below it with 40px buttons', await p.evaluate(() => { const h = document.querySelector('#devFactsCard .card-h h2').getBoundingClientRect(), s = document.querySelector('#dfStatus').getBoundingClientRect(); return [h.width > 40, s.top >= h.bottom - 1, document.querySelector('#dfStatus button').getBoundingClientRect().height >= 40]; }), [true, true, true]);
    await p.setViewportSize({ width: 1280, height: 900 });
    check('new dev: the owner sees Turned down, with Restore', [(await said('permits')).includes('Turned down by Matt Bloomfield'), !!(await p.$('[data-restore="permits"]'))], [true, true]);
    check('new dev: the units come right after the steps, the facts and milestones at the foot', await p.evaluate(() => { const at = ['ovHost', 'unitsCard', 'schedHost', 'devCardHost'].map(i => document.getElementById(i)); return at.every((e, i) => !i || !!(at[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)); }), true);
    check('new dev: the Facts card shows the town and completion', [(await text(p, '#devFactsHost')).includes('Brielle'), (await text(p, '#devFactsHost')).includes('Q4 2027')], [true, true]);
    check('new dev: the Units card counts from the nightly overview', (await text(p, '#unitsCard .card-n')) === '6 units: 2 sold, 1 in contract, 3 left. 2 have no listing yet, so they aren\'t shown', true);
    await p.click('[data-restore="permits"]');
    await settle(p);
    const rs = t.saves[0] || {};
    check('new dev: Restore clears the turned-down entry', [rs.p_set && 'permits' in rs.p_set.milestones, (rs.p_changes || []).map(c => c.note)], [false, ['Permits / zoning: the sources may fill it again.']]);
    check('new dev: no page errors', t.errors, []);
    await t.ctx.close();
  }
  }
  /* ---------- archive: a development by archived_at (0018), a listing by its stage; a click asks first ---------- */
  if (part(9)) {
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  p = t.page;
  check('archive: a development offers Archive, with its icon', [await text(p, '#archive'), await p.$$eval('#archive svg, #archive i.ph', e => e.length)], ['Archive', 1]);
  await openMore(p);
  await p.click('#archive');
  check('archive: the first click only asks', [await text(p, '#archive'), t.saves.length, (await text(p, '#arMsg')).startsWith('Click again to archive')], ['Confirm archive?', 0, true]);
  await p.click('#archive');
  await settle(p);
  s = t.saves[0] || {};
  check('archive: a development saves archived true, logged', [s.p_table, s.p_set, (s.p_changes || []).map(c => [c.field, c.old_value, c.new_value])],
    ['dev_projects', { archived: true }, [['archived', false, true]]]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING });
  p = t.page;
  await openMore(p);
  await p.click('#archive');
  await p.click('#archive');
  await settle(p);
  s = t.saves[0] || {};
  check('archive: a listing saves the Archived stage, logged', [s.p_table, s.p_set, (s.p_changes || []).map(c => [c.field, c.new_value])],
    ['properties', { stage: 'Archived' }, [['stage', 'Archived']]]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b' });
  check('archive: a pitch has no Archive button', await t.page.$('#archive'), null);
  await t.ctx.close();
  }
  /* ---------- stage 4: a closed deal archives itself and is never rewritten to Archived ---------- */
  if (part(10)) {
  for (const [stage, src, want] of [
    ['Sold', 'Asana', 'Closed in Asana (Sold). It\'s off the Overview and comes back if Asana moves the task back.'],
    ['Rented', 'Asana', 'Closed in Asana (Rented). It\'s off the Overview and comes back if Asana moves the task back.'],
    ['Off market', 'Asana', 'Closed in Asana (Off market). It\'s off the Overview.'],
    ['Off market', 'DE', 'Off Elliman (Off market). It\'s off the Overview and comes back if Elliman lists it again.']]) {
    const RC = rowsFor();
    Object.assign(RC.properties.find(x => x.slug === '100-example-st-4a'), { stage, stage_source: src });
    t = await open(browser, { path: LISTING, rows: RC });
    check('closed ' + stage + ' / ' + src + ': one line in place of the Archive button, never the word DE', [await t.page.$('#archive'), await text(t.page, '#closedNote')], [null, want]);
    check('closed ' + stage + ' / ' + src + ': the chip is the stage, not Archived', await text(t.page, '.hd h1 .pill'), stage);
    check('closed ' + stage + ' / ' + src + ': no page errors, nothing saved', [t.errors, t.saves.length], [[], 0]);
    await t.ctx.close();
  }
  {
    const RC = rowsFor();
    Object.assign(RC.properties.find(x => x.slug === '100-example-st-4a'), { stage: 'Archived', stage_source: 'Matt' });
    t = await open(browser, { path: LISTING, rows: RC });
    check('a hand-archived listing still offers Restore, no closed line', [await text(t.page, '#archive'), await t.page.$('#closedNote')], ['Restore', null]);
    await t.ctx.close();
  }
  }
  /* ---------- a development's build: Needs attention, Schedule, Budget (D109 to D114) ---------- */
  if (part(11)) {
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  p = t.page;
  check('build: no page errors', t.errors, []);
  const BC = '#' + await p.$eval('[data-fold="budget-heading"]', b => b.getAttribute('aria-controls'));
  const OVER = 'Heading for $62,500, $12,500 over the budget: $58,500 spent and $4,000 still planned.';
  check('build: the steps card: how far along, what is late, what is next', [await text(p, '#ovCard h2'), await p.$$eval('#ovCard .nx > div', e => e.map(x => x.querySelector('.lab').textContent + ': ' + [...x.querySelectorAll('.ln > b')].map(b => b.textContent).join(', ')))],
    ['2 of 5 steps done', ['Late: Roofing', 'Next: Stairs']]);
  check('build: the budget says what is spent of what, and how far over in its header', [await text(p, '#budgetCard .b-sum'), await text(p, '#budgetCard .card-n')], ['$58,500 spent of $50,000', '$12,500 over, 1 line']);
  check('build: where it is heading, and what the sheet needs looked at, behind one link', [await p.$eval('[data-fold="budget-heading"]', b => b.getAttribute('aria-expanded') !== null), await text(p, '[data-fold="budget-heading"]'), await text(p, BC + ' > p'), await p.$$eval(BC + ' li', e => e.map(x => x.textContent))],
    [true, 'Expected final cost, 3 to check', OVER, ['No estimate yet: Landscaping.', 'The sheet\'s TOTAL row says $60,000 spent; its lines add up to $58,500. This page uses the lines.', '1 payment with no receipt linked.']]);
  check('build: no Next milestone card', await p.$('#nextCard'), null);
  check('build: the header names the development\'s phase, and the build step in its hover', [await text(p, 'h1 .pill'), /^Now: Construction/.test(await p.$eval('h1 .pill', e => e.title))], ['Design', true]);
  const bands = () => p.$$eval('.g-tog', e => e.map(b => b.querySelector('b').textContent + ': ' + b.querySelector('span').textContent + (b.getAttribute('aria-expanded') === 'true' ? ', open' : '')));
  const named = () => p.$$eval('.g-row', e => e.map(r => r.querySelector('.g-name').firstChild.textContent));
  check('build: the schedule by phase: what is finished in one shut band, a phase with something late open', [await bands(), await named(), await text(p, '#schedCard .card-n')], [['Site Work: 1 late, open', 'Finished steps: 2 done'], ['Roofing', 'Stairs', 'Cleanup'], '2 of 5 done']);
  await p.click('[data-phase="Site Work"]');
  check('build: a phase folds, and the keyboard stays on it', [await named(), await p.$eval('[data-phase="Site Work"]', b => b.getAttribute('aria-expanded')), await p.evaluate(() => document.activeElement.dataset.phase)], [['Cleanup'], 'false', 'Site Work']);
  await p.click('[data-phase="Site Work"]');
  await p.click('.g-tog >> nth=-1');
  check('build: Finished steps opens in place, after what is open', (await named()).length, 5);
  await p.click('.g-tog >> nth=-1');
  check('build: a bar for each step with a date from this month on, the late one marked, its day in the Due column', [await p.$$eval('.g-bar', e => e.length), await p.$$eval('.g-row.s-late', e => e.length), await p.$$eval('.g-row .g-due', e => e.length)], [2, 1, 3]);
  await p.selectOption('#schedS', 'all');
  await p.selectOption('#schedSec', 'Construction');
  await p.selectOption('#schedS', 'late');
  check('build: filter by status', await p.$$eval('.g-row', e => e.map(r => r.querySelector('.g-name').firstChild.textContent)), ['Roofing']);
  await p.selectOption('#schedS', 'all');
  await p.click('[data-view="list"]');
  check('build: list view with what each waits on', await p.$$eval('.tbl.sched tbody tr', e => e.map(r => r.lastElementChild.textContent)), ['', '', 'Excavation', 'Roofing']);
  await p.selectOption('#schedSec', '');
  check('build: every phase', await p.$$eval('.tbl.sched tbody tr', e => e.length), 5);
  await p.fill('#schedQ', 'stai');
  check('build: search keeps focus', [await p.$$eval('.tbl.sched tbody tr', e => e.length), await p.evaluate(() => document.activeElement.id)], [1, 'schedQ']);
  check('build: every budget line starts with a capital', await p.$$eval('.blines .bl-n', e => e.every(x => !/^[a-z]/.test(x.textContent))), true);
  check('build: budget lines, most over first, then most spent', await p.$$eval('.blines li', e => e.map(l => l.querySelector('.bl-n').textContent + ' ' + l.querySelector('.bl-f').textContent)),
    ['Lumber $12,500 over', 'Architect $4,000 left', 'Landscaping No estimate']);
  await p.click('[data-up="1"]');
  check('build: the focus stays on the control after its card is drawn again', await p.evaluate(() => document.activeElement.dataset.up), '1');
  check('build: with upgrades, the sum follows', [(await text(p, '#budgetCard .b-sum')).split(' of ')[1], await p.$$eval('.blines li', e => e.length)], ['$80,000', 4]);
  check('build: the over line is marked', await p.$$eval('.blines li.over .bl-n', e => e.map(d => d.textContent)), ['Lumber']);
  check('build: payments newest first, missing receipt shown', [await text(p, '[data-fold="budget-pays"]'), await p.$$eval('.pays tbody tr td:first-child', e => e.map(d => d.textContent)), await text(p, '.pays .miss')],
    ['2 payments', ['May 20, 2026', 'Dec 16, 2025'], 'Missing']);
  await p.click('#budgetChange');
  await p.fill('#budgetSheet', 'https://example.com/nope');
  await p.click('#budgetLink [type="submit"]');
  check('build: a link that is not a sheet', [await text(p, '#budgetMsg'), t.writes.length], ['Paste the sheet\'s link from Google Sheets.', 0]);
  await p.fill('#budgetSheet', 'https://docs.google.com/spreadsheets/d/1_otherSheetId9876543210xyz/edit#gid=0');
  await p.click('#budgetLink [type="submit"]');
  await settle(p);
  const bw = t.writes.find(w => /^PATCH dev_budgets/.test(w)) || '';
  check('build: changing the sheet clears the old read', JSON.parse(bw.replace(/^PATCH dev_budgets /, '') || '{}'),
    { dev_project_id: 'd1', sheet_id: '1_otherSheetId9876543210xyz', budget: null, synced_at: null, error: null });
  check('build: logged', t.writes.some(w => /^POST changes .*"field":"budget_sheet".*Budget sheet changed\./.test(w)), true);
  await t.ctx.close();
  const RB = rowsFor();
  RB.dev_budgets = [];
  t = await open(browser, { rows: RB, path: '/workspace/job/?dev=619-example-ave' });
  check('build: no sheet yet: the owner links one', !!(await t.page.$('#budgetLink')), true);
  await t.page.fill('#budgetSheet', '1_brandNewSheetId0123456789');
  await t.page.click('#budgetLink [type="submit"]');
  await settle(t.page);
  check('build: first link is an insert', t.writes.some(w => /^POST dev_budgets .*"sheet_id":"1_brandNewSheetId0123456789"/.test(w)), true);
  await t.ctx.close();
  t = await open(browser, { rows: RB, path: '/workspace/job/?dev=619-example-ave', members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  check('build: a teammate sees the schedule, never a budget', [!!(await t.page.$('#schedCard')), await t.page.$('#budgetCard'), /estimate|\$/.test(await text(t.page, '#ovCard') + await text(t.page, '#schedCard')),
    await text(t.page, '#ovCard h2'), await t.page.$$eval('#ovCard .meter', e => e.length), await t.page.$$eval('#ovCard .lab', e => e.map(x => x.textContent))], [true, null, false, 'Next steps', 0, ['Late', 'Next']]);   // the count of steps and its bar are the builders' (build.js, stage 11b)
  await t.ctx.close();
  for (const [as, sees] of [['agent-nj', false], ['ops-nj-fl', true]]) {   // the owner's own sign-in can read the budget: View as leaves it off for a role that can't
    t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', rows: rowsFor(), init: `sessionStorage.setItem('gvc.viewas', '${as}')` });
    check('build: View as ' + as + ', the budget ' + (sees ? 'shows' : 'is left off'), await t.page.evaluate(() => [!!document.getElementById('schedCard'), !!document.getElementById('budgetCard'), !!document.getElementById('budgetOpen')]), [true, sees, sees]);
    await t.ctx.close();
  }
  /* no two cards on a job's page touch (Matt, 2026-12-21: Marketing materials and Finishes did), at a desk, a small window or a phone,
     for the owner and for an agent; and no two carry the same name */
  const cardGaps = pg => pg.evaluate(() => {
    const most = innerWidth <= 720 ? 28 : 24;   // a phone's cards stand a little further apart
    const c = [...document.querySelectorAll('#page .card, #page .ov-ph')].filter(e => !e.parentElement.closest('.card') && e.getClientRects().length)
      .map(e => ({ id: e.id || (e.querySelector('h2') || {}).textContent, r: e.getBoundingClientRect() })), bad = [];
    c.forEach(a => {
      const under = c.filter(b => b !== a && b.r.top >= a.r.top + 1 && b.r.left < a.r.right && b.r.right > a.r.left).sort((x, y) => x.r.top - y.r.top)[0];
      const gap = under && Math.round(under.r.top - a.r.bottom);
      const beside = under && c.some(b => b !== a && b.r.bottom > a.r.bottom && b.r.bottom <= under.r.top);   // a longer card next to it sets where the row below starts
      if (under && (gap < 16 || (gap > most && !beside))) bad.push(a.id + ' > ' + under.id + ': ' + gap);
    });
    return bad;
  });
  const GH = rowsFor(), GN = rowsFor();
  GH.dev_projects[0].house_listing_id = 'p1'; GH.properties[0].dev_project_id = 'd1';
  delete GN.dev_projects[0].schedule; GN.dev_budgets = [];   // no schedule and no budget read yet: nothing to put beside the Schedule
  GN.dev_projects[0].house_listing_id = 'p1'; GN.properties[0].dev_project_id = 'd1';
  const AGENT = [{ name: 'Katie Cook', initials: 'KC', role: 'team' }];
  for (const [name, rows, path, members] of [['a listing', rowsFor(), LISTING], ['a listing, an agent', rowsFor(), LISTING, AGENT], ['one house, an agent', GH, '/workspace/job/?dev=619-example-ave', AGENT], ['a development', rowsFor(), '/workspace/job/?dev=619-example-ave'],
    ['one house', GH, '/workspace/job/?dev=619-example-ave'], ['one house, no schedule', GN, '/workspace/job/?dev=619-example-ave']]) {
    t = await open(browser, { rows, path, members });
    for (const [w, h] of [[1440, 900], [1000, 800], [390, 844]]) {
      await t.page.setViewportSize({ width: w, height: h });
      check('cards: ' + name + ' at ' + w + ', the same gap between every two', await cardGaps(t.page), []);
    }
    await t.page.setViewportSize({ width: 1440, height: 900 });
    await t.page.waitForFunction(() => !document.querySelector('#whoCard'), null, { timeout: 5000 }).catch(() => {});   // the phone's own Agents card goes when the page is drawn for this width
    check('cards: ' + name + ', no two share a name', await t.page.$$eval('#page .card h2', e => e.map(x => x.textContent.trim()).filter((x, i, a) => a.indexOf(x) !== i)), []);
    if (name === 'one house, no schedule') check('cards: with nothing beside it, the Schedule is as wide as the cards above it',
      await t.page.evaluate(() => Math.round(document.getElementById('schedCard').getBoundingClientRect().width - document.getElementById('finCard').getBoundingClientRect().width)), 0);
    await t.ctx.close();
  }
  /* D141: a development that is one house is one page: the house's cards on the development's address */
  const R1H = rowsFor();
  R1H.dev_projects[0].house_listing_id = 'p1';
  R1H.properties[0].dev_project_id = 'd1';
  t = await open(browser, { rows: R1H, path: '/workspace/job/?dev=619-example-ave' });
  check('one house: the development page draws the house', [(await text(t.page, 'h1')).startsWith('619 Example Ave'), !!(await t.page.$('#factsHost')),
    !!(await t.page.$('#agentsHost')), !!(await t.page.$('#asanaCard')), !!(await t.page.$('#kitCard')),
    await t.page.$$eval('#msList li', e => e.length), await t.page.$('#unitsCard'), (await text(t.page, '#crumb')).startsWith('New Dev'), t.errors],
    [true, true, true, true, true, 9, null, true, []]);
  await t.ctx.close();
  // the single-house cut: the sale's milestones, no Stages, one Asana and one budget link, a short schedule, payments as a line
  R1H.properties[0].asana.section = 'Active Listings';
  t = await open(browser, { rows: R1H, path: '/workspace/job/?dev=619-example-ave' });
  p = t.page;
  check('one house: the land, the house and the sale milestones (the build is the Schedule\'s)', await p.$$eval('#msList li', e => e.map(l => l.dataset.ms)), ['landClosed', 'architecturals', 'permits', 'finishes', 'listingAgreement', 'showingAssets', 'listedUnits', 'contractsSales', 'closedOut']);
  check('one house: no Stages bar, no Section line, no suggestions card', [await p.$$eval('.steps-wrap', e => e.length), (await text(p, '#asanaCard')).includes('Section:'), await p.$$eval('#hintsCard, #hints', e => e.length)], [0, false, 0]);
  check('one house: Open in Asana only in the header', [await p.$$eval('#moreMenu a', e => e.map(a => a.id + ': ' + a.textContent.trim())), await p.$$eval('#asanaCard a.b, #msCard a.b, #schedCard .card-h a', e => e.length)], [['asanaLink: Its task in Asana'], 0]);
  check('one house: one budget sheet button, in the header', [await p.$$eval('.acts a', e => e.filter(a => /Budget/.test(a.textContent)).map(a => a.id)), await p.$$eval('#budgetCard .card-h a', e => e.length)], [['budgetOpen'], 0]);
  check('one house: the steps card says no money', /\$/.test(await text(p, '#ovCard')), false);
  check('one house: payments as a line to the sheet, receipts missing kept', [await p.$$eval('.pays table', e => e.length), await text(p, '#paysLine'),
    await p.$eval('#paysLine', a => a.getAttribute('href')), (await text(p, '#budgetCard .pays')).includes('1 payment with no receipt linked.')],
    [0, '2 payments, 1 with no receipt', 'https://docs.google.com/spreadsheets/d/1_exampleSheetId0123456789/edit', true]);
  check('one house: one Show late filter in place of the schedule controls', [await p.$$eval('#schedLate', e => e.length), await p.$$eval('#schedS, #schedSec, #schedQ, #schedCsv, [data-view]', e => e.length)], [1, 0]);
  const rowsShown = () => p.$$eval('#schedCard .g-row, #schedCard .tbl.sched tbody tr', e => e.length);
  const allRows = await rowsShown();
  await p.click('#schedLate');
  check('one house: Show late keeps only what is past target', [await p.$eval('#schedLate', b => b.getAttribute('aria-pressed')), await rowsShown(), (await text(p, '#schedCard')).includes('Roofing')], ['true', 1, true]);
  await p.click('#schedLate');
  check('one house: Show late again shows every phase', [await rowsShown(), allRows > 1], [allRows, true]);
  check('one house: Elliman\'s status with no internal id', (await text(p, '#factsHost')).includes('9001') || (await text(p, '.hd')).includes('9001'), false);
  check('one house: no page errors', t.errors, []);
  await t.ctx.close();
  delete R1H.properties[0].asana.section;
  // one marketing card: the development's own folder is a section inside it, never a second card (Matt, 11-03)
  R1H.dev_projects[0].scan = { scannedAt: '2026-11-03T07:00:00Z', groups: [{ name: 'FINAL RENDERS', url: 'https://drive.google.com/drive/folders/f1', count: 29, newest: '2026-10-19T12:00:00Z',
    files: [{ name: 'Left_Front.jpg', modified: '2026-10-19T12:00:00Z', url: 'https://drive.google.com/file/d/a1/view' }] }] };
  t = await open(browser, { rows: R1H, path: '/workspace/job/?dev=619-example-ave' });
  check('one house: one marketing card, the development folder inside it, no file names', [await t.page.$$eval('h2', e => e.filter(x => x.textContent === 'Marketing').length),
    await t.page.$$eval('#kitCard [data-dev-folder]', e => e.length), await t.page.$$eval('#kitCard [data-dev-folder] a', e => e.map(a => a.textContent.trim())),
    /Left_Front|\.jpg/.test(await text(t.page, '#kitCard')), t.errors],
    [1, 1, ['Open newest', 'Open folder'], false, []]);
  await t.ctx.close();
  t = await open(browser, { rows: R1H, path: '/workspace/job/?listing=100-example-st-4a' });
  await t.page.waitForURL(/[?]dev=619-example-ave/);
  check('one house: the listing address opens the development', [new URL(t.page.url()).search, t.errors], ['?dev=619-example-ave', []]);
  await t.ctx.close();
  /* places and deals: a place's other deals, on its page (made-up rows) */
  const RD = rowsFor();
  RD.properties[0].place_id = 'pl1';
  RD.properties.push(
    { id: 'p4', slug: '100-example-st-4a-rental', label: 'r', kind: 'rental', market: 'NYC', stage: 'Live', place_id: 'pl1', core: { address: '100 Example St', unit: '4A' } },
    { id: 'p5', slug: '100-example-st-4a-2019', label: 'o', kind: 'sale', market: 'NYC', stage: 'Sold', place_id: 'pl1', created_at: '2019-02-01T00:00:00Z',
      core: { address: '100 Example St', unit: '4A', price: 2000000, closePrice: 1900000 }, milestones: { listedOn: { on: '2019-03-01' }, closedOn: { on: '2019-06-15' } } },
    { id: 'p6', slug: '100-example-st-4a-2015', label: 'o', kind: 'sale', market: 'NYC', stage: 'Archived', place_id: 'pl1', created_at: '2015-02-01T00:00:00Z',
      core: { address: '100 Example St', unit: '4A', price: 1700000 } });
  t = await open(browser, { rows: RD, path: LISTING });
  p = t.page;
  check('deals: the card sits under the facts', await p.evaluate(() => { const f = document.getElementById('factsCard'), d = document.getElementById('dealsCard');
    return !!(f && d && (f.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING)); }), true);
  check('deals: the rental is a link, this page is marked, past deals are rows, newest first', [await p.$$eval('#dealsCard [data-deal-live]', e => e.map(x => (x.textContent.replace(/\s+/g, ' ').trim() + ' ' + [...x.querySelectorAll('a')].map(a => a.getAttribute('href'))).trim())),
    await p.$$eval('#dealsCard details', e => e.map(x => x.querySelector('summary').textContent))],
    [['Sale · Live This page', 'Rental · Live ../job/?listing=100-example-st-4a-rental'], ['2019 · Sale · $1,900,000 · Sold', '2015 · Sale · Archived']]);
  await p.click('#dealsCard details summary');
  check('deals: a past deal opens to its dates and its page', [await p.$eval('#dealsCard details', d => d.open), await p.$eval('#dealsCard details .deal-row', e => e.textContent.replace(/\s+/g, ' ').trim()),
    await p.$eval('#dealsCard details a', a => a.getAttribute('href')), t.errors],
    [true, 'Listed Mar 1, 2019 · Closed Jun 15, 2019 Open', '../job/?listing=100-example-st-4a-2019', []]);
  await t.ctx.close();
  t = await open(browser, { rows: RD, path: '/workspace/job/?listing=20-sample-ave-7b' });
  check('deals: a one-deal job\'s page is unchanged', [await t.page.$('#dealsCard'), t.errors], [null, []]);
  await t.ctx.close();
  RD.dev_projects[0].house_listing_id = 'p1';
  RD.properties[0].dev_project_id = 'd1';
  t = await open(browser, { rows: RD, path: '/workspace/job/?dev=619-example-ave' });
  check('deals: a single-house development\'s page shows the card', [await t.page.$$eval('#dealsCard [data-deal-live]', e => e.length), await t.page.$$eval('#dealsCard details', e => e.length), t.errors], [2, 2, []]);
  await t.ctx.close();
  /* overhaul 8: every step of the listing page's tour is on the page, for an editor and for the shared sign-in */
  t = await open(browser, { path: LISTING });
  check('tour: every job-page step is on the page (owner)', await t.page.evaluate(() => GVC_WALK.missing('job', { role: 'owner' })), []);
  await t.page.evaluate(() => GVC_WALK.start('job', { role: 'owner' }));
  check('tour: the editor is told an edit goes to Asana', (await t.page.$eval('.walk', e => e.textContent)).includes('Step 1 of 5'), true);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
  check('tour: every job-page step is on the page (shared sign-in)', await t.page.evaluate(() => GVC_WALK.missing('job', { role: 'shared' })), []);
  // live review 1: the steps run top to bottom, step 1 has no Back, a folded Facts card opens for its step,
  // and a second tour leaves no second resize listener behind
  check('tour: listing steps in page order', await t.page.evaluate(() => GVC_WALK.STEPS.job.map(s => s.id)), ['stages', 'kit', 'facts', 'sellers', 'factsRead', 'notes', 'notesOwn', 'notesRead']);   // stage 8: the notes step has a wording per view
  check('tour: the shared sign-in has no Resell tab, so the nav marks none on a listing', await t.page.$eval('.nav a[aria-current="page"]', a => a.textContent.trim()).catch(() => null), null);
  check('tour: no Back on step 1', await t.page.evaluate(() => { GVC_WALK.start('job', { role: 'shared' }); const b = document.querySelector('.walk [data-w=back]'); return getComputedStyle(b).display; }), 'none');
  check('tour: the Facts step opens its card', await t.page.evaluate(() => {
    document.querySelector('.walk [data-w=skip]').click();
    const card = document.querySelector('#factsHost .card'); card.classList.add('cz-shut');
    GVC_WALK.start('job', { role: 'shared' });
    document.querySelector('.walk [data-w=next]').click(); document.querySelector('.walk [data-w=next]').click();
    const open = !card.classList.contains('cz-shut'); document.querySelector('.walk [data-w=skip]').click(); return open;
  }), true);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  check('tour: a development has its own tour', [await t.page.getAttribute('body', 'data-walk'), await t.page.evaluate(() => GVC_WALK.start('dev', { role: 'owner' }) && document.querySelector('.walk-of').textContent)],
    ['dev', 'Step 1 of ' + await t.page.evaluate(() => GVC_WALK.steps('dev', { role: 'owner' }).filter(s => { const e = document.querySelector(s.target); return e && !e.hidden && e.getClientRects().length; }).length)]);   // stage 8: a step per wording of the notes, so count the owner's own
  check('tour: a development\'s tour has its facts, milestones and notes', await t.page.evaluate(() => [GVC_WALK.steps('dev', { role: 'owner' }).some(s => s.id === 'facts'), GVC_WALK.missing('dev', { role: 'owner' }).filter(id => id === 'facts' || id === 'milestones' || id === 'notes')]), [true, []]);
  check('tour: the nav marks New Dev on a development', await t.page.$eval('.nav a[aria-current="page"]', a => a.textContent.trim()), 'New Dev');
  check('tour: no page errors on the development', t.errors, []);
  await t.ctx.close();

  /* overhaul 7b: a development's units, from Elliman's listings at its street */
  const RU = rowsFor();
  RU.dev_projects.push({ id: 'd2', slug: 'le-reve', label: 'Le Reve', market: 'FL', version: 1, milestones: {}, asana_map: {}, milestone_hints: [] });
  const de = (id, unit, status, price) => ({ de_listing_id: id, raw: { street: '200 E Boca Raton Rd', unit, city: 'Boca Raton', beds: 4, baths: 4, halfBaths: 1, sqft: 4200, price, status,
    listingUrl: 'https://www.elliman.com/listing/x/' + id } });
  RU.de_listings = [de('1', 'E', 'Active', 5550000), de('2', 'C', 'Pending', 4499000), de('3', 'B', 'Active', 4799000),
    { de_listing_id: '4', raw: { street: '12 Other St', unit: '1', status: 'Active', price: 1 } }];
  t = await open(browser, { rows: RU, path: '/workspace/job/?dev=le-reve' });
  check('units: Elliman\'s units at its street, for sale first, in plain words', [await text(t.page, '#unitsCard .card-n'),
    await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => r.cells[0].textContent + ' ' + r.cells[3].textContent + ' ' + r.cells[4].textContent)),
    (await text(t.page, '.hd .sub')).includes('Building in Boca Raton, Florida'), t.errors],
    ['2 for sale, 1 in contract', ['B $4,799,000 For sale', 'E $5,550,000 For sale', 'C $4,499,000 In contract'], true, []]);
  await t.ctx.close();
  // P2-11: a read that fails is said, never taken for "none listed"
  for (const phone of [false, true]) {
    const x = await open(browser, { rows: RU, path: '/workspace/job/?dev=le-reve', refuseTables: ['de_listings'], phone });
    check('units: Elliman\'s listings can\'t be read: said, never "none listed"' + (phone ? ', on a phone' : ''), [await text(x.page, '#unitsCard [data-unread]'), /None listed|no listing yet/.test(await text(x.page, '#unitsCard'))], ['The listings couldn\'t be read. Reload the page to try again.', false]); await x.ctx.close();
  }
  // decision 71: a development opens onto its units; a unit with a deal (helper/dev-units.js) opens that deal
  RU.properties.push({ id: 'u3', slug: '200-e-boca-raton-rd-residence-b', label: '200 E Boca Raton Rd, Residence B, Boca Raton, FL', stage: 'Live', stage_source: 'DE',
    kind: 'sale', market: 'FL', dev_project_id: 'd2', de_listing_id: '3', asana_gid: null, core: { address: '200 E Boca Raton Rd', unit: 'B' } });
  t = await open(browser, { rows: RU, path: '/workspace/job/?dev=le-reve' });
  check('a Le Reve unit with a deal shows Open', [await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => r.cells[0].textContent + ' ' + r.cells[5].textContent.trim() + ' ' +
    (r.cells[5].querySelector('a') || { getAttribute: () => '' }).getAttribute('href'))), t.errors],
    [['B Open ../job/?listing=200-e-boca-raton-rd-residence-b', 'E Elliman https://www.elliman.com/listing/x/1', 'C Elliman https://www.elliman.com/listing/x/2'], []]);
  check('a Le Reve unit with a deal shows Open: the page asks for each house\'s Elliman id', await t.page.evaluate(() => performance.getEntriesByType('resource')
    .some(e => /\/properties\?dev_project_id=eq\.d2&select=[^&]*de_listing_id/.test(decodeURIComponent(e.name)))), true);
  await t.ctx.close();
  // a unit Elliman has dropped: no page says it is Active or for sale; the day is the recorded one (M44), never worked out from an old read
  {
    const SEEN = '2026-12-04', GONE = { list: [{ code: 'M44', key: 'M44', text: 'Last seen on Elliman Dec 4.', values: { lastSeen: SEEN }, since: SEEN, who: [] }], dismissed: {} };
    const SAY = d => 'Last seen on Elliman ' + d, on = 'Dec 4' + (new Date().getFullYear() === 2026 ? '' : ', 2026');
    const unitPage = async (over, o) => {
      const R = JSON.parse(JSON.stringify(RU)); Object.assign(R.properties.find(p => p.id === 'u3'), { match: GONE, milestones: { listedOn: { on: '2026-06-01' } } }, over); if (o && o.rows) o.rows(R);
      const x = await open(browser, Object.assign({ rows: R, path: '/workspace/job/?listing=200-e-boca-raton-rd-residence-b' }, (o || {}).open));
      const got = await x.page.evaluate(() => ({ pill: (document.querySelector('.hd .pill.own') || {}).textContent, h2: (document.querySelector('#stagesCard h2') || {}).textContent, now: document.querySelectorAll('#stagesCard [aria-current]').length,
        next: (document.querySelector('#nextTile') || {}).textContent || '', line: [(document.querySelector('#nowLine') || {}).textContent, (document.querySelector('.jh-el') || {}).textContent].join(' ') }));
      got.all = await x.page.evaluate(() => document.body.innerText); got.deals = await x.page.$$eval('#dealsCard [data-deal-live]', l => l.map(e => e.textContent.trim())); got.go = await x.page.$$eval('a[href*="elliman.com/listing"]', l => l.length);
      const errs = x.errors; await x.ctx.close(); if (o && o.whole) return got; return [got.pill, got.h2.trim(), got.now, got.next, /Dec 4/.test(got.line), errs];
    };
    check('a dropped unit\'s page: its heading and its stages say so, and nothing is next', await unitPage({}), ['Not on Elliman', SAY(on), 0, '', true, []]);
    check('a dropped unit whose line was answered on Errors still isn\'t Active', (await unitPage({ match: Object.assign({}, GONE, { dismissed: { M44: { values: { lastSeen: SEEN } } } }) })), ['Not on Elliman', SAY(on), 0, '', true, []]);
    // ...on a computer and a phone: no words anywhere that Elliman has it active, and no button to a page that is gone
    for (const phone of [false, true]) {
      const g = await unitPage({ match: Object.assign({}, GONE, { dismissed: { M44: { values: { lastSeen: SEEN } } } }), de: { status: 'Active', listingUrl: 'https://www.elliman.com/listing/x/3' } }, { whole: true, open: { phone } });
      check('a dropped unit, answered on Errors: nothing says active' + (phone ? ', on a phone' : ''), [g.pill, /Elliman: active|On Elliman\s*:?\s*Active/i.test(g.all), g.go], ['Not on Elliman', false, 0]);
    }
    // another deal at its place: the Deals card says the same of each
    const two = await unitPage({ place_id: 'plU' }, { whole: true, rows: R => { const u = R.properties.find(p => p.id === 'u3'); R.properties.push(Object.assign({}, u, { id: 'u4', slug: 'b-rental', kind: 'rental', de_listing_id: '33', match: { list: [], dismissed: {} } })); } });
    check('a dropped unit with a rental still on: each says its own in Deals here', two.deals.sort(), ['Rental · Live', 'Sale · Not on Elliman This page'].sort());
    check('a dropped unit in contract keeps its stage, with the line beneath', await unitPage({ stage: 'In contract' }).then(r => [r[0], r[2], r[4]]), ['In contract', 1, true]);
    check('a unit Elliman still shows is as it was', (await unitPage({ match: { list: [], dismissed: {} } })).slice(0, 3), ['Live', 'Live since Jun 1' + on.slice(5), 1]);   // words.js says Active on the real page
    check('a house development\'s home keeps Asana\'s stage', (await unitPage({}, { rows: R => { R.dev_projects.find(d => d.id === 'd2').facts = { homes: 2 }; } }))[0], 'Live');
    const list = async (match, seenOn, more) => {
      const R = JSON.parse(JSON.stringify(RU)); Object.assign(R.properties.find(p => p.id === 'u3'), { match }); R.de_listings.find(d => d.de_listing_id === '3').last_seen = seenOn; if (more) more(R);
      const x = await open(browser, { rows: R, path: '/workspace/job/?dev=le-reve' }), got = [await text(x.page, '#unitsCard .card-n'), await x.page.$$eval('#unitsCard tbody tr', rs => rs.filter(r => r.cells[0].textContent === 'B').map(r => r.cells[4].textContent)[0])];
      if (more) got.push(await x.page.$$eval('#unitsCard tbody tr', rs => rs.filter(r => r.cells[0].textContent === 'B').map(r => !!r.querySelector('a[href*="residence-b"]')))); await x.ctx.close(); return got;
    };
    check('the development\'s list: a dropped unit isn\'t for sale', await list(GONE, iso(NOW - 40 * 864e5)), ['1 for sale, 1 in contract, 1 not on Elliman', 'Not on EllimanLast seen ' + on]);
    const stageOf = s => R => { R.properties.find(p => p.id === 'u3').stage = s; };
    check('the development\'s list: in contract here and dropped keeps In contract, with the day', (await list(GONE, iso(NOW - 27 * 864e5), stageOf('In contract'))).slice(0, 2), ['1 for sale, 2 in contract', 'In contract' + SAY(on)]);
    check('the development\'s list: one back at Prep, still gone from Elliman, says so', /^For saleLast seen on Elliman /.test((await list(null, iso(NOW - 10 * 864e5), stageOf('Prep')))[1]), true);
    const again = (drop) => R => { const o = R.de_listings.find(d => d.de_listing_id === '3'); o.property_id = 'u3'; R.de_listings.push(Object.assign({}, o, { de_listing_id: '30', last_seen: drop ? iso(NOW - 27 * 864e5) : iso(NOW) })); };
    check('the development\'s list: put back on under a new number, then dropped: one line, not for sale', await list(GONE, iso(NOW - 60 * 864e5), again(true)), ['1 for sale, 1 in contract, 1 not on Elliman', 'Not on EllimanLast seen ' + on, [true]]);
    check('the development\'s list: put back on under a new number: one line, for sale, and it opens its page', await list({ list: [], dismissed: {} }, iso(NOW - 60 * 864e5), again(false)), ['2 for sale, 1 in contract', 'For sale', [true]]);
    check('the development\'s list: put back on, then off the market here: not for sale', await list({ list: [], dismissed: {} }, iso(NOW - 60 * 864e5), R => { again(true)(R); R.properties.find(p => p.id === 'u3').stage = 'Off market'; }).then(r => /^Off market/.test(r[1])), true);
    check('the development\'s list: the sale dropped, its rental still on: the rental stays for rent', await list(GONE, iso(NOW), R => { const o = R.de_listings.find(d => d.de_listing_id === '3'); R.de_listings.push(Object.assign({}, o, { de_listing_id: '31', property_id: 'u3', kind: 'rental' })); }).then(r => r[0]), '1 for rent, 1 for sale, 1 in contract, 1 not on Elliman');
    check('the development\'s list: last in contract on Elliman, then dropped, and Live here: the same words as its page', await list(GONE, iso(NOW - 40 * 864e5), R => { R.de_listings.find(d => d.de_listing_id === '3').raw.status = 'Pending'; }).then(r => r[1]), 'Not on EllimanLast seen ' + on);
    check('the development\'s list: for sale on Elliman, and a rental of it being prepared here: both are in the list', await list({ list: [], dismissed: {} }, iso(NOW), R => { R.properties.push(Object.assign({}, R.properties.find(p => p.id === 'u3'), { id: 'u5', slug: 'b-rental', kind: 'rental', stage: 'Prep', de_listing_id: null })); }).then(r => r[0]), '2 for sale, 1 in contract, 1 not listed yet');
    { const only = k => R => { Object.assign(R.properties.find(p => p.id === 'u3'), { stage: 'Prep', de_listing_id: null }); R.de_listings.forEach(d => { if (d.de_listing_id === '3') Object.assign(d, { property_id: null, kind: k }); }); R.dev_projects.find(d => d.slug === 'le-reve').overview = { units: { total: 6, sold: 0, contract: 1, left: 5, offElliman: 3 } }; };
      const n = async k => ((await list({ list: [], dismissed: {} }, iso(NOW), only(k)))[0].match(/(\d+) ha(?:s|ve) no listing yet/) || [])[1];
      check('the development\'s list: Elliman shows only a rental of it, and our sale is being prepared: the sale has a line, so it isn\'t counted as missing one', [await n('sale'), await n('rental')], ['3', '2']); }
    check('the development\'s list: none of Elliman\'s read: a dropped one still isn\'t for sale', await list(GONE, null, R => { R.de_listings = []; }).then(r => r[1]), 'Not on EllimanLast seen ' + on);
    check('the development\'s list: days of failed reads don\'t make a unit say it has gone', await list(null, iso(NOW - 10 * 864e5)), ['2 for sale, 1 in contract', 'For sale']);
  }
  // a rental reads For rent with its month, and a home whose listing here is off the market isn't for sale
  RU.properties[RU.properties.length - 1].stage = 'Off market';
  RU.de_listings[0].kind = 'rental'; RU.de_listings[0].raw.price = 6500;
  t = await open(browser, { rows: RU, path: '/workspace/job/?dev=le-reve' });
  check('units: a rental says so, and one taken off the market isn\'t for sale', [await text(t.page, '#unitsCard .card-n'), await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => r.cells[0].textContent + ' ' + r.cells[3].textContent + ' ' + r.cells[4].firstChild.textContent)), t.errors],
    ['1 for rent, 1 in contract, 1 off market', ['E $6,500/mo For rent', 'C $4,499,000 In contract', 'B $4,799,000 Off market'], []]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  check('units: a development with no known street and no houses has no Units card', await t.page.$('#unitsCard'), null);
  await t.ctx.close();
  /* overhaul 7b-2: no units on Elliman, so its own house listings, each opening its page */
  const RHU = rowsFor();
  RHU.properties.push(
    { id: 'h2', slug: '619-example-ave-house-2', label: '619 Example Ave, House 2', stage: 'Prep', kind: 'sale', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 2', price: 2500000 } },
    { id: 'h1', slug: '619-example-ave-house-1', label: '619 Example Ave, House 1', stage: 'Live', kind: 'sale', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 1', price: 2400000, beds: 4, baths: 3, halfBaths: 1, sqft: 3100 } },
    { id: 'h3', slug: '619-example-ave-house-3', label: 'Old house', stage: 'Archived', kind: 'sale', dev_project_id: 'd1', core: { unit: 'House 3' } });
  t = await open(browser, { rows: RHU, path: '/workspace/job/?dev=619-example-ave' });
  check('units: the development’s own houses, for sale first, each opening its page', [await text(t.page, '#unitsCard .card-n'),
    await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => [...r.cells].map(c => c.textContent.trim()).join(' | '))),
    await t.page.$$eval('#unitsCard tbody a', as => as.map(a => a.getAttribute('href'))), t.errors],
    ['1 for sale, 1 not listed yet',
      ['House 1 | 4 bd / 3.5 ba | 3,100 sq ft | $2,400,000 | For sale | Open', 'House 2 |  |  | $2,500,000 | Not listed yet | Open'],
      ['../job/?listing=619-example-ave-house-1', '../job/?listing=619-example-ave-house-2'], []]);
  await t.ctx.close();
  /* stage 6, decision 47: a house that is over shows Elliman's close price or nothing; Elliman's own units keep their price */
  const RSO = rowsFor();
  RSO.properties.push(
    { id: 'h1', slug: '619-example-ave-house-1', label: '619 Example Ave, House 1', stage: 'Sold', kind: 'sale', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 1', price: 2400000 } },
    { id: 'h2', slug: '619-example-ave-house-2', label: '619 Example Ave, House 2', stage: 'Sold', kind: 'sale', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 2', price: 2500000, closePrice: 2350000 } },
    { id: 'h3', slug: '619-example-ave-house-3', label: '619 Example Ave, House 3', stage: 'Live', kind: 'sale', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 3', price: 2600000 } });
  t = await open(browser, { rows: RSO, path: '/workspace/job/?dev=619-example-ave' });
  check('units: a sold house shows its close price or an empty cell, never Asana\'s asking price; a live one keeps its price',
    await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => r.cells[0].textContent.trim() + ' | ' + r.cells[3].textContent.trim() + ' | ' + r.cells[4].textContent.trim())),
    ['House 3 | $2,600,000 | For sale', 'House 1 |  | Sold', 'House 2 | $2,350,000 | Sold']);
  await t.ctx.close();
  const RSE = rowsFor();
  RSE.dev_projects.push({ id: 'd2', slug: 'le-reve', label: 'Le Reve', market: 'FL', version: 1, milestones: {}, asana_map: {}, milestone_hints: [] });
  RSE.de_listings = [{ de_listing_id: '9', raw: { street: '200 E Boca Raton Rd', unit: 'S', city: 'Boca Raton', price: 4100000, status: 'Sold', listingUrl: 'https://www.elliman.com/listing/x/9' } }];
  t = await open(browser, { rows: RSE, path: '/workspace/job/?dev=le-reve' });
  check('units: a sold Elliman unit with no close price still shows Elliman\'s price', await t.page.$$eval('#unitsCard tbody tr', rs => rs.map(r => r.cells[0].textContent.trim() + ' | ' + r.cells[3].textContent.trim())), ['S | $4,100,000']);
  await t.ctx.close();
  /* D142: a development's Finishes card, the finish sheet read live from its Drive folder */
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', drive: { finishes: {} } });
  await t.page.waitForFunction(() => !/Reading Drive/.test((document.getElementById('finBody') || {}).textContent || 'x'));
  check('finishes: no sheet says so, nothing made up', [await text(t.page, '#finCard h2'), (await text(t.page, '#finBody')).startsWith('No finish sheet yet.'),
    await t.page.$('#finCard iframe'), await t.page.evaluate(() => window.__driveLog.fin), t.errors], ['Finishes', true, null, ['Finishes'], []]);
  await t.ctx.close();
  RU.dev_projects.filter(d => d.slug === 'le-reve')[0].drive_folder = 'GVC - Florida/New Development/3 - Le Reve';
  t = await open(browser, { rows: RU, path: '/workspace/job/?dev=le-reve', drive: { finishes: { '0 - Approved Assets/Finishes': [
    { name: 'Le Reve Finish Schedule.pdf', kind: 'file', modified: '2026-11-04T13:05:00Z', url: 'https://drive.google.com/file/d/fin1/view' }] } } });
  await t.page.route('https://drive.google.com/**', r => r.abort());
  await t.page.waitForSelector('#finCard iframe');
  check('finishes: Le Reve shows its sheet in the Drive viewer, colours to be confirmed, no file name', [
    await t.page.$eval('#finCard iframe', f => f.getAttribute('src')), (await text(t.page, '#finCard .fin-tbc')).startsWith('To be confirmed'),
    /Le Reve Finish Schedule/.test(await text(t.page, '#finCard')), await t.page.$$eval('#finCard .kr a', as => as.map(a => a.textContent.trim())), t.errors],
    ['https://drive.google.com/file/d/fin1/preview', true, false, ['Open'], []]);
  await t.ctx.close();
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', drive: { state: 'not-connected' } });
  check('finishes: without Drive, says Connect Drive (stage 8)', [(await text(t.page, '#finBody')).includes('Connect Drive'), t.errors], [true, []]);
  await t.ctx.close();
  /* overhaul 7b-1: a development's Marketing materials, from the nightly scan of its folder (0023) */
  t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
  check('dev files: no card before the first scan', await t.page.$('#devFilesCard'), null);
  await t.ctx.close();
  const RF = rowsFor();
  RF.dev_projects[0].scan = { scannedAt: '2026-11-03T07:00:00Z', folderUrl: 'https://drive.google.com/drive/folders/root1', looseTop: 2, groups: [
    { name: 'FINAL RENDERS', url: 'https://drive.google.com/drive/folders/f1', count: 29, newest: '2026-10-19T12:00:00Z',
      files: [{ name: 'Left_Front.jpg', modified: '2026-10-19T12:00:00Z', url: 'https://drive.google.com/file/d/a1/view' }, { name: 'odd.png', modified: '2026-10-18T12:00:00Z', url: 'javascript:alert(1)' }] },
    { name: '2 - Marketing Assets', url: 'https://drive.google.com/drive/folders/m1', count: 9, newest: '2026-11-05T12:00:00Z', files: [], events: [{ name: 'Gala 2026-12-07', url: 'https://drive.google.com/drive/folders/e1',
      pieces: [{ name: 'Trifold', modified: '2026-11-01T12:00:00Z', url: 'https://drive.google.com/file/d/t1/view' }, { name: 'Bad', modified: '2026-11-01T12:00:00Z', url: 'javascript:alert(1)' }] }] },
    { name: 'Site Plan', url: null, count: 1, newest: '2026-05-15T12:00:00Z', files: [] }] };
  const RA = JSON.parse(JSON.stringify(RF)), at = (name, day, id) => ({ name, modified: day + 'T12:00:00Z', url: 'https://drive.google.com/file/d/' + id + '/view' });
  RA.dev_projects[0].scan.groups.unshift({ name: '0 - Approved Assets', url: 'https://drive.google.com/drive/folders/ap', count: 9, newest: '2026-11-05T12:00:00Z',
    files: [at('Render 9.png', '2026-11-05', 'r9')],
    pieces: { brochure: at('Brochure 11x17.pdf', '2026-05-13', 'br2'), factsheet: at('Fact Sheet.pdf', '2026-05-13', 'fs'), finishes: { name: 'Finishes.pdf', modified: '2026-05-13T12:00:00Z', url: 'javascript:alert(1)' } } });;
  t = await open(browser, { rows: RA, path: '/workspace/job/?dev=619-example-ave', members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  check('dev files, an agent: the approved pieces by kind, the newest of each, and no folder rows', [await t.page.$$eval('#devFilesCard [data-approved]', a => a.map(x => x.querySelector('b').textContent + ' | ' + x.href.replace(/[?&]authuser=[^&]*/, ''))), await t.page.$$eval('#devFilesCard [data-dev-folder]', e => e.length), /\.pdf/.test(await text(t.page, '#devFilesCard')), t.errors],
    [['Brochure | https://drive.google.com/file/d/br2/view', 'Fact sheet | https://drive.google.com/file/d/fs/view'], 0, false, []]);
  await t.ctx.close();
  t = await open(browser, { rows: RF, path: '/workspace/job/?dev=619-example-ave', members: [{ name: 'Karl Brisard', initials: 'KB', role: 'ops' }] });
  check('dev files: each folder, its count and newest files; a teammate opens, never makes', [await text(t.page, '#devFilesCard h2'),
    await t.page.$$eval('#devFilesCard [data-dev-folder]', rs => rs.map(r => r.dataset.devFolder + ' | ' + r.querySelector('.d').textContent + ' | ' + r.querySelectorAll('a').length)),
    await t.page.$$eval('#devFilesCard [data-dev-piece]', rs => rs.map(r => r.dataset.devPiece + ' | ' + r.querySelector('b').textContent + ' | ' + r.querySelector('small').textContent)),
    await t.page.$$eval('#devFilesCard a', as => as.map(a => a.getAttribute('href'))),
    /Make|Rebuild/.test(await text(t.page, '#devFilesCard')), t.errors],
    ['Marketing', ['FINAL RENDERS | 29 files, newest Oct 19. Read Nov 3 | 2', '2 - Marketing Assets | 9 files, newest Nov 5. Read Nov 3 | 2', 'Site Plan | 1 file, newest May 15. Read Nov 3 | 0'],
      ['Gala 2026-12-07 | Trifold | Trifold | Gala 2026-12-07, Nov 1'],
      ['https://drive.google.com/file/d/a1/view', 'https://drive.google.com/drive/folders/f1', 'https://drive.google.com/drive/folders/m1', 'https://drive.google.com/file/d/t1/view'], false, []]);
  await t.ctx.close();
  /* a phone has the same cards in the same order: the steps (what is late, what is next) first */
  t = await open(browser, { phone: true, rows: RHU, path: '/workspace/job/?dev=619-example-ave' });
  check('phone: the steps card first, then the units, one column', [await t.page.evaluate(() => { const y = id => document.getElementById(id).getBoundingClientRect(), a = y('ovCard'), u = y('unitsCard'), s = y('schedCard'); return [a.bottom <= u.top, u.bottom <= s.top, a.left === s.left]; }),
    await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), t.errors], [[true, true, true], true, []]);
  await t.ctx.close();
  {
    const RPH = JSON.parse(JSON.stringify(RHU)), gone = 'https://media.elliman.com/gone.jpg', there = 'https://media.elliman.com/there.jpg';
    RPH.properties.filter(x => x.dev_project_id === 'd1').forEach((x, i) => { x.stage = i ? 'In contract' : 'Live'; x.de = Object.assign({}, x.de, { cover: i ? there : gone }); x.cover = x.de.cover; });
    const n = RPH.properties.filter(x => x.dev_project_id === 'd1').length;
    t = await open(browser, { phone: true, firstVisit: true, photos: [there], rows: RPH, path: '/workspace/job/?dev=619-example-ave' });
    const p = t.page, see = () => p.evaluate(() => ({ sq: [...document.querySelectorAll('.sqs > .sq, .sqs > .more > .sq')].map(x => x.textContent.trim()), over: document.body.classList.contains('over'),
      late: (document.querySelector('#ovCard h2') || {}).textContent, shut: document.getElementById('schedCard').classList.contains('cz-shut'), units: document.querySelectorAll('#unitsCard .rs .pic').length, table: document.querySelectorAll('#unitsCard table').length,
      links: document.querySelectorAll('#unitsCard a.rs').length === document.querySelectorAll('#unitsCard .rs').length && [...document.querySelectorAll('#unitsCard a.rs')].every(a => /job\/\?listing=/.test(a.getAttribute('href'))) }));
    const v = await see();
    check('phone, a development: squares, its lists, its homes as rows with a picture or a tile each, the schedule folded', [v.sq.includes('Links'), v.late === 'Late' || v.late === 'Next', v.shut, v.units === n && n > 0, v.table, v.links], [true, true, true, true, 0, true]);
    await p.waitForFunction(() => { const i = document.getElementById('leadPhoto'); return i && i.complete && i.naturalWidth; }, null, { timeout: 5000 }).catch(() => {});
    check('phone, a development: the first home\'s photo is gone, so the next one\'s is at the top', await p.evaluate(c => { const i = document.getElementById('leadPhoto'); return !!i && i.src === GVC_PHOTO.src(c, 960) && document.body.classList.contains('over'); }, there), true);
    check('phone, a development: its phase is under its name, as it is in the phases below', await p.evaluate(() => { const h = document.querySelector('#phaseCard h2'), s = document.querySelector('.hd .sub'); return !h || s.textContent.includes(h.textContent === 'Build' ? 'uild' : h.textContent); }), true);
    check('phone, a development: the photos are tried in turn, one for sale first, our copy before Elliman\'s own', await p.evaluate(([a, b]) => { const c = GVC_WS.coversOf([{ stage: 'Sold', cover: 'x' }, { stage: 'In contract', cover: b }, { stage: 'Live', de: { cover: a } }, { stage: 'Prep', cover: a }]); return c; }, [gone, there]), [gone, there]);
    await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForSelector('#unitsCard table');
    check('a computer keeps its own page: the table, the buttons, one steps card, no phases list', await p.evaluate(() => [document.querySelectorAll('.sqs, .ov-ph, #phaseCard').length, !!document.querySelector('#ovCard.card'), document.body.classList.contains('over')]), [0, true, false]);
    check('phone, a development: no page errors', t.errors, []);
    await t.ctx.close();
    t = await open(browser, { phone: true, photos: [], rows: RPH, path: '/workspace/job/?dev=619-example-ave' });
    await t.page.waitForFunction(() => !document.getElementById('leadPhoto'), null, { timeout: 5000 }).catch(() => {});
    check('phone, a development: with no photo that loads, no empty box is left, and the page is the plain one', await t.page.evaluate(() => [!!document.getElementById('leadPhoto'), document.body.classList.contains('over'), !!document.getElementById('unitsCard')]), [false, false, true]);
    await t.ctx.close();
  }
  t = await open(browser, { phone: true, rows: RF, path: '/workspace/job/?dev=619-example-ave' });
  check('build: no sideways page scroll on a phone', await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await t.ctx.close();

  /* the schedule's scale: month names that never touch, a year said on its January */
  const RY = rowsFor();
  RY.dev_projects[0].schedule.tasks.push({ gid: 'w8', name: 'Year-end work', parentGid: 't2', startOn: ymd(NOW + 20 * 864e5), dueOn: ymd(NOW + 70 * 864e5), completed: false, deps: [] },
    { gid: 'w9', name: 'Later work', parentGid: 't2', startOn: ymd(NOW + 380 * 864e5), dueOn: ymd(NOW + 430 * 864e5), completed: false, deps: [] });
  t = await open(browser, { rows: RY, path: '/workspace/job/?dev=619-example-ave' });
  await t.page.waitForSelector('.g-head .g-track span');
  check('timeline: no two month names touch, a January says its year, and the names sit in order', await t.page.evaluate(() => {
    const m = [...document.querySelectorAll('.g-head .g-track span')], r = m.map(e => e.getBoundingClientRect());
    return [m.length > 2, r.every((x, i) => !i || r[i - 1].right <= x.left), m.filter(e => /^Jan/.test(e.textContent)).slice(1).every(e => /^Jan \d{4}$/.test(e.textContent))];
  }), [true, true, true]);
  await t.ctx.close();
  t = await open(browser, { rows: RY, phone: true, path: '/workspace/job/?dev=619-example-ave' });
  check('timeline phone: the same bands, the bars left out, nothing off the side', await t.page.evaluate(() => [document.querySelectorAll('.g-tog').length, [...document.querySelectorAll('.g-bar')].filter(e => e.getClientRects().length).length, document.documentElement.scrollWidth <= innerWidth]), [2, 0, true]);
  await t.ctx.close();

  /* final review 3: the folder link is the owner's; Asana's suggestions have no card any more (11-04) */
  const RH = rowsFor();
  RH.dev_projects[0].milestone_hints = [{ key: 'permits', date: '2026-10-01', source: 'Asana', asanaGid: 'g9' }];
  t = await open(browser, { rows: RH, path: '/workspace/job/?dev=619-example-ave' });
  check('owner: folder link, no suggestions card', [await t.page.$$eval('#link', e => e.length), await t.page.$$eval('#hintsCard, [data-ok], [data-no]', e => e.length)], [1, 0]);
  await t.ctx.close();
  for (const path of ['/workspace/job/?dev=619-example-ave', LISTING]) {
    t = await open(browser, { rows: RH, path, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    check('team: no suggestion buttons, no Link / Change / Relink folder: ' + path, await t.page.$$eval('[data-ok], [data-no], #link', e => e.length), 0);
    check('team: no page errors: ' + path, t.errors, []);
    await t.ctx.close();
  }
  }

  /* ---------- Drive cards (Task 8), Drive connected, the owner ---------- */
  if (part(12)) {
  const FOLDER = 'GVC - New York/Building Information/100 Example St/4A';
  const allText = page => page.evaluate(() => document.body.innerHTML + ' ' + document.body.innerText);
  t = await open(browser, { path: LISTING, drive: {} });
  p = t.page;
  await p.waitForSelector('#kitCard .kt');
  await p.waitForSelector('#folderBody .tree');
  /* folder tree and health */
  const fb = await text(p, '#folderBody');
  check('folder: readable folders in the tree', ['Floorplan', 'Marketing', 'Photos'].map(n => fb.includes(n)).concat(/\\/.test(fb)), [true, true, true, false]);
  check('folder: every folder starts shut, with no file named', [await p.$$eval('#folderBody .tree > details', ds => ds.length > 2 && ds.every(d => !d.open)), /\.(pdf|jpe?g|png|m4v|cr3)/i.test(await p.$eval('#folderBody', e => e.innerHTML))], [true, false]);
  check('folder: paperwork folders are only counted, never named', [fb.includes('Paperwork (2 folders), open it in Drive'), /Offers|Docs/.test(fb)], [true, false]);
  check('folder: loose top files a count only', /Files outside the folders ?1, open in Drive/.test(fb), true);
  check('folder: health note from the tree', (await text(p, '#folderBody [data-note="pieceAtTop"]')) || '', 'A brochure file sits loose at the top of the folder. The standard keeps it in its own folder.');
  check('folder: the tree is read once for every card', await p.evaluate(() => window.__driveLog.tree), 1);
  /* the marketing track */
  check('kit: one card, one row per piece (no sign in NYC), then the posts and the checklist; the pictured ones first', await p.$$eval('#kitCard .kt', e => e.map(x => x.dataset.kit)), ['photos', 'showsheet', 'floorplan', 'video', 'brochure', 'postcard', 'seller', 'posts', 'checklist']);
  check('kit: no second marketing card', await p.$$eval('#piecesCard, #devFilesCard', e => e.length), 0);
  const kit = async key => (await text(p, '#kitCard [data-kit="' + key + '"]')) || '';
  check('kit: an open row never says its word again, and has no chip', await p.$$eval('#kitCard .kt', rows => [rows.reduce((n, r) => n + r.querySelectorAll('.kt-body .chip, .kt-menu .chip').length, 0),
    /Not made yet|No file found|Not started|Not tracked|Tracked only|kept track|Done(?! by)/.test(rows.map(r => { const b = r.querySelector('.kt-body'); return b ? b.textContent : ''; }).join(' '))]), [0, false]);
  check('kit: showsheet: Asana ticked, its older versions', [(await kit('showsheet')).includes('Asana: Create Show Sheet, ticked Oct 12 by Ayuen'), (await kit('showsheet')).includes('1 older version')], [true, true]);
  check('kit: no file name on the card', /\.(pdf|jpe?g|png|m4v|docx?)/i.test(await text(p, '#kitCard .kit')), false);
  check('kit: floorplan file, Asana open', (await kit('floorplan')).includes('Asana: Brand Floor Plan, open'), true);
  check('kit: a multi-floor plan lists each floor with its own Open and Copy', await p.$$eval('#kitCard [data-kit="floorplan"] [data-level]', els => els.map(e => [e.textContent.includes('FLOOR'), e.querySelector('[data-copy]') !== null, e.querySelector('[data-open]') !== null])), [[true, true, true], [true, true, true]]);
  check('kit: the multi-floor row names the floor count, not one file', [await text(p, '#kitCard [data-kit="floorplan"] .ln-v'), (await kit('floorplan')).includes('Version 2')], ['2', true]);
  check('kit: the video piece is the film, never its sidecar (tune-up 3)', [/Updated [A-Z][a-z]{2} \d+/.test(await kit('video')), /xmp|desktop\.ini|GVC Video Clips/i.test(await kit('video'))], [true, false]);
  check('kit: the checklist lists the pieces and the steps only Asana has, what is open first', await p.$$eval('#kitCard .ck-block li', els => els.map(e => e.textContent.replace(/[A-Z][a-z]{2} \d+(, \d{4})?$/, '').trim())), ['Floorplan, open', 'Postcard, open', 'Seller Package, open', 'Send Just Listed Email, open', 'Photos, done', 'Showsheet, done', 'Brochure, done', 'Advertising Spots, done']);
  check('kit: the count is of what the checklist lists', await text(p, '#kitCount'), await p.$$eval('#kitCard .ck-block li', e => e.filter(x => x.classList.contains('done')).length + ' of ' + e.length + ' done'));
  check('kit: what is still open comes first', await p.$$eval('#kitCard .ck-block li', e => { const d = e.map(x => x.classList.contains('done')); return d.indexOf(true) > d.lastIndexOf(false); }), true);
  const links = [];
  await p.route('http://localhost:47610/drive-link', r => { links.push(JSON.parse(r.request().postData())); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"url":"https://drive.google.com/file/d/SS1live/view"}' }); });
  await openKit(p, 'showsheet');
  await p.click('#kitCard [data-kit="showsheet"] [data-copy]');
  await settle(p);
  check('kit: Copy Drive link asks the helper for the file', links, [{ folder: FOLDER, file: 'Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-12.pdf' }]);
  check('kit: the link is copied', [await text(p, '#kitMsg'), await p.evaluate(() => navigator.clipboard.readText())], ['Copied the Drive link.', 'https://drive.google.com/file/d/SS1live/view']);
  /* floorplans */
  check('floorplans: versions down, the recorded one first', await p.$$eval('#fpCard .ver', els => els.map(e => e.dataset.ver)), ['3', '2', '1']);
  check('floorplans: a recorded version with no file yet', (await text(p, '#fpCard .ver[data-ver="3"]')).includes('no file yet'), true);
  check('floorplans: v2 branded and unbranded, no blank sheet', await p.evaluate(() => {
    const cells = [...document.querySelectorAll('#fpCard .fpm > *')], i = cells.findIndex(c => c.dataset && c.dataset.ver === '2');
    return cells.slice(i + 1, i + 4).map(c => c.classList.contains('empty') ? 'none' : c.querySelector('.tn').textContent);
  }), ['PDF', 'PDF', 'none']);
  check('floorplans: no file name in the grid', /\.(pdf|png|jpe?g|svg)/i.test(await text(p, '#fpCard')), false);
  check('floorplans: MLS-safe label', (await text(p, '#fpCard .fpm')).includes('Unbranded (MLS-safe)'), true);
  check('floorplans: Unbranded and Branded folders fill their columns, Design skipped', await p.evaluate(() => {
    const F = (path, modified) => ({ path, name: path.split('/').pop(), modified });
    const g = window.GVC_JP.floorplans.group([
      F('Floorplan/v4/x v4.jpg', '2026-10-20'),
      F('Floorplan/Unbranded/x v5.png', '2026-10-26'), F('Floorplan/Unbranded/x v5.svg', '2026-10-25'),
      F('Floorplan/Unbranded/x v5 - Second Floor.png', '2026-10-27'),
      F('Floorplan/Branded/x v5.svg', '2026-10-25'), F('Floorplan/Branded/x v5.png', '2026-10-26'),
      F('Floorplan/Design/plan.json', '2026-10-26'), F('Floorplan/Design/cubicasa v9.png', '2026-10-26'), F('Floorplan/Design/alt option v8.jpg', '2026-10-26')
    ]);
    const v5 = g.versions[5] || {};
    return [Object.keys(g.versions), (v5.branded || {}).path, (v5.unbranded || {}).path, !!v5.blank, g.alternates.length, (g.versions[4] || {}).branded && g.versions[4].branded.path];
  }), [['4', '5'], 'Floorplan/Branded/x v5.svg', 'Floorplan/Unbranded/x v5.svg', false, 0, 'Floorplan/v4/x v4.jpg']);
  check('floorplans: an archived plan is never a version, whatever its number', await p.evaluate(() => {
    const g = window.GVC_JP.floorplans.group([
      { path: 'Floorplan/Archive/x v3.pdf', name: 'x v3.pdf', modified: '2026-10-20', archived: true },
      { path: 'Floorplan/Archive/x Alternate.jpg', name: 'x Alternate.jpg', modified: '2026-10-20', archived: true },
      { path: 'Floorplan/x.jpg', name: 'x.jpg', modified: '2026-10-01', archived: false }]);
    return [Object.keys(g.versions), g.versions[0].branded.path, g.alternates.length];
  }), [['0'], 'Floorplan/x.jpg', 0]);
  check('floorplans: no Record new version button', await p.$$eval('#fpNew', e => e.length), 0);
  /* Make Floorplan: the reason with no Design files, then the exact prompt with some */
  check('prompt: button present', await p.$$eval('#fpMake', e => e.length), 1);
  await p.click('#fpMake');
  check('prompt: no Design files shows the reason', await text(p, '#fpReason'), 'There is nothing in Floorplan\\Design yet. Drop the reference (Cubicasa file, screenshot, architect\'s PDF or DWG) there.');
  /* an open house: its own row, only on a job that has had one, its PDFs counted (Matt, 11-10) */
  const toh = await open(browser, { path: LISTING, drive: { openHouse: true } });
  await toh.page.waitForSelector('#kitCard [data-kit="openhouse"] [data-open]', { state: 'attached' });
  const ohRow = (await text(toh.page, '#kitCard [data-kit="openhouse"]')) || '';
  check('kit: open house row: its two current PDFs, each with its own Open and Copy, no file name', [ohRow.includes('Open house'), ohRow.includes('2 PDFs'),
    await toh.page.$$eval('#kitCard [data-kit="openhouse"] [data-copy]', e => e.length), /\.(pdf|png|html|md)/i.test(ohRow)], [true, true, 2, false]);
  check('kit: the open house row comes after video', await toh.page.$$eval('#kitCard .kt', e => e.map(x => x.dataset.kit).slice(3, 5)), ['video', 'openhouse']);
  await toh.ctx.close();

  const t2 = await open(browser, { path: LISTING, drive: { design: true } });
  const p2 = t2.page;
  await p2.waitForSelector('#fpCard .ver');
  await p2.click('#fpMake');
  const dd = d => { const x = new Date(d), q = n => String(n).padStart(2, '0'); return x.getFullYear() + '-' + q(x.getMonth() + 1) + '-' + q(x.getDate()); };
  check('prompt: the textarea holds the exact text', await p2.$eval('#fpText', e => e.value), [
    'Make the floorplan for 100 Example St 4A (NYC, sale, 3 bed / 3 bath, 1 half bath).', '',
    'Address: 100 Example St, 4A', 'Facts: {"beds":3,"baths":3,"half":1}',
    'Floorplan folder: G:\\Shared drives\\GVC - New York\\Building Information\\100 Example St\\4A\\Floorplan',
    'References in Design\\:',
    '- cubicasa.png (modified ' + dd('2026-10-20T10:00:00.000Z') + ')', '- architect.pdf (modified ' + dd('2026-10-22T10:00:00.000Z') + ')',
    'Save as version v4.', '', 'Use the making-gvc-floorplans skill.'].join('\n'));
  await p2.click('#fpCopy');
  await p2.waitForFunction(() => document.querySelector('#fpCopy').textContent === 'Copied', null, { timeout: 3000 }).catch(() => {});
  check('prompt: Copy reads Copied and the clipboard has the text', [await text(p2, '#fpCopy'), (await p2.evaluate(() => navigator.clipboard.readText())).startsWith('Make the floorplan for 100 Example St 4A')], ['Copied', true]);
  await t2.ctx.close();
  /* photos */
  check('photos: six photos need no "more"', await p.$eval('#phMore', b => b.hidden), true);
  await p.$eval('#photosCard', e => e.scrollIntoView());
  await p.waitForFunction(() => document.querySelectorAll('#phGrid img').length >= 5 && /downloaded/.test(document.querySelector('#phGrid').textContent), null, { timeout: 5000 }).catch(() => {});
  check('photos: sets with counts, raws a count only', await p.$$eval('#photosCard .phs > *', els => els.map(e => e.textContent.trim())), ['Edits6', 'Virtual Staged1', 'Raw2']);
  check('photos: only Edited opens on Edits', await p.$$eval('#photosCard .phs [aria-pressed="true"]', els => els.map(e => e.dataset.set)), ['edits']);
  check('photos: the edited grid', await p.$$eval('#phGrid [data-ph]', els => els.map(e => e.dataset.ph.split('/').pop())), ['01.jpg', '02.jpg', '03.jpg', '04.jpg', '05.jpg', '06.jpg']);
  check('photos: thumbnails four at a time', await p.evaluate(() => [window.__driveLog.max <= 4, window.__driveLog.max >= 2]), [true, true]);
  check('slow file times out on its own tile', [await text(p, '#phGrid [data-ph="Photos/Edited/05.jpg"] .pi'), await p.$$eval('#phGrid img', e => e.length)],
    ['Drive hasn\'t downloaded this yet.', 5]);
  check('photos: the hero and a pick missing on Drive', [await text(p, '#phPicks .phh'), (await text(p, '#phPicks [data-pk="Photos/Edited/99.jpg"]')).includes('Missing on Drive'),
    (await text(p, '#phPicks [data-pk="Photos/Edited/03.jpg"]')).includes('Missing')], ['Hero: Photo 3', true, false]);
  await p.click('#phGrid [data-ph="Photos/Edited/01.jpg"] [data-pick]');
  await p.click('#phGrid [data-ph="Photos/Edited/02.jpg"] [data-hero]');
  await p.click('#phPicks [data-up="2"]');
  check('photos: picks reorder', await p.$$eval('#phPicks [data-pk]', els => els.map(e => e.dataset.pk.split('/').pop())), ['03.jpg', '01.jpg', '99.jpg']);
  await p.click('#phSave');
  await settle(p);
  s = t.saves.find(x => x.p_set && 'photo_order' in x.p_set) || {};
  check('photos: Save picks saves hero and order', [s.p_set && s.p_set.photo_hero, s.p_set && s.p_set.photo_order],
    ['Photos/Edited/02.jpg', ['Photos/Edited/03.jpg', 'Photos/Edited/01.jpg', 'Photos/Edited/99.jpg']]);
  check('photos: one change-log line', (s.p_changes || []).map(c => c.field), ['photo_order']);
  /* the details doc: unchanged, so not read on open; Read details doc reads it anyway */
  check('doc: unchanged file not read on open', [await p.evaluate(() => window.__mammothCalls), await p.evaluate(() => window.__driveLog.read.filter(x => /docx$/.test(x)).length),
    (await text(p, '#docNow')).includes('unchanged')], [0, 0, true]);
  check('doc: the line shows its words, not the loading bar', await p.$eval('#docNow', e => [e.classList.contains('skel-wait'), e.hasAttribute('data-reading'),
    getComputedStyle(e).animationName, getComputedStyle(e).color !== 'rgba(0, 0, 0, 0)', e.getBoundingClientRect().height > 12]), [false, false, 'none', true, true]);
  check('no loading line anywhere holds an answer', await p.$$eval('.skel-wait', els => els.map(e => e.textContent.trim()).filter(t => !/…$/.test(t))), []);
  await p.click('#docRead');
  await settle(p);
  s = t.saves.find(x => x.p_set && x.p_set.details_doc) || {};
  const dc = (s.p_set && s.p_set.core) || {};
  check('doc: Read details doc reads it regardless', await p.evaluate(() => window.__mammothCalls), 1);
  check('doc: the record', s.p_set && [s.p_set.details_doc.file, s.p_set.details_doc.size, s.p_set.details_doc.modified, s.p_set.details_doc.found, !!s.p_set.details_doc.readAt],
    ['100 Example St 4A details.docx', 1234, '2026-10-10T10:00:00.000Z', ['address', 'unit', 'price', 'maintenance'], true]);
  check('doc: values at source doc, under the others', [dc.facts && dc.facts.maintenance, dc.facts && dc.facts.price.value, dc.facts && dc.facts.price.bySource.doc, dc.maintenance],
    [{ value: 1900, source: 'doc', bySource: { doc: 1900 } }, 2250000, 2350000, 1900]);
  check('doc: change rows only for what now shows', (s.p_changes || []).map(c => c.field), ['maintenance']);
  check('doc: an Elliman price stays shown, the doc\'s kept under it, no Matt entry', [dc.facts.price.source, dc.facts.price.bySource.Matt === undefined, dc.price], ['DE', true, 2250000]);
  check('no paperwork name on the page', /Jane Client|Offer from/.test(await allText(p)), false);
  check('drive cards: no page errors', t.errors, []);
  await t.ctx.close();

  /* the numbered photo folders (75): Selects, when it has photos, is the set shown first */
  t = await open(browser, { path: LISTING, drive: { numbered: true } });
  p = t.page;
  await p.$eval('#photosCard', e => e.scrollIntoView());
  await p.waitForSelector('#photosCard .phs [data-set]');
  check('photos: Selects and Edits, Selects first and shown', [await p.$$eval('#photosCard .phs > *', els => els.map(e => e.textContent.trim())),
    await p.$$eval('#photosCard .phs [aria-pressed="true"]', els => els.map(e => e.dataset.set))], [['Selects2', 'Edits5', 'Raw1'], ['selects']]);
  await p.waitForSelector('#phGrid [data-ph]');
  check('photos: the Selects grid', await p.$$eval('#phGrid [data-ph]', els => els.map(e => e.dataset.ph)), ['Photos/6 Selects/s1.jpg', 'Photos/6 Selects/s2.jpg']);
  check('numbered photos: no page errors', t.errors, []);
  await t.ctx.close();

  /* Drive through Google (Matt 11-03): Open goes to the file's own Drive page, never a blob; the Photos
     row's Open folder is the Photos folder on Drive, without the helper */
  t = await open(browser, { path: LISTING, drive: { web: true } });
  p = t.page;
  await p.evaluate(() => {
    window.__opened = []; window.__blobs = []; window.__helper = [];
    const mk = URL.createObjectURL.bind(URL);
    URL.createObjectURL = b => { window.__blobs.push(b.type); return mk(b); };
    window.open = (u, n, f) => { window.__opened.push([String(u), n, f]); return null; };
    const h = GVC_SHELL.helper;
    GVC_SHELL.helper = function (m, path) { window.__helper.push(path); return h.apply(this, arguments); };
  });
  await p.waitForSelector('#kitCard [data-kit="showsheet"] [data-open]', { state: 'attached' });
  await openKit(p, 'showsheet');
  await p.click('#kitCard [data-kit="showsheet"] [data-open]');
  await openKit(p, 'photos');
  await p.click('#kitCard [data-kit="photos"] [data-open-dir]');
  await settle(p);
  check('Drive through Google: Open is the file on Drive, Open folder the Photos folder, no blob, no helper',
    [await p.evaluate(() => window.__opened), await p.evaluate(() => window.__blobs.filter(x => !/^image/.test(x)).length), await p.evaluate(() => window.__helper.filter(x => /drive-link|open-folder/.test(x)))],
    [[['https://drive.google.com/file/d/Showsheet%20-%20100%20Example%20St%204A%20-%202026-10-12.pdf/view', '_blank', 'noopener'],
      ['https://drive.google.com/drive/folders/Photos', '_blank', 'noopener']], 0, []]);
  check('Drive through Google: no page errors', t.errors, []);
  await t.ctx.close();

  /* Open: a PDF opens as a blob with noopener; a kind a browser can't open never does, and a web page beside the videos is never taken for one */
  t = await open(browser, { path: LISTING, drive: { html: true } });
  p = t.page;
  await p.evaluate(() => {
    window.__opened = []; window.__blobs = [];
    const mk = URL.createObjectURL.bind(URL);
    URL.createObjectURL = b => { window.__blobs.push(b.type); return mk(b); };
    window.open = (u, n, f) => { window.__opened.push([String(u).slice(0, 5), n, f]); return null; };
    window.__urls = []; window.__revoked = []; window.__later = [];
    const mk2 = URL.createObjectURL;
    URL.createObjectURL = b => { const u = mk2(b); window.__urls.push(u); return u; };
    const rv = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = u => { window.__revoked.push(u); rv(u); };
    const st = window.setTimeout;
    window.setTimeout = function (fn, ms) { if (ms === 60000) { window.__later.push(fn); return 0; } return st.apply(window, arguments); };
  });
  await p.waitForSelector('#kitCard [data-kit="video"] [data-open]', { state: 'attached' });
  await openKit(p, 'video');
  await p.click('#kitCard [data-kit="video"] [data-open]');
  await settle(p);
  check('Open: a web page is never the video, and a kind that can\'t open here is never opened as a blob', [await p.evaluate(() => window.__blobs.filter(x => !/^image/.test(x))), await p.evaluate(() => window.__opened),
    await p.evaluate(() => window.__driveLog.read.filter(x => /(html|wmv)$/.test(x)).length), await text(p, '#kitMsg')], [[], [], 0, 'Open it from the folder in File Explorer.']);
  await openKit(p, 'showsheet');
  await p.evaluate(() => { window.__blobs = []; window.__urls = []; window.__revoked = []; });   // the page's own small pictures are JPEGs, and may still be arriving
  await p.click('#kitCard [data-kit="showsheet"] [data-open]');
  await settle(p);
  check('Open: a PDF opens as a blob, with noopener', [await p.evaluate(() => window.__blobs.filter(x => x !== 'image/jpeg').length), await p.evaluate(() => window.__opened)], [1, [['blob:', '_blank', 'noopener']]]);
  check('Open: the blob URL is let go after 60 s', await p.evaluate(() => {
    const before = window.__revoked.length;
    window.__later.forEach(fn => fn());
    return [before, window.__later.length, window.__revoked.length === 1 && window.__revoked[0] === window.__urls[window.__blobs.findIndex(x => x !== 'image/jpeg')]];
  }), [0, 1, true]);
  await t.ctx.close();

  /* no doc in the folder, and Drive not answering: the line says so in words anyone can see. Make Floorplan pressed while Drive is still
     being read shows its prompt once Drive answers */
  const seen = q => q.$eval('#docNow', e => [e.textContent.trim(), getComputedStyle(e).color !== 'rgba(0, 0, 0, 0)' && e.getBoundingClientRect().height > 12]);
  t = await open(browser, { path: LISTING, drive: { noDoc: true, treeHold: true, design: true }, timeoutMs: 20000 });
  await t.page.waitForFunction(() => !!window.__releaseTree && !!document.querySelector('#fpMake'));
  await t.page.click('#fpMake');
  const early = await t.page.$eval('#fpPrompt', e => !!e.querySelector('.skel-wait'));
  await t.page.evaluate(() => window.__releaseTree());
  await t.page.waitForSelector('#fpText', { timeout: 5000 }).catch(() => {});
  check('prompt: pressed before Drive answers, it comes by itself', [early, await t.page.$$eval('#fpText', e => e.length)], [true, 1]);
  check('doc: no doc says so, in sight', await seen(t.page), ['There is no details doc at the top of the folder.', true]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, drive: { treeHold: true } });
  await t.page.waitForFunction(() => { const e = document.getElementById('docNow'); return e && !/^Looking/.test(e.textContent); }, null, { timeout: 5000 }).catch(() => {});
  check('doc: Drive not answering says so, in sight', await seen(t.page).then(x => [x[0].length > 10 && !/^Looking/.test(x[0]), x[1]]), [true, true]);
  await t.page.click('#fpMake');
  check('prompt: pressed after Drive failed, it says why and never waits', await t.page.$eval('#fpPrompt', e => [!!e.querySelector('.fmsg'), !!e.querySelector('.skel-wait')]), [true, false]);
  await t.ctx.close();

  /* the doc changed since the last read: read on open, once */
  let R8 = rowsFor();
  R8.properties[0].details_doc = null;
  t = await open(browser, { rows: R8, path: LISTING, drive: {} });
  await t.page.waitForTimeout(900);
  s = t.saves.find(x => x.p_set && x.p_set.details_doc) || {};
  check('doc: changed file read on open', [await t.page.evaluate(() => window.__mammothCalls), s.p_set && s.p_set.details_doc.file], [1, '100 Example St 4A details.docx']);
  check('doc: read once, not again after the reload', [await t.page.evaluate(() => window.__driveLog.read.filter(x => /docx$/.test(x)).length), t.saves.filter(x => x.p_set && x.p_set.details_doc).length], [1, 1]);
  await t.ctx.close();

  /* a doc still headed with another listing's address never renames the job: its
     address and unit are left out, the one an earlier read gave is dropped, the card warns */
  const R9 = rowsFor(), c9 = R9.properties[0].core;
  R9.properties[0].details_doc = null;
  c9.address = '340 East 23rd St'; c9.unit = '5M';
  c9.facts.address = { value: '340 East 23rd St', source: 'doc', bySource: { legacy: '100 Example St', doc: '340 East 23rd St' } };
  c9.facts.unit = { value: '5M', source: 'doc', bySource: { legacy: '4A', doc: '5M' } };
  t = await open(browser, { rows: R9, path: LISTING, drive: {}, docHtml: DOC_HTML.replace('100 Example St - 4A', '340 East 23rd St - 5M') });
  await t.page.waitForTimeout(900);
  s = t.saves.find(x => x.p_set && x.p_set.details_doc) || {};
  const c9s = (s.p_set && s.p_set.core) || {};
  check('doc, other address: the job keeps its own', [c9s.address, c9s.unit, c9s.facts && c9s.facts.address, c9s.facts && c9s.facts.unit],
    ['100 Example St', '4A', { value: '100 Example St', source: 'legacy', bySource: { legacy: '100 Example St' } }, { value: '4A', source: 'legacy', bySource: { legacy: '4A' } }]);
  check('doc, other address: recorded, its other facts read', s.p_set && [s.p_set.details_doc.mismatch, s.p_set.details_doc.found],
    [{ doc: '340 East 23rd St 5M', job: '100 Example St 4A' }, ['price', 'maintenance']]);
  check('doc, other address: logged', (s.p_changes || []).map(c => [c.field, c.new_value]), [['address', '100 Example St'], ['unit', '4A'], ['maintenance', 1900]]);
  await t.ctx.close();
  const R10 = rowsFor();
  R10.properties[0].details_doc.mismatch = { doc: '340 East 23rd St 5M', job: '100 Example St 4A' };
  t = await open(browser, { rows: R10, path: LISTING });
  check('doc, other address: the card warns', await text(t.page, '#docWarn'),
    'This doc names 340 East 23rd St 5M, not 100 Example St 4A, so its address was left out. Check the doc is the right one.');
  check('doc, other address: no page errors', t.errors, []);
  await t.ctx.close();

  /* a doc Drive won't serve: its card says so on its own, the rest keeps working */
  t = await open(browser, { rows: R8, path: LISTING, drive: { slow: '100 Example St 4A details.docx' } });
  await t.page.waitForTimeout(900);
  check('slow file times out: the doc card says so', await text(t.page, '#docMsg'), 'Drive hasn\'t downloaded this yet.');
  check('slow file times out: nothing saved, other cards fine', [t.saves.length, await t.page.$$eval('#kitCard .kt', e => e.length), await t.page.$$eval('#factsCard tr', e => e.length) > 5], [0, 9, true]);
  await t.ctx.close();

  /* a teammate on the desktop: everything read-only, the doc not read for them */
  t = await open(browser, { rows: R8, path: LISTING, drive: {}, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
  await t.page.waitForSelector('#kitCard .kt');
  await t.page.waitForTimeout(400);
  check('team: no Drive-card edits', [await t.page.$$eval('#fpNew, #docRead, [data-hero], [data-pick], [data-drop]', e => e.length), await t.page.evaluate(() => window.__mammothCalls), t.saves.length], [0, 0, 0]);
  await t.ctx.close();

  /* Drive not connected here: last night's scan */
  t = await open(browser, { path: LISTING, drive: { state: 'not-connected' } });
  p = t.page;
  check('scan: no last-night scan lines (Matt, 10-29: visual only)', (await text(p, 'main')).includes('last night'), false);
  check('scan: kit from the stored pieces', [/^[A-Z][a-z]{2} \d+/.test(await text(p, '#kitCard [data-kit="showsheet"] .ln-v')), await p.$eval('#kitCard [data-kit="showsheet"] a', a => a.getAttribute('href')).catch(() => null)],
    [true, 'https://drive.google.com/file/d/SS1/view']);
  check('scan: health notes and counts', [(await text(p, '#folderBody')).includes('brochure file sits loose'), (await text(p, '#folderBody')).includes('6 finished · 2 raw')], [true, true]);
  check('scan: floorplans from the stored names', await p.$$eval('#fpCard .ver', els => els.map(e => e.dataset.ver)), ['3', '2']);
  check('scan: picks as names', [await text(p, '#phPicks .phh'), await p.$$eval('#phPicks [data-pk]', els => els.length)], ['Hero: Edited photo', 2]);
  check('scan: doc card says when it was last read', (await text(p, '#docRec')).startsWith('Last read Oct 11 from the details doc'), true);
  check('scan: Drive never touched', await p.evaluate(() => [window.__driveLog.tree, window.__driveLog.read.length]), [0, 0]);
  {
    /* a scan of a job with only an old Photos/Finals: the usable count (GVC_HEALTH), not the empty edits set */
    const RF3 = rowsFor(), sc = RF3.properties[0].scan;
    sc.health.counts.photos = { edited: 0, staged: 0, print: 0, web: 0, raw: 0, finals: 3, selects: 0, ps: 0, usable: 3 };
    sc.pieces.photos = [{ name: 'a.jpg', modified: '2026-10-08T10:00:00.000Z', archived: false, url: 'https://drive.google.com/file/d/PH1/view' }];
    const tf = await open(browser, { rows: RF3, path: LISTING, drive: { state: 'not-connected' } });
    await tf.page.waitForSelector('#kitCard [data-kit="photos"]');
    check('scan: only Finals, the usable count on the folder, photos and kit cards', [(await text(tf.page, '#folderBody')).includes('3 finished'),
      (await text(tf.page, '#phBody')).includes('3 finished photos'), (await text(tf.page, '#kitCard [data-kit="photos"] .ln-v')) === '3'], [true, true, true]);
    check('scan: only Finals, no page errors', tf.errors, []);
    await tf.ctx.close();
  }
  links.length = 0;
  await p.route('http://localhost:47610/drive-link', r => r.abort());
  await openKit(p, 'showsheet');
  await p.click('#kitCard [data-kit="showsheet"] [data-copy]');
  await settle(p);
  check('scan: Copy Drive link falls back to the stored link', await p.evaluate(() => navigator.clipboard.readText()), 'https://drive.google.com/file/d/SS1/view');
  check('scan: no page errors', t.errors, []);
  await t.ctx.close();

  /* the real drive.js walker over made-up handles: rules before any handle is opened */
  t = await open(browser, { path: LISTING });
  check('Drive reads wait 20 s by default', await t.page.evaluate(() => GVC_JP.drive.ms()), 20000);
  const walked = await t.page.evaluate(async () => {
    const opened = [], listed = [];
    const file = (name, day) => ({ kind: 'file', name, getFile: async () => { opened.push(name); return { size: 10, lastModified: Date.parse('2026-10-' + day + 'T10:00:00Z') }; } });
    const dir = (name, kids) => ({ kind: 'directory', name, values: () => { listed.push(name); return (async function* () { yield* kids; })(); },
      getDirectoryHandle: async n => { const k = kids.find(x => x.name === n && x.kind === 'directory'); if (!k) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e; } return k; } });
    const root = dir('4A', [file('Exclusive - Jane Client.pdf', '02'), file('Brochure draft.pdf', '03'), file('4A details.docx', '10'),
      dir('Offers', [file('Offer from Jane Client.pdf', '05')]), dir('Old', [file('x.pdf', '01')]),
      dir('Marketing', [file('Offer from Jane Client.pdf', '06'), dir('Showsheet', [file('Showsheet 1.pdf', '12')]), dir('Docs', [file('Seller ID.pdf', '03')])]),
      dir('Photos', [dir('Edited', [file('e1.jpg', '08'), file('Thumbs.db', '09'), file('._e1.jpg', '09'), file('e1.jpg.xmp', '09'), file('~$notes.docx', '09')]),
        dir('Raw', [file('IMG_1.CR3', '07'), file('IMG_2.CR3', '07'), file('.DS_Store', '07')]), dir('Raws', [file('IMG_3.CR3', '07')]),
        dir('Dock photos', [file('d1.jpg', '08')])]), file('desktop.ini', '01')]);
    const tree = await GVC_DRIVE._treeOf(root, { depth: 4 });
    const list = await GVC_DRIVE._listOf(root, 'Marketing', {});
    const edited = await GVC_DRIVE._listOf(root, 'Photos/Edited', {});
    const docs = await GVC_DRIVE._listOf(root, 'Marketing/Docs', {}).then(() => 'listed', e => 'refused');
    return { tree, list, opened, listed, docs, edited: edited.map(x => x.name) };
  });
  check('walker: only allowed files opened', walked.opened.sort(), ['4A details.docx', 'Showsheet 1.pdf', 'd1.jpg', 'e1.jpg', 'e1.jpg']);
  check('walker: sidecar and system files never listed or counted (tune-up 3)', [/Thumbs|\._e1|\.xmp|~\$|DS_Store|desktop\.ini/i.test(JSON.stringify(walked.tree)), walked.edited], [false, ['e1.jpg']]);
  check('walker: a paperwork folder below the top is never opened', walked.listed.filter(n => n === 'Docs'), []);
  check('walker: Marketing/Docs not in the tree', walked.tree.children.find(c => c.name === 'Marketing').children.map(c => c.name), ['Showsheet']);
  check('walker: Marketing/Docs refused by listJob', walked.docs, 'refused');
  check('walker: Seller ID never named', JSON.stringify(walked).includes('Seller ID'), false);
  const ph = walked.tree.children.find(c => c.name === 'Photos');
  check('walker: Dock photos kept', ph.children.map(c => c.name), ['Dock photos', 'Edited', 'Raw', 'Raws']);
  check('walker: raw photos counted by name, never read', [ph.children.find(c => c.name === 'Raw').children, ph.children.find(c => c.name === 'Raws').children],
    [[{ name: 'IMG_1.CR3', kind: 'file' }, { name: 'IMG_2.CR3', kind: 'file' }], [{ name: 'IMG_3.CR3', kind: 'file' }]]);
  const walked2 = await t.page.evaluate(async () => {
    const opened = [];
    const file = name => ({ kind: 'file', name, getFile: async () => { opened.push(name); return { size: 10, lastModified: Date.parse('2026-10-08T10:00:00Z') }; } });
    const dir = (name, kids) => ({ kind: 'directory', name, values: () => (async function* () { yield* kids; })() });
    const root = dir('5B', [dir('Photos', [dir('1 Raw', [file('IMG_4.CR3')]), dir('2 Edits', [file('e2.jpg')])])]);
    const tree = await GVC_DRIVE._treeOf(root, { depth: 4 });
    return { opened, raw: tree.children[0].children.find(c => c.name === '1 Raw').children };
  });
  check('walker: Photos/1 Raw counted by name, never read', [walked2.raw, walked2.opened], [[{ name: 'IMG_4.CR3', kind: 'file' }], ['e2.jpg']]);
  check('walker: tree shape', [walked.tree.looseCount, walked.tree.otherCount, walked.tree.children.map(c => c.name + (c.skipped ? ' (skipped)' : ''))],
    [1, 1, ['4A details.docx', 'Brochure draft.pdf', 'Marketing', 'Paperwork (skipped)', 'Photos']]);
  check('walker: nested paperwork dropped, dates kept', walked.tree.children.find(c => c.name === 'Marketing').children[0].children, [{ name: 'Showsheet 1.pdf', kind: 'file', size: 10, modified: '2026-10-12T10:00:00.000Z' }]);
  check('walker: listJob leaves paperwork out', walked.list.map(x => x.name), ['Showsheet']);
  check('walker: no paperwork name', /Jane Client|Offer/.test(JSON.stringify(walked)), false);
  await t.ctx.close();
  }

  /* ---------- slice3 tune-up: the log in words, DE's 0 sq ft, sidecars, City vs Neighborhood ---------- */
  if (part(13)) {
  {
    const RT = rowsFor(), j = RT.properties[0];
    delete j.core.neighborhood;
    j.core.city = 'Point Pleasant Beach';
    j.core.sqft = 0;
    j.core.facts.sqft = { value: 0, source: 'DE', bySource: { DE: 0 } };
    j.de = Object.assign({}, j.de, { sqft: 0, baths: 0 });
    j.scan.pieces.video = [{ name: 'GVC Video Clips.m4v.xmpses.xmp', modified: '2026-10-14T10:00:00.000Z', archived: false },
      { name: 'GVC Video Clips.m4v', modified: '2026-10-05T10:00:00.000Z', archived: false }];
    RT.changes = [
      { id: 'k1', property_id: 'p1', at: iso(NOW - 6 * 864e5), field: 'asana_gid', old_value: null, new_value: '1201', note: 'Linked to Asana', source: 'Asana' },
      { id: 'k2', property_id: 'p1', at: iso(NOW - 5 * 864e5), field: 'kind', old_value: null, new_value: 'sale', source: 'Asana' },
      { id: 'k3', property_id: 'p1', at: iso(NOW - 4 * 864e5), field: 'exclusiveOn', old_value: null, new_value: '2026-05-27', source: 'Asana' },
      { id: 'k4', property_id: 'p1', at: iso(NOW - 3 * 864e5), field: 'de_stage', old_value: 'Live', new_value: 'In contract', source: 'DE' },
      { id: 'k5', property_id: 'p1', at: iso(NOW - 2 * 864e5), field: 'mlsId', old_value: null, new_value: '123456', source: 'DE' },
      { id: 'k6', property_id: 'p1', at: iso(NOW - 864e5), field: 'sqft', old_value: null, new_value: 0, source: 'DE' }
    ];
    t = await open(browser, { rows: RT, path: LISTING, drive: { state: 'not-connected' } });
    p = t.page;
    check('tune-up: every log line in plain words with its value', await p.$$eval('#changeLog li > div', els => els.map(e => e.childNodes[0].textContent)),
      ['Sq ft is blank on Elliman', 'MLS number set to 123456', 'Elliman stage moved to In contract', 'Exclusive date set to May 27', 'Sale or rental set to Sale', 'Linked to Asana']);
    check('tune-up: DE\'s 0 sq ft is left out of the header and is Not set in the facts list', [/sq ft/.test(await text(p, '.hd')), await text(p, 'tr[data-fact="sqft"] .fe')], [false, 'Not set']);
    check('tune-up: DE\'s 0 sq ft is library-only: the line says so', await text(p, 'tr[data-fact="sqft"] [data-firsthand]'), 'Typed here until Elliman or Asana has it');
    await p.click('tr[data-fact="sqft"] [data-edit]');
    await p.fill('#fIn', '1,550');
    await p.click('#fSave');
    await settle(p);
    s = t.saves[0] || {};
    check('tune-up: a sq ft typed over DE\'s 0 shows (core) as a form entry while the record keeps the 0', s.p_set && [s.p_set.core.sqft, s.p_set.core.facts.sqft.source, s.p_set.core.facts.sqft.value, s.p_set.core.facts.sqft.bySource.form], [1550, 'DE', 0, 1550]);
    check('tune-up: no neighborhood shows the city under the name', await text(p, '.hd .sub'), 'Point Pleasant Beach, New York');
    check('tune-up: kit video from the scan is the film, not its sidecar', [(await text(p, '#kitCard [data-kit="video"]')).includes('Updated Oct 5'), /xmp|Oct 14/.test(await text(p, '#kitCard [data-kit="video"]'))], [true, false]);
    check('tune-up: US spelling only', /neighbour/i.test(await p.evaluate(() => document.body.innerText)), false);
    check('tune-up: no page errors', t.errors, []);
    await t.ctx.close();
    t = await open(browser, { path: LISTING });
    check('tune-up: a neighborhood shows under the name', await text(t.page, '.hd .sub'), 'Testville, New York');
    await t.ctx.close();
  }
  }

  /* ---------- Slice 5: every piece on the Kit, the pitch's Pieces card (S16) ---------- */
  if (part(14)) {
  {
    const PJ = require('../assets/js/piece-job.js');
    const v2 = (tool, row, over) => {
      const bf = PJ.builtFrom(tool, {}, row, { photos: (PJ.photosFor(tool, row, null) || []).map(p => ({ path: p })) });
      Object.assign(bf.facts, (over && over.facts) || {});
      return { property_id: row.id, tool, version: 2, built_from: bf, built_at: '2026-10-22T14:00:00.000Z',
        output: { name: tool + '.pdf', url: 'https://drive.google.com/file/d/' + tool.replace(/-/g, '') + '/view', paper: 'letter', madeAt: '2026-10-22T14:00:00.000Z', via: 'helper' } };
    };
    const line = (pg, tool) => text(pg, '#kitCard [data-piece-line="' + tool + '"]');
    const acts = (pg, kit) => pg.$$eval('#kitCard [data-kit="' + kit + '"] [data-piece], #kitCard [data-kit="' + kit + '"] [data-piece-get], #kitCard [data-kit="' + kit + '"] [data-piece-ask]', els => els.map(a => [a.textContent.trim(), a.getAttribute('href')]));
    const builds = (pg, kit) => pg.$$eval('#kitCard [data-kit="' + kit + '"] [data-build]', els => els.map(b => [b.textContent.trim(), b.dataset.build, b.disabled]));

    const RA = rowsFor();
    delete RA.properties[0].scan.pieces.showsheet;
    RA.documents = [v2('brochure', RA.properties[0], { facts: { price: 2100000 } }), v2('postcard-listed', RA.properties[0])];
    t = await open(browser, { rows: RA, path: LISTING });
    let p = t.page;
    check('kit: one card, every piece with the track rows, the seller package after the postcards', await p.$$eval('#kitCard .kt', e => e.map(x => x.dataset.kit)),
      ['floorplan', 'photos', 'showsheet', 'video', 'brochure', 'postcard', 'seller', 'posts', 'checklist']);
    check('kit: the Stages and dates card sits above the Marketing materials card (stage 11b)', await p.evaluate(() => { const a = document.getElementById('kitCard'), b = document.getElementById('stagesCard'); return !!a && !!b && (b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0; }), true);
    check('kit: a piece has its one word, on its row', await p.$$eval('#kitCard [data-kit]', e => ['brochure', 'postcard', 'seller'].map(k => e.filter(x => x.dataset.kit === k)[0].querySelector('.ln-v').textContent.trim())), ['Out of date', 'Oct 22', 'Not made']);
    check('kit: the brochure is out of date on its price: the reason, Update (the helper), Open the PDF and Edit', [await line(p, 'brochure'), await text(p, '#kitCard [data-piece-why="brochure"]'), await builds(p, 'brochure'), await acts(p, 'brochure')],
      ['Made Oct 22, Letter', 'Changed on the job since it was made: price', [['Update brochure', 'brochure', false]], [['Open', 'https://drive.google.com/file/d/brochure/view'], ['Edit brochure', '../../tools/brochure/?listing=100-example-st-4a&rebuild=1']]]);
    check('kit: Just Listed up to date, Just Sold once sold', [await line(p, 'postcard-listed'), await line(p, 'postcard-sold')],
      ['Just Listed postcard: made Oct 22, Letter', 'Just Sold postcard: once the job is sold']);
    check('kit: the postcard row opens the listed card', await acts(p, 'postcard'), [['Open', 'https://drive.google.com/file/d/postcardlisted/view'], ['Edit Just Listed postcard', '../../tools/postcard/?listing=100-example-st-4a']]);
    check('kit: the seller pitch and its map, not made yet', [await line(p, 'seller'), await line(p, 'pitch-map'), await builds(p, 'seller'), await acts(p, 'seller')],
      [null, null, [['Make seller package', 'seller', false]],
        [['Edit seller package', '../../tools/seller-package/?listing=100-example-st-4a'], ['Make the map', '../../tools/map-studio/?listing=100-example-st-4a']]]);
    check('kit: Update counts every stale piece the helper makes, one click', await p.$$eval('#rebuildStale', els => els.map(a => [a.textContent.trim(), a.tagName, a.dataset.tools])),
      [['Update brochure', 'BUTTON', 'brochure']]);
    // one click: a request for the helper; the row follows it, and the page reloads once it is made
    await openKit(p, 'brochure');
    await p.click('#kitCard [data-build="brochure"]');
    await settle(p);
    check('kit: Rebuild asks the helper for the brochure, on this job', t.writes.filter(w => /^POST piece_requests/.test(w)).map(w => JSON.parse(w.slice('POST piece_requests '.length))),
      [{ tool: 'brochure', property_id: 'p1' }]);
    check('kit: the row says it waits, the button with it', [/Waiting for the helper \(asked .* by Matt Bloomfield\)/.test(await text(p, '#kitCard [data-build-state="brochure"]')),
      await builds(p, 'brochure'), /Asked\. The helper makes it; this page shows/.test(await text(p, '#actMsg'))], [true, [['Waiting for the helper', 'brochure', true]], true]);
    check('kit: and the header no longer counts it', await p.$$eval('#rebuildStale', e => e.length), 0);
    const made = Object.assign(v2('brochure', t.T.properties[0]), { built_at: new Date().toISOString() });
    made.built_from.cut = [{ what: 'The last features are cut off on The Property page.', fix: 'Shorten the features list.' }];
    t.T.documents = t.T.documents.filter(d => d.tool !== 'brochure').concat([made]);
    t.T.piece_requests[0].status = 'done';
    await p.waitForTimeout(900);
    check('kit: once the helper made it, the page shows it up to date', [await line(p, 'brochure'), await builds(p, 'brochure')], ['Made Oct 22, Letter', []]);
    check('kit: text the PDF had no room for is said by the button pressed, on the row and inside it', [await text(p, '#actMsg'), await text(p, '#kitCard [data-kit="brochure"] .ln-v'), await text(p, '#kitCard [data-piece-cut="brochure"]')],
      ['Made, but not everything fits on the brochure. See its row under Marketing.', 'Doesn\'t all fit', 'Check this PDF before you send it. The last features are cut off on The Property page. Shorten the features list. Then make it again.']);
    // what stayed in the folder when it was made: on the closed row when it needs a hand, inside it by name (helper/pdf/archive.js)
    const LEFT = [{ name: 'Brochure - 100 Example St 4A - 2026-10-01.pdf', why: 'stuck' }, { name: 'Old deck.ai', why: 'stuck' }];
    const leftOf = async (left, more, members) => {
      const RL = rowsFor(), d = v2('brochure', RL.properties[0]);
      d.output = Object.assign({}, d.output, { left: left, leftMore: more }); RL.documents = [d];
      const x = await open(browser, Object.assign({ rows: RL, path: LISTING }, members ? { members } : {}));
      const got = [await text(x.page, '#kitCard [data-kit="brochure"] .ln-v'), await x.page.$$eval('#kitCard [data-piece-left="brochure"]', e => e.map(n => n.textContent))];
      await x.ctx.close();
      return got;
    };
    check('kit: an old version that couldn\'t go to Archive is on the closed row, and named inside', await leftOf(LEFT, 3), ['Old one not archived', [
      'When it was made, this couldn\'t be moved to Archive: Brochure - 100 Example St 4A - 2026-10-01.pdf, Old deck.ai and 3 more. Move it in Drive. This note clears the next time it\'s made.']]);
    check('kit: one changed since it was made says so, apart from the others', await leftOf([LEFT[1], { name: 'Mine.pdf', why: 'changed' }]), ['Old one not archived', [
      'When it was made, this couldn\'t be moved to Archive: Old deck.ai. Move it in Drive. This note clears the next time it\'s made.',
      'Changed since it was made, so it wasn\'t moved to Archive: Mine.pdf. Move it in Drive. This note clears the next time it\'s made.']]);
    check('kit: a folder that couldn\'t be looked through is said', await leftOf([{ name: null, why: 'unread' }]), ['Old one not archived', ['When it was made, its folder couldn\'t be checked for older versions. Look in Drive.']]);
    check('kit: nothing left, nothing said', await leftOf(undefined), ['Oct 22', []]);
    check('kit: an agent isn\'t told about the folder', (await leftOf(LEFT, 3, [{ name: 'Katie Cook', initials: 'KC', role: 'team' }]))[1], []);
    check('kit: a piece that fits says nothing of it', await p.$$eval('#kitCard [data-piece-cut]', e => e.map(x => x.dataset.pieceCut)), ['brochure']);
    check('kit: the documents read asks for this job\'s pieces (again after the helper made one)', await p.evaluate(() => performance.getEntriesByType('resource').map(e => e.name)
      .filter(u => /\/rest\/v1\/documents\?/.test(u)).map(u => /property_id=eq\.p1/.test(u) && !/tool=eq/.test(u))), [true, true]);
    check('kit slice 5: no page errors', t.errors, []);
    await t.ctx.close();

    // a sold job offers the Just Sold card
    const RSOLD = rowsFor();
    RSOLD.properties[0].stage = 'Sold'; RSOLD.documents = [];
    t = await open(browser, { rows: RSOLD, path: LISTING });
    check('kit: a sold job offers Just Sold', (await builds(t.page, 'postcard')).map(a => a[0]), ['Make Just Listed postcard', 'Make Just Sold postcard']);
    check('kit: Just Sold opens the sold card', (await acts(t.page, 'postcard'))[1][1], '../../tools/postcard/?listing=100-example-st-4a&card=sold');
    await t.ctx.close();

    // a rental: no postcard, no seller pitch
    const RR = rowsFor();
    RR.properties[0].kind = 'rental'; RR.documents = [];
    t = await open(browser, { rows: RR, path: LISTING });
    check('kit rental: no postcard or seller pitch offered', [(await acts(t.page, 'postcard')).length, await t.page.$$eval('#kitCard [data-kit="seller"]', e => e.length)], [0, 0]);
    await t.ctx.close();

    // the team opens, never makes; two stale pieces count two
    const R2 = rowsFor();
    R2.documents = [v2('brochure', R2.properties[0], { facts: { price: 1 } }), v2('postcard-listed', R2.properties[0], { facts: { price: 1 } })];
    t = await open(browser, { rows: R2, path: LISTING });
    check('kit: two stale pieces, Update 2 out-of-date pieces', await t.page.$$eval('#rebuildStale', els => els.map(a => a.textContent.trim())), ['Update 2 out-of-date pieces']);
    await t.page.click('#rebuildStale');
    await settle(t.page);
    check('kit: Rebuild 2 stale asks for both in one click', t.writes.filter(w => /^POST piece_requests/.test(w)).map(w => JSON.parse(w.slice('POST piece_requests '.length)).tool),
      ['brochure', 'postcard-listed']);
    // the brochure is done first, the postcard a while later: the message still names the brochure
    t.T.documents = [v2('brochure', t.T.properties[0]), v2('postcard-listed', t.T.properties[0])];
    t.T.documents[0].built_from.cut = [{ what: 'The last features are cut off on The Property page.', fix: 'Shorten the features list.' }];
    t.T.piece_requests.filter(q => q.tool === 'brochure')[0].status = 'done';
    await t.page.waitForTimeout(500);
    t.T.piece_requests.filter(q => q.tool === 'postcard-listed')[0].status = 'done';
    await t.page.waitForTimeout(900);
    check('kit: two asked at once, the one that finished first is still named', await text(t.page, '#actMsg'), 'Made, but not everything fits on the brochure. See its row under Marketing.');
    await t.ctx.close();
    R2.documents = [v2('brochure', R2.properties[0], { facts: { price: 1 } }), v2('postcard-listed', R2.properties[0], { facts: { price: 1 } })];
    delete R2.piece_requests;   // the next pages open with nothing asked
    R2.documents.filter(d => d.tool === 'brochure')[0].built_from.cut = [{ what: 'The last features are cut off on The Property page.', fix: 'Shorten the features list.' }];
    t = await open(browser, { rows: R2, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    check('kit team: told what is cut off, not to make it again', await text(t.page, '#kitCard [data-piece-cut="brochure"]'), 'Check this PDF before you send it. The last features are cut off on The Property page.');
    check('kit team: Open on a made piece, no "Ask Matt" on the others, never makes or rebuilds', [(await acts(t.page, 'brochure')).map(a => a[0]), (await acts(t.page, 'seller')).map(a => a[0]),
      await t.page.$$eval('#kitCard [data-build]', e => e.length), await t.page.$$eval('#rebuildStale', e => e.length)],
      [['Open'], [], 0, 0]);   // old: ['Ask Matt', 'Ask Matt'] for the two unmade pieces (stage 8: Make is Matt's alone, so no label)
    await t.ctx.close();
    // the team's shared account uses the pieces, it doesn't make them (0019, Matt 11-02)
    t = await open(browser, { rows: R2, path: LISTING, members: [{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }] });
    check('kit shared account: no Rebuild, Get PDF for the made file', [(await builds(t.page, 'brochure')).map(a => a[0]), await t.page.$$eval('#rebuildStale', els => els.length),
      (await acts(t.page, 'brochure')).map(a => a[0])], [[], 0, ['Open']]);
    check('shared account: reads the facts, never edits them (0021: edits go out in a name)', await t.page.$$eval('[data-edit]', e => e.length), 0);
    await t.ctx.close();
    // a request the helper couldn't make says why, until a later build
    const RF2 = rowsFor(); RF2.documents = [v2('brochure', RF2.properties[0], { facts: { price: 1 } })];
    RF2.piece_requests = [{ id: 'x1', property_id: 'p1', tool: 'brochure', status: 'failed', asked_at: '2026-10-29T10:00:00.000Z', message: 'Drive hasn\'t downloaded 03.jpg on Matt\'s desktop yet.' }];
    t = await open(browser, { rows: RF2, path: LISTING });
    check('kit: the helper\'s reason on the row, Rebuild again, the row still Out of date', [await text(t.page, '#kitCard [data-build-state="brochure"]'), (await builds(t.page, 'brochure')).map(a => [a[0], a[2]]),
      await text(t.page, '#kitCard [data-kit="brochure"] .ln-v')],
      ['The helper couldn\'t make it: Drive hasn\'t downloaded 03.jpg on Matt\'s desktop yet.', [['Update brochure', false]], 'Out of date']);
    check('kit: and said under the page\'s own button, with no link where the piece can\'t answer it', [await text(t.page, '#actMsg'), await t.page.$$eval('#actMsg a', e => e.length)],
      ['The brochure wasn\'t updated. Drive hasn\'t downloaded 03.jpg on Matt\'s desktop yet.', 0]);
    await t.ctx.close();
    // on a phone, asked and stopped (Matt, 2026-12-29: he couldn't tell whether it had worked): each step is said where Update was pressed
    const RP = rowsFor(); RP.documents = [v2('brochure', RP.properties[0], { facts: { price: 1 } })]; delete RP.piece_requests;
    t = await open(browser, { rows: RP, path: LISTING, phone: true });
    await t.page.click('#rebuildStale'); await settle(t.page);
    await t.page.reload({ waitUntil: 'load' }); await t.page.waitForSelector('#actMsg > span');
    check('phone: asked and not started yet, it says it is waiting', await text(t.page, '#actMsg'), 'Waiting for the helper to make the brochure. This page says when it is done.');
    t.T.piece_requests[0].status = 'working'; await t.page.waitForTimeout(700);
    check('phone: while it is being made, it says so', await text(t.page, '#actMsg'), 'The helper is making the brochure. This page says when it is done.');
    Object.assign(t.T.piece_requests[0], { status: 'failed', message: 'Is "03.jpg" virtually staged? Open the brochure, answer beside that photo under Photos and save, then make it again.' });
    await t.page.waitForTimeout(900);
    check('phone: a piece that stopped says so, why, and links to the place that answers it', [await text(t.page, '#actMsg'), await t.page.$$eval('#actMsg a', e => e.map(a => [a.getAttribute('href'), a.getBoundingClientRect().height >= 44, a.getBoundingClientRect().right <= innerWidth]))],
      ['The brochure wasn\'t updated. Is "03.jpg" virtually staged? Open the brochure, answer beside that photo under Photos and save, then make it again. Answer it on the brochure', [['../../tools/brochure/?listing=100-example-st-4a', true, true]]]);
    check('phone: it is on the screen without scrolling to find it, under the button', await t.page.evaluate(() => { const m = document.getElementById('actMsg').getBoundingClientRect(), b = document.getElementById('rebuildStale').getBoundingClientRect(); return [m.top >= b.top, m.top - b.bottom < 120]; }), [true, true]);
    if (process.env.SHOTS) await t.page.screenshot({ path: process.env.SHOTS + '/phone-stopped.png' });
    await t.page.evaluate(() => { const a = document.getElementById('archive'); a.click(); });   // asks first, then lapses after 5 seconds
    await t.page.waitForTimeout(5400);
    check('phone: another button\'s message comes and goes, and the piece that stopped is still said', /^The brochure wasn't updated\./.test(await text(t.page, '#actMsg')), true);
    await t.page.click('#rebuildStale'); await settle(t.page);
    const okd = Object.assign(v2('brochure', t.T.properties[0]), { built_at: new Date(Date.now() + 1000).toISOString() });
    t.T.documents = [okd]; t.T.piece_requests[0].status = 'done'; await t.page.waitForTimeout(900);
    check('phone: and when it is done, that', [await text(t.page, '#actMsg'), t.errors], ['Done. The new brochure is under Marketing.', []]);
    await t.ctx.close();
    // someone who can't make pieces is told nothing of it
    t = await open(browser, { rows: RF2, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    check('kit team: no word of a request that failed', await text(t.page, '#actMsg'), '');
    await t.ctx.close();
    // no Drive folder: no button, the reason
    const RNF = rowsFor(); delete RNF.properties[0].drive_folder; RNF.properties[0].folder_state = 'unlinked'; RNF.documents = [];
    t = await open(browser, { rows: RNF, path: LISTING });
    check('kit: no folder linked, no Make, the reason', [await t.page.$$eval('#kitCard [data-build]', e => e.length),
      (await t.page.$$eval('#kitCard [data-build-state]', els => els.map(e => e.textContent.trim()))).every(s => s === 'Link the Drive folder so the helper can make it.')], [0, true]);
    await t.ctx.close();

    // a pitch's own page: Pieces, its seller pitch and map
    const RQ = rowsFor();
    const q = RQ.pitches[0];
    q.core = Object.assign({ address: '90 Pitch St', unit: '11B', comps: [{ address: '1 Comp St' }] }, q.core || {});
    const sellerBf = PJ.builtFrom('seller', {}, q, {}); sellerBf.facts.beds = 9;
    RQ.documents = [{ pitch_id: 'q1', tool: 'seller', version: 1, built_from: sellerBf, output: { name: 's.pdf', via: 'helper', madeAt: '2026-10-21T10:00:00Z' } }];
    t = await open(browser, { rows: RQ, path: '/workspace/job/?pitch=90-pitch-st-11b' });
    p = t.page;
    check('pitch page: a Pieces card', await p.$$eval('#piecesCard [data-kit]', e => e.map(x => x.dataset.kit)), ['seller', 'pitch-map']);
    check('pitch page: the seller pitch out of date, Rebuild; the map not made', [await text(p, '#piecesCard [data-kit="seller"] .ln-v'),
      await p.$$eval('#piecesCard [data-build]', els => els.map(b => b.textContent.trim())),
      await p.$$eval('#piecesCard [data-piece]', els => els.map(a => [a.textContent.trim(), a.getAttribute('href')]))],
      ['Out of date', ['Update seller package'], [['Edit seller package', '../../tools/seller-package/?pitch=90-pitch-st-11b&rebuild=1'], ['Make the map', '../../tools/map-studio/?pitch=90-pitch-st-11b']]]);
    check('pitch page: Rebuild 1 stale in the header', await p.$$eval('#rebuildStale', els => els.map(a => a.textContent.trim())), ['Update seller package']);
    await openKit(p, 'seller', '#piecesCard');
    await p.click('#piecesCard [data-build="seller"]');
    await settle(p);
    check('pitch page: Rebuild asks for the pitch\'s seller package', t.writes.filter(w => /^POST piece_requests/.test(w)).map(w => JSON.parse(w.slice('POST piece_requests '.length))),
      [{ tool: 'seller', pitch_id: 'q1' }]);
    check('pitch page: the documents read asks for the pitch\'s pieces', await p.evaluate(() => performance.getEntriesByType('resource').map(e => e.name)
      .filter(u => /\/rest\/v1\/documents\?/.test(u)).map(u => /pitch_id=eq\.q1/.test(u))), [true]);
    check('pitch page: no page errors', t.errors, []);
    await t.ctx.close();
  }
  }

  /* ---------- Slice 6: the Signage row ---------- */
  if (part(15)) {
  {
    const line = (pg, tool) => text(pg, '#kitCard [data-piece-line="' + tool + '"]');
    const acts = (pg, kit) => pg.$$eval('#kitCard [data-kit="' + kit + '"] [data-piece], #kitCard [data-kit="' + kit + '"] [data-piece-get], #kitCard [data-kit="' + kit + '"] [data-piece-ask]', els => els.map(a => [a.textContent.trim(), a.getAttribute('href')]));

    const RO = rowsFor();
    RO.properties[0].market = 'NJ'; RO.documents = [];
    t = await open(browser, { rows: RO, path: LISTING });
    let p = t.page;
    check('kit: the sign not made, Make sign (NJ)', [await line(p, 'signage'), await p.$$eval('#kitCard [data-kit="signage"] [data-build]', els => els.map(b => b.textContent.trim())), await acts(p, 'signage')],
      [null, ['Make sign'], [['Edit sign', '../../tools/signage/?listing=100-example-st-4a']]]);
    check('kit: no open house flyer row', await p.$$eval('#kitCard [data-kit="openHouse"], #kitCard [data-piece-line="open-house"]', e => e.length), 0);
    check('kit slice 6: no page errors', t.errors, []);
    await t.ctx.close();

    const RN = rowsFor();
    RN.properties[0].market = 'NYC'; RN.documents = [];
    t = await open(browser, { rows: RN, path: LISTING });
    check('kit: no sign offered in New York', await t.page.$$eval('#kitCard [data-kit="signage"] [data-piece]', e => e.length), 0);
    await t.ctx.close();

    const RR = rowsFor();
    RR.properties[0].kind = 'rental'; RR.properties[0].market = 'NJ'; RR.documents = [];
    t = await open(browser, { rows: RR, path: LISTING });
    check('kit: no sign offered for a rental', await t.page.$$eval('#kitCard [data-kit="signage"] [data-piece]', e => e.length), 0);
    await t.ctx.close();
  }
  }

  /* ---------- Slice 4: the Kit's Showsheet row, Rebuild n stale (S15, S20, S21) ---------- */
  if (part(16)) {
  {
    const SHEET = '/tools/showsheet/?listing=100-example-st-4a';
    const docFor = (row, over) => {
      over = over || {};
      const bf = SJ.builtFrom({}, row, { photos: { front: { path: 'Photos/Edited/03.jpg', modified: '2026-10-08T10:00:00.000Z' }, back: { path: 'Photos/Edited/99.jpg' } } });
      Object.assign(bf.facts, over.facts || {});
      if (over.photos) bf.photos = over.photos;
      return { id: 'doc1', property_id: 'p1', tool: 'showsheet', version: 2, built_from: bf, built_at: '2026-10-22T14:00:00.000Z',
        output: Object.assign({ path: 'Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-22.pdf', name: 'Showsheet - 100 Example St 4A - 2026-10-22.pdf',
          url: 'https://drive.google.com/file/d/NEW1/view', paper: 'a5', madeAt: '2026-10-22T14:00:00.000Z', via: 'helper' }, over.output || {}) };
    };
    const kitRow = '#kitCard [data-kit="showsheet"]';
    const sheetBits = async pg => ({
      state: await text(pg, kitRow + ' .ln-v'),
      made: await text(pg, kitRow + ' [data-piece-made="showsheet"]'),
      acts: await pg.$$eval(kitRow + ' [data-piece], ' + kitRow + ' [data-piece-get], ' + kitRow + ' [data-piece-ask]', els => els.map(a => [a.textContent.trim(), a.getAttribute('href')])),
      build: await pg.$$eval(kitRow + ' [data-build]', els => els.map(b => b.textContent.trim())),
      header: await pg.$$eval('#rebuildStale', els => els.map(a => [a.textContent.trim(), a.dataset.tools || a.getAttribute('href')]))
    });

    // the fixture itself: fresh as built
    const R0 = rowsFor();
    check('fixture: the built_from is fresh against its row', ST.stale(docFor(R0.properties[0]), R0.properties[0], {}).state, 'fresh');

    // none: no record, no file in the folder
    const RN = rowsFor();
    delete RN.properties[0].scan.pieces.showsheet;
    RN.documents = [];
    t = await open(browser, { rows: RN, path: LISTING });
    check('kit none: Make showsheet (the helper), no Open sheet, no header button', await sheetBits(t.page),
      { state: 'Not made', made: null, acts: [], build: ['Make showsheet'], header: [] });
    check('kit none: no page errors', t.errors, []);
    await t.ctx.close();

    // untracked: a file in the folder, no record (S15)
    const RU = rowsFor();
    RU.documents = [];
    t = await open(browser, { rows: RU, path: LISTING });
    check('kit untracked: the file\'s day, no Open sheet', await sheetBits(t.page),
      { state: 'Oct 12, may be old', made: null, acts: [], build: [], header: [] });
    const unsure = async () => [await text(t.page, '#kitCard [data-kit="showsheet"] .ln-v'), /can't tell if it's still current/.test(await text(t.page, '#kitCard [data-kit="showsheet"] [data-piece-unsure]')), /out of date/i.test(await text(t.page, '#kitCard [data-kit="showsheet"]'))];
    check('kit untracked: open, it says nobody can tell, and never "out of date"', await unsure(), ['Oct 12, may be old', true, false]);
    await t.ctx.close();
    const RUS = JSON.parse(JSON.stringify(RU));
    RUS.properties[0].stage = 'Sold';
    t = await open(browser, { rows: RUS, path: LISTING });
    check('kit untracked on a sold job: the row only gives its day', await unsure(), ['Oct 12', true, false]);
    await t.ctx.close();

    // fresh
    const RF = rowsFor();
    RF.documents = [docFor(RF.properties[0])];
    t = await open(browser, { rows: RF, path: LISTING, drive: { state: 'not-connected' } });
    p = t.page;
    check('kit fresh: up to date, Open (the recorded Drive link) and Copy Drive link buttons, no Open sheet (Matt 11-02)', await sheetBits(p),
      { state: 'Oct 22', made: 'Made Oct 22, A5', acts: [['Open', 'https://drive.google.com/file/d/NEW1/view']], build: [], header: [] });
    await openKit(p, 'showsheet');
    await p.click(kitRow + ' [data-piece-copy="showsheet"]');
    await settle(p);
    check('kit fresh: Copy Drive link copies the recorded link', [await text(p, '#kitMsg'), await p.evaluate(() => navigator.clipboard.readText())],
      ['Copied the Drive link.', 'https://drive.google.com/file/d/NEW1/view']);
    check('kit fresh: no page errors', t.errors, []);
    await t.ctx.close();

    // stale on price, owner
    const RS = rowsFor();
    RS.documents = [docFor(RS.properties[0], { facts: { price: 2100000 } })];
    t = await open(browser, { rows: RS, path: LISTING });
    p = t.page;
    check('kit stale: Out of date, Update (the helper), no Open sheet, header Update showsheet', await sheetBits(p),
      { state: 'Out of date', made: 'Made Oct 22, A5', acts: [['Open', 'https://drive.google.com/file/d/NEW1/view']], build: ['Update showsheet'],
        header: [['Update showsheet', 'showsheet']] });
    check('kit stale: the documents read asks for this job\'s pieces (Slice 5: every piece)', await p.evaluate(() => performance.getEntriesByType('resource').map(e => e.name)
      .filter(u => /\/rest\/v1\/documents\?/.test(u)).map(u => /property_id=eq\.p1/.test(u))), [true]);
    check('kit stale: no page errors', t.errors, []);
    await t.ctx.close();

    // a teammate: Open on a made PDF and nothing on an unmade one (stage 8: no "Ask Matt"), never the generator, Make or Rebuild
    for (const [name, rows, state, made, acts] of [['stale', RS, 'Out of date', 'Made Oct 22, A5', [['Open', 'https://drive.google.com/file/d/NEW1/view']]], ['none', RN, 'Not made', null, []]]) {   // an unmade piece has no tile for an agent: it is named on the Not made yet line (stage 11b)
      t = await open(browser, { rows, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
      check('kit team ' + name + ': Open or nothing, no "Ask Matt", no Open sheet, no Make or Rebuild', await sheetBits(t.page), { state, made, acts, build: [], header: [] });
      await t.ctx.close();
    }

    // printed by hand: no Open or Copy Drive link, says so
    const RP = rowsFor();
    RP.documents = [docFor(RP.properties[0], { output: { via: 'print', url: null, path: null, paper: 'letter' } })];
    t = await open(browser, { rows: RP, path: LISTING });
    check('kit printed by hand: says so, no file links', await text(t.page, kitRow + ' [data-piece-made="showsheet"]'), 'Made Oct 22, Letter, printed by hand');
    await t.ctx.close();

    // Drive connected: the photo dates count (a front photo with a new date is stale only live)
    const RL = rowsFor();
    RL.documents = [docFor(RL.properties[0], { photos: { front: { path: 'Photos/Edited/03.jpg', modified: '2026-10-01T10:00:00.000Z' }, back: { path: 'Photos/Edited/99.jpg' } } })];
    t = await open(browser, { rows: RL, path: LISTING });
    check('kit scan: a photo date is unknown, so fresh', (await sheetBits(t.page)).state, 'Oct 22');
    await t.ctx.close();
    t = await open(browser, { rows: RL, path: LISTING, drive: {} });
    await t.page.waitForTimeout(800);
    const live = await sheetBits(t.page);
    check('kit live: front photo file updated on Drive is out of date, header follows', [live.state, live.header.map(h => h[0])], ['Out of date', ['Update showsheet']]);
    check('kit live: no page errors', t.errors, []);
    await t.ctx.close();

    // live Drive without the showsheet folder: last night's scan still proves a file (as the sheet's own bar does)
    t = await open(browser, { rows: RU, path: LISTING, drive: { noSheet: true } });
    await t.page.waitForTimeout(800);
    check('kit live, folder not listed now: the scan\'s file still counts', (await sheetBits(t.page)).state, 'On Drive, may be old');
    await t.ctx.close();

    // a stale check that throws never takes the page down
    t = await open(browser, { rows: RS, path: LISTING, staleThrows: true });
    check('kit stale check throws: page up, no sheet line, no header button', [await t.page.$$eval('#factsCard', e => e.length), (await sheetBits(t.page)).state, (await sheetBits(t.page)).header, t.errors], [1, null, [], []]);
    await t.ctx.close();

    // a documents read that fails (0009 not run yet): the page still opens, state from the folder
    t = await open(browser, { path: LISTING, documentsFail: true });
    check('kit documents unreadable: page opens, state from the folder', [(await sheetBits(t.page)).state, t.errors], ['Oct 12', []]);
    await t.ctx.close();

    // hostile record: shown as text
    const RX = rowsFor();
    RX.documents = [docFor(RX.properties[0], { output: { name: '<img src=x onerror="window.__xss=7">', paper: '<b onmouseover=1>', url: 'javascript:alert(1)', madeAt: '<i>' } })];
    t = await open(browser, { rows: RX, path: LISTING });
    check('kit hostile record stays inert', [await t.page.evaluate(() => window.__xss || null), await t.page.$$eval(kitRow + ' [data-piece-made="showsheet"] a', els => els.length),
      await t.page.$$eval(kitRow + ' .kt-body b, ' + kitRow + ' img, ' + kitRow + ' i:not(.ic):not(.ph)', els => els.length), t.errors], [null, 0, 0, []]);
    await t.ctx.close();

    // phone: the state and the helper's one-click buttons (0017: any device may ask), never the piece's own page, no sideways scroll (S20)
    for (const [name, rows, shown] of [['stale', RS, ['Update showsheet', 'Update showsheet']], ['none', RN, ['Make showsheet']]]) {
      t = await open(browser, { rows, path: LISTING, phone: true });
      p = t.page;
      check('375 px kit ' + name + ': state shown, the helper\'s buttons, no Open', [await p.isVisible(kitRow + ' .ln-v'),
        await p.evaluate(() => [...document.querySelectorAll('#rebuildStale, [data-kit="showsheet"] [data-build], a[data-piece]')].filter(e => e.getClientRects().length).map(e => e.textContent.trim()))],
        [true, shown]);
      check('375 px kit ' + name + ': no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= 376), true);
      await t.ctx.close();
    }
  }
  }


  /* ---------- stage 9: the marketing tiles (decision 60) ---------- */
  if (part(17)) {
  {
    const PJ = require('../assets/js/piece-job.js');
    const mk = (tool, row, over) => {
      const bf = PJ.builtFrom(tool, {}, row, { photos: (PJ.photosFor(tool, row, null) || []).map(p => ({ path: p })) });
      return { property_id: row.id, tool, version: 2, built_from: bf, built_at: (over && over.at) || '2026-10-22T14:00:00.000Z',
        output: { name: tool + '.pdf', url: 'https://drive.google.com/file/d/' + tool.replace(/-/g, '') + '/view', paper: 'letter', madeAt: (over && over.at) || '2026-10-22T14:00:00.000Z', via: 'helper' } };
    };
    const ROW = (key, root) => (root || '#kitCard') + ' [data-kit="' + key + '"]';
    // a row: whether it opens, its word at the right, and the links and buttons inside it
    const rowOf = (pg, key, root) => pg.$eval(ROW(key, root), k => ({ opens: k.firstElementChild.tagName === 'BUTTON', word: k.querySelector('.ln-v').textContent.trim() })).catch(() => null);
    const hrefs = (pg, key, sel) => pg.$$eval(ROW(key) + ' ' + (sel || '[data-piece-get]'), e => e.map(a => a.getAttribute('href')));
    const isOpen = (pg, key, root) => pg.isVisible(ROW(key, root) + ' .kt-in');
    const active = pg => pg.evaluate(() => { const a = document.activeElement; return a ? (a.id || (a.closest('[data-kit]') ? a.closest('[data-kit]').dataset.kit + ':' + (a.classList.contains('kt-row') ? 'row' : a.tagName) : a.tagName)) : null; });

    /* the click table, from last night's scan (owner) */
    const RN = rowsFor(); delete RN.properties[0].scan.pieces.showsheet; RN.documents = [];
    t = await open(browser, { rows: RN, path: LISTING, drive: { state: 'not-connected' } });
    p = t.page;
    check('rows: a piece not made yet says Not made, and the owner\'s Make is inside', [(await rowOf(p, 'showsheet')), await p.$$eval(ROW('showsheet') + ' [data-build]', e => e.length)], [{ opens: true, word: 'Not made' }, 1]);
    check('rows: the row names its panel', await p.$eval(ROW('showsheet') + ' > button', b => [b.querySelector('b').textContent, b.getAttribute('aria-expanded'), !!document.getElementById(b.getAttribute('aria-controls'))]), ['Showsheet', 'true', true]);
    check('rows: a floorplan from the scan: Open is a link to it', await p.$$eval(ROW('floorplan') + ' .kt-menu a', e => e.some(a => a.getAttribute('href') === 'https://drive.google.com/file/d/FP2/view')), true);
    await t.ctx.close();

    /* one made PDF: the name opens it, and so does the menu's Open */
    const RF = rowsFor(); RF.documents = [mk('showsheet', RF.properties[0])];
    t = await open(browser, { rows: RF, path: LISTING, drive: { state: 'not-connected' } });
    p = t.page;
    check('rows: a made PDF: its Open is a link to it, and the row says when it was made', [await hrefs(p, 'showsheet'), (await rowOf(p, 'showsheet')).word], [['https://drive.google.com/file/d/showsheet/view'], 'Oct 22']);
    await t.ctx.close();

    /* two PDFs: the newer of the two; one: that one */
    const RS2 = rowsFor(); RS2.properties[0].stage = 'Sold';
    RS2.documents = [mk('postcard-listed', RS2.properties[0], { at: '2026-10-20T10:00:00.000Z' }), mk('postcard-sold', RS2.properties[0], { at: '2026-10-25T10:00:00.000Z' })];
    t = await open(browser, { rows: RS2, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: postcard with two PDFs: both are inside, and the row says the newer one\'s day', [await hrefs(t.page, 'postcard'), (await rowOf(t.page, 'postcard')).word], [['https://drive.google.com/file/d/postcardlisted/view', 'https://drive.google.com/file/d/postcardsold/view'], 'Oct 25']);
    await t.ctx.close();
    RS2.documents = [mk('postcard-listed', RS2.properties[0], { at: '2026-10-20T10:00:00.000Z' }), mk('postcard-sold', RS2.properties[0], { at: '2026-10-19T10:00:00.000Z' })];
    t = await open(browser, { rows: RS2, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: postcard, the other way round: the newer is the Just Listed', (await rowOf(t.page, 'postcard')).word, 'Oct 20');
    await t.ctx.close();
    RS2.documents = [mk('postcard-listed', RS2.properties[0])]; RS2.properties[0].stage = 'Live';
    t = await open(browser, { rows: RS2, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: postcard with one PDF: that one', await hrefs(t.page, 'postcard'), ['https://drive.google.com/file/d/postcardlisted/view']);
    await t.ctx.close();
    // the only card on Drive is the Just Sold one the workspace made: nothing is said to be saved by hand
    const RS3 = rowsFor(); RS3.properties[0].stage = 'Sold'; RS3.documents = [mk('postcard-sold', RS3.properties[0])];
    RS3.properties[0].scan = Object.assign({}, RS3.properties[0].scan, { pieces: Object.assign({}, (RS3.properties[0].scan || {}).pieces, { postcard: [{ name: 'postcard-sold.pdf', modified: '2026-10-22T14:00:00.000Z', url: 'https://drive.google.com/file/d/postcardsold/view' }] }) });
    t = await open(browser, { rows: RS3, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: the Just Sold card\'s own file is not a Just Listed one saved by hand', await t.page.$$eval('#kitCard [data-kit="postcard"]', e => [e.length, e[0].querySelectorAll('[data-piece-unsure]').length, /Just Listed postcard: not made yet/.test(e[0].textContent)]), [1, 0, true]);
    await t.ctx.close();
    // a PDF made by the helper that is out of date: the name opens the current PDF; Update is in the menu
    const ROD = rowsFor(); ROD.documents = [mk('brochure', ROD.properties[0])]; ROD.documents[0].built_from.facts.price = 1;
    t = await open(browser, { rows: ROD, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: out of date: the current PDF still opens, with Update beside it', [await hrefs(t.page, 'brochure'), await t.page.$$eval('#kitCard [data-kit="brochure"] .kt-menu [data-build]', e => e.map(b => b.textContent.trim()))],
      [['https://drive.google.com/file/d/brochure/view'], ['Update brochure']]);
    await t.ctx.close();
    // printed by hand: no link of its own (the found file, else plain text)
    const RPH = rowsFor(); RPH.documents = [mk('showsheet', RPH.properties[0])]; RPH.documents[0].output.via = 'print'; RPH.documents[0].output.url = null;
    t = await open(browser, { rows: RPH, path: LISTING, drive: { state: 'not-connected' } });
    check('tiles: printed by hand: the found file from the scan opens, never the record', await hrefs(t.page, 'showsheet', '.kt-menu a[target]').then(h => h.filter(x => /^https:/.test(x))), ['https://drive.google.com/file/d/SS1/view']);
    await t.ctx.close();

    /* live Drive: floorplan with levels, photos, video, and the main control against the menu's Open */
    t = await open(browser, { path: LISTING, drive: { web: true } });
    p = t.page;
    await p.evaluate(() => { window.__opened = []; window.open = (u, n, f) => { window.__opened.push([String(u), n, f]); return null; }; });
    await p.waitForSelector('#kitCard [data-kit="floorplan"] [data-level]', { state: 'attached' });
    check('rows: a floorplan with several levels lists each', [(await rowOf(p, 'floorplan')).opens, await p.$$eval('#kitCard [data-kit="floorplan"] .kt-menu [data-level]', e => e.length)], [true, 2]);
    await openKit(p, 'photos');
    await p.click('#kitCard [data-kit="photos"] [data-open-dir]');
    await openKit(p, 'showsheet');
    await p.click('#kitCard [data-kit="showsheet"] [data-open]');
    await settle(p);
    const opened = await p.evaluate(() => window.__opened);
    check('rows: the photos row opens the Photos folder, the showsheet row its file', [opened.length, opened[0][0], /Showsheet/.test(opened[1][0])], [2, 'https://drive.google.com/drive/folders/Photos', true]);
    check('tiles: no page errors (live)', t.errors, []);
    await t.ctx.close();

    /* the teammate view: status, Open and Copy; no Ask Matt, no Make, no Edit, no View, no header Update */
    const RT = rowsFor(); RT.documents = [mk('brochure', RT.properties[0]), mk('showsheet', RT.properties[0])]; RT.documents[0].built_from.facts.price = 1;
    for (const role of ['admin', 'marketing', 'team']) {
      t = await open(browser, { rows: RT, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role }] });
      p = t.page;
      check('tiles: ' + role + ': no Make, no Edit or View, no Update in the header, anywhere on the page',
        await p.$$eval('[data-build], a[data-piece], #rebuildStale', e => e.length), 0);
      check('tiles: ' + role + ': the made PDF still opens and copies', [await hrefs(p, 'brochure'), await p.$$eval('#kitCard [data-kit="brochure"] [data-piece-get], #kitCard [data-kit="brochure"] [data-piece-copy]', e => e.length)],
        [['https://drive.google.com/file/d/brochure/view'], 2]);
      await t.ctx.close();
    }
    // a teammate's piece with no file: no Ask Matt (stage 8), a plain line that doesn't open
    t = await open(browser, { rows: RN, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }], drive: { state: 'not-connected' } });
    p = t.page;
    check('rows: an agent\'s piece with no file is a plain Not made line; no Ask Matt', [await p.$$eval('#kitCard [data-piece-ask]', e => e.length), await rowOf(p, 'showsheet')], [0, { opens: false, word: 'Not made' }]);
    await t.ctx.close();
    // a non-owner's multi-level floorplan lists each level
    t = await open(browser, { path: LISTING, drive: { web: true }, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    await t.page.waitForSelector('#kitCard [data-kit="floorplan"] [data-level]', { state: 'attached' });
    check('rows: a non-owner\'s multi-level floorplan lists each level', await t.page.$$eval(ROW('floorplan') + ' [data-level]', e => e.length), 2);
    await t.ctx.close();
    // no Drive folder: the owner is told, others see no Ask Matt (stage 8)
    const RNF = rowsFor(); delete RNF.properties[0].drive_folder; RNF.properties[0].folder_state = 'unlinked'; RNF.documents = []; delete RNF.properties[0].scan.pieces.showsheet; delete RNF.properties[0].scan.pieces.floorplan;
    t = await open(browser, { rows: RNF, path: LISTING, members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    check('rows: no folder, a non-owner\'s piece: no Ask Matt, nothing to open', [await t.page.$$eval('#kitCard [data-kit="brochure"] [data-piece-ask]', e => e.length), (await rowOf(t.page, 'brochure')).opens], [0, false]);
    await t.ctx.close();

    /* hostile record: no link in a row ever goes to the record's javascript: url */
    const RX = rowsFor(); RX.documents = [mk('showsheet', RX.properties[0])]; RX.documents[0].output.url = 'javascript:alert(1)';
    t = await open(browser, { rows: RX, path: LISTING, drive: { state: 'not-connected' } });
    check('rows: a hostile output url never becomes a link', await t.page.$$eval('#kitCard .kt a', els => els.map(a => a.getAttribute('href')).filter(h => /^javascript:/i.test(h || ''))), []);
    await t.ctx.close();

    /* the pitch card uses the same rows */
    const RQ = rowsFor(); const q = RQ.pitches[0];
    q.core = Object.assign({ address: '90 Pitch St', unit: '11B', comps: [{ address: '1 Comp St' }] }, q.core || {});
    RQ.documents = [{ pitch_id: 'q1', tool: 'seller', version: 1, built_from: PJ.builtFrom('seller', {}, q, {}), output: { name: 's.pdf', url: 'https://drive.google.com/file/d/SELL/view', via: 'helper', madeAt: '2026-10-21T10:00:00Z' } }];
    t = await open(browser, { rows: RQ, path: '/workspace/job/?pitch=90-pitch-st-11b' });
    p = t.page;
    check('rows: pitch card: the seller PDF opens from its row, the map has Make the map in its own', [await p.$$eval('#piecesCard .kt', e => e.map(x => x.dataset.kit)), await p.$eval('#piecesCard [data-kit="seller"] [data-piece-get]', a => a.getAttribute('href')),
      await p.$$eval('#piecesCard [data-kit="pitch-map"] [data-piece]', e => e.map(a => a.textContent.trim()))], [['seller', 'pitch-map'], 'https://drive.google.com/file/d/SELL/view', ['Make the map']]);
    const openWas = await isOpen(p, 'pitch-map', '#piecesCard');
    await p.click('#piecesCard [data-kit="pitch-map"] > button');
    check('rows: pitch card: the row opens and shuts in place', [openWas, await isOpen(p, 'pitch-map', '#piecesCard')], [true, false]);
    await t.ctx.close();

    /* keyboard: Tab goes row to row, Enter opens in place, Tab then goes inside; the live read keeps what is open and where the focus is */
    t = await open(browser, { path: LISTING, drive: { treeHold: true }, timeoutMs: 60000, noSettle: true, firstVisit: true });
    p = t.page;
    await p.waitForSelector('#kitCard [data-kit="showsheet"] > button');
    await p.focus('#kitCard [data-kit="showsheet"] > button');
    await p.keyboard.press('Tab');
    check('rows keyboard: Tab goes to the next row, past what is shut', await active(p), 'floorplan:row');
    await p.keyboard.press('Shift+Tab');
    check('rows keyboard: Shift and Tab goes back', await active(p), 'showsheet:row');
    check('rows keyboard: the focused row is marked', await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== 'none'), true);
    await p.keyboard.press('Enter');
    check('rows keyboard: Enter opens it in place', [await isOpen(p, 'showsheet'), await p.$eval('#kitCard [data-kit="showsheet"] > button', b => b.getAttribute('aria-expanded'))], [true, 'true']);
    await p.waitForFunction(() => typeof window.__releaseTree === 'function');   // the read is asked for and held
    await p.evaluate(() => window.__releaseTree());
    await p.waitForFunction(() => !document.querySelector('#kitCard > [data-reading]'), null, { timeout: 8000 });
    await p.waitForTimeout(250);   // the redraw and the focus put-back land a moment after the "reading" line goes (slow machines)
    check('rows redraw: the live read keeps the row open and the focus on it', [await isOpen(p, 'showsheet'), await active(p)], [true, 'showsheet:row']);
    await p.keyboard.press('Tab');
    check('rows keyboard: Tab goes into the open row', await p.evaluate(() => !!document.activeElement.closest('[data-kit="showsheet"] .kt-in')), true);
    await p.focus('#kitCard [data-kit="showsheet"] > button');
    await p.keyboard.press('Space');
    check('rows keyboard: Space shuts it again', await isOpen(p, 'showsheet'), false);
    check('rows redraw: no page errors', t.errors, []);
    await t.ctx.close();
    // focus in another card is never taken by a redraw
    t = await open(browser, { path: LISTING, drive: { treeHold: true }, timeoutMs: 60000, noSettle: true });
    p = t.page;
    await p.waitForSelector('details.fx summary');
    await p.focus('details.fx summary');
    await p.waitForFunction(() => typeof window.__releaseTree === 'function');   // the read is asked for and held
    await p.evaluate(() => window.__releaseTree());
    await p.waitForFunction(() => !document.querySelector('#kitCard > [data-reading]'), null, { timeout: 8000 });
    check('rows redraw: focus that sat in another card stays there', await p.evaluate(() => document.activeElement.matches('details.fx summary')), true);
    await t.ctx.close();
    // the request poll's render(): a request moving from waiting to working
    const RW = rowsFor(); RW.documents = [mk('brochure', RW.properties[0])]; RW.documents[0].built_from.facts.price = 1;
    RW.piece_requests = [{ id: 'w1', property_id: 'p1', tool: 'brochure', status: 'waiting', asked_at: new Date().toISOString(), asked_name: 'Matt Bloomfield' }];
    t = await open(browser, { rows: RW, path: LISTING, drive: { state: 'not-connected' }, noSettle: true });   // the request poll keeps the network busy
    p = t.page;
    await p.waitForSelector('#kitCard [data-kit="brochure"] > button');
    await p.focus('#kitCard [data-kit="brochure"] > button');
    t.T.piece_requests[0].status = 'working';
    await p.waitForFunction(() => /making it now/.test(document.querySelector('#kitCard [data-build-state="brochure"]').textContent), null, { timeout: 5000 });
    check('rows poll: the redraw keeps the row open and the focus on it', [await isOpen(p, 'brochure'), await active(p)], [true, 'brochure:row']);
    await p.focus('details.fx summary');
    t.T.piece_requests[0].status = 'waiting';
    await p.waitForFunction(() => /Waiting for the helper/.test(document.querySelector('#kitCard [data-build-state="brochure"]').textContent), null, { timeout: 5000 });
    check('rows poll: focus that was outside the card is never moved into it (the page redraw drops it, as it always did)', await p.evaluate(() => !document.activeElement.closest('#kitCard')), true);
    await t.ctx.close();

    /* two columns at a desk, one on a phone, in the same order; every action a full finger tall */
    t = await open(browser, { rows: RT, path: LISTING, drive: { web: true } });
    p = t.page;
    await p.waitForFunction(() => !document.querySelector('#kitCard > [data-reading]'));
    const cols = () => p.$$eval('#kitBody > .kit > div', e => new Set(e.map(x => Math.round(x.getBoundingClientRect().left))).size);
    check('rows desktop: two columns', await cols(), 2);
    check('rows: every kind has an icon of its own', await p.$$eval('#kitCard .kt-row > i:first-child', e => { const n = e.map(x => x.className); return n.length === new Set(n).size; }), true);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, drive: { web: true }, phone: true });
    p = t.page;
    await p.waitForFunction(() => !document.querySelector('#kitCard > [data-reading]'));
    for (const w of [320, 375, 600]) {
      await p.setViewportSize({ width: w, height: 900 });
      await p.waitForTimeout(150);
      check('rows ' + w + ' px: one column, nothing off the side', [await cols(), await p.evaluate(() => { const b = document.getElementById('kitBody'); return [b.scrollWidth <= b.clientWidth, document.documentElement.scrollWidth <= innerWidth]; })], [1, [true, true]]);
      check('rows ' + w + ' px: every row, and every action inside one, is 44 px or more', await p.evaluate(() => [...document.querySelectorAll('#kitCard button.kt-row, #kitCard .kt-menu .b')]
        .filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return [r.width >= 43.5 && r.height >= 43.5, e.textContent.trim()]; }).filter(x => !x[0])), []);
      check('rows ' + w + ' px: "Copy link" stays on one line and says what it copies', await p.evaluate(() => [...document.querySelectorAll('#kitCard .kt [data-copy], #kitCard .kt [data-piece-copy], #kitCard .kt [data-copy-dir]')]
        .filter(e => e.getClientRects().length).map(e => [e.textContent.trim(), /^Copy the .+Drive link$/.test(e.getAttribute('aria-label') || ''), e.getBoundingClientRect().height < 60]).filter(x => x[0] !== 'Copy link' || !x[1] || !x[2])), []);
    }
    await t.ctx.close();
  }
  }

  /* ---------- phone, hostile text, dashes ---------- */
  if (part(18)) {
  t = await open(browser, { path: LISTING, phone: true });
  p = t.page;
  await p.click('details.fx summary');
  await p.click('tr[data-fact="headline"] [data-edit]');
  await p.click('#agChange');
  check('375 px: no element wider than the viewport', await p.evaluate(() => {
    const W = document.documentElement.clientWidth, out = [];
    document.querySelectorAll('body *').forEach(e => { if (e.closest('details.more:not([open])')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5)) out.push(e.tagName + '.' + e.className); });
    return out;
  }), []);
  check('375 px: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  await t.ctx.close();

  t = await open(browser, { path: '/workspace/job/?listing=evil' });
  p = t.page;
  check('a deal with no Asana task can still edit its address', [await p.$$eval('[data-edit="address"], [data-edit="unit"]', e => e.length), await p.$$eval('tr[data-fact="address"] a', e => e.length)], [2, 0]);
  await p.click('details.fx summary');
  check('hostile row stays inert', [await p.evaluate(() => window.__xss || null), (await text(p, '#factsCard')).includes('<script>'), (await text(p, '#agentsCard')).includes('Unknown agent (<img'), t.errors], [null, true, true, []]);
  await t.ctx.close();
  }

  /* ---------- stage 10: the Showings card (calendar_events and showing_feedback, read only; feedback through add_feedback) ---------- */
  if (part(19)) {
  const card = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => null);
  t = await open(browser, { path: LISTING + '#showingsCard', rows: SH(), firstVisit: true });
  await t.page.waitForFunction(() => { const c = document.querySelector('#showingsCard'); return c && c.getBoundingClientRect().top < innerHeight; }, null, { timeout: 5000 }).catch(() => {});
  check('showings: a link to the card opens it and goes to it, the other cards folded as usual', await t.page.evaluate(() => { const c = document.querySelector('#showingsCard'), r = c.getBoundingClientRect(); return [c.classList.contains('cz-shut'), r.top < innerHeight && r.bottom > 0, !!document.querySelector('.card.cz-shut')]; }), [false, true, true]);
  await t.page.fill('#showingsCard .cal-row:first-child [data-fbtext]', 'Booked again');
  await t.page.click('#showingsCard .cal-row:first-child [data-fbadd]');
  await t.page.waitForTimeout(600);
  check('showings: and it stays open after something is saved in it', await t.page.$eval('#showingsCard', c => c.classList.contains('cz-shut')), false);
  await t.ctx.close();
  // Elliman stopped showing it (M44): said on its own page too
  t = await open(browser, { path: LISTING, rows: Object.assign(SH(), { properties: SH().properties.map(x => Object.assign({}, x, { match: { list: [{ code: 'M44', key: 'M44', text: 'x', values: { lastSeen: '2026-12-10' } }] } })) }) });
  check('a listing Elliman stopped showing says so under its name', (await text(t.page, '#nowLine')).includes('Last seen on Elliman Dec 10.'), true);
  check('and its Facts card doesn\'t say it is on Elliman', /^Last seen on Elliman Dec 10(, \d{4})?(, listing \d+)?$/.test(await t.page.$eval('#onElliman', e => e.textContent)), true);
  await t.ctx.close();
  // Copy gives the folder's link, so only the line about the Drive link has it
  for (const [key, n] of [['M7:drive', 1], ['M7:elliman', 0], ['M7:elliman-other', 0]]) {
    t = await open(browser, { path: LISTING, rows: Object.assign(SH(), { properties: SH().properties.map(x => Object.assign({}, x, { match: { list: [{ code: 'M7', key, text: 'x', values: {}, fixAt: 'Asana' }] } })) }) });
    check('folder card: ' + key + ': the Copy button on its line', await t.page.$$eval('#folderCard .hl.warn [data-copy-folder]', e => e.length), n);
    await t.ctx.close();
  }
  t = await open(browser, { path: LISTING, rows: SH() });
  p = t.page;
  check('showings: the card is there, counting this deal\'s dates only', [await card(p, '#showingsN'), await p.$$eval('#showingsCard .cal-row', e => e.length)], ['3', 3]);
  check('showings: coming up first (soonest first), then past', await p.$$eval('#showingsCard .cal-sub', e => e.map(x => x.textContent)), ['Coming up', 'Past', 'Removed from the calendar']);
  check('showings: the titles in that order, as written', await p.$$eval('#showingsCard .cal-ttl', e => e.map(x => x.textContent)), ['KC - Showing - next', 'Open house', 'GK: Showing - past [Elliman - John]']);
  check('showings: a canceled date says so; agents show as faces', [await card(p, '#showingsCard .cal-row.cancelled .chip.stale'), await p.$$eval('#showingsCard .cal-row', rows => [...rows[0].querySelectorAll('.face img')].map(x => x.alt))], ['Canceled', ['Katie Cook']]);
  check('showings: the calendar\'s note and the workspace line sit under their date; text is as typed',
    await p.$$eval('#showingsCard .cal-row:last-child .cal-fbt', e => e.map(x => x.textContent)), ['Liked it; thinks the price is high.', 'Buyer asked about the board package [helper]']);
  check('showings: feedback on a date that left the calendar is under Removed from the calendar', await p.$$eval('#showingsGone .cal-fbt', e => e.map(x => x.textContent)), ['Feedback on a date that left the calendar [DE]']);
  check('showings: the owner has an add box on every date but the cancelled one, and may remove another person\'s line', [await p.$$eval('#showingsCard [data-fbadd]', e => e.length), await p.$$eval('#showingsCard [data-rm]', e => e.length)], [2, 1]);
  await p.fill('#showingsCard .cal-row:first-child [data-fbtext]', 'Second showing booked');
  await p.click('#showingsCard .cal-row:first-child [data-fbadd]');
  await p.waitForTimeout(400);
  check('showings: add feedback goes through add_feedback with the date\'s key', t.writes.filter(w => /add_feedback/.test(w)), ['POST add_feedback {"p_event_key":"s-next","p_text":"Second showing booked"}']);
  check('showings: the title, location and feedback are marked raw (words.js leaves them alone)', await p.$$eval('#showingsCard .cal-ttl, #showingsCard .cal-loc, #showingsCard .cal-fbt', e => e.every(x => x.closest('[data-words="raw"]'))), true);
  await t.ctx.close();

  t = await open(browser, { path: LISTING, rows: Object.assign(SH(), { calendar_events: [], showing_feedback: [] }), members: [{ name: 'Sydney', initials: 'S', role: 'marketing' }] });
  check('showings: nothing recorded and a person who can\'t add one: no card', await t.page.$('#showingsCard'), null);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: Object.assign(SH(), { calendar_events: [] }) });
  check('showings: feedback alone brings the card (everything under Removed from the calendar)', [await card(t.page, '#showingsN'), await t.page.$$eval('#showingsCard .cal-row', e => e.length), await t.page.$$eval('#showingsGone .cal-fbt', e => e.length)], ['0', 0, 2]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: Object.assign(SH(), { calendar_events: [], showing_feedback: [] }) });
  check('showings: nothing recorded and a person who may add one: the card says so and offers it', [await card(t.page, '#showingsNone'), await card(t.page, '#shwAdd'), await t.page.$('#showingsWait')], ['No showings recorded yet.', 'Add a showing', null]);
  await t.ctx.close();

  /* stage 11d part 2: showings written down on the page */
  const etDay = n => new Date(Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now()) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);   // whole calendar days: 24-hour steps slip a day late in the evening across a clock change
  const typed = (n, day, o) => Object.assign({ id: n, event_key: 'typed:' + n, property_id: 'p1', shown_on: day, shown_by: 'Pat Example, Example Realty', separate: false, by_initials: 'XX', by_user: 'other', created_at: iso(NOW - 864e5) }, o);
  const E0 = o => Object.assign(SH(), { calendar_events: [], showing_feedback: [], typed_showings: [] }, o);
  const pastEv = () => { const e = SH().calendar_events[0]; e.notes_feedback = []; e.starts_at = etDay(-3) + 'T15:00:00Z'; return e; };   // 10 or 11 AM in New York
  const sent = x => x.writes.filter(w => /add_showing|remove_showing|add_feedback/.test(w)).map(w => [w.split(' ')[1], JSON.parse(w.slice(w.indexOf('{')))]);
  const agentK = { members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }], rosterId: 'katie-cook' };
  const mineRows = o => { const R = E0(o); R.properties[0].core = Object.assign({}, R.properties[0].core, { agentIds: ['katie-cook'] }); return R; };

  t = await open(browser, { path: LISTING, rows: E0() }); p = t.page;
  await p.click('#shwAdd');
  check('showings form: opens on today, with its labels and hint', [await p.inputValue('#shwDay'), await p.$$eval('#shwForm label > span', e => e.map(x => x.textContent)), await card(p, '#shwHint'), await p.getAttribute('#shwBy', 'maxlength')],
    [etDay(0), ['Day', 'Who showed it (agent and firm)', 'What did they say?'], 'No buyer names.', '120']);
  await p.fill('#shwDay', etDay(-61)); await p.click('#shwSave');
  check('showings form: a day too long ago is refused before anything is sent', [await card(p, '#shwMsg'), sent(t)], ['Pick a day in the last 60 days.', []]);
  await p.fill('#shwDay', etDay(-2)); await p.fill('#shwBy', 'Pat Example, Example Realty'); await p.fill('#shwText', 'Loved the <b>light</b>.');
  await p.click('#shwSave'); await settle(p);
  check('showings form: Save sends the day, who and what', sent(t), [['add_showing', { p_property: 'p1', p_day: etDay(-2), p_shown_by: 'Pat Example, Example Realty', p_text: 'Loved the <b>light</b>.', p_separate: false }]]);
  check('showings form: the card redraws with it under Past, no time shown, and focus is back on the button',
    [await p.$$eval('#showingsCard .cal-sub', e => e.map(x => x.textContent)), await card(p, '#showingsCard .cal-ttl'), await p.$('#showingsCard .cal-time .soft'), await card(p, '#showingsCard .cal-fbt'), await p.evaluate(() => document.activeElement.id), await p.isVisible('#shwForm')],
    [['Past'], 'Pat Example, Example Realty', null, 'Loved the <b>light</b>.', 'shwAdd', false]);
  check('showings: one with feedback does not wait', [await p.$('#showingsWait'), await p.$('.shw-wait')], [null, null]);
  await p.click('[data-shrm]');
  check('showings: Remove asks first', [await card(p, '[data-shrm]'), sent(t).length], ['Confirm?', 1]);
  await p.click('[data-shrm]'); await settle(p);
  check('showings: the second click removes it', [sent(t)[1], await card(p, '#showingsNone')], [['remove_showing', { p_id: 'n0' }], 'No showings recorded yet.']);
  check('showings form: no page errors', t.errors, []);
  await t.ctx.close();

  // the same day twice
  t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()] }) }); p = t.page;
  check('showings: a past one with nothing heard waits, in the header and on its row', [await card(p, '#showingsWait'), await card(p, '.shw-wait')], ['1 showing needs feedback', 'Needs feedback']);
  check('showings: a calendar showing alone has no Remove', await p.$('[data-shrm]'), null);
  await p.click('#shwAdd');
  check('showings form: today is free, so no question', await p.isVisible('#shwSame'), false);
  await p.fill('#shwDay', etDay(-3)); await p.dispatchEvent('#shwDay', 'change');
  check('showings form: a day that has one asks, naming its time, and Save steps aside', [/^There is already a showing on this day \(1[01]:00 AM ET\)\./.test(await card(p, '#shwSame')), await p.isVisible('#shwSave')], [true, false]);
  await p.click('#shwJoin');
  check('showings form: Add feedback to it with nothing written puts the cursor in that row', [await p.evaluate(() => document.activeElement.closest('.cal-detail').dataset.ev), sent(t)], ['s-past', []]);
  await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-3)); await p.dispatchEvent('#shwDay', 'change'); await p.fill('#shwText', 'Too small.');
  await p.click('#shwJoin'); await settle(p);
  check('showings form: with words it saves them on that showing, which stops waiting', [sent(t), await p.$('#showingsWait'), await p.$$eval('#showingsCard .cal-row', e => e.length)], [[['add_feedback', { p_event_key: 's-past', p_text: 'Too small.' }]], null, 1]);
  await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-3)); await p.dispatchEvent('#shwDay', 'change'); await p.click('#shwOther');
  check('showings form: a different one with no name and no words is not saved', sent(t).length, 1);
  await p.fill('#shwText', 'Liked the light.'); await p.click('#shwOther'); await settle(p);
  check('showings form: It\'s a different one saves it apart', [sent(t)[1][1].p_separate, await p.$$eval('#showingsCard .cal-row', e => e.length)], [true, 2]);
  await t.ctx.close();

  // both kinds on one day are one row; its written half can go
  t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-3))], showing_feedback: [
    { id: 'x1', event_key: 'typed:w1', property_id: 'p1', text: 'From the written half', by_initials: 'XX', by_user: 'other', created_at: iso(NOW - 864e5) }, { id: 'x2', event_key: 's-past', property_id: 'p1', text: 'From the calendar half', by_initials: 'XX', by_user: 'other', created_at: iso(NOW - 2 * 864e5) }] }) }); p = t.page;
  check('showings: a calendar and a written one that day are one row, with both halves\' feedback', [await p.$$eval('#showingsCard .cal-row', e => e.length), (await p.$$eval('#showingsCard .cal-fbt', e => e.map(x => x.textContent))).sort(), await card(p, '[data-shrm]'), await p.$('#showingsGone')],
    [1, ['From the calendar half', 'From the written half'], 'Remove what was written here', null]);
  await p.click('[data-shrm]'); await p.click('[data-shrm]'); await settle(p);
  check('showings: the row stays as the calendar\'s, and typed lines are never Removed from the calendar', [await p.$$eval('#showingsCard .cal-ttl', e => e.map(x => x.textContent)), await p.$('[data-shrm]'), await p.$('#showingsGone')], [['GK: Showing - past [Elliman - John]'], null, null]);
  await t.ctx.close();

  // who may do what
  t = await open(browser, Object.assign({ path: LISTING, rows: mineRows({ typed_showings: [typed('w1', etDay(-3)), typed('w2', etDay(-5), { by_user: 'u1', shown_by: null })] }) }, agentK)); p = t.page;
  check('showings: the listing\'s agent may add, and removes only what they wrote; a blank name reads Showing', [await p.$$eval('#shwAdd', e => e.length), await p.$$eval('[data-shrm]', e => e.map(x => x.dataset.shrm)), await p.$$eval('#showingsCard .cal-ttl', e => e.map(x => x.textContent))], [1, ['w2'], ['Pat Example, Example Realty', 'Showing']]);
  await t.ctx.close();
  // an agent only suggested in Asana: the same form and boxes while nobody is confirmed, never the owner's update (0093)
  for (const unit of [false, true]) for (const [what, core, stage, want] of [['nobody confirmed', { agentIds: [], suggestedAgentIds: ['katie-cook'] }, 'Live', [1, 1, 0]], ['somebody else confirmed', { agentIds: ['elyse-gutman'], suggestedAgentIds: ['katie-cook'] }, 'Live', [0, 0, 0]],
    ['suggested, and sold', { agentIds: [], suggestedAgentIds: ['katie-cook'] }, 'Sold', [0, 0, 0]], ['confirmed', { agentIds: ['katie-cook'] }, 'Live', [1, 1, unit ? 0 : 1]]]) {
    const R = E0({ calendar_events: [pastEv()] }), x = R.properties[0]; x.stage = stage; x.core = Object.assign({}, x.core, { suggestedAgentIds: [] }, core); R.calendar_events[0].agent_ids = []; if (unit) x.dev_project_id = 'd1';
    t = await open(browser, Object.assign({ path: LISTING, rows: R }, agentK)); await settle(t.page);
    check('showings, a ' + (unit ? 'unit' : 'listing') + ', an agent, ' + what + ': the form, the feedback box, the owner\'s update', [await t.page.$$eval('#shwAdd', e => e.length), await t.page.$$eval('#showingsCard [data-fbadd]', e => e.length), await t.page.$$eval('#shwUp', e => e.length)], want);
    check('showings, ' + what + ': no page errors', t.errors, []);
    await t.ctx.close();
  }
  for (const phone of [false, true]) {
    const R = E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-5))] }); Object.assign(R.properties[0].core, { agentIds: [], suggestedAgentIds: ['katie-cook'] }); R.calendar_events[0].agent_ids = [];
    t = await open(browser, Object.assign({ path: LISTING, phone, rows: R }, agentK)); p = t.page; await settle(p); await p.click('#shwAdd');
    check('showings, a suggested agent' + (phone ? ', 375 px' : '') + ': the form opens, with no sideways scroll', [await p.isVisible('#shwForm'), await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)], [true, true]);
    if (process.env.SHOTS) await p.$eval('#showingsCard', e => e.scrollIntoView()).then(() => p.waitForTimeout(800));
    if (process.env.SHOTS) await (await p.$('#showingsCard')).screenshot({ path: process.env.SHOTS + '/suggested-' + (phone ? 'phone' : 'wide') + '.png' });
    await t.ctx.close();
  }
  t = await open(browser, Object.assign({ path: LISTING, rows: mineRows({ typed_showings: [typed('w2', etDay(-5), { by_user: 'u1' })] }), rpcFail: { remove_showing: 'Someone else has added feedback to this showing.', add_showing: 'Not allowed.' } }, agentK)); p = t.page;
  await p.click('[data-shrm]'); await p.click('[data-shrm]'); await settle(p);
  check('showings: a refused Remove says why, and the row stays', [await card(p, '.shw-rmsay'), await card(p, '[data-shrm]')], ['Someone else has added feedback to this showing.', 'Remove']);
  await p.click('#shwAdd'); await p.fill('#shwText', 'Kept words'); await p.click('#shwSave'); await settle(p);
  check('showings form: a refused save says why and keeps the words', [await card(p, '#shwMsg'), await p.inputValue('#shwText'), await p.isEnabled('#shwSave')], ['Not allowed.', 'Kept words', true]);
  await p.fill('#showingsCard [data-fbtext]', 'On the row'); await p.click('#showingsCard [data-fbadd]'); await settle(p);
  check('showings form: feedback added on a row meanwhile keeps the half-written form', [await p.isVisible('#shwForm'), await p.inputValue('#shwText')], [true, 'Kept words']);
  await t.ctx.close();
  // the page draws itself again while a save is on its way: one save, and what comes of it is on the card that is there now
  for (const no of [false, true]) {
    t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()] }), rpcSlow: 1500, rpcFail: no ? { add_showing: 'Not allowed.', add_feedback: 'Not allowed.' } : {} }); p = t.page;
    await p.click('#shwAdd'); await p.fill('#shwText', 'Once only'); await p.click('#shwSave');
    await p.evaluate(() => GVC_JP.redraw()); await p.waitForSelector('#shwForm:not([hidden])');
    const mid = await p.evaluate(() => { const b = document.querySelector('#shwSave'), was = [b.disabled, document.querySelector('#shwText').value]; b.disabled = false; b.click(); return was; });
    await p.waitForTimeout(2200);
    check('showings form: drawn again mid-save (' + (no ? 'refused' : 'saved') + '): Save waits, one is sent, and the card on the page ends right', [mid, sent(t).length, await p.isVisible('#shwForm'), await card(p, '#shwMsg'), no ? [await p.inputValue('#shwText'), await p.isEnabled('#shwSave')] : await p.evaluate(() => document.activeElement.id)],
      [[true, 'Once only'], 1, no, no ? 'Not allowed.' : '', no ? ['Once only', true] : 'shwAdd']);
    const FB = '#showingsCard [data-ev="s-past"] ';
    await p.fill(FB + '[data-fbtext]', 'Said once'); await p.click(FB + '[data-fbadd]');
    await p.evaluate(() => GVC_JP.redraw()); await p.waitForSelector(FB + '[data-fbadd]', { state: 'attached' }); await p.$eval(FB + '[data-fbadd]', b => b.click());
    await p.waitForTimeout(2200);
    check('showings: feedback, drawn again mid-save (' + (no ? 'refused' : 'saved') + '): sent once; refused, the words and the reason are there', [sent(t).slice(1).map(x => x[0]), await p.inputValue(FB + '[data-fbtext]'), !!(await card(p, FB + '.cal-msg')), t.errors], [['add_feedback'], no ? 'Said once' : '', no, []]);
    await t.ctx.close();
  }
  // the keyboard stays in the card, which comes a moment after the rest of the page
  t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-5), { by_user: 'u1' })] }) }); p = t.page;
  const at = () => p.evaluate(() => { const a = document.activeElement; return a.id || a.getAttribute('data-fbadd') || a.tagName; });
  // the calendar read made slow, so an answer or another redraw comes before the card does
  let slow = 0; await p.route('**/rest/v1/calendar_events*', async r => { if (slow) await new Promise(res => setTimeout(res, slow)); return r.fallback(); });
  slow = 500; await p.focus('#shwAdd'); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(250); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(1200); slow = 0;
  check('showings: two redraws before the card is read leave the keyboard in it too', await at(), 'shwAdd');
  const kb = [await at()];
  await p.fill('#showingsCard [data-ev="s-past"] [data-fbtext]', 'Liked it'); await p.click('#showingsCard [data-ev="s-past"] [data-fbadd]'); await settle(p); kb.push(await at());
  await p.click('[data-shrm]'); await p.click('[data-shrm]'); await settle(p); kb.push(await at());
  check('showings: the keyboard stays where it was after a redraw, on the row after its feedback, on Add a showing after a Remove', kb, ['shwAdd', 's-past', 'shwAdd']);
  await t.ctx.close();
  for (const no of [true, false]) {
    t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()] }), rpcSlow: 300, rpcFail: no ? { add_feedback: 'Not allowed.' } : {} }); p = t.page;
    await p.route('**/rest/v1/calendar_events*', async r => { await new Promise(res => setTimeout(res, 1000)); return r.fallback(); });
    const FB = '#showingsCard [data-ev="s-past"] ';
    await p.fill(FB + '[data-fbtext]', 'Said once'); await p.click(FB + '[data-fbadd]');
    if (no) { await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(1600); check('showings: feedback refused before the redrawn card is there: the words and the reason are on it', [await p.inputValue(FB + '[data-fbtext]'), !!(await card(p, FB + '.cal-msg'))], ['Said once', true]);
      await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-3)); await p.dispatchEvent('#shwDay', 'change'); await p.fill('#shwText', 'Another way'); await p.click('#shwJoin'); await p.waitForTimeout(600);
      check('showings: sent another way, the row no longer says why the first try was turned down', [sent(t).length, await card(p, FB + '.cal-msg')], [2, '']); }
    else { await p.waitForTimeout(700); await p.evaluate(s => { const b = document.querySelector(s + '[data-fbadd]'); document.querySelector(s + '[data-fbtext]').value = 'Said once'; b.disabled = false; b.click(); }, FB); await p.waitForTimeout(1500); check('showings: feedback saved and the card not yet read again: another press sends nothing', sent(t).length, 1); }
    await t.ctx.close();
  }
  for (const [name, o] of [['marketing', { members: [{ name: 'Sydney', initials: 'S', role: 'marketing' }] }], ['an agent not on it', { members: [{ name: 'Elyse', initials: 'EG', role: 'team' }], rosterId: 'elyse-gutman' }],
      ['View as an ops manager', { init: () => sessionStorage.setItem('gvc.viewas', 'ops-nyc') }], ['View as the listing\'s agent', { init: () => sessionStorage.setItem('gvc.viewas', 'agent-nyc') }]]) {
    t = await open(browser, Object.assign({ path: LISTING, rows: mineRows({ calendar_events: SH().calendar_events, showing_feedback: SH().showing_feedback, typed_showings: [typed('w1', etDay(-6))] }) }, o));
    check('showings: ' + name + ' reads the card and is offered nothing to add or remove', [await t.page.$$eval('#showingsCard .cal-row', e => e.length), await t.page.$$eval('#shwAdd, #showingsCard [data-fbadd], #showingsCard [data-rm], [data-shrm]', e => e.length)], [4, 0]);
    await t.ctx.close();
  }
  for (const as of ['ops-nyc', 'agent-nyc']) {
    t = await open(browser, { path: LISTING, rows: mineRows({ typed_showings: [] }), init: `sessionStorage.setItem('gvc.viewas', '${as}')` });
    check('showings: none yet, viewed as ' + as + ': the empty card they would see, its button greyed', [await t.page.$$eval('#showingsCard .shw-new', e => e.map(x => x.textContent.trim())), await t.page.$$eval('#showingsCard .shw-new button', e => e.map(x => x.disabled)), /No showings recorded yet/.test(await card(t.page, '#showingsCard')), await t.page.$('#shwAdd')], [['Add a showing Preview only'], [true], true, null]);
    await t.ctx.close();
  }
  t = await open(browser, { path: LISTING, rows: mineRows({ typed_showings: [] }), members: [{ name: 'Sydney', initials: 'S', role: 'marketing' }] });
  check('showings: none yet, for someone who could not add one: no card', await t.page.$('#showingsCard'), null);
  await t.ctx.close();
  { const R = E0(); R.properties[0].stage = 'Archived'; t = await open(browser, { path: LISTING, rows: R });
    check('showings: an archived listing takes no new one', await t.page.$('#shwAdd'), null); await t.ctx.close(); }
  { const R = E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-4))] }); R.properties[0].dev_project_id = 'd1'; t = await open(browser, { path: LISTING, rows: R });
    check('showings: a development\'s unit takes them like any listing, written ones and marks too, without the update for the owner', [await t.page.$$eval('#showingsCard .cal-row', e => e.length), await t.page.$$eval('#shwAdd', e => e.length), await t.page.$$eval('.shw-wait', e => e.length), await t.page.$('#shwUp')], [2, 1, 2, null]); await t.ctx.close(); }
  { const R = E0(); R.properties[0].dev_project_id = 'd1'; t = await open(browser, { path: LISTING, rows: R });
    check('showings: a unit with nothing yet has the card, to add the first', [await t.page.$$eval('#shwAdd', e => e.length), /No showings recorded yet/.test(await card(t.page, '#showingsCard'))], [1, true]); await t.ctx.close(); }
  { const R = E0(); R.properties[0].dev_project_id = 'd1'; R.dev_projects[0].house_listing_id = 'p1'; t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', rows: R });
    check('showings: a one-house development\'s listing is no unit: it takes showings', await t.page.$$eval('#shwAdd', e => e.length), 1); await t.ctx.close(); }

  // reads that fail are said, never drawn as nothing
  t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-5))] }), refuseTables: ['showing_feedback'] });
  check('showings: feedback unread: it says so, and nothing is called waiting or empty', [await card(t.page, '#showingsNoFb'), await t.page.$$eval('#showingsWait, .shw-wait, .cal-none, #shwUp', e => e.length), await t.page.$$eval('#showingsCard .cal-row', e => e.length)], ['Couldn\'t load the feedback right now. Reload the page.', 0, 2]);
  await t.ctx.close();
  const typedLine = [{ id: 'x1', event_key: 'typed:w1', property_id: 'p1', text: 'A written line', by_initials: 'XX', by_user: 'other', created_at: iso(NOW - 864e5) }];
  t = await open(browser, { path: LISTING, rows: E0({ showing_feedback: typedLine }), refuseTables: ['typed_showings'] });
  check('showings: written ones unread and no calendar: it says so, never "none"', [await card(t.page, '#showingsLost'), await t.page.$$eval('#showingsNone, #shwAdd, #showingsGone', e => e.length)], ['Couldn\'t load the showings right now. Reload the page.', 0]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()], showing_feedback: typedLine }), refuseTables: ['typed_showings'] });
  check('showings: written ones unread with a calendar: the calendar alone, no count, no add, no mark', [await t.page.$$eval('#showingsCard .cal-row', e => e.length), await t.page.$$eval('#showingsN, #showingsLost, #shwAdd, #showingsWait, .shw-wait, #showingsGone', e => e.length)], [1, 0]);
  check('showings: written ones unread with a calendar: it says which ones are missing', await card(t.page, '#showingsPart'), 'Couldn\'t load the showings the team wrote down. Reload the page.');
  await t.ctx.close();

  // a save that can't be read back is said where it can be seen, and a hurried hand writes or removes nothing twice
  for (const table of ['typed_showings', 'calendar_events']) {
    const refuse = [];
    t = await open(browser, { path: LISTING, rows: E0({ calendar_events: [pastEv()] }), refuseTables: refuse }); p = t.page;
    await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-9)); await p.fill('#shwBy', 'Sam'); refuse.push(table);
    await p.click('#shwSave'); await settle(p);
    check('showings form: saved, then ' + table + ' can\'t be read: it says so in view', [await p.isVisible('#shwNote'), await card(p, '#shwNote'), sent(t).length], [true, 'Saved. Reload the page to see it.', 1]);
    await t.ctx.close();
  }
  t = await open(browser, { path: LISTING, rows: E0(), rpcSlow: 700 }); p = t.page;
  await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-3)); await p.fill('#shwBy', 'Sam'); await p.dblclick('#shwSave');
  check('showings form: the buttons rest while it saves', await p.$$eval('#shwSave, #shwCancel', e => e.map(b => b.disabled)), [true, true]);
  await p.waitForTimeout(900); await settle(p);
  check('showings form: two quick presses make one showing', sent(t).length, 1);
  await p.dblclick('[data-shrm]'); await p.waitForTimeout(200);
  check('showings: a double-click on Remove only asks', [await card(p, '[data-shrm]'), sent(t).length], ['Confirm?', 1]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: E0(), refuseTables: ['typed_showings'] });
  check('showings: unread, so no count beside the heading', await t.page.$('#showingsN'), null);
  await t.ctx.close();

  // the owner update: for whoever may add feedback here, and nobody else
  t = await open(browser, { path: LISTING, members: [{ name: 'Some One', initials: 'SO', role: 'marketing' }], rows: E0({ typed_showings: [typed('w1', etDay(-1))] }) });
  check('owner update: a person who can\'t add feedback sees the showing and no button', [await t.page.$$eval('#showingsCard .cal-row', e => e.length), await t.page.$('#shwUp')], [1, null]);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: E0({ typed_showings: [typed('w1', etDay(-1))], showing_feedback: typedLine }) }); p = t.page;
  await p.click('#shwUp');
  check('owner update: the words open in a box to edit, with the reminder and Copy', [await p.inputValue('#shwUpText'), /Read it before you send it\. It goes from your own email\./.test(await card(p, '#shwUpBox')), await card(p, '#shwUpCopy')], ['Here is this week\'s update on 100 Example St 4A.\n\nShowings: 1\n\nWhat we heard:\n- A written line', true, 'Copy']);
  await t.ctx.close();
  t = await open(browser, { path: LISTING, rows: E0() }); await t.page.click('#shwUp');
  check('owner update: nothing recorded: the note and no Copy', [await card(t.page, '#shwUpBox'), await t.page.$('#shwUpCopy')], ['No showings are recorded for this week, so there is nothing to copy.', null]);
  await t.ctx.close();
  for (const phone of [false, true]) {
    t = await open(browser, { path: LISTING, phone, rows: E0({ calendar_events: [pastEv()], typed_showings: [typed('w1', etDay(-5))] }) }); p = t.page;
    await p.click('#shwAdd'); await p.fill('#shwDay', etDay(-3)); await p.dispatchEvent('#shwDay', 'change');
    check('showings form' + (phone ? ', 375 px' : '') + ': no sideways scroll with the form open', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    if (process.env.SHOTS) await (await p.$('#showingsCard')).screenshot({ path: process.env.SHOTS + '/showings-' + (phone ? 'phone' : 'wide') + '.png' });
    await t.ctx.close();
  }
  const boxesFor = async (members, rosterId, core) => {
    const R = SH(); Object.assign(R.properties[0].core, core);
    const x = await open(browser, { path: LISTING, rows: R, members, rosterId });
    const r = await x.page.$$eval('#showingsCard .cal-row', rows => rows.filter(row => row.querySelector('[data-fbadd]')).map(row => row.querySelector('.cal-ttl').textContent));
    await x.ctx.close();
    return r;
  };
  check('showings: ops gets the box on all; the shared sign-in and marketing on none', [(await boxesFor([{ name: 'Ayuen', initials: 'AG', role: 'ops' }], null)).length, await boxesFor([{ name: 'Team (shared)', initials: 'GVC', role: 'shared' }], null),
    await boxesFor([{ name: 'Sydney', initials: 'S', role: 'marketing' }], null)], [2, [], []]);
  check('showings: an agent gets it on their own dates alone where somebody else is confirmed', await boxesFor([{ name: 'Katie Cook', initials: 'KC', role: 'team' }], 'katie-cook', { suggestedAgentIds: ['katie-cook'], agentIds: ['elyse-gutman'] }),
    ['KC - Showing - next']);
  check('showings: and on all of them while Asana suggests them and nobody is confirmed (0093)', await boxesFor([{ name: 'Katie Cook', initials: 'KC', role: 'team' }], 'katie-cook', { suggestedAgentIds: ['katie-cook'], agentIds: [] }),
    ['KC - Showing - next', 'GK: Showing - past [Elliman - John]']);
  check('showings: an agent on none of them gets none', await boxesFor([{ name: 'Elyse', initials: 'EG', role: 'team' }], 'elyse-gutman'), []);
  t = await open(browser, { path: LISTING, rows: SH(), phone: true });
  check('showings, 375 px: no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth <= 376), true);
  await t.ctx.close();
  }
  /* ---------- the StreetEasy link (stage 11, 0030): New York City listings only ---------- */
  if (part(20)) {
  {
    const SE1 = 'https://streeteasy.com/building/100-example-street-new_york/4a';
    const RS = () => { const x = rowsFor(); x.streeteasy = [{ property_id: 'p1', url: SE1, set_by: 'Ayuen', set_at: '2026-12-11T10:00:00Z' }]; return x; };
    const seBtns = p => p.$$eval('#seLink, #seEdit', e => e.map(b => b.id + ':' + b.textContent.trim()));
    // with a link: every member sees the listing button; owner and ops may edit; marketing, team and the shared sign-in only read
    for (const [role, edits] of [['owner', true], ['ops', true], ['admin', true], ['marketing', false], ['team', false], ['shared', false]]) {
      t = await open(browser, { rows: RS(), path: LISTING, members: [{ name: 'Some One', initials: 'SO', role }] });
      check('StreetEasy: ' + role + ' sees the link' + (edits ? ' and may edit it' : ' only'), await seBtns(t.page),
        ['seLink:StreetEasy'].concat(edits ? ['seEdit:Edit StreetEasy link'] : []));
      if (role === 'owner') check('StreetEasy: the link opens StreetEasy in a new tab', await t.page.$eval('#seLink', a => [a.href, a.target, a.rel]), [SE1, '_blank', 'noopener']);
      await t.ctx.close();
    }
    // no link yet: an editor is offered "Link StreetEasy"; Save refuses anything not on streeteasy.com, then upserts the row
    t = await open(browser, { path: LISTING, members: [{ name: 'Ayuen', initials: 'AY', role: 'ops' }] });
    check('StreetEasy: no link yet offers Link StreetEasy', await seBtns(t.page), ['seEdit:Link StreetEasy']);
    await openMore(t.page);
    await t.page.click('#seEdit');
    check('StreetEasy: the field opens', await t.page.isVisible('#seUrl'), true);
    check('StreetEasy: the button hides while the field is open', await t.page.isVisible('#seEdit'), false);
    await t.page.click('#seCancel');
    check('StreetEasy: Cancel closes the field and brings the button back', [await t.page.isVisible('#seUrl'), await t.page.$eval('#seEdit', b => b.hidden)], [false, false]);
    await openMore(t.page);
    await t.page.click('#seEdit');
    await t.page.fill('#seUrl', 'https://example.com/listing/1');
    await t.page.click('#seSave'); await settle(t.page);
    check('StreetEasy: a non-StreetEasy address is refused, nothing written', [(await text(t.page, '#actMsg')).startsWith('Paste the listing\'s StreetEasy address'), t.writes.filter(w => /streeteasy/.test(w)).length], [true, 0]);
    await t.page.fill('#seUrl', SE1);
    await t.page.click('#seSave'); await settle(t.page);
    const w1 = t.writes.filter(w => /^POST streeteasy /.test(w)).map(w => JSON.parse(w.slice('POST streeteasy '.length)));
    check('StreetEasy: Save writes the link, who and when', w1.map(b => [b.property_id, b.url, b.set_by, typeof b.set_at === 'string']), [['p1', SE1, 'Ayuen', true]]);
    check('StreetEasy: no page errors', t.errors, []);
    await t.ctx.close();
    // Remove asks first, then deletes the row
    t = await open(browser, { rows: RS(), path: LISTING });
    await openMore(t.page);
    await t.page.click('#seEdit');
    check('StreetEasy: the field holds the saved link', await t.page.inputValue('#seUrl'), SE1);
    await t.page.click('#seRemove');
    check('StreetEasy: Remove asks first', [await text(t.page, '#seRemove'), t.writes.filter(w => /streeteasy/.test(w)).length], ['Confirm?', 0]);
    await t.page.click('#seRemove'); await settle(t.page);
    check('StreetEasy: the second click removes it', t.writes.filter(w => /^DELETE streeteasy/.test(w)).length, 1);
    check('StreetEasy: once removed, its box is shut and doesn\'t hold the old link', [await t.page.isVisible('#seForm'), await t.page.inputValue('#seUrl')], [false, '']);
    await t.ctx.close();
    // a refusal reads as the one plain sentence
    t = await open(browser, { rows: RS(), path: LISTING, streeteasyRefused: true });
    await openMore(t.page);
    await t.page.click('#seEdit'); await t.page.fill('#seUrl', SE1 + '-b'); await t.page.click('#seSave'); await settle(t.page);
    check('StreetEasy: a refused save says so plainly', await text(t.page, '#actMsg'), 'Only the owner, admins and ops managers can change this.');
    await t.ctx.close();
    // a failed read shows no StreetEasy button at all, even to the owner, and the page still works
    t = await open(browser, { rows: RS(), path: LISTING, streeteasyFail: true });
    check('StreetEasy: a failed read shows no button, the page loads', [await seBtns(t.page), !!(await t.page.$('#factsHost')), t.errors], [[], true, []]);
    await t.ctx.close();
    // NJ and FL listings, pitches, developments and a development's one house show neither
    const notHere = [['NJ listing', '/workspace/job/?listing=5-shore-rd', null], ['pitch', '/workspace/job/?pitch=90-pitch-st-11b', null], ['development', '/workspace/job/?dev=619-example-ave', null]];
    const R1H = RS(); R1H.dev_projects[0].house_listing_id = 'p1'; R1H.properties[0].dev_project_id = 'd1';
    notHere.push(['one-house development', '/workspace/job/?dev=619-example-ave', R1H]);
    for (const [what, path, rows] of notHere) {
      t = await open(browser, Object.assign({ path }, rows ? { rows } : { rows: RS() }));
      check('StreetEasy: none on ' + what, await seBtns(t.page), []);
      await t.ctx.close();
    }
  }
  }


  /* ---------- Make its folder (stage 9, Task 4): owner, admins and ops, a deal with no folder, the request followed ---------- */
  if (part(21)) {
  {
    const FOLD = '/workspace/job/?listing=30-first-ave-2c';
    const fcard = p => text(p, '#folderMake');
    const fbtn = p => p.$('#fmkGo');
    const STARTERS = ', with Photos, Photos/1 Raw and Floorplan inside.';
    // the role gate
    for (const [role, may] of [['owner', true], ['ops', true], ['admin', true], ['marketing', false], ['team', false], ['shared', false]]) {
      t = await open(browser, { path: FOLD, members: [{ name: 'Some One', initials: 'SO', role }] });
      check('folder: ' + role + (may ? ' sees Make its folder' : ' does not'), !!(await fbtn(t.page)), may);
      await t.ctx.close();
    }
    // the owner's View as: drawn as that person sees it, never sent, even by a click the page did not draw
    t = await open(browser, { path: FOLD, init: () => sessionStorage.setItem('gvc.viewas', 'ops-nyc') });
    await t.page.evaluate(() => { const g = document.getElementById('fmkGo'); g.disabled = false; g.click(); }); await settle(t.page);
    check('folder: under View as Make its folder says Preview only and asks for nothing', [/Preview only/.test(await fcard(t.page)), t.writes.filter(w => /folder_requests/.test(w))], [true, []]);
    await t.ctx.close();
    // the wanted path first, and a Live or Prep deal is not asked Sale or Rental
    t = await open(browser, { path: FOLD });
    p = t.page;
    check('folder: the path the rule wants, with the starter folders', await text(p, '#fmkPath'), 'This makes GVC - New York/Building Information/30 First Ave/2C' + STARTERS);
    check('folder: a Prep deal is not asked Sale or Rental; the button is on', [await p.$('#fmkType'), await p.$eval('#fmkGo', b => [b.disabled, b.textContent.trim()])], [null, [false, 'Make its folder']]);
    check('folder: no page errors', t.errors, []);
    await t.ctx.close();
    // Matt's computer is off: shut, with the reason beside it, and a press the page didn't draw asks for nothing (it would be made days later)
    { const ago = m => [{ kind: 'start-listing', checked_at: new Date(Date.now() - m * 6e4).toISOString(), ok: true, detail: 'on:NYC' }], gone = async (m, press) => { const R = rowsFor(); R.sync_state = ago(m); t = await open(browser, { path: FOLD, rows: R }); await settle(t.page);
        const shut = await t.page.$eval('#fmkGo', b => b.disabled);   // as drawn: the press below opens it by hand
        if (press) await t.page.evaluate(() => { const g = document.getElementById('fmkGo'); g.disabled = false; g.click(); }); await settle(t.page);
        const r = [[shut, await t.page.$eval('#fmkGo', b => b.getAttribute('aria-describedby'))], await t.page.$eval('#fmkAway', e => e.textContent).catch(() => null), t.writes.filter(w => /folder_requests/.test(w)).length, t.errors]; await t.ctx.close(); return r; };
      check('folder: with the computer quiet for 20 minutes the button is shut and says why', await gone(20, true), [[true, 'fmkAway'], 'Matt\'s computer hasn\'t checked in, so a folder can\'t be made right now. Reload this page in a few minutes.', 0, []]);
      check('folder: heard from five minutes ago, it is open', await gone(5), [[false, null], null, 0, []]); }
    // the building's own folder, spelled another way: the path shown is the one the desktop uses
    { const R = rowsFor(), home = R.properties.find(x => x.slug === '30-first-ave-2c'); R.properties.push(Object.assign({}, home, { id: 'nb', slug: 'nb', label: '30 1st Ave - 9Z', drive_folder: 'GVC - New York/Building Information/30 1st Ave/9Z', folder_state: 'linked', core: Object.assign({}, home.core, { address: '30 1st Ave', unit: '9Z' }) }));
      t = await open(browser, { path: FOLD, rows: R }); await t.page.waitForFunction(() => /1st Ave/.test(document.getElementById('fmkPath').textContent), null, { timeout: 4000 }).catch(() => {});
      check('folder: in a building we already have, the path is in that building\'s own folder', [await text(t.page, '#fmkPath'), t.errors], ['This makes GVC - New York/Building Information/30 1st Ave/2C' + STARTERS, []]); await t.ctx.close(); }
    // a deal with no market never shows Make its folder (the insert would be refused with a raw database error)
    const noMk = rowsFor(); noMk.properties.find(x => x.slug === '30-first-ave-2c').market = null;
    t = await open(browser, { path: FOLD, rows: noMk });
    p = t.page;
    await p.waitForTimeout(400);
    check('folder: a deal with no market is not offered Make its folder', [await fbtn(p), await p.$('#folderMake .fmk-form')], [null, null]);
    await t.ctx.close();
    t = await open(browser, { path: FOLD });
    p = t.page;
    // asking: the row, waiting, then working, then made (the page reads the deal again and shows the folder)
    await p.click('#fmkGo');
    await p.waitForSelector('[data-fstate="waiting"]');
    check('folder: the request is the row the shared helper builds, with the deal\'s id', t.writes.filter(w => /^POST folder_requests/.test(w)).map(w => JSON.parse(w.slice('POST folder_requests '.length))),
      [{ market: 'NYC', type: 'resale', address: '30 First Ave', unit: '2C', town: null, property_id: 'p4' }]);
    check('folder: waiting reads in plain words and the form is gone', [await text(p, '[data-fstate]'), await fbtn(p)], ['Waiting to be made', null]);
    t.T.folder_requests[0].status = 'working';
    await p.waitForSelector('[data-fstate="working"]');
    check('folder: working follows the request', await text(p, '[data-fstate]'), 'Making the folder');
    Object.assign(t.T.folder_requests[0], { status: 'done', message: 'Made it.', finished_at: new Date().toISOString(), result: { path: 'GVC - New York/Building Information/30 First Ave/2C', url: 'https://drive.google.com/drive/folders/NEW4' } });
    Object.assign(t.T.properties.find(x => x.id === 'p4'), { drive_folder: 'GVC - New York/Building Information/30 First Ave/2C', folder_state: 'linked' });
    await p.waitForSelector('#folderCard [data-copy-folder]');
    await p.waitForTimeout(300);
    check('folder: made, the page shows the folder: Open folder is on, Copy Drive link is on the card', [await p.$eval('#open', b => b.disabled), await p.$$eval('#folderCard [data-copy-folder]', e => e.map(x => x.textContent.trim()))], [false, ['Copy Drive link']]);
    check('folder: made, its note stays on the card, and nothing is said of Asana\'s own step; the link is there so no "isn\'t ready"', await p.$$eval('#folderMake [data-fnote]', e => e.map(x => x.textContent)),
      ['Made it.']);
    check('folder: Make its folder is gone once the folder is linked', await fbtn(p), null);
    await t.ctx.close();

    // a failure: its message, the form back for another try
    t = await open(browser, { path: FOLD });
    p = t.page;
    await p.click('#fmkGo'); await p.waitForSelector('[data-fstate="waiting"]');
    Object.assign(t.T.folder_requests[0], { status: 'failed', message: 'There\'s already a folder here: GVC - New York/Building Information/30 First Ave/2C. Nothing was made.' });
    await p.waitForSelector('[data-fstate="failed"]');
    check('folder: not made shows why and offers Make its folder again', [await text(p, '[data-fstate]'), await text(p, '#folderMake [data-fnote]'), !!(await fbtn(p))],
      ['Not made', 'There\'s already a folder here: GVC - New York/Building Information/30 First Ave/2C. Nothing was made.', true]);
    await t.ctx.close();

    // already asked (another person, or another tab): shown, never a second row; and the 409 path
    t = await open(browser, { path: FOLD, rows: Object.assign(rowsFor(), { folder_requests: [{ id: 'fq0', property_id: 'p4', status: 'working', asked_at: iso(NOW - 6e4), message: null, result: {} }] }), noSettle: true });
    await t.page.waitForSelector('[data-fstate]');
    check('folder: a request already open is shown on load, no form', [await text(t.page, '[data-fstate]'), await fbtn(t.page)], ['Making the folder', null]);
    await t.ctx.close();
    t = await open(browser, { path: FOLD });
    p = t.page;
    t.T.folder_requests = [{ id: 'fq0', property_id: 'p4', status: 'waiting', asked_at: iso(NOW), message: null, result: {} }];   // asked from another tab after this page loaded
    await p.click('#fmkGo'); await p.waitForSelector('[data-fstate="waiting"]');
    check('folder: a 409 shows the open request and says it was already asked', [await text(p, '[data-fstate]'), await p.$eval('#folderMake .fnote', e => [e.textContent, e.getAttribute('role')]), await p.$('#folderMake .fmsg'), t.T.folder_requests.length], ['Waiting to be made', ['This folder was already asked for. Here is where it stands.', 'status'], null, 1]);
    await t.ctx.close();

    // a finished request on a linked deal: the Drive link isn't ready yet; three days on, only the folder
    const withReq = (finished, result) => Object.assign(rowsFor(), { folder_requests: [{ id: 'fq5', property_id: 'p1', status: 'done', asked_at: iso(finished - 6e4), finished_at: iso(finished), message: null, result }] });
    t = await open(browser, { path: LISTING, rows: withReq(NOW - 3600e3, { path: 'x', url: null }) });
    check('folder: made with no link yet says so', await t.page.$$eval('#folderMake [data-fnote]', e => e.map(x => x.textContent)), ['The Drive link isn\'t ready yet.']);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: withReq(NOW - 10 * 864e5, { path: 'x', url: null }) });
    check('folder: a request finished ten days ago leaves no notes', await t.page.$('#folderMake [data-fnote], #folderMake [data-fstate]'), null);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: withReq(NOW - 3600e3, { path: 'x', url: null }), members: [{ name: 'Katie', initials: 'KC', role: 'team' }] });
    check('folder: a teammate who cannot make folders sees none of it', await t.page.$('#folderMake'), null);
    await t.ctx.close();

    // Pitch stage: always asks Sale or Rental, preselected from the deal's kind; Live never asks
    const pitchRows = kind => { const R = rowsFor(); Object.assign(R.properties.find(x => x.id === 'p4'), { stage: 'Pitch', kind }); return R; };
    t = await open(browser, { path: FOLD, rows: pitchRows('sale') });
    p = t.page;
    check('folder: a Pitch-stage sale asks Sale or Rental, Sale chosen', [await p.$$eval('#fmkType button', b => b.map(x => x.textContent + ':' + x.getAttribute('aria-pressed')))], [['Sale:true', 'Rental:false']]);
    await p.click('[data-ftype="rental"]');
    check('folder: choosing Rental moves the choice and keeps the building path', [await pressed(p, '[data-ftype="rental"]'), await text(p, '#fmkPath')], ['true', 'This makes GVC - New York/Building Information/30 First Ave/2C' + STARTERS]);
    await p.click('#fmkGo'); await p.waitForSelector('[data-fstate="waiting"]');
    check('folder: the request carries the type the person chose', t.writes.filter(w => /^POST folder_requests/.test(w)).map(w => JSON.parse(w.slice('POST folder_requests '.length)).type), ['rental']);
    await t.ctx.close();
    t = await open(browser, { path: FOLD, rows: pitchRows('rental') });
    check('folder: a Pitch-stage rental has Rental chosen', await t.page.$$eval('#fmkType button', b => b.map(x => x.textContent + ':' + x.getAttribute('aria-pressed'))), ['Sale:false', 'Rental:true']);
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/job/?listing=40-sample-blvd-3a' });
    check('folder: a Live deal does not ask', [await t.page.$('#fmkType'), !!(await fbtn(t.page))], [null, true]);
    await t.ctx.close();

    // NJ: a sale needs a town (from Asana's City/Hood when it is there); a rental does not
    t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd' });
    p = t.page;
    check('folder: an NJ sale with no town asks for one and the button waits', [!!(await p.$('#fmkTown')), await p.$eval('#fmkGo', b => b.disabled), await text(p, '#fmkPath')], [true, true, 'This market files a sale under its town: type the town.']);
    await p.fill('#fmkTown', 'Colts Neck');
    check('folder: with the town, the path and the button', [await text(p, '#fmkPath'), await p.$eval('#fmkGo', b => b.disabled)], ['This makes GVC - New Jersey/1. Residential Sales/1. Resale/Colts Neck/5 Shore Rd' + STARTERS, false]);
    await p.click('#fmkGo'); await p.waitForSelector('[data-fstate="waiting"]');
    check('folder: the NJ request carries the town', t.writes.filter(w => /^POST folder_requests/.test(w)).map(w => JSON.parse(w.slice('POST folder_requests '.length)).town), ['Colts Neck']);
    await t.ctx.close();
    const njRows = () => { const R = rowsFor(); Object.assign(R.properties.find(x => x.id === 'p7'), { asana: { fields: { '📍 City/Hood': 'Red Bank' } } }); return R; };
    t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd', rows: njRows() });
    check('folder: the town is filled from Asana\'s City/Hood', [await t.page.inputValue('#fmkTown'), await text(t.page, '#fmkPath')], ['Red Bank', 'This makes GVC - New Jersey/1. Residential Sales/1. Resale/Red Bank/5 Shore Rd' + STARTERS]);
    await t.ctx.close();
    const njRent = () => { const R = rowsFor(); Object.assign(R.properties.find(x => x.id === 'p7'), { kind: 'rental' }); return R; };
    t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd', rows: njRent() });
    check('folder: an NJ rental needs no town', [await t.page.$('#fmkTown'), await text(t.page, '#fmkPath')], [null, 'This makes GVC - New Jersey/Rentals/5 Shore Rd' + STARTERS]);
    await t.ctx.close();

    // never: a linked deal, a pitch, a development, a development's one house
    t = await open(browser, { path: LISTING });
    check('folder: a deal with its folder linked has no button', await fbtn(t.page), null);
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b' });
    check('folder: a pitch has no button', await fbtn(t.page), null);
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/job/?dev=619-example-ave' });
    check('folder: a development has no folder card', await t.page.$('#folderCard'), null);
    await t.ctx.close();
    const houseRows = () => { const R = rowsFor(); R.dev_projects[0].house_listing_id = 'p4'; Object.assign(R.properties.find(x => x.id === 'p4'), { dev_project_id: 'd1' }); return R; };
    t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', rows: houseRows() });
    check('folder: a development\'s one house has no button', [!!(await t.page.$('#folderCard')), await fbtn(t.page)], [true, null]);
    await t.ctx.close();
    t = await open(browser, { path: FOLD, rows: (() => { const R = rowsFor(); Object.assign(R.properties.find(x => x.id === 'p4'), { dev_project_id: 'd1' }); return R; })() });
    check('folder: a house of a development opened by its own address has no button', await fbtn(t.page), null);
    await t.ctx.close();

    // 375 px
    t = await open(browser, { path: FOLD, rows: pitchRows('sale'), phone: true });
    p = t.page;
    check('folder 375 px: no sideways scroll and nothing wider than the screen', await p.evaluate(() => { const W = document.documentElement.clientWidth, out = [];
      document.querySelectorAll('body *').forEach(e => { if (e.closest('details.more:not([open])')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 0.5 || r.left < -0.5)) out.push(e.tagName + '.' + e.className); }); return [document.documentElement.scrollWidth <= 376, out]; }), [true, []]);
    check('folder 375 px: every control in the card is 44 px or more', await p.evaluate(() => [...document.querySelectorAll('#folderMake button, #folderMake input')].filter(e => e.getClientRects().length)
      .map(e => { const r = e.getBoundingClientRect(); return [r.width >= 43.5 && r.height >= 43.5, e.id || e.textContent.trim()]; }).filter(x => !x[0])), []);
    if (process.env.SHOTS) { await p.locator('#folderCard').scrollIntoViewIfNeeded(); await p.locator('#folderCard').screenshot({ path: process.env.SHOTS + '/job-folder-card-375.png' }); }
    await t.ctx.close();
    if (process.env.SHOTS) {
      t = await open(browser, { path: FOLD, rows: pitchRows('sale') });
      await t.page.setViewportSize({ width: 1280, height: 900 });
      await t.page.locator('#folderCard').screenshot({ path: process.env.SHOTS + '/job-folder-card.png' });
      await t.ctx.close();
    }
  }
  }

  /* ---------- stage 8: who sees what on the job page ---------- */
  if (part(22)) {
  {
    const WS = () => {
      const R = rowsFor();
      R.properties.push(
        // a unit of a development, sold: it opens for everyone, its sold figures shown (Matt, 2026-12-11: "B")
        { id: 'p9', slug: 'unit-9-619', label: '619 Example Ave Unit 9', kind: 'sale', market: 'NJ', stage: 'Sold', stage_source: 'Asana', version: 1, dev_project_id: 'd1',
          core: { address: '619 Example Ave', unit: '9', price: 1150000, closePrice: 1100000 }, folder_state: 'unlinked' },
        // a sold standalone listing: an agent's page for it is refused
        { id: 'p10', slug: 'sold-st-1a', label: '1 Sold St 1A', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', version: 1, core: { address: '1 Sold St', unit: '1A', closePrice: 900000 }, folder_state: 'unlinked' });
      R.properties.find(x => x.id === 'p1').place_id = 'pl1';
      R.places.push({ id: 'pl1', building_id: null, buildings: null });
      R.properties.push({ id: 'p11', slug: '100-example-st-4a-2019', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', version: 1, place_id: 'pl1',
        core: { address: '100 Example St', unit: '4A', closePrice: 1900000 }, milestones: { closedOn: { on: '2019-05-01' } }, created_at: '2019-01-01T00:00:00Z' });
      const d1 = R.dev_projects[0];
      d1.scan = { scannedAt: iso(NOW - 0.4 * 864e5), groups: [{ name: 'Renderings', count: 3, newest: iso(NOW - 3 * 864e5), url: 'https://drive.google.com/drive/folders/RND1', files: [] }] };
      R.changes.push({ id: 'c9', dev_project_id: 'd1', at: iso(NOW - 864e5), field: null, note: 'Permit hearing moved', asked_by: 'Matt', source: 'Matt' },
        { id: 'c10', dev_project_id: 'd1', at: iso(NOW - 2 * 864e5), field: 'milestones', old_value: null, new_value: { agreement: true }, source: 'Matt' });
      return R;
    };
    const M = role => [{ name: 'Some One', initials: 'SO', role }];
    const CARDS = ['#asanaCard', '#folderCard', '#docCard', '#postsCount', '#dealsCard', '#open', '#asanaLink'];
    const ALWAYS = ['#factsCard', '#stagesCard .bars', '#agentsCard', '#kitCard', '#fpCard', '#photosCard', '#logCard'];
    const has = (page, sels) => page.evaluate(ss => ss.map(s => !!document.querySelector(s)), sels);
    // the listing page, by view: an agent and the shared sign-in get facts, stages, agents, marketing, showings, sellers and notes
    for (const [role, full] of [['owner', true], ['admin', true], ['marketing', true], ['ops', true], ['team', false], ['shared', false]]) {
      t = await open(browser, { path: LISTING, rows: WS(), members: M(role) });
      p = t.page;
      check('who sees ' + role + ': the Asana, folder, posts, doc and deals cards and the header\'s Open folder and Open in Asana are ' + (full ? 'drawn' : 'not drawn'), await has(p, CARDS), CARDS.map(() => full));
      check('who sees ' + role + ': facts, stages, agents, marketing, floorplans, photos and notes are drawn', await has(p, ALWAYS), ALWAYS.map(() => true));
      check('who sees ' + role + ': no per-job sync badge in the header (Matt\'s alone, on the lists)', await p.$$eval('.pj-sync', e => e.length), 0);
      check('who sees ' + role + ': the Watermark link is the owner\'s alone', await p.$$eval('#phWatermark', e => e.length), role === 'owner' ? 1 : 0);
      check('who sees ' + role + ': no "Ask Matt" on a tile, and an Edit link into a tool only for the owner', [(await text(p, '#kitCard')).includes('Ask Matt'), await p.$$eval('a[data-piece]', e => e.length > 0)], [false, role === 'owner']);
      check('who sees ' + role + ': the tour finds every step', [await p.evaluate(r => GVC_WALK.missing('job', { role: r }), role)], [[]]);
      check('who sees ' + role + ': no page errors', t.errors, []);
      const log = await p.$$eval('#changeLog li', e => e.map(x => x.textContent));
      if (full) check('who sees ' + role + ': the notes card lists the notes and the change history', [log.length > 1, await text(p, '#logCard h2')], [true, 'Notes and changes']);
      else check('who sees ' + role + ': the notes card lists the notes only, no history', [log.length, log[0] && log[0].includes('Katie says the price drops Friday'), await text(p, '#logCard h2')], [1, true, 'Notes']);
      check('who sees ' + role + ': the note box ' + (role === 'shared' ? 'is not drawn (read-only)' : 'is drawn'), await p.$$eval('#noteText, #noteAdd', e => e.length), role === 'shared' ? 0 : 2);
      await t.ctx.close();
    }
    // an agent and the shared sign-in: the pitch tile has no Open in Asana, the header has no Open in Asana or Open folder
    for (const role of ['team', 'shared']) {
      t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b', rows: WS(), members: M(role) });
      check('who sees ' + role + ': a pitch page has no Open in Asana and no Open folder', [await t.page.$$eval('a, button', e => e.filter(x => /Open in Asana|Open folder/.test(x.textContent)).length), t.errors], [0, []]);
      await t.ctx.close();
    }
    // the shared sign-in's showings carry no feedback box; an agent on the showing keeps theirs
    t = await open(browser, { path: LISTING, rows: Object.assign(WS(), { calendar_events: SH().calendar_events, showing_feedback: [] }), members: M('shared') });
    check('who sees shared: the showings card is there and no date has a feedback box', [await t.page.$$eval('#showingsCard .cal-row', e => e.length) > 0, await t.page.$$eval('#showingsCard [data-fbadd], #showingsCard [data-fbtext]', e => e.length)], [true, 0]);
    await t.ctx.close();
    // out of scope by link: one line, a link to the Overview, nothing drawn
    t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd', rows: WS(), members: M('team') });
    p = t.page;
    check('scope: a New York agent opening a New Jersey listing by link gets the one line and a link to the Overview', [await text(p, '#outOfScope'), await p.$eval('#outOfScope a', a => a.getAttribute('href')), await p.$$eval('#factsCard, #kitCard, #logCard', e => e.length), (await p.evaluate(() => document.body.innerText)).includes('5 Shore Rd'), t.errors],
      ['This listing isn\'t in your state. Ask Matt or an ops manager if you need something from it.Go to the Overview', '../', 0, false, []]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: WS(), members: [{ name: 'James', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] });
    check('scope: an ops manager on New Jersey and Florida is refused a New York listing', await text(t.page, '#outOfScope'), 'This listing isn\'t in your state. Ask Matt or an ops manager if you need something from it.Go to the Overview');
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/job/?listing=5-shore-rd', rows: WS(), members: [{ name: 'James', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }] });
    check('scope: ...and opens a New Jersey one in full', [await t.page.$$eval('#outOfScope', e => e.length), await t.page.$$eval('#factsCard', e => e.length)], [0, 1]);
    await t.ctx.close();
    // a sold standalone listing: an agent and the shared sign-in are refused; the full views open it
    for (const [role, ok] of [['team', false], ['shared', false], ['ops', true], ['admin', true]]) {
      t = await open(browser, { path: '/workspace/job/?listing=sold-st-1a', rows: WS(), members: M(role) });
      check('scope: ' + role + ' on a sold standalone listing ' + (ok ? 'opens it' : 'is refused'), [await t.page.$$eval('#outOfScope', e => e.length), await t.page.$$eval('#factsCard', e => e.length)], ok ? [0, 1] : [1, 0]);
      await t.ctx.close();
    }
    // a sold unit of a development opens for an agent (another state's too), with the sold figures
    for (const role of ['team', 'shared']) {
      t = await open(browser, { path: '/workspace/job/?listing=unit-9-619', rows: WS(), members: M(role) });
      check('scope: ' + role + ' on a sold unit of a development: the page opens as Sold with its price, the trimmed cards, no errors',
        [await t.page.$$eval('#outOfScope', e => e.length), (await text(t.page, '.hd h1')).includes('Sold') && (await text(t.page, '#price')) === '$1,100,000 asked $1,150,000', (await text(t.page, '#stagesCard h2')).startsWith('Sold'), await has(t.page, ['#asanaCard', '#folderCard', '#kitCard']), t.errors], [0, true, true, [false, false, true], []]);
      await t.ctx.close();
    }
    // a development's page: every unit (sold too), no Asana project link and no Drive-folder card for an agent or the shared sign-in; ops keep both
    for (const [role, full] of [['owner', true], ['admin', true], ['ops', true], ['team', false], ['shared', false]]) {
      t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', rows: WS(), members: M(role) });
      p = t.page;
      check('dev ' + role + ': the Drive folder card, the Asana link in the header and the posts card are ' + (full ? 'drawn' : 'not drawn'),
        [await has(p, ['#devFilesCard', '#postsCount']), !!(await p.$('.acts #asanaLink'))], [[full, full], full]);
      check('dev ' + role + ': the units (the sold one too), the schedule and the notes are drawn', [(await text(p, '#unitsCard')).includes('1,100,000'), await has(p, ['#schedCard', '#logCard', '#msCard'])], [true, [true, true, true]]);
      const dlog = await p.$$eval('#changeLog li', e => e.map(x => x.textContent));
      check('dev ' + role + ': the notes ' + (full ? 'and the history' : 'only, no history'), full ? dlog.length > 1 : [dlog.length, dlog[0].includes('Permit hearing moved')], full ? true : [1, true]);
      check('dev ' + role + ': the tour finds every step, no page errors', [await p.evaluate(r => GVC_WALK.missing('dev', { role: r }), role), t.errors], [[], []]);
      await t.ctx.close();
    }
  }
  }

  /* ---------- stage 11b: the header's More menu, an agent's folder link, the next-date tile, Stages and dates, what a reader sees ---------- */
  if (part(23)) {
  {
    const OWNER = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }, OPS = { name: 'Ayuen', initials: 'AY', role: 'ops' };
    const AGENT = { name: 'Katie Cook', initials: 'KC', role: 'team' }, SHARED = { name: 'Team (shared)', initials: 'GVC', role: 'shared' }, MKT = { name: 'Sydney', initials: 'S', role: 'marketing' };
    const SEURL = 'https://streeteasy.com/building/100-example-street-new_york/4a';
    const withSE = () => { const x = rowsFor(); x.streeteasy = [{ property_id: 'p1', url: SEURL, set_by: 'Ayuen', set_at: '2026-12-11T10:00:00Z' }]; return x; };
    const moreOf = pg => pg.$$eval('#moreMenu .more-pop button', b => b.map(x => x.id).filter(i => i !== 'agentsMore'));   // the agents have their own test below
    const rowLinks = pg => pg.$$eval('.acts .links button', b => b.map(x => [x.id, x.textContent.trim()]));
    const seen = (who, rows, path, extra) => open(browser, Object.assign({ path: path || LISTING, rows: rows || rowsFor(), members: [who] }, extra || {}));
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const withYear = d => { const [y, m, dd] = d.split('-'); return MONTHS[+m - 1] + ' ' + +dd + ', ' + y; };
    const noYear = d => withYear(d).replace(/, \d{4}$/, '');
    const nextOf = pg => pg.$eval('#nextTile', n => n.textContent).catch(() => null);

    /* --- 1. the More menu: who gets what, and that it is not drawn when empty --- */
    t = await seen(OWNER); p = t.page;
    check('More, owner: the made links and Archive sit in the menu, in this order', await moreOf(p), ['link', 'linkAsana', 'linkDe', 'seEdit', 'archive']);
    check('More, owner: the summary says More and the menu starts closed', [await text(p, '#moreMenu > summary'), await p.$eval('#moreMenu', m => m.open)], ['More', false]);
    check('More, owner: every link is made, so there is no row of red links', [await rowLinks(p), await p.$$eval('.acts .links', e => e.length)], [[], 0]);
    check('More, owner: the made links read Relink, and Open in Asana is there too', await p.$$eval('#moreMenu #link, #moreMenu #linkAsana, #moreMenu #linkDe, #moreMenu #asanaLink', b => b.map(x => [x.id, x.textContent.trim()])),
      [['asanaLink', 'Open in Asana'], ['link', 'Relink Google Drive'], ['linkAsana', 'Relink Asana'], ['linkDe', 'Relink Elliman']]);
    check('More, owner: with no StreetEasy link saved, "Link StreetEasy" is in the menu', [await text(p, '#seEdit'), await p.$eval('#seEdit', e => !!e.closest('#moreMenu'))], ['Link StreetEasy', true]);
    check('More, owner: Open folder stays in the row, not in the menu', [await p.$$eval('#moreMenu #open', e => e.length), await p.$$eval('.acts > #open', e => e.length)], [0, 1]);
    check('More, owner: no page errors', t.errors, []);
    await t.ctx.close();
    t = await seen(OWNER, withSE()); p = t.page;
    check('More, owner with a StreetEasy link saved: "Edit StreetEasy link" joins the menu, before Archive', [await moreOf(p), await text(p, '#seEdit')], [['link', 'linkAsana', 'linkDe', 'seEdit', 'archive'], 'Edit StreetEasy link']);
    check('More, owner: the StreetEasy listing link is in More, so the buttons stay on one row', await p.$eval('#seLink', a => !!a.closest('#moreMenu')), true);
    await openMore(p);
    await p.click('#seEdit');
    check('More, owner: opening the StreetEasy field closes the menu, and the form stays in the row', [await p.$eval('#moreMenu', m => m.open), await p.isVisible('#seForm'), await p.$eval('#seForm', e => !e.closest('#moreMenu'))], [false, true, true]);
    await t.ctx.close();
    t = await seen(OWNER, rowsFor(), '/workspace/job/?listing=20-sample-ave-7b'); p = t.page;   // 20 Sample Ave 7B: no folder, no Elliman link, an Asana task, hand-archived
    check('More, owner, links still to make: the first due is the one in the row', await rowLinks(p), [['link', 'Link Google Drive']]);
    check('More, owner: the other links and Restore are in the menu', [await moreOf(p), await text(p, '#linkDe'), await text(p, '#archive')], [['linkAsana', 'linkDe', 'seEdit', 'archive'], 'Link Elliman', 'Restore']);
    await t.ctx.close();
    for (const [who, me, say] of [['owner', OWNER, "Link the job's Drive folder to see its photos."], ['ops', OPS, 'No photos to show until its Drive folder is linked.'], ['an agent', AGENT, null]]) {
      const none = rowsFor(); none.properties.filter(x => x.slug === '20-sample-ave-7b')[0].photo_order = ['Photos/5 Finals/a.jpg'];   // picked before its folder was unlinked, so the row opens
      t = await seen(me, none, '/workspace/job/?listing=20-sample-ave-7b');
      check('photos with no folder, ' + who + ': told to link it only when they can', await t.page.$eval('#phBody', e => e.textContent.trim()).catch(() => null), say);
      await t.ctx.close();
    }
    t = await seen(OPS); p = t.page;
    check('More, ops (no StreetEasy link): Link StreetEasy alone, and no link button or Archive is anywhere', [await moreOf(p), await p.$$eval('#link, #linkAsana, #linkDe, #archive', e => e.length)], [['seEdit'], 0]);
    await t.ctx.close();
    t = await seen(OPS, withSE()); p = t.page;
    check('More, ops with a StreetEasy link saved: the menu holds only "Edit StreetEasy link"', [await moreOf(p), await text(p, '#seEdit')], [['seEdit'], 'Edit StreetEasy link']);
    await t.ctx.close();
    for (const [who, label] of [[AGENT, 'agent'], [SHARED, 'shared sign-in'], [MKT, 'marketing']]) {
      t = await seen(who, withSE()); p = t.page;
      check('More, ' + label + ': no edit button of any kind (even with a StreetEasy link saved); ' + (who === MKT ? 'StreetEasy and Open in Asana' : 'no menu is drawn for one link'), [await p.$$eval('#moreMenu .more-pop > *', e => e.map(x => x.id)), await p.$$eval('#link, #linkAsana, #linkDe, #archive, #seEdit, #agentsMore', e => e.length), t.errors], [who === MKT ? ['seLink', 'asanaLink'] : [], 0, []]);
      await t.ctx.close();
    }

    /* the agents: faces beside the name, a click (or More) opens who they are and the change, in place */
    t = await seen(OPS); p = t.page;
    await p.evaluate(() => GVC_JP.fold.set('agents', false));
    const agOpen = () => p.isVisible('#agentsCard');
    { // on a phone a name stays in one piece, and the arrow never sits on one
      const was = p.viewportSize(), one = [];
      for (const w of [390, 320]) { await p.setViewportSize({ width: w, height: 844 });
        one.push(await p.$eval('#agentsBtn', b => { const v = b.querySelector('.who-v').getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && [...b.querySelectorAll('.who-1 b, .who-1 small')].every(x => { const r = document.createRange(); r.selectNodeContents(x); const q = r.getBoundingClientRect(); return r.getClientRects().length === 1 && q.right <= v.left; }); })); }
      await p.setViewportSize(was);
      check('agents: on a phone each name is on one line, clear of the arrow', one, [true, true]); }
    for (const [who, label] of [[OPS, 'someone who confirms them'], [MKT, 'a reader']]) { // the agents Asana suggests are a list: it breaks between names only
      const R = rowsFor(), c = R.properties[0].core; delete c.agentIds; c.suggestedAgentIds = ['john-gasdaska', 'marli-silver', 'katie-cook', 'karen-conlon'];
      const x = await seen(who, R), names = []; await x.page.setViewportSize({ width: 320, height: 844 });
      names.push(await x.page.$$eval('#agentsBtn .nm', e => [e.length, e.every(n => n.getClientRects().length === 1)]), await x.page.$eval('#agentsBtn', b => b.scrollWidth <= b.clientWidth), await x.page.$eval('#agentsBtn .who-n', b => b.getBoundingClientRect().height > 40));
      check('agents: suggested, on a phone, ' + label + ': no name is broken in two', names, [[4, true], true, true]);
      await x.ctx.close();
    }
    const shutFirst = await agOpen(); await p.click('#agentsBtn');
    const byFace = [await agOpen(), await p.$eval('#agentsBtn', b => b.getAttribute('aria-expanded'))]; await p.click('#agentsBtn');
    const again = await agOpen(); await openMore(p); await p.click('#agentsMore');
    check('agents: shut, open from the faces, shut again, open from More with the keyboard inside', [shutFirst, byFace, again, await agOpen(), await p.evaluate(() => !!document.activeElement.closest('#agentsCard'))], [false, [true, 'true'], false, true, true]);
    await t.ctx.close();

    /* --- 2. the menu: closes on a click outside, stays open across Archive's first click --- */
    t = await seen(OWNER); p = t.page;
    await p.click('#moreMenu > summary');
    check('More: a click on the summary opens it, and its buttons are then visible', [await p.$eval('#moreMenu', m => m.open), await p.isVisible('#archive'), await p.isVisible('#link')], [true, true, true]);
    await p.click('h1');
    check('More: a click outside it closes it', await p.$eval('#moreMenu', m => m.open), false);
    await p.click('#moreMenu > summary');
    await p.click('#archive');
    check('More: Archive says what it does under its own button, inside the menu', await p.evaluate(() => { const m = document.querySelector('#arMsg'), r = m.getBoundingClientRect(), at = document.elementFromPoint(r.left + 5, r.top + r.height / 2); return [/^Click again to archive/.test(m.textContent), at === m, r.top >= document.querySelector('#archive').getBoundingClientRect().bottom - 1, document.querySelector('#actMsg').textContent]; }), [true, true, true, '']);
    check('More: Archive\'s first click only asks, and the menu stays open for the second click', [await text(p, '#archive'), await p.$eval('#moreMenu', m => m.open), t.saves.length], ['Confirm archive?', true, 0]);
    await p.click('h1');
    check('More: a click outside closes it again, and nothing was saved', [await p.$eval('#moreMenu', m => m.open), t.saves.length], [false, 0]);
    await p.focus('#moreMenu > summary');
    await p.keyboard.press('Enter');
    check('More: the summary opens from the keyboard (Enter)', await p.$eval('#moreMenu', m => m.open), true);
    await t.ctx.close();

    /* --- 3. an agent's one folder link --- */
    const folderRows = url => { const x = rowsFor(); x.properties[0].scan.folderUrl = url; return x; };
    t = await seen(AGENT); p = t.page;
    check('folder, agent: one plain "Open folder" link to the folder on Drive, in a new tab, and no button or "No folder" words', [await p.$$eval('a#openFolder', a => a.map(x => [x.textContent.trim(), x.getAttribute('href'), x.target, x.rel])), await p.$$eval('#open, #noFolder', e => e.length)],
      [[['Open folder', 'https://drive.google.com/drive/folders/FOLDER1', '_blank', 'noopener']], 0]);
    await t.ctx.close();
    t = await seen(SHARED); p = t.page;
    check('folder, shared sign-in: neither the link, nor the button, nor the "No folder yet" words', await p.$$eval('#open, #openFolder, #noFolder', e => e.length), 0);
    await t.ctx.close();
    for (const url of ['javascript:alert(1)', 'https://evil.example/', 'https://drive.google.com.evil.example/drive/folders/X', 'http://drive.google.com/drive/folders/X', 'data:text/html,hi', '']) {
      t = await seen(AGENT, folderRows(url)); p = t.page;
      check('folder, agent: a folder address of "' + url + '" never becomes a link; the page says No folder yet', [await p.$$eval('a#openFolder, a[href^="javascript"], a[href*="evil"]', e => e.length), await text(p, '#noFolder'), t.errors], [0, 'No folder yet', []]);
      await t.ctx.close();
    }
    {
      const rn = rowsFor(); delete rn.properties[0].scan;
      t = await seen(AGENT, rn); p = t.page;
      check('folder, agent: a job with no scan says No folder yet', [await text(p, '#noFolder'), await p.$$eval('#openFolder', e => e.length)], ['No folder yet', 0]);
      await t.ctx.close();
    }
    for (const [who, label] of [[OWNER, 'owner'], [OPS, 'ops']]) {
      t = await seen(who); p = t.page;
      check('folder, ' + label + ': the Open folder button stays (a button, not the agent\'s link), and no "No folder yet" words', [await p.$$eval('button#open', e => e.length), await p.$$eval('#openFolder, #noFolder', e => e.length)], [1, 0]);
      await t.ctx.close();
    }
    t = await seen(AGENT, rowsFor(), '/workspace/job/?pitch=90-pitch-st-11b'); p = t.page;
    check('folder, agent on a pitch: no folder link and no words', await p.$$eval('#openFolder, #noFolder', e => e.length), 0);
    await t.ctx.close();
    {
      const rd = rowsFor(); rd.dev_projects[0].scan = { scannedAt: iso(NOW - 0.4 * 864e5), folderUrl: 'https://drive.google.com/drive/folders/DEVF', groups: [] };
      t = await seen(AGENT, rd, '/workspace/job/?dev=619-example-ave'); p = t.page;
      check('folder, agent on a development: the Open folder link to its folder', await p.$$eval('a#openFolder', a => a.map(x => x.getAttribute('href'))), ['https://drive.google.com/drive/folders/DEVF']);
      await t.ctx.close();
    }

    /* --- 4. every date of the deal, and what is next --- */
    const DAYS = [ymd(NOW - 100 * 864e5), ymd(NOW - 40 * 864e5), ymd(NOW), ymd(NOW + 6 * 864e5), ymd(NOW + 40 * 864e5)];
    const withDates = () => { const x = rowsFor();   // deliberately out of order in the row; the page sorts by day
      x.properties[0].milestones = { contractOn: { on: DAYS[4] }, listedOn: { on: DAYS[0] }, boardApprovedOn: { on: DAYS[3] }, acceptedOfferOn: { on: DAYS[1] }, boardPackageOn: { on: DAYS[2] } }; x.properties[0].asana = Object.assign({}, x.properties[0].asana, { statusSince: DAYS[0] }); return x; };   // its offer came after it was listed, so the days are this deal's
    for (const [who, label] of [[OWNER, 'owner'], [OPS, 'ops'], [AGENT, 'agent'], [SHARED, 'shared sign-in']]) {
      t = await seen(who, withDates()); p = t.page;
      check('dates, ' + label + ': the stages card is headed by where the deal is', /^Live( since [A-Z][a-z]{2} \d+(, \d{4})?)?$/.test(await text(p, '#stagesCard h2')), true);
      check('dates, ' + label + ': every date, oldest first, with its year; those after today are marked planned (today is not planned)', await p.$$eval('#stagesCard ul#dealDates.sd > li', l => l.map(x => [x.querySelector('.k').textContent, x.querySelector('.v').textContent, x.classList.contains('ahead')])),
        [['Listed', withYear(DAYS[0]), false], ['Accepted offer', withYear(DAYS[1]), false], ['Board package', withYear(DAYS[2]), false], ['Board approval', withYear(DAYS[3]), true], ['Contract', withYear(DAYS[4]), true]]);
      check('dates, ' + label + ': next is the nearest date ahead (today counts)', await nextOf(p), 'Next: Board package today');
      check('dates, ' + label + ': the dates open inside the stages card, above the Marketing card', await p.evaluate(() => {
        const b = document.getElementById('allDates'), st = document.getElementById('stagesCard'), k = document.getElementById('kitCard');
        return [b.getAttribute('aria-expanded'), !!document.getElementById('dealDates').closest('#stagesCard'), !!(st.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING)]; }), ['true', true, true]);
      check('dates, ' + label + ': no page errors', t.errors, []);
      await t.ctx.close();
    }
    const twoDeals = () => { const x = withDates();   // a place with an earlier sale too, so the Deals card is drawn
      x.properties[0].place_id = 'pl1'; x.places.push({ id: 'pl1', building_id: null, buildings: null });
      x.properties.push({ id: 'p11', slug: '100-example-st-4a-2019', label: '100 Example St 4A', kind: 'sale', market: 'NYC', stage: 'Sold', stage_source: 'Asana', version: 1, place_id: 'pl1',
        core: { address: '100 Example St', unit: '4A', closePrice: 1900000 }, milestones: { closedOn: { on: '2019-05-01' } }, created_at: '2019-01-01T00:00:00Z' }); return x; };
    t = await seen(OWNER, twoDeals()); p = t.page;
    check('dates, owner: the Asana card no longer lists dates (no .dates, no .dmk, no "No deal dates in Asana yet.")', [await p.$$eval('#asanaCard .dates, #asanaCard .dmk', e => e.length), (await text(p, '#asanaCard')).includes('No deal dates in Asana yet.')], [0, false]);
    check('dates, owner: the Stages card is above the Deals card and the Marketing materials card', await p.evaluate(() => { const st = document.getElementById('stagesCard'), d = document.getElementById('dealsCard'), k = document.getElementById('kitCard');
      return [!!(st.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING), !!(st.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING)]; }), [true, true]);
    await t.ctx.close();
    t = await seen(OWNER); p = t.page;
    check('dates, none on the deal: no date list, the next stage in place of a date, and the Asana card says nothing about dates', [await p.$$eval('#dealDates', e => e.length), await nextOf(p), (await text(p, '#asanaCard')).includes('deal dates')], [0, 'Next: Accepted offer', false]);
    check('dates, none: the Stages card is still drawn with its steps', await p.$$eval('#stagesCard .step', e => e.length > 0), true);
    await t.ctx.close();
    {
      const rp = rowsFor(); rp.properties[0].milestones = { listedOn: { on: DAYS[0] }, acceptedOfferOn: { on: DAYS[1] } };   // past dates only
      t = await seen(AGENT, rp); p = t.page;
      check('dates, only past dates: both listed, neither ahead, and the next stage is what is next', [await p.$$eval('#dealDates li', l => l.map(x => x.classList.contains('ahead'))), await nextOf(p)], [[false, false], 'Next: Accepted offer']);
      await t.ctx.close();
    }
    {
      // the Elliman button: none where it would only open Elliman's "Page not found"
      { const ell = async (url, list) => { const e = rowsFor(); e.properties[0].core = Object.assign({}, e.properties[0].core, { listingUrl: url }); e.properties[0].match = { list, dismissed: {} };
          t = await seen(OWNER, e); const n = await t.page.$$eval('#elliman', x => x.length), now = await text(t.page, '#nowLine'); await t.ctx.close(); return [n, /Last seen on Elliman/.test(now)]; };
        const NEW = 'https://www.elliman.com/listing/sample/9301', GONE = [{ code: 'M44', key: 'M44', text: 'Gone.', values: { lastSeen: DAYS[3] } }];
        check('the Elliman button: there for a listing on its site; not once Elliman stopped showing it (the page says so), nor for an address in the old form', [await ell(NEW, []), await ell(NEW, GONE), await ell('https://www.elliman.com/sales/detail/1-1-1', [])], [[1, false], [0, true], [0, false]]); }
      // a Google account that is not on the team reads no listing: it is told that, not that the listing isn't there
      { const none = rowsFor(); none.properties = []; t = await open(browser, { path: LISTING, rows: none, members: [] });
        check('not on the team: the page says so, never that the listing is not there', [await t.page.$$eval('#notOnTeam', x => x.length), (await text(t.page, '#page')).includes('Nothing here called')], [1, false]); await t.ctx.close(); }
      // a closing that has gone by (the Errors page's M34 line): it is said under the name, in the warning colour, for everyone
      const rl = rowsFor(), CC = ymd(NOW - 10 * 864e5);
      rl.properties[0].match = { list: [{ code: 'M34', key: 'M34', text: 'The contract closing date has gone by.', values: { ccOn: CC } }], dismissed: {} };
      rl.properties[0].milestones = { boardApprovedOn: { on: DAYS[3] } };
      for (const [who, label] of [[OWNER, 'owner'], [OPS, 'ops'], [AGENT, 'agent'], [SHARED, 'shared sign-in']]) {
        t = await seen(who, rl); p = t.page;
        check('late, ' + label + ': a past contract closing is said under the name', [await text(p, '#nowLine'), await p.isVisible('#nowLine')], ['The closing was due ' + noYear(CC) + '. Did it close?', true]);
        await t.ctx.close();
      }
      t = await seen(OWNER, rl); p = t.page;
      check('late: the line is drawn in the warning colour, and a listing with nothing wrong draws none', [await p.evaluate(() => getComputedStyle(document.getElementById('nowLine')).color !== getComputedStyle(document.getElementById('size')).color), await (async () => { const q = await seen(OWNER); const v = await q.page.isVisible('#nowLine'); await q.ctx.close(); return v; })()], [true, false]);
      await t.ctx.close();
      // none on a one-house development's page, whatever its dates
      const rh = rowsFor(); rh.dev_projects[0].house_listing_id = 'p1'; rh.properties[0].dev_project_id = 'd1';
      rh.properties[0].match = rl.properties[0].match; rh.properties[0].milestones = withDates().properties[0].milestones;
      t = await seen(OWNER, rh, '/workspace/job/?dev=619-example-ave'); p = t.page;
      check('next tile: none on a one-house development\'s page, even with a late closing and dates ahead (its build is what the page opens on)', [await p.$$eval('#nextTile', e => e.length), await p.evaluate(() => document.querySelector('.jp .card').id), t.errors], [0, 'ovCard', []]);
      await t.ctx.close();
    }
    t = await seen(OWNER, rowsFor(), '/workspace/job/?dev=619-example-ave'); p = t.page;
    check('next tile: none on a development', [await p.$$eval('#nextTile', e => e.length), t.errors], [0, []]);
    await t.ctx.close();
    t = await seen(OWNER, rowsFor(), '/workspace/job/?pitch=90-pitch-st-11b'); p = t.page;
    check('next tile: a pitch has none, and no errors', [await p.$$eval('#nextTile', e => e.length), t.errors], [0, []]);
    await t.ctx.close();

    /* --- 5. the Asana card's Mismatches list: the lines this person's view allows --- */
    {
      const rm = rowsFor(); rm.properties[0].match = { list: [{ code: 'M3', key: 'M3', text: 'The price differs.' }, { code: 'M6', key: 'M6', text: 'No folder is linked.' }], dismissed: {} };
      for (const [who, label] of [[OWNER, 'owner'], [OPS, 'ops']]) {
        t = await seen(who, rm); p = t.page;
        check('mismatches, ' + label + ': the Asana card lists both lines their view allows', await p.$$eval('#asanaCard .mm li', l => l.length), 2);
        await t.ctx.close();
      }
      for (const [who, label] of [[AGENT, 'agent'], [SHARED, 'shared sign-in']]) {
        t = await seen(who, rm); p = t.page;
        check('mismatches, ' + label + ': no Asana card at all, so no Mismatches list', [await p.$$eval('#asanaCard', e => e.length), await p.$$eval('.as-mm', e => e.length)], [0, 0]);
        await t.ctx.close();
      }
    }

    /* an agent has no Errors lines: the Agents card's one line (M11) shows for the owner and ops, not for an agent, even on their own listing */
    {
      const rm = rowsFor(); rm.properties[0].core.agentIds = ['katie-cook']; rm.properties[0].match = { list: [{ code: 'M11', key: 'M11', text: 'The agents differ.' }], dismissed: {} };
      for (const [who, label, want] of [[OWNER, 'owner', 1], [OPS, 'ops', 1], [AGENT, 'agent, on their own listing', 0]]) {
        t = await seen(who, rm); p = t.page;
        check('Agents card, ' + label + ': the "Agents differ" line is ' + (want ? 'drawn' : 'not drawn'), [await p.$$eval('#agentsCard .mm li', l => l.length), t.errors], [want, []]);
        await t.ctx.close();
      }
    }

    /* --- 6. the header's figures and the Facts card: a reader sees what is known and nothing about where it came from --- */
    const sparse = () => { const x = rowsFor(), r = x.properties[0];
      delete r.core.sqft; delete r.core.facts.sqft; r.de_listing_id = null;
      /* Matt's price against Elliman's: the Facts card warns an editor */ r.core.facts.price = { value: 2250000, source: 'Matt', bySource: { Matt: 2250000, DE: 2400000 } }; r.de = { price: 2250000, beds: 4, baths: 3 }; return x; };
    t = await seen(OWNER, sparse()); p = t.page;
    const clean = async pg => { const h = await text(pg, '.hd'); return [/Not set| says |not matched/.test(h), await pg.$$eval('.hd .chip', e => e.length), await text(pg, '#price'), await text(pg, '#size')]; };
    const CLEAN = [false, 0, '$2,250,000', '3 bed, 3 bath, 1 half'];
    check('header, owner: the figures it knows, never "Not set", a source or a "says" line', await clean(p), CLEAN);
    check('facts, owner: the eight on the card are the ones with a value, and What is missing opens the others', [await p.$$eval('#factsCard .fk-2 .ln', e => e.some(x => /Not set/.test(x.textContent))), !!(await p.$('#factsMissing'))], [false, true]);
    check('facts card, owner (an editor): "Not set" rows, source chips, the "says" lines and "Change it in Asana" all still show', [await p.$$eval('#factsCard tr[data-fact] .soft', e => e.some(x => x.textContent === 'Not set')), await p.$$eval('#factsCard .chip', e => e.length) > 0, await p.$$eval('#factsCard .fw', e => e.length) > 0, (await text(p, '#factsCard')).includes('Change it in Asana')], [true, true, true, true]);
    await t.ctx.close();
    t = await seen(OPS, sparse()); p = t.page;
    check('header and facts, ops (an editor): the same as the owner', [await clean(p), await p.$$eval('#factsCard .chip', e => e.length) > 0], [CLEAN, true]);
    await t.ctx.close();
    for (const [who, label] of [[AGENT, 'agent'], [SHARED, 'shared sign-in'], [MKT, 'marketing']]) {
      t = await seen(who, sparse()); p = t.page;
      const fc = await text(p, '#factsCard');
      check('header, ' + label + ': the same clean header, and no What is missing', [await clean(p), await p.$$eval('#factsMissing', e => e.length)], [CLEAN, 0]);
      check('facts card, ' + label + ': plain label and value only: no "Not set", no source chip, no "says" line, no "Change it in ...", no edit button', [fc.includes('Not set'), await p.$$eval('#factsCard .chip', e => e.length), await p.$$eval('#factsCard .fw, #factsCard .fo', e => e.length), fc.includes('Change it in'), await p.$$eval('#factsCard [data-edit]', e => e.length)], [false, 0, 0, false, 0]);
      check('facts card, ' + label + ': the facts that have a value are there as label and value (price, zip)', await p.$$eval('#factsCard tr[data-fact="price"], #factsCard tr[data-fact="zip"]', r => r.map(x => [x.querySelector('th').textContent, x.querySelector('td').textContent.trim()]).sort()),
        [['Price', '$2,250,000'], ['Zip', '10001']]);
      check('facts card, ' + label + ': a fact with no value has no row (sq ft)', await p.$$eval('#factsCard tr[data-fact="sqft"]', e => e.length), 0);
      check('facts card, ' + label + ': no empty group: every group shown says "N filled" with N above zero', await p.$$eval('#factsCard details > summary', s => s.map(x => +(x.textContent.match(/(\d+) filled/) || [0, -1])[1]).every(n => n > 0)), true);
      check('facts card, ' + label + ': there is no "No facts on file yet." line when there are facts, and no page errors', [await p.$$eval('#noFacts', e => e.length), t.errors], [0, []]);
      await t.ctx.close();
    }
    {
      const rz = rowsFor(); rz.properties[3].core = {};
      for (const [who, label] of [[AGENT, 'agent'], [SHARED, 'shared sign-in']]) {
        t = await seen(who, rz, '/workspace/job/?listing=30-first-ave-2c'); p = t.page;
        check('facts card, ' + label + ': a job with no facts at all says "No facts on file yet." and draws no table or group', [await text(p, '#noFacts'), await p.$$eval('#factsCard table, #factsCard details', e => e.length), t.errors], ['No facts on file yet.', 0, []]);
        await t.ctx.close();
      }
    }

    /* --- 7. the marketing tiles: an agent or the shared sign-in reads what is made, not the Asana step behind it --- */
    {
      const rk = rowsFor(); rk.properties[0].match = { list: [{ code: 'M8', key: 'M8', text: 'The showsheet differs.' }], dismissed: {} };
      t = await seen(OWNER, rk); p = t.page;
      check('marketing tiles, owner: the Asana step line shows on a tile', [await p.$$eval('#kitCard [data-step]', e => e.length) > 0, (await text(p, '#kitCard [data-kit="showsheet"] [data-step]')).startsWith('Asana: ')], [true, true]);
      check('marketing tiles, owner: a piece open in Asana but done on Drive is bordered stale', await p.$$eval('#kitCard .kt.stale', e => e.length) > 0, true);
      await t.ctx.close();
      for (const [who, label] of [[AGENT, 'agent'], [SHARED, 'shared sign-in']]) {
        t = await seen(who, rk); p = t.page;
        check('marketing tiles, ' + label + ': no "Asana: ..." step line and no mismatch line', [await p.$$eval('#kitCard [data-step]', e => e.length), await p.$$eval('#kitCard .kmm', e => e.length), (await text(p, '#kitCard')).includes('Asana:')], [0, 0, false]);
        check('marketing tiles, ' + label + ': nothing marked stale from the Asana step alone; a piece that exists opens, the rest say so and don\'t', [await p.$$eval('#kitCard .kt.stale', e => e.length), await p.$$eval('#kitCard .kt > button', e => e.length), await p.$$eval('#kitCard .kt > div.off', e => e.length > 0 && e.every(x => /(None yet|Not made)$/.test(x.textContent.trim())))], [0, 2, true]);
        await t.ctx.close();
      }
    }

    /* --- 8. "Connect Drive" is a real button inside the sentence --- */
    {
      const hook = pg => pg.evaluate(() => { window.__conn = 0; const c = GVC_DRIVE.connect; GVC_DRIVE.connect = function () { window.__conn++; return c.apply(this, arguments); }; });
      const conns = async pg => { await pg.waitForTimeout(200); return pg.evaluate(() => window.__conn); };
      t = await open(browser, { path: LISTING, drive: { state: 'not-connected' } }); p = t.page;
      await p.waitForFunction(() => document.querySelectorAll('button[data-connect-drive]').length >= 3);
      check('Connect Drive: a button.linkb[data-connect-drive] in the Marketing, Floorplans and Photos cards, and no paragraph carries the attribute any more', [
        await p.$$eval('#kitCard button.linkb[data-connect-drive], #fpCard button.linkb[data-connect-drive], #photosCard button.linkb[data-connect-drive]', e => e.length), await p.$$eval('p[data-connect-drive]', e => e.length)], [3, 0]);
      check('floorplans: last night\'s scan shows the plan, and a reference in Design is no version', [((await text(p, '#fpCard')) || '').includes('v2'), ((await text(p, '#fpCard')) || '').includes('v9')], [true, false]);
      check('Connect Drive: it reads inside its sentence in each card', [await text(p, '#kitCard > p:has(button[data-connect-drive])'), await text(p, '#fpCard p:has(button[data-connect-drive])'), await text(p, '#photosCard p:has(button[data-connect-drive])')],
        ['Connect Drive to open these files.', 'Connect Drive to open the floorplans.', 'Connect Drive to see the photos.']);
      check('Connect Drive: a real button (Tab reaches it), with a visible label', await p.$$eval('button[data-connect-drive]', b => b.map(x => [x.tagName, x.type, x.tabIndex >= 0, x.textContent.trim()])), Array(3).fill(['BUTTON', 'button', true, 'Connect Drive']));
      await hook(p);
      await p.click('#kitCard > p button[data-connect-drive]');
      check('Connect Drive: a click calls the Drive sign-in (the side panel\'s own), once', await conns(p), 1);
      await p.focus('#fpCard button[data-connect-drive]');
      check('Connect Drive: the button takes keyboard focus', await p.evaluate(() => !!document.activeElement && document.activeElement.hasAttribute('data-connect-drive')), true);
      await p.keyboard.press('Enter');
      check('Connect Drive: Enter on the focused button signs in too', await conns(p), 2);
      await p.focus('#photosCard button[data-connect-drive]');
      await p.keyboard.press('Space');
      check('Connect Drive: Space does too, and nothing threw', [await conns(p), t.errors], [3, []]);
      await t.ctx.close();
      t = await open(browser, { path: '/workspace/job/?dev=619-example-ave', drive: { state: 'not-connected' } }); p = t.page;
      check('Connect Drive: Finishes has the button inside its sentence too', [await p.$$eval('#finCard button.linkb[data-connect-drive]', e => e.length), await text(p, '#finBody')], [1, 'Connect Drive to see the finish sheet.']);
      await hook(p);
      await p.click('#finCard button[data-connect-drive]');
      check('Connect Drive: Finishes\' button signs in', await conns(p), 1);
      await t.ctx.close();
      t = await seen(AGENT, rowsFor(), LISTING, { drive: { state: 'not-connected' } }); p = t.page;
      await p.waitForFunction(() => document.querySelectorAll('button[data-connect-drive]').length >= 1);
      check('Connect Drive: an agent has the button as well', await p.$$eval('#kitCard > p button[data-connect-drive]', e => e.length), 1);
      await t.ctx.close();
    }

    /* --- 9. a first visit: what is open, and that everything else is one click away, in place --- */
    {
      t = await open(browser, { path: LISTING, firstVisit: true }); p = t.page;
      check('first visit: the stages, Marketing, Asks and Facts cards never fold; every other card starts folded', await p.evaluate(() => { const c = [...document.querySelectorAll('.jp .card')].filter(e => !e.parentElement.closest('.card') && e.getClientRects().length);
        const shut = c.filter(e => e.classList.contains('cz-shut')).map(e => e.id); return [c.filter(e => !shut.includes(e.id)).map(e => e.id), shut.length > 2]; }), [['stagesCard', 'kitCard', 'asksCard', 'factsCard'], true]);
      check('first visit: every row and "All" link starts shut', await p.$$eval('#page [data-fold]', e => [e.length > 5, e.filter(b => b.getAttribute('aria-expanded') !== 'false').map(b => b.dataset.fold)]), [true, []]);
      check('first visit: every folded card still says its one figure', await p.$$eval('.jp .card.cz-shut', e => e.filter(c => !(c.querySelector('.card-h .card-n') || {}).textContent).map(c => c.id)), ['folderCard']);   // the folder speaks up only when it is missing or moved
      const bodyOf = k => p.isVisible('#kitCard [data-kit="' + k + '"] .kt-in');
      await p.click('#kitCard [data-kit="showsheet"] > button');
      check('a piece\'s row opens in place, alone', [await bodyOf('showsheet'), await bodyOf('photos')], [true, false]);
      await p.evaluate(() => GVC_JP.redraw());
      check('a redraw keeps the row open', await bodyOf('showsheet'), true);
      await p.focus('#factsAll'); await p.keyboard.press('Enter');
      check('All facts opens the whole list from the keyboard, and the button says so', [await p.isVisible('#factsCard tr[data-fact="zip"]'), await p.$eval('#factsAll', b => b.getAttribute('aria-expanded'))], [true, 'true']);
      await p.click('#folderCard .cz-btn');
      await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(300);
      check('a card opened stays open on the next visit', await p.$eval('#folderCard', c => c.classList.contains('cz-shut')), false);
      check('first visit: no page errors', t.errors, []);
      await t.ctx.close();
      t = await open(browser, { path: LISTING, firstVisit: true, drive: { many: true, slow: 'none' } }); p = t.page;
      await p.click('#kitCard [data-kit="photos"] > button');
      await p.waitForSelector('#phMore:not([hidden])');
      const seenPh = () => p.$$eval('#phGrid [data-ph]', e => e.filter(x => x.getClientRects().length).length);
      const nine = [await seenPh(), await text(p, '#phMore')];
      await p.focus('#phMore'); await p.keyboard.press('Enter');
      check('photos: the first nine, then the rest in place, the focus kept', [nine, await seenPh(), await p.evaluate(() => [document.activeElement.id, document.activeElement.getAttribute('aria-expanded')])], [[9, '5 more'], 14, ['phMore', 'true']]);
      await p.focus('#factsAll'); await p.evaluate(() => GVC_JP.redraw()); await p.waitForTimeout(100);
      check('a redraw keeps the keyboard where it was', await p.evaluate(() => document.activeElement.id), 'factsAll');
      await t.ctx.close();
      t = await seen(AGENT, rowsFor()); p = t.page;
      check('marketing: a row with nothing behind it has no button and no arrow', await p.$$eval('#kitCard .kt > .off', e => [e.length > 0, e.every(x => x.tagName === 'DIV' && !x.querySelector('.ln-go'))]), [true, true]);
      await t.ctx.close();
      const RBF = rowsFor(); RBF.dev_budgets = [];
      t = await open(browser, { rows: RBF, path: '/workspace/job/?dev=619-example-ave', firstVisit: true, phone: true }); p = t.page;
      check('development: no budget sheet: the card starts folded and says so', [await p.$eval('#budgetCard', c => c.classList.contains('cz-shut')), await text(p, '#budgetCard .card-n')], [true, 'No sheet linked']);
      check('development: the two columns of facts are even', await p.$$eval('#devCard .fk-2 > div', e => e.length === 2 && [0, 1].includes(e[0].children.length - e[1].children.length)), true);
      const trail = () => p.evaluate(() => { const b = document.getElementById('wsBack'), c = document.querySelector('.crumb a'), seen = e => !!e && e.getClientRects().length > 0; return { back: seen(b), crumb: seen(c), tall: seen(b) && b.getBoundingClientRect().height >= 44, same: !!b && !!c && b.href === c.href }; });
      check('phone: Back stands in for the breadcrumb: 44px high, and it goes where the breadcrumb goes', await trail(), { back: true, crumb: false, tall: true, same: true });
      await p.setViewportSize({ width: 1280, height: 900 });
      check('computer: the breadcrumb is there, and Back is not', (({ back, crumb }) => ({ back, crumb }))(await trail()), { back: false, crumb: true });
      await t.ctx.close();
    }

    /* --- 9b. what is folded away is one click off, and a problem says so without opening anything --- */
    {
      const HOUSE = () => { const R = rowsFor(); R.dev_projects[0].house_listing_id = 'p1'; R.properties[0].dev_project_id = 'd1'; R.dev_projects[0].facts = { kind: 'sfh', town: 'Sample Town' }; return R; };
      const DEVP = '/workspace/job/?dev=619-example-ave', shut = { firstVisit: true };
      const inSight = sel => p.$$eval(sel, e => e.filter(x => x.getClientRects().length).length);
      const BLANKS = '#fold-facts :is(.ft tr, .df-list > li, #msList > li)';
      for (const [what, who, rows, path] of [['a listing, owner', OWNER, rowsFor(), LISTING], ['a listing, ops', OPS, rowsFor(), LISTING], ['one house, owner', OWNER, HOUSE(), DEVP], ['a development, owner', OWNER, rowsFor(), DEVP]]) {
        t = await seen(who, rows, path, shut); p = t.page;
        const n = await p.evaluate(q => document.querySelectorAll(q).length, BLANKS), word = await text(p, '#factsMissing'); await p.click('#factsMissing');
        check('missing, ' + what + ': one click on Add a fact shows the blanks', [word, n > 0 && await inSight(BLANKS) > 0, await p.$$eval(BLANKS, e => e.filter(x => x.getClientRects().length).every(x => x.classList.contains('unset')))], ['Add a fact', true, true]);
        if (path === LISTING) check('missing, ' + what + ': the blank Extras and groups are among them', await inSight('#fold-facts details .ft tr') > 0, true);
        else {
          check('missing, ' + what + ': blank development facts and milestones are among them', [await inSight('#dfList > li') > 0, await inSight('#msList > li') > 0], [true, true]);
          await p.click('#dfList [data-edit="architect"]');
          check('missing, ' + what + ': the blank opens to be filled in, in place', [await p.isVisible('#dfIn'), await p.evaluate(() => document.activeElement.id)], [true, 'dfIn']);
        }
        check('missing, ' + what + ': no page errors', t.errors, []);
        await t.ctx.close();
      }
      t = await seen(AGENT, HOUSE(), DEVP, shut); p = t.page;
      check('missing: an agent is offered none', await p.$('#factsMissing'), null);
      await t.ctx.close();

      const diff = rowsFor(); diff.properties[0].core.facts.zip = { value: '10001', source: 'Matt', bySource: { Matt: '10001', DE: '10002' } }; diff.properties[0].core.zip = '10001';
      t = await seen(OWNER, diff, LISTING, shut); p = t.page;
      const said = parseInt(await text(p, '#factsCheck'), 10); await p.click('#factsCheck');
      check('facts that disagree: it opens the facts at the ones that differ, and only those', [said > 0, await inSight(BLANKS) === said, await p.isVisible('tr[data-fact="zip"]')], [true, true, true]);
      await t.ctx.close();

      for (const [who, label] of [[MKT, 'marketing'], [AGENT, 'an agent']]) {
        const none = rowsFor(); delete none.properties[0].core.agentIds; delete none.properties[0].core.agentsConfirmed; none.properties[0].core.suggestedAgentIds = ['katie-cook'];
        t = await seen(who, none, LISTING, shut); p = t.page;
        const face = await text(p, '#agentsBtn'), before = await p.isVisible('#agentsCard'); await p.click('#agentsBtn');
        check('no confirmed agents, ' + label + ': the way in names who Asana suggests and says it isn\'t confirmed, and opens the card', [/Not confirmed yet/.test(face), /No agents yet/.test(face), /Katie Cook/.test(face), before, await p.isVisible('#agentsCard'), /Confirm\?/.test(await text(p, '#agentsCard'))], [true, false, true, false, true, false]);
        await t.ctx.close();
      }

      // photos: none finished, but there are some
      t = await seen(OWNER, rowsFor(), LISTING, Object.assign({ drive: { stagedOnly: true } }, shut)); p = t.page;
      await p.waitForFunction(() => /None finished/.test((document.querySelector('#kitCard [data-kit="photos"]') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
      check('photos: a set one folder down is found (Photos/Assets/Edited), one in Photos itself comes first, an archive is left out', await p.evaluate(() => {
        const f = n => ({ name: n, kind: 'file' }), d = (n, c) => ({ name: n, kind: 'directory', children: c }), sets = (...c) => GVC_JP.photos.setsOf(d('', [d('Photos', c)])).map(s => s.path + ' ' + s.count);
        return [sets(d('4 Virtual Staged', [f('1.jpg')]), d('Assets', [d('Edited', [f('1.jpg'), f('2.jpg')])])), sets(d('Assets', [d('Edited', [f('1.jpg')])]), d('2 Edits', [f('1.jpg'), f('2.jpg')])), sets(d('Archive', [d('Edited', [f('1.jpg')])]))];
      }).then(x => x.map(y => y.slice().sort())), [['Photos/4 Virtual Staged 1', 'Photos/Assets/Edited 2'], ['Photos/2 Edits 2'], []]);
      const ph = '#kitCard [data-kit="photos"]'; await p.click(ph + ' > button');
      check('photos, only staged and raw: the row says none are finished and opens: the sets, the hero, what is missing, Watermark', [await text(p, ph + ' .ln-v'), await p.$$eval('#phBody .phs > *', e => e.map(x => x.textContent)), /Hero:/.test(await text(p, '#phPicks')), /Missing on Drive/.test(await text(p, '#phPicks')), await p.isVisible('#phWatermark')],
        ['None finished', ['Virtual Staged1', 'Raw1'], true, true, true]);
      await t.ctx.close();

      // photos in Selects alone: the count under the row says how many, so the row never says there are none
      for (const [who, label] of [[OWNER, 'owner'], [AGENT, 'an agent']]) {
        const sel = rowsFor(); sel.properties[0].scan.pieces.photos = []; sel.properties[0].scan.health.counts.photos = { edited: 0, staged: 0, print: 0, web: 0, raw: 2, finals: 0, selects: 3, ps: 0, usable: 3 };
        t = await seen(who, sel, LISTING, shut); p = t.page;
        check('photos in Selects alone, ' + label + ': the row says so', await text(p, '#kitCard [data-kit="photos"] .ln-v'), 'Selects only');
        if (who === OWNER) check('photos in Selects alone: and the line under it has the count', /3 finished photos in the folder/.test(await p.$eval('#phBody', e => e.textContent)), true);
        check('photos in an archived Selects alone: none, before Drive is read and after', await p.evaluate(() => {
          const f = n => ({ name: n, kind: 'file' }), d = (n, c) => ({ name: n, kind: 'directory', children: c }), t = d('', [d('Photos', [d('Archive', [d('Selects', [f('1.jpg')])])])]), scan = { pieces: { photos: [] }, health: { counts: { photos: { selects: 1 }, selectsNow: 0 } } };
          return [GVC_JP.photos.selectsOnly({ row: { scan } }, null), GVC_JP.photos.selectsOnly({ row: { scan } }, t)];
        }), [false, false]);
        check('photos in Selects alone: the finals are in an Archive, and last night\'s read lists no photo at all', await p.evaluate(() => {
          const say = (pieces, counts) => GVC_JP.photos.selectsOnly({ row: { scan: { pieces, health: { counts } } } }, null), c = { selects: 1, finals: 1 };
          return [say({}, { photos: c, selectsNow: 1 }), say({ photos: [{ name: 'a.jpg', archived: true }] }, { photos: c, selectsNow: 1 }), say({ photos: [{ name: 'a.jpg' }] }, { photos: c, selectsNow: 1 }), say({}, { photos: c, selectsNow: 0 })];
        }), [true, true, false, false]);
        check('photos in Selects alone: read live, the same; Finals, Edits or a loose photo beside them is not it', await p.evaluate(() => {
          const f = n => ({ name: n, kind: 'file' }), d = (n, c) => ({ name: n, kind: 'directory', children: c }), only = (...c) => GVC_JP.photos.selectsOnly({ row: {} }, d('', [d('Photos', c)])), S = d('6 Selects', [f('1.jpg')]);
          return [only(S), only(S, d('5 Finals', [f('1.jpg')])), only(S, d('2 Edits', [f('1.jpg')])), only(S, f('2.jpg')), only(d('5 Finals', [f('1.jpg')])), only()];
        }), [true, false, false, false, false, false]);
        await t.ctx.close();
      }

      // a floorplan version written down, no file yet
      const rec = rowsFor(); rec.properties[0].scan.pieces.floorplan = [];
      t = await seen(OPS, rec, LISTING, shut); p = t.page;
      await p.waitForSelector('#kitCard [data-kit="floorplan"] > button', { timeout: 5000 }).catch(() => {});
      await p.click('#kitCard [data-kit="floorplan"] > button');
      check('floorplan: a version with no file yet opens for ops', [await p.isVisible('#fpCard .ver[data-ver="3"]'), /no file yet/.test(await text(p, '#fpCard .ver'))], [true, true]);
      await t.ctx.close();

      // the live Drive read lands while someone is on a control inside a row
      t = await seen(OWNER, rowsFor(), LISTING, Object.assign({ drive: { treeHold: true }, timeoutMs: 60000, noSettle: true }, shut)); p = t.page;
      await p.waitForSelector('#kitCard [data-kit="photos"] > button'); await p.click('#kitCard [data-kit="photos"] > button');
      await p.waitForFunction(() => window.__treeHeld && window.__treeHeld.length); await p.focus('#phPicks [data-star="0"]');
      await p.evaluate(() => window.__releaseTree()); await p.waitForFunction(() => !document.querySelector('#kitCard > [data-reading]')); await p.waitForTimeout(400);
      check('the Drive read lands: the focus stays on the control it was on', await p.evaluate(() => document.activeElement.dataset.star), '0');
      await t.ctx.close();

      // the line under the name: what has gone by comes first
      const late = rowsFor(); Object.assign(late.properties[0], { stage: 'Accepted offer', milestones: { exclusiveExpiresOn: { on: '2026-10-01', planned: false } } });
      late.de_listings = [{ de_listing_id: '9301', kind: 'rental', feed: 'featured', property_id: 'p1', last_seen: iso(NOW - 864e5), raw: { price: 4000, status: 'Active', listingUrl: 'https://www.elliman.com/listing/sample/9301' } }];
      late.properties[0].asana = Object.assign({}, late.properties[0].asana, { fields: { 'Sale/Rent': 'For Rent' } });
      t = await seen(OWNER, late, LISTING, shut); p = t.page;
      check('under the name: a late day comes first', await p.$eval('#nowLine', e => e.textContent), 'Exclusive ended Oct 1. Has it been renewed? The offer is on the rental.');
      await t.ctx.close();

      // the schedule's filters, once used, stay
      t = await seen(OWNER, rowsFor(), DEVP, shut); p = t.page;
      await p.evaluate(() => { const b = document.createElement('button'); b.dataset.show = 'late'; document.getElementById('ovHost').appendChild(b); b.click(); });   // what "N more late" does
      const filt = await p.isVisible('#schedS'); await p.focus('#schedS'); await p.selectOption('#schedS', 'all');
      check('schedule: "Every status" keeps the filters in sight, and the focus on them', [filt, await p.isVisible('#schedS'), await p.evaluate(() => document.activeElement.id)], [true, true, 'schedS']);
      await t.ctx.close();
    }

    /* --- 10. on a phone: the order down the page, and nothing scrolls sideways --- */
    for (const [who, label] of [[OWNER, 'owner'], [AGENT, 'agent']]) {
      t = await seen(who, withDates(), LISTING, { phone: true }); p = t.page;
      check('phone, ' + label + ': down the page: header, stages, Marketing, Facts', await p.evaluate(() => {
        const tops = ['.hd', '#stagesCard', '#kitCard', '#factsCard'].map(s => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top + scrollY : null; });
        return tops.every((v, i) => v !== null && (i === 0 || v > tops[i - 1])) ? true : tops; }), true);
      check('phone, ' + label + ': nothing scrolls sideways, and no date in the list is cut off', [await p.evaluate(() => document.documentElement.scrollWidth <= 376), await p.$$eval('#dealDates li', l => l.every(x => x.scrollWidth <= x.clientWidth + 1))], [true, true]);
      if (label === 'owner') {
        await p.click('#moreMenu > summary');
        check('phone, owner: with the menu open nothing scrolls sideways, and the menu stays inside the screen', await p.evaluate(() => { const r = document.querySelector('.more-pop').getBoundingClientRect(); return [document.documentElement.scrollWidth <= 376, r.left >= 0, r.right <= 376]; }), [true, true, true]);
        check('phone, owner: the menu\'s buttons are tall enough for a finger', await p.$$eval('.more-pop .b', b => [b.length > 0, b.every(x => x.getBoundingClientRect().height >= 44)]), [true, true]);
        await p.click('#archive');
        check('phone, owner: Archive\'s first click keeps the menu open, and still nothing scrolls sideways', [await p.$eval('#moreMenu', m => m.open), await p.evaluate(() => document.documentElement.scrollWidth <= 376)], [true, true]);
      }
      check('phone, ' + label + ': no page errors', t.errors, []);
      await t.ctx.close();
    }
  }
  }

  /* ---------- no dash anywhere a reader looks ---------- */
  if (part(24)) {
  // listing and pitch pages are also checked in test-workspace.js; the development page only here
  for (const path of [LISTING, '/workspace/job/?dev=619-example-ave']) {
    t = await open(browser, { path });
    check('no em or en dash shown: ' + path, (await t.page.evaluate(() => document.body.innerText)).match(/[–—]/g), null);
    await t.ctx.close();
  }
  }

  /* ---------- leads on a development (stage 11d): the Leads card ---------- */
  if (part(25)) {
  {
    const LD = require('../assets/js/leads.js');
    const CLOSING = 'Counts only the places we track, and not people added by hand or imported.';
    const OWNER = { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }, ADMIN = { name: 'Jonathan', initials: 'J', role: 'admin' }, MKT = { name: 'Sydney', initials: 'S', role: 'marketing' };
    const OPS = { name: 'Ayuen', initials: 'AY', role: 'ops' }, AGENT = { name: 'Katie Cook', initials: 'KC', role: 'team' }, SHARED = { name: 'Team (shared)', initials: 'GVC', role: 'shared' };
    const DEV = '/workspace/job/?dev=619-example-ave';
    const dAgo = n => LD.nyDay(NOW - n * 864e5), fd = n => LD.fmtDay(dAgo(n));
    const ON = { status: 'on', list_version: 1, ever_on: true, read_at: iso(NOW), error: null };
    const place = (id, label, extra) => Object.assign({ id, label, market: 'NJ', dev_project_id: 'd1', fub_list_url: '', paused: false, unnamed: false, last_lead_day: dAgo(1), lead_days_ever: 10, usual_gap_days: 2 }, extra || {});
    const days = (id, ...ns) => ns.map(([ago, n]) => ({ door_id: id, day: dAgo(ago), n }));
    const WEB = place('w', 'Casa Avenida\'s website', { fub_list_url: 'https://example.followupboss.com/2/people/view/101' });
    const FB = place('f', 'Casa Avenida\'s Facebook form', { fub_list_url: 'https://example.followupboss.com/2/people/view/102', last_lead_day: dAgo(3) });
    const RL = (places, ds, state, dev) => { const x = rowsFor(); x.lead_state = [state || ON]; x.lead_door_names = places; x.lead_days = ds || []; Object.assign(x.dev_projects[0], dev || {}); return x; };
    const seen = (who, rows, extra) => open(browser, Object.assign({ path: DEV, rows, members: [who] }, extra || {}));
    const card = async pg => (await pg.$('#leadsCard')) ? text(pg, '#leadsCard p') : null;
    const links = pg => pg.$$eval('#leadsCard a', a => a.map(x => [x.textContent, x.getAttribute('href'), x.getAttribute('target'), x.getAttribute('rel')]));

    /* --- the six wordings (and the closing line on each) --- */
    const ok = (extra) => 'came in on their own in the last 30 days' + extra;
    const wording = async (name, rows, want, who) => {
      t = await seen(who || OWNER, rows); p = t.page;
      const got = await card(p);
      check('leads card, ' + name, got, want);
      check('leads card, ' + name + ': ends with the closing line, no page errors', [got && got.endsWith(CLOSING), t.errors], [true, []]);
      await t.ctx.close();
    };
    await wording('two places, how many from each (days outside the 30 are not counted)', RL([WEB, FB], days('w', [2, 4], [10, 5], [40, 50]).concat(days('f', [3, 3]))),
      '12 people ' + ok(': 9 from Casa Avenida\'s website and 3 from Casa Avenida\'s Facebook form') + '. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('exactly half: each place said', RL([WEB, FB], days('w', [2, 6]).concat(days('f', [3, 6]))), '12 people ' + ok(': 6 from Casa Avenida\'s website and 6 from Casa Avenida\'s Facebook form') + '. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('all from one of two places', RL([WEB, FB], days('w', [2, 5])), '5 people ' + ok(', all from Casa Avenida\'s website') + '. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('one place: no "most from"', RL([WEB], days('w', [2, 7])), '7 people ' + ok('') + '. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('one person', RL([WEB], days('w', [2, 1])), '1 person ' + ok('') + '. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('nobody in 30 days', RL([place('w', 'Casa Avenida\'s website', { last_lead_day: dAgo(45) })], days('w', [45, 3])), 'No one has come in on their own in the last 30 days. The last one was on ' + fd(45) + '. ' + CLOSING);
    await wording('no lead ever', RL([place('w', 'Casa Avenida\'s website', { last_lead_day: null, lead_days_ever: 0, usual_gap_days: null })], []), 'No one has come in on their own yet. ' + CLOSING);
    /* an older read (more than a day): the same three, "as of" and "in the 30 days before" */
    const OLD = Object.assign({}, ON, { read_at: iso(NOW - 3 * 864e5) });
    await wording('an older read', RL([WEB, FB], days('w', [5, 4], [8, 5]).concat(days('f', [6, 3])), OLD), 'As of ' + fd(3) + ': 12 people came in on their own in the 30 days before: 9 from Casa Avenida\'s website and 3 from Casa Avenida\'s Facebook form. Last one on ' + fd(1) + '. ' + CLOSING);
    await wording('an older read, nobody in the 30 days', RL([place('w', 'Casa Avenida\'s website', { last_lead_day: dAgo(60) })], days('w', [60, 2]), OLD), 'As of ' + fd(3) + ': no one had come in on their own in the 30 days before. The last one was on ' + fd(60) + '. ' + CLOSING);
    await wording('an older read, no lead ever', RL([place('w', 'Casa Avenida\'s website', { last_lead_day: null, lead_days_ever: 0 })], [], OLD), 'As of ' + fd(3) + ': no one had come in on their own yet. ' + CLOSING);
    await wording('admin reads the same words', RL([WEB], days('w', [2, 7])), '7 people ' + ok('') + '. Last one on ' + fd(1) + '. ' + CLOSING, ADMIN);

    /* --- who sees it, and the links --- */
    const R2 = () => RL([WEB, FB], days('w', [2, 9]).concat(days('f', [3, 3])));
    t = await seen(OWNER, R2()); p = t.page;
    check('leads card, owner: one link per place that has a list address, opening in a new tab', await links(p),
      [['Open Casa Avenida\'s website in Follow Up Boss', 'https://example.followupboss.com/2/people/view/101', '_blank', 'noopener'], ['Open Casa Avenida\'s Facebook form in Follow Up Boss', 'https://example.followupboss.com/2/people/view/102', '_blank', 'noopener']]);
    check('leads card, owner: the place list is read once however often the page redraws, and is no write', [t.reads.filter(r => r === 'POST lead_door_names').length, t.writes.filter(w => /lead_/.test(w))], [1, []]);
    await t.ctx.close();
    t = await seen(OWNER, RL([WEB, place('f', 'Casa Avenida\'s Facebook form', { last_lead_day: dAgo(3) })], days('w', [2, 9]))); p = t.page;
    check('leads card, owner: a place with no list address gets no link', (await links(p)).map(l => l[0]), ['Open Casa Avenida\'s website in Follow Up Boss']);
    await t.ctx.close();
    t = await seen(OWNER, RL([place('w', 'Casa Avenida\'s website', { fub_list_url: 'javascript:alert(1)' })], days('w', [2, 9]))); p = t.page;
    check('leads card, owner: an address that is not https is never made a link', [await links(p), t.errors], [[], []]);
    await t.ctx.close();
    const both = ['Open Casa Avenida\'s website in Follow Up Boss', 'Open Casa Avenida\'s Facebook form in Follow Up Boss'];   // Matt, 2026-12-28: Jonathan, James and Karl too
    for (const [name, who, want] of [['admin', ADMIN, both], ['marketing', MKT, []], ['ops manager with no market', OPS, []], ['ops manager there', Object.assign({ market: 'NJ', markets: ['NJ', 'FL'] }, OPS), both]]) {
      t = await seen(who, R2()); p = t.page;
      check('leads card, ' + name + ': the card, and ' + (want.length ? 'the links' : 'no link') + ' into Follow Up Boss', [await card(p), (await links(p)).map(l => l[0]), t.errors], ['12 people ' + ok(': 9 from Casa Avenida\'s website and 3 from Casa Avenida\'s Facebook form') + '. Last one on ' + fd(1) + '. ' + CLOSING, want, []]);
      await t.ctx.close();
    }
    t = await seen(OWNER, RL([WEB, place('f', 'Casa Avenida\'s Facebook form', { market: 'FL', fub_list_url: FB.fub_list_url })], days('w', [2, 9])), { init: () => sessionStorage.setItem('gvc.viewas', 'ops-nj-fl') }); p = t.page;
    check('leads card, the owner viewing as an ops manager: the links of their markets', (await links(p)).length, 2);
    await t.ctx.close();
    t = await seen(Object.assign({}, OPS, { market: 'NJ', markets: ['NJ'] }), RL([WEB, place('f', 'Casa Avenida\'s Facebook form', { market: 'FL', fub_list_url: FB.fub_list_url })], days('w', [2, 9]))); p = t.page;
    check('leads card, an ops manager: no link to a place in a market that isn\'t theirs', (await links(p)).map(l => l[0]), [both[0]]);
    await t.ctx.close();
    t = await seen(SHARED, R2()); p = t.page;
    check('leads card, shared sign-in: no card and no lead request', [await card(p), t.reads.filter(r => /lead_/.test(r))], [null, []]);
    await t.ctx.close();
    {
      const RA = R2(); RA.properties.push({ id: 'ph1', slug: '619-unit-1', label: '619 Example Ave Unit 1', kind: 'sale', market: 'NJ', stage: 'Live', version: 1, dev_project_id: 'd1', core: { address: '619 Example Ave', unit: '1', agentIds: ['katie-cook'] }, milestones: {}, match: { list: [], dismissed: {} } });
      t = await seen(AGENT, RA); p = t.page;
      check('leads card, an agent on one of the development\'s listings sees it and no link', [await card(p), await links(p), t.errors], ['12 people ' + ok(': 9 from Casa Avenida\'s website and 3 from Casa Avenida\'s Facebook form') + '. Last one on ' + fd(1) + '. ' + CLOSING, [], []]);
      await t.ctx.close();
      const RB = R2(); RB.properties.push({ id: 'ph2', slug: '619-unit-2', label: '619 Example Ave Unit 2', kind: 'sale', market: 'NJ', stage: 'Live', version: 1, dev_project_id: 'd1', core: { address: '619 Example Ave', unit: '2', agentIds: ['john-gasdaska'], suggestedAgentIds: ['katie-cook'] }, milestones: {}, match: { list: [], dismissed: {} } });
      t = await seen(AGENT, RB); p = t.page;
      check('leads card, an agent who is only a suggested agent, or on none of its listings, sees nothing and makes no lead request', [await card(p), t.reads.filter(r => /lead_/.test(r))], [null, []]);
      await t.ctx.close();
      t = await seen(AGENT, R2()); p = t.page;
      check('leads card, an agent on a development with no listing of theirs: no card, no empty box', [await card(p), await p.$eval('#leadsHost', e => e.innerHTML), t.errors], [null, '', []]);
      await t.ctx.close();
    }

    /* --- a development with no place --- */
    const NONE = (dev) => RL([place('x', 'Another place', { dev_project_id: 'other' })], [], null, dev);
    const NOTC = 'Leads aren\'t counted for this development yet.';
    t = await seen(OWNER, NONE()); p = t.page;
    check('leads card, owner, a development with no place yet: the sentence and a link to the table', [await card(p), await links(p)], [NOTC, [['Edit where leads come from', '../match/#leadDoors', null, null]]]);
    check('leads card: that sentence is the one wording with no closing line', (await card(p)).includes('Counts only'), false);
    await t.ctx.close();
    for (const [name, who] of [['admin', ADMIN], ['marketing', MKT]]) {
      t = await seen(who, NONE()); p = t.page;
      check('leads card, ' + name + ', a development with no place yet: the sentence and no link', [await card(p), await links(p)], [NOTC, []]);
      await t.ctx.close();
    }
    for (const [name, who] of [['ops manager', OPS], ['agent', AGENT]]) {
      t = await seen(who, NONE()); p = t.page;
      check('leads card, ' + name + ', a development with no place yet: no card', [await card(p), await p.$eval('#leadsHost', e => e.innerHTML)], [null, '']);
      await t.ctx.close();
    }
    for (const status of ['dormant', 'finished']) {
      t = await seen(OWNER, NONE({ status })); p = t.page;
      check('leads card, a ' + status + ' development with no place: nobody sees a card', await card(p), null);
      await t.ctx.close();
      t = await seen(OWNER, RL([WEB], days('w', [2, 7]), null, { status })); p = t.page;
      check('leads card, a ' + status + ' development with a place: still drawn', (await card(p) || '').startsWith('7 people'), true);
      await t.ctx.close();
    }
    t = await seen(OWNER, NONE({ archived_at: iso(NOW - 864e5) })); p = t.page;
    check('leads card, an archived development with no place: nobody sees a card', await card(p), null);
    await t.ctx.close();

    /* --- before the catch-up, and a read that fails: nothing, never "no one yet" or "not counted" --- */
    for (const [name, st] of [['new', { status: 'new', ever_on: false }], ['saved', { status: 'saved', ever_on: false }], ['changed after it was on', { status: 'changed', ever_on: true }], ['saved after it was on', { status: 'saved', ever_on: true }]]) {
      t = await seen(OWNER, RL([WEB], days('w', [2, 7]), Object.assign({}, ON, st))); p = t.page;
      check('leads card, state ' + name + ': no card, and no places read', [await card(p), t.reads.filter(r => r === 'POST lead_door_names').length, t.errors], [null, 0, []]);
      await t.ctx.close();
    }
    t = await seen(OWNER, RL([WEB], days('w', [2, 7]), Object.assign({}, ON, { read_at: null }))); p = t.page;
    check('leads card, on with no read day: no card', [await card(p), t.errors], [null, []]);
    await t.ctx.close();
    for (const failing of ['lead_state', 'lead_door_names', 'lead_days']) {
      t = await seen(OWNER, RL([WEB], days('w', [2, 7])), { failTables: [failing] }); p = t.page;
      check('leads card, the read of ' + failing + ' fails: no card, the rest of the page still draws', [await card(p), !!(await p.$('#devFactsCard')), t.errors.filter(e => !/500/.test(e))], [null, true, []]);
      await t.ctx.close();
    }
    /* nothing at all in the host while the counts are off or unreadable: no placeholder, however briefly */
    const WATCH = () => { window.__ldSeen = { filled: false }; new MutationObserver(() => { const h = document.getElementById('leadsHost'); if (h && (h.childNodes.length || h.hasAttribute('aria-busy'))) window.__ldSeen.filled = true; }).observe(document, { childList: true, subtree: true, attributes: true }); };
    const AGENT_ROWS = st => { const x = RL([WEB], days('w', [2, 7]), st); x.properties.push({ id: 'ph1', slug: '619-unit-1', label: '619 Example Ave Unit 1', kind: 'sale', market: 'NJ', stage: 'Live', version: 1, dev_project_id: 'd1', core: { address: '619 Example Ave', unit: '1', agentIds: ['katie-cook'] }, milestones: {}, match: { list: [], dismissed: {} } }); return x; };
    const NEW = Object.assign({}, ON, { status: 'new', ever_on: false });
    for (const [name, who, rows, extra] of [['owner, state new', OWNER, RL([WEB], days('w', [2, 7]), NEW), {}], ['agent, state new', AGENT, AGENT_ROWS(NEW), {}],
      ['owner, the state read fails', OWNER, RL([WEB], days('w', [2, 7])), { failTables: ['lead_state'] }], ['agent, the state read fails', AGENT, AGENT_ROWS(), { failTables: ['lead_state'] }]]) {
      t = await seen(who, rows, Object.assign({ init: WATCH }, extra)); p = t.page;
      check('leads card, ' + name + ': the host stays empty for the whole load, no placeholder ever', [await p.evaluate(() => window.__ldSeen ? window.__ldSeen.filled : 'no watcher'), await p.$eval('#leadsHost', e => e.innerHTML), t.errors.filter(e => !/500/.test(e))], [false, '', []]);
      await t.ctx.close();
    }
    t = await seen(OWNER, RL([], [])); p = t.page;
    check('leads card, no place on file at all: no card', await card(p), null);
    await t.ctx.close();
    t = await seen(OWNER, RL([place('u', 'Not named yet', { dev_project_id: null, unnamed: true })], days('u', [2, 7]))); p = t.page;
    check('leads card, "Not named yet" belongs to no development: not counted on any card', await card(p), NOTC);
    await t.ctx.close();

    /* --- where it sits, on a computer and on a phone --- */
    const place2 = () => RL([WEB, FB], days('w', [2, 9]).concat(days('f', [3, 3])));
    t = await open(browser, { rows: Object.assign(place2(), {}), path: DEV }); p = t.page;
    check('leads card, a computer: a folded row right after the steps (and the units), before the schedule, with its figure in the header', await p.evaluate(() => {
      const h = document.getElementById('leadsHost'), c = document.getElementById('leadsCard'), after = (a, b) => !!(document.getElementById(a).compareDocumentPosition(document.getElementById(b)) & Node.DOCUMENT_POSITION_FOLLOWING);
      return [after('ovHost', 'leadsHost'), h.nextElementSibling.id, c.hasAttribute('data-open'), /^\d+ in 30 days$/.test(c.querySelector('.card-n').textContent)];
    }), [true, 'schedHost', false, true]);
    await t.ctx.close();
    {
      const RP = place2(); RP.dev_projects[0].overview = { units: { total: 2, left: 2 } };
      t = await open(browser, { phone: true, rows: RP, path: DEV }); p = t.page;
      check('leads card, a phone: the same place, no sideways scroll', await p.evaluate(() => [document.getElementById('leadsHost').nextElementSibling.id, document.documentElement.scrollWidth <= window.innerWidth]), ['schedHost', true]);
      check('leads card, a phone: the card fits the screen and the Follow Up Boss links are 40px tall', await p.evaluate(() => {
        const c = document.getElementById('leadsCard').getBoundingClientRect();
        return [c.left >= 0 && c.right <= window.innerWidth, [...document.querySelectorAll('#leadsCard a')].map(a => a.getBoundingClientRect().height >= 40)];
      }), [true, [true, true]]);
      check('leads card, a phone: no page errors', t.errors, []);
      await t.ctx.close();
    }
    {
      const R1 = place2(); R1.dev_projects[0].house_listing_id = 'p1'; R1.properties[0].dev_project_id = 'd1';
      t = await open(browser, { rows: R1, path: DEV }); p = t.page;
      check('leads card, a listing page of a one-house development: no leads host, no card, no lead request', [await p.$$eval('#leadsHost, #leadsCard', e => e.length), t.reads.filter(r => /lead_/.test(r)), t.errors], [0, [], []]);
      await t.ctx.close();
    }
    t = await open(browser, { rows: place2(), path: LISTING }); p = t.page;
    check('leads card, a listing that is no development has no card and makes no lead request', [await p.$$eval('#leadsHost, #leadsCard', e => e.length), t.reads.filter(r => /lead_/.test(r))], [0, []]);
    await t.ctx.close();

    /* --- plain words --- */
    t = await seen(OWNER, R2()); p = t.page;
    const shown = await p.$eval('#leadsCard', e => e.innerText);
    check('leads card: no "door", "source" or "helper" shown, and no dash', [/\bdoor|\bsource|helper/i.test(shown), /[–—]/.test(shown)], [false, false]);
    await t.ctx.close();

    /* --- the tour's step: optional, in the page, for the people who get the card --- */
    t = await seen(OWNER, R2()); p = t.page;
    check('tour: a development\'s tour follows the page: the steps, the leads, the schedule; every target is on the page', await p.evaluate(() => [GVC_WALK.STEPS.dev.slice(0, 3).map(s => s.id), GVC_WALK.STEPS.dev[1].optional === true, GVC_WALK.missing('dev', { role: 'owner' })]), [['overview', 'leads', 'schedule'], true, []]);
    check('tour: with the card drawn the leads are its second step, and are counted', await p.evaluate(() => { GVC_WALK.start('dev', { role: 'owner' }); document.querySelector('.walk [data-w=next]').click(); const t = document.querySelector('.walk').textContent; return [t.includes('Leads'), t.includes('Step 2 of ' + GVC_WALK.steps('dev', { role: 'owner' }).filter(s => { const e = document.querySelector(s.target); return e && !e.hidden && e.getClientRects().length; }).length)]; }), [true, true]);
    await t.ctx.close();
    t = await seen(OWNER, rowsFor()); p = t.page;
    check('tour: with no card the step is skipped, not reported missing, and the tour still opens', await p.evaluate(() => [GVC_WALK.missing('dev', { role: 'owner' }), GVC_WALK.start('dev', { role: 'owner' }), document.querySelector('.walk').textContent.includes('Leads')]), [[], true, false]);
    await t.ctx.close();
    check('tour: the step is for the owner, admins, ops managers and agents, not the shared sign-in', await (async () => { t = await seen(OWNER, rowsFor()); const r = await t.page.evaluate(() => ['owner', 'admin', 'marketing', 'ops', 'team', 'shared'].map(role => GVC_WALK.steps('dev', { role }).some(s => s.id === 'leads'))); await t.ctx.close(); return r; })(), [true, true, true, true, true, false]);
  }
  }

  /* ---------- R3: "Take it off the market" in a New York listing's Stages and dates card (stage-ask.js, migration 0043) ---------- */
  if (part(26)) {
  {
    const real = Date.now();   // the page's 15-minute and 10-minute windows run on the real clock, not NOW (the script's start)
    const SW = (detail, over) => Object.assign({ kind: 'stage-write', checked_at: iso(real), ok: true, detail: detail }, over || {});
    // p1 is a Live New York listing with an Asana task; `prop` changes it, `sw` is the switch row (null: none), `writes` the listing's stage asks, newest first
    const RS = o => {
      o = o || {};
      const R = rowsFor();
      Object.assign(R.properties[0], o.prop || {});
      R.sync_state = o.sw === null ? [] : [o.sw || SW('on')];
      R.asana_writes = o.writes || [];
      return R;
    };
    const wr = (move, status, over) => Object.assign({ id: 'sw-' + move + '-' + status, property_id: 'p1', field: 'stage', asana_field: 'Listing Status', value: move, asked_by: 'Avery Sample', status,
      error: null, asked_at: iso(real - 2 * 60e3), done_at: null }, over || {});
    const OWNER = { name: 'Owner Sample', initials: 'OS', role: 'owner' }, ADMIN = { name: 'Admin Sample', initials: 'AS', role: 'admin' }, MKT = { name: 'Marketing Sample', initials: 'MS', role: 'marketing' };
    const OPS = { name: 'Ops Sample', initials: 'OP', role: 'ops', market: 'NYC', markets: ['NYC'] }, AGENT = { name: 'Agent Sample', initials: 'AG', role: 'team', market: 'NYC', markets: ['NYC'] };
    const see = (o, extra) => open(browser, Object.assign({ path: LISTING, rows: RS(o), members: [(o && o.who) || OWNER] }, extra || {}));
    const has = (pg, sel) => pg.$$eval(sel, e => e.length);
    const isOpen = pg => pg.$eval('#stageSheet', d => d.open).catch(() => null);
    const rowsOf = pg => pg.$$eval('#stageSheet .sa-row', b => b.map(x => x.textContent.trim()));
    const focusId = pg => pg.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.getAttribute('data-stage-move') || a.tagName) : null; });
    // the moves the sheet offers: opened, read, closed again
    const moves = async pg => { await pg.click('#stageAskBtn'); const m = await pg.$$eval('#stageAskMenu [data-stage-move]', b => b.map(x => x.textContent.trim())); await pg.keyboard.press('Escape'); return m; };
    const pick = async (pg, move) => { await pg.click('#stageAskBtn'); await pg.click('#stageAskMenu [data-stage-move="' + move + '"]'); };
    const OFF3 = ['We lost it', 'The seller withdrew it', 'Off the market for now'];
    const NAME = '100 Example St 4A';
    const WILL = ' The workspace moves the task in Asana. Nobody is emailed.', NOTE = 'Elliman\'s site is not changed by this.';
    const DONE = 'Asana has been updated. The stage here follows shortly.';
    // what the open popover lies over: [under the trigger, right edges together, inside the card, every other control it touches]
    const covers = pg => pg.evaluate(() => { const d = document.getElementById('stageSheet'), r = d.getBoundingClientRect(), host = document.getElementById('stageAskHost'), card = document.getElementById('stagesCard').getBoundingClientRect(), b = document.getElementById('stageAskBtn').getBoundingClientRect();
      const hit = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter(e => !host.contains(e) && !e.contains(host) && e.getClientRects().length).filter(e => { const x = e.getBoundingClientRect(); return x.width && x.height && x.left < r.right && x.right > r.left && x.top < r.bottom && x.bottom > r.top; });
      return [r.top >= b.bottom - 1, Math.abs(r.right - b.right) <= 4, r.left >= card.left && r.right <= card.right + 1 && r.bottom <= card.bottom + 1, hit.map(e => e.id || e.textContent.trim().slice(0, 30))]; });

    /* --- where it is and how it is drawn --- */
    t = await see(null, { init: () => { window.__stagePollMs = 100; } }); p = t.page;
    check('stage ask: on a Live New York listing the owner gets "Take it off the market" in the header of the stages card, beside All dates at its right edge, and nothing in the title row',
      await p.evaluate(() => { const host = document.getElementById('stageAskHost'), head = host.closest('.card-h'), r = host.getBoundingClientRect(), hr = head.getBoundingClientRect();
        return [document.getElementById('stageAskBtn').textContent.trim(), !!host.closest('#stagesCard'), head.querySelector('h2').textContent, host.nextElementSibling.id, Math.abs(host.nextElementSibling.getBoundingClientRect().right - hr.right) <= 1, r.left > hr.left + hr.width / 2,
          !!document.querySelector('.hd #stageAskHost, .hd #stageAskBtn'), !!document.querySelector('.hd #stageLineHost')]; }),
      ['Take it off the market', true, 'Live', 'allDates', true, true, false, false]);
    check('stage ask: it is a quiet text link with a small chevron: the page\'s soft ink, no fill, no border, never a pill, and at least 44px to tap',
      await p.evaluate(() => { const b = document.getElementById('stageAskBtn'), cs = getComputedStyle(b), probe = document.createElement('span'); probe.style.color = 'var(--ink-soft)'; document.body.appendChild(probe);
        const soft = getComputedStyle(probe).color; probe.remove(); const svg = b.querySelector('svg');
        return [b.tagName, cs.color === soft, cs.backgroundColor, cs.borderTopWidth, cs.borderRadius, b.classList.contains('b'), !!svg && svg.getBoundingClientRect().width <= 14 && svg.getAttribute('aria-hidden'), b.getBoundingClientRect().height >= 44]; }),
      ['BUTTON', true, 'rgba(0, 0, 0, 0)', '0px', '0px', false, 'true', true]);
    check('stage ask: the 44px tap area does not make the card\'s header taller than its heading needs', await p.evaluate(() => document.querySelector('#stagesCard .card-h').getBoundingClientRect().height <= 44), true);
    check('stage ask: closed to begin with: no rows, no question, no line', [await isOpen(p), await p.$eval('#stageAskBtn', b => [b.getAttribute('aria-expanded'), b.getAttribute('aria-haspopup')]), await has(p, '#stageSheet *'), await has(p, '#stageLine')], [false, ['false', 'dialog'], 0, 0]);

    /* --- the popover on a wide screen --- */
    await p.click('#stageAskBtn');
    check('stage ask: a click opens a popover (a dialog, not a modal one): the question as its heading, the three ways off the market as rows, Cancel last, the focus on the first row',
      [await isOpen(p), await p.$eval('#stageSheet', d => [d.tagName, d.matches(':modal'), d.getAttribute('aria-labelledby')]), await text(p, '#stageSheetH'), await rowsOf(p), await p.$eval('#stageAskBtn', b => b.getAttribute('aria-expanded')), await focusId(p)],
      [true, ['DIALOG', false, 'stageSheetH'], 'Why is ' + NAME + ' coming off the market?', OFF3.concat(['Cancel']), 'true', 'lost']);
    check('stage ask: the popover is anchored under the trigger, lies inside the Stages and dates card, and covers no other link, button or field', await covers(p), [true, true, true, []]);
    check('stage ask: the rows are plain text with hairlines between them: no fill, 56px tall', await p.$$eval('#stageSheet .sa-row', b => b.map(x => { const cs = getComputedStyle(x); return [cs.backgroundColor, cs.borderTopWidth, cs.borderRadius, Math.round(x.getBoundingClientRect().height) >= 56].join(); })),
      Array(4).fill('rgba(0, 0, 0, 0),1px,0px,true'));
    await p.keyboard.press('ArrowDown');
    const k1 = await focusId(p);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp');
    const k2 = await focusId(p);
    await p.keyboard.press('ArrowDown');
    check('stage ask: the arrow keys move between the rows, round the ends', [k1, k2, await focusId(p)], ['withdrawn', 'stageSheetCancel', 'lost']);

    /* --- the one confirm step, in the same popover --- */
    await p.click('#stageAskMenu [data-stage-move="lost"]');
    check('stage ask: choosing a row replaces the rows with one confirm step in the same popover: the sentence, the small line about Elliman\'s site, then Yes and Cancel; nothing has been sent',
      [await isOpen(p), await has(p, '#stageSheet .sa-row, #stageSheetH'), await text(p, '#stageConfirmText'), await text(p, '#stageConfirmNote'), await p.$$eval('#stageSheet button', b => b.map(x => x.textContent.trim())), t.asks.length],
      [true, 0, 'We lost ' + NAME + '.' + WILL, NOTE, ['Yes, we lost it', 'Cancel'], 0]);
    check('stage ask: the confirm step is an alertdialog named by its sentence, with the focus on the sentence, not on Yes',
      [await p.$eval('#stageSheet', d => [d.getAttribute('role'), d.getAttribute('aria-labelledby'), d.getAttribute('aria-describedby')]), await focusId(p)], [['alertdialog', 'stageConfirmText', 'stageConfirmNote'], 'stageConfirmText']);
    check('stage ask: Yes is the primary button and Cancel is beside it, each 48px tall; the line about Elliman\'s site is small and grey',
      await p.evaluate(() => { const y = document.getElementById('stageYes'), n = document.getElementById('stageNo'), a = y.getBoundingClientRect(), b = n.getBoundingClientRect(), note = getComputedStyle(document.getElementById('stageConfirmNote')),
        probe = document.createElement('span'); probe.style.color = 'var(--ink-soft)'; document.body.appendChild(probe); const soft = getComputedStyle(probe).color; probe.remove();
        return [y.classList.contains('primary'), n.classList.contains('primary'), Math.round(a.height) >= 48 && Math.round(b.height) >= 48, Math.abs(a.top - b.top) <= 1 && b.left >= a.right, note.fontSize, note.color === soft]; }), [true, false, true, true, '13px', true]);
    check('stage ask: the popover still covers nothing outside the card at the confirm step', (await covers(p)).slice(2), [true, []]);
    await p.click('#stageNo');
    check('stage ask: Cancel sends nothing, takes the popover away and gives the focus back to the trigger', [t.asks.length, await isOpen(p), await has(p, '#stageConfirm'), await focusId(p), await p.$eval('#stagesCard', c => c.style.minHeight)], [0, false, 0, 'stageAskBtn', '']);
    await p.click('#stageAskBtn');
    await p.click('h1');
    check('stage ask: a click outside closes the popover', await isOpen(p), false);
    await p.click('#stageAskBtn');
    await p.click('#stageSheetCancel');
    check('stage ask: the Cancel row closes it too, and the focus is back on the trigger', [await isOpen(p), await focusId(p)], [false, 'stageAskBtn']);

    /* --- asked --- */
    await pick(p, 'paused');
    await p.click('#stageYes');
    await p.waitForSelector('#stageLine');
    check('stage ask: Yes calls ask_stage once with the listing and the move, and nothing else is written', [t.asks, t.saves.length, t.writes.filter(w => !/ask_stage/.test(w)).length], [[{ p_id: 'p1', p_move: 'paused' }], 0, 0]);
    check('stage ask: the popover is gone, the focus is back on the trigger, and the line in the card says who did it, when, and that Asana is updating',
      [await isOpen(p), await focusId(p), /^Avery took it off the market for now at \d{1,2}:\d{2} (am|pm)\. Asana is updating\.$/.test(await text(p, '#stageLine')), await p.$eval('#stageLine', l => [l.dataset.state, l.getAttribute('role'), !!l.closest('#stagesCard')]), await has(p, '#stageConfirm, #stageRetry')],
      [false, 'stageAskBtn', true, ['waiting', null, true], 0]);
    check('stage ask: the live regions are permanent: the line host is a polite status from the first paint, the line is no status node of its own, and the one alert node is the same element through a failed ask', await (async () => {
      const x = await see(null, { askFail: 'busy' }); const p2 = x.page;
      await p2.evaluate(() => { window.__m = document.getElementById('stageMsg'); window.__h = document.getElementById('stageLineHost'); });
      await pick(p2, 'lost'); await p2.click('#stageYes'); await p2.waitForFunction(() => document.getElementById('stageMsg').textContent);
      const out = await p2.evaluate(() => [document.getElementById('stageLineHost').getAttribute('role'), document.getElementById('stageLineHost').getAttribute('aria-live'), document.querySelectorAll('#stageLineHost [role="status"]').length, document.querySelectorAll('#stagesCard > [role="alert"]').length, window.__m === document.getElementById('stageMsg'), window.__h === document.getElementById('stageLineHost')]);
      await x.ctx.close(); return out; })(), ['status', 'polite', 0, 1, true, true]);
    check('stage ask: the listing\'s own stage is not touched by the page (Asana stays the master)', await text(p, '.hd h1 .pill'), 'Live');
    // a read landing behind an open popover never closes it: the row turns done while the rows are showing
    await p.click('#stageAskBtn');
    t.T.asana_writes[0].status = 'done'; t.T.asana_writes[0].done_at = iso(Date.now());
    await p.waitForFunction(() => { const l = document.getElementById('stageLine'); return l && l.dataset.state === 'done'; });
    check('stage ask: once Asana is written the line says so, and that the stage here follows; an open popover is left open by that read', [await text(p, '#stageLine'), await isOpen(p), (await rowsOf(p)).length], [DONE, true, 4]);
    await p.keyboard.press('Escape');
    // the desktop app has written Asana, and the next read brings the new stage back: the page reloads on the new stage
    Object.assign(t.T.properties[0], { stage: 'Off market', asana: Object.assign({}, t.T.properties[0].asana, { status: 'TOTM', section: 'Graveyard', stageFromStatus: 'Off market' }) });
    await p.waitForFunction(() => { const c = document.querySelector('.hd h1 .pill'); return c && /Off market/.test(c.textContent); });
    await settle(p);
    check('stage ask: when the stage comes back the page reloads: the chip says Off market and why, the line is gone, there is no control (the switch says on, not on+back: no way back is offered), and the quiet line says how to bring it back',
      [await text(p, '.hd h1 .pill'), await has(p, '#stageLine'), await has(p, '#stageAskBtn'), await text(p, '#stageBringBack')], ['Off market · for now', 0, 0, 'To bring it back, move it in Asana. Asana then rebuilds its checklist and tells the team.']);
    // the owner's side bar reads one sync_state row of its own (Asana's freshness); the switch is one more read per load, and this page loaded twice
    check('stage ask: the switch is asked about once per load of the page, never on a timer', [t.urls.filter(u => /^sync_state\?kind=in\.\(stage-write,/.test(u)).length, t.reads.includes('GET asana_writes')], [2, true]);
    check('stage ask: no page errors', t.errors, []);
    await t.ctx.close();

    /* --- each move's own sentence and its own Yes --- */
    {
      const said = async (o, move) => { const x = await see(o); await pick(x.page, move); const s = [await text(x.page, '#stageConfirmText'), await text(x.page, '#stageConfirmNote'), await text(x.page, '#stageYes')]; await x.ctx.close(); return s; };
      check('stage ask: the confirm sentence and the Yes for lost, withdrawn and off the market for now',
        [await said(null, 'lost'), await said(null, 'withdrawn'), await said(null, 'paused')],
        [['We lost ' + NAME + '.' + WILL, NOTE, 'Yes, we lost it'], ['The seller withdrew ' + NAME + '.' + WILL, NOTE, 'Yes, the seller withdrew it'], [NAME + ' is off the market for now.' + WILL, NOTE, 'Yes, off the market for now']]);
      check('stage ask: no sentence says a listing is back or that a deal fell through', await (async () => { const x = await see(null); await x.page.click('#stageAskBtn'); const t1 = await x.page.$eval('#stageSheet', d => d.textContent); await x.ctx.close();
        return /back|fell through|fell-through|Active/i.test(t1); })(), false);
    }

    /* --- the moves by stored stage: Prep and Live only; Off market and the deal stages get the quiet line and no control --- */
    {
      const by = async (stage, sw) => { const x = await see({ prop: { stage }, sw }); const m = (await has(x.page, '#stageAskBtn')) ? await moves(x.page) : null; const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : m; };
      check('stage ask: by stage: Prep and Live get the three reasons; Off market, a deal stage, a closed or an archived listing get no control',
        [await by('Prep'), await by('Live'), await by('Off market'), await by('Accepted offer'), await by('In contract'), await by('Sold'), await by('Rented'), await by('Archived')], [OFF3.slice(0, 2).concat('On hold for now'), OFF3, null, null, null, null, null, null]);
      check('stage ask: the word "on+deals" opens nothing, even on Prep and Live and a deal stage', [await by('Live', SW('on+deals')), await by('Prep', SW('on+deals')), await by('In contract', SW('on+deals'))], [null, null, null]);
      // the tallest it gets (three reasons and Cancel): still inside the card, still over no other control
      const x = await see(null);
      await x.page.click('#stageAskBtn');
      check('stage ask: with three reasons the popover still lies inside the card and covers no other control', [(await rowsOf(x.page)).length].concat((await covers(x.page)).slice(2)), [4, true, []]);
      await x.ctx.close();
    }

    /* --- the quiet line: how it comes back, or a deal that falls through, is done in Asana --- */
    {
      const OFFSAY = 'To bring it back, move it in Asana. Asana then rebuilds its checklist and tells the team.';
      const DEALSAY = 'If the deal falls through, move it back to Active in Asana.';   // (Active brings no checklist: Asana's own rules, 2026-12-21)
      const quiet = async (o, extra) => { const x = await see(o, extra); const out = await x.page.evaluate(() => { const q = document.getElementById('stageBringBack'); return q ? [q.textContent.replace(/\s+/g, ' ').trim(), [...q.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href'), a.target, a.rel]), q.querySelectorAll('button').length, !!q.closest('#stagesCard')] : null; });
        const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : out; };
      const PL = 'https://app.asana.com/0/1200/1201';
      const withLink = (stage, link) => ({ prop: { stage, asana: Object.assign({}, rowsFor().properties[0].asana, { permalink: link }) } });
      check('stage ask: Off market: the quiet line, its own wording, "move it in Asana" a link to the task (opens in a new tab), no button, in the stages card',
        await quiet(withLink('Off market', PL)), [OFFSAY, [['move it in Asana', PL, '_blank', 'noopener']], 0, true]);
      check('stage ask: Accepted offer and In contract: the deal line, its own wording, "move it back to Active in Asana" the link',
        [await quiet(withLink('Accepted offer', PL)), await quiet(withLink('In contract', PL))], Array(2).fill([DEALSAY, [['move it back to Active in Asana', PL, '_blank', 'noopener']], 0, true]));
      check('stage ask: with no permalink, or one that is not on app.asana.com or not https, the same words show as plain text with no link',
        [await quiet(withLink('Off market', null)), await quiet(withLink('Off market', 'https://evil.example/app.asana.com/')), await quiet(withLink('In contract', 'http://app.asana.com/0/1/2')), await quiet(withLink('Off market', 'javascript:alert(1)'))],
        [[OFFSAY, [], 0, true], [OFFSAY, [], 0, true], [DEALSAY, [], 0, true], [OFFSAY, [], 0, true]]);
      check('stage ask: not drawn on Prep, Live, Sold, Rented or Archived', await (async () => { const out = []; for (const st of ['Prep', 'Live', 'Sold', 'Rented', 'Archived']) out.push(await quiet({ prop: { stage: st } })); return out; })(), Array(5).fill(null));
      check('stage ask: drawn for the same people as the control (the owner, an admin, a New York ops manager), not marketing or an agent',
        [await quiet({ prop: { stage: 'Off market' }, who: ADMIN }), await quiet({ prop: { stage: 'Off market' }, who: OPS }), await quiet({ prop: { stage: 'Off market' }, who: MKT }), await quiet({ prop: { stage: 'Off market' }, who: AGENT })].map(x => x && x[0]),
        [OFFSAY, OFFSAY, null, null]);
      check('stage ask: not tied to the switch: drawn with the switch off or missing; not for a buy side, a listing with no task, or a New Jersey listing',
        [await quiet({ prop: { stage: 'Off market' }, sw: null }), await quiet({ prop: { stage: 'Off market' }, sw: SW('off') }), await quiet({ prop: { stage: 'Off market', side: 'buy' } }), await quiet({ prop: { stage: 'Off market', asana_gid: null } })].map(x => x && x[0]),
        [OFFSAY, OFFSAY, null, null]);
      check('stage ask: the quiet line is drawn once, and the plain words hold (no helper, no code)', await (async () => { const x = await see({ prop: { stage: 'Off market' } }); const out = await x.page.evaluate(() => [document.querySelectorAll('#stageBringBack').length, /helper|desktop app|\bM\d{1,2}\b|ask_stage|asana_writes/i.test(document.getElementById('stageLineHost').textContent)]); await x.ctx.close(); return out; })(), [1, false]);
    }

    /* --- who, which listing, and the switch --- */
    {
      const drawn = async (o, extra) => { const x = await see(o, extra); const n = await has(x.page, '#stageAskBtn'); const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : n; };
      check('stage ask: by role: the owner, an admin and a New York ops manager get it; marketing and an agent do not',
        [await drawn({ who: OWNER }), await drawn({ who: ADMIN }), await drawn({ who: OPS }), await drawn({ who: MKT }), await drawn({ who: AGENT })], [1, 1, 1, 0, 0]);
      check('stage ask: with no control the card\'s header holds its heading and All dates', await (async () => { const x = await see({ who: AGENT }); const out = await x.page.evaluate(() => { const h = document.getElementById('stageAskHost'); return [!!h, h ? getComputedStyle(h).display : null, [...document.querySelectorAll('#stagesCard .card-h button')].map(b => b.id)]; }); await x.ctx.close(); return out; })(), [true, 'none', ['allDates']]);
      check('stage ask: by listing: not a buy side, not one with no Asana task, not one whose Asana task is gone',
        [await drawn({ prop: { side: 'buy' } }), await drawn({ prop: { asana_gid: null } }), await drawn({ prop: { asana: { gid: '1201', gone: true, status: 'Active', stageFromStatus: 'Live' } } })], [0, 0, 0]);
      const none = async o => { const x = await see(o); const r = await text(x.page, '#stageNoTask'); await x.ctx.close(); return r; }, NOTASK = 'This listing has no Asana task, so its stage can\'t be changed from here. ';
      check('stage ask: with no Asana task the page says so and what to do: the owner is sent to More, anyone else to Matt; an agent is told nothing, nor is anyone on a purchase of ours or an archived listing',
        [await none({ who: OWNER, prop: { asana_gid: null } }), await none({ who: OPS, prop: { asana_gid: null } }), await none({ who: OPS, prop: { stage: 'Off market', asana_gid: null } }), await none({ who: OPS, prop: { asana: { gid: '1201', gone: true, status: 'Active', stageFromStatus: 'Live' } } }), await none({ who: AGENT, prop: { asana_gid: null } }), await none({ who: OPS, prop: { asana_gid: null, side: 'buy' } }), await none({ who: OPS }), await none({ who: OWNER, prop: { stage: 'Archived', stage_source: 'Matt', asana_gid: null } })],
        [NOTASK + 'Press Link Asana at the top of the page. It may be under More.', NOTASK + 'Ask Matt to link its task.', NOTASK + 'Ask Matt to link its task.', 'This listing\'s Asana task is gone, so its stage can\'t be changed from here. Ask Matt to link its task.', null, null, null, null]);
      { const DUP = (o, s) => ({ asana: Object.assign({ gid: '1201', name: '5 Shore Rd [Duplicate]', status: 'Active', stageFromStatus: 'Live', section: '🟢 Active' }, o), stage: s || 'Live' }), SAYS = k => 'This ' + k + '\'s Asana task is marked as a duplicate, so its stage can\'t be changed from here. ';
        check('stage ask: a task marked [Duplicate]: no control, and the line says why; one marked before the listing was linked to another task doesn\'t count',
          [await drawn({ who: OPS, prop: DUP() }), await none({ who: OWNER, prop: DUP({ name: '5 Shore Rd', gone: '2027-01-01T10:00:00Z', goneWhy: 'duplicate' }) }), await none({ who: OPS, prop: DUP() }), await none({ who: AGENT, prop: DUP() }), await drawn({ who: OPS, prop: DUP({ gid: '77' }) })],
          [0, SAYS('listing') + 'Press Link Asana at the top of the page. It may be under More.', SAYS('listing') + 'Ask Matt to link its task.', null, 1]); }
      { const UNIT = { asana_gid: null, dev_project_id: 'dz', de_listing_id: 'e1', stage_source: 'DE' }, FOLLOWS = 'This unit\'s stage follows Elliman. Change it there, and it shows here after the next Elliman sync.', u = (who, o) => none({ who, prop: Object.assign({}, UNIT, o) });
        check('stage ask: a building\'s unit has no task on purpose: its stage follows Elliman, said to the owner too; once a person set its stage, it isn\'t on Elliman or it isn\'t a development\'s, the usual words',
          [await u(OWNER), await u(OPS), await u(OPS, { stage: 'Off market' }), await u(AGENT), await u(OPS, { stage_source: 'Matt' }), await u(OPS, { de_listing_id: null }), await u(OPS, { dev_project_id: null })],
          [FOLLOWS, FOLLOWS, FOLLOWS, null, NOTASK + 'Ask Matt to link its task.', NOTASK + 'Ask Matt to link its task.', NOTASK + 'Ask Matt to link its task.']); }
      check('stage ask: each market by its own switch: with New York\'s on, a New Jersey listing whose market has no row has no control; nor does a pitch or a development',
        await (async () => {
          const out = [];
          for (const path of ['/workspace/job/?listing=5-shore-rd', '/workspace/job/?pitch=90-pitch-st-11b', '/workspace/job/?dev=619-example-ave']) {
            const R = RS(); R.properties.find(x => x.id === 'p7').asana_gid = '1207';
            const x = await open(browser, { path, rows: R, members: [OWNER] });
            out.push([await has(x.page, '#stageAskBtn, #stageLine'), x.reads.filter(r => r === 'GET sync_state').length, x.errors.length]);
            await x.ctx.close();
          }
          return out;
        })(), [[0, 4, 0], [0, 1, 0], [0, 3, 0]]);   // the New Jersey one has no folder: its folder form asks when the computer was last heard from
      check('stage ask: by the switch: no row, "off", not ok, another word ("on+deals" included), or an old row that never allowed it means no control; a row that says on but is over 15 minutes old draws it shut (below); 10 minutes old is still on',
        [await drawn({ sw: null }), await drawn({ sw: SW('off') }), await drawn({ sw: SW('on', { ok: false }) }), await drawn({ sw: SW('ON') }), await drawn({ sw: SW('on', { checked_at: iso(real - 16 * 60e3) }) }),
          await drawn({ sw: SW('on+deals', { checked_at: iso(real - 16 * 60e3) }) }), await drawn({ sw: SW('on+deals') }), await drawn({ sw: SW('on', { checked_at: iso(Date.now() - 10 * 60e3) }) })], [0, 0, 0, 0, 1, 0, 0, 1]);
      const AWAY = w => 'Matt\'s computer hasn\'t checked in, so ' + w + ' can\'t be changed from here right now. Reload this page in a few minutes, or change it in Asana.', OLD = iso(real - 16 * 60e3);
      const shut = async (o, extra) => { const x = await see(o, extra), b = await x.page.$('#stageAskBtn'), r = [b ? await b.textContent() : null, b ? await b.isDisabled() : null, b ? await b.getAttribute('aria-describedby') : null, await text(x.page, '#stageAway'), await has(x.page, '#stageSheet, #stageAskPreview')]; if (process.env.SHOTS && b && await b.isDisabled()) for (const w of [1280, 390]) { await x.page.setViewportSize({ width: w, height: 900 }); await x.page.locator('#stagesCard').screenshot({ path: process.env.SHOTS + '/away-stage-' + w + '.png' }); } const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : r; };
      const FW = at => ({ kind: 'stage-forward', checked_at: at, ok: true, detail: 'on:NYC' }), rowsWith = list => { const R = RS(), a = R.properties[0].asana || {}; R.properties[0].asana = Object.assign({}, a, { fields: Object.assign({}, a.fields, { [require('../assets/js/stage-moves.js').MOVE_DATES.acceptedOfferOn]: null }) }); R.sync_state = list; return R; };
      check('stage ask, the app gone quiet: the button stays, shut, in the words it would have, with the reason beside it; for an ops manager too', [await shut({ sw: SW('on', { checked_at: OLD }) }), await shut({ who: OPS }, { rows: rowsWith([SW('on+back', { checked_at: OLD }), FW(OLD)]) })],
        [['Take it off the market', true, 'stageAway', AWAY('the stage'), 0], ['Change the stage', true, 'stageAway', AWAY('the stage'), 0]]);
      check('stage ask, the app gone quiet: nothing is said to an agent, with the switch off, or where no move is offered anyway', [(await shut({ who: AGENT, sw: SW('on', { checked_at: OLD }) }))[3], (await shut({ sw: SW('off', { checked_at: OLD }) }))[3], (await shut({ sw: SW('on', { checked_at: OLD }), prop: { asana_gid: null } }))[3]], [null, null, null]);
      check('stage ask, the app gone quiet with an ask it never sent: that line is the one reason, and the shut button points at it', await (async () => {
        const x = await see({ sw: SW('on+back', { checked_at: OLD }), writes: [wr('lost', 'waiting', { asked_at: iso(Date.now() - 20 * 60e3) })] });
        const r = [await x.page.$eval('#stageLine', e => e.dataset.state).catch(() => null), await has(x.page, '#stageAway'), await x.page.$eval('#stageAskBtn', b => [b.disabled, b.getAttribute('aria-describedby')]).catch(() => null), x.errors]; await x.ctx.close(); return r; })(), ['late', 0, [true, 'stageLine'], []]);
      check('stage ask, the app gone quiet, off the market: the one reason has the way to Asana in it, and no second line; on a phone it is right under the button, above All dates', await (async () => {
        const x = await see({ sw: SW('on+back', { checked_at: OLD }), prop: { stage: 'Off market', asana: Object.assign({}, RS().properties[0].asana, { section: '🪦 Graveyard', permalink: 'https://app.asana.com/0/1/1201' }) } }), y = id => x.page.$eval(id, e => e.getBoundingClientRect().top);
        await x.page.setViewportSize({ width: 390, height: 844 }); await x.page.waitForTimeout(400); const r = [await x.page.$eval('#stageAway a', a => [a.textContent, a.href]).catch(() => null), await has(x.page, '#stageBringBack'), await y('#stageAskBtn') < await y('#stageAway') && await y('#stageAway') < await y('#allDates'), x.errors]; if (process.env.SHOTS) await x.page.screenshot({ path: process.env.SHOTS + '/away-off-market-390.png', fullPage: true }); await x.ctx.close(); return r; })(), [['change it in Asana', 'https://app.asana.com/0/1/1201'], 0, true, []]);
      check('stage ask: a page left open for an hour still offers its moves, and none of it is called quiet', await (async () => {
        const x = await see({ sw: SW('on') }); await x.page.evaluate(() => { const n = Date.now.bind(Date); Date.now = () => n() + 3600e3; });
        await x.page.click('#stageAskBtn'); const r = [(await rowsOf(x.page)).length, await has(x.page, '#stageAway')]; await x.ctx.close(); return r; })(), [4, 0]);
      check('stage ask: a person who cannot mark a stage is never asked about the switch', await (async () => { const x = await see({ who: AGENT }); const n = x.reads.filter(r => r === 'GET sync_state').length; await x.ctx.close(); return n; })(), 0);
    }

    /* --- the line under the name --- */
    {
      const line = async (o, extra) => { const x = await see(o, extra); const out = [await text(x.page, '#stageLine'), await has(x.page, '#stageRetry'), await has(x.page, '#stageAskBtn')]; return { out, x }; };
      const lineOnly = async o => { const c = await line(o); await c.x.ctx.close(); return c.out[0]; };
      let c = await line({ writes: [wr('lost', 'waiting')] });
      check('stage ask: a waiting ask reads "<first name> marked it lost at <time>. Asana is updating." with no Try again', [/^Avery marked it lost at \d{1,2}:\d{2} (am|pm)\. Asana is updating\.$/.test(c.out[0]), c.out[1]], [true, 0]);
      await c.x.ctx.close();
      c = await line({ writes: [wr('withdrawn', 'working')] });
      check('stage ask: one being worked on reads the same way', /^Avery marked it withdrawn at .+\. Asana is updating\.$/.test(c.out[0]), true);
      await c.x.ctx.close();
      check('stage ask: the waiting line by move: off the market for now; and with no name on the row, "Someone"',
        [await lineOnly({ writes: [wr('paused', 'waiting')] }), await lineOnly({ writes: [wr('lost', 'waiting', { asked_by: null })] })]
          .map(s => String(s).replace(/ at \d{1,2}:\d{2} (am|pm)\./, ' at T.')),
        ['Avery took it off the market for now at T. Asana is updating.', 'Someone marked it lost at T. Asana is updating.']);
      c = await line({ prop: { stage: 'Prep' } });
      await c.x.page.click('#stageAskBtn');
      check('stage ask: from In Prep nothing says "off the market": it was never on it', [await text(c.x.page, '#stageAskBtn'), await text(c.x.page, '#stageSheetH'), await c.x.page.$$eval('#stageAskMenu [data-stage-move]', b => b.map(x => [x.textContent, x.dataset.stageMove]))],
        ['Stop this listing', 'Why are we stopping ' + NAME + '?', [['We lost it', 'lost'], ['The seller withdrew it', 'withdrawn'], ['On hold for now', 'paused']]]);
      await c.x.page.click('[data-stage-move="paused"]');
      check('stage ask: ...and its confirm step', [(await text(c.x.page, '#stageConfirmText')).startsWith(NAME + ' is on hold for now.'), await text(c.x.page, '#stageYes')], [true, 'Yes, on hold for now']);
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'waiting', { asked_at: iso(real - 11 * 60e3) })] });
      check('stage ask: a waiting ask older than 10 minutes says it has not gone, marked as a problem', [/^Avery marked it lost at .+, but Matt's computer has not sent it to Asana\. Nothing has changed\. Ask again later, or change it in Asana\.$/.test(c.out[0]), await c.x.page.$eval('#stageLine', l => [l.dataset.state, l.classList.contains('bad')])], [true, ['late', true]]);
      await c.x.ctx.close();
      check('stage ask: one being worked on that long may have gone: check Asana; a day old says nothing',
        [/, but Asana has not answered\. Check it in Asana before asking again\.$/.test(await lineOnly({ writes: [wr('lost', 'working', { asked_at: iso(real - 11 * 60e3) })] })), await lineOnly({ writes: [wr('lost', 'waiting', { asked_at: iso(real - 25 * 36e5) })] })], [true, null]);
      c = await line({ writes: [wr('lost', 'waiting', { asked_at: iso(real - 11 * 60e3) })] });
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'failed', { error: 'Asana already shows a different status' })] });
      check('stage ask: a failed ask says why in plain words, that nothing changed, and offers Try again', c.out, ['Asana could not be updated: Asana already shows a different status. Nothing changed. Try again', 1, 1]);
      check('stage ask: the failed line is marked as a problem', await c.x.page.$eval('#stageLine', l => [l.dataset.state, l.classList.contains('bad')]), ['failed', true]);
      await c.x.page.click('#stageRetry');
      await c.x.page.waitForFunction(() => { const l = document.getElementById('stageLine'); return l && l.dataset.state === 'waiting'; });
      check('stage ask: Try again asks for the same move again, straight away (a new ask, a new row)', [c.x.asks, c.x.T.asana_writes.length, /^Avery marked it lost at/.test(await text(c.x.page, '#stageLine'))], [[{ p_id: 'p1', p_move: 'lost' }], 2, true]);
      await c.x.ctx.close();
      // the desktop app's own reasons (helper/asana-write.js STAGE_SAY), each read on after the colon
      const SAY = require('../helper/asana-write.js').STAGE_SAY;
      const failedLine = async (error, o) => String(await lineOnly(Object.assign({ writes: [wr('lost', 'failed', { error })] }, o || {}))).replace(/ Try again$/, '');
      check('stage ask: the reasons as stored read on after the colon, and "Nothing changed." follows each one that means nothing was written',
        [await failedLine(SAY.setup), await failedLine(SAY.link), await failedLine(SAY.old), await failedLine(SAY.complete), await failedLine(SAY.changed + '.')],
        ['Asana could not be updated: Asana doesn\'t have that section set up. Tell Matt. Nothing changed.', 'Asana could not be updated: this listing\'s Asana link has changed. Tell Matt. Nothing changed.',
          'Asana could not be updated: took too long. Nothing changed.', 'Asana could not be updated: the Asana task is marked complete. Nothing changed.', 'Asana could not be updated: Asana already shows a different status. Nothing changed.']);
      check('stage ask: "Nothing changed." is never said when it is not known that nothing was written: a restart mid-change, a row left working too long, a failure with no reason',
        [await failedLine(SAY.restart), await failedLine(SAY.oldWorking), await failedLine(null), await failedLine('')],
        ['Asana could not be updated: the desktop app restarted mid-change. Check Asana.', 'Asana could not be updated: took too long. Check Asana.', 'Asana could not be updated: no reason was given.', 'Asana could not be updated: no reason was given.']);
      c = await line({ writes: [wr('lost', 'failed', { error: SAY.keep })] });
      check('stage ask: a reason that could not be saved (Asana was never called) reads "The reason could not be saved, so Asana was not told. Try again." with no "Asana could not be updated" and no "Nothing changed", and still offers Try again for the same move',
        [SAY.keep, c.out[0], c.out[1], await c.x.page.$eval('#stageRetry', b => b.getAttribute('data-stage-move')), /Asana could not be updated|Nothing changed|the reason could not/.test(c.out[0])], ['the reason could not be saved. Try again', 'The reason could not be saved, so Asana was not told. Try again. Try again', 1, 'lost', false]);
      await c.x.page.click('#stageRetry');
      await c.x.page.waitForFunction(() => { const l = document.getElementById('stageLine'); return l && l.dataset.state === 'waiting'; });
      check('stage ask: Try again on that asks for the same move once more', c.x.asks, [{ p_id: 'p1', p_move: 'lost' }]);
      await c.x.ctx.close();
      check('stage ask: only those exact words are read as that: a longer reason that merely starts the same way is shown as a reason', await failedLine(SAY.keep + ' and more'), 'Asana could not be updated: the reason could not be saved. Try again and more. Nothing changed.');
      // a row whose value is not a known move (R3's old words, or anything else) draws nothing: no line, no Try again, no quiet line
      for (const [move, stage] of [['back', 'Off market'], ['fell-through', 'In contract'], ['constructor', 'Live'], ['toString', 'Live']]) {
        c = await line({ prop: { stage }, writes: [wr(move, 'failed', { error: SAY.changed })] });
        check('stage ask: a failed row whose value (' + move + ') is not a known move draws no line and no Try again', [c.out[0], c.out[1]], [null, 0]);
        await c.x.ctx.close();
      }
      // Try again only while a move is still offered, or the listing is Off market
      c = await line({ prop: { stage: 'In contract' }, writes: [wr('lost', 'failed', { error: SAY.changed })] });
      check('stage ask: a failed lost row on a listing that has since moved into a deal stage keeps its line and has no Try again, no control, and no quiet line beside the line', [c.out[0], c.out[1], c.out[2], await has(c.x.page, '#stageBringBack')],
        ['Asana could not be updated: Asana already shows a different status. Nothing changed.', 0, 0, 0]);
      await c.x.ctx.close();
      c = await line({ prop: { stage: 'Off market' }, writes: [wr('lost', 'failed', { error: SAY.old })] });
      check('stage ask: and on Off market (a half-finished ask may have been read back) it keeps Try again, with no control and no quiet line beside the line', [c.out[1], c.out[2], await has(c.x.page, '#stageBringBack')], [1, 0, 0]);
      await c.x.ctx.close();
      c = await line({ prop: { stage: 'Prep' }, writes: [wr('lost', 'failed', { error: SAY.old })] });
      check('stage ask: on Prep it keeps Try again', c.out[1], 1);
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'failed', { error: 'x', asked_at: iso(real - 25 * 3600e3) })] });
      check('stage ask: a failed ask older than a day shows nothing', c.out.slice(0, 2), [null, 0]);
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'failed', { error: 'x' })], sw: SW('off') });
      check('stage ask: with the switch off a failed ask still says so, with no Try again and no control', c.out, ['Asana could not be updated: x. Nothing changed.', 0, 0]);
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'done', { done_at: iso(real - 60e3) })] });
      check('stage ask: a done ask whose stage has not come back yet says Asana has been updated and the stage here follows', c.out[0], DONE);
      await c.x.ctx.close();
      c = await line({ prop: { stage: 'Off market' }, writes: [wr('lost', 'done', { done_at: iso(real - 60e3) })] });
      check('stage ask: a done ask shows nothing once the stage has changed', c.out[0], null);
      await c.x.ctx.close();
      c = await line({ writes: [wr('lost', 'done', { asked_at: iso(real - 3 * 3600e3), done_at: iso(real - 3 * 3600e3) })] });
      check('stage ask: nor does an old done ask on a listing someone has since moved again', c.out[0], null);
      await c.x.ctx.close();
      c = await line({ who: AGENT, writes: [wr('lost', 'waiting')] });
      check('stage ask: an agent reads the waiting line and gets no control', [/^Avery marked it lost at/.test(c.out[0] || ''), c.out[2]], [true, 0]);
      await c.x.ctx.close();
      c = await line({ who: MKT, writes: [wr('lost', 'failed', { error: 'x' })] });
      check('stage ask: marketing reads a failed line with no Try again', c.out, ['Asana could not be updated: x. Nothing changed.', 0, 0]);
      await c.x.ctx.close();
      c = await line({ writes: [wr('nonsense', 'waiting'), wr('lost', 'failed', { error: 'x' })] });
      check('stage ask: a newest row with a move the page does not know shows no line (never a raw word)', c.out[0], null);
      await c.x.ctx.close();
    }

    /* --- the database said no: one plain sentence, never its own message --- */
    {
      const no = async msg => { const x = await see(null, { askFail: msg }); await pick(x.page, 'lost'); await x.page.click('#stageYes'); await x.page.waitForFunction(() => document.getElementById('stageMsg').textContent);
        const out = [await text(x.page, '#stageMsg'), await has(x.page, '#stageConfirm, #stageLine'), await x.page.$eval('#stageMsg', m => m.getAttribute('role')), await isOpen(x.page), await focusId(x.page)]; await x.ctx.close(); return out; };
      check('stage ask: refusals in plain words: switched off, busy, too many, moved on, not allowed, and anything else',
        [await no('switched off'), await no('busy'), await no('too many'), await no('not from this stage'), await no('not allowed'), await no('relation "asana_writes" exploded at line 7')].map(x => x[0]),
        ['This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.', 'Asana is being updated for this listing right now. Try again in a few minutes.', 'That is ten changes in an hour. Try again later, or change it in Asana.',
          'This listing has moved on since the page loaded. Reload the page.', 'Only the owner, admins and ops managers can change this.', 'The change did not go through. Try again.']);
      check('stage ask: a dates or address change on its way is named', [(await no('busy with the fix'))[0], (await no('busy with the name'))[0]], ['dates', 'address'].map(w => 'A change to this listing\'s ' + w + ' is on its way to Asana. Try again in a few minutes.'));
      check('stage ask: a refusal is announced, the popover is taken away and the focus goes back to the trigger', (await no('busy')).slice(1), [0, 'alert', false, 'stageAskBtn']);
    }

    /* --- View as: drawn, disabled, never sent --- */
    {
      const AS = { 'ops-nyc': () => sessionStorage.setItem('gvc.viewas', 'ops-nyc'), 'agent-nyc': () => sessionStorage.setItem('gvc.viewas', 'agent-nyc'), 'ops-nj-fl': () => sessionStorage.setItem('gvc.viewas', 'ops-nj-fl') };
      t = await see({ writes: [wr('lost', 'failed', { error: 'x' })] }, { init: AS['ops-nyc'] }); p = t.page;
      check('stage ask: under View as an ops manager the trigger is drawn disabled with "Preview only", with nothing to open',
        [await p.$eval('#stageAskBtn', b => [b.tagName, b.disabled, b.textContent]), await text(p, '#stageAskPreview'), await has(p, '#stageSheet, #stageAskMenu')], [['BUTTON', true, 'Take it off the market'], 'Preview only', 0]);
      check('stage ask: and Try again is disabled too', await p.$eval('#stageRetry', b => [b.disabled, b.hasAttribute('data-stage-move')]), [true, false]);
      await p.click('#stageAskBtn', { force: true }).catch(() => {});
      await p.click('#stageRetry', { force: true }).catch(() => {});
      await p.evaluate(() => { document.getElementById('stageAskBtn').dispatchEvent(new MouseEvent('click', { bubbles: true })); document.getElementById('stageRetry').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      await settle(p);
      check('stage ask: the preview never calls ask_stage', [t.asks.length, t.errors], [0, []]);
      await t.ctx.close();
      t = await see(null, { init: AS['agent-nyc'] });
      check('stage ask: under View as an agent there is no control at all', await has(t.page, '#stageAskBtn'), 0);
      await t.ctx.close();
      t = await see(null, { init: AS['ops-nj-fl'] });
      check('stage ask: under View as the New Jersey and Florida ops manager the New York listing is out of his states: no control', await has(t.page, '#stageAskBtn'), 0);
      await t.ctx.close();
    }

    /* --- by keyboard, and in plain words --- */
    t = await see(); p = t.page;
    await p.focus('#stageAskBtn');
    await p.keyboard.press('Enter');
    check('stage ask: keyboard: Enter on the trigger opens the popover with the focus on the first row', [await isOpen(p), await focusId(p)], [true, 'lost']);
    await p.keyboard.press('Escape');
    check('stage ask: keyboard: Escape closes it and the focus is back on the trigger', [await isOpen(p), await focusId(p)], [false, 'stageAskBtn']);
    await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    check('stage ask: keyboard: down one row and Enter asks about the second move, with the focus on the sentence and nothing sent', [(await text(p, '#stageConfirmText')).startsWith('The seller withdrew'), await focusId(p), t.asks.length], [true, 'stageConfirmText', 0]);
    await p.keyboard.press('Enter');
    check('stage ask: keyboard: Enter on the sentence sends nothing (Yes is never under the finger by accident)', [t.asks.length, await isOpen(p)], [0, true]);
    const tabs = [];
    for (let i = 0; i < 3; i++) { await p.keyboard.press('Tab'); tabs.push(await focusId(p)); }
    await p.keyboard.press('Shift+Tab');
    tabs.push(await focusId(p));
    check('stage ask: keyboard: Tab goes to Yes, then Cancel, and stays inside, both ways round', tabs, ['stageYes', 'stageNo', 'stageYes', 'stageNo']);
    check('stage ask: plain words only: never "helper", "desktop app" or a check code in the trigger, the question or the lines',
      await p.evaluate(() => /helper|desktop app|\bM\d{1,2}\b|ask_stage|asana_writes/i.test(document.getElementById('stageAskHost').textContent + document.getElementById('stageLineHost').textContent)), false);
    await p.keyboard.press('Escape');
    check('stage ask: keyboard: Escape at the confirm step closes it all and sends nothing', [await isOpen(p), await focusId(p), t.asks.length], [false, 'stageAskBtn', 0]);
    await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    await p.waitForSelector('#stageLine');
    check('stage ask: keyboard: Tab to Yes and Enter sends it', t.asks, [{ p_id: 'p1', p_move: 'withdrawn' }]);
    await t.ctx.close();
    check('stage ask: plain words in every sentence the file holds', await (async () => { const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'assets', 'js', 'job-page', 'stage-ask.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      return (src.match(/'(?:[^'\\\n]|\\.)*'/g) || []).filter(s => / /.test(s) && /helper|desktop app|\bDE\b|\bM\d{1,2}\b/i.test(s)); })(), []);

    /* --- a phone: a sheet from the bottom, in a modal dialog --- */
    t = await see(null, { phone: true }); p = t.page;
    check('stage ask: phone: the trigger is in the Stages and dates card\'s header, at least 44px to tap', await p.evaluate(() => { const b = document.getElementById('stageAskBtn'); return [!!b.closest('#stagesCard .card-h'), b.getBoundingClientRect().height >= 44, document.documentElement.scrollWidth <= window.innerWidth]; }), [true, true, true]);
    await p.click('#stageAskBtn');
    check('stage ask: phone: a tap opens a sheet at the bottom of the screen in a modal dialog, the full width, with nothing scrolling sideways',
      await p.evaluate(() => { const d = document.getElementById('stageSheet'), r = d.getBoundingClientRect(), cs = getComputedStyle(d);
        return [d.tagName, d.open, d.matches(':modal'), cs.position, Math.round(r.left), Math.round(r.width) === window.innerWidth, Math.abs(r.bottom - window.innerHeight) <= 1, r.top > window.innerHeight / 3, document.documentElement.scrollWidth <= window.innerWidth]; }),
      ['DIALOG', true, true, 'fixed', 0, true, true, true, true]);
    check('stage ask: phone: the heading asks why the listing is off the market, at 16px', [await text(p, '#stageSheetH'), await p.$eval('#stageSheetH', h => getComputedStyle(h).fontSize)], ['Why is ' + NAME + ' coming off the market?', '16px']);
    check('stage ask: phone: the moves are plain text rows, 17px, 56px tall, hairlines between, no fill, and Cancel is the last row',
      [await rowsOf(p), await p.$$eval('#stageSheet .sa-row', b => b.map(x => { const cs = getComputedStyle(x); return [cs.fontSize, Math.round(x.getBoundingClientRect().height) >= 56, cs.backgroundColor, cs.borderTopWidth, cs.borderTopStyle, cs.borderRadius, cs.textAlign].join(); }))],
      [OFF3.concat(['Cancel']), Array(4).fill('17px,true,rgba(0, 0, 0, 0),1px,solid,0px,left')]);
    if (process.env.SHOTS) { await p.mouse.move(4, 4); await p.screenshot({ path: process.env.SHOTS + '/stage-ask-phone.png' }); }
    { const inside = [];
      for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); inside.push(await p.evaluate(() => !!document.activeElement.closest('#stageSheet'))); }
      await p.keyboard.press('Shift+Tab'); inside.push(await p.evaluate(() => !!document.activeElement.closest('#stageSheet')));
      check('stage ask: phone: the focus is trapped in the sheet', inside, Array(7).fill(true)); }
    await p.keyboard.press('Escape');
    check('stage ask: phone: Escape closes the sheet and the focus returns to the trigger', [await isOpen(p), await focusId(p)], [false, 'stageAskBtn']);
    await p.click('#stageAskBtn');
    await p.mouse.click(20, 20);
    check('stage ask: phone: a tap outside the sheet closes it and the focus returns to the trigger', [await isOpen(p), await focusId(p), t.asks.length], [false, 'stageAskBtn', 0]);
    await p.click('#stageAskBtn');
    await p.click('#stageSheetCancel');
    check('stage ask: phone: the Cancel row closes it', [await isOpen(p), await focusId(p)], [false, 'stageAskBtn']);
    await p.click('#stageAskBtn');
    await p.click('#stageAskMenu [data-stage-move="lost"]');
    check('stage ask: phone: the confirm step replaces the rows in the same sheet: an alertdialog, the focus on its sentence, Yes and Cancel side by side at 48px, nothing off the side',
      await p.evaluate(() => { const d = document.getElementById('stageSheet'), y = document.getElementById('stageYes').getBoundingClientRect(), n = document.getElementById('stageNo').getBoundingClientRect(), r = d.getBoundingClientRect();
        return [d.open && d.matches(':modal'), d.getAttribute('role'), document.activeElement.id, d.querySelectorAll('.sa-row').length, document.getElementById('stageConfirmText').textContent, document.getElementById('stageConfirmNote').textContent,
          [...d.querySelectorAll('button')].map(b => b.textContent.trim()), Math.round(y.height) >= 48 && Math.round(n.height) >= 48, Math.abs(y.top - n.top) <= 1 && n.left >= y.right, Math.abs(r.bottom - window.innerHeight) <= 1, n.right <= window.innerWidth && document.documentElement.scrollWidth <= window.innerWidth]; }),
      [true, 'alertdialog', 'stageConfirmText', 0, 'We lost ' + NAME + '.' + WILL, NOTE, ['Yes, we lost it', 'Cancel'], true, true, true, true]);
    if (process.env.SHOTS) { await p.mouse.move(4, 4); await p.screenshot({ path: process.env.SHOTS + '/stage-ask-confirm-phone.png' }); }
    await p.click('#stageYes');
    await p.waitForSelector('#stageLine');
    check('stage ask: phone: Yes sends the one ask, the sheet goes and the line is under the name', [t.asks, await isOpen(p), /^Avery marked it lost at/.test(await text(p, '#stageLine')), await focusId(p)], [[{ p_id: 'p1', p_move: 'lost' }], false, true, 'stageAskBtn']);
    check('stage ask: phone: no page errors', t.errors, []);
    await t.ctx.close();
    if (process.env.SHOTS) {
      t = await see(); p = t.page;
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.evaluate(() => document.getElementById('stagesCard').scrollIntoView({ block: 'center' }));
      await p.click('#stageAskBtn');
      await p.mouse.move(4, 4);
      await p.screenshot({ path: process.env.SHOTS + '/stage-ask-desktop.png' });
      await t.ctx.close();
    }

    /* ---------- how did the pitch go (0072) ---------- */
    {
      const A = Object.assign({}, rowsFor().properties[0].asana, { section: '🟠 Leads', status: 'Lead', checklist: [], permalink: 'https://app.asana.com/0/1/2' }), BK = SW('on+back');
      const pit = over => Object.assign({ stage: 'Pitch', asana: A }, over || {}), link = pg => pg.$eval('#moveOn', e => e.getClientRects().length > 0).catch(() => null);
      const T = 'How did the pitch go?', ctl = async (o, extra) => { const x = await see(o, extra), r = [(await has(x.page, '#stageAskBtn')) ? await text(x.page, '#stageAskBtn') : null, await link(x.page)], e = x.errors.slice(); await x.ctx.close(); return e.length ? e : r; };
      check('pitch: the question is there for the owner and New York\'s ops manager, in place of the link to Asana; for an agent or another market\'s ops manager it is not', [await ctl({ prop: pit(), sw: BK }), await ctl({ prop: pit(), sw: BK, who: OPS }), (await ctl({ prop: pit(), sw: BK, who: AGENT }))[0], (await ctl({ prop: pit(), sw: BK, who: Object.assign({}, OPS, { market: 'NJ', markets: ['NJ'] }) }))[0]], [[T, false], [T, false], null, null]);
      const local = n => { const d = new Date(real + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
      const headed = async (n, more) => { const x = await see({ prop: pit({ milestones: Object.assign({ pitchedOn: { on: local(n), planned: n > 0 } }, more || {}) }), sw: BK }), r = await text(x.page, '#stagesCard h2') + ' | ' + await text(x.page, '#nextTile'); const day = await x.page.evaluate(s => window.GVC_WS.fmtDay(s), local(n)); await x.ctx.close(); return r.replace(day, 'DAY'); };
      check('pitch: its heading says on a day still to come, today, or since a day gone by, and what is next is never the same day again', [await headed(5), await headed(0), await headed(-5)], ['Pitch on DAY | Next: Prep', 'Pitch today | Next: Prep', 'Pitch since DAY | Next: Prep']);
      check('pitch: a later date is still what is next', /^Pitch on DAY \| Next: Est\. listing, /.test(await headed(5, { estListingOn: { on: local(30), planned: true } })), true);
      check('pitch: when "We won it" can\'t be done here the link to Asana stays; with the switch off there is only the link, and with the app gone quiet the question is there, shut, beside the link', [await ctl({ prop: pit(), sw: SW('on') }), await ctl({ prop: pit(), sw: SW('off') }), await ctl({ prop: pit(), sw: SW('on+back', { checked_at: iso(real - 16 * 60e3) }) })], [[T, true], [null, true], [T, true]]);
      t = await see({ prop: pit(), sw: BK }); p = t.page; await p.click('#stageAskBtn');
      const sheet = [await text(p, '#stageSheetH'), await rowsOf(p), (await covers(p))[3]];
      if (process.env.SHOTS) await p.locator('#stagesCard').screenshot({ path: process.env.SHOTS + '/pitch-ask.png' });
      await p.click('[data-stage-move="won"]');
      check('pitch: its three answers, and what winning it does', [sheet, await text(p, '#stageConfirmText'), await has(p, '#stageConfirmNote'), await text(p, '#stageYes'), await focusId(p)],
        [['How did the pitch for ' + NAME + ' go?', ['We won it', 'We didn\'t get it', 'It was added by mistake', 'Cancel'], []], 'We won ' + NAME + '. It goes to In Prep to List. Asana adds its checklist and emails the team.', 0, 'Yes, we won it', 'stageConfirmText']);
      await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('pitch: won: one ask, and it says Asana is updating, never that it is done', [t.asks.map(x => x.p_move), await has(p, '#stageAskBtn'), await link(p), await focusId(p), /^Owner said we won it at .* Asana is updating\.$|^Avery said we won it at .* Asana is updating\.$/.test(await text(p, '#stageLine')), t.errors], [['won'], 0, false, 'stageLine', true, []]);
      await t.ctx.close();
      t = await see({ prop: pit(), sw: SW('on') }); p = t.page; await p.click('#stageAskBtn');
      const only = await rowsOf(p); await p.click('[data-stage-move="pitch-lost"]');
      check('pitch: without "We won it" on offer it still asks first; losing it says it is archived and nobody is emailed', [only, await text(p, '#stageConfirmText')], [['We didn\'t get it', 'It was added by mistake', 'Cancel'], 'We didn\'t get ' + NAME + '. It is archived here.' + WILL]);
      await t.ctx.close();
      const nj = await see({ prop: pit({ market: 'NJ', asana: Object.assign({}, A, { checklist: [{ block: null, steps: [{ name: 'Attach Image to Listing Task for Board View', done: false }] }] }) }), sw: SW('on+back', { kind: 'stage-write-nj' }) }); await pick(nj.page, 'won');
      check('pitch: New Jersey\'s one picture step is not called a checklist', /two/.test(await text(nj.page, '#stageConfirmText')), false); await nj.ctx.close();
      const asked = async w => { const x = await see({ prop: pit(), sw: BK, writes: [w] }), r = [await has(x.page, '#stageAskBtn'), await link(x.page)]; await x.ctx.close(); return r; };
      check('pitch: once answered neither answer nor the link to Asana is offered, whichever it was, until it lands; ten minutes on, or after a failure, it asks again', [await asked(wr('pitch-lost', 'done')), await asked(wr('won', 'waiting')), await asked(wr('pitch-lost', 'done', { asked_at: iso(real - 20 * 60e3), done_at: iso(real - 19 * 60e3) })), await asked(wr('won', 'failed', { error: 'x' }))], [[0, false], [0, false], [1, false], [1, false]]);
      { const x = await see({ prop: { stage: 'Prep', asana: A }, sw: BK, writes: [wr('won', 'done')] }); check('pitch: once it is In Prep the link to Asana is back', await link(x.page), true); await x.ctx.close(); }
      const said = async (stage, w) => { const x = await see({ prop: pit({ stage }), sw: BK, writes: [w] }), r = [await text(x.page, '#stageLine'), await has(x.page, '#stageRetry')]; await x.ctx.close(); return r; };
      check('pitch: moved by someone else meanwhile; a loss that failed can be asked again; once it is archived no line is left', [await said('Pitch', wr('won', 'failed', { error: 'it has already been moved in Asana' })), (await said('Pitch', wr('pitch-lost', 'failed', { error: 'Asana couldn\'t be reached' })))[1], await said('Archived', wr('pitch-lost', 'done', { done_at: iso(real - 60e3) }))],
        [['It has already been moved in Asana. Nothing changed. Try again', 1], 1, [null, 0]]);
      /* an open pitch is answered with "How did the pitch go?": no Archive beside it, until its task is gone; one whose task was removed is not called lost */
      { const x = await see({ prop: pit(), sw: BK }), gone = await see({ prop: pit({ asana: Object.assign({}, A, { gone: iso(real - 60e3) }) }), sw: BK }), rem = await see({ prop: pit({ stage: 'Archived', stage_source: 'Asana', asana: Object.assign({}, A, { gone: iso(real - 60e3) }) }), sw: BK });
        check('pitch: no Archive on an open one, one when its task is gone, and a removed one says so', [await has(x.page, '#archive'), await has(gone.page, '#archive'), await rem.page.evaluate(() => [...document.querySelectorAll('.pill')].map(e => e.textContent)), x.errors, rem.errors], [0, 1, ['Archived · removed in Asana'], [], []]);
        await x.ctx.close(); await gone.ctx.close(); await rem.ctx.close(); }
      /* added by mistake, and the way back (0074) */
      const G = Object.assign({}, A, { section: '🪦 Graveyard', status: 'Graveyard' }), arch = (o, a) => pit(Object.assign({ stage: 'Archived', stage_source: 'Asana', milestones: { pitchedOn: { on: '2026-12-01', planned: false } }, asana: Object.assign({}, G, a || {}) }, o || {}));
      t = await see({ prop: pit({ drive_folder: 'x/y' }), sw: BK }); p = t.page; await p.click('#stageAskBtn'); await p.click('[data-stage-move="pitch-mistake"]');
      const mis = [await text(p, '#stageConfirmText'), await text(p, '#stageYes')]; await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('pitch by mistake: it says it is archived, nothing is deleted and the folder stays; one ask', [mis, t.asks.map(x => x.p_move), t.errors], [[NAME + ' was added by mistake. It is archived here and nothing is deleted. In a few minutes the same home can be added again. Its folder and files stay where they are.' + WILL, 'Yes, it was a mistake'], ['pitch-mistake'], []]);
      await t.ctx.close();
      t = await see({ prop: arch({}, { offWhy: 'mistake', offWhyAt: iso(real - 60e3) }), sw: BK }); p = t.page;
      const pill = await p.evaluate(() => [...document.querySelectorAll('.pill')].map(e => e.textContent)), btn = await text(p, '#stageAskBtn'); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/pitch-mistake.png' });
      await p.click('#stageAskBtn'); if (process.env.SHOTS) await p.locator('#stagesCard').screenshot({ path: process.env.SHOTS + '/pitch-back.png' }); const back = [await text(p, '#stageConfirmText'), await text(p, '#stageYes')]; await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('pitch by mistake: its page says so, has no Restore, and brings it back, saying first that Asana may tell people', [pill, btn, await has(p, '#archive'), back, t.asks.map(x => x.p_move), t.errors], [['Archived · added by mistake'], 'Bring the pitch back', 0, [NAME + ' is a pitch again. Its task goes back to Leads in Asana, and Asana may add teammates to it and email them.', 'Yes, bring it back'], ['pitch-back'], []]);
      await t.ctx.close();
      check('pitch back: a lost one too, for the owner and the ops manager; never an agent, one Matt archived, one that was listed, or with the first word alone', [(await ctl({ prop: arch(), sw: BK }))[0], (await ctl({ prop: arch(), sw: BK, who: OPS }))[0], (await ctl({ prop: arch(), sw: BK, who: AGENT }))[0], (await ctl({ prop: arch({ stage_source: 'Matt' }), sw: BK }))[0], (await ctl({ prop: arch({ milestones: { listedOn: { on: '2026-01-01', planned: false } } }), sw: BK }))[0], (await ctl({ prop: arch(), sw: SW('on') }))[0]], ['Bring the pitch back', 'Bring the pitch back', null, null, null, null]);
      // a pitch Asana made without its point person: New York's ops manager adds them here, and the save is what queues the write to Asana
      const bare = pit({ asana: Object.assign({}, A, { pointPerson: null }) }); bare.core = Object.assign({}, rowsFor().properties[0].core); delete bare.core.agentIds; delete bare.core.agentsConfirmed; delete bare.core.suggestedAgentIds;
      t = await see({ prop: bare, sw: BK, who: OPS }); p = t.page; const asks = await text(p, '#agentsBtn'); if (!(await p.isVisible('#agChange'))) await p.click('#agentsBtn'); await p.click('#agChange'); await p.click('#agentsCard [data-add="jonathan-conlon"]'); await p.click('#agSave'); await settle(p);
      check('pitch: with no point person its page asks for one, and the ops manager can add them', [asks, t.saves.map(x => x.p_set.core.agentIds), t.errors], ['Add the agents', [['jonathan-conlon']], []]); await t.ctx.close();
      if (process.env.SHOTS) { t = await see({ prop: pit(), sw: BK }); await t.page.setViewportSize({ width: 390, height: 844 }); await t.page.reload(); await t.page.waitForSelector('#stageAskBtn'); await t.page.screenshot({ path: process.env.SHOTS + '/pitch-page-390.png' }); await t.page.click('#stageAskBtn'); await t.page.waitForTimeout(400); await t.page.screenshot({ path: process.env.SHOTS + '/pitch-ask-390.png' }); await t.ctx.close(); }
    }

    /* ---------- R3c (D165): Bring it back, and the deal that fell through: behind the switch word "on+back" ---------- */
    {
      const BK = SW('on+back'), A0 = Object.assign({}, rowsFor().properties[0].asana, { checklist: [] });   // (no open step unless a test gives one)
      const grave = over => ({ stage: 'Off market', asana: Object.assign({}, A0, { section: '🪦 Graveyard', status: 'Graveyard', offWhy: 'lost' }, over || {}) });
      const deal = (stage, over) => Object.assign({ stage, asana: A0 }, over || {});
      const ctl = async (o, extra) => { const x = await see(o, extra); const r = [(await has(x.page, '#stageAskBtn')) ? await text(x.page, '#stageAskBtn') : null, await has(x.page, '#stageBringBack'), await has(x.page, '#stageLine')]; const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : r; };
      const QUIET = ['Off market', 'Accepted offer', 'In contract'];
      const T_OFF = 'Take it off the market', T_BACK = 'Bring it back', T_DEAL = 'Did the deal fall through?', T_APP = 'Did the application fall through?';

      check('R3c: with on+back the trigger says what it does by stage: Take it off the market, Bring it back, The deal fell through (and, for a rental, Application fell through); and no quiet line where a control is',
        [await ctl({ sw: BK }), await ctl({ prop: grave(), sw: BK }), await ctl({ prop: deal('Accepted offer'), sw: BK }), await ctl({ prop: deal('In contract'), sw: BK }), await ctl({ prop: deal('In contract', { kind: 'rental' }), sw: BK }), await ctl({ prop: deal('Accepted offer', { kind: 'rental' }), sw: BK })],
        [[T_OFF, 0, 0], [T_BACK, 0, 0], [T_DEAL, 0, 0], [T_DEAL, 0, 0], [T_APP, 0, 0], [T_APP, 0, 0]]);
      check('R3c: the switch table: at "on" the take-off shows and nothing new (Off market and the deal stages show the quiet line, no control); off or missing shows no control at all and the quiet line where it applies; the app gone quiet shows the control, shut, with its own reason and no second line',
        [await ctl({ sw: SW('on') }), await ctl({ prop: grave(), sw: SW('on') }), await ctl({ prop: deal('In contract'), sw: SW('on') }), await ctl({ prop: grave(), sw: SW('on+back', { checked_at: iso(real - 16 * 60e3) }) }), await ctl({ prop: grave(), sw: SW('off') }), await ctl({ prop: grave(), sw: null }),
          await ctl({ sw: SW('on+back', { checked_at: iso(real - 16 * 60e3) }) }), await ctl({ prop: grave(), sw: SW('on+back', { ok: false }) })],
        [[T_OFF, 0, 0], [null, 1, 0], [null, 1, 0], [T_BACK, 0, 0], [null, 1, 0], [null, 1, 0], [T_OFF, 0, 0], [null, 1, 0]]);
      check('R3c: a bring-back needs the stored section to be the Graveyard: an Off market listing whose section is not shows the quiet line and no control; so does a completed task; a completed Live listing shows neither',
        [await ctl({ prop: grave({ section: '🟢 Active' }), sw: BK }), await ctl({ prop: grave({ completed: true }), sw: BK }), await ctl({ prop: deal('In contract', { asana: Object.assign({}, A0, { completed: true }) }), sw: BK }), await ctl({ prop: { asana: Object.assign({}, A0, { completed: true }) }, sw: BK }), await ctl({ prop: { stage: 'Prep', asana: Object.assign({}, A0, { completed: true }) }, sw: BK })],
        [[null, 1, 0], [null, 1, 0], [null, 1, 0], [null, 0, 0], [null, 0, 0]]);
      check('R3c: the quiet line also shows for a listing with an app.asana.com link, never beside a line under the name: a failed take-off row on an Off market listing shows its line and no quiet line',
        await (async () => { const x = await see({ prop: grave(), sw: SW('on'), writes: [wr('lost', 'failed', { error: 'x' })] }); const r = [await has(x.page, '#stageLine'), await has(x.page, '#stageBringBack')]; await x.ctx.close(); return r; })(), [1, 0]);

      // the sheet for a bring-back: two rows, where it was first and marked; neither marked when it is not known
      const sheet = async o => { const x = await see(o); await x.page.click('#stageAskBtn'); const r = [await text(x.page, '#stageSheetH'), await rowsOf(x.page), await focusId(x.page)]; await x.ctx.close(); return r; };
      const H = 'Where does ' + NAME + ' go back to?';
      check('R3c: Bring it back asks where, with both targets; the row for the stage it left comes first and ends (where it was); neither is marked when unknown',
        [await sheet({ prop: grave({ offFrom: 'Live' }), sw: BK }), await sheet({ prop: grave({ offFrom: 'Prep' }), sw: BK }), await sheet({ prop: grave(), sw: BK }), await sheet({ prop: grave({ offFrom: 'Sold' }), sw: BK })],
        [[H, ['Back to Active (where it was)', 'Back to In Prep to List', 'Cancel'], 'back-active'], [H, ['Back to In Prep to List (where it was)', 'Back to Active', 'Cancel'], 'back-prep'], [H, ['Back to Active', 'Back to In Prep to List', 'Cancel'], 'back-active'],
          [H, ['Back to Active', 'Back to In Prep to List', 'Cancel'], 'back-active']]);
      // the confirm sentences: their own, never WILL; the two-sets sentence only with an open step
      const OPEN = [{ block: 'Prep', steps: [{ name: 'Photos', done: true }, { name: 'Floorplan', done: false }] }], SHUT = [{ block: 'Prep', steps: [{ name: 'Photos', done: true }] }];
      const conf = async (o, move) => { const x = await see(o); await pick(x.page, move); const r = [await text(x.page, '#stageConfirmText'), await text(x.page, '#stageConfirmNote'), await text(x.page, '#stageYes')]; await x.ctx.close(); return r; };
      const BA = NAME + ' goes back to Active. Asana adds no new checklist.', BP = NAME + ' goes back to In Prep to List. Asana rebuilds its checklist and emails the team.', TWO = ' It still has open steps from the old checklist, so there will be two checklists. Nothing here removes the old one.';
      check('R3c: the bring-back confirm sentences and Yes: their own words, no WILL, and the note about Elliman\'s site',
        [await conf({ prop: grave(), sw: BK }, 'back-active'), await conf({ prop: grave(), sw: BK }, 'back-prep')], [[BA, NOTE, 'Yes, bring it back'], [BP, NOTE, 'Yes, bring it back']]);
      check('R3c: the two-sets sentence appears with at least one open step in the stored checklist, and not with none done-only or none at all',
        [await conf({ prop: grave({ checklist: OPEN }), sw: BK }, 'back-active'), await conf({ prop: grave({ checklist: SHUT }), sw: BK }, 'back-active'), await conf({ prop: grave({ checklist: [] }), sw: BK }, 'back-prep'), await conf({ prop: grave({ checklist: OPEN }), sw: BK }, 'back-prep')].map(x => x[0]),
        [BA, BA, BP, BP + TWO]);
      const dated = (on, more) => grave(Object.assign({ checklist: OPEN, fields: Object.assign({ '🗓️ Exclusive Date': on }, more || {}) }));
      check('R11: Back to In Prep says a checklist comes only when one will: with the exclusive date filled in, or a New Development, none does; with it empty, or not read, today\'s sentence',
        [await conf({ prop: dated('2026-11-02'), sw: BK }, 'back-prep'), await conf({ prop: dated(null, { 'ℹ️ Property Type': 'New Development' }), sw: BK }, 'back-prep'), await conf({ prop: dated(null), sw: BK }, 'back-prep')].map(x => x[0]),
        [NAME + ' goes back to In Prep to List. Asana adds no new checklist.', NAME + ' goes back to In Prep to List. Asana adds no new checklist.', BP + TWO]);
      check('R11: the quiet line the same: nothing about a checklist when none will come, and only of In Prep to List when one will', await (async () => { const out = []; for (const on of ['2026-11-02', null]) { const x = await see({ prop: dated(on), sw: SW('off') }); out.push(await text(x.page, '#stageBringBack')); await x.ctx.close(); } return out; })(),
        ['To bring it back, move it in Asana.', 'To bring it back, move it in Asana. Moved to In Prep to List, it gets a new checklist and the team is emailed.']);
      // fell through: opens straight on the confirm step
      const FT = 'The deal on ' + NAME + ' fell through. It goes back to Active. Asana adds no new checklist.';
      const FTR = 'The application on ' + NAME + ' fell through. It goes back to Active. Asana adds no new checklist.';
      t = await see({ prop: deal('In contract'), sw: BK }); p = t.page;
      await p.click('#stageAskBtn');
      check('R3c: The deal fell through opens straight on its confirm step (one move, no list): an alertdialog, the focus on the sentence, Yes and Cancel; the sentence is its own and never WILL',
        [await isOpen(p), await has(p, '#stageAskMenu'), await p.$eval('#stageSheet', d => d.getAttribute('role')), await focusId(p), await text(p, '#stageConfirmText'), await text(p, '#stageConfirmNote'), await text(p, '#stageYes'), await text(p, '#stageNo'), t.asks.length],
        [true, 0, 'alertdialog', 'stageConfirmText', FT, NOTE, 'Yes, the deal fell through', 'Cancel', 0]);
      await p.click('#stageNo');
      check('R3c: Cancel there closes the sheet and the focus returns to the trigger; nothing was sent', [await isOpen(p), await focusId(p), t.asks.length], [false, 'stageAskBtn', 0]);
      await p.click('#stageAskBtn'); await p.keyboard.press('Escape');
      check('R3c: Escape closes it the same way', [await isOpen(p), await focusId(p)], [false, 'stageAskBtn']);
      await p.click('#stageAskBtn'); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('R3c: Yes sends the one ask for deal-fell-through and the line says what was done; no control and no quiet line follow while it waits',
        [t.asks, /^Avery marked the deal as fallen through at \d{1,2}:\d{2} (am|pm)\. Asana is updating\.$/.test(await text(p, '#stageLine')), await has(p, '#stageAskBtn'), await has(p, '#stageBringBack')], [[{ p_id: 'p1', p_move: 'deal-fell-through' }], true, 0, 0]);
      check('R3c: no page errors (fell through)', t.errors, []);
      await t.ctx.close();
      check('R3c: a rental: the sentence, the Yes and the waiting line say application', await (async () => { const x = await see({ prop: deal('Accepted offer', { kind: 'rental' }), sw: BK }); await x.page.click('#stageAskBtn');
        const r = [await text(x.page, '#stageConfirmText'), await text(x.page, '#stageYes')]; await x.page.click('#stageYes'); await x.page.waitForSelector('#stageLine'); r.push(/^Avery marked the application as fallen through at /.test(await text(x.page, '#stageLine'))); await x.ctx.close(); return r; })(),
        [FTR, 'Yes, it fell through', true]);
      // a bring-back, picked and sent
      t = await see({ prop: grave({ offFrom: 'Prep' }), sw: BK }); p = t.page;
      await pick(p, 'back-prep'); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('R3c: Yes sends the one ask for the chosen target; the waiting line says it, and nothing else is drawn for it', [t.asks, /^Avery brought it back to In Prep to List at \d{1,2}:\d{2} (am|pm)\. Asana is updating\.$/.test(await text(p, '#stageLine')), await has(p, '#stageAskBtn'), await has(p, '#stageBringBack'), await has(p, '#stageRetry')],
        [[{ p_id: 'p1', p_move: 'back-prep' }], true, 0, 0, 0]);
      check('R3c: no page errors (bring back)', t.errors, []);
      await t.ctx.close();
      // the page reads one stage row only
      t = await see({ prop: grave(), sw: BK });
      check('R3c: the page reads the listing\'s newest stage row only (every stage read says limit=1, one per load of the page) and the switch once per load', [t.urls.filter(u => /^asana_writes.*field=eq\.stage/.test(u)).length === t.urls.filter(u => /^sync_state\?kind=in\.\(stage-write,/.test(u)).length, t.urls.filter(u => /^asana_writes.*field=eq\.stage/.test(u) && !/limit=1(&|$)/.test(u)).length, t.urls.filter(u => /asana_writes/.test(u)).length === t.reads.filter(r => r === 'GET asana_writes').length], [true, 0, true]);
      await t.ctx.close();

      // the in-flight rule: the newest row the page has
      const OLDMIN = m => iso(real - m * 60e3);
      check('R3c: no control while a row waits or works under 10 minutes, or a one-move control (the deal) after its own move was done under 10 minutes ago (done_at, else asked_at); the line shows instead and no quiet line; after a done bring-back the other target is still offered (the writer then refuses it), and a finished take-off, a failed row or an old row leave the control',
        [await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'waiting')] }), await ctl({ prop: grave(), sw: BK, writes: [wr('back-prep', 'working')] }), await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'done', { done_at: OLDMIN(1) })] }),
          await ctl({ prop: grave(), sw: BK, writes: [wr('lost', 'done', { done_at: OLDMIN(1) })] }), await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'failed', { error: 'x' })] }), await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'done', { asked_at: OLDMIN(12), done_at: OLDMIN(11) })] }),
          await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'done', { asked_at: OLDMIN(12), done_at: OLDMIN(2) })] }), await ctl({ prop: grave(), sw: BK, writes: [wr('back-active', 'done', { asked_at: OLDMIN(3), done_at: null })] }),
          await ctl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'waiting')] }), await ctl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'done', { done_at: OLDMIN(1) })] }), await ctl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'done', { asked_at: OLDMIN(12), done_at: OLDMIN(2) })] }),
          await ctl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'failed', { error: 'x' })] })],
        [[null, 0, 1], [null, 0, 1], [T_BACK, 0, 1], [T_BACK, 0, 0], [T_BACK, 0, 1], [T_BACK, 0, 0], [T_BACK, 0, 1], [T_BACK, 0, 1], [null, 0, 1], [null, 0, 1], [null, 0, 1], [T_DEAL, 0, 1]]);
      // the done line for a new move
      const doneLine = async (o) => { const x = await see(o); const r = [await text(x.page, '#stageLine'), await has(x.page, '#stageRetry')]; await x.ctx.close(); return r; };
      const MOVED_AT = /^Moved in Asana at \d{1,2}:\d{2} (am|pm)\. This page catches up in a few minutes\.$/;
      check('R3c: a done new move says only "Moved in Asana at <time>. This page catches up in a few minutes." (done_at, else asked_at), with no Try again, until the stage first equals the move\'s target; the plain take-off done line is unchanged',
        [(await doneLine({ prop: grave(), sw: BK, writes: [wr('back-active', 'done', { done_at: OLDMIN(1) })] })).map((x, i) => i ? x : MOVED_AT.test(x)), (await doneLine({ prop: grave(), sw: BK, writes: [wr('back-prep', 'done', { asked_at: OLDMIN(3), done_at: null })] })).map((x, i) => i ? x : MOVED_AT.test(x)),
          await doneLine({ prop: Object.assign({ stage: 'Live' }), sw: BK, writes: [wr('back-active', 'done', { done_at: OLDMIN(1) })] }), await doneLine({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'done', { done_at: OLDMIN(1) })] }).then(x => [MOVED_AT.test(x[0]), x[1]]),
          await doneLine({ prop: grave(), sw: BK, writes: [wr('lost', 'done', { done_at: OLDMIN(1) })] })],
        [[true, 0], [true, 0], [null, 0], [true, 0], [null, 0]]);
      check('R3c: the plain take-off done line is unchanged on a Live listing', (await doneLine({ sw: BK, writes: [wr('lost', 'done', { done_at: OLDMIN(1) })] })), [DONE, 0]);

      // failed lines: moved and notGrave are read for themselves, awayMaybe has no "Nothing changed"; Try again by the loud rule
      const fl = async (o) => { const x = await see(o); const r = [await text(x.page, '#stageLine'), await has(x.page, '#stageRetry'), (await has(x.page, '#stageAskBtn')) ? 1 : 0]; await x.ctx.close(); return r; };
      check('R3c: a failed bring-back: its reason, "Nothing changed" only when nothing was written; Try again only while that same move is offered right now',
        [await fl({ prop: grave(), sw: BK, writes: [wr('back-active', 'failed', { error: 'it is not in Asana\'s Graveyard any more' })] }), await fl({ prop: grave(), sw: BK, writes: [wr('back-active', 'failed', { error: 'Asana did not answer. Check Asana' })] }),
          await fl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'failed', { error: 'it has already been moved in Asana' })] }), await fl({ prop: deal('In contract'), sw: BK, writes: [wr('deal-fell-through', 'failed', { error: 'the Asana task is marked complete' })] }),
          await fl({ prop: grave(), sw: BK, writes: [wr('back-prep', 'failed', { error: 'that change is switched off right now. Change it in Asana' })] })],
        [['It is not in Asana\'s Graveyard any more. Nothing changed. Check where it is in Asana. Try again', 1, 1], ['Asana did not answer, so the move may or may not have happened. Check Asana before trying again. Try again', 1, 1], ['It has already been moved in Asana. Nothing changed. Try again', 1, 1],
          ['Asana could not be updated: the Asana task is marked complete. Nothing changed. Try again', 1, 1], ['Asana could not be updated: that change is switched off right now. Change it in Asana. Nothing changed. Try again', 1, 1]]);
      check('R3c: no Try again for a failed loud row when the stage has left its start, the task is complete, the switch is only on, or the move is not offered; a failed take-off row has none on a completed task',
        [await fl({ sw: BK, writes: [wr('back-active', 'failed', { error: 'x' })] }), await fl({ prop: grave({ completed: true }), sw: BK, writes: [wr('back-active', 'failed', { error: 'x' })] }), await fl({ prop: grave(), sw: SW('on'), writes: [wr('back-active', 'failed', { error: 'x' })] }),
          await fl({ prop: grave({ section: '🟢 Active' }), sw: BK, writes: [wr('back-active', 'failed', { error: 'x' })] }), await fl({ prop: { asana: Object.assign({}, A0, { completed: true }) }, sw: BK, writes: [wr('lost', 'failed', { error: 'x' })] }),
          await fl({ prop: { stage: 'Prep' }, sw: SW('on'), writes: [wr('lost', 'failed', { error: 'x' })] })].map(x => [x[1], x[2]]),
        [[0, 1], [0, 0], [0, 0], [0, 0], [0, 0], [1, 1]]);

      // ask_stage's refusals, in plain words
      const refused = async (o, move, msg) => { const x = await see(o, { askFail: msg }); if (move) await pick(x.page, move); else await x.page.click('#stageAskBtn'); await x.page.click('#stageYes'); await settle(x.page);
        const r = await text(x.page, '#stageMsg'); await x.ctx.close(); return r; };
      const rb = { prop: grave(), sw: BK }, rd = { prop: deal('In contract'), sw: BK };
      check('R3c: ask_stage refusals for a loud move in plain words: busy reads "This listing was just moved. Check Asana, and try again in ten minutes if it still looks wrong." when the page had no waiting row; the others as before',
        [await refused(rb, 'back-active', 'busy'), await refused(rd, null, 'busy'), await refused(rb, 'back-prep', 'switched off'), await refused(rd, null, 'too many'), await refused(rd, null, 'not from this stage'), await refused(rb, 'back-active', 'not this listing'), await refused(rb, 'back-active', 'bad move'), await refused(rd, null, 'weird'), await refused({ sw: BK }, 'lost', 'busy')],
        ['This listing was just moved. Check Asana, and try again in ten minutes if it still looks wrong.', 'This listing was just moved. Check Asana, and try again in ten minutes if it still looks wrong.', 'This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.', 'That is ten changes in an hour. Try again later, or change it in Asana.', 'This listing has moved on since the page loaded. Reload the page.',
          'This listing cannot be changed here. Change it in Asana.', 'This listing cannot be changed here. Change it in Asana.', 'The change did not go through. Try again.', 'Asana is being updated for this listing right now. Try again in a few minutes.']);

      // who sees it: the same people as the take-off; an agent and marketing nothing
      check('R3c: an admin and a New York ops manager get the same controls; marketing and an agent get no control and no quiet line',
        [await ctl({ prop: grave(), sw: BK, who: ADMIN }), await ctl({ prop: grave(), sw: BK, who: OPS }), await ctl({ prop: grave(), sw: BK, who: MKT }), await ctl({ prop: grave(), sw: BK, who: AGENT }), await ctl({ prop: deal('In contract'), sw: BK, who: AGENT })],
        [[T_BACK, 0, 0], [T_BACK, 0, 0], [null, 0, 0], [null, 0, 0], [null, 0, 0]]);
      check('R3c: not for a buy side, a listing with no task, or a development', [await ctl({ prop: Object.assign(grave(), { side: 'buy' }), sw: BK }), await ctl({ prop: Object.assign(grave(), { asana_gid: null }), sw: BK })], [[null, 0, 0], [null, 0, 0]]);

      // View as: the same function as the real control, with the real switch, stage, section and completed state; only the previewed person and the in-flight rule differ
      const AS = () => sessionStorage.setItem('gvc.viewas', 'ops-nyc');
      const va = async (o) => { const x = await see(o, { init: AS }); const r = [(await has(x.page, '#stageAskBtn')) ? await x.page.$eval('#stageAskBtn', b => [b.disabled, b.textContent]) : null, await has(x.page, '#stageAskPreview'), await has(x.page, '#stageBringBack'), await has(x.page, '#stageSheet')]; await x.ctx.close(); return r; };
      check('R3c: View as draws what the real control would, disabled with Preview only: Bring it back, The deal fell through, Application fell through, Take it off the market',
        [await va({ prop: grave(), sw: BK }), await va({ prop: deal('In contract'), sw: BK }), await va({ prop: deal('Accepted offer', { kind: 'rental' }), sw: BK }), await va({ sw: BK })],
        [[[true, 'Bring it back'], 1, 0, 0], [[true, 'Did the deal fall through?'], 1, 0, 0], [[true, 'Did the application fall through?'], 1, 0, 0], [[true, 'Take it off the market'], 1, 0, 0]]);
      check('R3c: View as shows the quiet line where the real viewer would (switch at on, off, a completed task, an Off market listing outside the Graveyard) and never a disabled Bring it back the real viewer could not see; with the app gone quiet, the same shut control the real viewer has',
        [await va({ prop: grave(), sw: SW('on') }), await va({ prop: grave(), sw: SW('on+back', { checked_at: iso(real - 16 * 60e3) }) }), await va({ prop: grave(), sw: SW('off') }), await va({ prop: grave({ completed: true }), sw: BK }), await va({ prop: grave({ section: '🟢 Active' }), sw: BK }), await va({ prop: deal('In contract'), sw: SW('on') })],
        [0, 1, 2, 3, 4, 5].map(i => [i === 1 ? [true, 'Bring it back'] : null, 0, i === 1 ? 0 : 1, 0]));
      check('R3c: View as ignores only the in-flight rule: a waiting row still shows the disabled control; and Try again there is disabled by the same rule',
        [await va({ prop: grave(), sw: BK, writes: [wr('back-active', 'waiting')] }), (await (async () => { const x = await see({ prop: grave(), sw: BK, writes: [wr('back-active', 'failed', { error: 'x' })] }, { init: AS }); const r = await x.page.$eval('#stageRetry', b => [b.disabled, b.hasAttribute('data-stage-move')]).catch(() => null); const a = x.asks.length; await x.ctx.close(); return [r, a]; })())],
        [[[true, 'Bring it back'], 1, 0, 0], [[true, false], 0]]);
      check('R3c: View as an agent draws nothing', await (async () => { const x = await see({ prop: grave(), sw: BK }, { init: () => sessionStorage.setItem('gvc.viewas', 'agent-nyc') }); const r = [await has(x.page, '#stageAskBtn'), await has(x.page, '#stageBringBack')]; await x.ctx.close(); return r; })(), [0, 0]);

      // plain words, and the walkthrough's targets are unchanged
      if (process.env.SHOTS) {   // screenshots (made-up rows, two pixels to the pixel): SHOTS=<folder> node scripts/test-job-page.js
        const shot = async (pg, name, sel) => { await pg.mouse.move(2, 2); await (sel ? pg.locator(sel).screenshot({ path: process.env.SHOTS + '/r3c-' + name + '.png' }) : pg.screenshot({ path: process.env.SHOTS + '/r3c-' + name + '.png' })); };
        const phone = async (o, steps, name) => { const x = await see(o, { phone: true }); await x.page.setViewportSize({ width: 390, height: 844 }); await x.page.evaluate(() => document.getElementById('stagesCard').scrollIntoView({ block: 'center' })); await steps(x.page); await shot(x.page, name); await x.ctx.close(); };
        await phone({ prop: grave({ offFrom: 'Live' }), sw: BK }, async pg => { await pg.click('#stageAskBtn'); }, 'bring-back-phone-390');
        await phone({ prop: grave({ offFrom: 'Live' }), sw: BK }, async pg => { await pick(pg, 'back-prep'); }, 'bring-back-confirm-phone-390');
        await phone({ prop: deal('In contract'), sw: BK }, async pg => { await pg.click('#stageAskBtn'); }, 'fell-through-sale-phone-390');
        await phone({ prop: deal('In contract', { kind: 'rental' }), sw: BK }, async pg => { await pg.click('#stageAskBtn'); }, 'fell-through-rental-phone-390');
        await phone({ prop: grave({ offFrom: 'Live' }), sw: BK, writes: [wr('back-active', 'done', { done_at: OLDMIN(1) })] }, async () => {}, 'moved-in-asana-phone-390');
        await phone({ prop: grave(), sw: SW('on') }, async () => {}, 'quiet-line-phone-390');
        { const x = await see({ prop: grave({ offFrom: 'Live' }), sw: BK }); await x.page.setViewportSize({ width: 1280, height: 800 }); await x.page.evaluate(() => document.getElementById('stagesCard').scrollIntoView({ block: 'center' })); await x.page.click('#stageAskBtn'); await shot(x.page, 'bring-back-popover-1280'); await x.ctx.close(); }
      }
      check('R3c: at 390 wide no Yes button, trigger or sheet row wraps onto a second line (bring back to each target, the deal, the application)', await (async () => { const out = [];
        for (const [o, mv] of [[{ prop: grave({ offFrom: 'Live' }), sw: BK }, 'back-active'], [{ prop: grave({ offFrom: 'Live' }), sw: BK }, 'back-prep'], [{ prop: deal('In contract'), sw: BK }, null], [{ prop: deal('In contract', { kind: 'rental' }), sw: BK }, null]]) {
          const x = await see(o, { phone: true }); await x.page.setViewportSize({ width: 390, height: 844 }); await x.page.evaluate(() => document.getElementById('stagesCard').scrollIntoView({ block: 'center' }));
          const wraps = () => x.page.evaluate(() => [].slice.call(document.querySelectorAll('#stageAskBtn, #stageYes, #stageNo, .sa-row')).filter(b => { const r = document.createRange(); r.selectNodeContents(b); const tops = [].slice.call(r.getClientRects()).filter(q => q.width > 1).map(q => q.top); return tops.length > 0 && Math.max(...tops) - Math.min(...tops) > 8; }).map(b => b.textContent));
          out.push(await wraps()); if (mv) await pick(x.page, mv); else await x.page.click('#stageAskBtn'); out.push(await wraps()); await x.ctx.close(); }
        return out; })(), [[], [], [], [], [], [], [], []]);
      check('R3c: the plain words hold in every new string: no helper, desktop app, check code or table name, and no dash', await (async () => { const out = []; for (const [o, mv] of [[{ prop: grave(), sw: BK }, 'back-active'], [{ prop: deal('In contract'), sw: BK }, null]]) { const x = await see(o); if (mv) await pick(x.page, mv); else await x.page.click('#stageAskBtn'); out.push(await x.page.evaluate(() => { const s = document.getElementById('stagesCard').innerText; return [/helper|desktop app|\bM\d{1,2}\b|ask_stage|asana_writes|\bDE\b/.test(s), /[–—]/.test(s)]; })); await x.ctx.close(); } return out; })(), [[false, false], [false, false]]);
    }
  }
  }

  /* ---------- the Deal sheet line (R5, deal-link.js): at the foot of Stages and dates, for the people who may read the deal sheet ---------- */
  if (part(27)) {
    const DID = n => '0d0d0000-0000-4000-8000-' + String(n).padStart(12, '0');
    const dealRows = (over) => { const x = rowsFor(); x.properties[0].place_id = 'pl1'; (x.places = x.places || []).push({ id: 'pl1', building_id: null, buildings: null });
      x.deal_records = [
        { id: DID(1), source: 'nyc-closed', market: 'NYC', place_id: 'pl1', side: 'list', closing_date: '2019-03-14', contract_date: '2019-01-10', sale_price: 1250000, address: '100 Example St', unit: '4A' },
        { id: DID(2), source: 'nyc-progress', market: 'NYC', side: 'list', place_id: 'pl1', closing_date: null, contract_date: '2026-11-03' },
        { id: DID(3), source: 'nyc-closed', market: 'NYC', place_id: 'pl-other', closing_date: '2020-02-02', contract_date: null }];
      x.deal_parties = [{ deal_id: DID(1), role: 'seller', position: 1, name: 'Pat Sample' }];
      return Object.assign(x, over || {}); };
    const dealUrls = x => x.urls.filter(u => /^deal_(records|parties)\b/.test(u)).map(decodeURIComponent);
    const q = (u, k) => new URLSearchParams(u.split('?')[1] || '').get(k);
    const lineOf = page => page.$$eval('#dealSheetHost .dsl a', a => a.map(x => [x.textContent, x.getAttribute('href')]));
    const OPS_NY = { name: 'Ops Sample', initials: 'OP', role: 'ops', market: 'NYC', markets: ['NYC'] }, OPS_NJ = { name: 'Ops Shore', initials: 'OS', role: 'ops', market: 'NJ', markets: ['NJ'] };
    const WANT = [['Deal sheet \u00b7 not in a deal now', '../deals/?id=' + DID(2)]], PAST = [['Deal sheet \u00b7 we listed it \u00b7 closed Mar 14, 2019', '../deals/?id=' + DID(1)]];
    const pastOf = page => page.$$eval('#pastDealHost .dsl a', a => a.map(x => [x.textContent, x.getAttribute('href')]));

    t = await open(browser, { path: LISTING, rows: dealRows() });
    p = t.page;
    let du = dealUrls(t);
    check('deal sheet line, owner: this listing\'s own deal under Stages and dates, the 2019 closing apart from it, each linking to its deal sheet', [await lineOf(p), await pastOf(p)], [WANT, PAST]);
    if (process.env.SHOTS) for (const w of [1280, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: require('path').join(process.env.SHOTS, 'past-deal-' + w + '.png'), fullPage: true }); }
    await p.setViewportSize({ width: 1280, height: 900 });
    check('past deal: it is never inside Stages and dates, and it is headed as past', await p.evaluate(() => { const h = document.getElementById('pastDealHost'), c = h.closest('#dealsCard') || h.querySelector('#pastDealsCard'); return [!!h.closest('#stagesCard'), !!c, /Past deals here|what came before/i.test(c ? c.innerText : '')]; }), [false, true, true]);
    check('past deal: which records are another deal than this listing\'s', await p.evaluate(() => { const f = (a, b) => GVC_JP.dealSheet.other(a, b), L = { stage: 'Live', milestones: { listedOn: { on: '2026-05-01' } }, created_at: '2026-06-01T00:00:00Z' }, r = o => Object.assign({ source: 'nyc-closed', side: 'list', closing_date: null, contract_date: null }, o);
      return [f(r({ side: 'buy', closing_date: '2009-07-23' }), L), f(r({ closing_date: '2019-03-14' }), L), f(r({ closing_date: '2026-09-01' }), L), f(r({ source: 'nyc-progress', closing_date: '2019-03-14' }), L), f(r({}), L), f(r({}), Object.assign({}, L, { stage: 'Sold' })), f(r({ closing_date: '2026-03-01' }), { stage: 'Prep', milestones: {}, created_at: '2026-06-01T00:00:00Z' }), f(r({ closing_date: '2025-03-01' }), { stage: 'Sold', milestones: { closedOn: { on: '2025-03-02' } }, created_at: '2026-06-01T00:00:00Z' }), f(r({ side: 'buy', closing_date: '2026-09-01' }), Object.assign({}, L, { side: 'buy' })), f(r({ closing_date: '2025-03-01' }), { stage: 'Rented', milestones: { closedOn: '2022-04-01' } }), f(r({ source: 'nyc-progress', contract_date: '2026-11-03' }), { stage: 'Sold', milestones: { closedOn: '2022-04-01' } }), f(r({}), Object.assign({}, L, { stage: 'In contract' })), ...['Pitch', 'Accepted offer', 'Off market'].map(s => f(r({ closing_date: '2026-03-01' }), { stage: s, milestones: {}, created_at: '2026-06-01T00:00:00Z' }))]; }), ['before', 'before', '', '', 'before', '', 'before', '', '', 'after', 'after', '', 'before', 'before', 'before']);
    check('deal sheet line: the whole line is the one link, and it reads as a link (underlined)', await p.$$eval('.dsl', l => l.map(x => [x.children.length, x.firstElementChild.tagName, x.firstElementChild.textContent === x.textContent, getComputedStyle(x.firstElementChild).textDecorationLine])), [[1, 'A', true, 'underline'], [1, 'A', true, 'underline']]);
    check('deal sheet line: it sits at the foot of the Stages and dates card', await p.evaluate(() => { const h = document.getElementById('dealSheetHost'); return [h.closest('.card').id, h === h.parentElement.lastElementChild]; }), ['stagesCard', true]);
    check('deal sheet line: one read, of the records at this place only; never the people', [du.length, du.map(u => u.split('?')[0])], [1, ['deal_records']]);
    check('deal sheet line, on its URL: this place, still in its file or fallen through, seven columns (no name, no price), ten at most, no market filter for the owner',
      [q(du[0], 'place_id'), q(du[0], 'or'), q(du[0], 'select'), q(du[0], 'limit'), q(du[0], 'market')], ['eq.pl1', '(gone_at.is.null,fell_at.not.is.null)', 'id,source,side,closing_date,contract_date,fell_at,fell_from', '10', null]);
    check('deal sheet line: no name and no price on the page from it', /Pat Sample|1,250,000|1250000/.test(await p.evaluate(() => document.getElementById('stagesCard').innerText + document.getElementById('pastDealHost').innerText)), false);
    await p.evaluate(() => window.dispatchEvent(new Event('resize'))); await p.click('#stagesCard'); await settle(p);
    check('deal sheet line: still there after the page settles, and still one read', [(await lineOf(p)).length, (await pastOf(p)).length, dealUrls(t).length], [1, 1, 1]);
    await p.emulateMedia({ media: 'print' });
    check('deal sheet line: hidden in print', [await p.isVisible('#dealSheetHost'), await p.isVisible('#pastDealHost')], [false, false]);
    await p.emulateMedia({ media: 'screen' });
    check('deal sheet line: no page errors, and the job tour still finds its targets', [t.errors, await p.evaluate(() => GVC_WALK.missing('job', { role: 'owner' }))], [[], []]);
    await t.ctx.close();

    t = await open(browser, { path: LISTING, rows: dealRows(), members: [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }] });
    check('deal sheet line, admin: the lines, with no market filter', [await lineOf(t.page), dealUrls(t).map(u => q(u, 'market'))], [WANT, [null]]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: dealRows(), members: [OPS_NY] });
    check('deal sheet line, a New York ops manager: the lines, and the read carries their market', [await lineOf(t.page), dealUrls(t).map(u => q(u, 'market'))], [WANT, ['in.(NYC)']]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: dealRows(), members: [OPS_NJ] });
    check('deal sheet line, an ops manager of another state (the listing is not theirs to open): no line and no request', [await lineOf(t.page), dealUrls(t)], [[], []]);
    await t.ctx.close();

    for (const [who, member] of [['an agent', { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }], ['marketing', { name: 'Sydney', initials: 'S', role: 'marketing' }], ['the shared sign-in', { name: 'Team (shared)', initials: 'GVC', role: 'shared' }]]) {
      t = await open(browser, { path: LISTING, rows: dealRows(), members: [member] });
      check('deal sheet line, ' + who + ': no host, no line, and no request to either deal table', [await t.page.$('#dealSheetHost'), await t.page.$$eval('.dsl', e => e.length), dealUrls(t), /Deal sheet/.test(await t.page.evaluate(() => document.body.innerText))], [null, 0, [], false]);
      await t.ctx.close();
    }
    t = await open(browser, { path: LISTING, rows: dealRows(), init: () => sessionStorage.setItem('gvc.viewas', 'agent-nyc') });
    check('deal sheet line, the owner viewing as an agent: no host and no request', [await t.page.$('#dealSheetHost'), dealUrls(t)], [null, []]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: dealRows(), init: () => sessionStorage.setItem('gvc.viewas', 'ops-nyc') });
    check('deal sheet line, the owner viewing as the New York ops manager: drawn and read as theirs', [await lineOf(t.page), await pastOf(t.page), dealUrls(t).map(u => q(u, 'market'))], [WANT, PAST, ['in.(NYC)']]);
    await t.ctx.close();

    { const rows = dealRows(), me = rows.properties[0].id, fell = { source: 'nyc-progress', market: 'NYC', side: 'list', place_id: 'pl1', closing_date: null, contract_date: '2026-10-01', fell_at: '2026-12-01T15:00:00Z' };
      rows.deal_records.push(Object.assign({ id: DID(4), fell_from: me }, fell), Object.assign({ id: DID(5), fell_from: 'someone-else' }, fell));
      t = await open(browser, { path: LISTING, rows });
      check('deal sheet line: a deal of this listing\'s that fell through says so; one of another listing here is past', [(await lineOf(t.page)).map(x => x[0]).sort(), (await pastOf(t.page)).map(x => [x[0], x[1].slice(-1)]).filter(x => x[1] === '5')],
        [['Deal sheet \u00b7 fell through Dec 1, 2026', WANT[0][0]].sort(), [['Deal sheet \u00b7 we listed it \u00b7 fell through Dec 1, 2026', '5']]]);
      await t.ctx.close(); }
    t = await open(browser, { path: LISTING, rows: Object.assign(rowsFor(), { deal_records: dealRows().deal_records }) });
    check('deal sheet line: a listing with no place asks for nothing and draws nothing', [await t.page.$('#dealSheetHost'), dealUrls(t)], [null, []]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: dealRows({ deal_records: [] }) });
    check('deal sheet line: no record at the place: nothing is drawn', [await t.page.$eval('#dealSheetHost', h => h.innerHTML), /Deal sheet/.test(await t.page.evaluate(() => document.body.innerText)), t.errors], ['', false, []]);
    await t.ctx.close();
    t = await open(browser, { path: LISTING, rows: dealRows(), abortTables: ['deal_records'] });
    check('deal sheet line: a read that fails draws nothing and says nothing', [await t.page.$eval('#dealSheetHost', h => h.innerHTML), /Deal sheet|couldn't/i.test(await t.page.evaluate(() => document.getElementById('stagesCard').innerText)), t.errors], ['', false, []]);
    await t.ctx.close();
    t = await open(browser, { path: '/workspace/job/?pitch=90-pitch-st-11b', rows: dealRows() });
    check('deal sheet line: a pitch has none and asks for nothing', [await t.page.$('#dealSheetHost'), dealUrls(t)], [null, []]);
    await t.ctx.close();

    t = await open(browser, { path: LISTING, rows: dealRows(), phone: true });
    p = t.page;
    check('deal sheet line on a phone: each line is at least 44 px to tap, and nothing runs past the card', await p.evaluate(() => { return [...document.querySelectorAll('.dsl a')].map(a => { const r = a.getBoundingClientRect(), c = a.closest('.card').getBoundingClientRect(); return r.height >= 44 && r.right <= c.right + 1; }); }), [true, true]);
    if (process.env.SHOTS) await p.locator('#stagesCard').screenshot({ path: require('path').join(process.env.SHOTS, 'job-dealsheet-line-phone.png') });
    await t.ctx.close();
  }

  /* ---------- a home that comes back (R7, D166): Start a fresh folder, Earlier files, the earlier listing's facts ---------- */
  if (part(28)) {
    const FOLD = '/workspace/job/?listing=30-first-ave-2c', YEAR = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date());
    const HOME = 'GVC - New York/Building Information/30 First Ave/2C', FRESH = HOME + '/' + YEAR + ' listing', EARLIER = 'https://drive.google.com/drive/folders/OLD1';
    const rows = (x, more) => { const R = rowsFor(); Object.assign(R.properties.find(q => q.id === 'p4'), { drive_folder: HOME, folder_state: 'linked', created_at: '2026-12-01T00:00:00Z', place_id: 'pl4' }, x || {}); return Object.assign(R, more || {}); };
    const freshOf = (own, x) => Object.assign({ drive_folder: FRESH, scan: { folderUrl: 'https://drive.google.com/drive/folders/NEW1', fresh: Object.assign({ since: '2026-12-10T15:00:00Z', earlierUrl: EARLIER }, own ? { own: true } : {}) } }, x || {});
    const at = async o => { t = await open(browser, Object.assign({ path: FOLD, rows: rows() }, o)); p = t.page; await p.waitForTimeout(150); return t; };
    const btn = () => text(p, '#fmkFresh'), sent = () => t.writes.filter(w => /^POST folder_requests/.test(w)).map(w => JSON.parse(w.slice('POST folder_requests '.length)));
    const SURE = (kind, where) => ['This makes a new, empty ' + YEAR + ' ' + kind + ' folder ' + where + ' and points the listing at it.', 'Nothing is moved or deleted.', 'Photos and pieces already made will leave this page. Open them with Earlier files.'];
    const sure = () => p.$$eval('#fmkSure p', e => e.map(x => x.textContent)), focus = () => p.evaluate(() => { const a = document.activeElement; return a.id || a.dataset.fstate || a.dataset.use || a.className; });
    const low = sel => p.$$eval(sel, e => e.filter(x => x.getClientRects().length && x.getBoundingClientRect().height < 43.5).length);

    for (const [role, may] of [['owner', true], ['ops', true], ['admin', true], ['marketing', false], ['team', false]]) {
      await at({ members: [{ name: 'Some One', initials: 'SO', role }] });
      check('fresh folder: ' + role + (may ? ' may ask' : ' has no button'), await btn().catch(() => null), may ? 'Start a fresh folder' : null);
      await t.ctx.close();
    }
    await at();
    await p.click('#fmkFresh');
    check('fresh folder: the first press says what happens, takes focus, sends nothing', [await sure(), await focus(), sent()], [SURE('listing', 'inside this one'), 'fmkSure', []]);
    check('fresh folder: on the home\'s own folder no path is needed', await p.$('#fmkSure .fmk-path'), null);
    await p.click('#fmkNo');
    check('fresh folder: Cancel', [await btn(), await p.$('#fmkSure'), sent()], ['Start a fresh folder', null, []]);
    await p.click('#fmkFresh'); if (process.env.SHOTS) await p.locator('#folderCard').screenshot({ path: process.env.SHOTS + '/r7-card.png' });
    await p.click('#fmkYes'); await p.waitForSelector('[data-fstate="waiting"]');
    check('fresh folder: one request, for this listing; the button is gone while it runs', [sent(), await p.$('#fmkFresh')], [[{ market: 'NYC', type: 'resale', address: '30 First Ave', unit: '2C', town: null, property_id: 'p4', fresh_folder: true }], null]);
    check('fresh folder: waiting says it can be left, and focus is on that line', [await text(p, '[data-fstate]'), await focus()], ['Making a fresh folder. You can leave this page; it carries on.', 'waiting']);
    t.T.folder_requests[0].status = 'working'; await p.waitForSelector('[data-fstate="working"]');
    check('fresh folder: focus stays on the line when it moves on by itself', await focus(), 'working');
    Object.assign(t.T.folder_requests[0], { status: 'done', finished_at: new Date().toISOString(), result: { path: FRESH, url: 'https://drive.google.com/drive/folders/NEW1', asana: null } });
    Object.assign(t.T.properties.find(x => x.id === 'p4'), freshOf(true));
    await p.waitForSelector('#folderCard [data-earlier]'); await p.waitForTimeout(100);
    check('fresh folder: done, focus stays on the card\'s line after the page reads itself again', await focus(), 'done');
    check('fresh folder: done, the page reads the listing again: Earlier files, and no button on this year\'s folder', [await p.$eval('#folderCard [data-earlier]', a => [a.textContent, a.getAttribute('href').split('?')[0]]), await p.$('#fmkFresh'), t.errors], [['Earlier files', EARLIER], null, []]);
    check('fresh folder: done says what to do next, and where the old files are; Earlier files is 44 px', [await text(p, '[data-fstate="done"]'), await low('#folderCard [data-earlier]')], ['Fresh folder made. It starts empty: copy the new photos in, then make the pieces again. The old files are under Earlier files.', 0]);
    await t.ctx.close();
    for (const [what, x] of [['Live', { stage: 'Live' }], ['Pitch', { stage: 'Pitch' }], ['our own purchase', { side: 'buy' }], ['a development\'s house', { dev_project_id: 'd1' }], ['not linked', { folder_state: 'unlinked' }], ['a broken link', { folder_state: 'broken' }]]) {
      await at({ rows: rows(x) });
      check('fresh folder: none for ' + what, [await p.$('#fmkFresh'), await p.$('[data-fresh-stop]')], [null, null]);
      await t.ctx.close();
    }
    await at({ rows: rows({ drive_folder: 'GVC - New York/Building Information/30 First Ave' }) });
    check('fresh folder: linked to the building: no button, a sentence', [await p.$('#fmkFresh'), await text(p, '[data-fresh-stop]')], [null, 'The folder this listing is linked to isn\'t where the standard keeps a sale: GVC - New York/Building Information/30 First Ave. Ask Matt.']);
    await t.ctx.close();
    await at({ rows: rows({ market: 'NJ', kind: 'rental', core: { address: '30 First Ave', city: 'Wall' }, drive_folder: 'GVC - New Jersey/1. Residential Sales/1. Resale/Wall/30 First Ave' }) });
    await p.click('#fmkFresh');
    check('fresh folder: a New Jersey rental on the home\'s sale folder names no path', await sure(), SURE('rental', 'in this home\'s rental folder'));
    await t.ctx.close();
    const twin = created_at => { const R = rows(freshOf(true)); R.properties.push({ id: 'pz', slug: 'z', label: 'z', kind: 'sale', market: 'NYC', stage: 'Sold', created_at, core: { address: '30 First Ave', unit: '2C' }, drive_folder: FRESH, folder_state: 'linked' }); return R; };
    await at({ rows: twin('2026-02-01T00:00:00Z') });
    const older = await btn(); await t.ctx.close(); await at({ rows: twin('2026-12-15T00:00:00Z') });
    check('fresh folder: on this year\'s, offered only when an older listing is linked to the same one', [older, await p.$('#fmkFresh')], ['Start a fresh folder', null]);
    await t.ctx.close();
    await at({ rows: rows({ drive_folder: HOME + '/2025 listing' }) });
    await p.click('#fmkFresh');
    check('fresh folder: on an earlier year\'s folder, the question names the folder the new one goes in', await sure(), [HOME].concat(SURE('listing', 'inside this one')));
    await t.ctx.close();
    // a folder made a moment ago isn't on this computer's Drive yet
    for (const [mins, want] of [[1, ['settling', 'Drive hasn\'t brought the new folder to this computer yet. Reload the page in a minute.']], [60, ['broken', 'The linked folder can\'t be found. It may have been renamed or moved. Link it again to the right folder.']]]) {
      await at({ drive: { broken: true }, rows: rows(freshOf(true), { folder_requests: [{ id: 'q3', property_id: 'p4', status: 'done', fresh_folder: true, asked_at: iso(NOW), finished_at: new Date(Date.now() - mins * 60e3).toISOString(), result: { path: FRESH } }] }) });
      await p.waitForSelector('#folderCard [data-note]', { state: 'attached' });
      check('fresh folder: made ' + mins + ' minutes ago and Drive here has no such folder', await p.$$eval('#folderCard [data-note]', e => e.map(x => [x.dataset.note, x.textContent])), [want]);
      await t.ctx.close();
    }
    // Make its folder stopped at the old folder
    const stopped = result => ({ rows: rows({ drive_folder: null, folder_state: 'unlinked' }, { folder_requests: [{ id: 'q1', property_id: 'p4', status: 'failed', message: 'There\'s already a folder here.', asked_at: iso(NOW), result }] }) });
    await at(stopped(null));
    check('fresh folder: any other stop offers nothing', await p.$('#fmkFresh'), null);
    await t.ctx.close();
    await at(stopped({ existing: HOME }));
    const inside = await btn();
    check('fresh folder: stopped at the home\'s old folder: that button leads, and Make its folder is not drawn beside it', [await p.$('#fmkGo'), await p.$('#fmkPath'), await p.$eval('#fmkFresh', b => b.classList.contains('primary')), await text(p, '[data-fstate]')], [null, null, true, 'Not made']);
    await p.click('#fmkFresh');
    check('fresh folder: inside it, a line for each thing; the earlier request is not drawn under the question', [inside, await sure(), await p.$('[data-fstate]'), await p.$('[data-fnote]')], ['Start a fresh folder inside it', ['This makes a new ' + YEAR + ' listing folder inside ' + HOME + ' and links the listing to it.', 'Files already there stay where they are.', 'The new folder starts empty.'], null, null]);
    await p.click('#fmkYes'); await p.waitForSelector('[data-fstate="waiting"]');
    Object.assign(t.T.folder_requests.find(x => x.fresh_folder), { status: 'failed', message: 'A piece is being made.', asked_at: new Date().toISOString(), finished_at: new Date().toISOString(), result: { existing: HOME } });
    await p.waitForSelector('[data-fstate="failed"]');
    check('fresh folder: a fresh ask that failed says why and keeps its button', [await text(p, '[data-fstate]'), await text(p, '[data-fnote]'), await btn(), await p.$('#fmkGo')], ['Not made', 'A piece is being made.', 'Start a fresh folder inside it', null]);
    await t.ctx.close();
    for (const [what, mine, want, other] of [['a plain ask', false, [null, 'Another folder is being made for this address. Try again in a few minutes.']], ['a fresh one', true, ['Making a fresh folder. You can leave this page; it carries on.', null]],
      ['the home\'s other listing', false, [null, 'Another folder is being made for this address. Try again in a few minutes.'], { property_id: 'p8', market: 'NYC', address: '30 First Ave', unit: '2C', town: null }],
      ['the home\'s other listing, whose ask ran out of time', false, [null, 'Matt\'s computer is still off, or only just back on. Try again in a few minutes.'], { property_id: 'p8', market: 'NYC', address: '30 First Ave', unit: '2C', town: null, asked_at: iso(NOW - 3 * 864e5) }]]) {
      await at();
      t.T.folder_requests = [Object.assign({ id: 'q2', property_id: 'p4', status: 'waiting', asked_at: iso(NOW), message: null, result: {}, fresh_folder: mine }, other)];
      await p.click('#fmkFresh'); await p.click('#fmkYes'); await p.waitForSelector('#folderMake .fmsg, [data-fstate]');
      check('fresh folder: a 409 from ' + what, [await text(p, '[data-fstate]').catch(() => null), await text(p, '#folderMake .fmsg').catch(() => null)], want);
      check('fresh folder: focus goes to ' + (mine ? 'where it stands' : 'the refusal'), await focus(), mine ? 'waiting' : 'fmsg');
      await t.ctx.close();
    }

    // Earlier files, who sees them; the tile's words; the old PDF
    const old = { id: 'o1', slug: '30-first-ave-2c-2019', label: 'o', kind: 'sale', market: 'NYC', side: 'list', stage: 'Sold', place_id: 'pl4', created_at: '2019-01-01T00:00:00Z', milestones: { closedOn: { on: '2019-06-15' } },
      core: { address: '30 First Ave', unit: '2C', beds: 3, baths: 9, views: 'City', keys: 'Lockbox 1', price: 1 } };
    const TICK = { gid: '1204', checklist: [{ block: 'prep', steps: [{ name: 'Create Show Sheet', done: true, doneOn: '2026-12-02' }, { name: 'Brand Floor Plan', done: true, doneOn: '2026-12-02' }] }] };
    const DOC = madeAt => ({ documents: [{ property_id: 'p4', tool: 'brochure', version: 1, built_from: { v: 2, tool: 'brochure', facts: {} }, built_at: madeAt, output: { url: 'https://drive.google.com/file/d/B1/view', via: 'helper', madeAt } }] });
    const again = (own, x, more) => { const R = rows(freshOf(own, x), more); R.properties.push(JSON.parse(JSON.stringify(old))); return R; };
    await at({ keepSaves: true, rows: again(true, { asana: TICK }, DOC('2026-12-05T10:00:00Z')) });
    check('after the move: a step ticked before says "Not in this folder yet", with no warning; the old PDF is not drawn', [await text(p, '#kitCard [data-kit="floorplan"] .kt-st'), await p.$eval('#kitCard [data-kit="floorplan"]', e => e.classList.contains('stale')), await text(p, '#kitCard [data-kit="brochure"] .ln-v'), await p.$('[data-piece-get="brochure"]')], ['Not in this folder yet', false, 'Not made', null]);
    check('after the move: Earlier here names the sold listing', [await text(p, '[data-earlier-here]'), await p.$eval('[data-earlier-here] a', a => a.getAttribute('href')), t.errors], ['Earlier here: Sold 2019', '../job/?listing=30-first-ave-2c-2019', []]);
    check('after the move: Earlier files and the sold listing\'s link are 44 px', await low('#folderCard [data-earlier], [data-earlier-here] a'), 0);
    // the earlier listing's facts
    { const z = await open(browser, { path: '/workspace/job/?listing=30-first-ave-2c', rows: again(true, {}), firstVisit: true }), q = z.page;
      await q.click('#factsEarly');
      check('earlier facts: one click from the card, with Use it on each and nothing else', [await text(q, '#factsEarly'), await q.$$eval('#fold-facts [data-use]', e => e.filter(x => x.getClientRects().length).map(x => x.dataset.use)), await q.$$eval('#fold-facts tr[data-fact]', e => e.filter(x => x.getClientRects().length).length)], ['From the earlier listing', ['beds', 'views'], 0]);
      await z.ctx.close(); }
    check('earlier facts: what this listing lacks (it has baths), never the keys or the price', [await text(p, '#earlierFacts summary'), await p.$$eval('[data-earlier-fact]', e => e.map(x => x.dataset.earlierFact)), await p.$eval('#earlierFacts', d => d.open)], ['From the earlier listing (Sold, 2019)', ['beds', 'views'], false]);
    await p.click('#earlierFacts summary');
    check('earlier facts: the warning', await text(p, '#earlierFacts .fo'), 'These may be out of date. Check each one before you use it.');
    if (process.env.SHOTS) await p.locator('#factsCard').screenshot({ path: process.env.SHOTS + '/r7-facts.png' });
    check('earlier facts: Use it is 44 px', await low('[data-use]'), 0);
    await p.click('[data-use="views"]'); await p.waitForFunction(() => document.activeElement.dataset.use === 'beds', null, { timeout: 5000 }).catch(() => {});
    check('earlier facts: after one, focus is on the next', await focus(), 'beds');
    await p.click('[data-use="beds"]'); await p.waitForFunction(() => !document.querySelector('#earlierFacts') && document.activeElement !== document.body, null, { timeout: 5000 }).catch(() => {});
    check('earlier facts: after the last, focus is on the Facts heading', await p.evaluate(() => [document.activeElement.tagName, document.activeElement.textContent]), ['H2', 'Facts']);
    check('earlier facts: Use it is the card\'s own save, one fact a press; beds as typed, so Elliman or Asana still outranks it', t.saves.map(x => [x.p_id, Object.keys(x.p_set), x.p_changes.map(c => [c.field, c.old_value, c.new_value]), (x.p_set.core.facts[x.p_changes[0].field] || {}).source]), [['p4', ['core'], [['views', null, 'City']], 'Matt'], ['p4', ['core'], [['beds', null, 3]], 'form']]);
    await t.ctx.close();
    await at({ rows: again(true, {}, DOC('2026-12-12T10:00:00Z')) });
    check('after the move: a piece made since is drawn', (await p.$('[data-piece-get="brochure"]')) !== null, true);
    await t.ctx.close();
    for (const own of [true, false]) {
      await at({ rows: again(own, { stage: 'Live' }), members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
      check('an agent ' + (own ? 'gets Earlier files for the folder this listing had' : 'gets none when it is a closed listing\'s'), [await p.$$eval('#kitCard [data-earlier]', e => e.map(a => a.getAttribute('href').split('?')[0])), await p.$('#folderCard'), await p.$('#earlierFacts')], [own ? [EARLIER] : [], null, null]);
      check('an agent\'s Earlier files is 44 px', await low('#kitCard [data-earlier]'), 0);
      await t.ctx.close();
    }
    await at({ rows: again(true, { stage: 'Sold' }) });
    check('earlier facts: none on a closed listing', await p.$('#earlierFacts'), null);
    await t.ctx.close();
    await at({ rows: (() => { const R = again(true); R.properties.find(x => x.id === 'o1').created_at = '2027-01-01T00:00:00Z'; return R; })() });
    check('earlier facts: none from a listing made after this one', await p.$('#earlierFacts'), null);
    await t.ctx.close();
    await at({ phone: true });
    await p.click('#fmkFresh');
    check('fresh folder on a phone: 44 px controls, nothing past the screen', await p.evaluate(() => [[...document.querySelectorAll('#folderMake button')].filter(e => e.getBoundingClientRect().height < 43.5).length, document.documentElement.scrollWidth <= document.documentElement.clientWidth]), [0, true]);
    await t.ctx.close();
  }

  /* ---------- R9 (D171): "Change the dates" under a listing's dates (dates-ask.js, asana-fix.js, migration 0051) ---------- */
  if (part(29)) {
    const real = Date.now(), FX = require('../assets/js/asana-fix.js');
    const OWNER = { name: 'Owner Sample', initials: 'OS', role: 'owner' }, MKT = { name: 'Marketing Sample', initials: 'MS', role: 'marketing' };
    const OPS = { name: 'Ops Sample', initials: 'OP', role: 'ops', market: 'NYC', markets: ['NYC'] }, OPSFL = { name: 'South Sample', initials: 'SS', role: 'ops', market: 'FL', markets: ['FL'] };
    const AGENT = { name: 'Agent Sample', initials: 'AG', role: 'team', market: 'NYC', markets: ['NYC'] };
    const DAY = { exclusiveOn: '2026-06-01', exclusiveExpiresOn: '2027-06-01', contractOn: '2026-11-20' };
    const fieldsOf = d => { const f = {}; FX.DATES.forEach(k => { f[FX.asanaField(k)] = d[k] || null; }); return f; };
    const today = FX.nyDay(real), msOf = d => { const m = {}; Object.keys(d).forEach(k => { if (d[k]) m[k] = { on: d[k], planned: d[k] > today }; }); return m; };
    // p1 with six Asana dates; o: { days, prop, sw (null: no row), writes }
    const RS = o => {
      o = o || {};
      const R = rowsFor(), q = R.properties[0], d = o.days || DAY;
      Object.assign(q, { milestones: msOf(d) }, o.prop || {});
      q.asana = Object.assign({}, q.asana, { fields: fieldsOf(d) }, o.asana || {});
      R.sync_state = o.sw === null ? [] : [Object.assign({ kind: 'fix-write', checked_at: iso(real), ok: true, detail: 'on:NYC' }, o.sw || {})];
      R.asana_writes = o.writes || [];
      return R;
    };
    const wr = (status, value, over) => Object.assign({ id: 'fx-' + status, property_id: 'p1', field: 'fix', asana_field: 'Dates and links', value: value, asked_by: 'Owner Sample', status, error: null, seen: null,
      asked_at: iso(real - 60e3), done_at: status === 'done' ? iso(real - 30e3) : null }, over || {});
    const see = (o, extra) => open(browser, Object.assign({ path: LISTING, rows: RS(o), members: [(o && o.who) || OWNER], init: () => { window.__datesPollMs = 100; } }, extra || {}));
    const has = (pg, sel) => pg.$$eval(sel, e => e.length);
    const dates = pg => pg.$$eval('#dealDates li', l => l.map(x => x.textContent.trim()));
    const isOpen = pg => pg.$eval('#datesSheet', d => d.open).catch(() => null);
    const focusId = pg => pg.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.tagName) : null; });
    const shot = async (pg, name) => { if (process.env.SHOTS) await pg.locator('#stagesCard').screenshot({ path: require('path').join(process.env.SHOTS, name + '.png') }); };
    const END = { exclusiveExpiresOn: { from: '2027-06-01', to: '2027-09-01' } };

    /* the page reads the listing again while a change is on its way */
    for (const no of [false, true]) {
      t = await see(null, { rpcSlow: 1500, fixFail: no ? 'Try again in a minute.' : '' }); p = t.page;
      await p.click('#datesBtn'); await p.fill('#da-exclusiveExpiresOn', '2027-09-01'); await p.click('#datesSave');
      await p.evaluate(() => GVC_JP.reload()); await p.waitForTimeout(700);
      const mid = await p.$$eval('#datesBtn', b => b.map(x => x.disabled));
      await p.waitForTimeout(1600);
      check('dates: read again mid-save (' + (no ? 'refused' : 'saved') + '): ' + (no ? 'the form is back with what was typed and the reason' : 'the line says it is on its way'), [mid, t.fixes.length, await isOpen(p) === true, no ? [await p.$eval('#da-exclusiveExpiresOn', i => i.value), !!(await text(p, '#datesErr'))] : await p.$$eval('#datesLine', e => e.map(x => x.dataset.state)), t.errors],
        [[true], 1, no, no ? ['2027-09-01', true] : ['waiting'], []]);
      await t.ctx.close();
    }

    /* the form */
    t = await see(); p = t.page;
    check('dates: under the list, the quiet link, closed', [await text(p, '#datesBtn'), await isOpen(p), await p.$eval('#datesBtn', b => [b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded')]), await has(p, '#datesLine'),
      await p.evaluate(() => document.getElementById('dealDates').getBoundingClientRect().bottom <= document.getElementById('datesBtn').getBoundingClientRect().top + 1)], ['Change the dates', false, ['dialog', 'false'], 0, true]);
    await shot(p, 'dates-1280-closed');
    await p.click('#datesBtn');
    check('dates: on an Active listing the boxes in sight are the exclusive\'s, the offer and any date Asana holds; the rest are behind "More dates", shut',
      [await p.$$eval('#datesForm > .da-grid input', e => e.map(i => i.dataset.key)), await p.$$eval('#datesMore input', e => e.map(i => i.dataset.key)), await p.$eval('#datesMore', d => [d.open, d.querySelector('summary').textContent])],
      [['exclusiveOn', 'exclusiveExpiresOn', 'listedOn', 'acceptedOfferOn', 'contractOn'], ['pitchedOn', 'estListingOn', 'boardPackageOn', 'boardInterviewOn', 'boardApprovedOn', 'ccOn', 'closedOn'], [false, 'More dates']]);
    check('dates: "More dates" is at least 44 px tall', await p.$eval('#datesMore summary', e => e.getBoundingClientRect().height >= 43.5), true);
    check('dates: the form: its title, the line, the dates with what Asana holds, Save off, focus on the title', [await isOpen(p), await text(p, '#datesH'), await text(p, '#datesForm .sa-note'),
      await p.$$eval('#datesForm .da-f', f => f.map(x => [x.querySelector('label').textContent, x.querySelector('input').value])), await p.$eval('#datesSave', b => [b.textContent, b.disabled]), await focusId(p)],
      [true, 'Change the dates', 'Saved in Asana, on this listing\'s task.', [['Exclusive starts', '2026-06-01'], ['Exclusive ends', '2027-06-01'], ['Listed', ''], ['Offer accepted', ''], ['Contract signed', '2026-11-20'], ['Pitch', ''], ['Est. listing', ''], ['Board package', ''], ['Board interview', ''], ['Board approved', ''], ['Contract closing', ''], ['Closed', '']],
        ['Save to Asana', true], 'datesH']);
    check('dates: the two hints, tied to their boxes', await p.evaluate(() => ['ccOn', 'closedOn'].map(k => document.getElementById(document.getElementById('da-' + k).getAttribute('aria-describedby')).textContent)), ['The day you expect to close.', 'Only once it has closed.']);
    check('dates: the open form covers no other control and nothing runs past the card', await p.evaluate(() => { const d = document.getElementById('datesSheet').getBoundingClientRect(), c = document.getElementById('stagesCard').getBoundingClientRect();
      const hit = [...document.querySelectorAll('a[href], button, input')].filter(e => !e.closest('#datesSheet') && e.getClientRects().length).filter(e => { const x = e.getBoundingClientRect(); return x.width && x.left < d.right && x.right > d.left && x.top < d.bottom && x.bottom > d.top; });
      return [d.bottom <= c.bottom + 1 && d.right <= c.right + 1, hit.length]; }), [true, 0]);
    await shot(p, 'dates-1280-form');
    await p.keyboard.press('Escape');
    check('dates: Escape closes it, sends nothing, and the focus is back on the link', [await isOpen(p), await focusId(p), t.fixes.length], [false, 'datesBtn', 0]);
    await p.click('#datesBtn'); await p.click('#datesMore summary');
    await p.fill('#da-closedOn', '2031-01-05');
    check('dates: Save comes on when something differs', await p.$eval('#datesSave', b => b.disabled), false);
    await p.click('#datesSave');
    check('dates: a date that can\'t be right is said in the form as an alert, and nothing is sent', [await text(p, '#datesErr'), await p.$eval('#datesErr', e => e.getAttribute('role')), await isOpen(p), t.fixes.length],
      ['Closed is only for the day it closed. Put the day you expect in Contract closing.', 'alert', true, 0]);
    await p.fill('#da-closedOn', '');
    check('dates: put back as it was, Save is off and the sentence goes', [await p.$eval('#datesSave', b => b.disabled), await text(p, '#datesErr')], [true, '']);
    await p.fill('#da-contractOn', '');
    await p.click('#datesSave');
    check('dates: clearing asks once', [await text(p, '#datesSureText'), await focusId(p), await p.$eval('#datesForm', f => f.hidden), t.fixes.length], ['Clear the contract signed date in Asana?', 'datesSureText', true, 0]);
    await shot(p, 'dates-1280-clear');
    await p.click('#datesBack');
    check('dates: Back returns to the form with what was typed', [await p.$eval('#datesForm', f => f.hidden), await p.$eval('#da-contractOn', i => i.value)], [false, '']);
    await p.click('#datesSave'); await p.keyboard.press('Escape');
    check('dates: so does Escape on the question', [await isOpen(p), await p.$eval('#datesForm', f => f.hidden), await p.$eval('#da-contractOn', i => i.value), t.fixes.length], [true, false, '', 0]);
    { const far = FX.nyDay(real - 300 * 864e5), was = await p.$eval('#da-ccOn', i => i.value);
      await p.fill('#da-ccOn', far); await p.click('#datesSave'); await p.dblclick('#datesYes');
      check('dates: after the clearing (its yes pressed twice), a year that may be a slip is asked about too, with its year', [await text(p, '#datesSureText'), await text(p, '#datesYes'), t.fixes.length], ['Is the year right? Contract closing: ' + FX.words(far) + '.', 'Yes, save it', 0]);
      await p.click('#datesBack'); await p.fill('#da-ccOn', was); }
    await p.click('#datesSave'); await p.click('#datesYes');
    await p.waitForSelector('#datesLine');
    check('dates: one call, only what changed, with what the person saw', t.fixes, [{ p_id: 'p1', p_set: { contractOn: { from: '2026-11-20', to: null } } }]);
    check('dates: then the line, focused, the link away, and the date gone from the list at once', [await text(p, '#datesLine'), await p.$eval('#datesLine', e => e.parentElement.getAttribute('role')), await focusId(p), await has(p, '#datesBtn'), (await dates(p)).some(x => /Contract signed/.test(x))],
      ['Saving to Asana. This takes about a minute.', 'status', 'datesLine', 0, false]);
    await shot(p, 'dates-1280-waiting');
    // the computer slept twenty minutes, and Asana got it meanwhile: never said to be late before it is read again
    { const s = await see({ writes: [wr('waiting', END)] }, { init: () => { window.__datesPollMs = 700; } }), q = s.page;
      await q.waitForFunction(() => /^Saving/.test((document.getElementById('datesLine') || {}).textContent || ''));
      Object.assign(s.T.asana_writes[0], { status: 'done', done_at: iso(Date.now() + 19 * 60000) });
      await q.evaluate(() => { const was = Date.now.bind(Date); window.__seen = []; new MutationObserver(() => window.__seen.push((document.getElementById('datesLine') || {}).textContent || '')).observe(document.body, { childList: true, subtree: true }); Date.now = () => was() + 20 * 60000; });
      await q.waitForFunction(() => /Asana has it/.test((document.getElementById('datesLine') || {}).textContent || ''));
      check('dates: slept while it was on its way: never said to be late', [(await q.evaluate(() => window.__seen)).filter(x => x && !/^Saving|^Asana has it/.test(x)), s.errors], [[], []]); await s.ctx.close(); }
    // Asana has it, the workspace not yet; then the workspace has read it back
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()) });
    await p.waitForFunction(() => /Asana has it/.test((document.getElementById('datesLine') || {}).textContent || ''));
    check('dates: done, not read back yet', [await text(p, '#datesLine'), await has(p, '#datesBtn')], ['Asana has it. This page catches up in a minute or two.', 1]);
    t.T.properties[0].asana = Object.assign({}, t.T.properties[0].asana, { fields: fieldsOf({ exclusiveOn: '2026-06-01', exclusiveExpiresOn: '2027-06-01' }) });
    t.T.properties[0].milestones = msOf({ exclusiveOn: '2026-06-01', exclusiveExpiresOn: '2027-06-01' });
    await p.waitForFunction(() => document.getElementById('datesBtn') && !document.getElementById('datesLine'));
    check('dates: read back: the line goes and the date is simply the date', [(await dates(p)).some(x => /Contract signed/.test(x)), t.errors], [false, []]);
    await t.ctx.close();

    /* the line is in sight with the dates still shut; Look again opens them, to show its form */
    t = await see({ writes: [wr('failed', END, { error: 'Asana is busy. Try again in a few minutes' })] }, { firstVisit: true }); p = t.page;
    await p.waitForSelector('#datesLine', { state: 'attached' });
    check('dates: a failed save says so while All dates is shut', [await p.isVisible('#datesLine'), await p.$eval('#allDates', b => b.getAttribute('aria-expanded'))], [true, 'false']);
    await t.ctx.close();
    /* a refusal by the database keeps the form and what was typed */
    /* a zip or a link is put right on its Errors line: the form has no box for it, so no button here leads nowhere */
    for (const [what, value, shows] of [['a zip', { zip: { from: '10002', to: '10001' } }, 0], ['a date', END, 1], ['a zip and a date', Object.assign({ zip: { from: '10002', to: '10001' } }, END), 1]]) {
      t = await see({ writes: [wr('failed', value, { error: 'Asana is busy. Try again in a few minutes' })] });
      check('dates: a failed save of ' + what + ': said, with Look again only where the form has it', [await has(t.page, '#datesLine[data-state="failed"]'), await has(t.page, '#datesAct'), await has(t.page, '#datesBtn'), t.errors], [1, shows, 1, []]);
      await t.ctx.close();
    }
    /* refused while the form was closed: it comes back as typed, with the reason */
    t = await see(null, { fixFail: 'busy' }); p = t.page;
    await p.click('#datesBtn'); await p.fill('#da-exclusiveExpiresOn', '2027-09-01');
    await p.evaluate(() => { document.getElementById('datesSave').click(); document.getElementById('datesSheet').close(); });
    await p.waitForFunction(() => { const e = document.getElementById('datesErr'); return e && e.textContent; }, null, { timeout: 5000 });
    check('dates: refused after the form was closed: it opens again as typed, and says why', [await isOpen(p), await p.$eval('#da-exclusiveExpiresOn', i => i.value), (await text(p, '#datesErr')).length > 0, t.fixes.length], [true, '2027-09-01', true, 1]);
    await t.ctx.close();

    t = await see(null, { fixFail: 'busy' }); p = t.page;
    await p.click('#datesBtn'); await p.fill('#da-exclusiveExpiresOn', '2027-09-01'); await p.click('#datesSave');
    await p.waitForFunction(() => document.getElementById('datesErr').textContent);
    check('dates: refused by the database: said in the form, which keeps what was typed', [await text(p, '#datesErr'), await isOpen(p), await p.$eval('#da-exclusiveExpiresOn', i => i.value), await p.$eval('#datesSave', b => b.disabled)],
      ['Asana is being updated for this listing right now. Try again in a few minutes.', true, '2027-09-01', false]);
    await t.ctx.close();

    /* every other state of the line */
    const line = async (w, more) => { const x = await see(Object.assign({ writes: [].concat(w) }, more || {})); const out = [await text(x.page, '#datesLine'), await text(x.page, '#datesAct'), await has(x.page, '#datesBtn')]; await shot(x.page, 'dates-1280-' + (w.id || 'x') + '-' + String(w.error || '').slice(0, 12).replace(/\W/g, '')); const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : out; };
    check('dates: failed', await line(wr('failed', END, { error: FX.SAY.busy })), ['Asana could not be updated: Asana is busy. Try again in a few minutes. Nothing changed. Look again', 'Look again', 1]);
    check('dates: nobody knows', await line(wr('failed', END, { error: FX.SAY.maybe })), ['Asana did not answer. Check Asana before trying again.', null, 1]);
    check('dates: never started in ten minutes', await line(wr('waiting', END, { asked_at: iso(real - 11 * 60e3) })), ['It waited too long, so nothing was sent. Look again', 'Look again', 1]);
    check('dates: started, no result in ten minutes', await line(wr('working', END, { asked_at: iso(real - 11 * 60e3) })), ['We can\'t tell if Asana took it. Check Asana before trying again.', null, 1]);
    check('dates: a failure older than a day is not shown', await line(wr('failed', END, { error: FX.SAY.busy, asked_at: iso(real - 25 * 3600e3) })), [null, null, 1]);
    t = await see({ writes: [wr('failed', END, { error: FX.SAY.maybe })] });
    check('dates: "Check Asana" opens the task', await t.page.$eval('#datesLine a', a => [a.textContent, a.getAttribute('href')]), ['Check Asana', 'https://app.asana.com/0/1/1201']);
    await t.ctx.close();

    /* a failure is never sent again by itself: Look again opens the form with what Asana holds and what was asked for */
    for (const [what, w0] of [['failed', { status: 'failed', error: FX.SAY.busy }], ['waited too long', { status: 'waiting', asked_at: iso(real - 11 * 60e3) }]]) {
      t = await see({ writes: [wr(w0.status, { exclusiveExpiresOn: { from: '2026-05-05', to: '2027-03-01' } }, w0)], days: { exclusiveExpiresOn: '2027-09-30' } }); p = t.page;
      await p.click('#datesAct'); await p.waitForSelector('#datesSheet[open]');
      check('dates: ' + what + ': the form with Asana\'s date and theirs, nothing sent', [await p.$eval('#da-exclusiveExpiresOn', i => i.value), await p.$eval('#da-exclusiveExpiresOn', i => i.closest('.da-f').querySelector('small').textContent), t.fixes.length], ['2027-09-30', 'You asked for Mar 1, 2027. Use it', 0]);
      await p.click('[data-use-date]'); await p.click('#datesSave'); await p.waitForFunction(() => /Saving/.test((document.getElementById('datesLine') || {}).textContent || ''));
      check('dates: ...saved again from there, over what the form showed', t.fixes, [{ p_id: 'p1', p_set: { exclusiveExpiresOn: { from: '2027-09-30', to: '2027-03-01' } } }]);
      await t.ctx.close();
    }
    t = await see({ writes: [wr('failed', { closedOn: { from: '2027-03-03', to: null }, ccOn: { from: '2027-02-15', to: '2027-02-15' } }, { error: FX.SAY.changed, seen: { ccOn: '2027-04-04' } })], days: { closedOn: '2027-03-03', ccOn: '2027-04-04' } }); p = t.page;
    await p.click('#datesAct'); await p.waitForSelector('#datesSheet[open]');
    check('dates: a Contract closing that only had to stay is not said to have been asked for; the cleared Closed is', await p.$$eval('#datesForm [data-use-date]', b => b.map(x => x.getAttribute('data-for'))), ['closedOn']);
    await t.ctx.close();
    t = await see({ days: { exclusiveOn: '2026-06-01', exclusiveExpiresOn: '2026-07-01' } });
    const past = await dates(t.page); await t.ctx.close(); t = await see();
    check('dates: the list calls the exclusive\'s dates what the form does, done or ahead', [past, (await dates(t.page)).filter(x => /^Exclusive/.test(x))], [['Exclusive startsJun 1, 2026', 'Exclusive endsJul 1, 2026'], ['Exclusive startsJun 1, 2026', 'Exclusive endsJun 1, 2027']]);
    await t.ctx.close();

    /* Asana had something newer */
    const NEWER = wr('failed', END, { error: FX.SAY.changed, seen: { exclusiveExpiresOn: '2027-03-14' } });
    t = await see({ writes: [NEWER] }); p = t.page;
    check('dates: newer in Asana', await text(p, '#datesLine'), 'Not saved. Asana already says Mar 14, 2027 for Exclusive ends. Look again');
    await shot(p, 'dates-1280-newer');
    await p.click('#datesAct');
    check('dates: Look again waits first: the form stays shut', [await text(p, '#datesLine'), await isOpen(p)], ['Reading Asana\'s new date…', false]);
    t.T.properties[0].asana = Object.assign({}, t.T.properties[0].asana, { fields: fieldsOf(Object.assign({}, DAY, { exclusiveExpiresOn: '2027-03-14' })) });
    await p.waitForFunction(() => { const d = document.getElementById('datesSheet'); return d && d.open; });
    check('dates: then it opens with Asana\'s date and the person\'s own beside it, nothing sent', [await p.$eval('#da-exclusiveExpiresOn', i => i.value), await p.$eval('#da-exclusiveExpiresOn', i => i.closest('.da-f').querySelector('small').textContent), t.fixes.length],
      ['2027-03-14', 'You asked for Sep 1, 2027. Use it', 0]);
    await shot(p, 'dates-1280-lookagain');
    await p.click('[data-use-date]'); await p.click('#datesSave'); await p.waitForFunction(() => /Saving/.test((document.getElementById('datesLine') || {}).textContent || ''));
    check('dates: their own date, against Asana\'s newer one', t.fixes, [{ p_id: 'p1', p_set: { exclusiveExpiresOn: { from: '2027-03-14', to: '2027-09-01' } } }]);
    await t.ctx.close();
    t = await see({ writes: [NEWER] }, { init: () => { window.__datesPollMs = 100; } }); p = t.page;
    await p.click('#datesAct'); await p.evaluate(() => { const n = Date.now; Date.now = () => n() + 11 * 60000; });
    await p.waitForFunction(() => /has not reached/.test(document.getElementById('datesLine').textContent));
    check('dates: ten minutes on, it says so and links to Asana', [await text(p, '#datesLine'), await p.$eval('#datesLine a', a => a.textContent)], ['Asana\'s new date has not reached this page yet. Look at it in Asana.', 'Look at it in Asana']);
    await t.ctx.close();

    /* "More dates" opens by itself for a date inside it */
    { const open = x => x.page.$eval('#datesMore', d => d.open);
      let y = await see(); await y.page.click('#datesBtn'); await y.page.click('#datesMore summary'); await y.page.evaluate(() => GVC_JP.reload()); await y.page.waitForTimeout(900);
      check('dates: "More dates" opened by hand stays open when the page draws itself again', await open(y), true);
      await y.page.click('#datesCancel'); await y.page.click('#datesBtn');
      check('dates: ...and is shut again after Cancel', await open(y), false); await y.ctx.close();
      let x = await see({ writes: [wr('failed', { boardApprovedOn: { from: null, to: '2027-03-01' } }, { error: FX.SAY.busy })] }); await x.page.click('#datesAct'); await x.page.waitForSelector('#datesSheet[open]');
      check('dates: "More dates" opens by itself for a date in it that was asked for', [await open(x), await x.page.$eval('#da-boardApprovedOn', i => i.closest('.da-f').querySelector('small').textContent)], [true, 'You asked for Mar 1, 2027. Use it']); await x.ctx.close();
      x = await see({ writes: [wr('done', { closedOn: { from: '2026-11-30', to: null } })] }); await x.page.click('#datesBtn');
      check('dates: ...and for one just cleared', await open(x), true); await x.ctx.close();
      x = await see(); await x.page.click('#datesBtn'); await x.page.click('#datesMore summary'); await x.page.fill('#da-estListingOn', '2027-03-01'); await x.page.click('#datesMore summary');
      await x.page.evaluate(() => GVC_JP.reload()); await x.page.waitForTimeout(900);
      check('dates: ...and for one typed, when the page draws itself again', await open(x), true); await x.ctx.close();
      x = await see(); await x.page.click('#datesBtn'); await x.page.click('#datesMore summary'); await x.page.fill('#da-estListingOn', '2009-03-01'); await x.page.click('#datesMore summary'); await x.page.click('#datesSave');
      check('dates: a refusal about a date behind a shut "More dates" opens it', [await open(x), /Est\. listing/.test(await x.page.$eval('#datesErr', e => e.textContent))], [true, true]); await x.ctx.close();
      x = await see({ days: {}, asana: { fields: fieldsOf({}), kept: { dates: { boardApprovedOn: '2027-02-02', estListingOn: '2027-02-02' } } } }); await x.page.click('#datesBtn');
      check('dates: no "An earlier task had" for the pitch, est. listing or board dates', await x.page.$$eval('#datesForm [data-use-date]', b => b.length), 0); await x.ctx.close(); }

    /* words: none yet, a rental, a kept date */
    t = await see({ days: {}, asana: { fields: fieldsOf({}), kept: { dates: { ccOn: '2027-02-02' } } } }); p = t.page;
    check('dates: none yet: Add the dates', await text(p, '#datesBtn'), 'Add the dates');
    await p.click('#datesBtn');
    check('dates: a date kept from an earlier task is a hint and the box is empty', [await p.$eval('#da-ccOn', i => i.value), await p.$eval('[data-for="ccOn"]', b => b.parentElement.textContent)], ['', 'An earlier task had Feb 2, 2027. Use it']);
    await p.click('#datesMore summary'); await p.click('[data-for="ccOn"]');
    check('dates: Use it fills the box and Save comes on', [await p.$eval('#da-ccOn', i => i.value), await p.$eval('#datesSave', b => b.disabled)], ['2027-02-02', false]);
    await t.ctx.close();
    t = await see({ prop: { kind: 'rental' } }); await t.page.click('#datesBtn');
    check('dates: a rental\'s words, and no Contract closing', [await t.page.$$eval('#datesForm label', l => l.map(x => x.textContent)), await text(t.page, '#dah-closedOn')], [['Exclusive starts', 'Exclusive ends', 'Listed', 'Application accepted', 'Lease signed', 'Pitch', 'Est. listing', 'Board package', 'Board interview', 'Board approved', 'Rented'], 'Only once the lease has started.']);
    await t.ctx.close();

    /* who, and when it is off */
    const drawn = async (o, extra) => { const x = await see(o, extra); const n = [await has(x.page, '#datesBtn'), await has(x.page, '#datesLine')]; const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : n; };
    const FAILED = [wr('failed', END, { error: FX.SAY.busy })];
    check('dates: an ops manager on a listing in their market', await drawn({ who: OPS }), [1, 0]);
    check('dates: an agent and marketing get neither the link nor the line', [await drawn({ who: AGENT, writes: FAILED }), await drawn({ who: MKT, writes: FAILED })], [[0, 0], [0, 0]]);
    check('dates: an agent still sees the new date itself', await (async () => { const x = await see({ who: AGENT, writes: [wr('waiting', END)] }); const d = await dates(x.page); await x.ctx.close(); return d.some(y => /Sep 1, 2027/.test(y)); })(), true);
    check('dates, the app gone quiet: the link stays, shut, with the reason', await (async () => { const x = await see({ sw: { checked_at: iso(real - 16 * 60e3) } }); const b = await x.page.$('#datesBtn'); await shot(x.page, 'away-dates'); const r = [await b.textContent(), await b.isDisabled(), await b.getAttribute('aria-describedby'), await text(x.page, '#datesAway'), await has(x.page, '#datesSheet'), x.errors]; await x.ctx.close(); return r; })(),
      ['Change the dates', true, 'datesAway', FX.awaySays('the dates'), 0, []]);
    check('dates: a page left open for an hour still opens its form', await (async () => { const x = await see(); await x.page.evaluate(() => { const n = Date.now.bind(Date); Date.now = () => n() + 3600e3; }); await x.page.setViewportSize({ width: 390, height: 844 }); await x.page.waitForTimeout(400); await x.page.setViewportSize({ width: 1280, height: 900 }); await x.page.waitForTimeout(400); if (!(await x.page.$eval('#datesBtn', b => b.offsetParent !== null).catch(() => false))) await x.page.click('#allDates'); const a = await x.page.$eval('#datesBtn', b => b.disabled); await x.page.click('#datesBtn'); const r = [a, await isOpen(x.page), await has(x.page, '#datesAway')]; await x.ctx.close(); return r; })(), [false, true, 0]);
    check('dates: not when off, unsaid, or on only for another market; shut when the app has gone quiet', [await drawn({ sw: { detail: 'off' } }), await drawn({ sw: null }), await drawn({ sw: { checked_at: iso(real - 16 * 60e3) } }), await drawn({ sw: { detail: 'on:NJ' } })], [[0, 0], [0, 0], [1, 0], [0, 0]]);
    check('dates: not with no Asana task, a gone one, or an archived listing', [await drawn({ prop: { asana_gid: null } }), await drawn({ asana: { gone: true } }), await drawn({ prop: { stage: 'Archived' } })], [[0, 0], [0, 0], [0, 0]]);
    check('dates: not on a development', await drawn(null, { path: '/workspace/job/?dev=619-example-ave' }), [0, 0]);
    // the edit buttons follow the market (0051): an ops manager reads another state's listing, and edits none of it
    const edits = async who => { const x = await see({ who, sw: null }); const n = [await has(x.page, '#factsCard [data-edit]') > 0, await has(x.page, '#agentsHost button') > 0]; await x.ctx.close(); return n; };
    check('edit buttons: an ops manager in their own market, and on another state\'s listing', [await edits(OPS), await edits(OPSFL)], [[true, true], [false, false]]);

    /* a fact whose send failed (Facts): one plain line under it, gone after a good save, and for the people who can change it */
    const sent = (field, value, status, over) => Object.assign({ id: field + status, property_id: 'p1', field, asana_field: 'x', value, asked_by: 'Owner Sample', status, error: status === 'failed' ? FX.SAY.changed : null, asked_at: iso(real - 60e3) }, over || {});
    const fact = async (writes, o) => { const x = await see(Object.assign({ sw: null, writes }, o)); const v = await text(x.page, '[data-fact="zip"] [data-unsent]'); const e = x.errors.slice(); await x.ctx.close(); return e.length ? e : v; };
    check('facts: a failed zip says so under the zip', await fact([sent('zip', '10001', 'failed')]), 'Not saved in Asana: it already has a different value there.');
    check('facts: a failure is a day\'s news', [await fact([sent('zip', '10001', 'failed', { asked_at: iso(real - 23 * 3600e3) })]) !== null, await fact([sent('zip', '10001', 'failed', { asked_at: iso(real - 25 * 3600e3) })])], [true, null]);
    check('facts: raw text from an older row is never shown', await fact([sent('zip', '10001', 'failed', { error: 'Asana answered 500: <b>x</b>' })]), 'Asana could not be updated: something went wrong. Tell Matt.');
    check('facts: gone after a good save, one on its way, or a good one from the Errors page', [await fact([sent('zip', '10001', 'done'), sent('zip', '10001', 'failed', { asked_at: iso(real - 3600e3) })]), await fact([sent('zip', '10001', 'waiting'), sent('zip', '10001', 'failed', { asked_at: iso(real - 3600e3) })]),
      await fact([wr('done', { zip: { from: '10002', to: '10001' } }), sent('zip', '10001', 'failed', { asked_at: iso(real - 3600e3) })])], [null, null, null]);
    check('facts: gone once Asana holds the value anyway', await fact([sent('zip', '10002', 'failed')]), null);
    check('facts: an agent and an ops manager from another state see no such line', [await fact([sent('zip', '10001', 'failed')], { who: AGENT }), await fact([sent('zip', '10001', 'failed')], { who: OPSFL })], [null, null]);

    // a changed zip on its way: the Asana value is named as the old one, with nothing left for the person to do
    { const own = { core: { facts: { zip: { value: '10001', source: 'Matt', bySource: { Asana: '10002', Matt: '10001' } } } } };
      const going = async st => { const x = await see({ sw: null, writes: [sent('zip', '10001', st)], prop: own }); const r = [await text(x.page, '[data-fact="zip"] [data-sending]'), /Asana says 10002/.test(await text(x.page, '[data-fact="zip"]')), /\d+ facts? disagree/.test(await x.page.evaluate(() => document.body.textContent))]; await x.ctx.close(); return r; };
      own.core.facts.zip.bySource.DE = '10004';
      { const x = await see({ sw: null, writes: [sent('zip', '10001', 'waiting')], prop: own }); const row = await text(x.page, '[data-fact="zip"]'); await x.ctx.close();
        check('facts: with Elliman\'s different too, the one being sent is still nobody\'s to change', [/Asana still says 10002/.test(row), /Change it in Asana/.test(row), /DE says 10004/.test(row)], [true, false, true]); }
      delete own.core.facts.zip.bySource.DE;
      check('facts: a zip still being sent says Asana is being updated; once that failed the plain warning is back', [await going('waiting'), await going('failed')],
        [['Asana still says 10002. The workspace is updating it, so there is nothing for you to do.', false, false], [null, true, true]]);
      { const x = await see({ sw: null, writes: [wr('waiting', { zip: { from: '10002', to: '10001' } })], prop: own }, { init: () => { window.__datesPollMs = 700; } }); const r = [!!(await x.page.$('[data-fact="zip"] [data-sending]')), /\d+ facts? disagree/.test(await x.page.evaluate(() => document.body.textContent))]; await x.ctx.close();
        check('facts: the same while the Errors page\'s own fix is being sent', r, [true, false]); } }
    // a copy that failed: what to copy by hand comes into view, for a Drive link and for a folder's path
    { const x = await see(null); await x.page.setViewportSize({ width: 390, height: 700 });
      check('copy: when it fails, the line to copy by hand is on the screen (a link, a path)', await x.page.evaluate(async () => {
        document.documentElement.style.overflowAnchor = 'none';   // an iPhone doesn't hold the page still by itself when something above grows
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        const out = []; for (const t of ['https://drive.google.com/file/d/X/view', 'G:\\Shared drives\\Sample']) {
          const el = document.createElement('p'); document.querySelector('main').appendChild(el); scrollTo(0, 0);
          await GVC_JP.drive.copy(t, 'ok', el); const seen = () => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; };
          // a card above it loads late: the line stays on the screen; once the person has moved, the page is left where they put it
          const late = h => { const d = document.createElement('div'); d.style.height = h + 'px'; document.querySelector('main').prepend(d); return new Promise(r => setTimeout(r, 200)); };
          await new Promise(r => setTimeout(r, 100)); await late(900);
          const kept = seen(); document.dispatchEvent(new Event('wheel')); scrollTo({ top: 0, behavior: 'instant' }); await late(50); out.push([el.textContent.includes(t), kept, Math.round(scrollY) < 60]); } return out; }), [[true, true, true], [true, true, true]]); await x.ctx.close(); }
    // the Listed date (0086): a box in sight from Active on, and asked about before it is sent, in the market's own words
    { const was = FX.nyDay(real - 30 * 864e5), now = FX.nyDay(real - 10 * 864e5), far = FX.nyDay(real - 300 * 864e5), days = Object.assign({ listedOn: was }, DAY);
      let x = await see({ days }); let q = x.page; await q.click('#datesBtn');
      check('listed: a box in sight with what Asana holds, and no note sending you to Asana', [await q.$$eval('#datesForm > .da-grid #da-listedOn', e => e.map(i => i.value)), await has(q, '#datesListed')], [[was], 0]);
      await q.fill('#da-listedOn', ''); await q.click('#datesSave');
      check('listed: never cleared, said in the form, nothing sent', [await text(q, '#datesErr'), await q.$eval('#datesForm', f => f.hidden), x.fixes.length], ['Listed can be changed but not cleared.', false, 0]);
      await q.fill('#da-listedOn', now); await q.click('#datesSave');
      check('listed: asks before anything is sent', [await text(q, '#datesSureText'), await text(q, '#datesYes'), await focusId(q), x.fixes.length], ['Save the new Listed date? Asana may add a Just Listed step. The person on it and anyone following the task may get an email.', 'Yes, save it', 'datesSureText', 0]);
      await q.click('#datesBack');
      check('listed: Back returns to what was typed', [await q.$eval('#datesForm', f => f.hidden), await q.$eval('#da-listedOn', i => i.value), x.fixes.length], [false, now, 0]);
      await q.click('#datesSave'); await q.waitForTimeout(700); await q.click('#datesYes'); await q.waitForSelector('#datesLine');
      check('listed: yes sends the one change, with what the person saw', x.fixes, [{ p_id: 'p1', p_set: { listedOn: { from: was, to: now } } }]);
      await x.ctx.close();

      x = await see({ days }); q = x.page; await q.click('#datesBtn'); await q.fill('#da-contractOn', ''); await q.fill('#da-listedOn', far); await q.click('#datesSave'); await q.dblclick('#datesYes');
      const first = await text(q, '#datesSureText'); await q.waitForTimeout(700); await q.dblclick('#datesYes');
      const second = await text(q, '#datesSureText');
      check('listed: with a clearing and a year that may be a slip, three questions, and a double press answers only one', [first, second.indexOf('Save the new Listed date?'), x.fixes.length], ['Is the year right? Listed: ' + FX.words(far) + '.', 0, 0]);
      await q.waitForTimeout(700); await q.click('#datesYes'); await q.waitForSelector('#datesLine');
      check('listed: ...then it is sent once', x.fixes.length, 1);
      await x.ctx.close();

      if (process.env.SHOTS) for (const w of [390, 1280]) { const y = await see({ days }, { width: w, height: 900 }); await y.page.setViewportSize({ width: w, height: 900 }); await y.page.waitForTimeout(400); await y.page.evaluate(() => document.getElementById('datesBtn').click()); await y.page.fill('#da-listedOn', now); await y.page.evaluate(() => document.getElementById('datesSave').click());
        await y.page.screenshot({ path: require('path').join(process.env.SHOTS, 'listed-ask-' + w + '.png') }); await y.ctx.close(); }
      const words = async (market, type) => {
        const y = await see({ days, sw: { detail: 'on:NYC,NJ,FL' }, prop: { market }, asana: { fields: Object.assign(fieldsOf(days), type ? { 'ℹ️ Property Type': type } : {}) } });
        await y.page.click('#datesBtn'); await y.page.fill('#da-listedOn', now); await y.page.click('#datesSave'); const w = await text(y.page, '#datesSureText'); await y.ctx.close(); return w; };
      check('listed: New Jersey, Florida and a New York new development each say their own', [await words('NJ'), await words('FL'), await words('NYC', '🏗️ New Development')], [
        'Save the new Listed date? Asana may add 2 Just Listed steps. The people on them and anyone following the task may get an email.',
        'Save the new Listed date? Asana may add steps. The people on them and anyone following the task may get an email.',
        'Save the new Listed date? Anyone following the task may get an email.']);
      const boxAt = async (stage, d) => { const y = await see({ days: d, prop: { stage } }); await y.page.click('#datesBtn'); const n = [await has(y.page, '#datesForm > .da-grid #da-listedOn'), await has(y.page, '#da-listedOn')]; await y.ctx.close(); return n; };
      check('listed: no box on a listing in prep, unless Asana holds a date', [await boxAt('Prep', DAY), await boxAt('Prep', days)], [[0, 0], [1, 1]]);
    }
    { const x = await see({ days: { pitchedOn: '2026-12-15' }, asana: { fields: fieldsOf({ pitchedOn: '2026-12-15' }) }, prop: { stage: 'Pitch', milestones: { pitchedOn: { on: '2026-12-15' } } } }); await x.page.click('#datesBtn');
      check('dates: on a pitch: Pitch and Est. listing in sight, the exclusive\'s two behind "More dates", no deal dates, and no note about Asana\'s field', [await x.page.$('#datesPitch'), await x.page.$$eval('#datesForm > .da-grid input', e => e.map(i => i.dataset.key)), await x.page.$$eval('#datesMore input', e => e.map(i => i.dataset.key))],
        [null, ['pitchedOn', 'estListingOn'], ['exclusiveOn', 'exclusiveExpiresOn']]); await x.ctx.close(); }
    // an agent can't open Asana's stage from here: told whom to ask; the footer's Ask Matt shows the address as well as opening an email
    { const x = await see({ who: AGENT }); check('stages: an agent is told whom to ask when the deal has moved on', [await text(x.page, '#moveOnAsk'), await has(x.page, '#moveOn')], ['Moved on? Tell Matt or an ops manager.', 0]);
      await x.page.evaluate(() => { const a = document.getElementById('askMatt'); a.addEventListener('click', e => e.preventDefault()); a.click(); });
      check('footer: Ask Matt shows the address once pressed', await text(x.page, '#askAt'), 'Email matthew@gvcrealestateteam.com'); await x.ctx.close(); }

    /* View as */
    t = await see({ writes: [wr('failed', END, { error: FX.SAY.busy })] }, { init: () => { window.__datesPollMs = 100; sessionStorage.setItem('gvc.viewas', 'ops-nyc'); } }); p = t.page;
    check('dates: View as: drawn, disabled, "Preview only"', [await p.$eval('#datesBtn', b => b.disabled), await p.$eval('#datesControl', c => c.textContent.trim()), await p.$eval('#datesAct', b => b.disabled)], [true, 'Change the dates Preview only', true]);
    check('dates: View as: the two "Preview only" are one size', await p.$$eval('.da .sa-pre', e => e.map(x => getComputedStyle(x).fontSize + ' ' + getComputedStyle(x).color)).then(s => [s.length, new Set(s).size]), [2, 1]);
    await p.evaluate(() => { ['datesBtn', 'datesAct'].forEach(i => document.getElementById(i).dispatchEvent(new MouseEvent('click', { bubbles: true }))); });
    check('dates: View as: a forced click opens and sends nothing', [await isOpen(p), t.fixes.length], [null, 0]);
    await t.ctx.close();

    /* a phone */
    t = await see(null, { phone: true }); p = t.page;
    await shot(p, 'dates-390-closed');
    check('dates: phone: the link is 44 px to tap', await p.$eval('#datesBtn', b => b.getBoundingClientRect().height >= 44), true);
    await p.click('#datesBtn');
    check('dates: phone: a modal sheet at the foot, one date a row, 44 px boxes at 16 px type, Save and Cancel full width and in view, nothing sideways', await p.evaluate(() => {
      const d = document.getElementById('datesSheet'); d.querySelector('#datesMore').open = true; const r = d.getBoundingClientRect(), ins = [...d.querySelectorAll('input')], b = [...d.querySelectorAll('.da-foot button')].map(x => x.getBoundingClientRect());
      return [d.matches(':modal'), Math.abs(r.bottom - innerHeight) <= 1, new Set(ins.map(i => Math.round(i.getBoundingClientRect().left))).size, ins.every(i => i.getBoundingClientRect().height >= 44 && parseFloat(getComputedStyle(i).fontSize) >= 16),
        b.every(x => x.width >= r.width - 40 && x.height >= 44 && x.bottom <= innerHeight), d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth]; }), [true, true, 1, true, true, true]);
    if (process.env.SHOTS) await p.screenshot({ path: require('path').join(process.env.SHOTS, 'dates-390-form.png') });
    await p.fill('#da-contractOn', ''); await p.click('#datesSave');
    if (process.env.SHOTS) await p.screenshot({ path: require('path').join(process.env.SHOTS, 'dates-390-clear.png') });
    await p.click('#datesYes'); await p.waitForSelector('#datesLine');
    check('dates: phone: the status line is whole', [await text(p, '#datesLine'), await p.$eval('#datesLine', e => e.scrollWidth <= e.clientWidth), t.errors], ['Saving to Asana. This takes about a minute.', true, []]);
    await shot(p, 'dates-390-waiting');
    await t.ctx.close();
    t = await see({ writes: [NEWER] }, { phone: true }); p = t.page; await shot(p, 'dates-390-newer');
    check('dates: phone: "Look again" is 44 px and leaves the sentence\'s lines as they were', await p.$eval('#datesLine', n => { const b = document.getElementById('datesAct'), tall = b.getBoundingClientRect().height, was = n.getBoundingClientRect().height;
      b.style.cssText = 'display:inline;margin:0;padding:0'; return [tall >= 44, Math.abs(n.getBoundingClientRect().height - was) <= 1]; }), [true, true]);
    await t.ctx.close();
  }

  /* ---------- a home for sale and for rent at once: one line under its name ---------- */
  if (part(30)) {
    const LINK = 'https://www.elliman.com/listing/sample/9301';
    const both = (prop, de, sr) => {
      const R = rowsFor();
      Object.assign(R.properties[0], prop);
      R.properties[0].asana = Object.assign({}, R.properties[0].asana, { section: '🔵 Accepted Offer/Attorney Review', fields: { 'Sale/Rent': sr || 'For Sale or Rent' } });
      R.de_listings = [Object.assign({ de_listing_id: '9301', kind: 'rental', feed: 'featured', property_id: 'p1', last_seen: iso(NOW - 864e5), raw: { price: 4000, status: 'Active', listingUrl: LINK } }, de)];
      return R;
    };
    const at = async (rows, o) => { t = await open(browser, Object.assign({ path: '/workspace/job/?listing=100-example-st-4a', rows }, o)); p = t.page; return t; };
    const line = async () => (await text(p, '#alsoRentHost')) || null, asked = () => t.urls.filter(u => /^de_listings/.test(u)).length, FOR = 'or $4,000 a month', warn = () => p.$eval('#nowLine', e => e.hidden ? '' : e.textContent);   // the rent sits right after the price, a link to it on Elliman

    await at(both());
    check('also for rent: the line, its link, one read, nothing written', [await line(), await p.$$eval('#alsoRentHost a', e => e.map(a => [a.textContent, a.href, a.target, a.rel])), asked(), t.saves, t.writes, t.errors],
      [FOR, [['$4,000 a month', LINK, '_blank', 'noopener']], 1, [], [], []]);
    check('also for rent: it reads as one line with the price', /^\$[\d,]+ or \$4,000 a month$/.test(await text(p, '#price')), true);
    await p.evaluate(() => GVC_JP.redraw());
    check('also for rent: a redraw keeps it, and asks nothing again', [await line(), asked()], [FOR, 1]);
    await t.ctx.close();
    for (const [stage, sr, more] of [['Accepted offer', 'For Rent', 'The offer is on the rental.'], ['In contract', 'For Rent', 'The contract is on the rental.'], ['In contract', 'For Sale', ''], ['Accepted offer', 'For Sale or Rent', ''], ['Live', 'For Rent', '']]) {
      await at(both({ stage }, {}, sr));
      check('also for rent: ' + stage + ', Asana says ' + sr, [await line(), await warn()], [FOR, more]);
      await t.ctx.close();
    }
    await at(both({}, { raw: { price: null, status: 'Active', listingUrl: null } }));
    check('also for rent: no rent and no link', [await line(), await p.$('#alsoRentHost a')], ['or for rent', null]);
    await t.ctx.close();
    for (const [status, word] of [['ActiveUnderContract', 'Contract signed'], ['Pending', 'Pending']]) {
      await at(both({}, { raw: { price: 4000, status, listingUrl: LINK } }));
      check('also for rent: a rental ' + status + ' is listed, not for rent', await line(), FOR + ', ' + word.charAt(0).toLowerCase() + word.slice(1));
      await t.ctx.close();
    }
    await at(both({}, { raw: { price: 4000, status: 'Active', listingUrl: 'https://example.com/listing/9301' } }));
    check('also for rent: a link that is not Elliman\'s is words only', [await line(), await p.$('#alsoRentHost a')], [FOR, null]);
    await t.ctx.close();
    // the listing loaded again on the same page: a failed read keeps the line, a read that finds no rental takes it away
    const again = both(), refused = [];
    const reload = async () => { const n = asked(); await p.evaluate(() => GVC_JP.reload()); for (let i = 0; i < 50 && asked() === n; i++) await p.waitForTimeout(100); await p.waitForTimeout(300); return [await line(), asked() - n]; };
    await at(again, { refuseTables: refused });
    refused.push('de_listings');
    const failed = await reload();
    refused.pop(); again.de_listings = [];
    check('also for rent: loaded again, a failed read keeps the line and an empty one takes it away', [failed, await reload(), t.errors], [[FOR, 1], [null, 1], []]);
    await t.ctx.close();
    await at(both(), { members: [{ name: 'Katie Cook', initials: 'KC', role: 'team' }] });
    check('also for rent: an agent who may open the listing', [await line(), asked(), t.errors], [FOR, 1, []]);
    await t.ctx.close();
    for (const [why, rows, o, reads] of [['the read failed', both(), { refuseTables: ['de_listings'] }, 1], ['last seen 8 days ago', both({}, { last_seen: iso(NOW - 8 * 864e5) }), {}, 1], ['marked Not ours', both({}, { ignored: true }), {}, 1], ['a rental listing', both({ kind: 'rental' }), {}, 0],
      ['a sold one', both({ stage: 'Sold' }), {}, 0], ['another state\'s agent', both(), { members: [{ name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ' }] }, 0]]) {
      await at(rows, o);
      check('also for rent: nothing, ' + why, [await line(), asked(), t.errors], [null, reads, []]);
      await t.ctx.close();
    }
    for (const width of [1280, 390]) {
      await at(both({ stage: 'Accepted offer' }, {}, 'For Rent'));
      await p.setViewportSize({ width, height: 844 }); await settle(p);
      check('also for rent at ' + width + ': inside the page', await p.evaluate(() => { const r = document.getElementById('alsoRentHost').getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth, document.documentElement.scrollWidth <= innerWidth + 1]; }), [true, true]);
      if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/listing-' + width + '.png' });
      await t.ctx.close();
    }
  }

  /* --- R11: the stage moves in New Jersey and Florida, each on its own switch, and a one-house development's Stages and dates card --- */
  if (part(31)) {
    const KIND = { NJ: 'stage-write-nj', FL: 'stage-write-fl' };
    const S = (kind, detail, over) => Object.assign({ kind, checked_at: iso(Date.now()), ok: true, detail }, over || {});
    const HELD = '1212670906141693';   // assets/js/stage-moves.js PIPELINE_HELD
    const SHAPE = { sale: { market: 'NJ', kind: 'sale' }, rental: { market: 'NJ', kind: 'rental' }, florida: { market: 'FL', kind: 'sale' } };
    const N = '5 Shore Rd', AT = '/workspace/job/?listing=5-shore-rd', X = '🗓️ Exclusive Date';
    const book = (shape, prop, asana, sw) => { const R = rowsFor(), r = R.properties.find(x => x.id === 'p7');
      Object.assign(r, { asana_gid: '1207', label: N }, SHAPE[shape] || {}, prop || {}); r.asana = Object.assign({ gid: '1207', projectGid: 'PX', section: 'Active', permalink: 'https://app.asana.com/0/1/1207' }, asana || {});
      R.sync_state = sw === undefined ? [S(KIND[r.market], 'on+back')] : sw; return R; };
    const JAMES = { name: 'James Sample', initials: 'JS', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }, KARL = { name: 'Karl Sample', initials: 'KS', role: 'ops', market: 'FL', markets: ['FL'] };
    const go = (rows, o) => open(browser, Object.assign({ path: AT, rows, members: [{ name: 'Owner Sample', initials: 'OS', role: 'owner' }] }, o || {}));
    const n = (pg, sel) => pg.$$eval(sel, e => e.length);
    // what the page draws: [the trigger's words, the quiet line, the still-being-built line, errors]
    const drawn = async (rows, o) => { const x = await go(rows, o); const r = [await text(x.page, '#stageAskBtn'), await text(x.page, '#stageBringBack'), await text(x.page, '#stageBuilding')]; if (x.errors.length) r.push(x.errors); await x.ctx.close(); return r; };
    const confirm = async (rows, move) => { const x = await go(rows); await x.page.click('#stageAskBtn'); if (move) await x.page.click('[data-stage-move="' + move + '"]'); const s = await text(x.page, '#stageConfirmText'); await x.ctx.close(); return s; };
    const OFF = 'Take it off the market', BACK = 'Bring it back', FELL = 'Did the deal fall through?', APP = 'Did the application fall through?', GR = { section: '🪦 Graveyard' };
    const BUILT = 'This house is still being built. When it\'s ready to list, move it to In Prep to List in Asana.';
    const QOFF = 'To bring it back, move it in Asana.', QDEAL = 'If the deal falls through, move it back to Active in Asana.', NONE = ' Asana adds no new checklist.';

    for (const shape of ['sale', 'rental', 'florida']) {
      const mine = KIND[SHAPE[shape].market], other = KIND[SHAPE[shape].market === 'NJ' ? 'FL' : 'NJ'];
      const deal = shape === 'rental' ? APP : FELL, b = (st, a, sw) => drawn(book(shape, { stage: st }, a, sw)), DATED = Object.assign({ fields: { [X]: '2026-11-02' } }, GR);
      check('markets, ' + shape + ', switched on: the same moves by stage as New York', await Promise.all([b('Prep'), b('Live'), b('Off market', GR), b('Accepted offer'), b('In contract'), b('Sold')]),
        [['Stop this listing', null, null], [OFF, null, null], [BACK, null, null], [deal, null, null], [deal, null, null], [null, null, null]]);
      check('markets, ' + shape + ', switched off (another market\'s switch lends it nothing): no control, and the quiet line on the stages New York shows it', await Promise.all([b('Live', null, [S('stage-write', 'on+back')]), b('Off market', DATED, []), b('In contract', null, [S(other, 'on+back')])]),
        [[null, null, null], [null, QOFF, null], [null, QDEAL, null]]);
      check('markets, ' + shape + ': a word 16 minutes old leaves the control there, shut; one that failed is off', [await (async () => { const x = await go(book(shape, { stage: 'Live' }, null, [S(mine, 'on', { checked_at: iso(Date.now() - 16 * 60e3) })])), q = [await text(x.page, '#stageAskBtn'), await x.page.$eval('#stageAskBtn', e => e.disabled).catch(() => null), !!(await text(x.page, '#stageAway'))]; await x.ctx.close(); return q; })(), (await b('Live', null, [S(mine, 'on', { ok: false })]))[0]], [[OFF, true, true], null]);
    }
    /* what each says Asana does, true for that market and that listing */
    check('markets: a take-off emails nobody in any market', await Promise.all([confirm(book('sale'), 'lost'), confirm(book('florida'), 'paused')]), ['We lost ' + N + '. The workspace moves the task in Asana. Nobody is emailed.', N + ' is off the market for now. The workspace moves the task in Asana. Nobody is emailed.']);
    check('markets: back to Active, by either move, brings no checklist', await Promise.all([confirm(book('sale', { stage: 'Off market' }, GR), 'back-active'), confirm(book('florida', { stage: 'In contract' })), confirm(book('rental', { stage: 'Accepted offer' }))]),
      [N + ' goes back to Active.' + NONE, 'The deal on ' + N + ' fell through. It goes back to Active.' + NONE, 'The application on ' + N + ' fell through. It goes back to Active.' + NONE]);
    const list = done => [{ block: 'prep', steps: [{ name: 'Photos', done: true }, { name: 'Sign', done }] }];
    const prep = (shape, on, ck) => confirm(book(shape, { stage: 'Off market' }, Object.assign({}, GR, { checklist: ck || [], fields: on === undefined ? {} : { [X]: on } })), 'back-prep');
    const P0 = N + ' goes back to In Prep to List.', YES = ' Asana adds its checklist and may email James, Ayuen, Sydney, Eric, Jonathan, Ilin, Matt and anyone following the task.', TWO = ' It already has a checklist, so there will be two. Nothing here removes the old one.';
    check('markets: back to In Prep in New Jersey: a checklist only while the exclusive date is empty; when that was not read, only what may happen', await Promise.all([prep('sale', null), prep('sale', '2026-11-02'), prep('sale')]), [P0 + YES, P0 + NONE, P0 + ' Asana may add its checklist and email people.']);
    check('markets: a checklist already there is said, finished or open, when another will come, and not when none will', await Promise.all([prep('sale', null, list(true)), prep('sale', null, list(false)), prep('sale', undefined, list(true)), prep('sale', '2026-11-02', list(false))]),
      [P0 + YES + TWO, P0 + YES + TWO, P0 + ' Asana may add its checklist and email people. It already has a checklist, so there may be two. Nothing here removes the old one.', P0 + NONE]);
    check('markets: Florida has no such checklist', await Promise.all([prep('florida', null, list(false)), prep('florida')]), [P0 + NONE, P0 + NONE]);
    check('markets: the quiet line says the same', [(await drawn(book('sale', { stage: 'Off market' }, Object.assign({ fields: { [X]: null } }, GR), [])))[1], (await drawn(book('sale', { stage: 'Off market' }, GR, [])))[1], (await drawn(book('florida', { stage: 'Off market' }, GR, [])))[1]],
      [QOFF + ' Moved to In Prep to List, it gets a new checklist and people may be emailed.', QOFF + ' Moved to In Prep to List, it may get a new checklist and people may be emailed.', QOFF]);
    /* who */
    const AG = m => ({ members: [{ name: 'Agent Sample', initials: 'AG', role: 'team', market: m, markets: [m] }] });
    check('markets, who: James has both states, Karl Florida alone, an agent neither', [(await drawn(book('sale'), { members: [JAMES] }))[0], (await drawn(book('florida'), { members: [JAMES] }))[0], (await drawn(book('florida'), { members: [KARL] }))[0], await drawn(book('sale', { stage: 'In contract' }), { members: [KARL] }), await drawn(book('sale'), AG('NJ')), await drawn(book('florida', { stage: 'In contract' }), AG('FL'))],
      [OFF, OFF, OFF, [null, null, null], [null, null, null], [null, null, null]]);
    { const as = k => ({ init: 'sessionStorage.setItem("gvc.viewas", "' + k + '")' });
      const x = await go(book('sale'), { ...as('ops-nj-fl') });
      check('markets, View as James: drawn, disabled, "Preview only", nothing to open', [await x.page.$eval('#stageAskBtn', b => [b.disabled, b.textContent]), await text(x.page, '#stageAskPreview'), await n(x.page, '#stageSheet')], [[true, OFF], 'Preview only', 0]); await x.ctx.close();
      check('markets, View as New York\'s ops manager: nothing', await drawn(book('sale'), as('ops-nyc')), [null, null, null]); }
    /* the whole of one move, the keyboard, both widths */
    for (const width of [1280, 390]) {
      const x = await go(book('sale'), { members: [JAMES] }), p = x.page;
      const shot = async (pg, nm) => { if (!process.env.SHOTS) return; await pg.evaluate(() => { const c = document.getElementById('stagesCard'); if (c) scrollTo(0, Math.max(0, c.getBoundingClientRect().top + scrollY - 330)); }); await pg.screenshot({ path: process.env.SHOTS + '/r11-' + nm + '-' + width + '.png' }); };
      await p.setViewportSize({ width, height: 844 }); await settle(p);
      const side = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
      await shot(p, 'take-off-link');
      await p.focus('#stageAskBtn'); await p.keyboard.press('Enter'); await shot(p, 'take-off-reasons');
      const first = await p.evaluate(() => document.activeElement.getAttribute('data-stage-move'));
      await p.keyboard.press('Escape');
      check('markets at ' + width + ': the keyboard opens it on its first row, and Escape shuts it with the focus back', [first, await p.evaluate(() => document.activeElement.id), await p.$eval('#stageSheet', d => d.open), await side()], ['lost', 'stageAskBtn', false, true]);
      await p.click('#stageAskBtn'); await p.click('[data-stage-move="lost"]'); await shot(p, 'take-off-confirm');
      check('markets at ' + width + ': Yes and Cancel are tall enough to tap, nothing scrolls sideways', [await p.$$eval('#stageYes, #stageNo', b => b.every(e => e.getBoundingClientRect().height >= 44)), await side()], [true, true]);
      await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('markets at ' + width + ': asked once, and the line says so', [x.asks, /^Avery marked it lost at .+\. Asana is updating\.$/.test(await text(p, '#stageLine')), await side(), x.errors], [[{ p_id: 'p7', p_move: 'lost' }], true, true, []]);
      await shot(p, 'take-off-waiting'); await x.ctx.close();
      if (process.env.SHOTS) for (const [nm, rows, open1] of [['bring-back-confirm', book('sale', { stage: 'Off market' }, Object.assign({ checklist: list(true), fields: { [X]: null } }, GR)), 'back-prep'], ['deal-confirm', book('florida', { stage: 'In contract' }), true],
        ['still-being-built', book('sale', { stage: 'Prep' }, { section: '🏗️TJ New Dev' }), null], ['switched-off', book('sale', { stage: 'Off market' }, GR, []), null]]) {
        const y = await go(rows, { members: [JAMES] }); await y.page.setViewportSize({ width, height: 844 }); await settle(y.page);
        if (open1) { await y.page.click('#stageAskBtn'); if (open1 !== true) await y.page.click('[data-stage-move="' + open1 + '"]'); }
        await shot(y.page, nm); await y.ctx.close();
      }
    }
    /* what each refusal and each reason reads as */
    { const no = async msg => { const x = await go(book('sale'), { askFail: msg }); await x.page.click('#stageAskBtn'); await x.page.click('[data-stage-move="lost"]'); await x.page.click('#stageYes'); await x.page.waitForFunction(() => document.getElementById('stageMsg').textContent); const s = await text(x.page, '#stageMsg'); await x.ctx.close(); return s; };
      check('markets: the database\'s two new refusals, one sentence each', await Promise.all([no('still being built'), no('on the pipeline'), no('switched off')]),
        ['This house is still being built. Reload the page, and say it\'s ready to list first.', 'This listing is on the new development pipeline too. Move it in Asana.', 'This can\'t be changed from here right now. Change it in Asana, or reload the page and try again in a few minutes.']);
      const SAY = require('../helper/asana-write.js').STAGE_SAY;
      const line = async k => { const R = book('sale'); R.asana_writes = [{ id: 'w', property_id: 'p7', field: 'stage', value: 'lost', asked_by: 'Avery Sample', status: 'failed', error: SAY[k], asked_at: iso(Date.now() - 6e4), done_at: null }]; const x = await go(R); const s = await text(x.page, '#stageLine'); await x.ctx.close(); return s; };
      check('markets: the desktop app\'s three new reasons read on after the colon', await Promise.all([line('built'), line('pipeline'), line('project')]),
        ['this house is still being built, so it can\'t be moved that way yet', 'this listing is on the new development pipeline too. Move it in Asana', 'this listing is in a different Asana project from its market\'s. Tell Matt'].map(s => 'Asana could not be updated: ' + s + '. Nothing changed. Try again')); }
    /* a house still being built */
    const TJ = { section: '🏗️TJ New Dev' };
    check('still being built, by its section: no control and one line, on or off; the same house launched has the control', await Promise.all([drawn(book('sale', { stage: 'Prep' }, TJ)), drawn(book('sale', { stage: 'Prep' }, TJ, [])), drawn(book('sale', { stage: 'Prep' }, { section: '🛠️ In Prep to List' }))]), [[null, null, BUILT], [null, null, BUILT], ['Stop this listing', null, null]]);
    check('still being built, with no section: a home of a development; one of none is a listing', await Promise.all([drawn(book('sale', { stage: 'Prep', dev_project_id: 'd1' }, { section: null })), drawn(book('sale', { stage: 'Prep' }, { section: null }))]), [[null, null, BUILT], ['Stop this listing', null, null]]);
    check('still being built: the line is for those who may mark a stage there', await Promise.all([drawn(book('sale', { stage: 'Prep' }, TJ), { members: [JAMES] }), drawn(book('sale', { stage: 'Prep' }, TJ), AG('NJ'))]), [[null, null, BUILT], [null, null, null]]);
    /* on the pipeline too */
    const REL = S('stage-write-pipeline', 'on'), NJ = S(KIND.NJ, 'on+back'), held = (sw, o) => drawn(book('sale', Object.assign({ asana_gid: HELD }, o), null, sw));
    const PIPE = 'This listing is on the new development pipeline too, so it can\'t be moved from here. To change its stage, move it in Asana.';
    { const line = async (sw, o, a, who) => { const x = await go(book('sale', Object.assign({ asana_gid: HELD }, o), a, sw), who), r = [await text(x.page, '#stagePipeline'), await text(x.page, '#stageBringBack'), await text(x.page, '#stageBuilding')]; await x.ctx.close(); return r; };
      check('on the pipeline too: one line says why there is no control, switched on or off, and goes once it is released', await Promise.all([line([NJ]), line([]), line([NJ, REL]), line([NJ], { asana_gid: '1207' })]), [[PIPE, null, null], [PIPE, null, null], [null, null, null], [null, null, null]]);
      check('on the pipeline too: off the market, or in a deal, the line that says how stands alone; still being built says so instead; nothing once sold or completed', await Promise.all([line([NJ], { stage: 'Off market' }, Object.assign({ fields: { [X]: '2026-11-02' } }, GR)), line([NJ], { stage: 'In contract' }), line([NJ], { stage: 'Prep' }, TJ), line([NJ], { stage: 'Sold' }), line([NJ], {}, { completed: true })]),
        [[null, QOFF, null], [null, QDEAL, null], [null, null, BUILT], [null, null, null], [null, null, null]]);
      check('on the pipeline too: the line is for those who may mark a stage there', await Promise.all([line([NJ], {}, null, { members: [JAMES] }), line([NJ], {}, null, AG('NJ'))]), [[PIPE, null, null], [null, null, null]]);
      if (process.env.SHOTS) for (const width of [1280, 390]) { const y = await go(book('sale', { asana_gid: HELD }, null, [NJ])); await y.page.setViewportSize({ width, height: 844 }); await settle(y.page); await y.page.screenshot({ path: process.env.SHOTS + '/r11-on-the-pipeline-' + width + '.png' }); await y.ctx.close(); } }
    check('on the pipeline too: no control until it is released, by a fresh word that says on; the same home off that list has it', [(await held([NJ]))[0], (await held([NJ, REL]))[0], (await held([REL]))[0], (await held([NJ, S('stage-write-pipeline', 'on', { checked_at: iso(Date.now() - 16 * 60e3) })]))[0], (await held([NJ, S('stage-write-pipeline', 'off')]))[0], (await held([NJ], { asana_gid: '1207' }))[0]],
      [null, OFF, null, null, null, OFF]);
    { const x = await go(book('sale'));
      check('markets: the market\'s word and the pipeline\'s are one read', x.urls.filter(u => /stage-write/.test(u)).map(decodeURIComponent), ['sync_state?kind=in.(stage-write-nj,stage-write-pipeline,stage-write-prep,stage-forward)&select=kind,checked_at,ok,detail']); await x.ctx.close(); }
    /* the folder button: an ops manager's own states only */
    const fold = async (shape, who) => { const x = await go(book(shape), { members: [who] }); const r = await n(x.page, '#folderMake'); await x.ctx.close(); return r; };
    check('folder: Make its folder is for an ops manager\'s own states', await Promise.all([fold('sale', JAMES), fold('sale', KARL), fold('florida', KARL)]), [1, 0, 1]);

    /* --- the card on the page of a development that is one house --- */
    const house = (prop, asana, sw, devOver) => { const R = book('sale', Object.assign({ stage: 'Live', dev_project_id: 'd1' }, prop), asana, sw); Object.assign(R.dev_projects[0], { house_listing_id: 'p7' }, devOver); return R; };
    const DEV = { path: '/workspace/job/?dev=619-example-ave' };
    const card = async (rows, o) => { const x = await go(rows, Object.assign({}, DEV, o)); const r = [await n(x.page, '#stagesCard'), await text(x.page, '#stageAskBtn')]; if (x.errors.length) r.push(x.errors); await x.ctx.close(); return r; };
    { const x = await go(house(), DEV), p = x.page;
      check('one house, listed: the Stages and dates card sits under the header and above Milestones, with the house\'s stages, and Milestones stays',
        await p.evaluate(() => { const c = document.getElementById('stagesCard'), m = document.getElementById('msHost'), h = document.querySelector('.hd'), F = Node.DOCUMENT_POSITION_FOLLOWING;
          return [!!(h.compareDocumentPosition(c) & F), !!(c.compareDocumentPosition(m) & F), !!c.querySelector('.step.cur') && /Active|Live/.test(c.querySelector('.step.cur').textContent), !!document.querySelector('#msList'), document.querySelector('h1').textContent.indexOf('619 Example Ave') === 0, document.querySelectorAll('h1 .pill').length >= 1]; }), [true, true, true, true, true, true]);
      const chips = async pg => pg.$$eval('.hd h1 .pill', e => e.map(c => c.textContent));
      check('one house, listed: the header says the stage the card says, then names the other as the development\'s', [await chips(p), /Live/.test(await p.$eval('#stagesCard .step.cur', e => e.textContent))], [['Live', 'Development: Design'], true]);
      { const y = await go(house({ stage: 'Prep' }, TJ), DEV), z = await go(house({ market: 'NYC' }, null, []), DEV); check('one house: with no card (still being built, or New York) the header is as it was', [await chips(y.page), await chips(z.page)], [['Design'], ['Design']]); await y.ctx.close(); await z.ctx.close(); }
      check('one house, listed: no Change the dates there, no page errors', [await n(p, '#datesBtn'), x.errors], [0, []]);
      for (const width of [1280, 390]) { await p.setViewportSize({ width, height: 844 }); await settle(p); check('one house at ' + width + ': nothing scrolls sideways', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/r11-one-house-' + width + '.png' }); }
      await p.click('#stageAskBtn'); await p.click('[data-stage-move="lost"]');
      check('one house: the question names the page\'s own title, and Yes asks about the house', [await text(p, '#stageConfirmText'), (await p.click('#stageYes'), await p.waitForSelector('#stageLine'), x.asks)], ['We lost 619 Example Ave. The workspace moves the task in Asana. Nobody is emailed.', [{ p_id: 'p7', p_move: 'lost' }]]);
      await x.ctx.close(); }
    check('one house: no Stages and dates card while it is still being built (by section, where it is asked if it is ready, or with none stored at In Prep); launched, the card is there', await Promise.all([card(house({ stage: 'Prep' }, TJ)), card(house({ stage: 'Prep', dev_project_id: null }, { section: null })), card(house({ stage: 'Prep' }, { section: '🛠️ In Prep to List', leftNewDevAt: iso(Date.now()) }))]), [[0, 'Is it ready to list?'], [0, null], [1, 'Change the stage']]);
    /* --- a new house is ready to list, and its way back (0079) --- */
    { const IN = '🛠️ In Prep to List', FW = S('stage-forward', 'on:NYC,NJ,FL'), SW = [NJ, FW], READY = 'Is it ready to list?', lot = (asana, sw, prop) => book('sale', Object.assign({ stage: 'Prep', dev_project_id: 'd1' }, prop), Object.assign({ section: TJ.section, fields: { [X]: null } }, asana), sw || SW);
      const one = (asana, sw, prop) => house(Object.assign({ stage: 'Prep' }, prop), Object.assign({ section: TJ.section, fields: { [X]: null } }, asana), sw || SW), OLD = [S(KIND.NJ, 'on+back', { checked_at: iso(Date.now() - 16 * 60e3) })];
      const box = async (rows, o) => { const x = await go(rows, Object.assign({}, DEV, o)), q = x.page, r = [await n(q, '#stagesCard'), await n(q, '#readyCard'), await text(q, '#stageAskBtn'), await text(q, '#stageBuilding'), await text(q, '#stageAway') !== null, x.errors.length]; await x.ctx.close(); return r; };
      check('a house of a lot: its card asks if it is ready, and nothing else; once it is a listing, the other moves', await Promise.all([drawn(lot()), drawn(lot({ section: IN, leftNewDevAt: iso(Date.now()) })), drawn(lot(null, [NJ]))]), [[READY, null, null], ['Change the stage', null, null], [READY, null, null]]);
      check('a house of a lot: switched off, on only, or with no section stored, the line says how', await Promise.all([drawn(lot(null, [])), drawn(lot(null, [S(KIND.NJ, 'on')])), drawn(lot({ section: null }))]), Array(3).fill([null, null, BUILT]));
      check('a house of a lot: an ops manager there may, an agent sees nothing', await Promise.all([drawn(lot(), { members: [JAMES] }), drawn(lot(), AG('NJ'))]), [[READY, null, null], [null, null, null]]);
      check('a lone house being built: a small box asks it; switched off the box says how; the app gone quiet, it is shut and says why', await Promise.all([box(one()), box(one(null, [])), box(one(null, OLD))]), [[0, 1, READY, null, false, 0], [0, 1, null, BUILT, false, 0], [0, 1, READY, null, true, 0]]);
      check('a lone house: no box for an agent, with no section stored, or in Florida; one its row never tied to the development has it', await Promise.all([box(one(), AG('NJ')), box(one({ section: null })), box(one(null, [S(KIND.FL, 'on+back')], { market: 'FL' })), box(one(null, SW, { dev_project_id: null }))]), [[0, 0, null, null, false, 0], [0, 0, null, null, false, 0], [0, 0, null, null, false, 0], [0, 1, READY, null, false, 0]]);
      check('a lone house: held on the pipeline it waits; released, it may', await Promise.all([box(one(null, SW, { asana_gid: HELD })), box(one(null, SW.concat(REL), { asana_gid: HELD }))]), [[0, 1, null, BUILT, false, 0], [0, 1, READY, null, false, 0]]);
      check('a lone house whose Asana task is gone, or that has none: no empty box', await Promise.all([box(one({ gone: true })), box(one(null, SW, { asana_gid: null }))]).then(x => x.map(r => [r[1], r[5]])), [[0, 0], [0, 0]]);
      check('a house just moved, with the forward moves switched off: still "Change the stage", with the way back in it', await (async () => { const z = await go(lot({ section: IN, leftNewDevAt: iso(Date.now()) }, [NJ])), a = await text(z.page, '#stageAskBtn'); await z.page.click('#stageAskBtn'); const o = [a, /^What happened with /.test(await text(z.page, '#stageSheetH')), (await z.page.$$eval('[data-stage-move]', e => e.map(b => b.dataset.stageMove))).slice(-1)]; await z.ctx.close(); return o; })(), ['Change the stage', true, ['still-building']]);
      check('a house that was for sale and is being relisted is never asked if it is still being built', await (async () => { const z = await go(lot({ section: IN })); await z.page.click('#stageAskBtn'); const o = await z.page.$$eval('[data-stage-move]', e => e.map(b => b.dataset.stageMove)); await z.ctx.close(); return [o.length > 0, o.indexOf('still-building')]; })(), [true, -1]);
      check('a lone house, a listing now: the card and its moves take the box\'s place', await box(one({ section: IN, leftNewDevAt: iso(Date.now()) })), [1, 0, 'Change the stage', null, false, 0]);
      check('a lone house with no record of leaving TJ New Dev: never "It\'s still being built"', await (async () => { const z = await go(one({ section: IN }), DEV), a = await text(z.page, '#stageAskBtn'); await z.page.click('#stageAskBtn'); const o = await z.page.$$eval('[data-stage-move]', e => e.map(b => b.dataset.stageMove)); await z.ctx.close(); return [a, o.length > 0, o.indexOf('still-building')]; })(), ['Stop this listing', true, -1]);

      const rows = one(), x = await go(rows, Object.assign({ init: () => { window.__stagePollMs = 100; } }, DEV)), q = x.page;
      const shot = async nm => { if (process.env.SHOTS) for (const width of [1280, 390]) { await q.setViewportSize({ width, height: 844 }); await settle(q); if (await n(q, '#stageAskHost')) await q.$eval('#stageAskHost', e => e.scrollIntoView({ block: 'center' })); await q.screenshot({ path: process.env.SHOTS + '/house-' + nm + '-' + width + '.png' }); } await q.setViewportSize({ width: 1280, height: 844 }); };
      await shot('asks');
      check('a lone house on a phone: the heading and the question each have their own line', await (async () => { await q.setViewportSize({ width: 390, height: 844 }); await settle(q); const r = await q.evaluate(() => { const h = document.querySelector('#readyCard h2').getBoundingClientRect(), b = document.getElementById('stageAskBtn').getBoundingClientRect(); return [b.top >= h.bottom - 13, h.height < 40, document.documentElement.scrollWidth <= innerWidth + 1]; });
        if (process.env.SHOTS) { await q.click('#stageAskBtn'); await q.waitForTimeout(300); await q.screenshot({ path: process.env.SHOTS + '/house-confirm-390.png' }); await q.keyboard.press('Escape'); }
        await q.setViewportSize({ width: 1280, height: 844 }); await settle(q); return r; })(), [true, true, true]);
      await q.click('#stageAskBtn'); if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/house-confirm-1280.png' });
      check('a lone house: the press opens on the one question, which says what Asana does', await text(q, '#stageConfirmText'), '619 Example Ave is ready to list. Its task in Asana goes from TJ New Dev to In Prep to List. Asana adds its checklist and may email James, Ayuen, Sydney, Eric, Jonathan, Ilin, Matt and anyone following the task.');
      await q.click('#stageYes'); await q.waitForSelector('#stageLine');
      check('a lone house: Yes asks once, for the house, and the question goes while it is on its way', [x.asks, await text(q, '#stageAskBtn'), /said it's ready to list.*Asana is updating\./.test(await text(q, '#stageLine'))], [[{ p_id: 'p7', p_move: 'ready-to-list' }], null, true]);
      const w = x.T.asana_writes.filter(r => r.field === 'stage')[0], h = rows.properties.find(r => r.id === 'p7');
      Object.assign(w, { status: 'done', done_at: iso(Date.now()) }); await q.waitForFunction(() => /Moved in Asana/.test((document.getElementById('stageLine') || {}).textContent || ''));
      check('a lone house: moved in Asana, its stage the same as before: the box waits for the section', [await n(q, '#readyCard'), await text(q, '#stageAskBtn')], [1, null]); await shot('moved');
      h.asana = Object.assign({}, h.asana, { section: IN, leftNewDevAt: iso(Date.now()), fields: { [X]: null, '🗓️ Listing Date': null }, checklist: [{ steps: [{ name: 'Step', done: false }] }] }); await q.waitForSelector('#stagesCard'); await q.waitForSelector('#stageAskBtn');
      check('a lone house: once the section is read the page draws itself as a listing, with nothing left saying it is on its way', [await n(q, '#readyCard'), await text(q, '#stageAskBtn'), await text(q, '#stageLine')], [0, 'Change the stage', null]);
      await q.click('#stageAskBtn'); const offered = await q.$$eval('[data-stage-move]', e => e.map(b => b.dataset.stageMove)); await shot('listing'); if (!(await q.$('#stageSheet[open]'))) await q.click('#stageAskBtn');   // a picture changes the width, which closes it
      check('a lone house: the way back is last, at once', [offered.slice(-1), offered[0], offered.indexOf('ready-to-list')], [['still-building'], 'go-active', -1]);
      await q.click('[data-stage-move="still-building"]');
      check('a lone house: and says what stays', await text(q, '#stageConfirmText'), '619 Example Ave is still being built. Its task goes back to TJ New Dev in Asana. We don\'t know yet whether Asana emails anyone or changes its checklist when that happens. The workspace leaves the checklist as it is, and Asana may add a second one the next time it is ready to list.');
      await q.click('#stageYes'); await q.waitForSelector('#stageLine');
      check('a lone house: on its way back nothing else is offered', [x.asks.slice(1), await text(q, '#stageAskBtn')], [[{ p_id: 'p7', p_move: 'still-building' }], null]);
      Object.assign(x.T.asana_writes.filter(r => r.field === 'stage')[0], { status: 'done', done_at: iso(Date.now()) }); h.asana = Object.assign({}, h.asana, TJ); await q.waitForSelector('#readyCard'); await q.waitForSelector('#stageAskBtn'); await q.click('#stageAskBtn');
      check('a lone house: back where it was, asked again it warns of a second checklist', [/there will be two/.test(await text(q, '#stageConfirmText')), x.errors], [true, []]);
      await x.ctx.close(); }
    check('one house: held on the pipeline the card shows and the control waits; off that list, or released, it is there', await Promise.all([card(house({ asana_gid: HELD })), card(house()), card(house({ asana_gid: HELD }, null, [NJ, REL]))]), [[1, null], [1, OFF], [1, OFF]]);
    check('a development of many units has no card', (await card(house(null, null, undefined, { house_listing_id: null })))[0], 0);
    check('one house, off the market: the page still opens, with the way back', await card(house({ stage: 'Off market' }, GR)), [1, BACK]);
    check('one house in New York: no card, as before', await card(house({ market: 'NYC' }, null, [S('stage-write', 'on+back')])), [0, null]);
    check('one house: an agent sees the card and no control', await card(house(), AG('NJ')), [1, null]);
  }

  /* ---------- R11b: "We're getting it ready to relist", an Active listing back to In Prep to List (stage-ask.js, migration 0053) ---------- */
  if (part(32)) {
    const S = (kind, detail, over) => Object.assign({ kind, checked_at: iso(Date.now()), ok: true, detail }, over || {});
    const KIND = { NYC: 'stage-write', NJ: 'stage-write-nj', FL: 'stage-write-fl' }, PREP = 'stage-write-prep', X = '🗓️ Exclusive Date', XE = require('../assets/js/asana-fix.js').asanaField('exclusiveExpiresOn');
    const N = '100 Example St 4A', PERMA = 'https://app.asana.com/0/1/1201', YEAR = require('../assets/js/folder-request.js').nyYear();
    const OFF = 'Take it off the market', THREE = ['We lost it', 'The seller withdrew it', 'Off the market for now'], FOUR = THREE.concat(['We\'re getting it ready to relist']);
    const SMALL = ['It\'s no longer ours.', 'They don\'t want it listed, and there\'s no plan to relist it.', 'It should come back later. We aren\'t preparing it yet.', 'Work on the new listing is starting now.'];
    const GOES = N + ' goes back to In Prep to List. The workspace moves the task in Asana', READY = GOES + ', and Asana adds no new checklist.', UNREAD = GOES + '. If its Exclusive Date is blank there, nothing is moved and this page says so.';
    // the blank step: the form's names when its button opens the form, Asana's when it opens Asana
    const blank = (starts, ends) => 'Before ' + N + ' can go back to In Prep to List, fill in the day this exclusive started. ' + starts + ' is blank, so Asana would add a new checklist. If a new exclusive has been signed, change ' + ends + ' too.';
    const BLANK = blank('Its Exclusive Date in Asana', 'Exclusive Expires'), BLANK_FORM = blank('Exclusive starts', 'Exclusive ends');
    const NEXT = 'If it will have new pieces, use Start a fresh folder on its Folder card once it is back in In Prep.', NOTE = 'Elliman\'s site is not changed by this.';
    // p1, Active; o: { market, prop, asana, date (undefined: the field isn't there), sw (the switch rows; its market's own on and prep naming all three when left out), writes }
    const book = o => {
      o = o || {}; const R = rowsFor(), r = R.properties[0], market = o.market || 'NYC';
      Object.assign(r, { market }, o.prop || {});
      r.asana = Object.assign({}, r.asana, { projectGid: 'PX', section: '🟢 Active', fields: 'date' in o ? Object.assign({ [X]: o.date }, o.fields || {}) : {} }, o.asana || {});
      R.sync_state = o.sw || [S(KIND[market], 'on'), S(PREP, 'on:NYC,NJ,FL')];
      R.asana_writes = o.writes || [];
      return R;
    };
    const D = '2026-06-01', OWNER = { name: 'Owner Sample', initials: 'OS', role: 'owner' }, ADMIN = { name: 'Admin Sample', initials: 'AS', role: 'admin' };
    const OPS = markets => ({ name: 'Ops Sample', initials: 'OP', role: 'ops', market: markets[0], markets });
    const go = (o, extra) => open(browser, Object.assign({ path: LISTING, rows: book(o), members: [(o && o.who) || OWNER] }, extra || {}));
    const n = (pg, sel) => pg.$$eval(sel, e => e.length);
    const focusId = pg => pg.evaluate(() => { const a = document.activeElement; return a ? (a.id || a.getAttribute('data-stage-move') || a.tagName) : null; });
    const sheetOf = pg => pg.$$eval('#stageAskMenu [data-stage-move]', b => b.map(x => { const s = x.querySelector('small'); return [s ? x.querySelector('span').firstChild.textContent : x.textContent, s ? s.textContent : null]; }));
    const menu = async (o, extra) => { const x = await go(o, extra); let r = null; if (await n(x.page, '#stageAskBtn:not([disabled])')) { await x.page.click('#stageAskBtn'); r = await sheetOf(x.page); } if (x.errors.length) r = x.errors; await x.ctx.close(); return r; };
    const pick = async (pg, move) => { await pg.click('#stageAskBtn'); await pg.click('[data-stage-move="' + (move || 'to-prep') + '"]'); };
    const step = pg => pg.evaluate(() => { const d = document.getElementById('stageSheet'), q = i => { const e = document.getElementById(i); return e ? e.textContent : null; };
      return { say: q('stageConfirmText'), note: q('stageConfirmNote'), next: q('stageConfirmNext'), buttons: [...d.querySelectorAll('button, a')].map(b => b.textContent), all: d.textContent }; });
    const asked = async (o, extra) => { const x = await go(o, extra); await pick(x.page); const r = await step(x.page); if (x.errors.length) r.errors = x.errors; await x.ctx.close(); return r; };
    const wr = (status, over) => Object.assign({ id: 'w1', property_id: 'p1', field: 'stage', asana_field: 'Listing Status', value: 'to-prep', asked_by: 'Avery Sample', status, error: null, asked_at: iso(Date.now() - 2 * 60e3), done_at: null }, over || {});
    const plain = l => l.map(x => [x, null]), four = FOUR.map((x, i) => [x, SMALL[i]]);

    /* --- the rows --- */
    check('relist: the four rows with a small line each, in New York on "on" and on "on+back"', [await menu({ date: D }), await menu({ date: D, sw: [S('stage-write', 'on+back'), S(PREP, 'on:NYC')] })], [four, four]);
    check('relist: a market it does not name, or from In Prep: today\'s three, with no small lines', [await menu({ market: 'NJ', sw: [S(KIND.NJ, 'on'), S(PREP, 'on:NYC')] }), await menu({ market: 'FL', sw: [S(KIND.FL, 'on'), S(PREP, 'on:NYC')] }), await menu({ prop: { stage: 'Prep' }, asana: { section: '🛠️ In Prep to List' } })], [plain(THREE), plain(THREE), plain(THREE.slice(0, 2).concat('On hold for now'))]);
    check('relist: its own row missing, off, old or not ok: today\'s three', await Promise.all([[], [S(PREP, 'off')], [S(PREP, 'on:NYC', { checked_at: iso(Date.now() - 16 * 60e3) })], [S(PREP, 'on:NYC', { ok: false })], [S(PREP, 'on')]].map(more => menu({ sw: [S('stage-write', 'on')].concat(more) }))), Array(5).fill(plain(THREE)));
    check('relist: the market\'s own switch off: no control, whatever the prep row says', await menu({ sw: [S('stage-write', 'off'), S(PREP, 'on:NYC')] }), null);
    check('relist: named in New Jersey and Florida, the same four there', [await menu({ market: 'NJ', date: D }), await menu({ market: 'FL' })], [four, four]);
    { const x = await go(); check('relist: the switches are one read', x.urls.filter(u => /stage-write/.test(u)).map(decodeURIComponent), ['sync_state?kind=in.(stage-write,stage-write-prep,stage-forward)&select=kind,checked_at,ok,detail']); await x.ctx.close(); }

    /* --- who --- */
    check('relist: the owner, an admin and New York\'s ops manager; not another market\'s, an agent or marketing', await Promise.all([OWNER, ADMIN, OPS(['NYC']), OPS(['NJ', 'FL']), { name: 'Agent Sample', initials: 'AG', role: 'team', market: 'NYC', markets: ['NYC'] }, { name: 'Marketing Sample', initials: 'MS', role: 'marketing' }].map(who => menu({ who, date: D }))), [four, four, four, null, null, null]);
    check('relist: never a buy side, a completed task, one gone from Asana, or a house still being built', await Promise.all([menu({ prop: { side: 'buy' } }), menu({ asana: { completed: true } }), menu({ asana: { gone: true } }), menu({ market: 'NJ', asana: { section: '🏗️TJ New Dev' } })]), [null, null, null, null]);

    /* --- the confirm step --- */
    { const x = await go({ date: D }), p = x.page; await pick(p);
      check('relist: the confirm step: what happens, the note, its two buttons, focus on the sentence', [await step(p), await focusId(p), await p.$eval('#stageSheet', d => [d.getAttribute('role'), d.getAttribute('aria-labelledby'), d.getAttribute('aria-describedby')])],
        [{ say: READY, note: NOTE, next: NEXT, buttons: ['Yes, back to In Prep', 'Cancel'], all: READY + NOTE + NEXT + 'Yes, back to In PrepCancel' }, 'stageConfirmText', ['alertdialog', 'stageConfirmText', 'stageConfirmNote stageConfirmNext']]);
      await p.keyboard.press('Escape');
      check('relist: Escape closes it, nothing sent, the focus back on the link', [await p.$eval('#stageSheet', d => d.open), await focusId(p), x.asks], [false, 'stageAskBtn', []]);
      await pick(p); await p.click('#stageNo'); await pick(p); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('relist: Yes sends one ask, and the line says who sent it back', [x.asks, /^Avery sent it back to In Prep to relist at \d{1,2}:\d{2} (am|pm)\. Asana is updating\.$/.test(await text(p, '#stageLine')), x.errors], [[{ p_id: 'p1', p_move: 'to-prep' }], true, []]);
      await p.click('#stageAskBtn');
      check('relist: while it is on its way the fourth row is gone', await sheetOf(p), plain(THREE)); await x.ctx.close(); }
    check('relist: Florida asks for no date, whatever the task holds', [(await asked({ market: 'FL' })).say, (await asked({ market: 'FL', date: null })).say], [READY, READY]);
    check('relist: the date not read: it says what happens if it is blank', [(await asked()).say, (await asked({ market: 'NJ' })).say], [UNREAD, UNREAD]);
    { const all = []; for (const market of ['NYC', 'NJ', 'FL']) for (const o of [{ date: D }, { date: null }, {}]) all.push((await asked(Object.assign({ market }, o))).all);
      check('relist: "Nobody is emailed" is in no step of it, in any market', all.filter(s => /emailed/i.test(s)), []);
      const off = []; for (const mv of ['lost', 'withdrawn', 'paused']) { const x = await go({ date: D }); await pick(x.page, mv); off.push(/ Nobody is emailed\.$/.test((await step(x.page)).say)); await x.ctx.close(); }
      check('relist: and still at the end of the three take-offs', off, [true, true, true]);
      const x = await go({ date: D }); await x.page.evaluate(() => { const was = GVC_MARKETS.asanaRule; GVC_MARKETS.asanaRule = (c, k) => k === 'quietPrep' ? true : k === 'quietOff' ? false : was(c, k); }); await pick(x.page);
      check('relist: it is said only once the market\'s own rule for this move is known to be quiet', (await step(x.page)).say, READY + ' Nobody is emailed.'); await x.ctx.close(); }

    /* --- the Exclusive Date blank --- */
    const GO = 'It\'s filled in, go ahead', NEWDEV = { fields: { 'ℹ️ Property Type': '🏗️ New Development' } };
    check('relist: blank: what to do and a link to the task, then the way on', await asked({ date: null }), { say: BLANK, note: NOTE, next: null, buttons: ['Open it in Asana', GO, 'Cancel'], all: BLANK + NOTE + 'Open it in Asana' + GO + 'Cancel' });
    check('relist: blank on a New Development, and in New Jersey, a rental too: the same', [(await asked(Object.assign({ date: null }, NEWDEV))).say, (await asked(Object.assign({ date: null, market: 'NJ' }, NEWDEV))).say, (await asked({ date: null, market: 'NJ', prop: { kind: 'rental' } })).say], [BLANK, BLANK, BLANK]);
    { const r = await asked({ date: null, asana: { permalink: null } }); check('relist: blank with no link to the task: no such button, Asana\'s own names', [r.say, r.buttons], [BLANK, [GO, 'Cancel']]); }
    { const x = await go({ date: null }), p = x.page; await pick(p);
      check('relist: blank: the focus is on the sentence, the link opens the task in a new tab, and Tab goes round all three', [await focusId(p), await p.$eval('#stageAsana', a => [a.getAttribute('href'), a.target, a.rel]), await (async () => { const o = []; for (let i = 0; i < 4; i++) { await p.keyboard.press('Tab'); o.push(await focusId(p)); } return o; })()],
        ['stageConfirmText', [PERMA, '_blank', 'noopener'], ['stageAsana', 'stageYes', 'stageNo', 'stageAsana']]);
      await p.keyboard.press('Escape'); check('relist: blank: Escape closes it, nothing sent', [await p.$eval('#stageSheet', d => d.open), await focusId(p), x.asks], [false, 'stageAskBtn', []]);
      await pick(p); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('relist: blank: It\'s filled in sends the one ask', [x.asks, x.errors], [[{ p_id: 'p1', p_move: 'to-prep' }], []]); await x.ctx.close(); }
    { const FIX = S('fix-write', 'on:NYC'), sw = [S('stage-write', 'on'), S(PREP, 'on:NYC'), FIX], ENDED = { [XE]: '2026-09-01' };
      const x = await go({ date: null, sw, fields: ENDED }), p = x.page; await p.waitForSelector('#datesBtn'); await pick(p);
      check('relist: blank, where the dates can be changed here: that button first, no link, and the form\'s own names for the dates', [(({ say, note, buttons }) => [say, note, buttons])(await step(p)), await p.$eval('#stageSheet', d => d.getAttribute('aria-describedby'))], [[BLANK_FORM, NOTE, ['Change the dates', GO, 'Cancel']], 'stageConfirmNote']);
      await p.click('#stageDates');
      check('relist: Change the dates shuts this and opens the form on Exclusive starts', [await p.$eval('#stageSheet', d => d.open), await p.$eval('#datesSheet', d => d.open), await focusId(p), x.asks], [false, true, 'da-exclusiveOn', []]);
      check('relist: and the form has boxes by those very names', await p.$$eval('#datesSheet label', l => ['Exclusive starts', 'Exclusive ends'].map(n => l.some(e => e.textContent.trim().startsWith(n)))), [true, true]);
      await p.fill('#da-exclusiveOn', '2026-10-01'); await p.click('#datesSave');
      check('relist: an exclusive already ended: a start after its end is refused there', [/can't end before it starts/.test(await text(p, '#datesErr')), x.fixes.length], [true, 0]);
      await p.fill('#da-exclusiveOn', '2026-03-01'); await p.click('#datesSave'); await p.waitForTimeout(700); await p.click('#datesYes'); await p.waitForSelector('#datesLine');   // long ago, so its year is asked about
      check('relist: the day it began is taken', x.fixes.map(f => f.p_set.exclusiveOn), [{ from: null, to: '2026-03-01' }]);
      await pick(p); check('relist: while that is on its way: the link to Asana, and the way on still there', (({ say, buttons }) => [say, buttons])(await step(p)), [BLANK, ['Open it in Asana', GO, 'Cancel']]); await x.ctx.close();
      const y = await go({ sw, asana: { fields: ENDED, permalink: PERMA }, market: 'NYC' }); await pick(y.page); check('relist: a task with no such field asks as normal', (await step(y.page)).say, UNREAD); await y.ctx.close(); }

    /* --- the line about a fresh folder: only when the card will offer it --- */
    { const HOME = 'GVC - New York/Building Information/100 Example St/4A', L = { drive_folder: HOME, folder_state: 'linked' };
      const next = async (prop, o) => { const x = await go(Object.assign({ date: D, prop }, o || {})); await x.page.waitForTimeout(150); await pick(x.page); const r = (await step(x.page)).next; await x.ctx.close(); return r; };
      const will = async (prop, o) => { const x = await go(Object.assign({ date: D, prop: Object.assign({ stage: 'Prep' }, prop) }, o || {})); await x.page.waitForTimeout(150); const r = await n(x.page, '#fmkFresh'); await x.ctx.close(); return r ? NEXT : null; };
      const cases = [['a linked folder, the owner', L], ['its ops manager', L, { who: OPS(['NYC']) }], ['an admin', L, { who: ADMIN }], ['no folder', { drive_folder: null, folder_state: 'unlinked' }], ['already on this year\'s', { drive_folder: HOME + '/' + YEAR + ' listing', folder_state: 'linked' }],
        ['a folder the standard would not keep it in', { drive_folder: 'GVC - New Jersey/Listings/Somewhere/100 Example St', folder_state: 'linked' }], ['a home of a development', Object.assign({ dev_project_id: 'd1' }, L)]];
      const got = [], card = []; for (const [, prop, o] of cases) { got.push(await next(prop, o)); card.push(await will(prop, o)); }
      check('relist: the fresh folder line, case by case: ' + cases.map(c => c[0]).join('; '), got, [NEXT, NEXT, NEXT, null, null, null, null]);
      check('relist: the Folder card agrees, once the listing is in Prep', card, got); }

    /* --- the line under the name, refusals, Try again --- */
    const SAY = require('../helper/asana-write.js').STAGE_SAY, AU = 'Asana could not be updated: ', NC = ' Nothing changed.';
    const line = async (write, o) => { const x = await go(Object.assign({ date: D, writes: [write] }, o || {})); const r = [await text(x.page, '#stageLine'), await n(x.page, '#stageRetry')]; await x.ctx.close(); return r; };
    check('relist: once done, the line; and with the stage read back, none', [(await line(wr('done', { done_at: iso(Date.now() - 60e3) })))[0], (await line(wr('done', { done_at: iso(Date.now() - 60e3) }), { prop: { stage: 'Prep' } }))[0]], ['Asana has been updated. The stage here follows shortly.', null]);
    { const got = []; for (const k of ['noDate', 'noDateField', 'moved', 'dark', 'project', 'buy', 'awayMaybe']) got.push(await line(wr('failed', { error: SAY[k] })));
      check('relist: each refusal, whole, with Try again', got, [AU + 'its Exclusive Date is blank in Asana. Fill it in, then try again.' + NC, AU + 'Asana has no Exclusive Date on this listing. Tell Matt.' + NC, 'It has already been moved in Asana.' + NC, AU + 'that change is switched off right now. Change it in Asana.' + NC,
        AU + 'this listing is in a different Asana project from its market\'s. Tell Matt.' + NC, AU + 'this is a buyer\'s deal, so it can\'t be moved from here.' + NC, 'Asana did not answer, so the move may or may not have happened. Check Asana before trying again.'].map(s => [s + (/did not answer/.test(s) ? '' : '') + 'Try again', 1]).map(x => [x[0].replace(/([.])Try again$/, '$1 Try again'), 1])); }
    check('relist: a failed one is offered again only while the row itself would be', [(await line(wr('failed', { error: SAY.noDate }), { prop: { stage: 'Prep' } }))[1], (await line(wr('failed', { error: SAY.noDate }), { prop: { stage: 'Off market' }, asana: { section: '🪦 Graveyard' } }))[1], (await line(wr('failed', { error: SAY.noDate }), { sw: [S('stage-write', 'on')] }))[1]], [0, 0, 0]);
    { const x = await go({ date: D, writes: [wr('failed', { error: SAY.noDate })] }); await x.page.click('#stageRetry'); await x.page.waitForFunction(() => { const l = document.getElementById('stageLine'); return l && l.dataset.state === 'waiting'; });
      check('relist: Try again asks once more', x.asks, [{ p_id: 'p1', p_move: 'to-prep' }]); await x.ctx.close(); }
    { const no = async (msg, writes) => { const x = await go({ date: D, writes: writes || [] }, { askFail: msg }); await pick(x.page); await x.page.click('#stageYes'); await x.page.waitForFunction(() => document.getElementById('stageMsg').textContent); const s = await text(x.page, '#stageMsg'); await x.ctx.close(); return s; };
      check('relist: busy: just moved, or (another change waiting) being updated right now', [await no('busy'), await no('busy', [wr('waiting', { value: 'lost', asked_at: iso(Date.now() - 11 * 60e3) })])], ['This listing was just moved. Check Asana, and try again in ten minutes if it still looks wrong.', 'Asana is being updated for this listing right now. Try again in a few minutes.']); }
    check('relist: done under ten minutes ago: the row is not offered; after eleven it is', [await menu({ date: D, writes: [wr('done', { done_at: iso(Date.now() - 9 * 60e3) })] }), await menu({ date: D, writes: [wr('done', { asked_at: iso(Date.now() - 12 * 60e3), done_at: iso(Date.now() - 11 * 60e3) })] })], [plain(THREE), four]);

    /* --- the pause and the way back are as they were; View as --- */
    { const x = await go({ prop: { stage: 'Off market' }, asana: { section: '🪦 Graveyard', offWhy: 'paused', offWhyAt: iso(Date.now() - 864e5), offFrom: 'Live' }, date: D, sw: [S('stage-write', 'on+back'), S(PREP, 'on:NYC')] }); await x.page.click('#stageAskBtn');
      check('relist: a paused listing still goes back to Active first, then In Prep, with no small lines', await sheetOf(x.page), [['Back to Active (where it was)', null], ['Back to In Prep to List', null]]); await x.ctx.close(); }
    { const x = await go({ date: D }, { init: () => sessionStorage.setItem('gvc.viewas', 'ops-nyc') }); const b = await x.page.$('#stageAskBtn');
      check('relist: under View as the control is disabled, with nothing to open and nothing sent', [b ? await x.page.$eval('#stageAskBtn', e => [e.disabled, e.textContent]) : null, await text(x.page, '#stageAskPreview'), await n(x.page, '#stageSheet'), x.asks], [[true, OFF], 'Preview only', 0, []]); await x.ctx.close(); }

    /* --- at both widths --- */
    for (const width of [1280, 390]) {
      const side = p => p.evaluate(() => { const d = document.querySelector('#stageSheet[open]'); return [document.documentElement.scrollWidth <= innerWidth + 1, !d || d.scrollWidth <= d.clientWidth + 1]; });
      const shot = async (p, nm) => { if (!process.env.SHOTS) return; if (nm === 'waiting') await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(250); await p.screenshot({ path: process.env.SHOTS + '/r11b-' + nm + '-' + width + '.png' }); };
      const x = await go({ date: D }), p = x.page; await p.setViewportSize({ width, height: 844 }); await settle(p);
      await p.focus('#stageAskBtn'); await p.keyboard.press('Enter'); await shot(p, 'four-rows');
      check('relist at ' + width + ': four rows of 56px or more, nothing cut or running past, the first has the focus', [await p.$$eval('#stageAskMenu .sa-row', b => b.every(e => e.getBoundingClientRect().height >= 56 && e.scrollWidth <= e.clientWidth + 1)), await side(p), await focusId(p)], [true, [true, true], 'lost']);
      check('relist at ' + width + ': a row\'s small line is under its label, smaller, and part of the button', await p.$eval('[data-stage-move="to-prep"]', b => { const s = b.querySelector('small'), r = document.createRange(); r.selectNode(b.querySelector('span').firstChild); return [s.getBoundingClientRect().top >= r.getBoundingClientRect().bottom - 1, getComputedStyle(s).fontSize]; }), [true, '13px']);
      check('relist at ' + width + ': a row has room at its sides for the focus ring, and its words still line up with the question', await p.$eval('#stageAskMenu', d => { const b = d.querySelector('.sa-row'), s = getComputedStyle(b), l = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left; };
        return [parseFloat(s.paddingLeft) >= 4 && parseFloat(s.paddingRight) >= 4, Math.abs(l(b) - l(document.getElementById('stageSheetH'))) < 1, b.getBoundingClientRect().left - document.getElementById('stageSheet').getBoundingClientRect().left >= 5]; }), [true, true, true]);
      await p.click('[data-stage-move="to-prep"]'); await shot(p, 'confirm');
      check('relist at ' + width + ': the confirm step: buttons 44px or more', [await p.$$eval('#stageConfirm .b', b => b.every(e => e.getBoundingClientRect().height >= 44)), await side(p)], [true, [true, true]]);
      await p.click('#stageYes'); await p.waitForSelector('#stageLine'); await shot(p, 'waiting'); await x.ctx.close();
      for (const [nm, sw] of [['blank-asana', undefined], ['blank-dates', [S('stage-write', 'on'), S(PREP, 'on:NYC'), S('fix-write', 'on:NYC')]]]) {
        const y = await go(Object.assign({ date: null }, sw ? { sw } : {})), q = y.page; await q.setViewportSize({ width, height: 844 }); await settle(q); if (sw) await q.waitForSelector('#datesBtn'); await pick(q); await shot(q, nm);
        check('relist at ' + width + ': ' + nm + ': three buttons one under the other, the same width, 44px or more', [await q.$$eval('#stageConfirm .b', b => { const r = b.map(e => e.getBoundingClientRect()); return [r.length, r.every((a, i) => a.height >= 44 && Math.abs(a.width - r[0].width) < 1 && (!i || a.top >= r[i - 1].bottom))]; }), await side(q)], [[3, true], [true, true]]);
        await y.ctx.close();
      }
    }
  }

  /* ---------- the audit's fixes of 2026-12-22 ---------- */
  if (part(33)) {
    const LISTING = '/workspace/job/?listing=100-example-st-4a', KATIE = [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }], MARLI = [{ name: 'Marli Silver', initials: 'MS', role: 'team', market: 'NJ' }], JAMES = [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ' }];
    const shot = async (p, nm) => { if (process.env.SHOTS) for (const w of [1440, 390]) { await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(250); await p.screenshot({ path: process.env.SHOTS + '/audit-' + nm + '-' + w + '.png', fullPage: true }); } };
    const go = async (rows, path, more) => { t = await open(browser, Object.assign({ rows, path }, more)); p = t.page; };

    /* a sold listing's price says which price it is, to everyone who opens it */
    const sold = core => { const R = rowsFor(); R.properties[0].stage = 'Sold'; Object.assign(R.properties[0].core, core); return R; };
    await go(sold({ closePrice: 2100000 }), LISTING);
    check('sold: what it sold for, with what was asked beside it, once', [await text(p, '#price'), (await text(p, '.hd')).split('$2,100,000').length - 1, t.errors], ['$2,100,000 asked $2,250,000', 1, []]);
    await t.ctx.close();
    await go(sold({}), LISTING);
    check('sold, no sold price known: the price says it was what was asked', await text(p, '#price'), '$2,250,000 asked');
    await t.ctx.close();

    /* photos lying loose in Photos are a set, as the tile counts them; a finished set comes first and then they aren't */
    const f = (name, kind, children) => ({ name, kind, children }), img = n => Array.from({ length: n }, (_, i) => f('IMG_' + i + '.jpg', 'file'));
    await go(rowsFor(), LISTING);
    check('photos: loose ones are a set of their own only when there is no finished set', await p.evaluate(trees => trees.map(t => GVC_JP.photos.setsOf(t).filter(s => s.key !== 'raw').map(s => [s.label, s.count])),
      [f('', 'directory', [f('Photos', 'directory', img(3))]), f('', 'directory', [f('Photos', 'directory', [f('Finals', 'directory', img(2))].concat(img(3)))])]), [[['Photos', 3]], [['Finals', 2]]]);
    /* the log's words */
    check('log: places by name, a check by its name, no ids, no "helper"', await p.evaluate(() => ['Moved up from 100-example-st-4a, 20-sample-ave-7b', 'Mismatch dismissed (M3): the seller agreed', 'Asana task 1201234567890123 ignored on the Match page', 'Backfill (review Sheet row 12)', 'Renamed in Asana by the helper (naming rule)', 'Price check M3']
      .map(x => GVC_JP.log.plain(x, { '100-example-st-4a': '100 Example St 4A' }))), ['Moved up from 100 Example St 4A, 20 Sample Ave 7B', 'Dismissed: the seller agreed', 'Asana task ignored on the Match page', '', 'Renamed in Asana by the workspace (naming rule)', 'Price check Price']);
    check('log: our own working notes never show (s3): who checked it, a decision\'s number, a sheet\'s id, a day before its month', await p.evaluate(() => ['From the key facts in its Drive folder. Corrected by Claude in the facts check of 27 Dec.', 'Linked to its Asana project, 9 Sample St, made there on 21 Dec. Set by Claude in the facts check of 27 Dec.', 'Made one job: it shows only here. Matt 11-03, D141.', 'Development added by Claude on Matt\'s word (10-26); linked to its Asana project', 'Sheet 1aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2wX3yZ4aB5cD6 linked', 'Renamed in Asana: 4 May St → 6 May St', 'unit 2 May close later', '12-Oak-Street-Sample-Showsheet-v2-Final.pdf was added', 'Unit set to 4, D12', 'Order Folders was ticked in Asana on 25 Mar, ahead of its due date of 24 Apr.', 'Unit D21 is 30 Dec 2026'].map(x => GVC_JP.log.plain(x, {}))),
      ['From the key facts in its Drive folder.', 'Linked to its Asana project, 9 Sample St, made there on Dec 21.', 'Made one job: it shows only here.', 'Development added; linked to its Asana project', 'Sheet linked', 'Renamed in Asana: 4 May St → 6 May St', 'unit 2 May close later', '12-Oak-Street-Sample-Showsheet-v2-Final.pdf was added', 'Unit set to 4, D12', 'Order Folders was ticked in Asana on Mar 25, ahead of its due date of Apr 24.', 'Unit D21 is Dec 30, 2026']);
    check('log: ordinary words and sums are left alone, a date is written as everywhere else', await p.evaluate(() => ['Price drops Friday 2026-12-11 to $1,250,000', 'The high-floor, well-kept two-bed', 'A 6-month lease on the 2-family house'].map(x => GVC_JP.log.plain(x, {}))), ['Price drops Friday Dec 11 to $1,250,000', 'The high-floor, well-kept two-bed', 'A 6-month lease on the 2-family house']);
    check('log: a field is called by its name, never its code', await p.evaluate(() => GVC_JP.log.plain('You typed Condop for propertyType; Asana says Cond-op.', {})), 'You typed Condop for property type; Asana says Cond-op.');
    check('log: who did it', await p.evaluate(() => [{ source: 'DE' }, { source: 'Asana' }, { source: 'Helper' }, { source: 'Helper', asked_by: 'Helper' }, { source: 'seed' }, { source: 'Matt', asked_by: 'Katie Cook' }, { source: 'Matt' }].map(GVC_JP.log.by)),
      ['Elliman', 'Asana', 'the workspace', 'the workspace', 'the workspace', 'Katie Cook', 'Matt']);
    await t.ctx.close();
    /* a storage or parking picture alone isn't the home's photos */
    for (const [names, says] of [[['Storage Unit 18.PNG'], true], [['Parking_1.jpg', 'Living room.jpg'], false]]) {
      const R = rowsFor(); R.properties[0].scan.pieces.photos = names.map(n => ({ name: n, modified: '2026-10-09T10:00:00.000Z', archived: false, url: 'https://drive.google.com/file/d/PH/view' })); R.properties[0].scan.health.counts.photos = { usable: names.length };
      await go(R, LISTING);
      check('photos: ' + names.join(' and ') + (says ? ' is not the photos done' : ' is'), (await text(p, '#kitCard [data-kit="photos"] .ln-v')) === 'Storage only', says);
      await t.ctx.close();
    }

    /* a development's home with no folder of its own */
    const home = () => { const R = rowsFor(); R.dev_projects[0].drive_folder = 'GVC - New Jersey/619 Example Ave';
      R.properties.push({ id: 'h2', slug: '619-example-ave-house-2', label: '619 Example Ave, House 2', stage: 'Live', kind: 'sale', market: 'NJ', dev_project_id: 'd1', core: { address: '619 Example Ave', unit: 'House 2', price: 2500000 } }); return R; };
    await go(home(), '/workspace/job/?listing=619-example-ave-house-2', { members: MARLI });
    check('a home with no folder: an agent reads that its pieces are with the development, said once, and is never asked for a folder', [await text(p, '#kitDev'), await p.$eval('#kitDev a', a => a.getAttribute('href')), await p.$$eval('#noFolder, #kitBody, #photosCard, #fpCard', e => e.length), /Link the job|No (Drive )?folder/.test(await p.evaluate(() => document.body.innerText)), t.errors],
      ['Its pieces are with 619 Example Ave.', '?dev=619-example-ave', 0, false, []]);
    await shot(p, 'home-no-folder'); await t.ctx.close();
    await go(home(), '/workspace/job/?listing=619-example-ave-house-2', { members: JAMES });
    check('a home with no folder: an ops manager reads the same line and keeps the rows', [await text(p, '#kitDev'), !!(await p.$('#kitBody .kit')), t.errors], ['Its pieces are with 619 Example Ave.', true, []]);
    await t.ctx.close();

    /* a house sold without ever being on Elliman has its line, so it is never one with no listing yet */
    { const S1 = rowsFor(); S1.dev_projects.push({ id: 'd2', slug: 'oak-lot', label: 'Oak Lot', market: 'NJ', version: 1, milestones: {}, asana_map: {}, milestone_hints: [], facts: { kind: 'sfh', homes: 2 }, overview: { units: { total: 2, sold: 1, contract: 0, left: 1, offElliman: 2 } } });
      ['Sold', 'Prep'].forEach((stage, i) => S1.properties.push({ id: 'o' + i, slug: 'oak-' + i, label: '9 Oak Lot, House ' + (i + 1), stage, kind: 'sale', market: 'NJ', dev_project_id: 'd2', core: { address: '9 Oak Lot', unit: 'House ' + (i + 1) } }));
      await go(S1, '/workspace/job/?dev=oak-lot');
      check('units: a house sold off Elliman is in the list and isn\'t counted as having no listing', [await p.$$eval('#unitsCard tbody tr', r => r.length), await text(p, '#unitsCard .card-n'), t.errors], [2, '1 sold, 1 left', []]);
      await t.ctx.close(); }
    /* the unit list names the homes that aren't on Elliman */
    { const RR = rowsFor(), e1 = (id, unit, kind) => ({ de_listing_id: id, kind, last_seen: iso(NOW), raw: { street: '200 E Boca Raton Rd', unit, city: 'Boca Raton', price: 5000, status: 'Active' } });
      RR.dev_projects.push({ id: 'd2', slug: 'le-reve', label: 'Le Reve', market: 'FL', version: 1, milestones: {}, asana_map: {}, milestone_hints: [], overview: { units: { total: 5, sold: 0, contract: 0, left: 5, offElliman: 3 } } });
      RR.de_listings = [e1('1', 'E', 'sale'), e1('2', 'C', 'sale'), e1('3', 'C', 'rental'), e1('4', 'B', 'rental')];
      await go(RR, '/workspace/job/?dev=le-reve');
      check('units: one only for rent has its line, so it isn\'t counted as missing; one for sale and for rent changes nothing', [await p.$$eval('#unitsCard tbody tr', r => r.length), await text(p, '#unitsCard .card-n'), t.errors], [4, '5 units: 5 left. 2 have no listing yet, so they aren\'t shown', []]);
      await t.ctx.close(); }
    /* a rental building with its number of homes: how many are for rent, never how many are left */
    for (const width of [1280, 390]) { const RB = rowsFor(); RB.dev_projects.push({ id: 'd2', slug: 'rent-house', label: 'Le Reve', market: 'NJ', version: 1, milestones: {}, asana_map: {}, milestone_hints: [], facts: { kind: 'multi', units: 49 }, overview: { units: { total: 49, typed: true, seen: 0, listed: 0, sold: 0, contract: 0, left: 49, offElliman: 49, rental: { rent: 2 } } } });
      ['204', '301'].forEach((unit, i) => RB.properties.push({ id: 'rb' + i, slug: 'rb-' + i, label: '9 Rent Rd - ' + unit, stage: 'Live', kind: 'rental', side: 'list', market: 'NJ', dev_project_id: 'd2', core: { address: '9 Rent Rd', unit } }));
      await go(RB, '/workspace/job/?dev=rent-house', { phone: width === 390 });
      check('units at ' + width + ': a rental building says its homes and how many are for rent, and no home is called left; the name has its accent', [await text(p, '#unitsCard .card-n'), /\bleft\b|no listing yet|aren.t shown/.test(await text(p, '#unitsCard')), (await text(p, 'h1')).trim().startsWith('Le Rêve'), t.errors], ['49 homes, 2 for rent', false, true, []]);
      await t.ctx.close(); }
    const RU2 = rowsFor();
    RU2.dev_projects.push({ id: 'd2', slug: 'le-reve', label: 'Le Reve', market: 'FL', version: 1, milestones: {}, asana_map: {}, milestone_hints: [], overview: { units: { total: 6, sold: 0, contract: 0, left: 6, offElliman: 3 } } });
    const el = (id, unit, seen) => ({ de_listing_id: id, last_seen: iso(NOW - seen * 864e5), raw: { street: '200 E Boca Raton Rd', unit, city: 'Boca Raton', price: 1000000, status: 'Active' } });
    RU2.de_listings = [el('1', 'E', 0), el('2', 'C', 10)];
    RU2.properties.push({ id: 'u9', slug: 'example-residence-a', label: 'Residence A', stage: 'Prep', kind: 'sale', market: 'FL', dev_project_id: 'd2', core: { address: '200 E Boca Raton Rd', unit: 'A' } });
    await go(RU2, '/workspace/job/?dev=le-reve');
    check('units: the Elliman read asks which homes are for rent (kind, for units.js)', t.urls.map(decodeURIComponent).filter(u => /^de_listings\?gvc_listed/.test(u)).map(u => /select=de_listing_id,property_id,kind,last_seen,raw/.test(u)), [true]);
    check('units: a home that isn\'t on Elliman is in the list and says so; the count is only of those with no line', [await p.$$eval('#unitsCard tbody tr', r => r.map(x => x.cells[0].textContent + ': ' + x.cells[4].textContent)), await text(p, '#unitsCard .card-n'), t.errors],
      [['C: For saleLast seen on Elliman ' + await p.evaluate(d => GVC_WS.fmtDay(d), ymd(NOW - 10 * 864e5)), 'E: For sale', 'A: Not listed yetNot on Elliman'], '6 units: 6 left. 2 have no listing yet, so they aren\'t shown', []]);
    await t.ctx.close();

    /* the schedule: late, next, the land, and a phone */
    const sched = () => { const R = home(), k = (gid, name, days, section, parentGid) => ({ gid, name, dueOn: ymd(NOW + days * 864e5), completed: false, section: section || null, parentGid: parentGid || null });
      R.dev_projects[0].schedule = { tasks: [k('l1', 'Close on Property', -20, '1. Purchase / Acquisition'), k('l2', 'Set up LLC for property', 2, '3. Construction'), k('s1', 'Roofing', -5, '3. Construction'), k('s2', 'Demo video (if applicable)', -40, '3. Construction'), k('s3', 'Stairs', 9, '3. Construction'), k('s4', '', 5, '3. Construction')], syncedAt: iso(NOW) };
      R.dev_projects[0].overview = { open: [{ label: 'Close on Property', on: ymd(NOW - 20 * 864e5) }, { label: 'Set up LLC for property', on: ymd(NOW + 2 * 864e5) }, { label: 'Stairs', on: ymd(NOW + 9 * 864e5) }] };
      R.changes = (R.changes || []).concat([{ id: 'zz1', dev_project_id: 'd1', at: iso(NOW), field: null, note: 'Close on Property moved a week', source: 'Asana' }, { id: 'zz2', dev_project_id: 'd1', at: iso(NOW), field: null, note: 'Roofing crew booked', source: 'Asana' }]);
      return R; };
    const see = async () => ({ late: await p.$$eval('#ovCard .nx > div', e => e.filter(x => /^Late/.test(x.textContent)).map(x => [...x.querySelectorAll('.ln > b')].map(b => b.textContent))[0]), next: (await p.$$eval('#ovCard .nx > div', e => e.filter(x => /^Next/.test(x.textContent)).map(x => x.querySelector('.ln > b').textContent)))[0], body: await p.evaluate(() => document.body.textContent) });
    await go(sched(), '/workspace/job/?dev=619-example-ave', { members: JAMES });
    let v = await see();
    check('schedule, an ops manager: next is the next step ahead, never an optional or late one', [v.next, /Close on Property/.test(v.body), v.body.includes('Roofing crew booked'), t.errors], ['Set up LLC for property', true, true, []]);
    check('schedule: what is late starts with the longest late, as the Overview\'s "First late step" says', v.late, ['Close on Property', 'Roofing']);
    await t.ctx.close();
    await go(sched(), '/workspace/job/?dev=619-example-ave', { members: MARLI });
    v = await see();
    check('schedule, an agent: no step about the land or the company in the schedule, next, the log or anywhere on the page', [v.next, v.late, /Close on Property|LLC/.test(v.body), v.body.includes('Roofing crew booked'), t.errors], ['Stairs', ['Roofing'], false, true, []]);
    await shot(p, 'schedule-agent');
    if (process.env.SHOTS) { await p.click('#schedCard [data-view="list"]'); await shot(p, 'schedule-list'); }
    await p.setViewportSize({ width: 390, height: 844 }); await settle(p);
    check('schedule on a phone: nothing in the card runs sideways', await p.evaluate(() => { const c = document.getElementById('schedCard'); return [document.documentElement.scrollWidth <= innerWidth + 1, [...c.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)).length]; }), [true, 0]);
    await t.ctx.close();
  }

  /* ---------- what is half typed is never thrown away (2026-12-27) ---------- */
  if (part(34)) {
    const real = Date.now(), note = async w => { await p.fill('#noteText', w); await p.click('#noteAdd'); await settle(p); await settle(p); };   // any save elsewhere on the page draws all of it again
    const R = () => { const X = SH(), q = X.properties[0]; X.typed_showings = [];
      X.deal_sellers = [{ property_id: 'p1', sellers: 'Pat Example', attorney_name: 'Alex Lawyer', attorney_firm: 'Example LLP', attorney_phone: '212-555-0100', attorney_email: '', version: 3, updated_at: iso(NOW) }]; X.deal_seller_changes = [];
      q.milestones = Object.assign({}, q.milestones, { exclusiveExpiresOn: { on: '2027-06-01', planned: true } });
      q.asana = Object.assign({}, q.asana, { fields: Object.assign({}, (q.asana || {}).fields, { [require('../assets/js/asana-fix.js').asanaField('exclusiveExpiresOn')]: '2027-06-01' }) });
      X.sync_state = [{ kind: 'fix-write', checked_at: iso(real), ok: true, detail: 'on:NYC' }];
      return X; };
    t = await open(browser, { path: LISTING, rows: R() }); p = t.page;

    await p.click('#sellersEdit'); await p.fill('[data-f="attorney_name"]', 'Half Typed');
    await p.click('#shwAdd'); await p.fill('#shwBy', 'Pat Example, Example Realty'); await p.fill('#shwText', 'Half a sentence');
    await p.fill('#showingsCard .cal-detail[data-ev="s-next"] [data-fbtext]', 'Half a line');
    await p.click('#datesBtn'); await p.fill('#da-exclusiveExpiresOn', '2027-09-01');
    await openMore(p); await p.click('#seEdit'); await p.fill('#seUrl', 'https://streeteasy.com/half');
    await note('A note saved in the middle');
    const kept = async () => [await p.inputValue('[data-f="attorney_name"]').catch(() => null), await p.inputValue('#shwBy'), await p.inputValue('#shwText'), await p.isVisible('#shwForm'), await p.inputValue('#showingsCard .cal-detail[data-ev="s-next"] [data-fbtext]'),
      await p.$eval('#datesSheet', d => d.open), await p.inputValue('#da-exclusiveExpiresOn').catch(() => null), await p.isVisible('#seForm'), await p.inputValue('#seUrl')];
    const WANT = ['Half Typed', 'Pat Example, Example Realty', 'Half a sentence', true, 'Half a line', true, '2027-09-01', true, 'https://streeteasy.com/half'];
    check('half typed: a note saved elsewhere leaves the seller, showing, feedback, dates and StreetEasy boxes as they were', await kept(), WANT);
    await note('And another');
    check('half typed: and a second time', await kept(), WANT);
    check('half typed: none of it was sent', [t.ssaves.length, t.fixes.length, t.writes.filter(w => /add_showing|add_feedback|streeteasy/.test(w)).length, t.errors], [0, 0, 0, []]);

    await p.click('#shwCancel'); await p.click('#datesSheet button:text("Cancel")'); await p.click('#sellersCancel'); await p.click('#seCancel');
    await note('After every Cancel');
    check('half typed: Cancel really lets go: nothing opens again', [await p.$('#sellersSave'), await p.isVisible('#shwForm'), await p.$eval('#datesSheet', d => d.open), await p.isVisible('#seForm')], [null, false, false, false]);

    await p.click('#shwAdd'); await p.click('#shwSave');
    check('showings form: Save with nothing said records no showing', [await text(p, '#shwMsg'), t.writes.filter(w => /add_showing/.test(w)).length], ['Say who showed it, or what they said.', 0]);
    await p.click('#shwCancel');

    // someone else saves the same box meanwhile
    await p.click('#sellersEdit'); await p.fill('[data-f="attorney_name"]', 'Mine');
    Object.assign(t.T.deal_sellers[0], { attorney_name: 'Theirs', version: 4 });
    await note('They saved too');
    await p.click('#sellersSave'); await settle(p);
    check('sellers: a box someone else changed is named before it is saved over, and what was typed stays', [/Attorney now says: Theirs\./.test(await text(p, '#sellersMsg')), await p.inputValue('[data-f="attorney_name"]'), t.ssaves.length], [true, 'Mine', 0]);
    await p.click('#sellersSave'); await settle(p);
    check('sellers: Save again uses it, on the version that is there now', t.ssaves, [{ p_property: 'p1', p_version: 4, p_set: { attorney_name: 'Mine' } }]);

    // More, and Enter
    await openMore(p); await p.keyboard.press('Escape');
    check('More: Escape shuts it and the focus is back on it', await p.evaluate(() => [document.getElementById('moreMenu').open, document.activeElement.parentElement.id]), [false, 'moreMenu']);
    await openMore(p); await p.click('#seEdit'); await p.fill('#seUrl', 'https://streeteasy.com/building/test/1'); await p.press('#seUrl', 'Enter'); await settle(p);
    check('StreetEasy: Enter saves', t.writes.filter(w => /^POST streeteasy/.test(w)).length, 1);
    await t.ctx.close();

    // a failed save
    t = await open(browser, { path: LISTING, rows: R(), sellerNotAllowed: true }); p = t.page;
    await p.click('#sellersEdit'); await p.fill('[data-f="attorney_name"]', 'Kept'); await p.click('#sellersSave'); await settle(p);
    check('sellers: a save that failed leaves what was typed', await p.inputValue('[data-f="attorney_name"]'), 'Kept');
    // facts: one box at a time, and a group stays as it was left
    await p.click('#factsCard .fk-foot [data-show="all"]').catch(() => {});
    const edits = await p.$$eval('#factsCard details[data-title] [data-edit]', e => e.map(x => x.dataset.edit)), core = await p.$eval('#factsCard .ft [data-edit]', e => e.dataset.edit);
    await p.evaluate(n => document.querySelector('#factsCard [data-edit="' + n + '"]').click(), core);
    await p.fill('#fIn', 'half a fact');
    await p.evaluate(n => document.querySelector('#factsCard [data-edit="' + n + '"]').click(), edits.find(x => x !== core));
    check('facts: another fact pressed keeps the half-typed one open and says so', [await p.inputValue('#fIn'), await text(p, '#fMsg'), await p.evaluate(() => document.activeElement.id)], ['half a fact', 'Save or cancel this one first.', 'fIn']);
    await p.click('#fCancel');
    const title = await p.$eval('#factsCard details[data-title]:not([open])', d => d.dataset.title);
    await p.click('#factsCard details[data-title="' + title + '"] > summary');
    await note('With a group open');
    check('facts: a group the person opened is still open after a save elsewhere', await p.$eval('#factsCard details[data-title="' + title + '"]', d => d.open), true);
    check('half typed: no page errors', t.errors, []);
    await t.ctx.close();

    // a link to a part of the page (the Cheat Sheet's Change a fact), on a computer and a phone, with the page still growing above it
    const tops = [];
    for (const phone of [false, true]) {
      t = await open(browser, { path: LISTING + '#factsHost', rows: R(), phone }); p = t.page;
      const top = () => p.evaluate(() => { const y = document.getElementById('factsHost').getBoundingClientRect().top; return y > -1 && y < 120; });
      await p.waitForTimeout(300); const first = await top();
      await p.evaluate(() => { const d = document.createElement('div'); d.id = 'late'; d.style.height = '400px'; document.getElementById('page').prepend(d); });   // a slow photo arriving
      await p.waitForTimeout(300); const grown = await top();
      await p.mouse.wheel(0, -200); await p.waitForTimeout(400); const was = await p.evaluate(() => scrollY);
      await p.evaluate(() => { document.getElementById('late').style.height = '401px'; }); await p.waitForTimeout(300);
      tops.push([first, grown, Math.abs(await p.evaluate(() => scrollY) - was) < 5, await p.$eval('#factsHost .card', x => x.classList.contains('cz-shut')), t.errors]);
      await t.ctx.close();
    }
    check('a link to the facts goes to them, stays there while the page grows above, and lets go once the person scrolls', tops, Array(2).fill([true, true, true, false, []]));
  }

  if (process.env.PART_TIMES) console.log('  part ' + partNow + ': ' + ((Date.now() - partAt) / 1000).toFixed(1) + 's');
  /* ---------- a finished step, marked done in Asana (0070) ---------- */
  /* ---------- Add files (add-files.js, 0096) ---------- */
  if (part(38)) {
  const D = 'https://drive.google.com/file/d/', LOW = '0123456789', id = k => k + LOW;
  const F = (k, name, day, more) => Object.assign({ id: id(k), name, url: D + k + '/view', thumb: null, created: '2026-12-' + day + 'T12:00:00Z', modified: '2020-01-01T12:00:00Z' }, more || {});
  const ONE = files => ({ state: 'one', id: id('FOLDER'), name: 'Showsheet', url: 'https://drive.google.com/drive/folders/SS', files });
  const BASEF = [F('OLD', 'Old sheet.pdf', '01'), F('NEW', 'scan <b>1</b>.pdf', '30', { thumb: 'https://lh3.googleusercontent.com/new=s220' }), F('ART', 'scan.ai', '29'), F('DEAL', 'Signed contract Jane Client.pdf', '30')];
  const go = async o => {
    const x = await open(browser, Object.assign({ path: LISTING, drive: { web: true } }, o || {}));
    x.pics = []; await x.page.route('https://lh3.googleusercontent.com/**', r => { x.pics.push(r.request().url()); return r.fulfill({ status: 403, body: '' }); });
    x.set = (P, more) => x.page.evaluate(([P, m]) => { window.__piece = P; Object.assign(window, m || {}); }, [P, more]);
    x.pick = async v => { if (!(await x.page.$('#afWhat'))) await x.page.click('[data-add-files]'); await x.page.selectOption('#afWhat', v); await settle(x.page); };
    x.rows = () => x.page.$$eval('#addFiles .af .ff-n', e => e.map(n => n.textContent));
    x.tick = k => x.page.click('[data-af-tick="' + id(k) + '"]');
    x.before = () => text(x.page, '[data-af-before]');
    return x;
  };
  const today = (() => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); })();
  const B = 'Showsheet - 100 Example St 4A - ' + today;

  let x = await go(), q = x.page;
  check('add: one button, nothing open or read until it is pressed', [await text(q, '[data-add-files]'), !!(await q.$('[data-af-panel]')), await q.evaluate(() => window.__driveLog.piece || 0)], ['Add files', false, 0]);
  await q.click('[data-add-files]');
  check('add: it asks what, and New York is not offered a sign', [await q.evaluate(() => document.activeElement.id), await q.$$eval('#afWhat optgroup', e => e.map(g => g.label + ': ' + [...g.children].map(o => o.textContent).join('; ')))],
    ['afWhat', ['Photos: Photos, finals; Photos, edits; Photos, selects; Photos, raw', 'Floorplan: Floorplan, branded; Floorplan, unbranded; Floorplan, reference to draw from', 'Film: Video', 'Pieces: Showsheet; Brochure; Just Listed postcard; Just Sold postcard']]);
  await x.pick('edits');
  check('add: photos only open the right folder, whatever it is called there', [await q.$eval('[data-af-media] a', a => a.href), (await text(q, '[data-af-media]')).includes('There\'s no'), !!(await q.$('[data-af-go]'))], ['https://drive.google.com/drive/folders/Edited', false, false]);
  await x.pick('finals');
  check('add: a set with no folder yet: the one above it, and its name', [await q.$eval('[data-af-media] a', a => a.href), /There's no 5 Finals folder yet\. Make one there named 5 Finals,/.test(await text(q, '[data-af-media]'))], ['https://drive.google.com/drive/folders/Photos', true]);

  await x.set(ONE(BASEF)); await x.pick('showsheet');
  check('add: newest arrival first, by when it came to Drive; a private name is only counted', [await x.rows(), await text(q, '[data-af-aside]'), (await q.content()).includes('Jane Client.pdf')], [['scan <b>1</b>.pdf', 'scan.ai', 'Old sheet.pdf'], '1 other file here is left alone, as a word in the name reads as private or paperwork. If it\'s the one you added, rename it in Drive and look again.', false]);
  check('add: nothing is ticked for them, and Make current waits', [await q.$$eval('[data-af-tick]:checked', e => e.length), await q.$eval('[data-af-go]', b => b.disabled), await q.$$eval('#addFiles .ff-n b', e => e.length)], [0, true, 0]);
  await x.tick('NEW');
  check('add: the words before the press: the new name, and each file that moves', await x.before(), 'This becomes' + B + '.pdfThese 2 move to Archivescan.aiOld sheet.pdfIf Archive already has a file of that name, (2) is added to this one\'s.');
  check('add: the keyboard stays on the box just ticked', await q.evaluate(() => document.activeElement.getAttribute('data-af-tick')), id('NEW'));
  await x.tick('ART');
  check('add: a design file goes with it', await q.$$eval('[data-af-before] li', e => e.map(l => l.textContent)), [B + '.pdf', B + '.ai', 'Old sheet.pdf']);
  await q.evaluate(() => GVC_JP.redraw()); await settle(q);
  check('add: a redraw keeps the panel, the choice and the ticks', [await q.$eval('#afWhat', e => e.value), await q.$$eval('[data-af-tick]:checked', e => e.length)], ['showsheet', 2]);
  // it changed in Drive meanwhile: what went is unticked, what came isn't ticked
  await x.set(ONE([BASEF[1], F('TWO', 'late.pdf', '31')]), { __afLookMs: 1 }); await q.waitForTimeout(20);
  await q.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle(q);
  check('add: back from Drive it looks again by itself', [await x.rows(), await q.$$eval('[data-af-tick]:checked', e => e.map(c => c.getAttribute('data-af-tick')))], [['late.pdf', 'scan <b>1</b>.pdf'], [id('NEW')]]);
  // left open past midnight: the names it promised are yesterday's, so the first press only says so
  await q.evaluate(() => { window.__D = Date; const D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + 864e5); } static now() { return D.now() + 864e5; } }; });
  await q.click('[data-af-go]'); await settle(q);
  check('add: pressed on a new day: nothing is sent, and the new names are shown', [x.writes.filter(w => /mark_files/.test(w)).length, /It's a new day/.test(await text(q, '[data-af-msg]')), (await x.before()).includes(B)], [0, true, false]);
  await q.evaluate(() => { window.Date = window.__D; GVC_JP.redraw(); }); await settle(q);
  await q.click('[data-af-go]'); await q.waitForFunction(() => document.querySelector('[data-af-state="waiting"]'));
  const sent = x.writes.filter(w => /mark_files/.test(w));
  check('add: one ask, with the folder and every file by its Drive id', sent, ['POST mark_files ' + JSON.stringify({ p_property: 'p1', p_tool: 'showsheet', p_folder: id('FOLDER'), p_keep: [{ id: id('NEW'), name: 'scan <b>1</b>.pdf' }], p_move: [{ id: id('TWO'), name: 'late.pdf' }], p_label: '100 Example St 4A' })]);
  check('add: then it waits, says so, and can be taken back', [await text(q, '[data-af-state]'), !!(await q.$('[data-af-panel]')), await text(q, '[data-af-cancel]')], ['Waiting for the office computer. The Showsheet is next. You can leave this page. If the computer stays off for an hour, nothing moves.', false, 'Cancel']);
  x.T.file_marks[0].status = 'working'; await q.waitForFunction(() => document.querySelector('[data-af-state="working"]'));
  check('add: being worked on: no Cancel', !!(await q.$('[data-af-cancel]')), false);
  // done, with a file that couldn't move, one kept its name, and a newcomer; the record it wrote shows on the row
  Object.assign(x.T.file_marks[0], { status: 'done', done_at: new Date().toISOString(), result: { moved: ['late.pdf'], left: [{ name: 'stuck.pdf' }, { name: null }], unnamed: [], gone: 0, newcomers: 1 } });
  x.T.documents = (x.T.documents || []).filter(d => d.tool !== 'showsheet').concat([{ id: 'dd1', property_id: 'p1', tool: 'showsheet', state: {}, built_from: null, output: { via: 'added', by: 'Avery Sample', name: B + '.pdf', path: x.T.properties[0].drive_folder + '/Showsheet/' + B + '.pdf', url: D + 'NEW/view', madeAt: '2026-12-31T20:00:00Z', files: [{ id: id('NEW'), name: B + '.pdf' }, { id: id('ART'), name: B + '.ai' }] } }]);
  await q.waitForFunction(() => document.querySelector('[data-af-state="done"]')); await settle(q); await settle(q);
  check('add: done says what moved and where it is', await text(q, '[data-af-state="done"]'), 'The Showsheet is current. 1 older file moved to Archive. Moved the wrong one? It\'s in Archive, in the same folder.');
  check('add: and what could not be done, a private name never said', await q.$$eval('[data-af-note]', e => e.map(n => n.textContent)), ['Couldn\'t be moved to Archive: stuck.pdf. Move it in Drive.', 'A file renamed to something private was left alone.', '1 file arrived meanwhile and was left alone.']);
  await openKit(q, 'showsheet');
  const row = '#kitCard [data-kit="showsheet"]';
  check('add: the row says who added it, opens it, and warns before one is made over it', [/Added Dec 31 by Avery Sample/.test(await text(q, row)), await q.$eval(row + ' [data-piece-get]', a => a.href), await text(q, row + ' [data-build-moves]'), await q.$$eval(row + ' [data-piece-unsure]', e => e.length)],
    [true, D + 'NEW/view', 'Making one here moves ' + B + '.pdf, ' + B + '.ai to Archive.', 0]);
  check('add: no page errors', x.errors, []);
  await x.ctx.close();

  // what stops it, each in words
  x = await go(); q = x.page;
  const said = async P => { await x.set(P); await x.pick(''); await x.pick('showsheet'); return [await text(q, '[data-af-piece] .fmk-state'), !!(await q.$('[data-af-go]'))]; };
  check('add: no folder yet', await said({ state: 'none' }), ['There\'s no Showsheet folder yet. Make one there named Showsheet, put the file in it, then come back here.', false]);
  check('add: only inside an earlier year', await said({ state: 'inside', names: ['2025 Sale, Showsheet'] }), ['Its only Showsheet folder is inside a year\'s folder: 2025 Sale, Showsheet. Make one named Showsheet at the top of the listing\'s folder, put the file in it, then come back here.', false]);
  check('add: two that could be it', await said({ state: 'several', names: ['Showsheet', 'Show Sheets'] }), ['There are 2 folders for this: Showsheet; Show Sheets. Put the files in one of them and give the other a different name, then look again.', false]);
  check('add: an empty one', await said(ONE([])), ['The folder is empty. Put the file in it, then come back here.', false]);
  await x.set(ONE(BASEF), { __pieceFail: true }); await x.pick(''); await x.pick('brochure');
  const why = await text(q, '[data-af-piece] [role="alert"]'); await q.evaluate(() => { window.__pieceFail = false; }); await q.click('[data-af-look]'); await settle(q);
  check('add: a folder that can\'t be read says why, and Look again reads it', [why, (await x.rows()).length], ['Google Drive answered 500.', 3]);
  await x.set(ONE(Array.from({ length: 9 }, (v, i) => F('M' + i, 'm' + i + '.pdf', '1' + i)))); await q.click('[data-af-look]'); await settle(q);
  for (let i = 0; i < 7; i++) await x.tick('M' + i);
  check('add: seven is too many', [await x.before(), await q.$eval('[data-af-go]', b => b.disabled)], ['Six files at most. Untick some.', true]);
  // a slow read of the last choice never lands on this one
  await x.set(ONE([F('SLOW', 'slow.pdf', '01')]), { __pieceWait: 500 }); await q.selectOption('#afWhat', 'showsheet'); await x.set(ONE([F('FAST', 'fast.pdf', '01')]), { __pieceWait: 0 }); await q.selectOption('#afWhat', 'brochure'); await q.waitForTimeout(800);
  check('add: a slow read of another choice is dropped', await x.rows(), ['fast.pdf']);
  await x.ctx.close();

  // refused by the database, a shared folder, a listing already being sorted
  x = await go({ markFail: 'making' }); q = x.page; await x.set(ONE(BASEF)); await x.pick('showsheet'); await x.tick('NEW'); await q.click('[data-af-go]'); await settle(q);
  check('add: a refusal is said in words, the ticks kept', [await text(q, '[data-af-msg]'), await q.$$eval('[data-af-tick]:checked', e => e.length)], ['A piece is being made for this listing. Try again when it\'s done.', 1]);
  await x.ctx.close();
  const R = rowsFor(); R.properties.push(Object.assign({}, R.properties[0], { id: 'p99', slug: 'other', label: 'Other Listing 1B', stage: 'Live' }));
  R.file_marks = [{ id: 'fm9', property_id: 'p1', tool: 'brochure', status: 'failed', error: 'The folder changed.', asked_name: 'Avery Sample', asked_at: iso(NOW - 3600e3), done_at: iso(NOW - 3500e3) }];
  x = await go({ rows: R }); q = x.page;
  check('add: one that failed today says why', await text(q, '[data-af-state="failed"]'), 'The Brochure\'s files weren\'t sorted. The folder changed.');
  await x.set(ONE(BASEF)); await x.pick('showsheet'); await x.tick('NEW');
  check('add: a folder another listing uses can\'t be sorted', [/Other Listing 1B uses this same folder/.test(await text(q, '[data-af-piece]')), await q.$eval('[data-af-go]', b => b.disabled)], [true, true]);
  await x.ctx.close();

  // an ask nobody took for an hour, or given up on, reads as ended, and can be pressed again
  const marked = m => { const r = rowsFor(); r.file_marks = [Object.assign({ id: 'fm8', property_id: 'p1', tool: 'showsheet', folder_id: id('FOLDER'), tries: 0, beat_at: null, error: null, result: null, asked_name: 'Somebody Else', done_at: null }, m)]; return r; };
  for (const [m, say] of [[{ status: 'waiting', asked_at: iso(Date.now() - 7200e3) }, 'The office computer was off, so nothing was moved. Press again.'],
    [{ status: 'working', tries: 3, asked_at: iso(Date.now() - 900e3), beat_at: iso(Date.now() - 600e3) }, 'The office computer stopped before this was finished. Look in the folder, then press again.']]) {
    x = await go({ rows: marked(m) }); q = x.page; await x.set(ONE(BASEF));
    const line = await text(q, '[data-af-state="failed"]'); await q.click('[data-add-files]'); await settle(q); await x.tick('NEW');
    check('add: ' + m.status + ' too long: it says so, opens on the same piece with the reason kept, and can be pressed', [line, await text(q, '[data-af-state="failed"]'), await q.$eval('#afWhat', e => e.value), await q.$eval('[data-af-go]', b => b.disabled)],
      ['The Showsheet\'s files weren\'t sorted. ' + say, 'The Showsheet\'s files weren\'t sorted. ' + say, 'showsheet', false]);
    await x.ctx.close();
  }
  // the office computer went off half way: said, and whoever asked can stop waiting; two files of one name and day are told apart
  for (const [by, can] of [['Somebody Else', true], ['Matt Bloomfield', true]]) {
    x = await go({ rows: marked({ status: 'working', tries: 1, asked_at: iso(Date.now() - 900e3), beat_at: iso(Date.now() - 600e3), asked_name: by }), noSettle: true }); q = x.page; await q.waitForSelector('[data-af-state="halted"]');   // the page keeps asking how it's going, so it never goes quiet
    await x.set(ONE(BASEF));
    const line = await text(q, '[data-af-state="halted"]');
    check('add: off half way, asked by ' + by, [line, !!(await q.$('[data-af-cancel]'))], ['The office computer stopped partway. Some of the Showsheet\'s files may have moved.' + (by === 'Somebody Else' ? ' Somebody Else asked.' : '') + ' It goes on by itself when it\'s back. Cancel to sort the files yourself.', can]);
    if (process.env.SHOTS && by === 'Somebody Else') await q.screenshot({ path: process.env.SHOTS + '/add-halted.png', fullPage: true });
    await q.click('[data-af-cancel]'); await q.waitForSelector('[data-af-state="failed"]');
    check('add: ...and cancelled, it says what to look at', [await text(q, '[data-af-state="failed"]'), x.errors], ['The Showsheet\'s files weren\'t sorted. Stopped partway. Some files may have moved: look in the folder and its Archive.', []]);
    await x.ctx.close();
  }
  x = await go({ rows: marked({ status: 'waiting', asked_at: iso(Date.now()) }), noSettle: true }); await x.page.waitForSelector('[data-af-state="waiting"]'); check('add: waiting, it says who asked', /is next\. Somebody Else asked\. You can leave/.test(await text(x.page, '[data-af-state="waiting"]')), true); await x.ctx.close();
  x = await go(); q = x.page; await x.set(ONE([F('TWA', 'Sheet.pdf', '30', { size: 2.4 * 1048576 }), F('TWB', 'Sheet.pdf', '30', { created: '2026-12-30T15:30:00Z', size: 900 * 1024 }), F('ONE', 'Other.pdf', '30', { size: 5000 })])); await x.pick('showsheet');
  const kinds = await q.$$eval('#addFiles .af .ff-k', e => e.map(n => n.textContent.replace(/\u202f/g, ' ')));
  check('add: two of one name and day have their time and size, the others don\'t', [kinds.filter(k => /^Added to Drive Dec 30( at|, \d{4} at) \d+:\d\d [AP]M, (2\.4 MB|900 KB)$/.test(k)).length, new Set(kinds).size, kinds.filter(k => !/ at /.test(k)).length], [2, 3, 1]); await x.ctx.close();
  // it fails while the page is open: the same piece, the ticks and the reason are there
  x = await go(); q = x.page; await x.set(ONE(BASEF)); await x.pick('showsheet'); await x.tick('NEW'); await q.click('[data-af-go]'); await q.waitForSelector('[data-af-state="waiting"]');
  Object.assign(x.T.file_marks[0], { status: 'failed', done_at: new Date().toISOString(), error: 'The folder changed.' });
  await q.waitForSelector('[data-af-state="failed"]'); await q.waitForSelector('[data-af-tick]'); await settle(q);
  check('add: one that fails comes back with its ticks', [await text(q, '[data-af-state="failed"]'), await q.$$eval('[data-af-tick]:checked', e => e.map(c => c.getAttribute('data-af-tick'))), await q.$eval('[data-af-go]', b => b.disabled)],
    ['The Showsheet\'s files weren\'t sorted. The folder changed.', [id('NEW')], false]);
  await q.focus('[data-af-look]'); await q.click('[data-af-look]'); await settle(q);
  check('add: Look again keeps the keyboard', await q.evaluate(() => document.activeElement.hasAttribute('data-af-look')), true);
  await x.ctx.close();
  // somebody else pressed first: their line shows, then this page says when it's done
  x = await go({ markFail: 'busy' }); q = x.page; await x.set(ONE(BASEF)); await x.pick('showsheet'); await x.tick('NEW');
  x.T.file_marks = marked({ status: 'working', tries: 1, asked_at: iso(Date.now()), beat_at: iso(Date.now()) }).file_marks;
  await q.click('[data-af-go]'); await q.waitForSelector('[data-af-state="working"]');
  Object.assign(x.T.file_marks[0], { status: 'done', done_at: new Date().toISOString(), result: { moved: ['Old sheet.pdf'] } }); await q.waitForSelector('[data-af-state="done"]'); await settle(q);
  check('add: another person\'s ask is followed to its end, with a way to the folder', [await q.$eval('[data-af-state="done"] a', a => a.href), !!(await q.$('[data-af-msg]'))], ['https://drive.google.com/drive/folders/' + id('FOLDER'), false]);
  await x.ctx.close();
  // the cards as people have them: folded until pressed
  for (const phone of [false, true]) {
    x = await go({ firstVisit: true, phone }); q = x.page;
    x.T.file_marks = marked({ status: 'waiting', asked_at: iso(Date.now()) }).file_marks; await q.evaluate(() => GVC_JP.reload()); await q.waitForSelector('[data-af-state="waiting"]', { state: 'attached' });   // after the page has settled: it asks again and again while one waits
    const shows = s => q.$eval(s, e => e.getClientRects().length > 0).catch(() => false);
    const a = await shows('[data-af-state="waiting"]'); await x.ctx.close();
    x = await go({ firstVisit: true, phone }); q = x.page; await x.set(ONE(BASEF));
    const b = await shows('[data-add-files]'); await q.waitForSelector('[data-mark-piece]', { state: 'attached' }); await q.evaluate(() => document.querySelector('[data-mark-piece]').click()); await settle(q);
    check('add: ' + (phone ? 'phone' : 'computer') + ': an ask that waits is seen without opening the card, and the Marketing row\'s button opens it', [a, b, await shows('#afWhat'), await shows('[data-af-tick]')], [true, false, true, true]);
    await x.ctx.close();
  }
  // Drive's sign-in ran out; photos kept in a deal's folder; a folder that went
  x = await go(); q = x.page; await x.set(ONE(BASEF), { __pieceFail: 'Drive needs one click to reconnect.' }); await x.pick('showsheet');
  check('add: a sign-in that ran out has its button', await q.$$eval('[data-af-piece] button', e => e.map(b => b.textContent)), ['Connect Drive', 'Look again']);
  const media = async tree => { await q.evaluate(t => { const was = GVC_JP.drive.again; GVC_JP.drive.again = () => { GVC_JP.drive.again = was; return Promise.resolve({ tree: t }); }; }, tree); await x.pick(''); await x.pick('finals'); return [await q.$eval('[data-af-media] a', a => a.href).catch(() => null), await text(q, '[data-af-media] .fmk-state')]; };
  const dd = (name, children) => ({ name, kind: 'directory', url: 'https://drive.google.com/drive/folders/' + name.replace(/\W/g, ''), children: children || [] });
  check('add: photos inside a deal\'s folder are found there; two are asked about; a folder that went is said', [await media(dd('4A', [dd('2026 Sale', [dd('Photos', [dd('5 Finals')])])])), await media(dd('4A', [dd('2025 Sale', [dd('Photos')]), dd('2026 Rental', [dd('Photos')])])), await media({ name: '4A', kind: 'directory', broken: true })],
    [['https://drive.google.com/drive/folders/5Finals', 'Put the files there. That\'s all: they show here the next time the page is opened.'],
      ['https://drive.google.com/drive/folders/4A', 'There\'s a Photos folder in 2025 Sale and in 2026 Rental. Put the files in the one for this listing.'], [null, 'The listing\'s folder was moved, renamed or deleted in Drive.']]);
  await x.ctx.close();

  // who
  const seen = [];
  for (const m of [{ role: 'admin' }, { role: 'marketing' }, { role: 'ops', market: 'NYC', markets: ['NYC'] }, { role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }, { role: 'team', market: 'NYC', markets: ['NYC'] }, { role: 'shared' }]) {
    const y = await go({ members: [Object.assign({ name: 'Avery Sample', initials: 'AS' }, m)] }); seen.push(!!(await y.page.$('[data-add-files]'))); await y.ctx.close();
  }
  check('add: admins, marketing, and ops in their own markets; never an agent or the shared sign-in', seen, [true, true, true, false, false, false]);
  x = await go({ phone: true }); q = x.page; await x.set(ONE(BASEF.concat([F('LONG', 'A_very_long_file_name_from_the_printer_that_goes_on_and_on_100ExampleStreet4A_final_v12.pdf', '28')]))); await x.pick('showsheet'); await x.tick('LONG');
  check('add: on a phone nothing runs off the side, and each row is a full tap', [await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await q.$$eval('.af label', e => e.every(l => l.getBoundingClientRect().height >= 44))], [true, true]);
  await x.ctx.close();

  // the real reader over made-up folders (drive.js _pieceOf)
  x = await open(browser, { path: LISTING }); q = x.page;
  check('add: the folder is found where the office app finds it, and a held file is only counted', await q.evaluate(async () => {
    const f = (name, i) => ({ kind: 'file', name, id: i || name, url: 'https://drive.google.com/file/d/' + (i || name) + '/view', meta: { created: 'c', modified: 'm' } });
    const d = (name, kids, more) => Object.assign({ kind: 'directory', name, id: 'D' + name, values: () => (async function* () { yield* kids; })() }, more || {});
    const spec = { folder: GVC_FILE_MARKS.PIECES.showsheet.folder, held: n => /contract/i.test(n) ? 'private' : null, loose: n => /^showsheet/i.test(n) }, at = (...k) => GVC_DRIVE._pieceOf(d('4A', k), spec, {}).then(r => r.state + (r.names ? ' ' + r.names.join('|') : '') + (r.files ? ' ' + r.id + ' ' + r.files.map(x => x.id).join(',') + ' ' + r.held.private + ' ' + r.loose : ''));
    return [await at(d('Showsheets', [f('a.pdf', 'A'), f('a.pdf', 'B'), f('Contract.pdf'), d('Archive', [f('z.pdf')])]), f('Showsheet loose.pdf'), f('Contract showsheet.pdf')), await at(d('Marketing', [d('Show Sheet', [f('b.pdf')])])),
      await at(d('Showsheet', []), d('Marketing', [d('Showsheet', [])])), await at(d('2025 Sale', [d('Showsheet', [])])), await at(d('Photos', [])), await at(d('Showsheet', [f('a.pdf')], { joined: true }))];
  }), ['one DShowsheets A,B 1 1', 'one DShow Sheet b.pdf 0 0', 'one DShowsheet  0 0', 'inside 2025 Sale, Showsheet', 'none', 'several Showsheet']);
  await x.ctx.close();
  }
  /* ---------- the files in the Folder card (files.js) ---------- */
  if (part(37)) {
  const shown = async (extra, routes) => {
    const x = await open(browser, Object.assign({ path: LISTING, drive: { files: true, web: true } }, extra || {}));
    x.pics = [];
    await x.page.route('https://lh3.googleusercontent.com/**', r => { x.pics.push(decodeURIComponent(r.request().url())); return x.noPics ? r.fulfill({ status: 403, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); });
    await x.page.waitForSelector('#folderBody [data-ff-list]');
    return x;
  };
  const dir = path => '#folderBody [data-ff-dir="' + path + '"]';
  const press = async (page, path) => { await page.click(dir(path) + ' > summary'); await page.waitForTimeout(60); };
  const names = (page, sel) => page.$$eval((sel || '#folderBody') + ' .ff-n', e => e.map(x => x.textContent));
  const SECRET = /Smith CMA|Net Sheet|Invoice 4471|Price List|Smith POF|Jane Client|Seller Report|IMG_1/;
  const x = await shown(), q = x.page;
  check('files: nothing is named or pictured until a folder is opened', [await names(q), x.pics.length], [[], 0]);
  await press(q, 'Photos'); await press(q, 'Photos/5 Finals');
  const F = dir('Photos/5 Finals');
  const first = await names(q, F);
  check('files: twelve at a time, newest first, then by name with numbers in order', [first.length, first.slice(0, 4)], [12, ['Newest <b>one</b>.jpg', 'Room 1.jpg', 'Room 2.jpg', 'Room 3.jpg']]);
  check('files: a name with HTML in it is only text', await q.$$eval('#folderBody .ff-n b', e => e.length), 0);
  check('files: what is held is counted, with the way to it', await text(q, F + ' .troff'), '2 more here, not shown. Open in Drive');
  check('files: a folder\'s line speaks of the files listed in it: how many, and the newest of those', [await text(q, F + ' > summary .k'), await text(q, F + ' .ff .ff-k')].map(x => x.replace(/^.*newest /, '')).concat(/^31 files · newest /.test(await text(q, F + ' > summary .k'))), [await text(q, F + ' .ff .ff-k'), await text(q, F + ' .ff .ff-k'), true]);
  check('files: an arrow on each folder, turned on an open one, and the whole row is the button', [await q.$$eval('#folderBody summary', e => e.every(x => !!x.querySelector('.ph-caret-right'))), await q.$eval(F + ' > summary', x => { const w = x.getBoundingClientRect().width; return Math.round(w) === Math.round(x.parentNode.getBoundingClientRect().width); }), await q.$eval(dir('Brochure'), d => getComputedStyle(d.querySelector('summary .ph')).transform)], [true, true, 'none']);
  await q.waitForTimeout(250);
  check('files: the open one\'s arrow points down', await q.$eval(F + ' > summary .ph', i => getComputedStyle(i).transform !== 'none'), true);
  await q.click(F + ' .ff-more'); await q.waitForTimeout(60);
  check('files: the next twelve, and the keyboard is on the first of them', [(await names(q, F)).length, await q.evaluate(() => document.activeElement.getAttribute('aria-label')), await text(q, F + ' .ff-more')], [24, 'Open Room 12.jpg', '7 more']);
  await q.click(F + ' .ff-more'); await q.waitForTimeout(60);
  check('files: all of them, and no more button', [(await names(q, F)).length, await q.$$eval(F + ' .ff-more', e => e.length)], [31, 0]);
  // no private name anywhere, with every folder opened
  for (const p of ['Brochure', 'Pitch', 'Photos/1 Raw', 'Photos/Deep', 'Photos/Deep/Deeper']) await press(q, p);
  await q.waitForFunction(() => /Terrace/.test(document.querySelector('#folderBody').textContent));
  check('files: a folder read only in part is read when it is opened', [await names(q, dir('Photos/Deep/Deeper')), await q.evaluate(() => window.__driveLog.list.filter(l => /Deeper/.test(l)))], [['Terrace.jpg'], ['Photos/Deep/Deeper']]);
  check('files: no private file is named, found or pictured with every folder open', [SECRET.test(await q.$eval('#folderCard', e => e.outerHTML)), x.pics.some(u => SECRET.test(u))], [false, false]);
  check('files: a folder with a private name is only counted, beside the files', await text(q, dir('Brochure') + ' > .tri > .troff'), '2 more and 1 folder here, not shown. Open in Drive');
  check('files: a newer private file is never the brochure', await q.$$eval('#kitCard .kt-row', e => e.map(x => x.textContent).filter(t => /^\s*Brochure/.test(t)).map(t => [/Oct 9/.test(t), /Oct 13/.test(t)])), [[true, false]]);
  check('files: a pitch folder and a raw set are only counts', [await text(q, dir('Pitch') + ' .troff'), await text(q, dir('Photos/1 Raw') + ' .troff')], ['1 file here, not shown. Open in Drive', '1 file here, not shown. Open in Drive']);
  check('files: no file name is written on a button; a screen reader hears which file', [await q.$$eval('#folderBody .ff-b > *', e => [...new Set(e.map(b => b.textContent))]), await q.$eval(dir('Brochure') + ' .ff-b', e => [...e.children].map(b => b.getAttribute('aria-label')))], [['Open', 'Copy link'], ['Open Room 1 plan.pdf', 'Copy link to Room 1 plan.pdf']]);
  await q.click(dir('Brochure') + ' [data-ff-copy]'); await settle(q);
  check('files: Copy link copies the file\'s Drive link and says who can open it', [await q.evaluate(() => navigator.clipboard.readText()), await text(q, '#folderMsg'), await text(q, dir('Brochure') + ' [data-ff-copy]')], ['https://drive.google.com/file/d/Room%201%20plan.pdf/view', 'Copied the Drive link. It opens for people on the team\'s Drive.', 'Copied']);
  // finding one
  const find = async v => { await q.fill('#folderBody .ff-q', v); await q.waitForTimeout(60); };
  await find('room 1');
  check('files: find looks in every folder read, says how many, and where each is', [await text(q, '[data-ff-said]'), (await names(q)).length, await text(q, '#folderBody .ff .ff-k')], ['13 files found.', 12, 'Oct 9 · Brochure']);
  const tried = [];
  for (const v of ['Invoice 4471', 'price list', 'POF', 'Jane', 'Seller Report', 'IMG_1']) { await find(v); tried.push((await names(q)).length + ' ' + await text(q, '[data-ff-said]')); }
  check('files: a private name typed exactly finds nothing', [...new Set(tried)], ['0 No file found.']);
  await find('finals room');
  await q.evaluate(() => { document.activeElement.blur(); return GVC_JP.redraw(); }); await q.waitForSelector('#folderBody .ff');
  check('files: a redraw of the page keeps what was typed and found', [await q.$eval('#folderBody .ff-q', e => e.value), await text(q, '[data-ff-said]')], ['finals room', '30 files found.']);
  await find('');
  check('files: with the box empty the folders are as they were left', [await q.$$eval('#folderBody details[open]', e => e.length), (await names(q, F)).length], [7, 31]);
  await q.evaluate(() => GVC_JP.redraw()); await q.waitForSelector('#folderBody .ff');
  check('files: a redraw keeps the folders open', [await q.$$eval('#folderBody details[open]', e => e.length), (await names(q, F)).length], [7, 31]);
  await press(q, 'Photos');
  check('files: a folder shut again stays shut', await q.$eval(dir('Photos'), d => d.open), false);
  check('files: no page error', x.errors, []);
  await x.ctx.close();

  // unread folders are said, a failed read can be tried again, and Google's pictures running out
  const y = await shown(), r = y.page;
  await r.evaluate(() => { window.__fresh = 0; window.GVC_DRIVE_WEB = Object.assign({}, window.GVC_DRIVE_WEB, { fresh: () => window.__fresh++ }); window.__deepFail = true; });
  await r.fill('#folderBody .ff-q', 'terrace'); await r.waitForTimeout(60);
  check('files: find says when a folder hasn\'t been read', await text(r, '[data-ff-said]'), 'No file found. 1 folder hasn\'t been searched yet. To include it, clear the box and open it, then search again.');
  await r.fill('#folderBody .ff-q', ''); await r.waitForTimeout(60);
  await press(r, 'Photos'); await press(r, 'Photos/Deep'); await press(r, 'Photos/Deep/Deeper');
  await r.waitForSelector('#folderBody [data-ff-again]');
  check('files: a folder that couldn\'t be read says why', await text(r, dir('Photos/Deep/Deeper') + ' .fmsg'), 'Google Drive answered 500.');
  await r.evaluate(() => { window.__deepFail = false; }); await r.click('[data-ff-again]');
  await r.waitForFunction(() => /Terrace/.test(document.querySelector('#folderBody').textContent));
  check('files: and Try again reads it', await names(r, dir('Photos/Deep/Deeper')), ['Terrace.jpg']);
  y.noPics = true;
  await press(r, 'Brochure'); await press(r, 'Photos/5 Finals'); await r.locator(F).scrollIntoViewIfNeeded(); await settle(r); await settle(r);
  check('files: pictures that fail become icons, and the folder is read again once', [await r.$$eval(F + ' .ff-pic', e => e.every(p => !p.querySelector('img') && !!p.querySelector('.ph, svg'))), await r.evaluate(() => window.__fresh), await r.evaluate(() => window.__driveLog.tree), (await names(r, F)).length, y.errors], [true, 1, 2, 12, []]);
  await y.ctx.close();

  // folder names Drive allows and a path can't hold
  for (const [role, who, cards] of [['ops', { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC' }, ['#phBody', '#folderBody']], ['team', { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC' }, ['#phBody']]]) {
    const q = await open(browser, { path: LISTING, drive: { web: true, noDrive: 'GVC - New York' }, members: [who], phone: role === 'team' });
    await q.page.waitForSelector('#phBody .fmsg', { state: 'attached' });
    const SAYS = 'You don\'t have access to the shared drive this folder is in (New York). Ayuen Gai can add you.';
    check('not on the shared drive, ' + role + ': each card that reads the folder says so and who can add them, never that it moved or is empty',
      [await q.page.evaluate(c => c.map(s => { const e = document.querySelector(s + ' .fmsg'); return e && e.textContent; }), cards), /renamed or moved|No photos/i.test(await q.page.$eval('main', e => e.innerText)), q.errors], [cards.map(() => SAYS), false, []]);
    if (process.env.SHOTS) await q.page.locator('#phBody').screenshot({ path: process.env.SHOTS + '/no-drive-' + role + '.png' }).catch(() => {});
    await q.ctx.close();
  }
  const o = await shown({ drive: { files: true, web: true, odd: true } }), n = o.page;
  await press(n, 'Photos');
  const at = i => n.$$eval(dir('Photos') + ' > .tri > details', (e, i) => { const d = e[i]; d.querySelector('summary').click(); return new Promise(ok => setTimeout(() => ok([d.querySelector('.x').textContent, [...d.querySelectorAll('.ff-n')].map(x => x.textContent).join(), (d.querySelector('.troff') || {}).textContent || '']), 80)); }, i);
  check('files: a folder with a slash, two of one name and one with quotes and HTML each show their own files', [await at(3), await at(4), await at(5), await at(6)],
    [['10/12 shoot', 'Slash.jpg', ''], ['Final (1 of 2)', 'First.jpg', ''], ['Final (2 of 2)', 'Second.jpg', ''], ['"<i>Ω</i>\'s', 'Marks.jpg', '']]);
  check('files: two unread folders of one name are a way to Drive, never one read for the other', [await at(7), await at(8), await n.evaluate(() => window.__driveLog.list.filter(l => /Twin/.test(l)).length)],
    [['Twin (1 of 2)', '', 'Not shown here. Open in Drive'], ['Twin (2 of 2)', '', 'Not shown here. Open in Drive'], 0]);
  await press(n, 'Signage');
  check('files: a folder whose files are all held is never called empty', [await text(n, dir('Signage') + ' summary .k'), await text(n, dir('Signage') + ' .troff')], ['1 file, only in Drive', '1 file here, not shown. Open in Drive']);
  // a read that ends while the person is searching, or after the page was drawn again
  await n.evaluate(() => { window.__deepWait = 220; });
  await press(n, 'Photos/Deep'); await press(n, 'Photos/Deep/Deeper');
  await n.fill('#folderBody .ff-q', 'terrace'); await n.waitForTimeout(60);
  const early = (await names(n)).length;
  await n.evaluate(() => GVC_JP.redraw()); await n.waitForTimeout(1200);
  check('files: a read that ends during a search, after a redraw, adds what it found', [early, await names(n)], [0, ['Terrace.jpg']]);
  await n.focus('#folderBody .ff-q'); await n.evaluate(() => GVC_JP.redraw()); await n.waitForSelector('#folderBody .ff'); await n.waitForTimeout(300);
  await n.keyboard.type('x');
  check('files: a redraw under someone typing: the box has the focus back, at the end', await n.$eval('#folderBody .ff-q', e => e.value), 'terracex');
  await n.fill('#folderBody .ff-q', ''); await n.waitForTimeout(60);
  await n.focus(dir('Photos') + ' > summary'); await n.evaluate(() => GVC_JP.redraw()); await n.waitForSelector('#folderBody .ff'); await n.waitForTimeout(300);
  check('files: and a folder that had the focus has it again', [await n.evaluate(() => document.activeElement.getAttribute('data-ff-sum')), o.errors], ['Photos', []]);
  await o.ctx.close();
  // an agent has no Folder card: only the finished pieces, in Marketing. Everyone else sees one list, and none a private name
  const g = await open(browser, { path: LISTING, drive: { files: true, web: true }, members: [{ name: 'Pat Example', initials: 'PE', role: 'team', market: 'NYC' }] });
  await g.page.waitForSelector('#kitCard'); await g.page.waitForTimeout(800);
  check('files: an agent has no list of the folder, and no private name on the page', [await g.page.$$eval('#folderCard, .ff, [data-ff-dir]', e => e.length), (SECRET.exec(await g.page.evaluate(() => document.body.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/([\s\S]{0,160})(Invoice 4471|Price List|Smith POF|Jane Client|Seller Report|IMG_1)/, (m, b, c) => { window.__near = b + c; return m; }))) ? await g.page.evaluate(() => window.__near) : false), g.errors], [0, false, []]);
  const sets = await g.page.$$eval('#photosCard .phs > *', e => e.map(x => x.textContent.replace(/\d+/, '')));
  check('photos: an agent is offered finished photos only, never raw, PS or staged', [sets.length > 0, sets.filter(x => !/^(Selects|Finals|Edits)$/.test(x))], [true, []]);
  const opened = await g.page.evaluate(async () => {   // pressed until Drive has been read, however busy this computer is
    const u = []; window.open = x => { u.push(decodeURIComponent(String(x))); return null; };
    for (let i = 0; i < 50 && !/5 Finals/.test(u[u.length - 1] || ''); i++) { const b = document.querySelector('[data-open-dir]'); if (b) b.click(); await new Promise(ok => setTimeout(ok, 300)); }
    return [!!document.querySelector('[data-open-dir]'), u[u.length - 1]];
  });
  check('photos: an agent\'s Open folder goes to the finished set, not to the folder with the raw photos in it', [opened[0], /5 Finals/.test(opened[1] || '')], [true, true]);
  await g.ctx.close();
  const held = await shown();
  await held.page.waitForSelector('#phGrid [data-ph]'); await held.page.waitForTimeout(500);
  check('files: the photo grid leaves a private name out and says so', [await held.page.$$eval('[data-ph*="Invoice"], [data-pkt*="Invoice"]', e => e.length), await text(held.page, '[data-ph-held]')], [0, '1 more here, not shown: its name looks private.']);
  check('photos: no private name in the pictures across the top or in the Marketing rows', await held.page.evaluate(() => /Invoice/.test((document.getElementById('across') || {}).outerHTML || '') || /Invoice/.test(document.getElementById('kitCard').querySelector('.kt-row').outerHTML)), false);
  await held.ctx.close();
  for (const role of ['ops', 'marketing', 'admin']) {
    const v = await shown({ members: [{ name: 'Pat Example', initials: 'PE', role, market: 'NYC' }] });
    for (const p of ['Photos', 'Photos/5 Finals', 'Brochure', 'Pitch', 'Photos/Deep', 'Photos/Deep/Deeper']) await press(v.page, p);
    await v.page.waitForTimeout(100);
    check('files: ' + role + ' sees the same files, and no private name', [(await names(v.page)).length, SECRET.test(await v.page.$eval('#folderCard', e => e.outerHTML)), v.errors], [14, false, []]);
    await v.ctx.close();
  }

  // a phone: nothing runs off the side, and what is pressed is big enough
  const z = await shown({ phone: true, drive: { files: true, web: true, odd: true } }), m = z.page;
  await press(m, 'Photos'); await press(m, 'Photos/5 Finals');
  check('files: a phone', [await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), await m.$$eval('#folderBody .ff-b > *, #folderBody .ff-more, #folderBody .ff-q', e => e.every(b => b.getBoundingClientRect().height >= 43.5)),
    await m.$$eval(F + ' .ff', e => e.filter(l => !/very long/.test(l.textContent)).every(l => l.getBoundingClientRect().height < 80))], [true, true, true]);
  check('files: on a phone each icon button says what it does and to which file, and each folder row is 44 px', [await m.$$eval(F + ' .ff-b > *', e => e.every(b => /^(Open|Copy link to) \S/.test(b.getAttribute('aria-label') || ''))), await m.$$eval('#folderBody summary', e => e.every(x => x.getBoundingClientRect().height >= 43.5))], [true, true]);
  await m.click(F + ' [data-ff-copy]'); await settle(m);
  check('files: on a phone the row\'s buttons are icons, and the one pressed still says Copied', [await m.$eval(F + ' .ff-b > a', a => Math.round(a.getBoundingClientRect().width)), await text(m, F + ' [data-ff-copy]'), await m.$eval(F + ' [data-ff-copy]', b => getComputedStyle(b).fontSize !== '0px'), await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth)], [44, 'Copied', true, true]);
  await z.ctx.close();
  // few files: no box
  const w = await open(browser, { path: LISTING, drive: { stagedOnly: true } });
  await w.page.waitForSelector('#folderBody .tree');
  check('files: a small folder has no find box', await w.page.$$eval('#folderBody .ff-q', e => e.length), 0);
  await w.ctx.close();
  }

  if (part(35)) {
    const now = Date.now(), DEV = '/workspace/job/?dev=619-example-ave', SWITCH = { kind: 'step-write', checked_at: iso(now), ok: true, detail: 'on:NYC,NJ,FL' };
    const R = o => { const X = rowsFor(), k = (gid, name, days, parentGid, completed) => ({ gid, name, dueOn: ymd(now + days * 864e5), completed: !!completed, section: '3. Construction', parentGid: parentGid || null });
      X.dev_projects[0].schedule = { tasks: [k('b1', 'Framing', 5), k('s1', 'Roofing', -5, 'b1'), k('s2', 'Stairs', 9, 'b1'), k('s3', 'Demolition', -30, 'b1', true), k('t1', 'Certificate of occupancy', 40)] };
      X.sync_state = o && o.off ? [] : [SWITCH]; X.sync_runs = [{ kind: 'asana', started_at: iso(now - 20 * 60000) }]; X.asana_writes = (o && o.rows) || []; return X; };
    const ROW = x => Object.assign({ id: 'old', property_id: null, dev_project_id: 'd1', task_gid: 's1', field: 'step', asana_field: 'Roofing', value: { done: true }, asked_by: 'Owner Sample', status: 'done', error: null, seen: { completedAt: iso(now - 6e4) }, asked_at: iso(now - 7e4), done_at: iso(now - 6e4) }, x);
    const circles = () => p.$$eval('#schedCard .st-tick', e => e.map(b => b.textContent)), lines = () => p.$$eval('#schedCard .st-line', e => e.map(x => x.textContent.trim()));
    const focused = () => p.evaluate(() => { const a = document.activeElement; return a.dataset.step || a.className || a.tagName; });
    const snap = async w => { if (process.env.SHOTS) await p.locator('#schedCard').screenshot({ path: process.env.SHOTS + '/step-' + w + '.png' }); };

    t = await open(browser, { path: DEV, rows: R() }); p = t.page;
    check('steps: an open step has its circle, a done one and a phase have none', [await circles(), t.errors], [['Mark done: Roofing', 'Mark done: Stairs', 'Mark done: Certificate of occupancy'], []]);
    await snap('circles');
    await p.click('[data-step="s1"]');
    check('steps: it asks first, and says who may hear of it', [await lines(), await p.evaluate(() => document.activeElement.getAttribute('role'))], [['Mark this done in Asana? Its person, anyone following it and anyone waiting on it may get a notice.Mark it doneCancel'], 'group']);
    await snap('asks');
    await p.click('[data-step-no]');
    check('steps: Cancel sends nothing and goes back to the circle', [await lines(), await focused(), t.writes.length], [[], 's1', 0]);
    await p.click('[data-step="s1"]'); await p.click('[data-step-yes]'); await p.waitForSelector('#schedCard .st-line[role="status"]');
    check('steps: one press, one ask, and it says where it is', [t.writes, await lines(), await p.$eval('[data-step="s1"]', b => b.disabled)], [['POST ask_step {"p_dev":"d1","p_gid":"s1"}'], ['Going to Asana'], true]);
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: { completedAt: iso(Date.now()) } });
    await p.waitForSelector('#schedCard .st-said');
    check('steps: done in Asana: the counts follow, and Undo is beside it', [await text(p, '#schedCard .st-said'), await circles(), await text(p, '#schedCard .card-n'), await text(p, '#ovCard h2')], ['Done in Asana: Roofing Undo: Roofing', ['Mark done: Stairs', 'Mark done: Certificate of occupancy'], '2 of 4 done', '2 of 4 steps done']);
    await snap('done');
    await p.click('.st-said [data-step-undo]'); await settle(p);
    check('steps: Undo asks for that tick, and says so above the shut band of finished steps', [t.writes[1], await text(p, '#schedCard .st-said')], ['POST undo_step {"p_write":"st1"}', 'RoofingTaking the tick off in Asana']);
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()) });
    await p.waitForFunction(() => /Open again/.test((document.querySelector('.st-said') || {}).textContent || ''));
    check('steps: undone: the step is open again', [await circles(), await text(p, '#schedCard .card-n'), t.errors], [['Mark done: Roofing', 'Mark done: Stairs', 'Mark done: Certificate of occupancy'], '1 of 4 done', []]);
    await t.ctx.close();

    { const Q = R(); Q.dev_projects[0].status = 'dormant'; const behind = Q.dev_projects[0].schedule.tasks.filter(x => x.dueOn && !x.completed && x.dueOn < ymd(NOW)).map(x => x.name); t = await open(browser, { path: DEV, rows: Q });
      check('a paused development: a step whose day has gone isn\'t under Next', [behind.length > 0, await t.page.$$eval('#ovCard .ln b', (e, b) => e.filter(x => b.indexOf(x.textContent) !== -1).length, behind)], [true, 0]);
      check('a paused development: nothing on its page is called late', [await t.page.$eval('#ovCard', e => /late/i.test(e.textContent)), await t.page.$$eval('#schedCard .g-tog .late, #schedCard .g-row.s-late', e => e.length), t.errors], [false, 0, []]);
      check('a paused development says so beside its name', await t.page.$$eval('.pill', e => e.filter(x => x.textContent === 'Paused').length), 1);
      await t.page.click('[data-view="list"]');
      check('...nor in its list', await t.page.$$eval('#schedCard .chip.s-late', e => e.length), 0); await t.ctx.close(); }
    for (const members of [null, [{ name: 'Katie Cook', initials: 'KC', role: 'team' }]]) { const Q = R(); Q.dev_projects[0].schedule.tasks.forEach(x => { x.section = 'Build Phase'; }); t = await open(browser, Object.assign({ path: DEV, rows: Q }, members ? { members } : {})); const s = await t.page.$eval('#schedCard', e => e.textContent);
      check('steps all under a name nobody knows, ' + (members ? 'an agent: none shown, and never "no steps yet"' : 'the owner: all there'), [/No steps to show/.test(s), /no steps yet/i.test(s), /Roofing/.test(s), t.errors], members ? [true, false, false, []] : [false, false, true, []]); await t.ctx.close(); }
    t = await open(browser, { path: DEV, rows: R(), stepFail: 'too many' }); p = t.page;
    await p.click('[data-view="list"]');
    check('steps, as a list: the same circles', await circles(), ['Mark done: Roofing', 'Mark done: Stairs', 'Mark done: Certificate of occupancy']);
    await snap('list');
    await p.click('[data-step="s2"]'); await p.click('[data-step-yes]'); await p.waitForSelector('.st-bad');
    check('steps, as a list: why it failed is under its own step', await p.$eval('.st-bad', e => e.closest('tr').previousElementSibling.querySelector('.st-tick').dataset.step), 's2');
    await p.click('[data-view="gantt"]');
    check('steps: a refusal is one plain sentence, with the step still open', [await text(p, '.st-bad'), await circles().then(c => c.length)], ['That is a lot of steps in an hour. Try again later, or tick it in Asana.', 3]);
    await t.ctx.close();
    t = await open(browser, { path: DEV, rows: R({ rows: [ROW({ id: 'f', status: 'failed', value: { done: false }, seen: null, error: 'someone has changed it in Asana since. Change it there' }), ROW({ asked_at: iso(now - 9e4), done_at: iso(now - 8e4) })] }) }); p = t.page;
    check('steps: an Undo that failed opens the finished steps, so that it is seen', await p.$eval('[data-phase="__finished"]', b => b.getAttribute('aria-expanded')), 'true');
    check('steps: an Undo that failed says why, under Finished steps', (await lines()).slice(-1), ['Asana could not be updated: someone has changed it in Asana since. Change it there.']);
    await t.ctx.close();

    for (const [name, o] of [['switched off', { rows: R({ off: true }) }], ['an agent', { rows: R(), members: [{ user_id: 'u1', email: 'x@example.com', name: 'Avery Agent', role: 'team', market: 'NJ', markets: ['NJ'], agent_id: null, active: true }] }], ['marketing', { rows: R(), members: [{ user_id: 'u1', email: 'x@example.com', name: 'Morgan Marketing', role: 'marketing', market: null, markets: null, agent_id: null, active: true }] }]]) {
      t = await open(browser, Object.assign({ path: DEV }, o)); p = t.page;
      check('steps: no circle: ' + name, [!!(await p.$('#schedCard .g-row, #schedCard .g-tog')), await circles(), t.errors], [true, [], []]); await t.ctx.close();
    }

    // a phone, a finger's width
    t = await open(browser, { path: DEV, rows: R() }); p = t.page; await p.setViewportSize({ width: 375, height: 812 }); await settle(p);
    const shut = await p.$('#schedCard.cz-shut .cz-btn'); if (shut) await shut.click();
    for (const b of await p.$$('#schedCard .g-tog[aria-expanded="false"]:not([data-phase="__finished"])')) await b.click();
    await p.click('[data-step="s1"]');
    check('steps on a phone: the circle and both buttons are 44 px, and nothing runs sideways', await p.evaluate(() => [[...document.querySelectorAll('#schedCard .st-tick, #schedCard .st-line button')].filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || (b.className === 'st-tick' && r.width < 43.5); }).length, document.documentElement.scrollWidth <= innerWidth + 1]), [0, true]);
    await snap('phone');
    await t.ctx.close();

    // a listing's Folder card
    const L = rowsFor(); L.sync_state = [SWITCH]; L.asana_writes = [ROW({ property_id: 'p1', dev_project_id: null, task_gid: 'f1', asana_field: 'Create New Folder in Teams Files' })];
    t = await open(browser, { path: LISTING, rows: L }); p = t.page;
    check('steps: the Folder card says what was ticked, and names the folder in words', [await text(p, '#folderStep'), /^[A-Z]:|\\/.test(await text(p, '#folderCard [data-folder-name]')), t.errors], ['Ticked in Asana: Create New Folder in Teams FilesUndo: Create New Folder in Teams Files', false, []]);
    if (process.env.SHOTS) await p.locator('#folderCard').screenshot({ path: process.env.SHOTS + '/step-folder.png' });
    await p.click('#folderStep [data-step-undo]'); await settle(p);
    check('steps: and its Undo works', [t.writes.filter(w => /undo_step/.test(w)), await text(p, '#folderStep')], [['POST undo_step {"p_write":"old"}'], 'Taking the tick off in Asana']);
    await t.ctx.close();

    // a listing's own checklist (0099)
    const STEPS = () => [{ block: 'prep', steps: [{ gid: 'c1', name: 'Create Show Sheet', done: true, doneOn: '2026-12-02', who: null }, { gid: 'c2', name: 'Order Photos', done: false, doneOn: null, who: null }, { gid: 'c3', name: '123 Example St - Pics/Video/FP', done: false, doneOn: null, who: null, fixed: 'elsewhere' },
      { gid: 'c4', name: 'Activate Listing', done: false, doneOn: null, who: null, under: 4 }, { gid: 'c7', name: 'Brand Floor Plan', done: false, doneOn: null, who: null }] }, { block: 'contract', steps: [{ gid: 'c5', name: 'Update ReSource & SE', done: false, doneOn: null, who: null }] }, { block: 'post-closing', steps: [{ gid: 'c6', name: 'Update ReSource & SE', done: false, doneOn: null, who: null }] }];
    const CK = o => { const X = rowsFor(), r = X.properties[0]; r.asana = Object.assign({}, r.asana, { gid: r.asana_gid, checklist: STEPS() }); X.sync_state = o && o.off ? [] : [Object.assign({}, SWITCH, o && o.quiet ? { checked_at: iso(now - 20 * 60000) } : {})]; X.asana_writes = []; return X; };
    const own = () => p.$$eval('#stepsHost .st-tick', e => e.map(b => b.textContent)), show = async () => { const b = await p.$('#asanaCard .cz-btn[aria-expanded="false"]'); if (b) await b.click(); };
    const ALL = ['Mark done: Order Photos', 'Mark done: Activate Listing', 'Mark done: Brand Floor Plan', 'Mark done: Update ReSource & SE, Contract', 'Mark done: Update ReSource & SE, Post-closing'];
    const pic = async w => { if (process.env.SHOTS) await p.locator('#asanaCard').screenshot({ path: process.env.SHOTS + '/list-' + w + '.png' }); };
    t = await open(browser, { path: LISTING, rows: CK() }); p = t.page; await show();
    check('listing steps: a circle on each open one, and a step in another project is ticked in Asana', [await own(), await p.$$eval('#stepsHost a', e => e.map(a => a.textContent + ' ' + a.target)), t.errors], [ALL, ['Tick this one in Asana: 123 Example St - Pics/Video/FP _blank'], []]);
    await pic('1280'); await p.click('#stepsHost [data-step="c4"]'); await pic('asks-1280');
    check('listing steps: it asks under its own step, with the focus on the question', [await text(p, '#stepsHost [data-li="c4"] .st-line'), await p.evaluate(() => document.activeElement.getAttribute('role'))], ['Mark this done in Asana? Any smaller step under it that isn\'t done stays open. Its person, anyone following it and anyone waiting on it may get a notice.Mark it doneCancel', 'group']);
    await p.click('#stepsHost [data-step-no]'); check('listing steps: Cancel sends nothing and goes back to the circle', [await focused(), t.writes.length], ['c4', 0]);
    await p.focus('#stepsHost [data-step="c7"]'); await p.keyboard.press('Enter'); await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await p.waitForSelector('#stepsHost .st-line[role="status"]');
    check('listing steps: by keyboard: one press, one ask, and the focus is on what it says', [t.writes, await p.evaluate(() => document.activeElement.textContent)], [['POST ask_listing_step {"p_listing":"p1","p_gid":"c7"}'], 'Going to Asana']);
    await p.fill('#noteText', 'half a note').catch(() => null); const kitWas = await text(p, '#kitCount'), noteWas = await p.$eval('#noteText', e => e.value).catch(() => null);
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: { completedAt: iso(Date.now()) } });
    await p.waitForSelector('#stepsHost [data-step-undo]');
    check('listing steps: done: the count, the line under it and the Marketing checklist follow, the card stays open and what was being typed stays', [await text(p, '#stepsCount'), (await text(p, '#stepsHost [data-li="c7"] .st-line')).replace(/Undo.*/, ''), (await text(p, '#kitCount')) !== kitWas, await p.isVisible('#stepsHost'), await p.$eval('#noteText', e => e.value).catch(() => null) === noteWas, /Price|Brand/.test(await text(p, '#folderStep'))],
      ['2 of 7 done', 'Marked done here by Owner Sample', true, true, true, false]);
    await pic('done-1280'); await p.click('#stepsHost [data-step-undo]'); await settle(p);
    check('listing steps: Undo asks for that tick, said under the step', [t.writes[1], /Taking the tick off in Asana/.test(await text(p, '#stepsHost [data-li="c7"]'))], ['POST undo_step {"p_write":"st1"}', true]);
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: null }); await p.waitForFunction(() => document.querySelectorAll('#stepsHost .st-tick').length === 5);
    check('listing steps: undone: open again, and counted so', [await own(), await text(p, '#stepsCount'), await text(p, '#kitCount'), t.errors], [ALL, '1 of 7 done', kitWas, []]); await t.ctx.close();

    t = await open(browser, { path: LISTING, rows: CK(), stepFail: 'not this step' }); p = t.page; await show(); await p.click('#stepsHost [data-step="c2"]'); await p.click('#stepsHost [data-step-yes]'); await p.waitForSelector('#stepsHost .st-bad');
    check('listing steps: a refusal is one plain sentence under the step', [await text(p, '#stepsHost [data-li="c2"] .st-bad'), (await own()).length], ['This step can\'t be marked done here. Change it in Asana.', 5]); await t.ctx.close();
    const M = (role, markets) => [{ user_id: 'u1', email: 'x@example.com', name: 'Sample Person', role, market: (markets || [])[0] || null, markets: markets || null, agent_id: null, active: true }];
    for (const [name, o, want] of [['switched off', { rows: CK({ off: true }) }, [0, 1, 7]], ['marketing', { rows: CK(), members: M('marketing') }, [0, 0, 7]], ['another market\'s ops', { rows: CK(), members: M('ops', ['FL']) }, [0, 0, 0]], ['this market\'s ops', { rows: CK(), members: M('ops', ['NYC', 'NJ']) }, [5, 1, 7]]]) {
      t = await open(browser, Object.assign({ path: LISTING }, o)); p = t.page; check('listing steps: ' + name, [(await own()).length, await p.$$eval('#stepsHost a', e => e.length), await p.$$eval('#stepsHost li', e => e.length), t.errors], want.concat([[]])); await t.ctx.close(); }
    t = await open(browser, { path: LISTING, rows: CK(), members: M('team', ['NYC', 'NJ']) }); check('listing steps: an agent has no checklist card', await t.page.$$eval('#stepsHost', e => e.length), 0); await t.ctx.close();
    // with Drive read here: after a tick the Marketing card's buttons still go to the files it shows, not last night's
    t = await open(browser, { path: LISTING, rows: CK(), drive: {} }); p = t.page; await p.waitForSelector('#folderBody .tree'); await p.waitForSelector('#kitCard [data-reading]', { state: 'detached' }); await show();
    const asks = []; await p.route('http://localhost:47610/drive-link', r => { asks.push(JSON.parse(r.request().postData()).file); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"url":"https://drive.google.com/file/d/SS1live/view"}' }); });
    const kit = () => p.$$eval('#kitCard [data-kit]', e => e.map(k => k.dataset.kit + ': ' + [...k.querySelectorAll('[data-step]')].map(s => s.textContent).join('; ')).concat(document.getElementById('kitCount').textContent)), before = await kit(); await p.click('#stepsHost [data-step="c7"]'); await p.click('#stepsHost [data-step-yes]'); await p.waitForSelector('#stepsHost .st-line[role="status"]');
    Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: { completedAt: iso(Date.now()) } }); await p.waitForSelector('#stepsHost [data-step-undo]');
    const after = await kit(); await p.evaluate(() => { const b = document.querySelector('#kitCard [data-kit="showsheet"] .kt-row[aria-expanded="false"]'); if (b) b.click(); }); await p.click('#kitCard [data-kit="showsheet"] [data-copy]'); await p.waitForFunction(() => /Copied/.test(document.getElementById('kitMsg').textContent));
    check('listing steps: after a tick, Copy Drive link still copies the file Drive has now', [asks, await p.evaluate(() => navigator.clipboard.readText()), t.errors], [['Marketing/Showsheet/Showsheet - 100 Example St 4A - 2026-10-12.pdf'], 'https://drive.google.com/file/d/SS1live/view', []]);
    await p.click('#stepsHost [data-step-undo]'); await p.waitForFunction(() => /Taking the tick off/.test(document.getElementById('stepsHost').textContent)); Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: null }); await p.waitForSelector('#stepsHost [data-step="c7"]');
    const undone = await kit(); t.T.asana_writes.length = 0; t.T.properties[0].asana.checklist.forEach(b => b.steps.forEach(s => { if (s.gid === 'c7') Object.assign(s, { done: true, doneOn: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }); }));
    await p.reload(); await p.waitForSelector('#folderBody .tree'); await p.waitForSelector('#kitCard [data-reading]', { state: 'detached' });
    check('listing steps: after a tick the Marketing card says what a fresh load says, and after Undo what it said before', [after, undone, before.join() !== after.join()], [await kit(), before, true]); await t.ctx.close();
    // a piece that isn't there, for an ops manager (the owner's row opens anyway, to make one): its grey row opens once its step is ticked, as on a fresh page, and is shut again after Undo
    { const X = CK(), bare = X.properties[0]; bare.scan = Object.assign({}, bare.scan, { pieces: Object.assign({}, (bare.scan || {}).pieces, { floorplan: [] }) }); bare.photo_hero = null; X.floorplans = [];
      t = await open(browser, { path: LISTING, rows: X, members: M('ops', ['NYC', 'NJ']) }); p = t.page; await show();
      const all = () => p.$$eval('#kitCard [data-kit]', e => e.map(k => [k.dataset.kit, k.className, k.querySelector('.kt-row').tagName, k.querySelector('.kt-row').className, k.querySelector('.kt-in').id, k.querySelector('.kt-in').hidden, k.querySelector('.kt-in').textContent])), of = (r, k) => (r.filter(x => x[0] === k)[0] || []).slice(1, 3), was = await all();
      await p.click('#stepsHost [data-step="c7"]'); await p.click('#stepsHost [data-step-yes]'); await p.waitForSelector('#stepsHost .st-line[role="status"]');
      Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: { completedAt: iso(Date.now()) } }); await p.waitForSelector('#stepsHost [data-step-undo]'); const ticked = await all();
      const opens = []; for (let i = 0; i < 3; i++) { opens.push(await p.isVisible('#kitCard [data-kit="floorplan"] .kt-in')); if (i < 2) await p.click('#kitCard [data-kit="floorplan"] .kt-row'); }
      await p.click('#stepsHost [data-step-undo]'); await p.waitForFunction(() => /Taking the tick off/.test(document.getElementById('stepsHost').textContent)); Object.assign(t.T.asana_writes[0], { status: 'done', done_at: iso(Date.now()), seen: null }); await p.waitForSelector('#stepsHost [data-step="c7"]'); const back = await all();
      t.T.asana_writes.length = 0; t.T.properties[0].asana.checklist.forEach(b => b.steps.forEach(s => { if (s.gid === 'c7') Object.assign(s, { done: true, doneOn: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }); })); await p.reload(); await p.waitForSelector('#kitCard [data-kit="floorplan"]');
      check('listing steps: a piece that isn\'t there: after the tick its row is a fresh page\'s, mark and all, and it opens', [ticked, opens, of(was, 'floorplan'), of(ticked, 'floorplan')], [await all(), [true, false, true], ['kt', 'DIV'], ['kt stale', 'BUTTON']]);
      check('...and after Undo it is what it was', [back, t.errors], [was, []]); await t.ctx.close(); }
    t = await open(browser, { path: LISTING, rows: CK({ quiet: true }) }); p = t.page; await show();
    check('listing steps: the app quiet: every circle shut, and why, once', [await p.$$eval('#stepsHost .st-tick:disabled', e => e.length), (await text(p, '#stepAway')).slice(0, 60)], [5, 'Matt\'s computer hasn\'t checked in, so which steps are done c']); await pic('quiet-1280'); await t.ctx.close();

    t = await open(browser, { path: LISTING, rows: CK(), phone: true }); p = t.page; await show(); await p.click('#stepsHost [data-step="c4"]');
    check('listing steps on a phone: the circles and both buttons are 44 px, and nothing runs sideways', await p.evaluate(() => [[...document.querySelectorAll('#stepsHost .st-tick, #stepsHost .st-line button')].filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || (b.className === 'st-tick' && r.width < 43.5); }).length, document.documentElement.scrollWidth <= innerWidth + 1]), [0, true]);
    await pic('asks-390'); await t.ctx.close();
  }

  /* ---------- 0075: a listing moved forward from its page, with the day it happened (stage-ask.js) ---------- */
  if (part(36)) {
    const FX = require('../assets/js/asana-fix.js'), DAY = 864e5, day = n => FX.nyDay(Date.now() - n * DAY), TODAY = day(0), PERMA = 'https://app.asana.com/0/1/1201', N = '100 Example St 4A';
    const S = (kind, detail, over) => Object.assign({ kind, checked_at: iso(Date.now()), ok: true, detail }, over || {}), KIND = { NYC: 'stage-write', NJ: 'stage-write-nj', FL: 'stage-write-fl' };
    const SEC = { Prep: '🛠️ In Prep to List', Live: '🟢 Active', 'Accepted offer': '✍️ Accepted Offer/Attorney Review', 'In contract': '🤝 In Contract', Sold: '🎉 Post-Closing', Rented: '🎉 Post-Closing' };
    const NAMES = require('../assets/js/stage-moves.js').MOVE_DATES;
    // o: { stage, market, rent, dates { listedOn … }, asana, prop, sw, writes, also }
    const book = o => {
      const R = rowsFor(), r = R.properties[0], market = o.market || 'NYC', fields = { 'Sale/Rent': o.rent ? 'For Rent' : 'For Sale' };
      Object.keys(NAMES).forEach(k => { if (k !== 'acceptedOfferOn' || market === 'NYC') fields[NAMES[k]] = (o.dates || {})[k] || null; });
      Object.assign(r, { market, stage: o.stage, kind: o.rent ? 'rental' : 'sale' }, o.prop || {});
      r.asana = Object.assign({}, r.asana, { projectGid: 'PX', permalink: PERMA, section: SEC[o.stage], checklist: [], fields: Object.assign(fields, o.fields || {}) }, o.asana || {});
      R.sync_state = o.sw || [S(KIND[market], 'on+back'), S('stage-forward', 'on:NYC,NJ,FL')];
      R.asana_writes = o.writes || [];
      if (o.also) R.de_listings = (R.de_listings || []).concat({ id: 'r9', property_id: 'p1', kind: 'rental', feed: 'featured', ignored: false, last_seen: iso(Date.now()), raw: { status: 'Active', price: 1 } });
      return R;
    };
    const OWNER = { name: 'Owner Sample', initials: 'OS', role: 'owner' }, OPS = m => ({ name: 'Ops Sample', initials: 'OP', role: 'ops', market: m, markets: [m] });
    const go = (o, extra) => open(browser, Object.assign({ path: LISTING, rows: book(o), members: [o.who || OWNER] }, extra || {}));
    const n = (pg, sel) => pg.$$eval(sel, e => e.length), shown = (pg, sel) => pg.$eval(sel, e => e.getClientRects().length > 0).catch(() => null), focusId = pg => pg.evaluate(() => (document.activeElement || {}).id || null);
    const rows = pg => pg.$$eval('#stageAskMenu [data-stage-move]', b => b.map(x => [x.dataset.stageMove, (x.querySelector('span') || x).firstChild.textContent, !!x.querySelector('small')]));
    const pick = async (pg, move) => { await pg.click('#stageAskBtn'); await pg.click('[data-stage-move="' + move + '"]'); };
    const look = async o => { const x = await go(o), p = x.page, r = [await text(p, '#stageAskBtn'), await shown(p, '#moveOn')]; if (await n(p, '#stageAskBtn:not([disabled])')) { await p.click('#stageAskBtn'); r.push(await text(p, '#stageSheetH'), (await rows(p)).map(q => q[0])); } if (x.errors.length) r.push(x.errors); await x.ctx.close(); return r; };
    const say = async (o, move) => { const x = await go(o); await pick(x.page, move); const r = [await text(x.page, '#stageConfirmText'), await x.page.$eval('#stageDay', e => e.value).catch(() => null), await text(x.page, '#stageDayHint')]; if (x.errors.length) r.push(x.errors); await x.ctx.close(); return r; };
    const wr = (value, status, over) => Object.assign({ id: 'w1', property_id: 'p1', field: 'stage', asana_field: 'Listing Status', value, asked_by: 'Avery Sample', status, error: null, seen: null, stage_on: day(3), stage_from: null, asked_at: iso(Date.now() - 2 * 60e3), done_at: null }, over || {});
    const H = 'What happened with ' + N + '?', OFF3 = ['lost', 'withdrawn', 'paused'];

    /* --- what is offered --- */
    check('forward: each stage\'s control: its words, the link to Asana hidden, the sheet\'s heading, the forward move first', [await look({ stage: 'Prep' }), await look({ stage: 'Live' }), await look({ stage: 'Accepted offer' }), await look({ stage: 'In contract' })],
      [['Change the stage', false, H, ['go-active'].concat(OFF3)], ['Change the stage', false, H, ['offer-in'].concat(OFF3)], ['Change the stage', false, H, ['signed', 'deal-fell-through']], ['Change the stage', false, H, ['closed-done', 'closed-open', 'deal-fell-through']]]);
    { const x = await go({ stage: 'In contract', rent: true }); await x.page.click('#stageAskBtn'); check('forward: a rental\'s own words, each row with a small line', await rows(x.page), [['closed-done', 'It\'s rented, all done', true], ['closed-open', 'It\'s rented, not all done', true], ['deal-fell-through', 'Application fell through', true]]); await x.ctx.close(); }
    check('forward: New Jersey and Florida have the same, for their own ops manager; another market\'s has no control', [(await look({ stage: 'Live', market: 'NJ', who: OPS('NJ') }))[0], (await look({ stage: 'In contract', market: 'FL', who: OPS('FL') }))[0], (await look({ stage: 'Live', who: OPS('NJ') }))[0], (await look({ stage: 'Live', who: { name: 'Agent Sample', initials: 'AG', role: 'team' } }))[0]], ['Change the stage', 'Change the stage', null, null]);
    for (const [name, sw] of [['missing', [S('stage-write', 'on+back')]], ['old', [S('stage-write', 'on+back'), S('stage-forward', 'on:NYC', { checked_at: iso(Date.now() - 16 * 60e3) })]], ['naming other markets', [S('stage-write', 'on+back'), S('stage-forward', 'on:NJ')]], ['there, with the market only on', [S('stage-write', 'on'), S('stage-forward', 'on:NYC')]]])
      check('forward: its own switch row ' + name + ': the control is as it was, with the link to Asana', (await look({ stage: 'Live', sw })).slice(0, 2), ['Take it off the market', true]);
    check('forward: a date Asana has no field for: that move is not offered', (await look({ stage: 'In contract', asana: { fields: {} } })).slice(0, 2), ['Did the deal fall through?', true]);
    { const x = await go({ stage: 'Sold' }), y = await go({ stage: 'Rented', rent: true }), z = await go({ stage: 'Sold', asana: { section: '✅ Complete' } });
      const r = [await text(x.page, '#stageAskBtn'), await text(y.page, '#stageAskBtn'), await n(z.page, '#stageAskBtn'), await n(z.page, '#stageLineHost p')];
      await x.page.click('#stageAskBtn'); r.push(await text(x.page, '#stageConfirmText'), await n(x.page, '#stageDay')); await x.page.click('#stageYes'); await x.page.waitForSelector('#stageLine'); r.push(x.asks);
      check('forward: Post-Closing asks if everything is done, with no date; a listing in Complete shows nothing', r, ['Is everything done?', 'Is everything done?', 0, 0, 'Everything is done for ' + N + '. It goes to Complete in Asana. It can\'t be undone from here, only in Asana.', 0, [{ p_id: 'p1', p_move: 'finished', p_on: null, p_from: null }]]);
      for (const c of [x, y, z]) await c.ctx.close(); }

    /* --- what it says Asana does --- */
    const adds = async (o, move) => { const s = (await say(o, move))[0], i = s.indexOf('Asana adds'), j = s.indexOf('Asana may'); return i !== -1 ? s.slice(i) : j !== -1 ? s.slice(j) : ''; };
    check('forward: New York: what Asana adds, for each', [await adds({ stage: 'Prep' }, 'go-active'), await adds({ stage: 'Live' }, 'offer-in'), await adds({ stage: 'Accepted offer' }, 'signed'), await adds({ stage: 'Accepted offer', rent: true }, 'signed'), await adds({ stage: 'In contract' }, 'closed-open'), await adds({ stage: 'In contract' }, 'closed-done')],
      ['Asana adds its Just Listed step and may email people.', 'Asana adds 4 steps for Ayuen and may email him.', 'Asana adds 14 steps and may email the people on them.', '', 'Asana adds 10 steps and may email the people on them. It can\'t be undone from here, only in Asana.', '']);
    check('forward: going active says it only when the date changes, never for a New York New Development; New Jersey and Florida say their own', [await adds({ stage: 'Prep', dates: { listedOn: TODAY } }, 'go-active'), await adds({ stage: 'Prep', fields: { 'ℹ️ Property Type': '🏗️ New Development' } }, 'go-active'), await adds({ stage: 'Prep', market: 'NJ' }, 'go-active'), await adds({ stage: 'Prep', market: 'FL' }, 'go-active'), await adds({ stage: 'Accepted offer', market: 'NJ' }, 'signed')],
      ['', '', 'Asana adds its Just Listed steps and may email people.', 'Asana may add steps and email people.', '']);

    /* --- the day --- */
    check('forward: the box holds today; a date Asana has is beside it, not in it', [(await say({ stage: 'Live' }, 'offer-in')).slice(1), (await say({ stage: 'Live', dates: { acceptedOfferOn: day(400) } }, 'offer-in')).slice(1), (await say({ stage: 'Prep', dates: { listedOn: day(-9) } }, 'go-active')).slice(1)],
      [[TODAY, ''], [TODAY, 'Asana has ' + FX.words(day(400)) + '. Use it'], [TODAY, 'Asana has ' + FX.words(day(-9)) + '. It will be changed to the day you pick.']]);
    check('forward: a closing holds Asana\'s own date when it is past and not before the contract', [(await say({ stage: 'In contract', dates: { contractOn: day(60), closedOn: day(2) } }, 'closed-done'))[1], (await say({ stage: 'In contract', dates: { contractOn: day(60), closedOn: day(300) } }, 'closed-done'))[1], (await say({ stage: 'In contract', dates: { closedOn: day(2) } }, 'closed-done'))[1]], [day(2), TODAY, TODAY]);
    check('forward: New Jersey has no date for an offer, so none is asked', (await say({ stage: 'Live', market: 'NJ' }, 'offer-in')).slice(1), [null, null]);
    { const x = await go({ stage: 'Live', dates: { acceptedOfferOn: day(400) } }), p = x.page; await pick(p, 'offer-in');
      const first = await focusId(p); await p.fill('#stageDay', ''); await p.click('#stageYes'); const blank = [await text(p, '#stageDayMsg'), await focusId(p), x.asks.length];
      await p.fill('#stageDay', day(-1)); await p.click('#stageYes'); const ahead = [await text(p, '#stageDayMsg'), x.asks.length];
      const hints = []; for (const v of [day(400), day(2)]) { await p.fill('#stageDay', v); hints.push(await text(p, '#stageDayHint')); }
      check('forward: what Asana has goes as its day is typed and comes back with another', hints, ['', 'Asana has ' + FX.words(day(400)) + '. Use it']);
      await p.click('#stageDayUse'); const used = await p.$eval('#stageDay', e => e.value); await p.fill('#stageDay', day(5)); await p.focus('#stageDay'); await p.keyboard.press('ArrowDown'); const kept = await focusId(p); await p.fill('#stageDay', day(5));
      await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('forward: a blank or a coming day is refused in place, Use it fills it, the arrows stay in the box, and Yes sends the day with the one the person saw', [first, blank, ahead, used, kept, x.asks, x.errors], ['stageConfirmText', ['Pick the day it happened.', 'stageDay', 0], ['That day hasn\'t come yet. Change the stage once it has happened.', 0], day(400), 'stageDay', [{ p_id: 'p1', p_move: 'offer-in', p_on: day(5), p_from: day(400) }], []]);
      check('forward: while it is on its way there is no control and no link to Asana', [await n(p, '#stageAskBtn'), await shown(p, '#moveOn'), /^Avery said an offer was accepted at .* Asana is updating\.$/.test(await text(p, '#stageLine')), await focusId(p)], [0, false, true, 'stageLine']); await x.ctx.close(); }

    for (const [stage, move, key, waits] of [['Prep', 'go-active', 'listedOn', true], ['Prep', 'go-active', 'listedOn'], ['Live', 'offer-in', 'acceptedOfferOn'], ['Accepted offer', 'signed', 'contractOn'], ['In contract', 'closed-open', 'closedOn']]) {
      const x = await go({ stage, dates: { [key]: day(9) }, writes: [{ id: 'f1', property_id: 'p1', field: 'fix', asana_field: 'fix', value: { [key]: { from: day(9), to: day(6) } }, asked_by: 'Owner Sample', status: waits ? 'waiting' : 'done', error: null, seen: null, asked_at: iso(Date.now() - 90e3), done_at: waits ? null : iso(Date.now() - 60e3) }] }), p = x.page;
      await pick(p, move); await p.fill('#stageDay', day(2)); const hint = await text(p, '#stageDayHint'); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('forward: ' + move + ' right after our own change of its date' + (waits ? ', still on its way: compares with what Asana holds' : ' compares with the new date, not the one before'), [hint.includes(FX.words(day(waits ? 9 : 6))), x.asks.map(a => [a.p_move, a.p_on, a.p_from]), x.errors], [true, [[move, day(2), day(waits ? 9 : 6)]], []]); await x.ctx.close(); }

    { const x = await go({ stage: 'Live' }), p = x.page; await pick(p, 'offer-in'); const yes = await text(p, '#stageYes');
      await p.fill('#stageDay', day(364)); await p.dblclick('#stageYes'); const asked = [await text(p, '#stageDayMsg'), await text(p, '#stageYes'), x.asks.length];
      await p.fill('#stageDay', day(3)); const back = [await text(p, '#stageDayMsg'), await text(p, '#stageYes')];
      await p.fill('#stageDay', day(364)); await p.click('#stageYes'); await p.waitForTimeout(700); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('forward: a year that may be a slip is asked about once, a double press is not a yes, and Yes sends it', [/^Is the year right\? /.test(asked[0]) && asked[0].endsWith(': ' + FX.words(day(364)) + '.'), asked.slice(1), back, x.asks.map(a => a.p_on), x.errors], [true, ['Yes, that\'s the day', 0], ['', yes], [day(364)], []]); await x.ctx.close(); }

    /* --- after it is sent --- */
    const line = async (o, w) => { const x = await go(Object.assign({ writes: [w] }, o)), r = [await text(x.page, '#stageLine'), await n(x.page, '#stageRetry'), await n(x.page, '#stageAskBtn')]; if (x.errors.length) r.push(x.errors); await x.ctx.close(); return r; };
    check('forward: only the date landed: it says so, never "Nothing changed", and can be tried again', await line({ stage: 'Live' }, wr('offer-in', 'failed', { error: 'the date was saved, but the listing was not moved' })), ['The date was saved in Asana, but the listing was not moved. Try again', 1, 1]);
    check('forward: the date landed and the move has no answer: both are said', await line({ stage: 'Live', dates: { acceptedOfferOn: day(3) } }, wr('offer-in', 'failed', { error: 'the date was saved, then Asana did not answer. Check Asana' })), ['The date was saved in Asana, but the move may or may not have happened. Check Asana before trying again. Try again', 1, 1]);
    check('forward: the date has no answer: nothing says it failed, or that it was saved', await line({ stage: 'Live', dates: { acceptedOfferOn: day(3) } }, wr('offer-in', 'failed', { error: 'Asana did not answer when the date was sent. Check Asana' })), ['We can\'t tell if Asana took the date, so the listing was not moved from here. Check Asana before trying again. Try again', 1, 1]);
    check('forward: the date has changed again since, so Try again could only be refused: not offered', await line({ stage: 'Live', dates: { acceptedOfferOn: day(9) } }, wr('offer-in', 'failed', { error: 'Asana is busy. Try again in a few minutes' })), ['Asana could not be updated: Asana is busy. Try again in a few minutes. Nothing changed.', 0, 1]);
    const OFFER = FX.label('acceptedOfferOn', 'sale').toLowerCase() + ' date';
    check('forward: a newer date in Asana is named, with no Try again', [await line({ stage: 'Live', dates: { acceptedOfferOn: day(8) } }, wr('offer-in', 'failed', { error: 'Asana has a different date for this now', seen: { acceptedOfferOn: day(8) } })), (await line({ stage: 'Live' }, wr('offer-in', 'failed', { error: 'Asana has a different date for this now', seen: { acceptedOfferOn: null } })))[0]],
      [['Asana\'s ' + OFFER + ' is ' + FX.words(day(8)) + ', not what the page showed. Nothing changed.', 0, 1], 'Asana\'s ' + OFFER + ' is blank, not what the page showed. Nothing changed.']);
    check('forward: done, and not here yet: when it moved; once the stage has caught up, sale or rental, no line', [/^Moved in Asana at/.test((await line({ stage: 'In contract' }, wr('closed-done', 'done', { done_at: iso(Date.now() - 60e3) })))[0]), (await line({ stage: 'Sold', asana: { section: '✅ Complete' } }, wr('closed-done', 'done', { done_at: iso(Date.now() - 60e3) })))[0], (await line({ stage: 'Rented', rent: true, asana: { section: '✅ Complete' } }, wr('closed-done', 'done', { done_at: iso(Date.now() - 60e3) })))[0], (await line({ stage: 'Sold', asana: { section: '✅ Complete' } }, wr('finished', 'done', { done_at: iso(Date.now() - 60e3) })))[0], /^Moved in Asana at/.test((await line({ stage: 'Sold' }, wr('finished', 'done', { done_at: iso(Date.now() - 60e3) })))[0])], [true, null, null, null, true]);
    { const x = await go({ stage: 'Live', writes: [wr('offer-in', 'failed', { error: 'the date was saved, but the listing was not moved', stage_on: day(3), stage_from: day(400) })], dates: { acceptedOfferOn: day(3) } }); await x.page.click('#stageRetry'); await settle(x.page);
      check('forward: Try again sends the same day and the same day seen, whatever today is', x.asks, [{ p_id: 'p1', p_move: 'offer-in', p_on: day(3), p_from: day(400) }]); await x.ctx.close(); }
    { const x = await go({ stage: 'Live' }, { askFail: 'changed' }); await pick(x.page, 'offer-in'); await x.page.click('#stageYes'); await settle(x.page);
      check('forward: refused as changed: it says to reload and look again', await text(x.page, '#stageMsg'), 'Asana has changed since this page loaded. Reload the page and look again.'); await x.ctx.close(); }

    /* --- for sale and for rent, View as, and the phone --- */
    { const f = { 'Sale/Rent': 'For Sale or Rent' }, x = await go({ stage: 'Live', fields: f }), y = await go({ stage: 'Live', fields: f, rent: true }); await pick(x.page, 'offer-in'); await pick(y.page, 'offer-in');
      check('forward: the same when only Asana says it is for sale and for rent; not on a listing already kept as the rental', [await n(x.page, '#stageBoth'), await n(y.page, '#stageBoth')], [1, 0]); await x.ctx.close(); await y.ctx.close(); }
    { const x = await go({ stage: 'In contract', dates: { contractOn: day(20) } }), p = x.page; await pick(p, 'closed-done'); await p.fill('#stageDay', day(21)); await p.click('#stageYes');
      const early = [await text(p, '#stageDayMsg'), x.asks.length]; await p.fill('#stageDay', day(20)); await p.click('#stageYes'); await p.waitForSelector('#stageLine');
      check('forward: a closing before its contract is asked about in place, and nothing is sent; the contract\'s own day goes', [early, x.asks.map(a => a.p_on)], [['Asana has the contract signed on ' + FX.words(day(20)) + ', after that day. Check both dates.', 0], [day(20)]]); await x.ctx.close(); }
    { const x = await go({ stage: 'In contract', rent: true, dates: { contractOn: day(20) } }), p = x.page; await pick(p, 'closed-done'); await p.fill('#stageDay', day(21)); await p.click('#stageYes');
      check('forward: a rental says lease', await text(p, '#stageDayMsg'), 'Asana has the lease signed on ' + FX.words(day(20)) + ', after that day. Check both dates.'); await x.ctx.close(); }
    { const x = await go({ stage: 'Live' }), p = x.page, all = async () => { await p.click('#stageAskBtn'); return (await rows(p)).map(q => q[0]); }; const first = await all(); await p.keyboard.press('Escape');
      await p.evaluate(() => { GVC_JP.stageAsk.ended(); }); const few = (await rows(p)).map(q => q[0]); await p.evaluate(() => window.GVC_JP.redraw && window.GVC_JP.redraw()); const after = (await n(p, '#stageAskMenu')) ? null : await all();
      check('forward: a page drawn again while "No, it ended" is open: the next press has every move', [first.length > few.length, few.includes('offer-in'), after], [true, false, first]); await x.ctx.close(); }
    { const x = await go({ stage: 'Live', also: true }), y = await go({ stage: 'Live' }); await pick(x.page, 'offer-in'); await pick(y.page, 'offer-in');
      check('forward: a home that is for rent too says what to do first, with its task\'s link; any other doesn\'t', [await text(x.page, '#stageBoth'), await x.page.$eval('#stageBoth a', a => a.href), await n(y.page, '#stageBoth')], ['It\'s for sale and for rent. If this is the rental, set Sale/Rent to For Rent in Asana first.', PERMA, 0]); await x.ctx.close(); await y.ctx.close(); }
    { const x = await go({ stage: 'Live', prop: { match: { list: [{ code: 'M9', key: 'M9', text: 'The exclusive has ended.', values: { exclusiveExpiresOn: day(5) } }], dismissed: {} } }, sw: [S('stage-write', 'on+back'), S('stage-forward', 'on:NYC'), S(FX.KIND, 'on:NYC')] }), p = x.page;
      await p.setViewportSize({ width: 390, height: 844 }); await p.reload(); await p.waitForSelector('#askNo'); await p.click('#askNo'); await p.waitForTimeout(350);
      check('phone: "No, it ended" opens the sheet and it stays open, with only the ways off the market', [await shown(p, '#stageSheetH'), (await rows(p)).map(q => q[0]), x.errors], [true, OFF3, []]); await x.ctx.close(); }
    for (const w of [390, 1280]) {
      const x = await go({ stage: 'In contract', dates: { contractOn: day(60) } }), p = x.page; await p.setViewportSize({ width: w, height: 844 }); await p.reload(); await p.waitForSelector('#stageAskBtn');
      await p.locator('#stagesCard').scrollIntoViewIfNeeded(); await p.click('#stageAskBtn'); await p.waitForTimeout(350); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/forward-sheet-' + w + '.png' });
      await p.click('[data-stage-move="closed-open"]'); await p.waitForTimeout(150); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/forward-day-' + w + '.png' });
      check('forward: at ' + w + ' the day and both buttons are a finger tall and inside the screen, and nothing runs sideways', await p.evaluate(() => [['stageDay', 'stageYes', 'stageNo'].map(i => document.getElementById(i).getBoundingClientRect()).every(r => r.height >= 43.5 && r.left >= 0 && r.right <= innerWidth), document.documentElement.scrollWidth <= innerWidth]), [true, true]);
      await x.ctx.close();
    }
  }

  if (part(42)) {   // 0097: a showsheet made by an ops manager, and asking a person for a piece
    const LOW = '0123456789', F = (k, name) => ({ id: k + LOW, name, url: 'https://drive.google.com/file/d/' + k + '/view', created: '2026-12-01T12:00:00Z', modified: '2020-01-01T12:00:00Z' });
    const ONE = files => ({ state: 'one', id: 'FOLDER' + LOW, name: 'Showsheet', url: 'https://drive.google.com/drive/folders/SS', files });
    const OPS = { name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] }, AGENT = { name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }, MKT = { name: 'Sydney Manno', initials: 'SM', role: 'marketing' };
    const go = async (who, o, P) => {
      const x = await open(browser, Object.assign({ path: LISTING, drive: { web: true, noSheet: !o || !o.sheet }, members: who ? [who] : undefined }, o || {}));
      x.local = 0; x.page.on('request', r => { if (/localhost:47610|127\.0\.0\.1:47610/.test(r.url())) x.local++; });
      await x.page.evaluate(P => { window.__piece = P; }, P || ONE([F('OLD', 'Old sheet.pdf'), F('ART', 'scan.ai'), F('DEAL', 'Signed contract Jane Client.pdf'), F('PASS', 'passport.jpg')]));
      x.sheet = () => text(x.page, '#makeSheet'); x.press = async () => { await x.page.click('[data-build="showsheet"]'); await settle(x.page); };
      return x;
    };
    // no showsheet anywhere: no record, none in last night's scan, and none in Drive (noSheet)
    const none = more => { const r = rowsFor(); r.documents = (r.documents || []).filter(d => d.tool !== 'showsheet'); delete r.properties[0].scan.pieces.showsheet; return Object.assign(r, more || {}); };
    // a showsheet the app made and recorded
    const recorded = r => { const PJ = require('../assets/js/piece-job.js'), d = { property_id: 'p1', tool: 'showsheet', version: 2, built_from: PJ.builtFrom('showsheet', {}, r.properties[0], { photos: [] }), built_at: '2026-10-22T14:00:00.000Z',
      output: { name: 'showsheet.pdf', url: 'https://drive.google.com/file/d/showsheet/view', paper: 'letter', madeAt: '2026-10-22T14:00:00.000Z', via: 'helper' } }; r.documents = [d]; return d; };
    const sends = x => x.writes.filter(w => /piece_requests/.test(w));
    const shot = async (x, name) => { if (process.env.SHOTS) await x.page.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true }); };

    let x = await go(OPS, { rows: none() }), q = x.page;
    check('ops: Make for the showsheet alone', await q.$$eval('[data-build]', e => e.map(b => b.dataset.build)), ['showsheet']);
    check('ops: no tool to open, nothing read before the press', [await q.$$eval('#kitCard a[href*="tools/"]', e => e.length), await q.evaluate(() => window.__driveLog.piece || 0)], [0, 0]);
    await x.press();
    check('ops: what moves, by name; a private one is only a count', [await x.sheet(), (await q.content()).includes('Jane Client'), (await q.content()).includes('passport')],
      ['These 2 move to ArchiveOld sheet.pdfscan.ai2 files stay where they are, as a word in the name reads as private or paperwork.Make itCancel', false, false]);
    await shot(x, 'sheet');
    await q.evaluate(() => GVC_JP.redraw()); await settle(q);
    check('ops: a redraw keeps it open', /These 2 move/.test(await x.sheet()), true);
    await q.click('[data-ms="shut"]'); await settle(q);
    check('ops: Cancel sends nothing, and the keyboard is back on Make', [sends(x).length, await q.$('#makeSheet'), await q.evaluate(() => document.activeElement.dataset.build)], [0, null, 'showsheet']);
    await q.evaluate(P => { window.__piece = P; }, ONE([F('OLD', 'Old sheet.pdf'), F('LATE', 'Came later.pdf')])); await x.press();
    check('ops: opened again, it has the file added since', /These 2 move to ArchiveOld sheet\.pdfCame later\.pdf/.test(await x.sheet()), true);
    await q.click('[data-ms="make"]'); await q.waitForSelector('[data-build-state="showsheet"]', { state: 'attached' });
    check('ops: one ask, with the files it named', sends(x), ['POST piece_requests ' + JSON.stringify({ tool: 'showsheet', property_id: 'p1', seen: [{ id: 'OLD' + LOW, name: 'Old sheet.pdf' }, { id: 'LATE' + LOW, name: 'Came later.pdf' }] })]);
    check('ops: it says it is waiting, and Make is off', [/Waiting for the helper to make the showsheet/.test(await text(q, '#actMsg')), await q.$eval('[data-build="showsheet"]', b => b.disabled)], [true, true]);
    Object.assign(x.T.piece_requests[0], { status: 'failed', message: 'A file was added to the Showsheet folder after you looked. Look again, then press Make.', finished_at: new Date().toISOString() });
    await q.waitForSelector('[data-act-fail="showsheet"]'); await settle(q);
    check('ops: why it failed, with no link into the tool, and the way to ask', [/A file was added to the Showsheet folder after you looked/.test(await text(q, '[data-act-fail]')), await q.$$eval('[data-act-fail] a', e => e.length), await text(q, '[data-act-fail] [data-ask-for]')], [true, 0, 'Request a change']);
    await q.setViewportSize({ width: 375, height: 812 }); check('ops: on a phone that button is a full tap high', await q.$eval('[data-act-fail] [data-ask-for]', b => b.getBoundingClientRect().height >= 44), true); await q.setViewportSize({ width: 1280, height: 900 });
    await q.click('[data-act-fail] [data-ask-for]');
    check('ops: that opens the ask, as a change to the showsheet', [await q.$eval('#askWhat', s => s.value), await q.$eval('[data-ask-new="1"]', b => b.getAttribute('aria-pressed')), await q.evaluate(() => document.activeElement.id)], ['showsheet', 'true', 'askNote']);
    check('ops: the app on this computer is never asked', [x.local, x.errors], [0, []]);
    await x.ctx.close();

    // each thing that stops it: no Make it, and why
    const stops = async (P, o) => { const y = await go(OPS, Object.assign({ rows: none() }, o || {}), P); await y.press(); const r = [await y.sheet(), !!(await y.page.$('[data-ms="make"]')), y.errors.length]; await y.ctx.close(); return r; };
    const two = await stops({ state: 'several', names: ['Showsheet', 'Showsheets'] });
    check('ops: two folders', [/There are 2 showsheet folders: Showsheet; Showsheets\./.test(two[0]), two[1], two[2]], [true, false, 0]);
    const many = await stops(ONE(Array.from({ length: 201 }, (_, i) => F('M' + i, 'old ' + i + '.pdf'))));
    check('ops: over 200', [/too many older files/.test(many[0]), many[1], many[2]], [true, false, 0]);
    const shared = none(); shared.properties = shared.properties.concat(Object.assign({}, shared.properties[0], { id: 'p77', slug: 'other', label: '9 Shared St' }));
    const sh = await stops(null, { rows: shared });
    check('ops: a folder another live listing uses', [/^9 Shared St uses this same folder/.test(sh[0]), sh[1], sh[2]], [true, false, 0]);
    check('ops: no folder yet, or an empty one: nothing moves', [(await stops({ state: 'none' })).slice(0, 2), (await stops(ONE([]))).slice(0, 2)], [['Nothing moves.Make itCancel', true], ['Nothing moves.Make itCancel', true]]);
    x = await go(OPS, { rows: none() }); await x.page.evaluate(() => { window.__pieceFail = true; }); await x.press();
    check('ops: Drive couldn\'t be read', [/Google Drive answered 500/.test(await x.sheet()), !!(await x.page.$('[data-ms="make"]'))], [true, false]);
    await x.page.evaluate(() => { window.__pieceFail = false; }); await x.page.click('[data-ms="look"]'); await settle(x.page);
    check('ops: look again', /These 2 move/.test(await x.sheet()), true); await x.ctx.close();

    x = await go(OPS, { rows: none() }); await x.page.evaluate(() => { const r = GVC_DRIVE_WEB.fresh; window.__fresh = 0; GVC_DRIVE_WEB.fresh = function () { window.__fresh++; return r && r.apply(this, arguments); }; }); await x.press(); await x.page.waitForTimeout(50);
    check('ops: one press reads Drive afresh, once, with the keyboard in the confirm', [await x.page.evaluate(() => [window.__fresh, window.__driveLog.piece, !!document.activeElement.closest('#makeSheet')])], [[1, 1, true]]); await x.ctx.close();
    { const r = none(); r.properties[0].folder_state = 'broken'; x = await go(OPS, { rows: r }); await x.press(); check('ops: a broken folder link says so, with no Connect Drive', [/link to this listing's Drive folder is broken/.test(await x.sheet()), !!(await x.page.$('#makeSheet [data-connect-drive]'))], [true, false]); await x.ctx.close(); }
    // one of ours at an address with a paperwork word in it: the app knows it by its size and date, the page only by its name
    for (const [ADDR, want] of [['12 Exclusive', /This moves to ArchiveFlyer\.pdfThis moves too, unless it was changed by hand since it was madeShowsheet - 12 Exclusive - 2026-10-01\.pdf/], ['510 Deal Lake Drive', /These 2 move to Archive(?=.*Flyer\.pdf)(?=.*Showsheet - 510 Deal Lake Drive - 2026-10-01\.pdf)(?!.*unless it was changed)/]]) { const r = rowsFor(), SH = 'Showsheet - ' + ADDR + ' - 2026-10-01.pdf', d = recorded(r);
      r.properties[0].core = Object.assign({}, r.properties[0].core, { address: ADDR, unit: null });
      d.built_from = null; d.output = { via: 'added', name: 'Flyer.pdf', files: [{ id: 'FLY' + LOW, name: 'Flyer.pdf' }] }; d.outputs = [{ via: 'helper', name: SH, path: 'Showsheet/' + SH }, d.output];
      x = await go(OPS, { rows: r }, ONE([F('FLY', 'Flyer.pdf'), F('OURS', SH)])); await x.press();
      check('ops: one that moves unless somebody changed it is said apart, and a street\'s own name is no reason to: ' + ADDR, want.test((await x.sheet()).replace(/\n/g, '')), true); await x.ctx.close(); }
    x = await go(OPS, { rows: none(), sheet: true });
    check('ops: one made by hand, never marked: no Make, and a way to ask', [await x.page.$$eval('[data-build]', e => e.length), await x.page.$$eval('#kitCard [data-kit="showsheet"] [data-ask-for]', e => e.map(b => b.textContent))], [0, ['Request a change']]); await x.ctx.close();
    const seen = [];
    for (const [who, rows] of [[OPS, r => { r.properties[0].market = 'NJ'; }], [OPS, r => { r.properties[0].stage = 'Sold'; }], [AGENT, null], [MKT, null], [OPS, r => { r.properties[0].drive_folder = 'South Street Development Docs/1. Projects/1 Sample Ave'; }]]) {
      const r = none(); if (rows) rows(r); const y = await go(who, { rows: r }); seen.push(await y.page.$$eval('[data-build]', e => e.length)); await y.ctx.close();
    }
    check('nobody else gets a Make: another market, a sold listing, an agent, marketing, a South Street folder', seen, [0, 0, 0, 0, 0]);
    // the owner's press still asks at once, as before
    x = await go(null, { rows: none() }); await x.press();
    check('the owner: no confirm, one ask with no list', [await x.page.$('#makeSheet'), sends(x).map(w => JSON.parse(w.replace('POST piece_requests ', '')))], [null, [{ tool: 'showsheet', property_id: 'p1' }]]); await x.ctx.close();
    // one that came while it was being made
    { const r = rowsFor(), d = recorded(r); d.output = Object.assign({}, d.output, { left: [{ name: 'Came in.pdf', why: 'new' }] });
      x = await go(null, { rows: r }); const t = await x.page.$$eval('[data-piece-left="showsheet"]', e => e.map(n => n.textContent));
      check('a file that came meanwhile: said, not called untidy', [t, /Old one not archived/.test(await text(x.page, '#kitCard'))], [['Saved after it was asked for, so it stayed: Came in.pdf.'], false]); await x.ctx.close(); }

    /* ---------- asking ---------- */
    x = await go(AGENT); q = x.page;
    check('asks: one button and nothing else when there are none', await text(q, '#asksCard'), 'RequestsRequest something');
    check('asks: straight after Marketing', await q.evaluate(() => document.getElementById('asksHost').previousElementSibling.id), 'kitHost');
    await q.click('#askOpenForm');
    check('asks: New York is not offered a sign; Send waits', [await q.$$eval('#askWhat option', e => e.map(n => n.textContent).join('; ')), await q.$eval('#askSend', b => b.disabled)], ['Choose; Showsheet; Brochure; Just Listed postcard; Just Sold postcard; Seller package; Floorplan; Photos; Video; Email; Social post; Something else', true]);
    await q.selectOption('#askWhat', 'brochure'); await q.fill('#askNote', 'Two for <b>Sunday</b>');
    await q.evaluate(() => GVC_JP.redraw()); await settle(q);
    check('asks: half typed stays through a redraw', [await q.$eval('#askWhat', s => s.value), await q.$eval('#askNote', s => s.value), await q.$eval('#askSend', b => b.disabled)], ['brochure', 'Two for <b>Sunday</b>', false]);
    await shot(x, 'ask-form');
    await q.click('#askSend'); await settle(q);
    const first = JSON.parse(x.writes.filter(w => /ask_piece /.test(w))[0].replace('POST ask_piece ', ''));
    check('asks: what is sent', [/^[0-9a-f]{8}-[0-9a-f]{4}-4/.test(first.p_id), first.p_property, first.p_pitch, first.p_development, first.p_what, first.p_change, first.p_note, first.p_need_by], [true, 'p1', null, null, 'brochure', false, 'Two for <b>Sunday</b>', null]);
    check('asks: its line, as text, with only Cancel for an agent', [await text(q, '.ask-t'), await text(q, '.ask-n'), /^Requested by Katie Cook on \w+ \d+\.$/.test(await text(q, '.ask-w')), await q.$$eval('[data-ask-do]', e => e.map(b => b.textContent))], ['Brochure', 'Two for <b>Sunday</b>', true, ['Cancel the request']]);
    await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'brochure'); await q.fill('#askNote', 'Again'); await q.click('#askSend'); await settle(q);
    check('asks: the same again is told so, with Cancel beside it', [/You already requested this on \w+ \d+\. Cancel that one/.test(await text(q, '#askForm')), x.T.piece_asks.length], [true, 1]);
    await q.click('#askForm [data-ask-do="cancel"]'); await settle(q);
    check('asks: cancelled goes behind Earlier requests', [await q.$$eval('.ask', e => e.length), await text(q, '#askOld'), x.T.piece_asks[0].status], [0, 'Earlier requests (1)', 'cancelled']); check('asks: no page error', x.errors, []); await x.ctx.close();

    x = await go(AGENT, { askDrop: true }); q = x.page; await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'video'); await q.fill('#askNote', 'Clip'); await q.click('#askSend'); await settle(q); await q.click('#askSend'); await settle(q);
    const ids = x.writes.filter(w => /ask_piece /.test(w)).map(w => JSON.parse(w.replace('POST ask_piece ', '')).p_id);
    check('asks: pressed again after a dropped line, it is the same ask', [ids.length, ids[0] === ids[1], x.T.piece_asks.length], [2, true, 1]); await x.ctx.close();

    // a slow line: it says so, nothing can be changed under it, and no answer is said as just that
    { let let0 = null, hold = true; const opt = { askHold: () => (hold ? new Promise(ok => { let0 = ok; }) : null) }; x = await go(AGENT, opt); q = x.page; await q.evaluate(() => { GVC_JP.asks.times.slow = 300; GVC_JP.asks.times.wait = 1200; });
      await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'other'); await q.fill('#askNote', 'Lobby card'); await q.click('#askSend'); await q.waitForSelector('[data-ask-sending]');
      const s1 = await text(q, '[data-ask-sending]'), shut = await q.$$eval('#askForm select, #askForm textarea, #askForm input, #askForm button', e => e.every(b => b.disabled)); await q.waitForFunction(() => /Still sending/.test((document.querySelector('[data-ask-sending]') || {}).textContent || '')); await shot(x, 'ask-slow');
      check('asks: a slow line: said at once, then that it is slow; the boxes and Cancel wait', [s1, shut], ['Sending.', true]);
      await q.waitForFunction(() => /No answer yet/.test(document.querySelector('#askForm').textContent));
      check('asks: no answer: said, the words kept, the keyboard on Send', [/Press Send again\. It won't be sent twice\./.test(await text(q, '#askForm')), await q.$eval('#askNote', n => n.value), await q.evaluate(() => document.activeElement.id)], [true, 'Lobby card', 'askSend']);
      await q.click('[data-ask-new="0"]'); hold = false; await q.click('#askSend'); await settle(q);
      let ids2 = x.writes.filter(w => /ask_piece /.test(w)).map(w => JSON.parse(w.replace('POST ask_piece ', '')).p_id); check('asks: A new one pressed again changes nothing: the same request', [ids2.length, ids2[0] === ids2[1]], [2, true]);
      await x.ctx.close();
      // the first arrived after all, and the words were changed meanwhile
      hold = true; x = await go(AGENT, { askHold: opt.askHold }); q = x.page; await q.evaluate(() => { GVC_JP.asks.times.slow = 100; GVC_JP.asks.times.wait = 300; });
      await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'other'); await q.fill('#askNote', 'Lobby card'); await q.click('#askSend'); await q.waitForFunction(() => /No answer yet/.test(document.querySelector('#askForm').textContent));
      const gone = JSON.parse(x.writes.filter(w => /ask_piece /.test(w))[0].replace('POST ask_piece ', '')); (x.T.piece_asks = x.T.piece_asks || []).unshift({ id: gone.p_id, what: 'other', change: false, note: 'Lobby card', need_by: null, asked_name: 'Katie Cook', asked_at: new Date().toISOString(), status: 'open' });
      hold = false; await q.fill('#askNote', 'Lobby card, in blue'); await q.click('#askSend'); await settle(q);
      check('asks: changed after no answer: told that the first did arrive, before a second goes', [/did arrive/.test(await text(q, '#askForm')), x.writes.filter(w => /ask_piece /.test(w)).length, (await q.$$('.ask')).length, await q.$eval('#askNote', n => n.value)], [true, 1, 1, 'Lobby card, in blue']);
      await q.click('#askSend'); await settle(q); check('asks: and Send again sends the second', [x.writes.filter(w => /ask_piece /.test(w)).length, !!(await q.$('#askForm'))], [2, false]); check('asks: slow: no page error', x.errors, []); await x.ctx.close(); }
    // no answer, the words changed, and then the look for the first one fails too: still looked for the next time, never two
    { let stall = true, down = false; const held = []; x = await go(AGENT, { askHold: () => (stall ? new Promise(ok => held.push(ok)) : null), asksDown: () => down }); q = x.page; await q.evaluate(() => { GVC_JP.asks.times.slow = 100; GVC_JP.asks.times.wait = 300; });
      const sentN = () => x.writes.filter(w => /ask_piece /.test(w)).length, quiet = async () => { await q.waitForFunction(() => !document.querySelector('[data-ask-sending]')); };
      await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'other'); await q.fill('#askNote', 'Lobby card'); await q.click('#askSend');
      await q.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-ask-for', 'showsheet'); document.body.append(b); b.click(); }); const under = await q.$eval('#askWhat', s => s.value);
      await quiet(); stall = false; down = true;   // it was saved, and its answer never comes: a late answer would close the form
      const lost = JSON.parse(x.writes.filter(w => /ask_piece /.test(w))[0].replace('POST ask_piece ', '')); (x.T.piece_asks = x.T.piece_asks || []).unshift({ id: lost.p_id, what: 'other', change: false, note: 'Lobby card', need_by: null, asked_name: 'Katie Cook', asked_at: new Date().toISOString(), status: 'open' });
      await q.evaluate(() => { GVC_JP.asks.times.wait = 5000; }); await q.fill('#askNote', 'Lobby card, blue'); await q.click('#askSend'); await quiet(); const n1 = sentN();
      down = false; await q.click('#askSend'); await quiet(); const said1 = /did arrive/.test(await text(q, '#askForm'));
      check('asks: the look for the first one fails: nothing is sent, and it is looked for again', [under, n1, sentN(), said1], ['other', 1, 1, true]); held.forEach(ok => ok()); await x.ctx.close(); }
    // "already requested" is about one piece
    x = await go(AGENT); q = x.page; for (const note of ['One', 'Two']) { await q.click('#askOpenForm'); await q.selectOption('#askWhat', 'brochure'); await q.fill('#askNote', note); await q.click('#askSend'); await settle(q); }
    const told = async () => !!(await q.$('[data-ask-already]')), t0 = await told(); await q.selectOption('#askWhat', 'video'); const t1 = await told(); await q.selectOption('#askWhat', 'brochure'); await q.click('#askSend'); await settle(q); const t2 = await told(); await q.click('[data-ask-new="1"]'); const t3 = await told();
    await q.click('[data-ask-new="0"]'); await q.click('#askSend'); await settle(q); const t4 = await told(); await q.evaluate(() => GVC_JP.redraw()); await settle(q); await q.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-ask-for', 'photos'); document.body.append(b); b.click(); }); await settle(q);
    check('asks: "already requested" goes with the piece it was about', [t0, t1, t2, t3, t4, await told(), await q.$eval('#askWhat', s => s.value)], [true, false, true, false, true, false, 'photos']);
    // a day typed half way
    await q.focus('#askNeed'); await q.keyboard.type('12'); const half = await q.$eval('#askNeed', n => n.validity.badInput); await q.fill('#askNote', 'z'); await q.click('#askSend'); await settle(q);
    check('asks: a day typed half way is never dropped without a word', [half, /The day isn't finished/.test(await text(q, '#askForm')), await q.$eval('#askNeed', n => n.validity.badInput), x.writes.filter(w => /ask_piece .*photos/.test(w)).length], [true, true, true, 0]);
    check('asks: no page error, again', x.errors, []); await x.ctx.close();
    // while the requests are being read
    { let go0; const wait = new Promise(ok => { go0 = ok; }); x = await go(AGENT, { asksWait: wait, noSettle: true }); const shown = !!(await x.page.waitForSelector('#asksCard .skel-line', { state: 'attached' })); go0(); await settle(x.page); check('asks: a loading line while they are read, and it goes', [shown, !!(await x.page.$('#asksCard .skel-line'))], [true, false]); await x.ctx.close(); }
    const A = (o, days) => Object.assign({ id: 'a' + Math.random(), what: 'brochure', change: true, note: 'New price on the back.', need_by: null, asked_name: 'Katie Cook', asked_at: new Date(Date.now() - (days || 1) * 864e5).toISOString(), status: 'open' }, o);
    const asked = () => Object.assign(rowsFor(), { piece_asks: [A({ id: 'a1' }, 3), A({ id: 'a2', what: 'photos', change: false, note: 'Twilight shots', need_by: '2020-01-05' }, 2), A({ id: 'a3', what: 'video', status: 'done', ended_name: 'Sydney Manno', ended_at: new Date(Date.now() - 2 * 864e5).toISOString(), answer: 'In the Video folder.' }, 9), A({ id: 'a4', what: 'email', status: 'closed', ended_name: 'Sydney Manno', ended_at: new Date(Date.now() - 20 * 864e5).toISOString(), answer: 'No.' }, 30)] });
    x = await go(MKT, { rows: asked() }); q = x.page;
    check('asks: marketing: late first, then open, then lately ended; older ones behind a button', [await q.$$eval('.ask', e => e.map(n => n.dataset.askRow)), await text(q, '[data-ask-row="a2"] .ask-t'), await text(q, '#askOld')], [['a2', 'a1', 'a3'], 'Photos Late', 'Earlier requests (1)']);
    check('asks: marketing may take, finish or refuse, never cancel another\'s', await q.$$eval('[data-ask-row="a1"] [data-ask-do]', e => e.map(b => b.dataset.askDo)), ['take', 'done', 'close']);
    await shot(x, 'asks');
    await q.click('[data-ask-row="a1"] [data-ask-do="take"]'); await settle(q);
    check('asks: taken', [/Taken by Sydney Manno\./.test(await text(q, '[data-ask-row="a1"] .ask-w')), await q.$$eval('[data-ask-row="a1"] [data-ask-do]', e => e.map(b => b.dataset.askDo))], [true, ['done', 'back', 'close']]);
    await q.click('[data-ask-row="a1"] [data-ask-do="close"]'); await q.click('[data-ask-end]');
    check('asks: can\'t do it needs a reason', [/Say why/.test(await text(q, '[data-ask-row="a1"] .fmsg')), x.writes.filter(w => /work_piece_ask/.test(w)).length], [true, 1]);
    await q.fill('#askAnswer', 'No photos yet'); await q.click('[data-ask-end]'); await settle(q);
    check('asks: and then says it', /Can't be done, says Sydney Manno on \w+ \d+\. No photos yet$/.test(await text(q, '[data-ask-row="a1"] .ask-w')), true); check('asks: marketing: no page error', x.errors, []); await x.ctx.close();
    x = await go(MKT, { rows: asked(), askTaken: true }); await x.page.click('[data-ask-row="a1"] [data-ask-do="take"]'); await settle(x.page);
    check('asks: a button says how the page showed the request', x.writes.filter(w => /work_piece_ask/.test(w)).map(w => { const b = JSON.parse(w.replace('POST work_piece_ask ', '')); return [b.p_status, b.p_taken]; }), [['open', null]]);
    check('asks: somebody got there first', [/Somebody got there first/.test(await text(x.page, '[data-ask-row="a1"]')), /Taken by Somebody Else/.test(await text(x.page, '[data-ask-row="a1"]'))], [true, true]); await x.ctx.close();
    { const r = asked(); r.documents = (r.documents || []).filter(d => d.tool !== 'brochure').concat({ property_id: 'p1', tool: 'brochure', version: 1, built_at: new Date().toISOString(), built_from: {}, output: { via: 'helper', name: 'b.pdf' } });
      x = await go(MKT, { rows: r }); check('asks: a new one made since is said, and the ask stays open', [/A new one was made on \w+ \d+\./.test(await text(x.page, '[data-ask-row="a1"]')), !!(await x.page.$('[data-ask-row="a1"] [data-ask-do="done"]'))], [true, true]); await x.ctx.close(); }
    // one that is a task in Asana (0098)
    { const r = asked(), one = r.piece_asks[0]; one.task = { state: 'sent', read_at: new Date().toISOString(), gid: '55', mine: false, press: null };
      x = await go(MKT, { rows: r, askWord: 'on' }); q = x.page; await shot(x, 'asks-asana');
      check('asks in Asana: the link, and Take and Done', [await q.$eval('[data-ask-row="a1"] a', a => a.href), await q.$$eval('[data-ask-row="a1"] [data-ask-do]', e => e.map(b => b.dataset.askDo))], ['https://app.asana.com/0/0/55', ['press-take', 'press-done']]);
      await q.focus('[data-ask-row="a1"] [data-ask-do="press-done"]'); await q.keyboard.press('Enter'); await settle(q);
      check('asks in Asana: pressed: said to be on its way, still open, and the keyboard keeps its place', [/Sydney Manno pressed Done\. Sending it to Asana\./.test(await text(q, '[data-ask-row="a1"]')), /Done by/.test(await text(q, '[data-ask-row="a1"]')), await q.evaluate(() => document.activeElement.getAttribute('data-ask-row'))], [true, false, 'a1']);
      await shot(x, 'asks-asana-sent'); await q.click('#askOpenForm'); await q.fill('#askNote', 'Half typed');
      const live = x.T.piece_asks.find(a => a.id === 'a1'); Object.assign(live, { status: 'done', ended_name: 'Sydney Manno', ended_at: new Date().toISOString() }); live.task.press.state = 'done';
      await q.waitForFunction(() => /Done by Sydney Manno/.test(document.querySelector('[data-ask-row="a1"]').textContent), null, { timeout: 12000 });
      check('asks in Asana: read again by itself, with what is half typed kept', [await q.$eval('#askNote', n => n.value), await q.evaluate(() => document.activeElement.id), /This also goes to Asana\./.test(await text(q, '#askForm'))], ['Half typed', 'askNote', true]);
      check('asks in Asana: no page error', x.errors, []); await x.ctx.close();
      const r2 = asked(); r2.piece_asks[0].task = { state: 'sent', read_at: new Date().toISOString(), gid: null, mine: false, press: null };
      x = await go(AGENT, { rows: r2, phone: true }); q = x.page; await q.click('[data-ask-row="a1"] [data-ask-do="unwant"]'); await settle(q);
      check('asks in Asana, on a phone: no longer needed, 44 high, nothing past the edge', [/No longer needed, says Katie Cook/.test(await text(q, '[data-ask-row="a1"]')), await q.$eval('[data-ask-row="a1"] .b', b => b.getBoundingClientRect().height >= 44), await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), !!(await q.$('[data-ask-row="a1"] a'))], [true, true, true, false]);
      await shot(x, 'asks-asana-phone'); await x.ctx.close(); }
    x = await go(AGENT, { asksFail: true }); check('asks: unreadable is said, never "none"', /couldn't be read/.test(await text(x.page, '#asksCard')), true); await x.ctx.close();
    x = await go({ name: 'Team', initials: 'T', role: 'shared' }); check('asks: the shared sign-in has none', await x.page.$('#asksHost'), null); await x.ctx.close();
    // the owner looking as an ops manager: everything drawn, nothing pressable
    x = await go(null, { rows: Object.assign(none(), { piece_asks: asked().piece_asks }), init: () => sessionStorage.setItem('gvc.viewas', 'ops-nyc') });
    if (await x.page.evaluate(() => GVC_JP.canAsk)) check('View as is on', false, true);
    else { await x.press(); await x.page.click('#askOpenForm'); await x.page.selectOption('#askWhat', 'video'); await x.page.fill('#askNote', 'x');
      check('View as: Make it and Send are off', [await x.page.$eval('[data-ms="make"]', b => b.disabled), await x.page.$eval('#askSend', b => b.disabled), x.writes.filter(w => /ask_|piece_requests/.test(w))], [true, true, []]); }
    await x.ctx.close();
    // a phone
    for (const [who, rows] of [[OPS, Object.assign(none(), { piece_asks: asked().piece_asks })]]) {
      x = await go(who, { rows, phone: true }); await openKit(x.page, 'showsheet'); await x.press(); await x.page.click('#askOpenForm');
      check('phone: nothing wider than the screen, and every button a thumb can press', [await x.page.evaluate(() => document.documentElement.scrollWidth), await x.page.$$eval('#asksCard button, #makeSheet button', e => e.filter(b => b.getClientRects().length && b.getBoundingClientRect().height < 40).map(b => b.textContent))], [375, []]);
      await shot(x, 'phone'); await x.ctx.close();
    }
    // the Overview's card, by itself (test-workspace.js has it on the Overview)
    const card = async (who, rows) => { const y = await go(who, { rows: Object.assign(rowsFor(), { piece_asks: rows }) }); await y.page.addScriptTag({ url: BASE + '/assets/js/asks-card.js' });
      await y.page.evaluate(async () => { document.body.insertAdjacentHTML('beforeend', '<div id="t"></div>'); const me = await GVC_PROPS.whoAmI(); await GVC_ASKS_CARD.mount(document.getElementById('t'), { me, see: GVC_SEES.of(me) }); });
      const r = [await text(y.page, '#t h2'), await y.page.$$eval('#t .ask', e => e.map(n => n.querySelector('b').textContent + (n.querySelector('a') ? ' ' + n.querySelector('a').getAttribute('href') : ''))), y.urls.filter(u => /^piece_asks/.test(u)).map(u => decodeURIComponent(u))]; await y.ctx.close(); return r; };
    const J = [Object.assign(A({ id: 'c1' }), { job_name: '1 Sample St', properties: { slug: 'one' } }), Object.assign(A({ id: 'c2', need_by: '2020-01-01' }), { job_name: 'Sold <i>home</i>', properties: null })];
    const m = await card(MKT, J), ag = await card(AGENT, []);
    check('card: marketing, late first; one they can\'t open is named with no link', [m[0], m[1], m[2].length, /asked_name/.test(m[2][0])], ['Requests', ['Sold <i>home</i>', '1 Sample St job/?listing=one'], 1, false]);
    check('card: anyone else asks for their own only, and it is gone when there are none', [ag[0], ag[2].length, ag[2].every(u => /asked_name=eq\.Katie Cook/.test(u))], [null, 2, true]);
  }


  /* ---------- what Elliman and Asana have otherwise: one count, one list, and the way to put each right ---------- */
  if (part(39)) {
    const EL = 'https://www.elliman.com/newyorkcity/sale/100-example-st-9001', AS = 'https://app.asana.com/0/1/1201';
    const ROWS = (over, match) => { const r = rowsFor(), x = r.properties[0]; x.de.listingUrl = EL; if (match) x.match = { list: match, dismissed: {} }; if (over) over(x, r); return r; };
    const WHO = (role, o) => [Object.assign({ name: 'Someone', initials: 'S', role }, o)];
    const go = async (rows, o) => { const x = await open(browser, Object.assign({ path: LISTING, rows }, o)); await settle(x.page); return x; };
    const said = q => q.$eval('#factsCheck', e => e.textContent).catch(() => null);
    const list = async q => { await q.click('#factsCheck'); return q.$$eval('#fold-facts .ft tr', e => e.filter(x => x.getClientRects().length).map(x => x.dataset.fact)); };
    const links = (q, sel) => q.$$eval(sel + ' a', e => e.map(a => a.textContent + ' ' + a.href));
    const facts = (x, more) => { Object.keys(more).forEach(k => { x.core[k] = more[k].value; x.core.facts[k] = more[k]; }); };

    t = await go(ROWS()); p = t.page;
    check('disagree: the count says facts, and the list is exactly those', [await said(p), (await list(p)).sort(), t.errors], ['3 facts disagree', ['price', 'rooms', 'zip'], []]);
    check('disagree: an Asana value says so with the way to change it there', [await text(p, 'tr[data-fact="price"] .fo'), await links(p, 'tr[data-fact="price"] .fo')], ['Asana says $2,300,000. Change it in Asana', ['Change it in Asana ' + AS]]);
    check('disagree: what starts on Elliman links to its page, five facts on a sale', await p.$$eval('[data-home="Elliman"] a', e => e.map(a => a.closest('tr').dataset.fact + ' ' + a.textContent + ' ' + a.href)),
      ['price', 'beds', 'baths', 'halfBaths', 'sqft'].map(n => n + ' See it on Elliman ' + EL));
    check('disagree: with nothing on the Errors page there is no way to it', await p.$('#factsFix'), null);
    await p.click('#factsCheck');
    check('disagree: pressed again it shuts', await p.isVisible('#fold-facts'), false);
    await t.ctx.close();

    // the note on the card is counted too; the same value in other words, a building's, and one on its way to Asana are not
    t = await go(ROWS(x => { x.core.facts = {}; facts(x, { price: { value: 2250000, source: 'DE', bySource: { DE: 2250000, Asana: '2,250,000' } }, propertyType: { value: 'Condop', source: 'Matt', bySource: { Matt: 'Condop', Asana: 'Co-op, Residential' } },
      maintenance: { value: 1800, source: 'Matt', bySource: { Matt: 1800, DE: 1850 } } }); })); p = t.page;
    check('disagree: one noted on the card counts, the same value written another way doesn\'t', [await said(p), await list(p), /DE has \$1,850/.test(await text(p, '#factsCard .fk-2'))], ['1 fact disagrees', ['maintenance'], true]);
    await t.ctx.close();

    // a rental: its rent is the one price both keep
    t = await go(ROWS(x => { x.kind = 'rental'; x.core.facts = { price: { value: 4000, source: 'DE', bySource: { DE: 4000, Asana: 4200 } } }; x.core.price = 4000; })); p = t.page;
    check('disagree: a rent that differs counts, and its row says who has what', [await said(p), await list(p), await text(p, 'tr[data-fact="rent"] .fo'), await p.$$eval('[data-home="Elliman"] a', e => e.length)], ['1 fact disagrees', ['rent'], 'Asana says $4,200. Change it in Asana', await p.$$eval('[data-home="Elliman"]', e => e.length)]);
    await t.ctx.close();


    // for sale and for rent at once: Asana's one price is the other deal's, so it is said and never counted or sent to be changed (555 W59 - PHC)
    for (const [kind, sr, n, line] of [['sale', 'For Rent', null, 'Asana has the rent, $29,995 a month'], ['rental', 'For Sale', null, 'Asana has the sale price, $8,995,000'], ['sale', 'For Sale', '1 fact disagrees', 'Asana says $29,995. Change it in Asana'], ['sale', 'For Sale or Rent', '1 fact disagrees', 'Asana says $29,995. Change it in Asana']]) {
      t = await go(ROWS(x => { x.kind = kind; x.asana.fields = Object.assign({}, x.asana.fields, { 'Sale/Rent': sr }); const [v, a] = kind === 'sale' ? [8650000, 29995] : [29000, 8995000]; x.core.facts = { price: { value: v, source: 'DE', bySource: { DE: v, Asana: a } } }; x.core.price = v; })); p = t.page;
      const row = 'tr[data-fact="' + (kind === 'sale' ? 'price' : 'rent') + '"]';
      if (!n) await p.click('#factsAll');
      check('disagree: a ' + kind + ' Asana has as ' + sr, [await said(p), await p.$eval(row + ' .fo', e => e.textContent), /Change it in Asana/.test(await p.$eval(row, e => e.textContent)), t.errors], [n, line, !!n, []]);
      await t.ctx.close();
    }

    // over: Asana is left as it is, Elliman's still counts; off the market may come back, so it all counts
    const both = st => ROWS(x => { x.stage = st; x.core.facts.yearBuilt = { value: 1960, source: 'Matt', bySource: { Matt: 1960, DE: 1961 } }; x.core.yearBuilt = 1960; });
    for (const [st, n] of [['Sold', '1 fact disagrees'], ['Off market', '4 facts disagree']]) { t = await go(both(st)); check('disagree: ' + st, [await said(t.page), /Asana says \$2,300,000/.test(await t.page.$eval('tr[data-fact="price"]', e => e.textContent))], [n, true]); await t.ctx.close(); }

    // the Errors lines stay in the Asana card, each with its way out
    const M = [{ code: 'M1', key: 'M1', text: 'The stage differs.', fixAt: 'DE' }, { code: 'M3', key: 'M3', text: 'The price differs.', fixAt: 'Asana' }, { code: 'M6', key: 'M6', text: 'No folder is linked.' }];
    t = await go(ROWS(null, M)); p = t.page;
    const ways = q => q.$$eval('#asanaCard .mm li', e => e.map(l => [...l.querySelectorAll('a')].map(a => a.textContent + ' ' + a.href).join(' | ')));
    check('to fix: each line opens where it is put right', await ways(p), ['See it on Elliman ' + EL, 'Open in Asana ' + AS + ' | See it on Elliman ' + EL, '']);
    check('disagree: the price has one instruction, the Errors line\'s own: Asana follows Elliman', [await text(p, 'tr[data-fact="price"] [data-home]'), await text(p, 'tr[data-fact="beds"] [data-home]')], ['If Elliman is the wrong one, change it there first. See it on Elliman', 'Change it in Elliman first. See it on Elliman']);
    check('to fix: the way there shows only with the facts that disagree', [await p.isVisible('#factsFix'), (await p.click('#factsAll'), await p.isVisible('#factsFix')), (await p.click('#factsCheck'), await p.isVisible('#factsFix')), await text(p, '#factsFix')], [false, false, true, '3 to fix under Asana tasks']);
    const shutIt = await p.$('#asanaCard .cz-btn[aria-expanded="true"]'); if (shutIt) await shutIt.click();
    const hid = await p.isVisible('#asanaCard .as-mm'); await p.click('#factsFix');
    check('to fix: pressing it opens the card at the lines', [hid, await p.isVisible('#asanaCard .as-mm'), await p.evaluate(() => document.activeElement.className), t.errors], [false, true, 'as-mm', []]);
    await t.ctx.close();

    const GONE = [{ code: 'M44', key: 'M44', text: 'Last seen on Elliman Dec 10.', fixAt: 'DE', values: { lastSeen: '2026-12-10' } }];
    t = await go(ROWS(null, GONE)); p = t.page;
    check('gone from Elliman: no link to a page that isn\'t there; the line opens Asana', [await ways(p), await p.$$eval('a[href*="elliman.com"]', e => e.filter(a => a.closest('.jp, .acts')).length)], [['Open in Asana ' + AS], 0]);
    await t.ctx.close();
    t = await go(ROWS(x => { x.asana.gone = true; }, M)); p = t.page;
    check('the Asana task is gone: nothing opens it', [await ways(p), await p.$$eval('#factsCard a[href*="asana.com"]', e => e.length)], [['See it on Elliman ' + EL, 'See it on Elliman ' + EL, ''], 0]);
    await t.ctx.close();
    t = await go(ROWS(x => { delete x.asana; x.asana_gid = null; }, M)); p = t.page;
    check('no Asana task: its lines still show', [await ways(p), t.errors], [['See it on Elliman ' + EL, 'See it on Elliman ' + EL, ''], []]);
    await t.ctx.close();
    // what Elliman says of the status, and a document by its name
    t = await go(ROWS(x => { x.de_status = null; x.details_doc = { file: 'Listing details.docx', found: ['zip'] }; })); p = t.page;
    check('on Elliman: a status we don\'t hold is left out, never called none', /^On Elliman(, listing \S+)?$/.test(await text(p, '#onElliman')), true);
    check('the details doc is named, its file in the hover', await p.$eval('tr[data-fact="zip"] .fo [title]', e => [e.textContent, e.title, e.closest('.fo').textContent]), ['The details doc', 'Listing details.docx', 'The details doc says 10003']);
    await t.ctx.close();

    for (const [name, who] of [['marketing', WHO('marketing')], ['an agent', WHO('team')], ['the shared sign-in', WHO('shared')], ['ops of another state', WHO('ops', { market: 'FL', markets: ['FL'] })]]) {
      t = await go(ROWS(null, M), { members: who }); check('disagree: no count for ' + name, [await said(t.page), await t.page.$('#factsFix'), t.errors], [null, null, []]); await t.ctx.close();
    }

    t = await go(ROWS((x, r) => { x.dev_project_id = 'd1'; r.dev_projects[0].house_listing_id = 'p1'; }), { path: '/workspace/job/?dev=619-example-ave' });
    check('disagree: a development that is one house counts like a listing', [await said(t.page), t.errors], ['3 facts disagree', []]); await t.ctx.close();

    t = await go(ROWS(null, M)); p = t.page; await p.setViewportSize({ width: 375, height: 812 }); await settle(p);
    for (const c of ['factsCard', 'asanaCard']) { const b = await p.$('#' + c + ' .cz-btn[aria-expanded="false"]'); if (b) await b.click(); }
    await p.click('#factsCheck');
    check('disagree on a phone: the links are there, and look like links', await p.evaluate(() => ['.fl', '.mm-go'].map(s => { const a = [...document.querySelectorAll(s)].filter(x => x.getClientRects().length)[0]; return !!a && getComputedStyle(a).color !== getComputedStyle(a.parentElement).color; })), [true, true]);
    check('disagree on a phone: every link and button is 44 px tall and nothing runs sideways', await p.evaluate(() => [[...document.querySelectorAll('.fl, .mm-go, #factsCheck, #factsFix')].filter(a => { const r = a.getBoundingClientRect(); return r.height && r.height < 44; }).length, document.documentElement.scrollWidth <= 375]), [0, true]);
    if (process.env.SHOTS) for (const c of ['factsCard', 'asanaCard']) await p.locator('#' + c).screenshot({ path: process.env.SHOTS + '/' + c + '-phone.png' });
    await t.ctx.close();
  }

  if (part(40)) {   // the shoot, the footage and the video's OK, in the Photos and Video rows (shoots.js, job-page/video-line.js, 0087)
    const who = (role, name, markets) => ({ name, initials: 'XX', role, market: markets ? markets[0] : null, markets: markets || null });
    const MKT = who('marketing', 'Sydney Manno'), AGENT = who('team', 'Katie Cook', ['NYC']);
    const ev = (key, title, at, o) => Object.assign({ id: 'id-' + key, event_key: key, title, starts_at: iso(at), ends_at: iso(at + 36e5), all_day: false, kind: 'other_work', cancelled: false, market: 'NYC', agent_ids: [], property_id: 'p1', notes_feedback: [] }, o);
    const rows = o => { const r = rowsFor(); r.calendar_events = [ev('v1', 'AB - Photos - a private word', NOW + 3 * 864e5), ev('v2', 'Video', NOW - 4 * 864e5), ev('v3', 'Lunch with somebody', NOW + 864e5), ev('v4', 'Video elsewhere', NOW + 864e5, { property_id: 'p9' })];
      r.properties[0].scan.pieces.video = [{ name: 'Tour.mp4', path: 'Video/Tour.mp4', modified: iso(NOW - 2 * 864e5) }]; r.job_video = []; return Object.assign(r, o || {}); };
    const go = async (m, r, o) => { const x = await open(browser, Object.assign({ path: LISTING, rows: r, members: m ? [m] : undefined }, o || {})); await settle(x.page); return x; };
    const say = async (q, k) => (await q.$$eval('[data-slot="vl-' + k + '"]', e => e.map(n => n.textContent).join('|'))).replace(/[A-Z][a-z]{2} \d+(, \d{4})?/g, 'DAY');
    const sent = x => x.writes.filter(w => /set_job_video/.test(w)).map(w => JSON.parse(w.replace('POST set_job_video ', '')));

    let x = await go(MKT, rows()), q = x.page; await openKit(q, 'photos'); await openKit(q, 'video');
    check('video line: the day and the kind, and nothing else from the calendar', [await say(q, 'photos'), await say(q, 'video')], ['Photo shoot on the calendar: DAY', 'A video shoot was on the calendar for DAYNo OK noted.Add footage or OK']);
    check('video line: no event\'s own words anywhere on those rows', /private word|Lunch|elsewhere/.test(await q.$$eval('.vl', e => e.map(n => n.textContent).join(' '))), false);
    await q.click('#vlOpenForm');
    check('video line: the form takes the keyboard, and says who sees it', [await q.evaluate(() => document.activeElement.id), /No door codes or client names/.test(await text(q, '#vlForm'))], ['vlFootage', true]);
    await q.fill('#vlFootage', 'Drive A, folder 3'); await q.selectOption('#vlWho', 'jonathan-conlon'); await q.click('#vlSave');
    check('video line: a name with no day is not sent', [await text(q, '#vlForm [role="alert"]'), sent(x).length, await q.evaluate(() => document.activeElement.id)], ['Pick the day they OK\'d it.', 0, 'vlDay']);
    await q.evaluate(() => GVC_JP.redraw()); await settle(q);
    check('video line: a redraw keeps what is typed', [await q.$eval('#vlFootage', e => e.value), await q.$eval('#vlWho', e => e.value)], ['Drive A, folder 3', 'jonathan-conlon']);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/video-form.png', fullPage: true });
    await q.fill('#vlDay', ymd(NOW - 864e5)); await q.click('#vlSave'); await settle(q);
    check('video line: saved, and it reads back', [await say(q, 'video'), sent(x).map(b => [b.p_property, b.p_footage, b.p_note, b.p_ok_by, b.p_seen])], ['A video shoot was on the calendar for DAYFootage: Drive A, folder 3Jonathan Conlon OK\'d the video on DAY, noted by XX.Change', [['p1', 'Drive A, folder 3', null, 'jonathan-conlon', null]]]);
    check('video line: the keyboard is on Change, and no error', [await q.evaluate(() => document.activeElement.id), x.errors], ['vlOpenForm', []]);
    check('video line: clear of the buttons above it', await q.$$eval('.vl', v => v.filter(e => e.getClientRects().length && e.previousElementSibling).every(e => e.getBoundingClientRect().top - e.previousElementSibling.getBoundingClientRect().bottom >= 8)), true);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/video-saved.png', fullPage: true });
    await x.ctx.close();

    // the video is newer than the OK; an OK from before the home came back; a listing that is done
    const saved = o => Object.assign({ property_id: 'p1', footage: null, note: 'Two cuts.', ok_by: 'jonathan-conlon', ok_on: ymd(NOW - 9 * 864e5), ok_noted_by: 'SM', updated_at: iso(NOW - 9 * 864e5) }, o);
    x = await go(MKT, rows({ job_video: [saved()] })); await openKit(x.page, 'video');
    check('video line: changed after the OK', /Two cuts\..*The video changed after that OK\./.test(await say(x.page, 'video')), true); await x.ctx.close();
    const shut = rows(); shut.properties[0].stage = 'Sold'; x = await go(MKT, shut); await openKit(x.page, 'video');
    check('video line: a sold home asks for no OK', await say(x.page, 'video'), 'A video shoot was on the calendar for DAYAdd footage or OK'); await x.ctx.close();
    const back = rows({ job_video: [saved({ footage: 'Old drive', footage_at: iso(NOW - 40 * 864e5), note: 'New note', note_at: iso(NOW - 864e5), ok_on: ymd(NOW - 40 * 864e5) })] }), b0 = back.properties[0];
    b0.drive_folder = b0.drive_folder + '/2026 listing'; b0.scan.fresh = { since: iso(NOW - 10 * 864e5) };
    x = await go(MKT, back); await openKit(x.page, 'video');
    check('video line: a home that came back says which lines are from before', await say(x.page, 'video'), 'A video shoot was on the calendar for DAYFootage: Old drive From the last time it was listed.New noteJonathan Conlon OK\'d the video on DAY, noted by SM. From the last time it was listed.No OK noted for this video.Change'); await x.ctx.close();

    // Google's date moves when a file is only renamed: with the scan's own date from before the OK nothing is claimed; with both after it, it is
    x = await go(MKT, rows({ job_video: [saved({ ok_on: ymd(NOW - 3 * 864e5) })] })); q = x.page;
    const claims = await q.evaluate(([after, before]) => { let c; const V = GVC_JP.videoLine, t = V.tail; V.tail = (ctx, ...a) => { c = ctx; return t(ctx, ...a); }; GVC_JP.redraw(); V.tail = t;
      const said = (name, scan, clock) => { c.row.scan.pieces.video[0].modified = scan; return /changed after that OK/.test(t(c, 'video', { name, modified: after, clock }).html); };
      const four = [said('Tour.mp4', before, 'google'), said('Tour.mp4', after, 'google'), said('Another.mp4', after, 'google'), said('Tour.mp4', before)], v = c.row.scan.pieces.video;
      v.push({ name: 'Tour.mp4', path: 'Video/Archive/Tour.mp4', archived: true, modified: before });
      return four.concat(said('Tour.mp4', after, 'google')); }, [iso(NOW - 864e5), iso(NOW - 9 * 864e5)]);
    check('video line: changed after the OK only when more than Google\'s date says so', claims, [false, true, false, true, true]);
    // an old cut touched last, a new one beside it; two cuts of one name; one put in Drive since the OK; a picture beside the video
    const cuts = await q.evaluate(([after, before]) => { let c; const V = GVC_JP.videoLine, t = V.tail; V.tail = (ctx, ...a) => { c = ctx; return t(ctx, ...a); }; GVC_JP.redraw(); V.tail = t;
      const said = (scan, files) => { c.row.scan.pieces.video = scan; return /changed after that OK/.test(t(c, 'video', files[0], files).html); }, g = (name, created) => ({ name, modified: after, clock: 'google', created });
      return [said([{ name: 'Old.mp4', modified: before }, { name: 'New.mp4', modified: after }], [g('Old.mp4'), g('New.mp4')]), said([{ name: 'Old.mp4', modified: before }, { name: 'Two.mp4', modified: before }], [g('Old.mp4'), g('Two.mp4')]),
        said([{ name: 'A.mp4', path: 'Video/A.mp4', modified: before }, { name: 'A.mp4', path: 'Video/Final/A.mp4', modified: after }], [g('A.mp4'), g('A.mp4')]), said([], [g('Came.mp4', after)]), said([], [g('Renamed.mp4', before)]),
        GVC_KIT.realFiles([{ name: 'Thumb.jpg', path: 'Video/Thumb.jpg' }, { name: 'Tour.MP4', path: 'Video/Tour.MP4' }], 'video').map(f => f.name)]; }, [iso(NOW - 864e5), iso(NOW - 9 * 864e5)]);
    check('video line: every cut there is looked at, and a thumbnail is no video', cuts, [true, false, true, true, false, ['Tour.MP4']]); await x.ctx.close();

    // the line drops, then somebody else got there first
    x = await go(MKT, rows(), { videoDrop: true }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave'); await settle(q);
    check('video line: a save that fails keeps what was typed', [/didn't save/.test(await text(q, '#vlForm [role="alert"]')), await q.$eval('#vlNote', e => e.value)], [true, 'Mine']);
    await q.click('#vlSave'); await settle(q); check('video line: and the next try saves it', /Mine/.test(await say(q, 'video')), true); await x.ctx.close();
    x = await go(MKT, rows(), { videoTheirs: saved({ note: 'Theirs', footage: 'Their drive' }) }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave'); await settle(q);
    check('video line: theirs is said, mine stays', [/It now says: footage, Their drive; note, Theirs; Jonathan Conlon OK'd it/.test(await text(q, '#vlForm [role="alert"]')), await q.$eval('#vlNote', e => e.value), await q.$eval('#vlFootage', e => e.value), await q.$eval('#vlWho', e => e.value)], [true, 'Mine', 'Their drive', 'jonathan-conlon']);
    check('video line: and it says which words are still mine', /The boxes still hold your note\. Save again to put yours in place of theirs, or Cancel to keep theirs\.$/.test(await text(q, '#vlForm [role="alert"]')), true);
    await q.click('#vlShut'); check('video line: Cancel shows theirs', /Theirs/.test(await say(q, 'video')), true); await x.ctx.close();

    // saved, but the answer is lost: it asks again by itself, and says so only when that gets no answer either; a word of your own is never called somebody else's
    x = await go(MKT, rows(), { videoLost: 1 }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave'); await settle(q);
    check('video line: an answer lost once is asked for again, and it is saved', [/Mine/.test(await say(q, 'video')), await q.$$eval('#vlForm', e => e.length), sent(x).length], [true, 0, 2]); await x.ctx.close();
    x = await go(MKT, rows(), { videoLost: 2 }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave'); await settle(q);
    check('video line: lost twice, it says it may have saved', [/it may have saved/.test(await text(q, '#vlForm [role="alert"]')), await q.$eval('#vlNote', e => e.value)], [true, 'Mine']);
    await q.evaluate(() => { const c = GVC_PROPS.call; GVC_PROPS.call = (...a) => (/set_job_video/.test(a[0]) ? Promise.reject(new Error('Sign in again')) : c(...a)); window.__back = () => { GVC_PROPS.call = c; }; });
    await q.click('#vlSave'); await settle(q); check('video line: ...and still does when the next press can\'t be sent', /it may have saved/.test(await text(q, '#vlForm [role="alert"]')), true); await q.evaluate(() => window.__back());
    await q.fill('#vlNote', 'Mine, longer'); await q.click('#vlSave'); await settle(q);
    check('video line: ...then another word on it is saved, and nobody else is blamed', [/Mine, longer/.test(await say(q, 'video')), await q.$$eval('#vlForm', e => e.length)], [true, 0]); await x.ctx.close();
    x = await go(MKT, rows(), { videoLost: 2 }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave'); await settle(q); await q.click('#vlShut'); await settle(q);
    check('video line: ...or Cancel reads what is there', /Mine/.test(await say(q, 'video')), true); await x.ctx.close();
    x = await go(MKT, rows(), { videoHang: true, init: () => { window.GVC_JP_TIMEOUT_MS = 400; } }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave');
    await q.waitForFunction(() => /may have saved/.test((document.querySelector('#vlForm [role="alert"]') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    check('video line: one that never answers gives the form back', [/may have saved/.test(await text(q, '#vlForm')), await q.$eval('#vlSave', e => e.disabled)], [true, false]); await x.ctx.close();

    // the folder was moved: its photos, plan and video aren't "None yet", and an agent is told why
    for (const [what, w, slim] of [['the owner', null, false], ['the listing\'s agent', AGENT, true]]) {
      const r = rows(); r.properties[0].folder_state = 'broken'; r.properties[0].core.agentIds = ['katie-cook'];
      x = await go(w, r); q = x.page;
      check('moved folder, ' + what + ': the rows say so', [await q.$$eval('#kitCard .ln-v', e => e.map(n => n.textContent.trim()).filter(t => t === 'Folder moved').length > 1), /None yet/.test(await q.$$eval('#kitCard [data-kit="photos"], #kitCard [data-kit="floorplan"], #kitCard [data-kit="video"]', e => e.map(n => n.textContent).join(' '))), /moved or renamed, so its files can't be read here\.( Ask Matt to link it again\.)?$/.test(await text(q, '[data-moved]')), /Ask Matt/.test(await text(q, '[data-moved]')), x.errors], [true, false, true, slim, []]);
      await x.ctx.close();
    }

    // while it saves nothing can be typed or cancelled; View as saves nothing; a shoot from the last time it was listed isn't this one's
    x = await go(MKT, rows(), { videoSlow: true }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm'); await q.fill('#vlNote', 'Mine'); await q.click('#vlSave');
    check('video line: shut while it saves', await q.$$eval('#vlForm .inp, #vlForm button', e => e.every(n => n.disabled)), true); await q.waitForSelector('#vlForm', { state: 'detached' }); check('video line: then it is saved', /Mine/.test(await say(q, 'video')), true); await x.ctx.close();
    x = await go(null, rows(), { init: () => sessionStorage.setItem('gvc.viewas', 'marketing') }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm');
    check('video line: View as saves nothing', [await q.$eval('#vlSave', e => e.disabled), /Preview only/.test(await text(q, '#vlForm')), sent(x)], [true, true, []]); await x.ctx.close();
    const again = rows(), g0 = again.properties[0]; g0.drive_folder = g0.drive_folder + '/2026 listing'; g0.scan.fresh = { since: iso(NOW - 2 * 864e5) };
    x = await go(MKT, again); await openKit(x.page, 'video'); check('video line: no shoot from the last time it was listed', /was on the calendar/.test(await say(x.page, 'video')), false); await x.ctx.close();

    // who may add: the listing's own agent, file or no file; an ops manager of another market has neither; a failed read never says "No OK noted"
    x = await go(who('ops', 'James Huber', ['NJ', 'FL']), rows()); check('video line: ops of another market doesn\'t get the listing, so no line and no button', await x.page.$$eval('.vl, #vlOpenForm', e => e.length), 0); await x.ctx.close();
    const bare = rows(); bare.properties[0].scan.pieces.video = []; bare.properties[0].core.agentIds = ['katie-cook'];
    x = await go(AGENT, bare); q = x.page; await openKit(q, 'video');
    check('video line: the listing\'s agent, before there is a video', [await say(q, 'video'), x.errors], ['A video shoot was on the calendar for DAYAdd footage or OK', []]); await x.ctx.close();
    const others = rows({ calendar_events: [] }); others.properties[0].core.agentIds = ['gary-kasparov'];
    x = await go(AGENT, others); await openKit(x.page, 'video');
    check('video line: somebody else\'s listing: it reads, with no shoot and nothing saved, and there is nothing to press', await say(x.page, 'video'), 'No OK noted.'); await x.ctx.close();
    x = await go(MKT, rows(), { refuseTables: ['job_video'] }); await openKit(x.page, 'video');
    check('video line: a read that failed is never "No OK noted"', await say(x.page, 'video'), 'A video shoot was on the calendar for DAYThe footage and the OK couldn\'t be read. Reload the page to try again.'); await x.ctx.close();

    // read live from Drive, and a phone
    x = await go(MKT, rows(), { drive: { web: true } }); await openKit(x.page, 'video');
    check('video line: one of each after Drive is read', [await x.page.$$eval('[data-slot="vl-video"]', e => e.length), await x.page.$$eval('[data-slot="vl-photos"]', e => e.length), x.errors], [1, 1, []]);
    check('video line: and it still says it', await say(x.page, 'video'), 'A video shoot was on the calendar for DAYNo OK noted.Add footage or OK'); await x.ctx.close();
    x = await go(MKT, rows(), { phone: true }); q = x.page; await openKit(q, 'video'); await q.click('#vlOpenForm');
    check('video line: phone', [await q.evaluate(() => document.documentElement.scrollWidth), await q.$$eval('.vl button,.vl .inp', e => e.filter(b => b.getBoundingClientRect().height < 44).length)], [375, 0]);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/video-phone.png', fullPage: true });
    await x.ctx.close();
  }

  if (part(41)) {   // after a price change: which pieces still show the old one, at the top of Marketing (job-page/old-price.js)
    const PJ = require('../assets/js/piece-job.js'), who = (role, name, markets) => ({ name, initials: 'XX', role, market: markets ? markets[0] : null, markets: markets || null });
    const OPS = who('ops', 'Ayuen Gai', ['NYC']), MKT = who('marketing', 'Sydney Manno'), ADMIN = who('admin', 'Jonathan Conlon'), AGENT = who('team', 'Katie Cook', ['NYC']);
    // a brochure the workspace made at the old price, a showsheet made by hand (last night's scan has it), and the cut three days ago
    const cut = () => { const r = rowsFor(), row = r.properties[0], old = JSON.parse(JSON.stringify(row)); old.core.facts.price = { value: 2400000, source: 'DE', bySource: { DE: 2400000 } }; old.core.price = 2400000;
      const at = iso(NOW - 20 * 864e5); r.documents = [{ property_id: 'p1', tool: 'brochure', version: 1, built_from: PJ.builtFrom('brochure', {}, old, { photos: [] }), built_at: at, output: { name: 'brochure.pdf', url: 'https://drive.google.com/file/d/BR/view', madeAt: at, via: 'helper' } }];
      row.scan.pieces.showsheet[0].modified = iso(NOW - 30 * 864e5);
      r.changes.push({ id: 'cp', property_id: 'p1', at: iso(NOW - 3 * 864e5), field: 'price', old_value: 2400000, new_value: 2250000, source: 'DE' });
      row.milestones = Object.assign({}, row.milestones, { listedOn: ymd(NOW - 40 * 864e5) }); r.asana_tasks = [{ gid: 'po1', property_id: 'p1', kind: 'post', name: 'Just Listed', completed_at: iso(NOW - 10 * 864e5), fields: {} }]; return r; };
    // firstVisit: the page as a person meets it, every row shut (the other sections open everything first)
    const go = async (m, rows, o) => { const x = await open(browser, Object.assign({ path: LISTING, rows, firstVisit: true, members: m ? [m] : undefined }, o || {})); await settle(x.page); return x; };
    const lines = q => q.$$eval('#oldPrice li', e => e.map(l => l.textContent.replace(/[A-Z][a-z]{2} \d+(, \d{4})?/g, 'DAY'))), acts = q => q.$$eval('#oldPrice li button', e => e.map(b => b.dataset.oldpriceRow ? 'row ' + b.dataset.oldpriceRow : 'ask ' + b.dataset.oldpriceAsk));
    const LINES = ['Brochure, made DAYUpdate', 'Showsheet, saved DAY. We can\'t read its price.Look at it'];
    let x = await go(null, cut()), q = x.page;
    check('old price: the line, shut', [/^Price changed [A-Z][a-z]{2} \d+(, \d{4})?2 to check$/.test(await text(q, '#oldPrice .op-h')), await q.$eval('#fold-kit-oldprice', e => e.hidden)], [true, true]);
    await q.click('#oldPrice .op-h');
    check('old price: Matt: both, each to its own row', [await lines(q), await acts(q)], [LINES, ['row brochure', 'row showsheet']]);
    check('old price: the post that went out first, and the page asks whose each post is', [/1 social post went out before/.test(await text(q, '#oldPrice')), x.urls.some(u => /kind=eq\.post/.test(u) && /select=gid,property_id/.test(decodeURIComponent(u)))], [true, true]);
    check('old price: no price on it, and Matt isn\'t told to ask himself', /\$|2,?400|2,?250|ask Matt/.test(await text(q, '#oldPrice')), false);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/oldprice-owner.png', fullPage: true });
    await q.click('[data-oldprice-row="brochure"]'); await settle(q);
    check('old price: Update opens the brochure\'s row, on its button, and asks for nothing', [await q.$eval('#fold-kit-brochure', e => e.hidden), await q.evaluate(() => document.activeElement.dataset.build), x.writes, x.errors], [false, 'brochure', [], []]);
    await q.evaluate(() => GVC_JP.redraw()); await settle(q);
    check('old price: a redraw keeps it open', await q.$eval('#fold-kit-oldprice', e => e.hidden), false);
    await x.ctx.close();

    x = await go(OPS, cut()); q = x.page; await q.click('#oldPrice .op-h');
    check('old price: an ops manager has no Update on either of these: one is Matt\'s to make, one was made by hand', await acts(q), ['ask brochure', 'ask showsheet']);
    await q.click('[data-oldprice-ask="brochure"]'); await settle(q);
    check('old price: the ask is filled in and not sent', [await q.$eval('#askWhat', s => s.value), await q.$eval('[data-ask-new="1"]', b => b.getAttribute('aria-pressed')), await q.$eval('#askNote', n => n.value), x.writes, x.errors], ['brochure', 'true', 'New price.', [], []]);
    await q.fill('#askNote', 'My own words'); await q.click('[data-oldprice-ask="brochure"]'); await settle(q);
    check('old price: what was typed stays', await q.$eval('#askNote', n => n.value), 'My own words');
    await x.ctx.close();

    for (const m of [MKT, ADMIN]) { x = await go(m, cut()); await x.page.click('#oldPrice .op-h'); check('old price: ' + m.role + ' asks for both', [await acts(x.page), x.errors], [['ask brochure', 'ask showsheet'], []]); await x.ctx.close(); }
    x = await go(AGENT, cut()); check('old price: an agent has no line', [await x.page.$('#oldPrice'), x.errors], [null, []]); await x.ctx.close();

    const shown = async rows => { const y = await go(null, rows), r = await y.page.$eval('#oldPrice', e => e.hidden ? '' : e.querySelector('.op-h').textContent); await y.ctx.close(); return r; };
    const same = cut(); same.changes.pop(); same.documents = [];
    const sides = rowsFor(); sides.properties[0].match = { list: [{ key: 'M3', code: 'M3', text: 'x', values: { asana: 2300000, de: 2250000 } }], dismissed: {} };
    const gone = cut(); gone.documents = []; gone.properties[0].drive_folder = null; gone.properties[0].folder_state = 'unlinked';
    check('old price: no change, no line; the two sources; a folder that isn\'t there', [await shown(same), await shown(sides), (await shown(gone)).replace(/[A-Z][a-z]{2} \d+(, \d{4})?/, 'DAY')],
      ['', 'Elliman and Asana have different prices', 'Price changed DAYWe couldn\'t check the folder']);

    // a newer file that may only be a part of it: a scan that marks it keeps the old one on the line, and one from before the marks says it can't tell
    const beside = (o, marks) => { const r = cut(), s = r.properties[0].scan; r.documents = []; s.pieces.brochure = [{ name: 'brochure.pdf', modified: iso(NOW - 20 * 864e5), archived: false }, Object.assign({ name: 'logo.pdf', modified: iso(NOW - 864e5), archived: false }, o)]; if (marks) s.marks = 1; return r; };
    for (const [n, rows, want] of [['marked', beside({ work: true }, 1), 'Brochure, saved DAY. We can\'t read its price.Request a new one'], ['before the marks', beside(), 'Brochure. We can\'t tell if it has the new price.Request a new one'], ['a finished one', beside({}, 1), null]]) {
      x = await go(OPS, rows, { phone: true }); await x.page.click('#oldPrice .op-h');
      check('old price: last night\'s scan, a newer file beside the old brochure: ' + n, [(await lines(x.page)).find(l => /^Brochure/.test(l)) || null, x.errors], [want, []]); await x.ctx.close();
    }

    // the same home's rental, open and in the same folder: that newer file may be the rental's, so the sale's old one isn't called replaced. In a folder of its own, or rented, it changes nothing
    const pair = o => { const r = beside({}, 1), row = r.properties[0]; row.place_id = row.place_id || 'pl1'; r.properties.push(Object.assign({}, JSON.parse(JSON.stringify(row)), { id: 'p1r', slug: 'the-rental', kind: 'rental', side: 'list', stage: 'Live', de_listing_id: null, asana_gid: null, match: null }, o)); return r; };
    for (const [n, o, want] of [['in the same folder', {}, 'Brochure. We can\'t tell if it has the new price.Request a new one'], ['in a folder of its own', { drive_folder: 'GVC - New York/Elsewhere' }, null], ['already rented', { stage: 'Rented' }, null]]) {
      x = await go(OPS, pair(o)); await x.page.click('#oldPrice .op-h'); check('old price: the home\'s rental, ' + n, [(await lines(x.page)).find(l => /^Brochure/.test(l)) || null, x.errors], [want, []]); await x.ctx.close();
    }
    x = await go(OPS, cut(), { phone: true }); q = x.page; await q.click('#oldPrice .op-h');
    check('old price: phone', [await q.evaluate(() => document.documentElement.scrollWidth), await q.$$eval('#oldPrice button', e => e.filter(b => b.getBoundingClientRect().height < 44).length)], [375, 0]);
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/oldprice-phone.png', fullPage: true });
    await x.ctx.close();

    // the two sources: who can change the facts is taken to them
    x = await go(null, sides); q = x.page; await q.click('#oldPrice .op-h'); await q.click('[data-oldprice-facts]');
    check('old price: See the facts goes to Facts', [await q.evaluate(() => document.activeElement.textContent), /website uses Elliman's price/.test(await text(q, '#oldPrice'))], ['Facts', true]);
    await x.ctx.close();

    // the folder can't be read: with no scan to fall back on it says so, and the keyboard stays where it was
    for (const [what, drive, doc] of [['a read that fails', { web: true, refused: true }], ['a folder that is gone', { web: true, broken: true }], ['a folder that is gone, and a brochure we made', { web: true, broken: true }, true]]) {
      const dark = cut(); if (!doc) dark.documents = []; delete dark.properties[0].scan;
      x = await go(null, dark, { drive }); q = x.page;
      await q.waitForFunction(() => /We couldn't check the folder/.test((document.querySelector('#oldPrice') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
      check('old price: ' + what + ' is said', [/We couldn't check the folder/.test(await text(q, '#oldPrice')), await q.$eval('#oldPrice', e => e.hidden), (await lines(q)).length, x.errors], [true, false, doc ? 1 : 0, []]);
      await x.ctx.close();
    }

    // read live from Drive: the line is drawn again with the rows
    x = await go(null, cut(), { drive: { web: true } }); q = x.page; await openKit(q, 'brochure');
    check('old price: still one line after Drive is read', [await q.$$eval('#oldPrice', e => e.length), /^Price changed/.test(await text(q, '#oldPrice .op-h')), x.errors], [1, true, []]);
    await q.evaluate(f => { GVC_JP.drive.forget({ row: { drive_folder: f } }); GVC_JP.redraw(); document.querySelector('#oldPrice .op-h').focus(); }, cut().properties[0].drive_folder); await settle(q);
    check('old price: the keyboard stays on the line when the rows are drawn again', await q.evaluate(() => document.activeElement.className), 'op-h');
    await x.ctx.close();
  }

  await browser.close();
  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
