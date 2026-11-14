/* ============================================================
   BACKFILL PLAN BUILDINGS: the NYC building folders (rule 6 of helper/backfill/plan.js).

   Pure. One B: row per building folder in the snapshot whose name isn't the rule:
     - the rule is ruleName(folder, { market: 'NYC' }).base, when sure and with no unit;
       otherwise a question-only row ("A unit or a nickname in a building folder's name");
     - folders wanting one name: the one already on it (else the first by name order, renamed to
       it in its own row) is the target; each other is a merge row into it, after the target's
       row, with the question "These folders become one";
     - every rename or merge carries a db-folder for each properties / pitches / dev_projects row
       stored at or under the building (repoint only for a row stored at a merged folder itself).
   `00 Templates` and any name not starting with a digit: no row.

     planBuildings(ctx) -> { rows, moves: [{ id, op, from, to }], unsure: [{ id, path }] }
   ============================================================ */
'use strict';

const N = require('../../assets/js/naming.js');
const T = require('./plan-tree.js');
const { P } = T;

const ROOT = 'GVC - New York/Building Information';

function dbFolders(ctx, from, to, merge, shared) {
  const ops = [];
  ctx.stored.forEach(s => {
    if (!P.under(s.folder, from)) return;
    if ((shared || []).some(k => P.under(s.folder, from + '/' + k))) return;   // a unit in both: it stays, so does its row
    const op = { op: 'db-folder', table: s.table, id: s.id, from: s.folder, to: P.rebase(s.folder, from, to) };
    if (merge && P.lc(s.folder) === P.lc(from)) op.repoint = true;
    ops.push(op);
  });
  return ops;
}

function planBuildings(ctx) {
  const out = { rows: [], moves: [], unsure: [] };
  const node = ctx.snapshot && ctx.snapshot.roots && ctx.snapshot.roots[ROOT];
  if (!node || T.closed(node)) return out;
  const row = (name, extra) => Object.assign({ id: 'B:' + name, kind: 'building', market: 'NYC', tasks: [], workspaceName: name,
    proposedName: null, type: null, folderNow: ROOT + '/' + name, folderWant: null, inside: [], fields: [], questions: [], ops: [] }, extra);

  const folders = (node.dirs || []).filter(d => !d.file && !d.paperwork && /^\d/.test(d.name) && d.name.trim().toLowerCase() !== '00 templates')
    .slice().sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const want = new Map();   // lc rule name -> [folder names]
  folders.forEach(d => {
    const r = N.ruleName(d.name, { market: 'NYC' });
    if (!r.sure || / - /.test(r.base)) {
      const q = "A unit or a nickname in a building folder's name: " + d.name + (r.sure ? '' : ' (' + r.why + ')');
      out.rows.push(row(d.name, { questions: [q] }));
      out.unsure.push({ id: 'B:' + d.name, path: ROOT + '/' + d.name });
      return;
    }
    const w = N.folderNameOf(r.base), k = w.toLowerCase();
    if (!want.has(k)) want.set(k, { name: w, members: [] });
    want.get(k).members.push(d.name);
  });

  want.forEach(g => {
    const target = g.members.indexOf(g.name) !== -1 ? g.name : g.members[0];
    const to = ROOT + '/' + g.name, targetId = 'B:' + target;
    if (target !== g.name) {
      const from = ROOT + '/' + target;
      const ops = [{ op: 'rename', from, to }].concat(dbFolders(ctx, from, to, false));
      out.rows.push(row(target, { proposedName: g.name, folderWant: to, ops }));
      out.moves.push({ id: targetId, op: 'rename', from, to });
    }
    const nodeOf = name => (node.dirs || []).find(x => !x.file && x.name === name);
    g.members.filter(m => m !== target).forEach(m => {
      const from = ROOT + '/' + m;
      const tk = new Set(((nodeOf(target) || {}).dirs || []).map(x => x.name.toLowerCase()));
      const shared = ((nodeOf(m) || {}).dirs || []).filter(x => !x.file && tk.has(x.name.toLowerCase())).map(x => x.name).sort();
      const ops = [{ op: 'merge', from, to }].concat(dbFolders(ctx, from, to, true, shared));
      out.rows.push(row(m, { proposedName: g.name, folderWant: to, ops, after: targetId, questions: ['These folders become one: ' + m + ' and ' + target] }));
      out.moves.push({ id: 'B:' + m, op: 'merge', from, to, shared });
    });
  });
  return out;
}

module.exports = { planBuildings, ROOT };
