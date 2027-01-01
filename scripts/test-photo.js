/* node scripts/test-photo.js: the small listing photos. What a page draws (assets/js/photo.js), the desktop app's daily copies
   (helper/de/cover-copies.js, helper/supabase.js upload and removeFiles, the runner's part), and the bucket's rules in a local Postgres
   (supabase/migrations/0062_small_photos.sql and its undo). Nothing live is read or written. */
'use strict';
const fs = require('fs'), path = require('path');
globalThis.GVC_SUPABASE = { url: 'https://db.example' };
const P = require('../assets/js/photo.js'), C = require('../helper/de/cover-copies.js'), { createClient } = require('../helper/supabase.js');
let pass = 0; const failures = [];
const check = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else failures.push(name + '\n      expected ' + w + '\n      got      ' + g); };
const AT = 'https://media.elliman.com/', A = AT + 'a.jpg', B = AT + 'b.jpg', JPG = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);

(async () => {
  /* what a page draws */
  check('only Elliman\'s own photos have copies', [A, 'https://samlsprod.blob.core.windows.net/x/y.jpg', 'http://media.elliman.com/a.jpg', 'https://elliman.com.evil.example/a.jpg', 'https://notelliman.com/a.jpg', '', null].map(P.isElliman), [true, true, false, false, false, false, false]);
  check('a file name: the same every time, one for each photo and width', [/^[0-9a-f]{32}-240\.webp$/.test(P.file(A, 240)), P.file(A, 240) === P.file(A, 240), new Set([P.file(A, 240), P.file(A, 480), P.file(B, 240)]).size, P.file('https://x.example/a.jpg', 240)], [true, true, 3, '']);
  check('ten thousand addresses, ten thousand names', new Set(Array.from({ length: 1e4 }, (_, i) => P.file(AT + i + '.jpg', 240))).size, 1e4);
  check('the tile: number and street', ['120 E75 - 1C', '19 Colt\'s Gait Ln', '347 West Broadway - 6', '69 W9 - 12E', '12 Way', 'Casa Avenida', '', '405 Old Bridge Rd (House 2)', '304 Union Ln (House 1)'].map(n => { const t = P.tile(n); return [t.big, t.small, !!t.word]; }),
    [['120', 'E75', false], ['19', 'Colt\'s Gait', false], ['347', 'West Broadway', false], ['69', 'W9', false], ['12', 'Way', false], ['Casa', '', true], ['', '', true], ['405', 'Old Bridge', false], ['304', 'Union', false]]);
  const h = P.html({ name: '1 <b>Bad</b> St', cover: A }, { w: 240 });
  check('a photo: loaded late, sharp on a phone, taken away if it doesn\'t load, silent to a screen reader, and nothing typed is markup', [/loading="lazy"/.test(h), / 2x"/.test(h), /onerror="[^"]*else this\.remove\(\)"/.test(h), /aria-hidden="true"/.test(h), /<b>Bad/.test(h), h.includes('https://db.example/storage/v1/object/public/covers/' + P.file(A, 240))], [true, true, true, true, false, true]);
  { const m = P.html({ name: 'Casa Avenida', cover: A, others: [B, 'https://x.example/no.jpg'] }, { w: 240 });
    check('a development: the next home\'s photo is tried when the first has no copy, never another site\'s', [m.indexOf('data-next="' + P.src(B, 240) + '"') > 0, /x\.example/.test(m), /data-next="/.test(h)], [true, false, false]); }
  check('no photo: the tile alone', [/<img/.test(P.html({ name: '12 Sample Ave' })), /<b>12<\/b><small>Sample<\/small>/.test(P.html({ name: '12 Sample Ave' }))], [false, true]);

  /* the daily copies */
  const fake = (rows, files) => ({ files: new Set(files || []), ups: [], gone: [], asked: [], stages: [], select: async function (t, m) { this.stages.push(m.stage); return rows.filter(r => r.stage === m.stage); }, listBucket: async function () { return [...this.files]; },
    upload: async function (b, f, body, type) { this.ups.push([b, type]); this.files.add(f); }, removeFiles: async function (b, l) { l.forEach(f => this.files.delete(f)); this.gone.push(b); } });
  const row = (cover, stage) => ({ id: 'x', stage: stage || 'Live', de: { cover } }), all = u => P.WIDTHS.map(w => P.file(u, w));
  const web = (seen, o) => async u => { seen.push(u); const x = (o || {})[u] || {}; return { status: x.status || 200, headers: { get: () => x.size || null }, arrayBuffer: async () => x.body || JPG }; };
  const shrink = async () => [Buffer.from('s'), Buffer.from('m'), Buffer.from('l')];
  let seen = [], db = fake([row(A), row(A), row(B, 'Prep'), row(AT + 'sold.jpg', 'Sold'), row('https://evil.example/x.jpg'), { id: 'n', stage: 'Live', de: null }]);
  check('first run: each open listing\'s photo once, three sizes; no closed listing, no other address', [await C.keep(db, { fetch: web(seen), shrink }), seen, db.ups.length, db.ups[0]], [{ made: 2, had: 0, cleared: 0, failed: 0, left: 0 }, [B, A], 6, ['covers', 'image/webp']]);
  seen = [];
  check('the next day: nothing fetched again', [await C.keep(db, { fetch: web(seen), shrink }), seen], [{ made: 0, had: 2, cleared: 0, failed: 0, left: 0 }, []]);
  db.select = async (t, m) => m.stage === 'Live' ? [row(A)] : [];
  check('a listing closed: its copies are cleared, the other\'s stay', [(await C.keep(db, { fetch: web([]), shrink })).cleared, [...db.files].sort()], [3, all(A).sort()]);
  db.select = async () => [];
  check('no open listing has a photo: a bad read, nothing cleared', [(await C.keep(db, { fetch: web([]), shrink })).cleared, db.files.size], [0, 3]);
  seen = []; db = fake([row(A), row(B), row(AT + 'big.jpg'), row(AT + 'moved.jpg'), row(AT + 'page.jpg')]);
  check('gone, too big, sent elsewhere or not a picture: skipped after one try', [await C.keep(db, { fetch: web(seen, { [A]: { status: 404 }, [AT + 'big.jpg']: { size: '9999999' }, [AT + 'moved.jpg']: { status: 302 }, [AT + 'page.jpg']: { body: Buffer.from('<html>') } }), shrink }), seen.length], [{ made: 1, had: 0, cleared: 0, failed: 4, left: 0 }, 5]);
  const many = Array.from({ length: 100 }, (_, i) => row(AT + i + '.jpg'));
  seen = []; check('at most ' + C.PHOTOS + ' a run, the rest wait', [await C.keep(fake(many), { fetch: web(seen), shrink }), seen.length], [{ made: 60, had: 0, cleared: 0, failed: 0, left: 40 }, 60]);
  seen = []; check('ten failures end the run', [(await C.keep(fake(many), { fetch: async u => { seen.push(u); throw new Error('offline'); }, shrink })).left, seen.length], [90, 10]);
  const quiet = console.error, said = []; console.error = m => said.push(m);
  check('a stopped read makes nothing, and a failure here never fails the read', [await C.after(fake([row(A)]), { report: { ok: false } }), await C.after({ select: async () => { throw new Error('down'); } }, { report: { ok: true } }), said], [null, null, ['small photos: down']]);
  console.error = quiet;
  check('the runner makes them after the Elliman read', /de-sync\.js'\)\.syncNow\(\{ cfg, client \}\)\.then\(async r => \{ await require\('\.\/de\/cover-copies\.js'\)\.after\(client, r\); return r; \}\)/.test(fs.readFileSync(path.join(__dirname, '../helper/runner.js'), 'utf8')), true);

  /* the real shrinking, in a browser with nothing open */
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage();
    const big = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d'); for (let i = 0; i < 400; i++) { x.fillStyle = 'hsl(' + i * 7 + ' 60% 50%)'; x.fillRect((i * 97) % 1600, (i * 53) % 1200, 160, 120); } return c.toDataURL('image/jpeg', .95); });
    const made = await C.shrink(page, big);
    const sizes = await page.evaluate(l => Promise.all(l.map(async u => { const i = new Image(); i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight]; })), made.map(b => 'data:image/webp;base64,' + b.toString('base64')));
    check('three real copies, 240, 480 and 960 wide, all under the bucket\'s limit', [sizes, made.every(b => b.slice(8, 12).toString() === 'WEBP' && b.length < 307200)], [[[240, 180], [480, 360], [960, 720]], true]);
  } finally { await browser.close(); }

  /* the desktop app's storage calls */
  const calls = [], ans = {};
  const cl = createClient({ supabaseUrl: 'https://db.example', publishableKey: 'k', helperEmail: 'h', helperPassword: 'p' }, { fetch: async (u, i) => { if (/token/.test(u)) return { ok: true, json: async () => ({ access_token: 't', refresh_token: 'r' }) }; calls.push([i.method, u.replace('https://db.example', ''), i.headers['content-type'], i.headers['cache-control'] || null, Buffer.isBuffer(i.body) ? 'bytes' : i.body]); return ans.r || { ok: true, json: async () => ({}) }; } });
  await cl.upload('covers', 'a.webp', JPG, 'image/webp'); await cl.removeFiles('covers', ['a.webp']);
  check('upload and clear', calls, [['POST', '/storage/v1/object/covers/a.webp', 'image/webp', 'max-age=31536000', 'bytes'], ['DELETE', '/storage/v1/object/covers', 'application/json', null, '{"prefixes":["a.webp"]}']]);
  ans.r = { ok: false, status: 400, json: async () => ({ message: 'The resource already exists' }) };
  const threw = async f => { try { await f(); return null; } catch (e) { return e.message; } };
  check('a file already there is no error; the team\'s own photo files can\'t be cleared this way', [await threw(() => cl.upload('covers', 'a.webp', JPG, 'image/webp')), await threw(() => cl.removeFiles('property-photos', ['x']))], [null, 'The helper clears files from the small-photo bucket only.']);

  /* the bucket's rules */
  const { PGlite } = require('@electric-sql/pglite'), db2 = new PGlite(), DIR = path.join(__dirname, '../supabase/migrations'), D = '@gvcrealestateteam.com', id = {};
  await db2.exec(/const STUBS = `([\s\S]*?)`;/.exec(fs.readFileSync(path.join(__dirname, 'test-rules-db.js'), 'utf8'))[1]);
  for (const k of ['matthew', 'helper', 'team']) id[k] = (await db2.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
  const files = fs.readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort(), mine = files.find(f => /_small_photos\.sql$/.test(f));
  for (const f of files.concat(mine)) await db2.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  for (const [k, role] of [['agent', 'team'], ['adm', 'admin']]) {
    id[k] = (await db2.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [k + D])).rows[0].id;
    await db2.query('insert into public.members (user_id, email, role, name, initials, active, markets) values ($1, $2, $3, $4, $5, true, $6)', [id[k], k + D, role, k, k.slice(0, 2), ['NJ']]);
  }
  await db2.query("insert into storage.objects (bucket_id, name) values ('covers', 'one.webp')");
  const as = async (who, sql) => { await db2.exec(`select set_config('request.jwt.claim.sub', '${id[who] || ''}', false); set role ${who === 'anon' ? 'anon' : 'authenticated'}`); try { const r = await db2.query(sql); return r.rows.length || r.affectedRows || 0; } catch (e) { return 'refused'; } finally { await db2.exec('reset role'); } };
  const WHO = ['helper', 'matthew', 'adm', 'agent', 'team', 'anon'], each = async sql => { const o = []; for (const w of WHO) o.push(await as(w, sql(w))); return o; };
  check('listing the bucket: the desktop app only', await each(() => "select name from storage.objects where bucket_id = 'covers'"), [1, 0, 0, 0, 0, 0]);
  check('adding a file: the desktop app only', await each(w => `insert into storage.objects (bucket_id, name) values ('covers', '${w}.webp')`), [1, 'refused', 'refused', 'refused', 'refused', 'refused']);
  check('clearing a file: nobody else can', await each(w => w === 'helper' ? 'select 1' : "delete from storage.objects where bucket_id = 'covers'"), [1, 0, 0, 0, 0, 0]);
  check('the desktop app clears one', await as('helper', "delete from storage.objects where bucket_id = 'covers' and name = 'one.webp'"), 1);
  const bucket = async () => (await db2.query("select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id")).rows;
  check('the bucket: public, WebP only, 300 KB; the team\'s own photos stay private', (await bucket()).map(b => [b.id, b.public]).concat([[(await bucket())[0].file_size_limit, (await bucket())[0].allowed_mime_types]]), [['covers', true], ['property-photos', false], [307200, ['image/webp']]]);
  await db2.exec(fs.readFileSync(path.join(__dirname, '../supabase/undo', mine.slice(0, 4) + '_undo.sql'), 'utf8'));
  check('the way back: private, and closed to the desktop app too', [(await bucket())[0].public, await as('helper', "insert into storage.objects (bucket_id, name) values ('covers', 'z.webp')")], [false, 'refused']);

  console.log(pass + ' passed, ' + failures.length + ' failed'); failures.forEach(f => console.log('  ' + f)); process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
