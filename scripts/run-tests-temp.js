/* ============================================================
   One temporary folder for each run of scripts/run-tests.js, gone when the run ends.

   open() makes <temp>/gvc-run-XXXXXX and starts a small cleaner: this same file, in a process of its own.
   job(n, label) makes one test's folder inside it, and env(dir) points that test's TEMP, TMP and TMPDIR there.
   close(keep) has the cleaner delete the folder, except the kept tests' (a failed test's files help find the fault).

   The cleaner also acts when the run is stopped or killed: it sees that the run's process has ended, and keeps nothing.
   So that stopping the run and everything it started doesn't take the cleaner too, a helper in between starts it
   and ends: the cleaner is then nobody's child. Turning the PC off still leaves the folder behind.

   It deletes only the folder its own run made: the name has to be ours, and it has to be the same folder on the
   disk as when the run began. A link inside is taken away itself; what it points to is never opened.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');

const NAME = /^gvc-run-[A-Za-z0-9]{6}$/, WORD = 'end.json';   // WORD: the run's last word to the cleaner, inside the run's folder
const sleep = ms => new Promise(r => setTimeout(r, ms));
const gone = e => e.code === 'ENOENT';

/* what the disk itself calls this folder: null for a link, a file or nothing */
function idOf(dir) {
  try { const s = fs.lstatSync(dir, { bigint: true }); return s.isDirectory() && !s.isSymbolicLink() ? s.dev + ':' + s.ino : null; }
  catch (e) { return null; }
}

/* one file or link, never what a link points to */
function drop(p, link) {
  try { fs.unlinkSync(p); }
  catch (e) {
    if (gone(e)) return true;
    try {
      if (link) fs.rmdirSync(p);                             // takes away a link to a folder; a real folder with anything in it is refused
      else { fs.chmodSync(p, 0o666); fs.unlinkSync(p); }     // a read-only file on Windows
    } catch (e2) { return gone(e2); }
  }
  return true;
}

/* One thing in a folder, as the folder's own listing gives it. Both the listing and lstat are asked whether it is a link:
   for a junction to a whole drive (\\?\Volume{...}) lstat says plain folder, and only the listing says link. */
function remove(dir, entry) {
  const p = path.join(dir, entry.name);
  if (entry.isSymbolicLink()) return drop(p, true);          // first: lstat finds nothing at a drive link that points nowhere
  let s; try { s = fs.lstatSync(p); } catch (e) { return gone(e); }
  if (s.isSymbolicLink()) return drop(p, true);
  return s.isDirectory() ? empty(p) : drop(p);
}

/* empties and removes a folder already known to be a real one; true when nothing is left of it */
function empty(dir) {
  let all = true, list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return gone(e); }
  for (const e of list) if (!remove(dir, e)) all = false;
  if (!all) return false;
  try { fs.rmdirSync(dir); } catch (e) { return gone(e); }
  return true;
}

/* the same for any path, looked up in its parent's listing first, so a link is only taken away */
function removeTree(dir) {
  const parent = path.dirname(dir), name = path.basename(dir);
  let entry; try { entry = fs.readdirSync(parent, { withFileTypes: true }).find(e => e.name === name); } catch (e) { return gone(e); }
  return !entry || remove(parent, entry);
}

/* one try at the run's folder: true when only what is kept is left. `id` is what the folder was when it was made. */
function clean(dir, id, keep) {
  if (!NAME.test(path.basename(dir))) return true;
  const now = idOf(dir);
  if (now === null || now !== id) return true;    // gone already, or no longer the folder this run made: not ours to touch
  if (!keep.length) return empty(dir);
  let all = true;
  let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return gone(e); }
  for (const e of list) if (!keep.includes(e.name) && !remove(dir, e)) all = false;
  return all;
}

function open() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-run-')), id = idOf(dir);
  // detached: Ctrl+C in the run's window doesn't reach it. In the temp folder: it never holds the repo's folder open.
  spawn(process.execPath, [__filename, '--start', dir, id, String(process.pid)], { cwd: os.tmpdir(), detached: true, windowsHide: true, stdio: 'ignore' })
    .on('error', () => {}).unref();
  return {
    dir,
    job(n, label) { const d = path.join(dir, n + '-' + label.replace(/\.js\b/, '').replace(/[^A-Za-z0-9]+/g, '-')); fs.mkdirSync(d); return d; },
    env: d => ({ TEMP: d, TMP: d, TMPDIR: d }),
    /* keep: the job folders to leave. Returns the ones that hold anything, and whether the rest is gone. */
    async close(keep) {
      keep = (keep || []).filter(d => { try { return fs.readdirSync(d).length > 0; } catch (e) { return false; } });
      const names = keep.map(d => path.basename(d));
      try { fs.writeFileSync(path.join(dir, WORD + '.new'), JSON.stringify({ keep: names })); fs.renameSync(path.join(dir, WORD + '.new'), path.join(dir, WORD)); }
      catch (e) { /* the cleaner still acts when this process ends */ }
      const done = () => { try { const now = fs.readdirSync(dir); return names.length > 0 && now.every(n => names.includes(n)); } catch (e) { return gone(e); } };
      const until = Date.now() + 15000;
      while (!done() && Date.now() < until) await sleep(50);
      return { kept: keep, clean: done() };
    }
  };
}

/* ---------- the cleaner ---------- */
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function cleaner(dir, id, pid) {
  let word = null;
  const read = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, WORD), 'utf8')); } catch (e) { return null; } };
  while (!(word = read())) {
    if (idOf(dir) !== id) return;                             // the folder is gone: nothing to do
    if (!alive(pid)) { word = read(); break; }                // stopped, unless its last word came just before it ended
    await sleep(200);
  }
  const keep = word && Array.isArray(word.keep) ? word.keep : [];
  // a browser can hold a file for a moment, and after a stop the tests already going still run to their end
  const until = Date.now() + (word ? 60000 : 300000);
  while (!clean(dir, id, keep) && Date.now() < until) await sleep(500);
}

module.exports = { open, clean, removeTree, idOf };
if (require.main === module) {
  const [what, dir, id, pid] = process.argv.slice(2);
  if (what === '--clean') cleaner(dir, id, +pid);
  if (what === '--start') spawn(process.execPath, [__filename, '--clean', dir, id, pid], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
}
