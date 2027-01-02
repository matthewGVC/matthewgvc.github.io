/* ============================================================
   NEAR CHECK: the desktop app's side of near-home.js. Before it makes a listing's task, a pitch, a folder or a development it asks the same question the forms
   ask, of everything it can read, so an old page, two people at once or a folder no page can see never gets a home we have a second time.

     nearData(db, market, all, project, race) → what NEAR.found looks through: all = { props, pitches }, read already; the developments, the pipeline lines and the
                                               listing tasks with no page here are read now. project: the market's listing project in Asana (none: every one's).
                                               race: what each read is waited for with (a budget)
     nearStop(list, req, more, made)          → stops, in words, with the ones the person hasn't said are different (req.different_from, 0108) kept on the error as
                                               `near`, for the request and its page; quiet when none is left. more: what to do, when it isn't the usual; made: what was made by then
   ============================================================ */
'use strict';
const NEAR = require('../assets/js/near-home.js');

async function nearData(db, market, all, project, race) {
  const r = race || (p => p);
  return {
    props: all.props, pitches: all.pitches,
    devs: await r(db.select('dev_projects', { market }, 'id,slug,label,market,status,archived_at,facts')),
    lines: await r(db.select('dev_pipeline', { state: market }, 'asana_gid,name,state,dev_project_id,gone_at')),
    tasks: await r(db.select('asana_tasks', Object.assign({ kind: 'listing', ignored: false }, project ? { project_gid: String(project) } : {}), 'gid,name,section,completed_at,fields,property_id,pitch_id,ignored', { where: ['property_id=is.null'] }))
  };
}
function nearStop(list, req, more, made) {
  const left = NEAR.left(list, req.different_from), say = left.length && NEAR.say(left, more, made);
  if (say) throw Object.assign(new Error(say), { status: 409, say, near: NEAR.kept(left) });
}
module.exports = { nearData, nearStop };
