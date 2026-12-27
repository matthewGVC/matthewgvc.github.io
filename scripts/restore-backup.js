/* ============================================================
   OPEN AN OFF-PC COPY (helper/backup-copy.js) — needs only Node and this file:

     node restore-backup.js --open "<file>.gvcbackup" --to <new or empty folder>

   It asks for the recovery phrase (helper/backup-key.js showed it once), checks
   it, and unpacks backup\ and docs\. Then check and restore backup\ as below.

   The file: "GVCBACKUP" + version 1 (10 bytes), a fresh X25519 public key (32),
   the id of the key it was written for (8), the AES-GCM nonce (12), the length
   of what follows (8), then the zip under AES-256-GCM and its 16-byte tag. The
   whole 70-byte header is authenticated. The file key is HKDF-SHA256 of the
   X25519 shared secret (salt: the fresh key then the recipient's; info
   "gvc-backup-file-v1"). The recipient's private key is scrypt of the phrase
   (N=2^17, r=8, p=1, salt "gvc-backup-key-v1"), so only the phrase opens it.

   ============================================================
   RESTORE — turns a backup folder (helper/backup.js) into one SQL file that
   loads it into a NEW, EMPTY project with all migrations applied. Writing the
   file and --check need this once first (--open above doesn't):
       cd scripts    then    npm install    then    cd ..

     node scripts/restore-backup.js <backup folder> <out.sql>     writes the file (private data: keep it in exports\, never commit it)
     node scripts/restore-backup.js <backup folder> --check       proves the backup restores: runs that SQL in a private,
                                                                  in-memory Postgres (PGlite) and compares counts and hashes
                                                  --migrations <dir>  (default: supabase/migrations)

   It never connects to anything. --check writes nothing and prints only table
   and column names, counts and PASS or FAIL. Exit code 1 on any failure.

   The SQL is one transaction. It turns the tables' own triggers off, checks
   foreign keys at the end (some tables point at each other, so no order works),
   keeps the ids, moves the id counters on, and stops if listings are there.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const MIGRATIONS = path.join(__dirname, '..', 'supabase', 'migrations');

/* ---------- the off-PC copy: phrase, keys, the file and the zip inside it ---------- */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';   // no 0/O, 1/I/L or U
const GROUPS = 7;                                    // 7 groups of 4 = 137 bits, then one check group
const MAGIC = Buffer.from('GVCBACKUP\u0001', 'latin1'), HEAD = 70, TAG = 16;
const PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex'), SPKI = Buffer.from('302a300506032b656e032100', 'hex');

const checkGroup = body => Array.from(crypto.createHash('sha256').update('gvc-backup-check' + body).digest().subarray(0, 4), b => ALPHABET[b % 30]).join('');
function makePhrase() {
  let body = '';
  for (let i = 0; i < GROUPS * 4; i++) body += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return (body + checkGroup(body)).match(/.{4}/g).join('-');
}
/* as typed (any case, spaces or dashes) → the 32 characters, or an error in plain words */
function readPhrase(typed) {
  const s = String(typed || '').toUpperCase().replace(/[\s-]/g, '');
  const n = (GROUPS + 1) * 4;
  if (s.length !== n) throw new Error('A recovery phrase is ' + (GROUPS + 1) + ' groups of 4 (' + n + ' characters); that was ' + s.length + '.');
  if (Array.from(s).some(c => ALPHABET.indexOf(c) === -1)) throw new Error('A recovery phrase never has 0, O, 1, I, L, U or punctuation. Check what was typed.');
  if (checkGroup(s.slice(0, -4)) !== s.slice(-4)) throw new Error('That phrase has a typo: the last group does not match the others.');
  return s;
}

const publicFrom = raw => crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: 'der', type: 'spki' });
const rawPublic = key => key.export({ format: 'der', type: 'spki' }).subarray(-32);
const keyId = publicRaw => crypto.createHash('sha256').update(publicRaw).digest().subarray(0, 8);

/* the phrase → { privateKey, publicRaw, id } */
function keysFrom(phrase) {
  const seed = crypto.scryptSync(readPhrase(phrase), 'gvc-backup-key-v1', 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  const privateKey = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, seed]), format: 'der', type: 'pkcs8' });
  const publicRaw = rawPublic(crypto.createPublicKey(privateKey));
  return { privateKey, publicRaw, id: keyId(publicRaw).toString('hex') };
}
const fileKey = (shared, fresh, recipient) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.concat([fresh, recipient]), 'gvc-backup-file-v1', 32));

/* data → the file, readable only with the phrase behind publicRaw */
function sealCopy(data, publicRaw) {
  const pair = crypto.generateKeyPairSync('x25519'), fresh = rawPublic(pair.publicKey), nonce = crypto.randomBytes(12);
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(data.length));
  const head = Buffer.concat([MAGIC, fresh, keyId(publicRaw), nonce, length]);
  const c = crypto.createCipheriv('aes-256-gcm', fileKey(crypto.diffieHellman({ privateKey: pair.privateKey, publicKey: publicFrom(publicRaw) }), fresh, publicRaw), nonce);
  c.setAAD(head);
  return Buffer.concat([head, c.update(data), c.final(), c.getAuthTag()]);
}

/* the file + the keys from the phrase → data. Every way it can be wrong says so. */
function openCopy(file, keys) {
  if (file.length < MAGIC.length || !file.subarray(0, 9).equals(MAGIC.subarray(0, 9))) throw new Error('This is not a GVC backup file, or its beginning has been changed.');
  if (file[9] !== 1) throw new Error('This file says it is a version this script does not know: it was changed, or was made by a newer one.');
  const short = 'This file is cut short: part of it is missing. Download or copy it again.';
  if (file.length < HEAD + TAG) throw new Error(short);
  const size = Number(file.readBigUInt64BE(62));
  if (file.length < HEAD + size + TAG) throw new Error(short);
  const changed = 'This file has been changed or damaged since it was written, so nothing was unpacked.';
  if (file.length !== HEAD + size + TAG) throw new Error(changed);
  if (file.subarray(42, 50).toString('hex') !== keys.id) throw new Error('This phrase does not open this file: it was made with another recovery phrase (an older or a newer one), or the file was changed.');
  try {
    const fresh = file.subarray(10, 42);
    const d = crypto.createDecipheriv('aes-256-gcm', fileKey(crypto.diffieHellman({ privateKey: keys.privateKey, publicKey: publicFrom(fresh) }), fresh, keys.publicRaw), file.subarray(50, 62));
    d.setAAD(file.subarray(0, HEAD));
    d.setAuthTag(file.subarray(HEAD + size));
    return Buffer.concat([d.update(file.subarray(HEAD, HEAD + size)), d.final()]);
  } catch (e) { throw new Error(changed); }
}

/* the zip's listing, each file unpacked and its checksum matched: [{ name, data }]. Throws on anything wrong. */
function readZip(zip) {
  if (!zlib.crc32) throw new Error('This needs Node 22 or newer.');
  const end = zip.length - 22;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error('The zip has no listing.');
  const out = [];
  let c = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    if (zip.readUInt32LE(c) !== 0x02014b50) throw new Error('The zip\'s listing is damaged.');
    const method = zip.readUInt16LE(c + 10), crc = zip.readUInt32LE(c + 16), size = zip.readUInt32LE(c + 20), nameLen = zip.readUInt16LE(c + 28), at = zip.readUInt32LE(c + 42);
    const name = zip.toString('utf8', c + 46, c + 46 + nameLen);
    const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), body = zip.subarray(from, from + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    if (zlib.crc32(data) !== crc) throw new Error('A file in the zip does not read back: ' + name);
    out.push({ name, data });
    c += 46 + nameLen + zip.readUInt16LE(c + 30) + zip.readUInt16LE(c + 32);
  }
  return out;
}

/* a name that would leave the folder it is unpacked into: the whole file is refused */
const escapes = name => /^[a-z]:/i.test(name) || name.indexOf('\\') !== -1 || name.split('/').some(s => s === '' || /^\.+$/.test(s));
/* a name Windows cannot hold (a device name, an odd character, a trailing dot or space): that one file is left out */
const unholdable = name => name.split('/').some(s => /[:*?"<>|\x00-\x1f]/.test(s) || /[. ]$/.test(s) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s));

/* opens the file and writes what is in it into a new or empty folder → { files, skipped: [names] } */
function unpack(file, phrase, to) {
  const entries = readZip(openCopy(fs.readFileSync(file), keysFrom(phrase)));
  const root = path.resolve(to), seen = new Set(), skipped = [];
  if (entries.some(e => escapes(e.name))) throw new Error('The file holds a path that is not safe to unpack, so nothing was unpacked.');
  if (fs.existsSync(root) && fs.readdirSync(root).length) throw new Error('That folder already has things in it. Give a new or empty one.');
  let files = 0;
  for (const e of entries) {
    if (unholdable(e.name) || seen.has(e.name.toLowerCase())) { skipped.push(e.name); continue; }
    seen.add(e.name.toLowerCase());
    const dest = path.join(root, ...e.name.split('/'));
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.data, { flag: 'wx' });
      files++;
    } catch (err) {
      if (['ENAMETOOLONG', 'EINVAL', 'ENOENT'].indexOf(err.code) === -1) throw err;
      skipped.push(e.name);
    }
  }
  return { files, skipped };
}

/* one line typed without showing it; piped in (a test), the first line of stdin */
function askHidden(question) {
  const input = process.stdin;
  if (!input.isTTY) return Promise.resolve(fs.readFileSync(0, 'utf8').split(/\r?\n/)[0]);
  process.stdout.write(question);
  return new Promise(resolve => {
    let typed = '';
    const done = () => { input.setRawMode(false); input.pause(); input.removeListener('data', on); process.stdout.write('\n'); };
    const on = chunk => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { done(); return resolve(typed); }
        if (ch === '\u0003') { done(); process.exit(1); }
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1); else typed += ch;
      }
    };
    input.setEncoding('utf8'); input.setRawMode(true); input.resume(); input.on('data', on);
  });
}

/* what Supabase has before the first migration (as in scripts/test-locks-db.js) */
const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select on auth.users to authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;`;

const q = n => '"' + n.replace(/"/g, '""') + '"';
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
const hash = (rows, keys) => crypto.createHash('sha256').update(rows.map(r => canon(Object.fromEntries(keys.map(k => [k, r[k]])))).sort().join('\n')).digest('hex');
/* a database error can quote a value: it is never printed */
const clean = m => String(m).replace(/\([^)]*\)=\([^)]*\)/g, '(<hidden>)').replace(/"[^"]*"|'[^']*'/g, s => /^"[a-z_0-9]+"$/.test(s) ? s : '<hidden>').slice(0, 300);

/* a private database with every migration applied */
async function open(migrations) {
  let PGlite;
  try { ({ PGlite } = require('@electric-sql/pglite')); }
  catch (e) { throw new Error('First install what this needs: cd scripts, then npm install, then cd .. and run it again.'); }
  const db = new PGlite();
  await db.exec(STUBS);
  /* 0004 stops unless these three accounts exist */
  for (const k of ['matthew', 'helper', 'team']) await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now())', [k + '@gvcrealestateteam.com']);
  const dir = migrations || MIGRATIONS;
  for (const f of fs.readdirSync(dir).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) {
    try { await db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { throw new Error('migration ' + f + ': ' + e.message); }
  }
  await db.exec("set timezone = 'UTC'");
  return db;
}

/* the backup's rows, each table's file checked against its manifest */
function read(folder) {
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')); }
  catch (e) { throw new Error('No manifest.json that reads: this backup never finished.'); }
  const data = {};
  for (const [t, n] of Object.entries(manifest.tables)) {
    if (typeof n !== 'number') continue;   // not created yet when it was taken
    let rows;
    try { rows = JSON.parse(fs.readFileSync(path.join(folder, t + '.json'), 'utf8')); } catch (e) { throw new Error(t + ': its file is missing or does not read.'); }
    if (rows.length !== n) throw new Error(t + ': the file holds ' + rows.length + ' rows, the manifest says ' + n + '.');
    data[t] = rows;
  }
  return { manifest, data };
}

/* the restore SQL, as a list of statements; db is a migrated database, used only to learn the tables */
async function statements(db, data) {
  const tables = (await db.query("select relname n from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p') order by 1")).rows.map(r => r.n);
  const cols = (await db.query("select table_name t, column_name c, is_generated g, is_identity i, column_default d from information_schema.columns where table_schema='public' order by table_name, ordinal_position")).rows;
  const fks = (await db.query("select relname t, conname c from pg_constraint join pg_class r on r.oid=conrelid where contype='f' and connamespace='public'::regnamespace and not condeferrable")).rows;
  const have = Object.keys(data);
  have.forEach(t => { if (!tables.includes(t)) throw new Error(t + ': no such table after the migrations.'); });
  const sql = ['begin;', "set local timezone = 'UTC';",
    "do $g$ begin if exists (select 1 from public.properties) then raise exception 'This database already holds listings. Restore only into a new, empty project.'; end if; end $g$;",
    ...tables.map(t => 'alter table public.' + q(t) + ' disable trigger user;'),
    ...fks.map(f => 'alter table public.' + q(f.t) + ' alter constraint ' + q(f.c) + ' deferrable initially deferred;')];
  /* rows the migrations seed are cleared from the tables the backup holds; the others (invites) keep theirs */
  if (have.length) sql.push('truncate ' + have.map(t => 'public.' + q(t)).join(', ') + ' cascade;');
  for (const t of have) {
    if (!data[t].length) continue;
    const list = cols.filter(c => c.t === t && c.g !== 'ALWAYS' && data[t].some(r => c.c in r)).map(c => q(c.c)).join(',');
    const json = JSON.stringify(data[t]);
    let tag = '$r$';
    while (json.includes(tag)) tag = '$r' + crypto.randomBytes(3).toString('hex') + '$';
    sql.push('insert into public.' + q(t) + ' (' + list + ') overriding system value select ' + list + ' from json_populate_recordset(null::public.' + q(t) + ', ' + tag + json + tag + '::json);');
  }
  sql.push('set constraints all immediate;',
    ...fks.map(f => 'alter table public.' + q(f.t) + ' alter constraint ' + q(f.c) + ' not deferrable;'),
    ...tables.map(t => 'alter table public.' + q(t) + ' enable trigger user;'));
  for (const c of cols.filter(c => c.i === 'YES' || /^nextval/.test(c.d || '')))
    sql.push("select setval(pg_get_serial_sequence('public." + c.t + "', '" + c.c + "'), coalesce(max(" + q(c.c) + "), 0) + 1, false) from public." + q(c.t) + ';');
  sql.push('commit;');
  return { sql, tables };
}

/* the whole file as written for psql */
const fileText = sql => ['\\set ON_ERROR_STOP on'].concat(sql).join('\n') + '\n';

/* every file under files/, and whether the photos table's rows all have theirs */
function checkPhotos(folder, manifest, data) {
  const root = path.join(folder, 'files');
  let files = 0, empty = 0;
  (function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else { files++; if (!fs.statSync(p).size) empty++; }
    }
  })(root);
  const missing = (data.photos || []).filter(p => p.path && !fs.existsSync(path.join(root, ...p.path.split('/')))).length;
  return { files, expected: manifest.bucket.files, empty, missing, ok: files === manifest.bucket.files && !empty && !missing && !(manifest.bucket.skipped || []).length };
}

/* runs the restore SQL in a private copy and compares → { ok, tables: [{ table, rows, back, ok }], rows, photos, notBackedUp, again, error } */
async function check(folder, migrations) {
  const { manifest, data } = read(folder);
  const db = await open(migrations);
  try {
    const { sql, tables } = await statements(db, data);
    /* the sign-in accounts the rows point to exist first in a real restore: made-up ones here */
    const uses = (await db.query("select conrelid::regclass::text t,(select attname from pg_attribute where attrelid=conrelid and attnum=conkey[1]) c from pg_constraint where contype='f' and confrelid='auth.users'::regclass and connamespace='public'::regnamespace")).rows;
    let i = 0;
    for (const f of uses) for (const r of data[f.t.replace('public.', '')] || []) if (r[f.c]) await db.query('insert into auth.users (id,email) values ($1,$2) on conflict do nothing', [r[f.c], 'r' + (++i) + '@example.test']);
    const result = { ok: true, tables: [], rows: 0, photos: null, notBackedUp: tables.filter(t => !(t in data)), again: null, error: null };
    try { await db.exec(sql.join('\n')); }
    catch (e) { return Object.assign(result, { ok: false, error: clean(e.message) }); }
    for (const t of Object.keys(data)) {
      const back = (await db.query('select to_jsonb(x)::text j from public.' + q(t) + ' x')).rows.map(r => JSON.parse(r.j));
      const keys = Array.from(new Set(data[t].flatMap(Object.keys)));
      const ok = back.length === data[t].length && hash(back, keys) === hash(data[t], keys);
      result.tables.push({ table: t, rows: data[t].length, back: back.length, ok });
      result.rows += back.length;
      if (!ok) result.ok = false;
    }
    if ((data.properties || []).length) {
      try { await db.exec(sql.join('\n')); result.again = 'ran'; result.ok = false; }
      catch (e) { result.again = 'stopped'; await db.exec('rollback'); }
    }
    if (manifest.bucket) { result.photos = checkPhotos(folder, manifest, data); if (!result.photos.ok) result.ok = false; }
    return result;
  } finally { await db.close(); }
}

module.exports = { check, open, statements, read, fileText, MIGRATIONS,
  makePhrase, readPhrase, keysFrom, sealCopy, openCopy, readZip, unpack, ALPHABET };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a.includes('--open')) {
    const file = a[a.indexOf('--open') + 1], to = a.includes('--to') ? a[a.indexOf('--to') + 1] : null;
    if (!file || !to) { console.log('use: node restore-backup.js --open <file.gvcbackup> --to <new or empty folder>'); process.exit(1); }
    if (!fs.existsSync(file)) { console.log('There is no file at ' + file); process.exit(1); }
    askHidden('Recovery phrase (it does not show as you type): ').then(phrase => {
      const r = unpack(file, phrase, to);
      r.skipped.forEach(n => console.log('LEFT OUT (this PC cannot hold a file of this name): ' + n));
      console.log('Unpacked ' + r.files + ' files into ' + path.resolve(to) + (r.skipped.length ? ', ' + r.skipped.length + ' left out' : '') + '. It holds private data: keep it off shared places.');
    }).catch(e => { console.log('NOT OPENED: ' + e.message); process.exit(1); });
    return;
  }
  const mi = a.indexOf('--migrations');
  const migrations = mi === -1 ? MIGRATIONS : path.resolve(a[mi + 1]);
  const rest = a.filter((x, i) => mi === -1 || (i !== mi && i !== mi + 1));
  const checking = rest.includes('--check');
  const [folder, out] = rest.filter(x => x !== '--check');
  if (!folder || (!checking && !out)) { console.log('use: node scripts/restore-backup.js <backup folder> <out.sql | --check> [--migrations <dir>]\n     node scripts/restore-backup.js --open <file.gvcbackup> --to <new or empty folder>'); process.exit(1); }
  (async () => {
    if (!checking) {
      const db = await open(migrations);
      const { sql } = await statements(db, read(folder).data);
      fs.writeFileSync(out, fileText(sql), { flag: 'wx' });
      console.log('Written: ' + out + ' (it holds private data: never commit it)');
      return;
    }
    const r = await check(folder, migrations);
    r.tables.forEach(t => console.log((t.ok ? 'PASS ' : 'FAIL ') + t.table + ': ' + t.rows + ' rows, ' + t.back + ' restored'));
    if (r.error) console.log('FAIL: the restore stopped and loaded nothing: ' + r.error);
    console.log('Tables equal: ' + r.tables.filter(t => t.ok).length + ' of ' + r.tables.length + ', rows restored: ' + r.rows);
    console.log('Not in this backup: ' + (r.notBackedUp.join(', ') || 'none'));
    if (r.again) console.log('A second run on the filled database: ' + r.again);
    console.log(r.photos ? 'Photo files: ' + r.photos.files + ' (manifest ' + r.photos.expected + '), empty ' + r.photos.empty + ', photo rows with no file ' + r.photos.missing + '  ' + (r.photos.ok ? 'PASS' : 'FAIL')
      : 'Photo files: none in this backup (tables only).');
    console.log(r.ok ? 'RESULT: PASS' : 'RESULT: FAIL');
    process.exit(r.ok ? 0 : 1);
  })().catch(e => { console.log('FAIL: ' + clean(e.message)); process.exit(1); });
}
