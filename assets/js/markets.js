/* ============================================================
   MARKETS — what differs between New York, New Jersey and Florida (overhaul step 2).

   One pipeline for all three markets: the same stages, Errors checks, kit
   and folder standard. Only what is listed here differs, and code asks this
   file rather than testing 'NYC' / 'NJ' / 'FL' itself. A new difference
   goes here first.

     GVC_MARKETS.get('NJ')        → the market, or null
     GVC_MARKETS.byState('NY')    → the market for a two-letter state (DE rows) or its full name (New York, New Jersey, Florida)
     GVC_MARKETS.CODES            → ['NYC', 'NJ', 'FL']
     GVC_MARKETS.devOrder()       → the order the New Dev board draws its states in: ['NJ', 'FL', 'NYC'] (New Jersey and Florida first, as the team's developments are)
     GVC_MARKETS.signage(code)    → does a sale use yard signs here
     GVC_MARKETS.houses(code)     → are listings houses (HOA, the house sheet)
     GVC_MARKETS.deck(code)       → the Seller Package wording: 'nyc' or 'nj'
     GVC_MARKETS.timeZone(code)   → the market's time zone: the Calendar shows each event in its own market's ('America/New_York' for all three today)
     GVC_MARKETS.zoneLabel(code)  → how the page writes that zone: 'ET'
     GVC_MARKETS.folders(code)    → the market's Drive roots { resale, rental, newdev } (newdev null in NYC), or null
     GVC_MARKETS.get(code).needsTownFolder → a resale is filed under its town's folder (NJ; placeFolder applies it to resale only)
     GVC_MARKETS.get(code).buildingFolders → a building folder holds each unit's folder (NYC)
     GVC_MARKETS.PITCHES          → the Drive folder pitches live in
     GVC_MARKETS.get(code).guideCard → the "How we name and file" card a resale or unit there links to
     GVC_MARKETS.hasStreetEasy(code) → do jobs here carry a StreetEasy link (New York City only)
     GVC_MARKETS.DEFAULT          → 'NYC': the market a job with no market is treated as (every page and helper agrees on one)
     GVC_MARKETS.orDefault(code)  → the code if it is a market, else DEFAULT
     GVC_MARKETS.key(code)        → the market's lower-case key the sheets store ('nyc', 'nj', 'fl'); DEFAULT's if unknown
     GVC_MARKETS.buildings(code)  → are listings units in buildings: a building folder holds each unit's folder, and a building holds
                                    the facts every unit shares (NYC; same fact as get(code).buildingFolders)
     GVC_MARKETS.nycStreets(code) → are street names written the New York way ("East 89th Street": numbered streets, avenues) (NYC)
     GVC_MARKETS.hoodAfterStreet(code) → a name's part after the street must be the City/Hood (NYC); elsewhere it may be any town
     GVC_MARKETS.coopMaintenance(code) → co-op sheets show one monthly maintenance (taxes inside), not common charges + taxes (NYC)
     GVC_MARKETS.monthlyCosts(code, kind) → the monthly costs and taxes a home has there, in print order: [{ name, label, per }].
                                    kind: 'co-op' | 'condop' | 'condo' | 'house' | null (not known). name is the job's fact, always held
                                    per month; per is how a piece prints it ('mo' or 'yr'). Every page and piece asks this
                                    (GVC_FACTS.costsFor works out the kind), so none can disagree
     GVC_MARKETS.listedEmailNoFile(code) → the Just Listed email is built in DE StudioPro and leaves no file, so its Asana step is checklist-only (NYC, D74)
     GVC_MARKETS.devHousesOnResale(code) → a resale house may sit in a development's folder, so folder suggestions look there too (NJ)
     GVC_MARKETS.comingUp(code)   → does the search show what is coming to market near a place (NJ and FL: Jonathan's pipeline has nothing to say about New York)
     GVC_MARKETS.bringBack(code)  → is a listing that is off the market brought back from its own page (NYC); elsewhere it is moved in Asana
     GVC_MARKETS.asanaRule(code, 'checklist') → does Asana build a listing's checklist and email the team when it enters In Prep to List or Active: true, false,
                                    or null while nobody has read that project's rules (the pages then promise nothing)
     GVC_MARKETS.asanaRule(code, 'quietOff')  → is taking a listing off the market quiet there (nobody is emailed): true, false or null, the same
     GVC_MARKETS.cheatSheet(code) → does the market have the Cheat Sheet (its facts, the seller
                                    lines, the pied-a-terre figure); true for NYC only. The database
                                    asks the same question in cheat_sheet_market() (0031): change both.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_MARKETS = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var LIST = [
    { code: 'NYC', state: 'NY', name: 'New York', drive: 'GVC - New York',
      // listings are co-op and condo units; no yard signs
      signage: false, houses: false, deck: 'nyc', streeteasy: true, cheatSheet: true, comingUp: false, guideCard: 'nyc-unit',
      // the folder rule: a building folder holds each unit's folder; no town folder
      needsTownFolder: false, buildingFolders: true,
      // street names the New York way; the name's town must be the hood; co-ops show maintenance; the Just Listed email leaves no file
      nycStreets: true, hoodAfterStreet: true, coopMaintenance: true, listedEmailNoFile: true, devHousesOnResale: false, bringBack: true,
      asana: { checklist: true, quietOff: true },   // read and watched, 2026-12-20
      // a rental lives in its building like a sale; no New York development folder exists on the drive (2026-12-11)
      folders: { resale: 'GVC - New York/Building Information', rental: 'GVC - New York/Building Information', newdev: null },
      mls: ['REBNY RLS'], timeZone: 'America/New_York', zoneLabel: 'ET' },
    { code: 'NJ', state: 'NJ', name: 'New Jersey', drive: 'GVC - New Jersey',
      signage: true, houses: true, deck: 'nj', streeteasy: false, cheatSheet: false, comingUp: true, guideCard: 'nj-resale',
      // a resale is filed under its town's folder (a rental goes under Rentals with no town)
      needsTownFolder: true, buildingFolders: false,
      nycStreets: false, hoodAfterStreet: false, coopMaintenance: false, listedEmailNoFile: false, devHousesOnResale: true, bringBack: false,
      asana: { checklist: null, quietOff: null },   // not read yet: set each once the project's rules have been (R11)
      folders: { resale: 'GVC - New Jersey/1. Residential Sales/1. Resale', rental: 'GVC - New Jersey/Rentals', newdev: 'GVC - New Jersey/New Development' },
      mls: [], timeZone: 'America/New_York', zoneLabel: 'ET' },   // which NJ boards, and what data they give: waiting on James (overhaul plan, Held)
    { code: 'FL', state: 'FL', name: 'Florida', drive: 'GVC - Florida',
      // Florida decks take New Jersey's wording (D100)
      signage: true, houses: true, deck: 'nj', streeteasy: false, cheatSheet: false, comingUp: true, guideCard: 'fl-resale',
      needsTownFolder: false, buildingFolders: false,
      nycStreets: false, hoodAfterStreet: false, coopMaintenance: false, listedEmailNoFile: false, devHousesOnResale: false, bringBack: false,
      asana: { checklist: null, quietOff: null },   // not read yet
      // a rental is filed under Resale
      folders: { resale: 'GVC - Florida/Resale', rental: 'GVC - Florida/Resale', newdev: 'GVC - Florida/New Development' },
      mls: ['BeachesMLS', 'Miami MLS', 'Stellar MLS'], timeZone: 'America/New_York', zoneLabel: 'ET' }
  ];
  var DEFAULT = 'NYC';   // a job with no market is a New York one (reported 2026-12-13: a row with no market is not flagged)
  var BY = {}, BY_STATE = {};
  LIST.forEach(function (m) { BY[m.code] = m; BY_STATE[m.state] = m; });

  function get(code) { return BY[code] || null; }
  // ND Pipeline's State field holds full names, so byState takes them as well as the two letters
  var STATE_NAMES = { 'NEW YORK': 'NY', 'NEW JERSEY': 'NJ', 'FLORIDA': 'FL' };
  function byState(st) { var s = String(st || '').trim().toUpperCase(); return BY_STATE[STATE_NAMES[s] || s] || null; }
  var MAINTENANCE = { name: 'maintenance', label: 'Maintenance', per: 'mo' };
  var COMMON = { name: 'commonCharges', label: 'Common charges', per: 'mo' }, HOA = { name: 'commonCharges', label: 'HOA', per: 'mo' };
  var TAXES_MO = { name: 'taxesMonthly', label: 'Real estate taxes', per: 'mo' }, TAXES_YR = { name: 'taxesMonthly', label: 'Property taxes', per: 'yr' };
  /* New York quotes taxes by the month, and a co-op's or Condop's are inside its maintenance;
     New Jersey and Florida quote them by the year, and a house there pays an HOA */
  function monthlyCosts(code, kind) {
    var coop = kind === 'co-op' || kind === 'condop';
    if ((BY[code] || BY[DEFAULT]).coopMaintenance) return coop ? [MAINTENANCE] : kind ? [COMMON, TAXES_MO] : [MAINTENANCE, COMMON, TAXES_MO];
    return [TAXES_YR, coop ? MAINTENANCE : kind === 'condo' ? COMMON : HOA];
  }
  function asanaRule(code, k) { var a = BY[code] && BY[code].asana; return a && typeof a[k] === 'boolean' ? a[k] : null; }
  function flag(k) { return function (code) { var m = get(code); return !!(m && m[k]); }; }

  return {
    LIST: LIST, CODES: LIST.map(function (m) { return m.code; }),
    get: get, byState: byState,
    devOrder: function () { return ['NJ', 'FL', 'NYC']; },
    name: function (code) { var m = get(code); return m ? m.name : ''; },
    signage: flag('signage'), houses: flag('houses'), hasStreetEasy: flag('streeteasy'), cheatSheet: flag('cheatSheet'), comingUp: flag('comingUp'),
    DEFAULT: DEFAULT,
    orDefault: function (code) { return BY[code] ? code : DEFAULT; },
    key: function (code) { return (BY[code] ? code : DEFAULT).toLowerCase(); },
    buildings: flag('buildingFolders'), nycStreets: flag('nycStreets'), hoodAfterStreet: flag('hoodAfterStreet'),
    coopMaintenance: flag('coopMaintenance'), monthlyCosts: monthlyCosts, listedEmailNoFile: flag('listedEmailNoFile'), devHousesOnResale: flag('devHousesOnResale'), bringBack: flag('bringBack'), asanaRule: asanaRule,
    deck: function (code) { var m = get(code); return m ? m.deck : null; },
    folders: function (code) { var m = get(code); return m ? { resale: m.folders.resale, rental: m.folders.rental, newdev: m.folders.newdev } : null; },
    PITCHES: 'GVC - Marketing/02 - Assets/Pitches',
    timeZone: function (code) { var m = get(code); return m ? m.timeZone : 'America/New_York'; },
    zoneLabel: function (code) { var m = get(code); return m ? m.zoneLabel : 'ET'; }
  };
});
