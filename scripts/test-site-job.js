/* The team website's daily run (helper/site/job.js), against a made-up site held in memory. Nothing live is read or written.
   node scripts/run-tests.js test-site-job.js */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const J = require('../helper/site/job.js'), S = require('../helper/site/framer.js');
const { due } = require('../helper/schedule.js'), R = require('../helper/runner.js');
let pass = 0, fail = 0;
process.on('exit', c => { if (!c && !done) { console.log('the test stopped before its end'); process.exitCode = 1; } });
let done = false;
const check = (n, g, w) => { if (JSON.stringify(g) === JSON.stringify(w)) pass++; else { fail++; console.log(n + '\n      expected ' + JSON.stringify(w) + '\n      got      ' + JSON.stringify(g)); } };
const NOW = new Date(2026, 0, 5, 12);   // noon on this computer's clock

/* one listing on Elliman, none yet on the site */
const row = n => ({ de_listing_id: '100000' + n, kind: 'sale', feed: 'featured', last_seen: '2026-01-05T14:00:00Z', gvc_listed: true, ignored: false, property_id: null,
  raw: { street: n + ' Test St', city: 'New York', state: 'NY', status: 'Active', price: 900000, beds: 2, baths: 1, cover: 'https://example.com/a.jpg', listingUrl: 'https://www.elliman.com/listing/x/100000' + n } });
const asked = {};   // the columns each read asks for
const client = { select: async (t, w, cols) => { asked[t] = cols; return t === 'de_listings' ? [row(1), row(2)] : []; } };
const another = { client: { select: async t => (t === 'de_listings' ? [row(1), row(2), row(3)] : []) } };   // the next day Elliman has one more

function site(o) {
  o = o || {};
  const kind = { 'Property Category': 'collectionReference', 'Property Type': 'collectionReference', 'Neighborhood': 'collectionReference', 'Price Point': 'enum', 'Bedroom Count': 'enum',
    'Thumbnail Image': 'image', 'Large Thumbnail Image': 'image', 'Douglas Elliman Listing': 'link', 'Date': 'date' }, cases = { 'Price Point': ['Up to $1M'], 'Bedroom Count': ['2'] };
  const fields = Object.values(S.F).concat(S.FEATURES).map(n => ({ id: n, name: n, type: kind[n] || (S.FEATURES.includes(n) ? 'boolean' : 'string'), collectionId: 'c:' + n, cases: (cases[n] || []).map(c => ({ id: c, name: c })) }));
  /* as Framer does: a linked entry is written by its id and read back as its slug */
  const slug = x => x.toLowerCase().replace(/\W+/g, '-'), back = d => Object.fromEntries(Object.entries(d).map(([k, e]) => [k, e.type === 'collectionReference' && e.value ? { type: e.type, value: slug(e.value.replace(/^id /, '')) } : e]));
  const list = (n, names) => ({ id: 'c:' + n, name: n, getFields: async () => [{ id: 't', type: 'string' }], getItems: async () => names.map(x => ({ id: 'id ' + x, slug: slug(x), fieldData: { t: { value: x } } })) });
  const f = { blog: ['Our news'], log: [], changed: o.changed || [], versions: o.versions || ['old'], live: 'old', page: 'Nov 6', items: [{ id: 'i1', slug: '1-test-st-new-york', fieldData: Object.fromEntries(Object.entries({ Title: '1 Test St', Location: 'New York, NY', Price: '$900,000', Bedrooms: '2', Bathrooms: '1', 'Thumbnail Image': 'x', 'Douglas Elliman Listing': row(1).raw.listingUrl }).map(([k, value]) => [k, { value }])) }] };
  const touch = p => { if (!o.quiet) f.changed.push(p); };
  const homes = { id: 'p', name: 'Property', getFields: async () => fields, getItems: async () => f.items.map(i => Object.assign({ setAttributes: async a => { Object.assign(i.fieldData, a.fieldData); touch('/property/' + i.slug); } }, i, { fieldData: back(i.fieldData) })),
    addItems: async a => { if (o.lost) return; a.forEach(x => { f.items.push(Object.assign({ id: 'n' + x.slug }, x)); touch('/property/' + x.slug); }); f.log.push('add'); }, removeItems: async () => f.log.push('remove') };
  f.homes = homes;
  return Object.assign(f, {
    getProjectInfo: async () => ({ name: o.name || 'GVC' }), getCollections: async () => [homes, list('Property Category', ['Resale']), list('Property Type', []), list('Neighborhood', ['New York City']), list('Blog', f.blog)],
    getChangedPaths: async () => ({ added: f.changed.slice(), removed: [], modified: [] }),
    getPublishInfo: async () => ({ production: { deploymentTime: f.versions.indexOf(f.live) }, staging: { deploymentTime: f.versions.length - 1 } }),
    listDeployments: async function* () { yield { id: f.versions[f.versions.length - 1] }; },
    publish: async () => { f.log.push('publish'); f.versions.push('v' + f.versions.length); f.changed.length = 0; f.polls = 0; const id = f.versions[f.versions.length - 1]; if (o.straight) f.live = id; return { deployment: { id }, hostnames: o.straight ? [{ hostname: 'www.gvcrealestateteam.com', deploymentId: id }] : [] }; },
    getDeployment: async id => ({ id, status: f.polls++ < 2 ? 'optimizing' : o.failed ? 'failed' : 'ready' }),
    getDeploymentIssues: async function* () { yield { severity: o.fault ? 'error' : 'warning', message: 'a broken link.' }; },
    deploy: async id => { f.log.push('deploy'); if (o.nowhere) return []; f.live = id; f.page = id; return [{ hostname: 'www.gvcrealestateteam.com' }]; },
    disconnect: async () => f.log.push('closed')
  });
}
const home = (key) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-site-')); if (key !== false) fs.writeFileSync(path.join(d, 'framer.json'), '\uFEFF' + JSON.stringify(key || { site: 'k-site', copy: 'k-copy' })); return d; };
/* the site as it was last published is on record, unless a test says otherwise (bare) */
const go = async (f, h, more) => { const seen = path.join(h, 'site-seen.json'); if (!(more && more.bare) && !fs.existsSync(seen)) fs.writeFileSync(seen, JSON.stringify({ version: f.versions[f.versions.length - 1], lists: await S.prints(f) })); return J.run(Object.assign({ client, home: h, now: NOW, log: () => {}, pause: async () => {}, open: (id, k) => { f.opened = [id, k]; return S.open(id, k, async () => f); }, look: async () => '<!-- Published ' + f.page + ' -->' }, more)).then(r => r, e => ({ threw: e.message })); };
const st = h => JSON.parse(fs.readFileSync(path.join(h, 'site-run.json'), 'utf8'));

(async () => {
  let f = site(), h = home(), r = await go(f, h), was;
  check('a whole run: written, prepared, put live and seen live, then closed', [r.ok, r.added, r.published, f.log, f.opened], [true, 1, 'v1', ['add', 'publish', 'deploy', 'closed'], [S.SITE, 'k-site']]);
  check('what it did is remembered', [st(h).day, st(h).ended, st(h).version, st(h).live, fs.existsSync(path.join(h, 'site-run.lock'))], ['2026-01-05', true, 'v1', 'v1', false]);
  check('once a New York day', [(await go(f, h)).skipped, f.log.length], ['Already run today.', 4]);
  f.log.length = 0; r = await go(f, h, { now: new Date(2026, 0, 6, 12) });
  check('the next day, with nothing new: nothing is written or published', [r.ok, r.added, f.log], [true, 0, ['closed']]);

  f = site({ changed: ['/about'] }); r = await go(f, home());
  check('someone\'s waiting edits stop it, by name, before any write', [/waiting to be published.*new page \(\/about\)/.test(r.aborted), f.log], [true, ['closed']]);
  f = site({ versions: ['old', 'theirs'] }); h = home(); r = await go(f, h);
  check('so does a version on the test address only', [/holds a version.*theirs/.test(r.aborted), f.log], [true, ['closed']]);
  check('a person\'s yes to that version, and to no other, lets it on', [(await go(site({ versions: ['old', 'theirs'] }), home(), { staged: 'other' })).ok, (await go(f, home(), { staged: 'theirs' })).ok], [false, true]);

  f = site({ lost: true }); r = await go(f, home());
  check('a list that doesn\'t match what was written is never published', [/doesn't match/.test(r.threw), f.log], [true, ['closed']]);
  for (const [n, o, says] of [['a version Framer can\'t prepare', { failed: true }, /could not prepare/], ['a version with a fault', { fault: true }, /a broken link/]]) {
    f = site(o); r = await go(f, home()); check(n + ' never reaches the real address', [says.test(r.threw), f.log, f.live], [true, ['add', 'publish', 'closed'], 'old']);
  }
  const bad = { failed: true }; f = site(bad); h = home(); await go(f, h); bad.failed = false; f.log.length = 0; r = await go(f, h, { now: new Date(2026, 0, 6, 12) });
  check('the next day it tries again to publish what it had written', [r.ok, f.log, f.live], [true, ['publish', 'deploy', 'closed'], 'v2']);
  r = await go(site({ nowhere: true }), home()); check('a move that didn\'t reach the real address is said', /did not say/.test(r.threw), true);
  f = site(); r = await go(f, home(), { look: async () => '<!-- Published Nov 6 -->' }); check('a real address still showing the old version is said', /still shows the old/.test(r.threw), true);

  f = site(); h = home(); r = await go(f, h, { only: 'look' }); check('look writes nothing and leaves no record', [r.ok, f.log, fs.existsSync(path.join(h, 'site-run.json'))], [true, ['closed'], false]);
  const next = d => ({ now: new Date(2026, 0, d, 12) });
  f = site(); h = home(); r = await go(f, h, { only: 'write', byHand: true }); const code = r.code; check('write stops before publishing, and says what is waiting', [r.waiting.map(x => x.replace(/ #\w+/, '')), r.strangers, f.log], [['added /property/2-test-st-new-york', 'new Property/2-test-st-new-york'], [], ['add', 'closed']]);
  r = await go(f, h, next(6)); check('...the daily run doesn\'t publish it unasked', [r.ok, r.aborted.includes(code), f.live], [false, true, 'old']);
  f.changed.push('/about'); r = await go(f, h, { byHand: true, waiting: code }); check('...a yes to that list isn\'t a yes to a longer one', [/\/about/.test(r.aborted), f.live], [true, 'old']);
  f.changed.pop(); r = await go(f, h, { byHand: true, waiting: code }); check('...and a person\'s yes to that very list publishes it', [r.ok, f.live], [true, 'v1']);

  /* Framer names no edits to its lists (the real site, 2026-12-28), so ours are found by comparing with what was last published */
  f = site({ quiet: true }); h = home(); r = await go(f, h); check('with a Framer that names no list edits, a run still goes live', [r.ok, f.live], [true, 'v1']);
  f.blog.push('Half written'); f.log.length = 0; r = await go(f, h, Object.assign({}, another, next(6)));
  check('...and a blog post someone added since isn\'t published with ours', [/new blog post \(half written\)/.test(r.aborted), f.log], [true, ['closed']]);
  f = site({ quiet: true }); h = home(); was = f.homes.addItems; f.homes.addItems = async a => { await was(a); throw new Error('Connection closed'); }; await go(f, h); f.homes.addItems = was;
  r = await go(f, h, next(6)); check('a home written but never published isn\'t called a success the next day', [r.ok, /new home \(2 test/.test(r.aborted), f.live], [false, true, 'old']);
  r = await go(f, h, { byHand: true, waiting: /code (\w+)/.exec(r.aborted)[1] }); check('...and a person\'s yes publishes it', [r.ok, f.live], [true, 'v1']);
  f = site({ quiet: true }); was = f.homes.addItems; f.homes.addItems = async a => { await was(a); f.blog.push('Mine'); }; r = await go(f, home()); check('a blog post added while we write stops it', [/new blog post \(mine\)/.test(r.threw), f.live], [true, 'old']);
  f = site({ quiet: true }); r = await go(f, home(), { look: async () => { f.items[1].fieldData.Price = { type: 'string', value: 'x' }; return '<!-- Published x -->'; } }); check('so does a home of ours changed after our check', [/during the update/.test(r.threw), f.log.includes('publish')], [true, false]);
  f = site({ quiet: true }); h = home(); await go(f, h); f.blog.push('Theirs'); f.versions.push('person'); f.live = 'person'; r = await go(f, h, Object.assign({}, another, next(6))); check('list edits a person published themselves, or made after, wait for a yes', [/new blog post \(theirs\)/.test(r.aborted), f.live], [true, 'person']);
  r = await go(f, h, { byHand: true, waiting: /code (\w+)/.exec(r.aborted)[1] }); const after = await go(f, h, Object.assign({}, another, next(7))); check('...and after the yes the daily run goes on by itself', [r.ok, after.ok, after.added], [true, true, 1]);
  f = site({ quiet: true }); h = home(); await go(f, h); f.versions.push('person'); f.live = 'person'; r = await go(f, h, Object.assign({}, another, next(6))); check('a page a person published, with no list edit, doesn\'t stop it', [r.ok, r.added], [true, 1]);
  f = site({ quiet: true }); h = home(); r = await go(f, h, { look: async () => '<!-- Published Nov 6 -->' }); f.live = 'old'; r = await go(f, h, next(6));
  check('a step back after a check of the real address failed isn\'t undone', [/holds a version/.test(r.aborted), f.live], [true, 'old']);

  /* no record, or a broken one, of what was last published: nothing is taken for granted */
  for (const [n, text] of [['missing', null], ['broken', '{"vers']]) {
    f = site({ quiet: true }); h = home(); await go(f, h, { only: 'write', byHand: true }); fs.rmSync(path.join(h, 'site-seen.json')); if (text) fs.writeFileSync(path.join(h, 'site-seen.json'), text);
    r = await go(f, h, Object.assign({ bare: !text }, next(6))); check('with the record ' + n + ', a home written but not published still isn\'t a success', [/waiting to be published/.test(r.aborted), f.live], [true, 'old']);
  }
  f = site({ quiet: true, failed: true }); h = home(); await go(f, h); fs.rmSync(path.join(h, 'site-seen.json')); f.blog.push('Half written'); r = await go(f, h, Object.assign({ bare: true }, next(6)));
  check('nor is a post published because the record is gone while a version of ours waits', [/waiting to be published/.test(r.aborted), f.live], [true, 'old']);

  /* a person steps the real address back, at every moment */
  const o2 = {}; f = site(o2); h = home(); await go(f, h); f.changed.length = 0; o2.failed = true; await go(f, h, Object.assign({}, another, next(6))); o2.failed = false; f.live = 'old';
  r = await go(f, h, next(7)); check('...after a version of ours that could not be prepared', [/holds a version/.test(r.aborted), f.live], [true, 'old']);
  f = site(); h = home(); await go(f, h); f.changed.length = 0; f.log.length = 0; r = await go(f, h, Object.assign({}, another, next(6), { pause: async () => { f.live = 'old'; } }));
  check('...and while ours is being prepared', [/Someone changed the version/.test(r.threw), f.live, f.log.includes('deploy')], [true, 'old', false]);

  { f = site(); h = home(); await go(f, h); f.changed.length = 0; f.log.length = 0; let read = 0;   // the step back lands after the run's checks, while it writes
    const g = f.getPublishInfo.bind(f); f.getPublishInfo = async () => { if (++read === 3) f.live = 'old'; return g(); };
    r = await go(f, h, Object.assign({}, another, next(6))); check('...and while the lists are being written', [/Someone changed the version|holds a version/.test(r.threw || r.aborted), f.live, f.log.includes('deploy')], [true, 'old', false]); }
  f = site(); h = home(); await go(f, h, { now: new Date(2026, 0, 5, 23) }); r = await go(f, h, { now: new Date(2026, 0, 6, 7, 30) }); check('a restart late in the evening leaves the next morning its run', [r.ok, r.skipped], [true, undefined]);
  f = site(); h = home(); r = await go(f, h, { now: new Date(2026, 0, 5, 1) }); check('a restart in the small hours leaves the day\'s run its turn', [r.skipped, (await go(f, h)).added], ['Not before 7:30.', 1]);
  const kept = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-kept-')); f = site(); h = home(); await go(f, h, { keep: J.keeper('daily', kept, true) }); await go(f, h, Object.assign(next(6), { keep: J.keeper('daily', kept, true) }));
  const dirs = fs.readdirSync(path.join(kept, 'team-site')); check('the homes as they were are kept before a write, and nothing on a day with no change', [dirs.length, JSON.parse(fs.readFileSync(path.join(kept, 'team-site', dirs[0], 'before.json'), 'utf8')).items.length], [1, 1]);

  /* someone at work in Framer while we are */
  f = site(); was = f.homes.addItems; f.homes.addItems = async a => { await was(a); f.changed.push('/about'); }; r = await go(f, home());
  check('a page edited while we write stops it before publishing', [/during the update: a new page \(\/about\)/.test(r.threw), f.live, f.log.includes('publish')], [true, 'old', false]);
  f = site(); r = await go(f, home(), { look: async () => { f.changed.push('/about'); return '<!-- Published x -->'; } });
  check('so does one edited after our check', [/during the update/.test(r.threw), f.log.includes('publish')], [true, false]);
  f = site(); r = await go(f, home(), { look: async () => { f.versions.push('theirs'); return '<!-- Published x -->'; } });
  check('and a version someone published after our check', [/during the update/.test(r.threw), f.log.includes('publish')], [true, false]);
  f = site(); r = await go(f, home(), { pause: async () => { f.versions.push('theirs'); } });
  check('a version published while ours is prepared isn\'t replaced by ours', [/while ours was being prepared/.test(r.threw), f.log.includes('deploy')], [true, false]);
  f = site(); h = home(); await go(f, h); f.versions = ['old', 'v1']; f.live = 'old'; f.log.length = 0; r = await go(f, h, Object.assign({}, another, next(6)));
  check('a person\'s step back to an older version isn\'t undone', [/holds a version/.test(r.aborted), f.live], [true, 'old']);

  /* the connection lost half way: it stops and says so, and a person's yes gets it going again */
  f = site(); h = home(); was = f.homes.addItems; f.homes.addItems = async a => { await was(a); throw new Error('Connection closed'); }; await go(f, h); f.homes.addItems = was;
  r = await go(f, h, next(6)); check('after a write cut short, the next run says it may be our own', [/an update of ours that didn't finish/.test(r.aborted), f.live], [true, 'old']);
  r = await go(f, h, { byHand: true, waiting: /code (\w+)/.exec(r.aborted)[1] }); check('...and goes on with a person\'s yes', [r.ok, f.live], [true, 'v1']);
  f = site(); h = home(); was = f.publish; f.publish = async () => { await was(); throw new Error('Connection closed'); }; await go(f, h); f.publish = was;
  r = await go(f, h, next(6)); check('after a publish whose answer was lost, too', [/an update of ours that didn't finish/.test(r.aborted), f.live], [true, 'old']);
  r = await go(f, h, { byHand: true, staged: 'v1', waiting: /code (\w+)/.exec(r.aborted)[1] }); check('...and a yes to that version puts it live, with nothing new to write', [r.ok, f.live !== 'old'], [true, true]);

  f = site(); f.getPublishInfo = async () => ({ staging: null, production: { deploymentTime: 0 } }); r = await go(f, home());
  check('with no test address nothing is written or published', [/no test address/.test(r.aborted), f.log], [true, ['closed']]);
  r = await go(site({ straight: true }), home()); check('a version Framer put straight on the real address is said', /straight on/.test(r.threw), true);
  f = site(); r = await go(f, home(), { look: async () => 'an error page' }); check('a real address that can\'t be read stops it before publishing', [/Could not read/.test(r.threw), f.log.includes('publish')], [true, false]);

  f = site({ failed: true }); h = home(); await go(f, h); r = await go(f, h); check('after a restart, a run that failed today still counts as failed', [r.ok, /could not prepare/.test(r.aborted)], [false, true]);
  fs.writeFileSync(path.join(h, 'site-run.json'), '{"day":"2026-01-05","ended":false}'); r = await go(f, h); check('...and one that never ended', [r.ok, /before it finished/.test(r.aborted)], [false, true]);
  h = home(); fs.writeFileSync(path.join(h, 'site-run.lock'), '1'); f = site(); r = await go(f, h); check('two runs never write at once', [/Another update/.test(r.threw), f.log], [true, []]);
  f = site(); f.getCollections = () => new Promise(() => {}); h = home(); r = await go(f, h, { limit: 50, bare: true }); check('a Framer that never answers doesn\'t hold up the other jobs', [/in time/.test(r.threw), fs.existsSync(path.join(h, 'site-run.lock'))], [true, false]);

  f = site({ name: 'GVC - Test copy' }); r = await go(f, home(), { only: 'copy' }); check('the test copy is opened with its own key and never published', [f.opened, f.log], [[S.COPY, 'k-copy'], ['add', 'closed']]);

  check('no key, or a file with no key in it, says so and never prints what is there', await Promise.all([false, { site: ' ' }, { sites: 'secret' }].map(async k => { const x = await go(site(), home(k)); return [/framer\.json is missing/.test(x.threw), /secret/.test(x.threw)]; })), [[true, false], [true, false], [true, false]]);
  h = home(); const jobs = () => Object.keys(R.siteJobs({ home: h }, client)), had = jobs(); fs.writeFileSync(path.join(h, 'site-on.json'), '{"on":true}');
  check('the daily job exists only with its key and its switch', [had, jobs(), Object.keys(R.siteJobs({ home: home(false) }, client))], [[], ['site'], []]);
  const at = t => new Date('2026-10-20T' + t), last = { de: at('07:00:05'), scan: at('02:00:05'), backup: at('02:30:05'), site: new Date('2026-10-19T07:30:05') };
  check('it is due at 7:30, after the Elliman read, and only when asked for', [due(at('07:29:00'), last, { site: true }), due(at('07:31:00'), last, { site: true }), due(at('07:31:00'), last, {})], [[], ['site'], []]);
  check('the listings are read with what Elliman\'s page said, which holds the type', /\bcore,de,/.test(asked.properties), true);
  done = true; console.log('site job: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
