/* ============================================================
   Tests for helper/asana/posts.js and allow.keepPost — the 💬 Social Media
   project's posts, kept through the allowlist and counted per job.

   Plain Node:  node scripts/test-asana-posts.js
   ============================================================ */
'use strict';

const allow = require('../helper/asana/allow.js');
const P = require('../helper/asana/posts.js');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

/* ---------- keepPost: only what a count needs ---------- */
const raw = {
  gid: 'p1', name: '555 W59 PHC carousel', completed: true, completed_at: '2026-10-01T15:00:00Z', due_on: '2026-10-01',
  memberships: [{ project: { gid: 'social' }, section: { name: 'Posted/Scheduled' } }],
  custom_fields: [
    { name: '🏡2026 Properties', enum_value: { name: '555 W 59th PHC' } },
    { name: '🏡 2025 Properties', multi_enum_values: [{ name: 'Le Reve' }] },
    { name: 'Post Format', enum_value: { name: 'Carousel' } },
    { name: 'Production Stage', enum_value: { name: 'Completed' } },
    { name: 'Post Link', display_value: 'https://www.instagram.com/p/abc/' },
    { name: 'Likes & Reactions', number_value: 120 },
    { name: 'Hook', display_value: 'secret hook' },
    { name: 'Vendor', enum_value: { name: 'Five7 Media' } }
  ],
  notes: 'never kept'
};
const kept = allow.keepPost(raw, 'social');
check('keepPost: allowlisted keys only', Object.keys(kept), ['gid', 'name', 'completed', 'completedAt', 'dueOn', 'section', 'projectGid', 'tags', 'format', 'stage', 'link']);
check('keepPost: every year\'s property tag', kept.tags, ['555 W 59th PHC', 'Le Reve']);
check('keepPost: format, stage, link', [kept.format, kept.stage, kept.link], ['Carousel', 'Completed', 'https://www.instagram.com/p/abc/']);
check('keepPost: no figures, hooks, vendors or notes', JSON.stringify(kept).match(/120|secret|Five7|never kept/), null);
check('keepPost: a link that isn\'t https is dropped', allow.keepPost({ gid: 'x', custom_fields: [{ name: 'Post Link', display_value: 'javascript:alert(1)' }] }).link, null);
check('keepPost: no tag, no tags', allow.keepPost({ gid: 'y', custom_fields: [] }).tags, []);
check('POST_FIELDS asks for no notes', /notes|html/.test(allow.POST_FIELDS), false);

/* ---------- jobFor: the tag's street, and its unit when it names one ---------- */
const job = (id, address, unit, stage) => ({ id, label: address + (unit ? ', Residence ' + unit : ''), stage: stage === undefined ? 'Live' : stage, units: unit ? [unit] : [], core: { address, unit } });
const props = [
  job('phc', '555 W 59TH ST', 'PHC'), job('2e', '1050 Fifth', '2E'), job('13c', '1050 Park Ave', '13C'),
  job('6', '347 West Broadway', '6'), job('1819', '401 East 89th St', '18/19E'), job('wea', '565 West End Ave', '10E'),
  job('chapel', '40 Chapel Ln'), job('pheasant', '1006 Pheasant Ln'), job('10fl', '52 E4', '10FL'),
  job('a', '200 E 57', '17A'), job('b', '200 E 57', '9B'), job('nostage', '9 Old St', null, null)
];
const to = tag => { const j = P.jobFor(tag, props); return j ? j.id : null; };
check('jobFor: street and unit run together', to('555 W 59th PHC'), 'phc');
check('jobFor: lower-case unit', to('1050 Park Ave 13c'), '13c');
check('jobFor: "Fifth" spelt any way', to('1050 fifth 2E'), '2e');
check('jobFor: another unit in the same building never lands', to('1050 Fifth - 10C'), null);
check('jobFor: "6th Floor" is unit 6', to('347 W Broadway 6th Floor'), '6');
check('jobFor: "10th Floor" is unit 10FL', to('52 E 4th St 10th Floor'), '10fl');
check('jobFor: the line letter left off', to('401 e 89th 18/19'), '1819');
check('jobFor: no unit in the tag, one job on the street', to('565 West End Ave'), 'wea');
check('jobFor: a town after the comma', to('40 chapel lane, Wall'), 'chapel');
check('jobFor: "#204" on a house job with no unit', to('1006 Pheasant Ln #204, Wall NJ'), 'pheasant');
check('jobFor: two jobs on the street, the tag\'s unit picks', [to('200 E 57th St 17A'), to('200 E 57th St 9B')], ['a', 'b']);
check('jobFor: two jobs on the street and no unit: neither', to('200 E 57th St'), null);
check('jobFor: a development name names no job', to('Le Reve'), null);
check('jobFor: a job with no stage is never picked', to('9 Old St'), null);
// a place with two deals: the post stays on the place's lead deal (GVC_PLACES.lead); a purchase is never picked
const deal = (id, address, extra) => Object.assign(job(id, address, null), { kind: 'sale', place_id: 'pl-' + address, created_at: '2026-01-01T00:00:00Z' }, extra);
const toIn = (tag, list) => { const j = P.jobFor(tag, list); return j ? j.id : null; };
check('jobFor: a post stays linked at a place with a sale and a rental', toIn('40 Bay Rd', [deal('s', '40 Bay Rd'), deal('r', '40 Bay Rd', { kind: 'rental' })]), 's');
check('jobFor: a repeat listing: the live deal', toIn('41 Bay Rd', [deal('old', '41 Bay Rd', { stage: 'Sold' }), deal('new', '41 Bay Rd', { created_at: '2026-10-01T00:00:00Z' })]), 'new');
check('jobFor: a house with a purchase: the house', toIn('42 Bay Rd', [deal('buy', '42 Bay Rd', { side: 'buy', created_at: '2026-10-01T00:00:00Z' }), deal('house', '42 Bay Rd', { stage: 'Prep' })]), 'house');
check('jobFor: a purchase alone is never picked', toIn('43 Bay Rd', [deal('buy', '43 Bay Rd', { side: 'buy' })]), null);
check('jobFor: two deals on two places at the street stay unpicked', toIn('44 Bay Rd', [deal('a', '44 Bay Rd'), deal('b', '44 Bay Rd', { place_id: 'other' })]), null);
const devs = [{ id: 'lr', label: 'Le Reve' }, { id: 'op', label: 'Opus' }, { id: 'ca', label: 'Casa Avenida' }];
const toDev = tag => { const d = P.devFor(tag, devs); return d ? d.id : null; };
check('devFor: the name, any case', [toDev('Le Reve'), toDev('casa avenida')], ['lr', 'ca']);
check('devFor: the name inside a longer tag', toDev('Opus 77 Ridge Road'), 'op');
check('devFor: never part of a word', toDev('Opusville Lane'), null);
check('devFor: a street names no development', toDev('555 W 59th PHC'), null);

/* ---------- applyPosts: cached as kind post, gone posts lose their job ---------- */
(async () => {
  const writes = [];
  const client = {
    select: async (table, match) => table === 'properties' ? props : table === 'dev_projects' ? [{ id: 'lr', label: 'Le Reve' }, { id: 'op', label: 'Opus' }]
      : [{ gid: 'old', project_gid: 'social', property_id: 'a' }, { gid: 'olddev', project_gid: 'social', property_id: null, dev_project_id: 'lr' }, { gid: 'older', project_gid: 'social', property_id: null, dev_project_id: null }, { gid: 'p1', project_gid: 'social' }],
    upsert: async (table, rows, key) => { writes.push({ table, rows, key }); }
  };
  const posts = [kept, allow.keepPost({ gid: 'p2', name: 'Le Reve reel', memberships: [{ project: { gid: 'social' }, section: { name: 'In Production' } }],
    custom_fields: [{ name: '🏡2026 Properties', enum_value: { name: 'Le Reve' } }] }, 'social')];
  const r = await P.applyPosts({ client, posts, now: new Date('2026-10-23T12:00:00Z') });
  check('applyPosts: counts', [r.linked, r.unlinked], [2, []]);
  check('applyPosts: a post naming a development goes to it', [writes[0].rows[1].property_id, writes[0].rows[1].dev_project_id], [null, 'lr']);
  check('applyPosts: two upserts into asana_tasks on gid', writes.map(w => [w.table, w.key, w.rows.length]), [['asana_tasks', 'gid', 2], ['asana_tasks', 'gid', 2]]);
  check('applyPosts: the post row', writes[0].rows[0], { gid: 'p1', project_gid: 'social', kind: 'post', section: 'Posted/Scheduled', name: '555 W59 PHC carousel',
    fields: { tags: ['555 W 59th PHC', 'Le Reve'], format: 'Carousel', stage: 'Completed', link: 'https://www.instagram.com/p/abc/' },
    due_on: '2026-10-01', completed_at: '2026-10-01T15:00:00Z', last_seen: '2026-10-23T12:00:00.000Z', property_id: 'phc', dev_project_id: null });
  check('applyPosts: a post gone from the project loses its job or development, once', writes[1].rows, ['old', 'olddev'].map(gid => ({ gid, project_gid: 'social', kind: 'post', property_id: null, dev_project_id: null })));

  // a post that hasn't changed is not written again, as the database gives it back: keys in another order, times as +00:00
  {
    const turn = x => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).reverse().reduce((o, k) => { o[k] = x[k]; return o; }, {}) : x);
    const stored = writes[0].rows.map(x => turn(Object.assign({}, x, { fields: turn(x.fields), completed_at: x.completed_at && x.completed_at.replace('Z', '+00:00') })));
    const again = async cache => {
      const w = [];
      const out = await P.applyPosts({ client: { select: async t => (t === 'properties' ? props : t === 'dev_projects' ? [{ id: 'lr', label: 'Le Reve' }] : cache), upsert: async (t, x) => { w.push(...x.map(y => y.gid)); } }, posts, now: new Date('2026-10-23T12:30:00Z') });
      return [w, out.linked, out.rows.length];
    };
    check('applyPosts: nothing changed, nothing written, and the counts are the same', await again(stored), [[], 2, 2]);
    for (const [k, v] of [['section', 'Ready to Post'], ['name', 'x'], ['due_on', '2026-10-02'], ['completed_at', '2026-10-01T15:00:01+00:00'], ['property_id', null], ['dev_project_id', 'op'], ['fields', { tags: [] }]])
      check('applyPosts: a stored ' + k + ' that differs is written, that post alone', (await again([Object.assign({}, stored[0], { [k]: v }), stored[1]]))[0], ['p1']);
  }

  // a buyer's task that is in the Social Media project as well: never stored as a post, so its listing line keeps its Deal Side (a client's name can be in it)
  {
    const w = [], lines = [{ gid: 'p1', kind: 'listing', section: 'Active', fields: { 'Deal Side': 'List Side' } }], asked = [];
    const out = await P.applyPosts({ client: { select: async (t, m) => { if (t === 'asana_tasks') asked.push(m.kind); return t === 'properties' ? props : t === 'dev_projects' ? [{ id: 'lr', label: 'Le Reve' }] : lines.filter(x => x.kind === m.kind); }, upsert: async (t, x) => { w.push(...x.map(y => y.gid)); } }, posts, now: new Date('2026-10-23T12:30:00Z') });
    check('applyPosts: a listing project\'s task in this project is no post; the other is', [w, out.rows.map(r => r.gid), asked.sort()], [['p2'], ['p2'], ['listing', 'post']]);
    for (const [side, want] of [['List Side', ['p1', 'p2']], ['Buy Side', ['p2']], [null, ['p2']]]) {
      lines[0] = { gid: 'p1', kind: 'listing', section: 'Gone from Asana', ignored: true, fields: { 'Deal Side': side } };
      const r = await P.applyPosts({ client: { select: async (t, m) => t === 'properties' ? props : t === 'dev_projects' ? [] : lines.filter(x => x.kind === m.kind), upsert: async () => {} }, posts, now: new Date('2026-10-23T12:30:00Z') });
      check('applyPosts: one that left the listings is a post again only on our own side: ' + side, r.rows.map(x => x.gid), want);
    }
  }

  // a posted (completed) post stays with the listing it was made for; a new listing at the place never takes it (D166)
  {
    const rows = [deal('old', '41 Bay Rd', { stage: 'Sold', created_at: '2024-01-01T00:00:00Z' }), deal('new', '41 Bay Rd', { created_at: '2026-10-01T00:00:00Z' })];
    const go = async (list, cache, post) => {
      const asked = [], w = [];
      await P.applyPosts({ client: { select: async (t, m, cols) => { asked.push([t, cols]); return t === 'properties' ? list : t === 'dev_projects' ? [] : cache; }, upsert: async (t, r) => { w.push(...r); } },
        posts: [Object.assign({ gid: 'x', name: 'Post', projectGid: 'social', tags: ['41 Bay Rd'] }, post)], now: new Date('2026-10-23T12:00:00Z') });
      return { to: w[0].property_id, cols: asked.find(a => a[0] === 'asana_tasks')[1] };
    };
    const DONE = { completedAt: '2024-05-01T15:00:00Z' }, was = id => [{ gid: 'x', project_gid: 'social', property_id: id }];
    const kept1 = await go(rows, was('old'), DONE);
    check('applyPosts: a completed post stays with its own listing, and the read asks for it', [kept1.to, kept1.cols], ['old', 'gid,project_gid,kind,section,name,fields,due_on,completed_at,property_id,dev_project_id']);
    check('applyPosts: it stays even after its listing\'s address changes', (await go([Object.assign({}, rows[0], { label: '9 Other Rd', core: { address: '9 Other Rd', unit: null }, place_id: 'pl-9' }), rows[1]], was('old'), DONE)).to, 'old');
    check('applyPosts: an open post still goes to the lead deal', (await go(rows, was('old'), {})).to, 'new');
    check('applyPosts: a listing that is gone lets it go again', (await go([rows[1]], was('old'), { completedAt: '2026-10-05T15:00:00Z' })).to, 'new');
    check('applyPosts: a completed post with no listing never lands on a newer one', [(await go(rows, was(null), DONE)).to, (await go([rows[1]], [], DONE)).to], ['old', null]);
  }

  {   // a buyer's or tenant's task in the Social Media project, known only by the side it says itself (no listing line)
    const post = side => allow.keepPost({ gid: 'x', name: '41 Bay Rd (Sample Client)', memberships: [{ project: { gid: 'social' }, section: { name: 'Posted' } }],
      custom_fields: [{ name: '🏡2026 Properties', multi_enum_values: [{ name: '41 Bay Rd' }] }].concat(side ? [{ name: 'Deal Side', display_value: side }] : []) }, 'social');
    const put = async (side, cache) => { const w = [];
      await P.applyPosts({ client: { select: async (t, m) => (t === 'asana_tasks' && m.kind === 'post' ? cache : []), upsert: async (t, r) => { w.push(...r); } }, posts: [post(side)], now: new Date('2026-10-23T12:00:00Z') });
      return w.map(r => [r.gid, r.name, r.fields, r.property_id, r.dev_project_id]); };
    const old = [{ gid: 'x', project_gid: 'social', kind: 'post', name: '41 Bay Rd (Sample Client)', fields: { tags: ['41 Bay Rd'] }, property_id: 'p1', dev_project_id: null }];
    const blank = ['x', 'Asana task x', {}, null, null], hushed = [Object.assign({}, old[0], { name: 'Asana task x', fields: {}, property_id: null })];
    for (const side of ['Buy Side', 'Buy (Direct)', 'Tenant']) check('applyPosts: a ' + side + ' task is no post: not stored, a stored one loses its name, once', [await put(side, []), await put(side, old), await put(side, hushed)], [[], [blank], []]);
    check('applyPosts: one of our side, or with no side, is a post by its name', [(await put('List Side', []))[0][1], (await put('', hushed))[0][1]], ['41 Bay Rd (Sample Client)', '41 Bay Rd (Sample Client)']);
  }

  let routines = null;
  await P.readPosts({ get: async (path, q) => { routines = q.opt_fields; return [
    { gid: 'r1', name: 'Daily Instagram Engagement', memberships: [{ section: { name: 'Tasks & Routines' } }] },
    { gid: 'r2', name: 'A post', memberships: [{ section: { name: 'Ready to Post' } }] }]; } }, 'social').then(rows => {
    check('readPosts: routines left out', rows.map(x => x.gid), ['r2']);
  });
  check('readPosts: asks with POST_FIELDS', routines, allow.POST_FIELDS);

  if (failures.length) {
    console.log(pass + ' passed, ' + failures.length + ' failed\n');
    failures.forEach(f => console.log('  FAIL ' + f));
    process.exit(1);
  }
  console.log(pass + ' passed');
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
