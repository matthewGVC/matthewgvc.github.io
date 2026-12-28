/* Is a task's stored line (asana_tasks) already what this run would write? Only the columns being written are compared, and
   not last_seen, the time of the read: without this, 690 unchanged lines were written again every half hour.
   sameTask(stored, row) → true when nothing would change; false when there is no stored line, or a column was not read. */
'use strict';
const TIMES = ['completed_at', 'modified_at'];   // sent as ...Z, stored as ...+00:00

/* one text for a value whatever order its keys come in: Postgres keeps jsonb keys in its own order */
function text(v) {
  if (v === undefined || v === null) return 'null';
  if (Array.isArray(v)) return '[' + v.map(text).join(',') + ']';
  if (typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + text(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
const time = v => (v ? Date.parse(v) : null);

function sameTask(stored, row) {
  if (!stored) return false;
  return Object.keys(row).every(k => k === 'last_seen' || (k in stored &&
    (TIMES.indexOf(k) !== -1 ? time(stored[k]) === time(row[k]) : text(stored[k]) === text(row[k]))));
}

module.exports = { sameTask };
