/* ============================================================
   BACKUP — every workspace table, and the photo bucket, copied to a local
   folder (plan §11). Run before any migration, and nightly by the helper.

     node helper/backup.js                       → exports/supabase-backup-<date>/
     node helper/backup.js --no-files            tables only
     node helper/backup.js --out <folder>

   Writes <table>.json for each table, files/<path> for each bucket file,
   manifest.json (row and file counts, warnings) and README.txt (how to restore).
   Never writes into a folder that already holds a backup. Fails loudly when
   the rows read don't match the database's own count. A table that doesn't
   exist yet (before a migration) is noted, not an error; a table the last
   nightly held and the database now says is missing fails the backup (the other
   tables are still saved, but no manifest.json, so it is not counted as one).
   A table that had 20 rows or more last night and has lost more than half is
   saved as it is, and flagged in the manifest's warnings.

   Photos: a photo's name is the hash of what is in it, so one the last backup
   already holds (and whose bytes still match its name) is hard-linked from
   there, not downloaded again. Every folder stays complete on its own.

   KEEPING (toRemove): the 14 newest good nightlies, the first good one of each
   month for 12 months, and each flagged one with the good one before it. When
   the newest is not good, nothing is removed. Only supabase-nightly-<date>
   folders are ever named; backups made by hand are never touched.

   Needs the helper's account (helper/supabase.js).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const TABLES = ['properties', 'documents', 'photos', 'developments', 'todos', 'members', 'pitches',
  'dev_projects', 'dev_budgets', 'changes', 'floorplans', 'sync_runs', 'de_listings', 'asana_tasks', 'asana_people',
  'places', 'buildings', 'building_changes', 'streeteasy', 'deal_sellers', 'deal_seller_changes', 'calendar_events', 'showing_feedback', 'typed_showings', 'folder_requests',
  'match_claims', 'piece_requests', 'asana_writes', 'sync_state', 'lead_doors', 'lead_days', 'lead_state', 'dev_pipeline', 'deal_records', 'deal_parties',
  'deal_sold_list', 'deal_closings', 'deal_points', 'deal_address_fixes', 'dev_requests'];
// Not here, on purpose: invites, google_tokens and screen_logins. No signed-in account may read google_tokens or
// screen_logins (all access revoked), and only the owner reads invites, so the helper's account cannot select them. scripts/test-helper-db.js fails when a
// table a migration creates is neither in TABLES nor on its exclude list.
const BUCKET = 'property-photos';

const NIGHTLY = /^supabase-nightly-\d{4}-\d{2}-\d{2}$/;
const NIGHTS = 14, MONTHS = 12;
const BIG = 20;   // rows (or photos) a table must have had for a loss of more than half to be flagged

const README = [
  'GVC Workspace — Supabase backup',
  '',
  'One JSON file per table (an array of rows), files/ = the property-photos bucket',
  '(when this backup took it), manifest.json = the counts and warnings. A folder',
  'with no manifest.json never finished.',
  '',
  'Restore only with scripts/restore-backup.js, from the repo. Do not load the',
  'tables one at a time: they point at each other, and most of them are refused.',
  '',
  '1. Check the backup (a private copy in memory, nothing live is touched):',
  '     node scripts/restore-backup.js <this folder> --check       must end RESULT: PASS',
  '2. Stop the desktop app. If only some rows are lost, stop here and repair those',
  '   tables; a full restore is only for a new, empty project.',
  '3. New project: first create the sign-in accounts with the SAME ids as in',
  '   members.json (matthew@, helper@ and team@ are needed by migration 0004), then',
  '   apply supabase/migrations in order.',
  '4. node scripts/restore-backup.js <this folder> <this folder>/restore.sql',
  '     psql "<session pooler connection string>" -f <this folder>/restore.sql',
  '   One transaction: it loads everything or nothing, and refuses a database that',
  '   already holds listings. restore.sql holds private data: never commit it.',
  '5. Photos: upload files/ into the property-photos bucket, same paths.',
  '6. Set up again what a backup does not hold (drive-token function and its secret,',
  '   Google sign-in, the address and key in supabase-config.js and the desktop',
  '   app\'s config, the TV login, the invites).',
  '7. Before starting the desktop app, look for "waiting" or "working" rows in',
  '   asana_writes, folder_requests, piece_requests and dev_requests: they are acted on.',
  '',
  'This PC gone? The copy on Google Drive (My Drive, GVC Workspace Backups) is',
  'locked with the recovery phrase shown when helper/backup-key.js was run. On any',
  'PC with Node 22 or newer, with a fresh copy of the repo:',
  '     node scripts/restore-backup.js --open "<file>.gvcbackup" --to <empty folder>',
  'It asks for the phrase. The folder then holds backup\\ (restore it as above) and',
  'docs\\. A copy opens only with the phrase that was current when it was written.',
  ''
].join('\n');

function readManifest(dir) {
  try { const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); return m && m.tables ? m : null; }
  catch (e) { return null; }
}

/* the newest finished nightly in a folder, other than the one being written: { dir, manifest } or null */
function lastNightly(root, not) {
  let names = [];
  try { names = fs.readdirSync(root).filter(f => NIGHTLY.test(f)).sort().reverse(); } catch (e) { return null; }
  for (const n of names) {
    const dir = path.join(root, n);
    if (not && path.resolve(dir) === path.resolve(not)) continue;
    const manifest = readManifest(dir);
    if (manifest) return { dir, manifest };
  }
  return null;
}

const lost = (before, now) => typeof before === 'number' && before >= BIG && now * 2 < before;

/* a photo named for its own contents (property-library.js hashOf): is this file still those bytes? */
function sameAsName(file) {
  const m = /^([0-9a-f]{40})\.[a-z0-9]+$/i.exec(path.basename(file));
  if (!m) return false;
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 40) === m[1].toLowerCase(); }
  catch (e) { return false; }
}

async function copyBucket(o, out, previousDir, manifest) {
  let files;
  try { files = await o.client.listBucket(o.bucket); }
  catch (e) {
    manifest.bucket = { name: o.bucket, files: 0 };
    manifest.warnings.push('The photos could not be listed, so none were backed up: ' + e.message);
    return;
  }
  const root = path.resolve(out, 'files'), skipped = [], failed = [];
  let written = 0, reused = 0;
  for (const f of files) {
    // a stored name must stay inside files/: no "..", ".", empty parts, drive letters or backslashes
    const segs = f.split('/');
    const dest = path.resolve(root, ...segs);
    if (segs.some(s => s === '' || /^[.\s]+$/.test(s) || /[\\:]/.test(s)) || dest.indexOf(root + path.sep) !== 0) {
      skipped.push(f);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.rmSync(dest, { force: true });   // left by a run that didn't finish: it may be a link into an older backup, so never write through it
    const old = previousDir && path.join(previousDir, 'files', ...segs);
    if (old && sameAsName(old)) {
      try { fs.linkSync(old, dest); } catch (e) { fs.copyFileSync(old, dest); }
      written++; reused++;
      continue;
    }
    try { fs.writeFileSync(dest, await o.client.download(o.bucket, f)); written++; }
    catch (e) { failed.push(f); }
  }
  manifest.bucket = { name: o.bucket, files: written };
  if (reused) manifest.bucket.reused = reused;
  if (skipped.length) { manifest.bucket.skipped = skipped; manifest.warnings.push(skipped.length + ' photo file(s) have a name that can\'t be saved on this PC.'); }
  if (failed.length) { manifest.bucket.failed = failed; manifest.warnings.push(failed.length + ' photo file(s) could not be downloaded.'); }
}

/* o: { client, outDir, tables?, bucket?, previousDir? (default: the newest nightly beside outDir; null: compare with nothing) } */
async function backup(o) {
  const out = o.outDir;
  if (fs.existsSync(path.join(out, 'manifest.json'))) throw new Error('A backup is already in ' + out + '. Pick another folder.');
  let previousDir = o.previousDir;
  if (previousDir === undefined) previousDir = (lastNightly(path.dirname(out), out) || {}).dir;
  const before = (previousDir && readManifest(previousDir)) || { tables: {} };
  fs.mkdirSync(out, { recursive: true });
  const manifest = { takenAt: new Date().toISOString(), tables: {}, bucket: null, warnings: [], flagged: [] };
  const gone = [];
  const flag = (what, was, now) => {
    manifest.flagged.push(what);
    manifest.warnings.push(what + ' had ' + was + ' last time and has ' + now + ' now.');
  };

  for (const t of o.tables || TABLES) {
    let rows;
    try { rows = await o.client.select(t); }
    catch (e) {
      if (e.status !== 404) throw e;
      if (typeof before.tables[t] === 'number') gone.push(t); else manifest.tables[t] = 'not created yet';
      continue;
    }
    const n = await o.client.count(t);
    if (n !== rows.length) throw new Error(t + ': the database counts ' + n + ' rows but ' + rows.length + ' were read. The backup is incomplete.');
    fs.writeFileSync(path.join(out, t + '.json'), JSON.stringify(rows, null, 2));
    manifest.tables[t] = rows.length;
    if (lost(before.tables[t], rows.length)) flag(t, before.tables[t] + ' rows', rows.length);
  }

  if (o.bucket) {
    // the last backup that holds photos is the one to reuse from and compare with
    const had = before.bucket ? before.bucket.files : null;
    await copyBucket(o, out, previousDir, manifest);
    if (lost(had, manifest.bucket.files)) flag('The photo folder', had + ' files', manifest.bucket.files);
  }

  fs.writeFileSync(path.join(out, 'README.txt'), README);
  if (gone.length) {
    throw new Error('The database says ' + gone.join(', ') + (gone.length === 1 ? ' does' : ' do') + ' not exist, but the last backup held ' +
      (gone.length === 1 ? 'it' : 'them') + '. This backup is incomplete.');
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

/* ---------- keeping ---------- */

/* names in, names to remove out. `pattern` says which names are ours and carry the date; anything else is never returned.
   state: { flagged: [names], unfinished: [names] }; every other name is a good backup. */
function surplus(names, pattern, state) {
  const s = state || {}, flagged = new Set(s.flagged || []), unfinished = new Set(s.unfinished || []);
  const all = Array.from(new Set((names || []).filter(n => typeof n === 'string' && pattern.test(n)))).sort();
  const good = all.filter(n => !flagged.has(n) && !unfinished.has(n));
  if (good.length <= NIGHTS || good[good.length - 1] !== all[all.length - 1]) return [];
  const month = n => /\d{4}-\d{2}/.exec(n)[0];
  const keep = new Set(good.slice(-NIGHTS));
  const months = Array.from(new Set(good.map(month))).slice(-MONTHS);
  months.forEach(m => keep.add(good.find(n => month(n) === m)));
  all.forEach((n, i) => {
    if (!flagged.has(n) || month(n) < months[0]) return;
    keep.add(n);
    for (let j = i - 1; j >= 0; j--) if (!flagged.has(all[j]) && !unfinished.has(all[j])) { keep.add(all[j]); break; }
  });
  const oldestNight = good[good.length - NIGHTS];
  return all.filter(n => !keep.has(n) && (!unfinished.has(n) || n < oldestNight));
}
const toRemove = (names, state) => surplus(names, NIGHTLY, state);

/* which of the nightly folders are flagged, and which never finished */
function states(root) {
  const names = fs.readdirSync(root).filter(f => NIGHTLY.test(f));
  const s = { names, flagged: [], unfinished: [] };
  names.forEach(n => {
    const m = readManifest(path.join(root, n));
    if (!m) s.unfinished.push(n); else if (m.flagged && m.flagged.length) s.flagged.push(n);
  });
  return s;
}

function prune(root) {
  const s = states(root), old = toRemove(s.names, s);
  old.forEach(n => fs.rmSync(path.join(root, n), { recursive: true, force: true }));
  return old;
}

/* ---------- the nightly job ---------- */

/* o: { client, outDir (tonight's folder), copyTo? (the folder for the off-PC copy; none: no copy), docsDir?, home?, log? }
   → { ok, warnings, tables, rows, files, removed, outDir, copy: { ok, off, where, error } | null }
   Throws when the backup itself fails; the off-PC copy is made either way, and its failure is only a warning. */
async function nightly(o) {
  const log = o.log || (m => console.log('backup: ' + m));
  const root = path.dirname(o.outDir);
  let m = null, failure = null, removed = [], copy = null;
  const warnings = [];
  try { m = await backup({ client: o.client, outDir: o.outDir, bucket: BUCKET, tables: o.tables }); }
  catch (e) { failure = e; }
  if (m) {
    warnings.push(...m.warnings);
    try { removed = prune(root); } catch (e) { warnings.push('Old backups could not be cleared: ' + e.message); }
  }
  if (o.copyTo) {
    copy = await require('./backup-copy.js').copyOff({ exportsDir: root, docsDir: o.docsDir || path.join(__dirname, '..', 'docs'), dest: o.copyTo, home: o.home });
    if (copy.off) log(copy.error);
    else if (!copy.ok) warnings.push('The copy to Google Drive was not made: ' + copy.error);
    warnings.push(...(copy.warnings || []));
  }
  warnings.forEach(log);
  if (failure) throw failure;
  const counts = Object.values(m.tables).filter(n => typeof n === 'number');
  return { ok: true, warnings, outDir: o.outDir, tables: counts.length, rows: counts.reduce((a, b) => a + b, 0),
    files: m.bucket ? m.bucket.files : 0, removed, copy: copy && { ok: copy.ok, off: copy.off, where: copy.where, error: copy.error } };
}

module.exports = { backup, nightly, toRemove, surplus, states, prune, lastNightly, TABLES, BUCKET, README };

if (require.main === module) {
  const { loadConfig } = require('./config.js');
  const { createClient } = require('./supabase.js');
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const cfg = loadConfig(), client = createClient(cfg);
  const date = new Date().toISOString().slice(0, 10);
  const exportsDir = path.join(__dirname, '..', 'exports');
  const outDir = arg('--out') || path.join(exportsDir, 'supabase-backup-' + date);
  if (!client.ready()) { console.log('No helper account yet: add helperEmail and helperPassword to ' + path.join(cfg.home, 'config.json') + '.'); process.exit(1); }
  const previousDir = (lastNightly(exportsDir) || {}).dir || null;
  backup({ client, outDir, previousDir, bucket: a.includes('--no-files') ? null : BUCKET }).then(m => {
    console.log('Backup written to ' + outDir);
    Object.keys(m.tables).forEach(t => console.log('  ' + t + ': ' + m.tables[t]));
    if (m.bucket) console.log('  ' + m.bucket.name + ': ' + m.bucket.files + ' files');
    m.warnings.forEach(w => console.log('  WARNING: ' + w));
  }, e => { console.log('BACKUP FAILED: ' + e.message); process.exit(1); });
}
