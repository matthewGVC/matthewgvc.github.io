/* ============================================================
   JOB PAGE: the one way the page saves (Slice 3, S4).

     GVC_JP.save(table, row, set, changes) → Promise<row>
       Calls save_job (migration 0007): the row change and its change-log
       rows together, or nothing. set = {} with note-only changes is a note.
       When someone (or the helper) saved the job first, the page reloads
       and the promise rejects with "This page changed a moment ago.
       Reloaded; try again." (err.conflict = true).
     GVC_JP.saveBuilding(building, set, changes) → Promise: save_building (0028), the same conflict sentence
     GVC_JP.reload   set by the page: reloads the row and its changes.
     GVC_JP.canEdit  set by the page: true for the owner account (D87): stage, photos, folder.
     GVC_JP.canFacts / canAgents  set by the page: owner, admin and ops (decision 43), an ops manager on listings in their own markets (0051).
     GVC_JP.CONFLICT the conflict sentence.
     GVC_JP.clone(x) a deep copy of plain JSON.
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {};
  var CONFLICT = 'This page changed a moment ago. Reloaded; try again.';

  JP.CONFLICT = CONFLICT;
  JP.canEdit = false;
  JP.clone = function (x) { return x == null ? x : JSON.parse(JSON.stringify(x)); };

  JP.save = function (table, row, set, changes) {
    var body = { p_table: table, p_id: row.id, p_version: row.version, p_set: set || {}, p_changes: changes || [] };
    return global.GVC_PROPS.call('/rest/v1/rpc/save_job', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      return Array.isArray(r) ? r[0] : r;
    }, function (e) {
      var msg = String((e && e.message) || '');
      if (e && e.status === 401 && global.GVC_WORDS) throw new Error(global.GVC_WORDS.ranOut('Not saved'));
      if (/conflict/.test(msg)) {
        var err = new Error(CONFLICT);
        err.conflict = true;
        return Promise.resolve(JP.reload ? JP.reload() : null).then(function () { throw err; }, function () { throw err; });
      }
      if (global.GVC_WORDS ? global.GVC_WORDS.refused(e) : /not allowed/.test(msg)) throw new Error(global.GVC_WORDS ? global.GVC_WORDS.REFUSED : 'Only the owner, admins and ops managers can change this.');   // the one refusal sentence (words.js)
      throw e;
    });
  };

  /* a building's facts (stage 5, migration 0028 save_building): set = { factName: value | null }, changes = building_changes rows
     ({ field, old_value, new_value, note }); building = the row's building { id, version }. A stale version reloads the page and
     rejects with the same conflict sentence as a job (err.conflict). */
  JP.NOT_ALLOWED_BUILDING = 'Only the owner, admins and ops managers can change a building\'s facts.';
  JP.saveBuilding = function (building, set, changes) {
    var body = { p_id: building.id, p_version: building.version, p_set: set || {}, p_changes: changes || [] };
    return global.GVC_PROPS.call('/rest/v1/rpc/save_building', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      return Array.isArray(r) ? r[0] : r;
    }, function (e) {
      var msg = String((e && e.message) || '');
      if (e && e.status === 401 && global.GVC_WORDS) throw new Error(global.GVC_WORDS.ranOut('Not saved'));
      if (/conflict/.test(msg)) {
        var err = new Error(CONFLICT);
        err.conflict = true;
        return Promise.resolve(JP.reload ? JP.reload() : null).then(function () { throw err; }, function () { throw err; });
      }
      if (/not allowed/.test(msg)) throw new Error(JP.NOT_ALLOWED_BUILDING);
      throw e;
    });
  };
})(window);
