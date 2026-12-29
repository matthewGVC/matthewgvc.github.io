/* ============================================================
   BACKUP COPY — a second copy off this PC: one encrypted file a night, named
   for the night it holds, with that nightly (backup\) and the docs folder
   (docs\), which exists nowhere else, in a private folder of the owner's own Google Drive.

     copyOff({ exportsDir, docsDir, dest, home?, now?, waits? })
       → { ok, off, where, error, warnings, skipped, removed }      never throws

   Only the public key is on this PC (backup-key.json in the helper's home, made
   by backup-key.js), so it can write copies and cannot read them. With no key
   saved nothing is copied: off is true, and that is not a failure.

   The night before is copied too when its file is missing (a restart between
   the backup and the copy). Folders dated after today are ignored.

   The zip is made in memory and checked there, encrypted, written as
   <name>.gvcbackup.tmp, read back (byte for byte), then renamed. The plain
   zip is never written to any disk. How to open one: restore-backup.js --open.
   Kept: the 14 newest and the first of each month for 12 months, by the same
   rule as the folders (backup.js). Only files with exactly those two names are
   ever removed or replaced.

   It refuses anywhere on a shared drive, and a destination whose parent folder
   is not there (Google Drive not running: G: is missing). It never takes
   anything from the helper's home (.gvc-helper), follows no link or junction,
   and leaves out a docs file whose name looks like a key or a password.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { sealCopy, readZip } = require('../scripts/restore-backup.js');   // the file format lives with the script that opens it

const COPY = /^GVC Workspace backup \d{4}-\d{2}-\d{2}\.gvcbackup$/;
const PART = /^GVC Workspace backup \d{4}-\d{2}-\d{2}\.gvcbackup\.tmp$/;
const nameOf = date => 'GVC Workspace backup ' + date + '.gvcbackup';
const KEY_FILE = 'backup-key.json';
const OFF = 'No copy to Google Drive yet: the recovery phrase has not been made (run node helper/backup-key.js).';

/* the saved public key: 32 bytes, or null when none was made. A damaged file is an error, never "off". */
function publicKey(home) {
  let text;
  try { text = fs.readFileSync(path.join(home, KEY_FILE), 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  let raw = null, id = null;
  try { const k = JSON.parse(text); if (k.version === 1) { raw = Buffer.from(k.publicKey, 'base64'); id = k.id; } } catch (e) { /* below */ }
  // the id is the key's own hash: a key changed by one bit would seal copies nothing could ever open
  if (!raw || raw.length !== 32 || crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) !== id) throw new Error('The saved backup key does not read. Make a new one with node helper/backup-key.js --replace.');
  return raw;
}

function looksSecret(name) {
  const n = name.toLowerCase();
  return /\.(pem|key|p12|pfx|ppk|jks|keystore|kdbx|env)$/.test(n) || /^\.env|^id_(rsa|ed25519|ecdsa|dsa)/.test(n)
    || /^(google-.*|fub|config|client_secret.*|.*service[-_]?account.*)\.json$/.test(n)
    || /password|passwd|secret|credential|api[-_ ]?key|private[-_ ]?key/.test(n)
    // "token" and "key" alone only in data files: a stylesheet of design tokens is not a secret
    || (/(^|[-_. ])(tokens?|keys?)([-_. ]|$)/.test(n) && (/\.(json|txt|ini|ya?ml|csv|toml)$/.test(n) || n.indexOf('.') === -1));
}

const inHome = p => /(^|[\\/])\.gvc-helper([\\/]|$)/i.test(p);
const onSharedDrive = p => /(^|[\\/])(shared drives|\.shortcut-targets-by-id)([\\/]|$)/i.test(p);
const real = p => { try { return fs.realpathSync(p); } catch (e) { return path.resolve(p); } };

/* every file under a folder, as { name (in the zip), file }. Links and junctions are not followed. */
function walk(dir, prefix, out, leaveOut) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name), name = prefix + '/' + e.name;
    if (e.isSymbolicLink() || e.name === '.gvc-helper' || (leaveOut && leaveOut(e.name))) { out.skipped.push(name); continue; }
    if (e.isDirectory()) walk(file, name, out, leaveOut);
    else if (e.isFile()) out.files.push({ name, file });
  }
}

/* ---------- a plain zip: names in UTF-8, pictures stored, the rest deflated ---------- */
function makeZip(entries) {
  const parts = [], central = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const stored = /\.(jpe?g|png|webp|gif|zip|pdf|mp4)$/i.test(e.name);
    const body = stored ? e.data : zlib.deflateRawSync(e.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(stored ? 0 : 8, 8); head.writeUInt32LE(0x00210000, 10);   // dated 1980-01-01
    head.writeUInt32LE(zlib.crc32(e.data), 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(e.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); head.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    central.push(c, name);
    parts.push(head, name, body);
    at += head.length + name.length + body.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  if (entries.length > 0xffff || at + dir.length > 0xfffffffe) throw new Error('Too big for one zip.');
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat(parts.concat(dir, end));
}

/* does the file hold exactly these bytes? Google Drive can show a new file cut short for a moment (5 of 8 writes on 2026-12-29, all whole 0.2 s later),
   so a wrong answer is looked at again after each wait. A file still wrong at the last look is wrong. */
async function readsBack(file, bytes, waits) {
  for (const ms of waits || [0, 500, 1000, 2000, 5000, 10000]) {
    if (ms) await new Promise(done => setTimeout(done, ms));
    if (bytes.equals(await fs.promises.readFile(file))) return true;
  }
  return false;
}

/* one nightly folder and the docs, sealed into one file */
async function sealFolder(dir, docsDir, file, key, result, waits) {
  const list = { files: [], skipped: [] };
  if (inHome(real(dir))) throw new Error('A backup is never read from the helper\'s own folder.');
  walk(dir, 'backup', list);
  if (docsDir && fs.existsSync(docsDir) && !inHome(real(docsDir))) walk(docsDir, 'docs', list, looksSecret);
  else result.warnings = ['The docs folder was not found, so the copy holds the backup only.'];
  result.skipped = list.skipped;
  const entries = [];
  for (const f of list.files) entries.push({ name: f.name, data: await fs.promises.readFile(f.file) });

  const part = file + '.tmp', zip = makeZip(entries);
  /* this PC cannot open the finished file, so the zip is proved here, before it is sealed */
  const inside = readZip(zip);
  if (inside.length !== entries.length || inside.some((e, i) => e.name !== entries[i].name || !e.data.equals(entries[i].data)))
    throw new Error('The zip did not read back as it was made.');
  const sealed = sealCopy(zip, key);
  await fs.promises.writeFile(part, sealed);
  if (!await readsBack(part, sealed, waits)) throw new Error('The file on Drive is not what was written.');
  await fs.promises.rename(part, file);
}

async function copyOff(o) {
  const result = { ok: false, off: false, where: null, error: null, warnings: [], skipped: [], removed: [] };
  try {
    const key = publicKey(o.home || require('./config.js').home());
    if (!key) return Object.assign(result, { off: true, error: OFF });
    const B = require('./backup.js'), dateOf = require('./facts-backup.js').dateOf;
    const dest = path.resolve(o.dest);
    if (onSharedDrive(dest) || inHome(dest)) throw new Error('The copy never goes to a shared drive or the helper\'s own folder.');
    const parent = path.dirname(dest);
    if (!fs.existsSync(parent)) throw new Error(parent + ' is not there. Is Google Drive running?');
    if (onSharedDrive(real(fs.existsSync(dest) ? dest : parent))) throw new Error('That folder leads to a shared drive.');
    const today = dateOf(o.now || new Date());
    const s = B.states(o.exportsDir, today);
    const finished = s.names.filter(n => s.unfinished.indexOf(n) === -1);
    if (!finished.length) throw new Error('There is no finished nightly backup to copy.');
    const fileOf = n => path.join(dest, nameOf(n.slice(-10)));
    const newest = finished[finished.length - 1];
    const wanted = finished.slice(-2).filter(n => n === newest || !fs.existsSync(fileOf(n)));

    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(dest).filter(f => PART.test(f)).forEach(f => fs.rmSync(path.join(dest, f), { force: true }));
    for (const n of wanted) {
      await sealFolder(path.join(o.exportsDir, n), o.docsDir, fileOf(n), key, result, o.waits);
      result.where = fileOf(n);
    }
    result.ok = true;

    try {
      const flagged = s.flagged.map(n => nameOf(n.slice(-10)));
      for (const old of B.surplus(fs.readdirSync(dest), COPY, { flagged, today })) {
        fs.rmSync(path.join(dest, old), { force: true });
        result.removed.push(old);
      }
    } catch (e) { result.warnings.push('Old copies could not be cleared: ' + e.message); }
  } catch (e) {
    result.error = e.message;
  }
  return result;
}

module.exports = { copyOff, makeZip, readZip, looksSecret, publicKey, KEY_FILE };
