/* node scripts/test-run-temp.js: a test run's own temporary folder (scripts/run-tests-temp.js): gone at the end, after a
   failure and after a stop; never a folder the run didn't make, and never through a link */
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const T = require('./run-tests-temp.js');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log(name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'gvc-run-test-'));
const put = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s || 'x'); return f; };
const until = async (f, ms) => { const end = Date.now() + (ms || 15000); while (Date.now() < end) { if (f()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
const link = (target, at) => fs.symlinkSync(target, at, 'junction');

(async () => {
  // links point at these; they must be whole at the end
  const outside = path.join(HOME, 'outside'), precious = put(path.join(outside, 'deep', 'precious.txt'), 'keep me');

  {
    const r = T.open(), a = r.job(1, 'test-a.js'), b = r.job(2, 'test-b.js 1/3');
    check('one folder for the run, one in it for each test', [path.dirname(r.dir), /^gvc-run-[A-Za-z0-9]{6}$/.test(path.basename(r.dir)), path.dirname(a) === r.dir, path.basename(a), path.basename(b)], [os.tmpdir(), true, true, '1-test-a', '2-test-b-1-3']);
    check('a test is told of its own folder, by every name', r.env(a), { TEMP: a, TMP: a, TMPDIR: a });
    const seen = await new Promise(done => { let o = ''; const c = spawn(process.execPath, ['-p', 'require("os").tmpdir()'], { env: Object.assign({}, process.env, r.env(a)), windowsHide: true }); c.stdout.on('data', d => o += d); c.on('close', () => done(o.trim())); });
    check('and its own temporary files go there', seen, a);
    put(path.join(a, 'x', 'y', 'z.txt')); fs.chmodSync(put(path.join(b, 'locked.txt')), 0o444);
    link(outside, path.join(a, 'x', 'to-outside')); link(path.join(HOME, 'nowhere'), path.join(b, 'to-nothing'));
    const end = await r.close([]);
    check('all of it is gone at the end, a read-only file and links included', [end, fs.existsSync(r.dir)], [{ kept: [], clean: true }, false]);
    check('what a link pointed to is untouched', fs.readFileSync(precious, 'utf8'), 'keep me');
  }
  {
    const r = T.open(), good = r.job(1, 'good.js'), bad = r.job(2, 'bad.js'), empty = r.job(3, 'empty.js');
    put(path.join(good, 'g.txt')); put(path.join(bad, 'evidence.txt'), 'why'); link(outside, path.join(bad, 'to-outside'));
    const end = await r.close([bad, empty]);
    check('a failed test\'s folder is kept, the rest goes, and an empty one is not kept', [end, fs.readdirSync(r.dir), fs.readFileSync(path.join(bad, 'evidence.txt'), 'utf8')], [{ kept: [bad], clean: true }, ['2-bad'], 'why']);
    T.removeTree(r.dir);
    check('removing it later leaves what its link pointed to', [fs.existsSync(r.dir), fs.existsSync(precious)], [false, true]);
  }
  {
    // two runs at once, and one is killed outright
    const other = T.open(), mine = put(path.join(other.job(1, 'other.js'), 'mine.txt'));
    const code = 'const r = require(' + JSON.stringify(path.join(__dirname, 'run-tests-temp.js')) + ').open(); require("fs").writeFileSync(require("path").join(r.job(1, "t.js"), "f.txt"), "x"); console.log(r.dir); setInterval(() => {}, 1000);';
    const run = spawn(process.execPath, ['-e', code], { windowsHide: true });
    let said = ''; run.stdout.on('data', d => said += d);
    await until(() => said.includes('\n'));
    const dir = said.trim();
    check('the other run has its own folder', [dir !== other.dir, fs.existsSync(path.join(dir, '1-t', 'f.txt'))], [true, true]);
    run.kill('SIGKILL');
    check('a run that is killed still has its folder removed', await until(() => !fs.existsSync(dir)), true);
    check('and the run beside it keeps its own', fs.existsSync(mine), true);
    if (process.platform === 'win32') {
      // stopped by force with everything it started, as a task manager or a stopped background job does
      const tree = spawn(process.execPath, ['-e', code], { windowsHide: true });
      let t = ''; tree.stdout.on('data', d => t += d);
      await until(() => t.includes('\n')); await new Promise(r => setTimeout(r, 1000));
      const there = fs.existsSync(t.trim());
      require('child_process').spawnSync('taskkill', ['/F', '/T', '/PID', String(tree.pid)], { windowsHide: true });
      check('so does a run stopped with everything it started', [there, await until(() => !fs.existsSync(t.trim()))], [true, true]);
    }
    await other.close([]);
  }
  {
    // clean() itself: only the folder the run made
    const make = n => { const d = path.join(HOME, n); put(path.join(d, 'f.txt')); return d; };
    const wrong = make('gvc-helper'), taken = make('gvc-run-abc123'), was = T.idOf(taken);
    check('a folder with any other name is left alone', [T.clean(wrong, T.idOf(wrong), []), fs.existsSync(path.join(wrong, 'f.txt'))], [true, true]);
    fs.renameSync(taken, path.join(HOME, 'moved')); make('gvc-run-abc123');
    check('another folder that took the name is left alone', [T.clean(taken, was, []), fs.existsSync(path.join(taken, 'f.txt'))], [true, true]);
    const asLink = path.join(HOME, 'gvc-run-lnk123'); link(outside, asLink);
    check('a link in the folder\'s place is not followed', [T.idOf(asLink), T.clean(asLink, T.idOf(outside), []), fs.existsSync(precious)], [null, true, true]);
    check('no id, no deleting', [T.clean(taken, undefined, []), T.clean(taken, 'null', []), fs.existsSync(path.join(taken, 'f.txt'))], [true, true, true]);
    check('the right folder goes', [T.clean(taken, T.idOf(taken), []), fs.existsSync(taken)], [true, false]);
  }
  if (process.platform === 'win32') {
    // a junction that names the drive by its id: lstat calls it a plain folder
    const vol = require('child_process').spawnSync('mountvol', [path.parse(outside).root, '/L'], { encoding: 'utf8', windowsHide: true }).stdout.trim();
    const d = path.join(HOME, 'by-volume'), at = path.join(d, 'to-outside'); fs.mkdirSync(d);
    link(vol + fs.realpathSync.native(outside).slice(path.parse(outside).root.length), at);
    check('a link that names the drive by its id is a link too', [/^\\\\\?\\Volume/.test(vol), fs.existsSync(path.join(at, 'deep', 'precious.txt')), T.removeTree(d), fs.existsSync(d), fs.existsSync(precious)], [true, true, true, false, true]);
    fs.mkdirSync(d); link(vol + 'no-such-gvc-folder', path.join(d, 'to-nothing'));
    check('one that points nowhere is taken away as well', [fs.readdirSync(d).length, T.removeTree(d), fs.existsSync(d)], [1, true, false]);
    const itself = path.join(HOME, 'itself'); link(vol + fs.realpathSync.native(outside).slice(path.parse(outside).root.length), itself);
    check('asked to remove a link itself, it takes only the link', [T.removeTree(itself), fs.readdirSync(HOME).includes('itself'), fs.existsSync(precious)], [true, false, true]);
  }
  check('everything a link pointed to is whole', fs.readFileSync(precious, 'utf8'), 'keep me');
  T.removeTree(HOME);
  console.log(pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
