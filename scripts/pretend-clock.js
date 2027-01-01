/* ============================================================
   A pretend clock for the tests, so that a day like New Year's can be tried before it comes:

     node scripts/run-tests.js --all --clock 2027-06-15T17:00:00Z

   scripts/run-tests.js loads this into every test when --clock is given (GVC_TEST_CLOCK). The test's own code, any
   script it runs in a box of its own (vm), a file's own time on the disk and every page it opens in Chromium then go by that moment, and time runs on from there.
   The PC's own clock is never touched.

   A test whose expected words hold a fixed date pins itself the same way, on its first lines:
     require('./pretend-clock.js').pin('2026-12-15T17:00:00Z');
   A pinned test keeps its own day whatever --clock says, so to try one of those on another day, change its pin for that run.
   A program the test starts by itself has the PC's own clock, or --clock's: never the pin.
   ============================================================ */
'use strict';
const Module = require('module'), fs = require('fs'), vm = require('vm');
const Real = Date;
let shift = null, on = false;

/* runs in node, in a vm box and in a page: everything it needs is passed in */
function shiftDate(g, by) {
  const R = g.Date.real || g.Date, now = () => R.now() + by;
  let said = now;   // a test may put its own Date.now in place, and take it out again
  const P = new Proxy(R, {
    construct: (t, a, n) => a.length ? Reflect.construct(t, a, n === P ? t : n) : Reflect.construct(t, [now()], n === P ? t : n),
    apply: () => new R(now()).toString(),
    get: (t, k) => k === 'now' ? said : k === 'real' ? R : Reflect.get(t, k),
    set: (t, k, v) => { if (k === 'now') said = v; else t[k] = v; return true; }
  });
  R.prototype.constructor = P;
  g.Date = P;
}
const code = () => '(' + shiftDate + ')(globalThis, ' + shift + ')';

function pages(pw) {
  const type = pw && pw.chromium;
  if (!type || type.pretendClock) return pw;
  type.pretendClock = true;
  const launch = type.launch;
  type.launch = async function () {
    const b = await launch.apply(type, arguments), newContext = b.newContext, newPage = b.newPage;
    const told = new WeakSet(), tell = async c => { if (!told.has(c)) { told.add(c); await c.addInitScript(code()); } return c; };
    b.newContext = async function () { return tell(await newContext.apply(b, arguments)); };
    b.newPage = async function () { const p = await newPage.apply(b, arguments); await tell(p.context()); return p; };
    return b;
  };
  return pw;
}

/* a lock or a saved piece is judged by its file's time, so those move with the clock: what is read is shifted on, what is set is shifted back */
const KINDS = ['atime', 'mtime', 'ctime', 'birthtime'];
function moved(st) {
  if (!st || typeof st.mtimeMs !== 'number') return st;
  for (const k of KINDS) { const ms = st[k + 'Ms'] + shift; Object.defineProperty(st, k + 'Ms', { value: ms, enumerable: true, configurable: true, writable: true }); Object.defineProperty(st, k, { value: new Date(ms), enumerable: true, configurable: true, writable: true }); }
  return st;
}
function files() {
  const back = t => (t instanceof Real ? t.getTime() : typeof t === 'string' ? (isNaN(+t) ? Real.parse(t) : +t * 1000) : t * 1000) / 1000 - shift / 1000;
  for (const n of ['statSync', 'lstatSync', 'fstatSync']) { const was = fs[n]; fs[n] = Object.assign(function () { return moved(was.apply(fs, arguments)); }, was); }
  for (const n of ['stat', 'lstat', 'fstat']) { const was = fs[n]; fs[n] = function (...a) { const cb = a.pop(); return was.call(fs, ...a, (e, st) => cb(e, moved(st))); }; }
  for (const n of ['stat', 'lstat']) { const was = fs.promises[n]; fs.promises[n] = async function () { return moved(await was.apply(fs.promises, arguments)); }; }
  for (const n of ['utimesSync', 'futimesSync', 'lutimesSync', 'utimes', 'futimes', 'lutimes']) { const was = fs[n]; fs[n] = (p, a, m, cb) => was.call(fs, p, back(a), back(m), cb); }
  { const was = fs.promises.utimes; fs.promises.utimes = (p, a, m) => was.call(fs.promises, p, back(a), back(m)); }
}

function start(at) {
  const t = Real.parse(at);
  if (isNaN(t)) throw new Error('Not a time: ' + at + ' (for example 2027-06-15T17:00:00Z)');
  shift = t - Real.now();
  shiftDate(globalThis, shift);
  if (on) return;
  on = true;
  files();
  const load = Module._load;
  Module._load = function (name) { const m = load.apply(this, arguments); return name === 'playwright' ? pages(m) : m; };
  const make = vm.createContext;
  vm.createContext = function (box) { const had = box && Object.prototype.hasOwnProperty.call(box, 'Date'), c = make.apply(vm, arguments); if (!had) vm.runInContext(code(), c); return c; };
  vm.runInNewContext = function (src, box, o) { return vm.runInContext(src, vm.createContext(box || {}), o); };
}

if (process.env.GVC_TEST_CLOCK) start(process.env.GVC_TEST_CLOCK);
module.exports = { pin: start };
