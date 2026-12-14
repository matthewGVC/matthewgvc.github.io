/* ============================================================
   FOLDER REQUEST — what the job page, the Add a property page and the Errors page
   share when they ask the desktop helper to make a property's Drive folder
   (stage 9, migration 0033 folder_requests).

     Who may ask is GVC_SEES.can(who, 'folders') (who-sees.js: owner and ops, Matt, 2026-12-11: "Me and ops,
     agents shouldn't need it"; the database's may_ask_folder() says the same). Nothing here tests a role.
     GVC_FOLDER_REQUEST.tidy(s)            → the text trimmed, runs of spaces made one
     GVC_FOLDER_REQUEST.rowOf({ market, type, address, unit, town, propertyId })
                                           → the folder_requests row to insert, every text tidied the same way
                                             everywhere (the database's one-open-ask-per-place index compares the
                                             strings, so the scan, the Errors line and the page must agree)
     GVC_FOLDER_REQUEST.STATES             → the request's states in plain words

   No Drive, no network, no document. Loads in the browser and in Node.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_FOLDER_REQUEST = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function rowOf(o) {
    o = o || {};
    var row = { market: o.market, type: o.type === 'rental' ? 'rental' : 'resale', address: tidy(o.address), unit: tidy(o.unit) || null, town: tidy(o.town) || null };
    if (o.propertyId) row.property_id = o.propertyId;
    return row;
  }

  var STATES = { waiting: 'Waiting to be made', working: 'Making the folder', done: 'Made', failed: 'Not made' };

  return { tidy: tidy, rowOf: rowOf, STATES: STATES };
});
