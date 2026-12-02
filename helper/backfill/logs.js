/* ============================================================
   BACKFILL LOGS: reading the run and undo logs (stage 3; the one definition of a line is
   Task 7's "The run log"). Reads only: nothing here writes, moves or deletes.

     readLogs(dir) -> [line]   every line of <dir>/backfill-log-*.jsonl and
                               <dir>/backfill-undo-*.jsonl, sorted by `at`. Each line read
                               from a file also carries file: '<file name>' (not part of the
                               written line; keptOps uses it to tell one run from another).
                               A missing dir is []. A line that isn't JSON is left out.
     rowStatus(priorLogs, rowId) -> 'done' | 'undone' | null
                               the state of the row's newest `row-end` line, by `at`, across
                               both kinds of log: 'done' means applied; 'undone' or null not.
     keptOps(priorLogs) -> { [rowId]: [{ from, to, why }] }
                               the `kept` lines (state 'skipped', why 'clash' | 'paperwork') of
                               each row's newest run, for rows whose status is 'done'. The newest
                               run is the log file of the row's newest done `row-end`; for lines
                               with no file (tests, an array built by hand) it is the kept lines
                               after the row's previous `row-end` and up to that one.
                               Words only: the plan never leaves an op out because of them.

   A line: { at, row, op, state, from?, to?, path?, why?, before?, after?, undoes? }.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');

const FILE = /^backfill-(log|undo)-.*\.jsonl$/;

function readLogs(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  const out = [];
  names.filter(n => FILE.test(n)).sort().forEach(n => {
    let text;
    try { text = fs.readFileSync(path.join(dir, n), 'utf8'); } catch (e) { return; }
    text.split(/\r?\n/).forEach(l => {
      if (!l.trim()) return;
      try { const o = JSON.parse(l); if (o && typeof o === 'object') out.push(Object.assign({}, o, { file: n })); } catch (e) { /* a torn last line */ }
    });
  });
  return sortByAt(out);
}

/* stable: lines with one `at` keep their file order */
function sortByAt(lines) {
  return lines.map((l, i) => [l, i]).sort((a, b) => {
    const x = String(a[0].at || ''), y = String(b[0].at || '');
    return x < y ? -1 : x > y ? 1 : a[1] - b[1];
  }).map(p => p[0]);
}

function rowEnds(priorLogs, rowId) {
  return sortByAt((priorLogs || []).filter(l => l && l.op === 'row-end' && l.row === rowId));
}

function rowStatus(priorLogs, rowId) {
  const ends = rowEnds(priorLogs, rowId);
  if (!ends.length) return null;
  const s = ends[ends.length - 1].state;
  return s === 'done' ? 'done' : s === 'undone' ? 'undone' : null;
}

function keptOps(priorLogs) {
  const lines = sortByAt(priorLogs || []);
  const rows = Array.from(new Set(lines.filter(l => l && l.row).map(l => l.row)));
  const out = {};
  rows.forEach(id => {
    if (rowStatus(lines, id) !== 'done') return;
    const ends = rowEnds(lines, id), last = ends[ends.length - 1];
    let mine;
    if (last.file) mine = lines.filter(l => l.row === id && l.file === last.file);
    else {
      const prev = ends.length > 1 ? String(ends[ends.length - 2].at || '') : '';
      mine = lines.filter(l => l.row === id && String(l.at || '') > prev && String(l.at || '') <= String(last.at || ''));
    }
    const kept = mine.filter(l => l.op === 'kept').map(l => ({ from: l.from || l.path || null, to: l.to || null, why: l.why || null }));
    if (kept.length) out[id] = kept;
  });
  return out;
}

module.exports = { readLogs, rowStatus, keptOps };
