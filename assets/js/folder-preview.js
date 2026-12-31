/* ============================================================
   FOLDER PREVIEW: what "Make its folder" and "Add a property/building" show before anything is asked
   (stage 9). The name and path are the rule's own (naming.js, place-folder.js, markets.js), the same ones
   the desktop uses to make the folder, so the preview and the result agree.

     GVC_FOLDER_PREVIEW.of({ market, type, address, unit, town, name, folders })
         → { name, path, needsTown, why, text }
           type 'resale' | 'rental'; name the place's name by the rule ("153 E57 - 8F", "84 Diane Dr (Rental)");
           needsTown true when this market files a Sale under its town (NJ) and none was given;
           path null, with why in plain words, when the folder can't be told yet;
           folders (optional): Drive folders other listings are linked to. In New York, when they show this building's
           folder under another spelling, the path is in that one, as the desktop would put it;
           text "This makes <path>, with Photos, Photos/1 Raw and Floorplan inside."
     GVC_FOLDER_PREVIEW.townRequired(market, type) → true for a Sale where markets.js says needsTownFolder
     GVC_FOLDER_PREVIEW.STARTER_WORDS              → "Photos, Photos/1 Raw and Floorplan"

   No Drive, no network. Loads in the browser and in Node.
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_FOLDER_PREVIEW = api;
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';
  var inNode = typeof module === 'object' && module.exports && typeof require === 'function';
  var PF = inNode ? require('./place-folder.js') : global.GVC_PLACE_FOLDER;
  var MK = inNode ? require('./markets.js') : global.GVC_MARKETS;
  var RULES = inNode ? require('./drive-rules.js') : global.GVC_DRIVE_RULES;

  function tidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  var STARTER_WORDS = list(RULES.STARTER);

  function townRequired(market, type) {
    var m = MK.get(market);
    return !!(m && m.needsTownFolder && type !== 'rental');
  }

  function inOwnBuilding(o, name, path) {
    if (!MK.get(o.market).buildingFolders) return path;
    var root = MK.folders(o.market).resale + '/', rest = path.slice(root.length).split('/'), names = [];
    (o.folders || []).forEach(function (f) {
      var p = String(f || '').replace(/\\/g, '/');
      if (p.indexOf(root) !== 0) return;
      var b = p.slice(root.length).split('/')[0];
      if (b && names.indexOf(b) === -1) names.push(b);
    });
    var same = PF.sameBuilding(names, name);
    if (same.length === 1) rest[0] = same[0];
    return root + rest.join('/');
  }

  function of(o) {
    o = o || {};
    var type = o.type === 'rental' ? 'rental' : 'resale', address = tidy(o.address), unit = tidy(o.unit), town = tidy(o.town);
    // a deal brings its own name (its Asana label); a new place's is made from its address and unit, as the desktop makes it
    var name = o.name ? tidy(o.name).replace(/\s*\(\s*rental\s*\)\s*$/i, '') : address + (unit ? ' - ' + unit : '') + (type === 'rental' ? ' (Rental)' : '');
    if (o.name && !address) address = name;
    var out = { name: name, path: null, needsTown: false, why: '', text: '' };
    if (!o.market || !MK.get(o.market)) { out.why = 'Pick a market.'; return out; }
    if (!address) { out.why = 'Type the street address.'; return out; }
    if (/[\\/:<>|*?"]/.test(address) || /[\\:<>|*?"]/.test(name) || /\.\./.test(address + unit + town) || /[\\/:<>|*?"]/.test(unit + town)) {
      out.why = 'That has a character a folder name can\'t hold (a slash, colon or ".."). Make this one by hand.'; return out;
    }
    if (townRequired(o.market, type) && !town) { out.needsTown = true; out.why = 'This market files a sale under its town: type the town.'; return out; }
    var r = PF.placeFolder({ market: o.market, type: type, name: name, town: town });
    if (!r.path) { out.why = /name can't be read/i.test(r.why || '') ? 'Start the address with its number, like 153 E57.' : (r.why || 'The folder can\'t be told yet.'); return out; }
    out.path = inOwnBuilding(o, name, r.path);
    out.text = 'This makes ' + out.path + ', with ' + STARTER_WORDS + ' inside.';
    return out;
  }

  return { of: of, townRequired: townRequired, STARTER_WORDS: STARTER_WORDS };
});
