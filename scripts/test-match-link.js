/* ============================================================
   Tests for "Link by hand" on the Match page (assets/js/match-link.js,
   tune-up A): which jobs the picker offers, what it refuses, and exactly
   what each save writes, against a fake REST call (never the real database).

   Plain Node:  node scripts/test-match-link.js
   ============================================================ */
'use strict';

const L = require('../assets/js/match-link.js');
const A = require('../assets/js/address-aliases.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* a fake of GVC_PROPS: call(path, opts) answers from `answers` (first match on method + path start), records every call */
function fakeApi(answers, signedIn) {
  const calls = [];
  return {
    calls,
    signedIn: () => signedIn !== false,
    call: (p, o) => {
      o = o || {};
      const method = o.method || 'GET';
      calls.push([method, p, o.body ? JSON.parse(o.body) : null, o.prefer || null]);
      const a = (answers || []).find(x => x[0] === method && p.indexOf(x[1]) === 0);
      if (!a) return Promise.resolve(null);
      const v = typeof a[2] === 'function' ? a[2]() : a[2];
      if (v instanceof Error) return Promise.reject(v);
      return Promise.resolve(v);
    }
  };
}
const httpError = (status, msg) => { const e = new Error(msg); e.status = status; return e; };

const ROWS = [
  { id: 'p1', kind: 'sale', market: 'NJ', stage: 'Live', version: 4, core: { address: '1006 Pheasant Ln, Wall' } },
  { id: 'p2', kind: 'sale', market: 'NJ', stage: 'Prep', version: 1, core: { address: '12 Sample Lane' } },
  { id: 'p3', kind: 'rental', market: 'NJ', stage: 'Live', version: 1, core: { address: '1006 Pheasant Lane', unit: '3' }, de_listing_id: '8001', asana_gid: '7001' },
  { id: 'p4', kind: 'sale', market: 'NYC', stage: 'Live', version: 1, core: { address: '52 E4', unit: '10FL' } },
  { id: 'p5', kind: 'sale', market: 'NJ', stage: 'Archived', version: 1, core: { address: '1006 Pheasant Ln' } },
  { id: 'p6', kind: null, market: 'NJ', stage: 'Live', version: 1, core: { address: '3 Kindless Ct' } }
];
const nameOf = r => r.core.address + (r.core.unit ? ' ' + r.core.unit : '');
const DE = { type: 'de', id: '9201', kind: 'sale', market: 'NJ', street: '1006 PHEASANT LN', unit: '204' };
const AS = { type: 'asana', gid: '1600', name: '52 E4 - 10', market: 'NYC' };

(async () => {
  /* ---------- the picker's list ---------- */
  let c = L.candidates(ROWS, DE, A, nameOf);
  check('picker: same market, same street first, then the rest, each by name; Archived left out', [c.same.map(r => r.id), c.rest.map(r => r.id)], [['p3', 'p1'], ['p2', 'p6']]);
  c = L.candidates(ROWS, AS, A, nameOf);
  check('picker: an Asana task matches on the street in its name', [c.same.map(r => r.id), c.rest.map(r => r.id)], [['p4'], []]);
  c = L.candidates(ROWS, { type: 'de', id: '9101', kind: null, market: null, street: null, unit: null }, A, nameOf);
  check('picker: no market or street known: every open job, by name', [c.same.map(r => r.id), c.rest.map(r => r.id)], [[], ['p3', 'p1', 'p2', 'p6', 'p4']]);
  check('picker: search narrows by name, ignoring case', L.filter(ROWS.slice(0, 4), 'pheasant', nameOf).map(r => r.id), ['p1', 'p3']);

  /* ---------- refusals, in plain words ---------- */
  check('refuse: the job already has a different DE listing', L.refusal(ROWS[2], Object.assign({}, DE, { kind: 'rental' })),
    'That listing is already linked to DE listing 8001. A listing has only one.');
  check('refuse: a sale DE listing never links to a rental job', L.refusal(Object.assign({}, ROWS[2], { de_listing_id: null }), DE),
    'This DE listing is a sale and yours is a rental, so they can\'t be linked.');
  check('allow: a job with no kind takes either', L.refusal(ROWS[5], DE), null);
  check('allow: a DE listing whose kind is unknown', L.refusal(Object.assign({}, ROWS[2], { de_listing_id: null }), Object.assign({}, DE, { kind: null })), null);
  check('refuse: the job already has a different Asana task', L.refusal(ROWS[2], AS), 'That listing is already linked to another Asana task. A listing has only one.');
  check('allow: Asana has no sale/rental rule', L.refusal(Object.assign({}, ROWS[2], { asana_gid: null }), AS), null);
  check('allow: the same link again', L.refusal(ROWS[2], { type: 'asana', gid: '7001' }), null);

  /* ---------- linking a DE listing ---------- */
  let api = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p1', version: 5 }]], ['PATCH', '/rest/v1/de_listings', [{ de_listing_id: '9201' }]]]);
  await L.linkTo(api, ROWS[0], DE);
  check('link DE: three writes, in order', api.calls.map(x => x[0] + ' ' + x[1]), [
    'PATCH /rest/v1/properties?id=eq.p1&version=eq.4', 'PATCH /rest/v1/de_listings?de_listing_id=eq.9201', 'POST /rest/v1/changes']);
  check('link DE: the job gets the DE id (versioned, row returned)', [api.calls[0][2], api.calls[0][3]], [{ de_listing_id: '9201' }, 'return=representation']);
  check('link DE: the DE listing gets the job', api.calls[1][2], { property_id: 'p1' });
  check('link DE: one change row, source Matt', api.calls[2][2],
    { property_id: 'p1', field: 'de_listing_id', old_value: null, new_value: '9201', note: 'Linked to DE by hand', source: 'Matt' });

  api = fakeApi([['PATCH', '/rest/v1/properties', []]]);
  let err = null;
  try { await L.linkTo(api, ROWS[0], DE); } catch (e) { err = e; }
  check('link DE: version conflict, plain words, nothing else written', [err && err.message, err && !!err.conflict, api.calls.length],
    ['Someone changed this listing meanwhile. Reload the page and link it again.', true, 1]);

  api = fakeApi([['PATCH', '/rest/v1/properties', httpError(409, 'A property already exists at that address.')]]);
  err = null;
  try { await L.linkTo(api, ROWS[0], DE); } catch (e) { err = e; }
  check('link DE: another job holds the DE id: said so, nothing else written', [err && err.message, api.calls.length],
    ['Another listing is already linked to this DE listing. Reload the page to see it.', 1]);

  /* decision 43: a role the database refuses gets one plain sentence, never the database's own words */
  for (const [what, e] of [['the guard\'s sentence', httpError(400, 'Only the owner, admins and ops managers can change a listing\'s details.')],
    ['not allowed', httpError(400, 'not allowed')], ['a row-level refusal', httpError(403, 'new row violates row-level security policy for table "properties"')]]) {
    api = fakeApi([['PATCH', '/rest/v1/properties', e]]);
    err = null;
    try { await L.linkTo(api, ROWS[0], DE); } catch (x) { err = x; }
    check('link DE: refused for the role (' + what + '): the plain sentence, nothing else written', [err && err.message, api.calls.length],
      ['Only the owner, admins and ops managers can change this.', 1]);
  }
  api = fakeApi([['PATCH', '/rest/v1/properties', httpError(500, 'connection lost')]]);
  err = null;
  try { await L.linkTo(api, ROWS[0], DE); } catch (x) { err = x; }
  check('link DE: any other failure keeps its own words', err && err.message, 'connection lost');

  api = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p1' }]], ['POST', '/rest/v1/changes', httpError(500, 'connection lost')]]);
  err = null;
  try { await L.linkTo(api, ROWS[0], DE); } catch (e) { err = e; }
  check('link DE: the log fails after the link saved: Linked, nothing to redo', [err && /^Linked, but/.test(err.message), err && /nothing to redo/.test(err.message), err && !!err.linked],
    [true, true, true]);

  api = fakeApi([], true);
  err = null;
  try { await L.linkTo(api, ROWS[2], Object.assign({}, DE, { kind: 'rental' })); } catch (e) { err = e; }
  check('link DE: a refused link writes nothing', [err && err.message, api.calls.length], ['That listing is already linked to DE listing 8001. A listing has only one.', 0]);

  api = fakeApi([], false);
  err = null;
  try { await L.linkTo(api, ROWS[0], DE); } catch (e) { err = e; }
  check('link DE: signed out: nothing written', [err && err.message, api.calls.length], ['Sign in first.', 0]);

  /* ---------- linking an Asana task ---------- */
  api = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p4' }]], ['PATCH', '/rest/v1/asana_tasks', [{ gid: '1600' }]]]);
  await L.linkTo(api, ROWS[3], AS);
  check('link Asana: three writes, in order', api.calls.map(x => x[0] + ' ' + x[1]), [
    'PATCH /rest/v1/properties?id=eq.p4&version=eq.1', 'PATCH /rest/v1/asana_tasks?gid=eq.1600', 'POST /rest/v1/changes']);
  check('link Asana: the job gets the gid, the task gets the job', [api.calls[0][2], api.calls[1][2]], [{ asana_gid: '1600' }, { property_id: 'p4' }]);
  check('link Asana: one change row', api.calls[2][2],
    { property_id: 'p4', field: 'asana_gid', old_value: null, new_value: '1600', note: 'Linked to Asana by hand', source: 'Matt' });
  api = fakeApi([['PATCH', '/rest/v1/properties', httpError(409, 'x')]]);
  err = null;
  try { await L.linkTo(api, ROWS[3], AS); } catch (e) { err = e; }
  check('link Asana: another job holds the gid', err && err.message, 'Another listing is already linked to this Asana task. Reload the page to see it.');

  /* ---------- Not ours / Ignore ---------- */
  api = fakeApi([['PATCH', '/rest/v1/de_listings', [{ de_listing_id: '9201', property_id: null }]]]);
  await L.setAside(api, DE);
  check('not ours: ignored = true, no change row without an owner', api.calls.map(x => [x[0] + ' ' + x[1], x[2]]),
    [['PATCH /rest/v1/de_listings?de_listing_id=eq.9201', { ignored: true }]]);
  api = fakeApi([['PATCH', '/rest/v1/asana_tasks', [{ gid: '1600', property_id: null, pitch_id: null, dev_project_id: null }]]]);
  await L.setAside(api, AS);
  check('ignore: ignored = true, no change row without an owner', api.calls.map(x => [x[0] + ' ' + x[1], x[2]]),
    [['PATCH /rest/v1/asana_tasks?gid=eq.1600', { ignored: true }]]);
  api = fakeApi([['PATCH', '/rest/v1/asana_tasks', [{ gid: '1600', property_id: null, pitch_id: 'q1', dev_project_id: null }]]]);
  await L.setAside(api, AS);
  check('ignore: a change row when the task has an owner', api.calls[1] && [api.calls[1][0] + ' ' + api.calls[1][1], api.calls[1][2]],
    ['POST /rest/v1/changes', { pitch_id: 'q1', field: null, old_value: null, new_value: null, note: 'Asana task 52 E4 - 10 ignored on the Match page', source: 'Matt' }]);
  api = fakeApi([['PATCH', '/rest/v1/de_listings', [{ de_listing_id: '9201', property_id: 'p9' }]]]);
  await L.setAside(api, DE);
  check('not ours: a change row when the listing has an owner', api.calls[1] && api.calls[1][2],
    { property_id: 'p9', field: null, old_value: null, new_value: null, note: 'DE listing 9201 marked not ours on the Match page', source: 'Matt' });
  api = fakeApi([['PATCH', '/rest/v1/asana_tasks', []]]);
  err = null;
  try { await L.setAside(api, AS); } catch (e) { err = e; }
  check('ignore: a task the workspace has no copy of: said so', err && err.message, 'The workspace has no copy of this Asana task yet. Wait for the next Asana sync, then try again.');
  api = fakeApi([['PATCH', '/rest/v1/asana_tasks', []]]);
  err = null;
  try { await L.setAside(api, AS, true); } catch (e) { err = e; }
  check('ignore: somebody who isn\'t given a buyer\'s task is told who can', err && err.message, 'Only ops or an admin can ignore this one: in Asana it isn\'t on our side of a deal.');
  api = fakeApi([], false);
  err = null;
  try { await L.setAside(api, DE); } catch (e) { err = e; }
  check('not ours: signed out: nothing written', [err && err.message, api.calls.length], ['Sign in first.', 0]);

  /* ---------- tune-ups 3: Link Asana / Link DE from the job ---------- */
  const NOWS = new Date().toISOString(), OLD = new Date(Date.now() - 60 * 864e5).toISOString();
  const DEL = [
    { de_listing_id: '9201', feed: 'featured', kind: 'sale', raw: { street: '1006 PHEASANT LN', unit: '204', city: 'Wall', status: 'Pending' }, last_seen: NOWS },
    { de_listing_id: '9202', feed: 'featured', kind: 'rental', raw: { street: '1006 PHEASANT LN', unit: '9' }, last_seen: NOWS },
    { de_listing_id: '9203', feed: 'transactions', kind: 'sale', gvc_listed: false, raw: { street: '5 Other St' }, last_seen: NOWS },
    { de_listing_id: '9204', feed: 'featured', kind: 'sale', raw: { street: '5 Other St' }, last_seen: NOWS, property_id: 'p9' },
    { de_listing_id: '9205', feed: 'featured', kind: 'sale', raw: { street: '7 Stale Rd' }, last_seen: OLD },
    { de_listing_id: '9206', feed: 'transactions', kind: 'sale', gvc_listed: true, raw: { street: '2 Sold Ave' }, last_seen: NOWS },
    { de_listing_id: '9207', feed: 'featured', kind: 'sale', raw: { street: '3 Ignored Pl' }, last_seen: NOWS, ignored: true }];
  check('from the job, DE: same kind, recent, featured or the team\'s, free, same street first',
    L.jobCandidates(ROWS[0], 'de', DEL, A).map(c => [c.link.id, c.same]), [['9201', true], ['9206', false]]);
  const TASKS = [{ gid: '1', kind: 'listing', side: 'List Side', name: 'Pheasant Ln 204' }, { gid: '2', kind: 'listing', side: 'List Side', name: '1006 Pheasant Ln, Wall', property_id: 'p1' },
    { gid: '3', kind: 'listing', side: 'List Side', name: 'Taken', property_id: 'p2' }, { gid: '4', kind: 'dev', name: 'A dev task' }, { gid: '5', kind: 'listing', side: 'List Side', name: 'Ignored', ignored: true }];
  check('job picker: a task marked "[Duplicate]" is never offered', L.jobCandidates(ROWS[0], 'asana', ['1006 Pheasant Ln', '[Duplicate] 1006 Pheasant Ln', '1006 Pheasant Ln [ DUPLICATE ]', '1006 Pheasant Ln - Duplicate Key']
    .map((name, i) => ({ gid: 'd' + i, kind: 'listing', side: 'List Side', name, section: 'Active', property_id: null, ignored: false })), A).map(c => c.link.gid).sort(), ['d0', 'd3']);
  check('from the job, Asana: the same house number comes before the rest', L.jobCandidates({ id: 'u', label: '12 Elm Ln (House 1)', market: 'NJ', core: {} }, 'asana',
    ['10 Mitchell Pl', '112 Elm Ln', '12 Elm Avenue (House 1)'].map((name, i) => ({ gid: 'n' + i, kind: 'listing', side: 'Landlord', name })), A).map(c => c.link.gid)[0], 'n2');
  const tc = L.jobCandidates(Object.assign({}, ROWS[0], { asana_gid: '2' }), 'asana', TASKS, A);
  check('from the job, Asana: listing tasks not another job\'s; the linked one first', tc.map(c => [c.link.gid, c.current]), [['2', true], ['1', false]]);
  check('from the job, Asana: a buyer\'s or a tenant\'s task is never offered, nor one with no Deal Side or one not known', L.jobCandidates(ROWS[0], 'asana', ['Buy Side', 'Buy (Direct)', 'Tenant', null, '', undefined, 'Odd', 'List Side', 'List (Direct)', 'Direct', 'Both Sides', 'Landlord']
    .map((side, i) => ({ gid: 's' + i, kind: 'listing', name: '1006 Pheasant Ln', side })), A).map(c => c.link.gid).sort(), ['s10', 's11', 's7', 's8', 's9']);
  for (const replace of [false, true]) { const a = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p4' }]]]), no = await L.linkTo(a, ROWS[3], Object.assign({ theirs: true }, AS), { replace }).then(() => 'linked', e => e.message);
    check('a line for a buyer\'s or a tenant\'s task can\'t be linked, and nothing is sent' + (replace ? ', relinking too' : ''), [no, a.calls.length], ['That task isn\'t on our side of the deal in Asana, so it can\'t be linked to a listing.', 0]); }
  api = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p3', version: 2 }]]]);
  await L.linkTo(api, ROWS[2], { type: 'de', id: '9202', kind: 'rental' }, { replace: true });
  check('relink DE: the job, then the old listing lets go, then the new one, then the log', api.calls.map(x => x[0] + ' ' + x[1].split('?')[0] + (x[1].indexOf('8001') !== -1 ? ' (old)' : '')),
    ['PATCH /rest/v1/properties', 'PATCH /rest/v1/de_listings (old)', 'PATCH /rest/v1/de_listings', 'POST /rest/v1/changes']);
  check('relink DE: the old listing only if it still points at this job; the log says Relinked', [api.calls[1][1].indexOf('property_id=eq.p3') !== -1, api.calls[1][2], api.calls[3][2].note],
    [true, { property_id: null }, 'Relinked to DE by hand']);

  api = fakeApi([['PATCH', '/rest/v1/properties', [{ id: 'p3', version: 2 }]]]);
  const tied = Object.assign({}, ROWS[2], { de_listing_id: '8001', de_stage: 'Sold', de: { closePrice: 7, closeDate: '2026-01-02' }, core: { closePrice: 7, closeDate: '2026-03-03', price: 5, beds: 2, listingUrl: 'https://www.elliman.com/x/8001',
    facts: { price: { value: 5, source: 'DE', bySource: { DE: 5, Asana: 4 } }, beds: { value: 2, source: 'DE', bySource: { DE: 2 } } } } });
  await L.untie(api, tied);
  const ub = api.calls[0][2];
  check('unlink from Elliman: the link, its snapshot, status and stage all go', [ub.de_listing_id, ub.de, ub.de_status, ub.de_stage], [null, null, null, null]);
  check('unlink from Elliman: its facts and link go, the next source shows, and the pair is remembered', [ub.core.price, ub.core.beds, ub.core.listingUrl, ub.core.notDe, ub.core.closePrice, ub.core.closeDate], [4, undefined, undefined, ['8001'], undefined, '2026-03-03']);
  check('unlink from Elliman: then the listing lets go and it is logged', [api.calls[1][2], api.calls[2][2].note, tied.core.price], [{ property_id: null }, 'Unlinked from DE by hand', 5]);

  /* ---------- stage 10, Task 9: a calendar showing linked to a listing ---------- */
  check('showing picker: the same candidates, by the location\'s street (the market\'s listings, same street first)',
    (c => [c.same.map(r => r.id), c.rest.map(r => r.id)])(L.candidates(ROWS, { type: 'showing', market: 'NJ', name: '1006 Pheasant Ln' }, A, nameOf)), [['p3', 'p1'], ['p2', 'p6']]);
  api = fakeApi([['POST', '/rest/v1/rpc/link_showing', null]]);
  const lr = await L.linkShowing(api, 'e1', ROWS[0]);
  check('link_showing: one RPC call with the event and the deal', [api.calls, lr.id], [[['POST', '/rest/v1/rpc/link_showing', { p_event: 'e1', p_property: 'p1' }, null]], 'p1']);
  api = fakeApi([['POST', '/rest/v1/rpc/link_showing', httpError(403, 'permission denied for function link_showing')]]);
  check('link_showing: a refusal for the role is the one plain sentence', await L.linkShowing(api, 'e1', ROWS[0]).then(() => 'saved', e => [e.message, e.status]), ['Only the owner, admins and ops managers can change this.', 403]);
  api = fakeApi([['POST', '/rest/v1/rpc/link_showing', httpError(500, 'connection lost')]]);
  check('link_showing: any other failure keeps its own words', await L.linkShowing(api, 'e1', ROWS[0]).then(() => 'saved', e => e.message), 'connection lost');
  api = fakeApi([], false);
  check('link_showing: signed out writes nothing', [await L.linkShowing(api, 'e1', ROWS[0]).then(() => 'saved', e => e.message), api.calls], ['Sign in first.', []]);

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
