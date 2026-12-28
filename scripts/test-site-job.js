/* The team website's daily run (helper/site/job.js), against a made-up site held in memory. Nothing live is read or written.
   node scripts/run-tests.js test-site-job.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const J = require('../helper/site/job.js'), S = require('../helper/site/framer.js');
const { due } = require('../helper/schedule.js'), R = require('../helper/runner.js');
let pass = 0, fail = 0;
const check = (n, g, w) => { if (JSON.stringify(g) === JSON.stringify(w)) pass++; else { fail++; console.log(n + '\n      expected ' + JSON.stringify(w) + '\n      got      ' + JSON.stringify(g)); } };
const NOW = new Date('2026-01-05T15:00:00Z');

/* one listing on Elliman, none yet on the site */
const row = n => ({ de_listing_id: '100000' + n, kind: 'sale', feed: 'featured', last_seen: '2026-01-05T14:00:00Z', gvc_listed: true, ignored: false, property_id: null,
  raw: { street: n + ' Test St', city: 'New York', state: 'NY', status: 'Active', price: 900000, beds: 2, baths: 1, cover: 'https://example.com/a.jpg', listingUrl: 'https://www.elliman.com/listing/x/100000' + n } });
const client = { select: async t => (t === 'de_listings' ? [row(1), row(2)] : []) };

function site(o) {
  o = o || {};
  const kind = { 'Property Category': 'collectionReference', 'Property Type': 'collectionReference', 'Neighborhood': 'collectionReference', 'Price Point': 'enum', 'Bedroom Count': 'enum',
    'Thumbnail Image': 'image', 'Large Thumbnail Image': 'image', 'Douglas Elliman Listing': 'link', 'Date': 'date' }, cases = { 'Price Point': ['Up to $1M'], 'Bedroom Count': ['2'] };
  const fields = Object.values(S.F).concat(S.FEATURES).map(n => ({ id: n, name: n, type: kind[n] || (S.FEATURES.includes(n) ? 'boolean' : 'string'), collectionId: 'c:' + n, cases: (cases[n] || []).map(c => ({ id: c, name: c })) }));
  const list = (n, names) => ({ id: 'c:' + n, name: n, getFields: async () => [{ id: 't', type: 'string' }], getItems: async () => names.map(x => ({ id: x, fieldData: { t: { value: x } } })) });
  const f = { log: [], changed: o.changed || [], versions: o.versions || ['old'], live: 'old', page: 'Nov 6', items: [{ id: 'i1', slug: '1-test-st-new-york', fieldData: Object.fromEntries(Object.entries({ Title: '1 Test St', Location: 'New York, NY', Price: '$900,000', Bedrooms: '2', Bathrooms: '1', 'Thumbnail Image': 'x', 'Douglas Elliman Listing': row(1).raw.listingUrl }).map(([k, value]) => [k, { value }])) }] };
  const homes = { id: 'p', name: 'Property', getFields: async () => fields, getItems: async () => f.items.map(i => Object.assign({ setAttributes: async a => { Object.assign(i.fieldData, a.fieldData); f.changed.push('/properties/' + i.slug); } }, i)),
    addItems: async a => { if (o.lost) return; a.forEach(x => { f.items.push(Object.assign({ id: 'n' + x.slug }, x)); f.changed.push('/properties/' + x.slug); }); f.log.push('add'); }, removeItems: async () => f.log.push('remove') };
  return Object.assign(f, {
    getProjectInfo: async () => ({ name: o.name || 'GVC' }), getCollections: async () => [homes, list('Property Category', ['Resale']), list('Property Type', []), list('Neighborhood', ['New York City'])],
    getChangedPaths: async () => ({ added: f.changed.slice(), removed: [], modified: [] }),
    getPublishInfo: async () => ({ production: { deploymentTime: f.versions.indexOf(f.live) }, staging: { deploymentTime: f.versions.length - 1 } }),
    listDeployments: async function* () { yield { id: f.versions[f.versions.length - 1] }; },
    publish: async () => { f.log.push('publish'); f.versions.push('v' + f.versions.length); f.changed.length = 0; f.polls = 0; return { deployment: { id: f.versions[f.versions.length - 1] } }; },
    getDeployment: async id => ({ id, status: f.polls++ < 2 ? 'optimizing' : o.failed ? 'failed' : 'ready' }),
    getDeploymentIssues: async function* () { yield { severity: o.fault ? 'error' : 'warning', message: 'a broken link.' }; },
    deploy: async id => { f.log.push('deploy'); if (o.nowhere) return []; f.live = id; f.page = id; return [{ hostname: 'www.gvcrealestateteam.com' }]; },
    disconnect: async () => f.log.push('closed')
  });
}
const home = (key) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-site-')); if (key !== false) fs.writeFileSync(path.join(d, 'framer.json'), '\uFEFF' + JSON.stringify(key || { site: 'k-site', copy: 'k-copy' })); return d; };
const go = (f, h, more) => J.run(Object.assign({ client, home: h, now: NOW, log: () => {}, pause: async () => {}, open: (id, k) => { f.opened = [id, k]; return S.open(id, k, async () => f); }, look: async () => '<!-- Published ' + f.page + ' -->' }, more)).then(r => r, e => ({ threw: e.message }));
const st = h => JSON.parse(fs.readFileSync(path.join(h, 'site-run.json'), 'utf8'));

(async () => {
  let f = site(), h = home(), r = await go(f, h);
  check('a whole run: written, prepared, put live and seen live, then closed', [r.ok, r.added, r.published, f.log, f.opened], [true, 1, 'v1', ['add', 'publish', 'deploy', 'closed'], [S.SITE, 'k-site']]);
  check('what it did is remembered', [st(h).day, st(h).left, st(h).version, st(h).live], ['2026-01-05', [], 'v1', 'v1']);
  check('once a New York day', [(await go(f, h)).skipped, f.log.length], ['Already run today.', 4]);
  f.log.length = 0; r = await go(f, h, { now: new Date('2026-01-06T15:00:00Z') });
  check('the next day, with nothing new: nothing is written or published', [r.ok, r.added, f.log], [true, 0, ['closed']]);

  f = site({ changed: ['/about'] }); r = await go(f, home());
  check('someone\'s waiting edits stop it, by name, before any write', [/waiting in Framer: added \/about/.test(r.aborted), f.log], [true, ['closed']]);
  f = site({ versions: ['old', 'theirs'] }); h = home(); r = await go(f, h);
  check('so does a version on the test address only', [/holds a version.*theirs/.test(r.aborted), f.log], [true, ['closed']]);
  check('a person\'s yes to that version, and to no other, lets it on', [(await go(site({ versions: ['old', 'theirs'] }), home(), { staged: 'other' })).ok, (await go(f, home(), { staged: 'theirs' })).ok], [false, true]);

  f = site({ lost: true }); r = await go(f, home());
  check('a list that doesn\'t match what was written is never published', [/doesn't match/.test(r.threw), f.log], [true, ['closed']]);
  for (const [n, o, says] of [['a version Framer can\'t prepare', { failed: true }, /could not prepare/], ['a version with a fault', { fault: true }, /a broken link/]]) {
    f = site(o); r = await go(f, home()); check(n + ' never reaches the real address', [says.test(r.threw), f.log, f.live], [true, ['add', 'publish', 'closed'], 'old']);
  }
  const bad = { failed: true }; f = site(bad); h = home(); await go(f, h); bad.failed = false; f.log.length = 0; r = await go(f, h, { now: new Date('2026-01-06T15:00:00Z') });
  check('the next day it tries again to publish what it had written', [r.ok, f.log, f.live], [true, ['publish', 'deploy', 'closed'], 'v2']);
  r = await go(site({ nowhere: true }), home()); check('a move that didn\'t reach the real address is said', /did not put/.test(r.threw), true);
  f = site(); r = await go(f, home(), { look: async () => '<!-- Published Nov 6 -->' }); check('a real address still showing the old version is said', /still shows the old/.test(r.threw), true);

  f = site(); h = home(); r = await go(f, h, { only: 'look' }); check('look writes nothing and leaves no record', [r.ok, f.log, fs.existsSync(path.join(h, 'site-run.json'))], [true, ['closed'], false]);
  f = site(); h = home(); r = await go(f, h, { only: 'write', byHand: true }); check('write stops before publishing, and says what is waiting', [r.waiting, f.log], [['added /properties/2-test-st-new-york'], ['add', 'closed']]);
  f.log.length = 0; r = await go(f, h, { byHand: true }); check('...and the run after it publishes just that', [r.ok, f.log], [true, ['publish', 'deploy', 'closed']]);
  f = site(); h = home(); await go(f, h, { only: 'write', byHand: true }); f.changed.push('/about'); r = await go(f, h, { byHand: true }); check('...unless someone has edited a page since', [/\/about/.test(r.aborted), f.log], [true, ['add', 'closed', 'closed']]);
  f = site({ name: 'GVC - Test copy' }); r = await go(f, home(), { only: 'copy' }); check('the test copy is opened with its own key and never published', [f.opened, f.log], [[S.COPY, 'k-copy'], ['add', 'closed']]);

  check('no key, or a file with no key in it, says so and never prints what is there', await Promise.all([false, { site: ' ' }, { sites: 'secret' }].map(async k => { const x = await go(site(), home(k)); return [/framer\.json is missing/.test(x.threw), /secret/.test(x.threw)]; })), [[true, false], [true, false], [true, false]]);
  h = home(); const jobs = () => Object.keys(R.siteJobs({ home: h }, client)), was = jobs(); fs.writeFileSync(path.join(h, 'site-on.json'), '{"on":true}');
  check('the daily job exists only with its key and its switch', [was, jobs(), Object.keys(R.siteJobs({ home: home(false) }, client))], [[], ['site'], []]);
  const at = t => new Date('2026-10-20T' + t), last = { de: at('07:00:05'), scan: at('02:00:05'), backup: at('02:30:05'), site: new Date('2026-10-19T07:30:05') };
  check('it is due at 7:30, after the Elliman read, and only when asked for', [due(at('07:29:00'), last, { site: true }), due(at('07:31:00'), last, { site: true }), due(at('07:31:00'), last, {})], [[], ['site'], []]);
  console.log('site job: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
