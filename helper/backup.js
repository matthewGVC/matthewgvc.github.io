/* ============================================================
   BACKUP — every workspace table, and the photo bucket, copied to a local
   folder (plan §11). Run before any migration, and nightly by the helper.

     node helper/backup.js                       → exports/supabase-backup-<date>/
     node helper/backup.js --no-files            tables only
     node helper/backup.js --out <folder>
     node helper/backup.js --accept              the rows the last nightly reported as lost really are gone

   Writes <table>.json for each table, files/<path> for each bucket file,
   manifest.json (row and file counts, warnings) and README.txt (how to restore).
   Never writes into a folder that already holds a backup. Fails loudly when
   the rows read don't match the database's own count. A table that doesn't
   exist yet (before a migration) is noted, not an error; a table the last
   nightly held and the database now says is missing fails the backup (the other
   tables are still saved, but no manifest.json, so it is not counted as one).
   A table that had 20 rows or more and has lost more than half, or had 5 or
   more and is empty, is saved as it is and flagged. It is compared with what it
   held before the loss (manifest.was), so it warns every night until the rows
   are back or --accept writes exports/backup-accepted-<date>.json.

   One nightly a date: when tonight's folder is already finished (a catch-up run
   just after midnight), it is left as it is and nothing is taken again. Folders
   dated after tonight (a wrong clock) are ignored and never removed.

   Photos: a photo's name is the hash of what is in it, so one the last backup
   already holds (and whose bytes still match its name) is hard-linked from
   there, not downloaded again. Every folder stays complete on its own.

   KEEPING (toRemove): the 14 newest good nightlies, the first good one of each
   month for 12 months, and each flagged one with the good one before it. When
   the newest is not good, those rules remove nothing. Over 40 folders (nights
   failing or flagged), the oldest unfinished and then the oldest others go, but
   never the newest good one, the newest of all or a monthly one. Only supabase-nightly-<date>
   folders are ever named; backups made by hand are never touched.

   Needs the helper's account (helper/supabase.js).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const TABLES = ['properties', 'documents', 'photos', 'developments', 'todos', 'members', 'pitches',
  'dev_projects', 'dev_budgets', 'changes', 'floorplans', 'sync_runs', 'de_listings', 'asana_tasks', 'asana_people',
  'places', 'buildings', 'building_changes', 'streeteasy', 'deal_sellers', 'deal_seller_changes', 'client_deal_agents', 'calendar_events', 'showing_feedback', 'typed_showings', 'folder_requests',
  'match_claims', 'piece_requests', 'asana_writes', 'sync_state', 'lead_doors', 'lead_days', 'lead_state', 'dev_pipeline', 'deal_records', 'deal_parties',
  'deal_sold_list', 'deal_closings', 'deal_points', 'deal_address_fixes', 'dev_requests', 'dev_asks', 'source_findings', 'notices', 'job_video', 'job_video_changes', 'asana_users', 'buy_side_answers', 'file_marks', 'piece_asks', 'piece_ask_tasks', 'piece_ask_presses'];
// Not here, on purpose: invites, google_tokens and screen_logins. No signed-in account may read google_tokens or
// screen_logins (all access revoked), and only the owner reads invites, so the helper's account cannot select them. scripts/test-helper-db.js fails when a
// table a migration creates is neither in TABLES nor on its exclude list.
const BUCKET = 'property-photos';

const NIGHTLY = /^supabase-nightly-\d{4}-\d{2}-\d{2}$/;
const NIGHTS = 14, MONTHS = 12;
const MOST = 40;  // folders, however many nights fail or are flagged
const BIG = 20;   // rows (or photos) a table must have had for a loss of more than half to be flagged
const SOME = 5;   // … or for being empty now to be flagged
const CLEARED = ['piece_requests'];   // a queue the app empties itself (piece-build.js): empty is normal
const AGED = ['piece_ask_presses'];   // the database drops rows over 30 days old (0098): fewer, or none, is normal
const dateOf = now => require('./facts-backup.js').dateOf(now || new Date());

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
  'Step 1 and writing restore.sql (step 4) need this once, in the repo:',
  '     cd scripts    then    npm install    then    cd ..',
  'Opening a .gvcbackup file (below) needs no install.',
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
  '   asana_writes, folder_requests, piece_requests, dev_requests, dev_asks, file_marks, piece_ask_tasks',
  '   and piece_ask_presses: they are acted on. A "waiting" ask whose task was made',
  '   after this backup would be made in Asana a second time.',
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

/* the newest finished nightly in a folder, other than `not` and none dated after `upTo`: { dir, manifest } or null */
function lastNightly(root, not, upTo) {
  const last = upTo || dateOf();
  let names = [];
  try { names = fs.readdirSync(root).filter(f => NIGHTLY.test(f) && f.slice(-10) <= last).sort().reverse(); } catch (e) { return null; }
  for (const n of names) {
    const dir = path.join(root, n);
    if (not && path.resolve(dir) === path.resolve(not)) continue;
    const manifest = readManifest(dir);
    if (manifest) return { dir, manifest };
  }
  return null;
}

const lost = (before, now) => typeof before === 'number' && ((before >= BIG && now * 2 < before) || (before >= SOME && now === 0));

/* what each table should be compared with: what the last nightly held, or, for one it flagged, what it held before
   the loss, unless somebody has accepted that night's loss */
function expected(previousDir) {
  const m = (previousDir && readManifest(previousDir)) || { tables: {} };
  let accepted = false;
  if (previousDir) {
    const root = path.dirname(previousDir);
    accepted = fs.readdirSync(root).filter(f => /^backup-accepted-.*\.json$/.test(f)).some(f => {
      try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).night === path.basename(previousDir); } catch (e) { return false; }
    });
  }
  const was = accepted ? {} : m.was || {};
  return {
    tables: m.tables,
    count: t => (t in was ? was[t] : m.tables[t]),
    photos: 'The photo folder' in was ? was['The photo folder'] : m.bucket ? m.bucket.files : null
  };
}

/* --accept: a dated note that the newest nightly's losses are real → the sentences to print */
function accept(root, now) {
  const last = lastNightly(root, null, dateOf(now));
  const was = (last && last.manifest.was) || {};
  const names = Object.keys(was);
  if (!names.length) return ['There is nothing to accept: the last nightly backup reported no lost rows.'];
  const night = path.basename(last.dir);
  const lines = names.map(t => {
    const n = t === 'The photo folder' ? last.manifest.bucket.files : last.manifest.tables[t];
    return 'Accepted: ' + t + ' had ' + was[t] + ' and now has ' + n + '. It is no longer reported as lost.';
  });
  fs.writeFileSync(path.join(root, 'backup-accepted-' + dateOf(now) + '.json'), JSON.stringify({ night, at: (now || new Date()).toISOString(), accepted: lines }, null, 2));
  return lines.concat('The older backups made before the loss stay where they are.');
}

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
  if (previousDir === undefined) previousDir = (lastNightly(path.dirname(out), out, NIGHTLY.test(path.basename(out)) ? out.slice(-10) : null) || {}).dir;
  const before = expected(previousDir);
  fs.mkdirSync(out, { recursive: true });
  // photos left by a run that didn't finish may have gone since; they are links, so removing them leaves older backups alone
  fs.rmSync(path.join(out, 'files'), { recursive: true, force: true });
  const manifest = { takenAt: new Date().toISOString(), tables: {}, bucket: null, warnings: [], flagged: [], was: {} };
  const gone = [];
  const flag = (what, was, now) => {
    manifest.flagged.push(what);
    manifest.was[what] = was;
    manifest.warnings.push(what + ' had ' + was + (what === 'The photo folder' ? ' files' : ' rows') + ' and has ' + now + ' now. If that is right: node helper/backup.js --accept');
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
    if (AGED.indexOf(t) === -1 && lost(before.count(t), rows.length) && !(rows.length === 0 && CLEARED.indexOf(t) !== -1)) flag(t, before.count(t), rows.length);
  }

  if (o.bucket) {
    await copyBucket(o, out, previousDir, manifest);
    if (lost(before.photos, manifest.bucket.files)) flag('The photo folder', before.photos, manifest.bucket.files);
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
   state: { flagged: [names], unfinished: [names], today: 'YYYY-MM-DD' (later ones are left out of it all) };
   every other name is a good backup. */
function surplus(names, pattern, state) {
  const s = state || {}, flagged = new Set(s.flagged || []), unfinished = new Set(s.unfinished || []);
  const date = n => /\d{4}-\d{2}-\d{2}/.exec(n)[0], month = n => date(n).slice(0, 7);
  const all = Array.from(new Set((names || []).filter(n => typeof n === 'string' && pattern.test(n) && !(s.today && date(n) > s.today)))).sort();
  const good = all.filter(n => !flagged.has(n) && !unfinished.has(n));
  const months = Array.from(new Set(good.map(month))).slice(-MONTHS);
  const monthly = new Set(months.map(m => good.find(n => month(n) === m)));
  const gone = new Set();
  if (good.length > NIGHTS && good[good.length - 1] === all[all.length - 1]) {
    const keep = new Set([...good.slice(-NIGHTS), ...monthly]);
    all.forEach((n, i) => {
      if (!flagged.has(n) || month(n) < months[0]) return;
      keep.add(n);
      for (let j = i - 1; j >= 0; j--) if (!flagged.has(all[j]) && !unfinished.has(all[j])) { keep.add(all[j]); break; }
    });
    const oldestNight = good[good.length - NIGHTS];
    all.forEach(n => { if (!keep.has(n) && (!unfinished.has(n) || n < oldestNight)) gone.add(n); });
  }
  /* the upper limit: unfinished ones first, then the oldest */
  const spare = all.filter(n => !gone.has(n) && !monthly.has(n) && n !== good[good.length - 1] && n !== all[all.length - 1]);
  spare.filter(n => unfinished.has(n)).concat(spare.filter(n => !unfinished.has(n)))
    .slice(0, Math.max(0, all.length - gone.size - MOST)).forEach(n => gone.add(n));
  return all.filter(n => gone.has(n));
}
const toRemove = (names, state) => surplus(names, NIGHTLY, state);

/* the nightly folders up to tonight: which are flagged, and which never finished */
function states(root, today) {
  const last = today || dateOf();
  const names = fs.readdirSync(root).filter(f => NIGHTLY.test(f) && f.slice(-10) <= last).sort();
  const s = { names, today: last, flagged: [], unfinished: [] };
  names.forEach(n => {
    const m = readManifest(path.join(root, n));
    if (!m) s.unfinished.push(n); else if (m.flagged && m.flagged.length) s.flagged.push(n);
  });
  return s;
}

function prune(root, today) {
  const s = states(root, today), old = toRemove(s.names, s);
  old.forEach(n => fs.rmSync(path.join(root, n), { recursive: true, force: true }));
  return old;
}

/* ---------- the nightly job ---------- */

/* o: { client, outDir (tonight's folder), copyTo? (the folder for the off-PC copy; none: no copy), docsDir?, home?, log? }
   → { ok, warnings, tables, rows, files, removed, outDir, copy: { ok, off, where, error } | null }
   Throws when the backup itself fails, and then no copy is made. A copy that fails is only a warning. */
async function nightly(o) {
  const log = o.log || (m => console.log('backup: ' + m));
  const root = path.dirname(o.outDir), today = o.outDir.slice(-10);
  let m = readManifest(o.outDir), failure = null, removed = [], copy = null;
  const warnings = [];
  if (!m) {
    try { m = await backup({ client: o.client, outDir: o.outDir, bucket: BUCKET, tables: o.tables }); }
    catch (e) { failure = e; }
  }
  if (m) warnings.push(...(m.warnings || []));
  try { removed = prune(root, today); } catch (e) { warnings.push('Old backups could not be cleared: ' + e.message); }
  if (failure) {
    warnings.forEach(log);
    if (o.copyTo) failure.message += ' No new copy was made to Google Drive.';
    log(failure.message);
    throw failure;
  }
  if (o.copyTo) {
    copy = await require('./backup-copy.js').copyOff({ exportsDir: root, docsDir: o.docsDir || path.join(__dirname, '..', 'docs'), dest: o.copyTo, home: o.home, now: new Date(today + 'T12:00:00') });
    if (copy.off) log(copy.error);
    else if (!copy.ok) warnings.push('The copy to Google Drive was not made: ' + copy.error);
    warnings.push(...(copy.warnings || []));
  }
  warnings.forEach(log);
  const counts = Object.values(m.tables).filter(n => typeof n === 'number');
  return { ok: true, warnings, outDir: o.outDir, tables: counts.length, rows: counts.reduce((a, b) => a + b, 0),
    files: m.bucket ? m.bucket.files : 0, removed, copy: copy && { ok: copy.ok, off: copy.off, where: copy.where, error: copy.error } };
}

module.exports = { backup, nightly, accept, toRemove, surplus, states, prune, lastNightly, TABLES, BUCKET, README };

if (require.main === module) {
  const { loadConfig } = require('./config.js');
  const { createClient } = require('./supabase.js');
  const a = process.argv.slice(2), arg = k => { const i = a.indexOf(k); return i === -1 ? null : a[i + 1]; };
  const exportsDir = path.join(__dirname, '..', 'exports');
  if (a.includes('--accept')) { accept(exportsDir).forEach(l => console.log(l)); process.exit(0); }
  const cfg = loadConfig(), client = createClient(cfg);
  const date = new Date().toISOString().slice(0, 10);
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
