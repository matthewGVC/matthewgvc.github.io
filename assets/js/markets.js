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
     GVC_MARKETS.nyDay(at)        → the team's day, 'YYYY-MM-DD': New York's, whatever clock the device or the desktop app's PC is on. at is a Date, a
                                    time in ms or a time as the database writes it; nothing means now, and what isn't a time gives ''
     GVC_MARKETS.folders(code)    → the market's Drive roots { resale, rental, newdev } (newdev null in NYC), or null
     GVC_MARKETS.get(code).needsTownFolder → a resale is filed under its town's folder (NJ; placeFolder applies it to resale only)
     GVC_MARKETS.get(code).buildingFolders → a building folder holds each unit's folder (NYC)
     GVC_MARKETS.PITCHES          → the Drive folder pitches live in
     GVC_MARKETS.driveAccess(drive) → what a page says to a person who isn't on that shared drive, and who can add them (a manager
                                    of it, read in Drive 2027-01-01; change addsPeople when that changes)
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
     GVC_MARKETS.piedATerre(code) → are a building's pied-a-terre rule and tax asked about (New York's own words)
     GVC_MARKETS.monthlyCosts(code, kind) → the monthly costs and taxes a home has there, in print order: [{ name, label, per }].
                                    kind: 'co-op' | 'condop' | 'condo' | 'house' | null (not known). name is the job's fact, always held
                                    per month; per is how a piece prints it ('mo' or 'yr'). Every page and piece asks this
                                    (GVC_FACTS.costsFor works out the kind), so none can disagree
     GVC_MARKETS.listedEmailNoFile(code) → the Just Listed email is built in DE StudioPro and leaves no file, so its Asana step is checklist-only (NYC, D74)
     GVC_MARKETS.devHousesOnResale(code) → a resale house may sit in a development's folder, so folder suggestions look there too (NJ)
     GVC_MARKETS.comingUp(code)   → does the search show what is coming to market near a place (NJ and FL: Jonathan's pipeline has nothing to say about New York)
     GVC_MARKETS.usualDev(code)   → what a new development usually is there: 'house' (NJ), 'building' (FL), or null where none is started from the workspace (NYC)
     GVC_MARKETS.townMatters(code) → may two homes there share a street, number and unit in two towns, so a new listing says its town (NJ and FL)
     GVC_MARKETS.pointPerson(code) → does that market's Asana listings project have the Point Person field, which holds the agents' initials (NYC). New Jersey's
                                    and Florida's don't (seen 2026-12-22): a listing's agents there stay in the workspace. No known market counts as DEFAULT
     GVC_MARKETS.oneHouseStages(code) → does a development that is one house have the Stages and dates card once it is no longer being built (NJ, FL)
     GVC_MARKETS.asanaRule(code, key) → what that market's Asana project does by its own rules (read 2026-12-21): true, false, or null when nobody
                                    knows (a page then says only what may happen)
                                      prepSteps   a listing that enters In Prep to List gets a checklist (NYC, NJ), while its Exclusive Date is empty
                                      prepEmails  that checklist emails the team
                                      prepTells   who its steps were given to or added (read in Asana 2027-01-01 from its run of 2026-10-19), for the words before a press: prepWho(market)
                                      quietOff    a listing that enters the Graveyard emails nobody
                                      openStepsOnly  a second checklist is warned of only while the first has open steps (NYC)
                                      quietPrep   a listing that goes from Active back to In Prep to List, with its Exclusive Date filled, emails
                                                  nobody. null in every market: true only once a move there was watched, inboxes and all
     GVC_MARKETS.relistReady(row) → may an Active listing go back to In Prep to List without a second checklist (R11b): 'ok' (no such rule there, or the
                                    Exclusive Date is filled), 'blank' (the date is empty: a New Development and a rental count like any other), or
                                    'unread' (the field isn't there, or nobody knows the market's rule). The page asks it of the stored fields; the
                                    desktop app of the task as it is now, and moves it on 'ok' only. Not asanaAdds, which lets a New Development through
     GVC_MARKETS.asanaAdds(row, stage) → will Asana add a checklist when this listing enters that stage: true, false, or null when it can't be told.
                                    Only In Prep to List ever does; not once the Exclusive Date is filled in, and not for a New Development
     GVC_MARKETS.moveWords(row, move, dateChanges) → what Asana does when a listing moves forward there (stage-moves.js), or '' when nothing is known to follow.
                                    Going active counts only when its Listing Date changes, and never on a New York New Development; a lease adds nothing
     GVC_MARKETS.listedSteps(row) → how many people Asana's Just Listed steps could tell when a listing's Listing Date is changed (asana.listedSteps, one a step):
                                    counted under the 50 stop (helper/asana-write.js). 0 where moveWords says nothing
     GVC_MARKETS.priceSteps(row) → how many people Asana's price change steps could tell when a Current Price is changed, at any stage (asana.priceSteps: the
       most seen in its history, looked at 2027-01-01; Florida has no such rule, and is counted as the most seen anywhere all the same)
     GVC_MARKETS.priceWords(row) → the steps Asana's own rule adds when a Current Price is changed, and whose, said before the press; '' where the rule can't
       run. Read in Asana 2027-01-01: "Price Change Email" runs in the Active section, State New York or New Jersey, never a New Development. Florida has none
     GVC_MARKETS.priceNone(row) → where no rule of Asana's ever adds a step for a Current Price, the sentence that says so; '' elsewhere
     GVC_MARKETS.listedWords(row) → the same as listedSteps, said before the press. "May": about half the changes looked at added none
     GVC_MARKETS.startWords(code, type) → { before, after }: what Asana does with a new listing's task there, before it is made and once it is
                                    done ('' when there is nothing sure to say)
     GVC_MARKETS.pitchWords(code) → what Asana does with a new pitch's task there, before it is made (seen on real leads in New York and New Jersey,
                                    2026-12-31; Florida had none to look at)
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
    { code: 'NYC', state: 'NY', name: 'New York', drive: 'GVC - New York', addsPeople: 'Ayuen Gai',
      // listings are co-op and condo units; no yard signs
      signage: false, houses: false, deck: 'nyc', streeteasy: true, cheatSheet: true, comingUp: false, usualDev: null, guideCard: 'nyc-unit',
      // the folder rule: a building folder holds each unit's folder; no town folder
      needsTownFolder: false, buildingFolders: true,
      // street names the New York way; the name's town must be the hood; co-ops show maintenance; the Just Listed email leaves no file
      nycStreets: true, hoodAfterStreet: true, coopMaintenance: true, piedATerre: true, listedEmailNoFile: true, devHousesOnResale: false, townMatters: false, oneHouseStages: false, pointPerson: true,
      asana: { prepSteps: true, prepEmails: true, quietOff: true, quietPrep: null, openStepsOnly: true,
        moveAdds: { 'go-active': 'Asana adds its Just Listed step and may email people.', 'offer-in': 'Asana adds 4 steps for Ayuen and may email him.', signed: 'Asana adds 14 steps and may email the people on them.', 'closed-open': 'Asana adds 10 steps and may email the people on them.' },
        priceSteps: 4, priceState: 'New York', priceWords: 'Asana may add two steps: the price change email, for Ayuen, and the change in Results, for Jonathan.', listedSteps: 1, listedWords: 'Asana may add a Just Listed step. The person on it and anyone following the task may get an email.' },   // its own rules, read 2026-12-22 and 2026-12-31; listedSteps: looked at 2027-01-01 ("Send Just Listed Email")
      // a rental lives in its building like a sale; no New York development folder exists on the drive (2026-12-11)
      folders: { resale: 'GVC - New York/Building Information', rental: 'GVC - New York/Building Information', newdev: null },
      mls: ['REBNY RLS'], timeZone: 'America/New_York', zoneLabel: 'ET' },
    { code: 'NJ', state: 'NJ', name: 'New Jersey', drive: 'GVC - New Jersey', addsPeople: 'James Huber',
      signage: true, houses: true, deck: 'nj', streeteasy: false, cheatSheet: false, comingUp: true, usualDev: 'house', guideCard: 'nj-resale',
      // a resale is filed under its town's folder (a rental goes under Rentals with no town)
      needsTownFolder: true, buildingFolders: false,
      nycStreets: false, hoodAfterStreet: false, coopMaintenance: false, piedATerre: false, listedEmailNoFile: false, devHousesOnResale: true, townMatters: true, oneHouseStages: true, pointPerson: false,
      asana: { prepSteps: true, prepEmails: null, quietOff: true, quietPrep: null, listSideOnly: true, prepTells: 'James, Ayuen, Sydney, Eric, Jonathan, Ilin, Matt', moveAdds: { 'go-active': 'Asana adds its Just Listed steps and may email people.' },
        priceSteps: 2, priceState: 'New Jersey', priceWords: 'Asana may add two steps: the price change email, for James, and the change in Results, for Jonathan.', listedSteps: 2, listedWords: 'Asana may add 2 Just Listed steps. The people on them and anyone following the task may get an email.' },   // its checklist is for the list side; listedSteps: looked at 2027-01-01 (the postcard and the email)
      folders: { resale: 'GVC - New Jersey/1. Residential Sales/1. Resale', rental: 'GVC - New Jersey/Rentals', newdev: 'GVC - New Jersey/New Development' },
      mls: [], timeZone: 'America/New_York', zoneLabel: 'ET' },   // which NJ boards, and what data they give: waiting on James (overhaul plan, Held)
    { code: 'FL', state: 'FL', name: 'Florida', drive: 'GVC - Florida', addsPeople: 'James Huber',
      // Florida decks take New Jersey's wording (D100)
      signage: true, houses: true, deck: 'nj', streeteasy: false, cheatSheet: false, comingUp: true, usualDev: 'building', guideCard: 'fl-resale',
      needsTownFolder: false, buildingFolders: false,
      nycStreets: false, hoodAfterStreet: false, coopMaintenance: false, piedATerre: false, listedEmailNoFile: false, devHousesOnResale: false, townMatters: true, oneHouseStages: true, pointPerson: false,
      asana: { prepSteps: false, prepEmails: false, quietOff: true, quietPrep: null, moveAdds: { 'go-active': 'Asana may add steps and email people.' },
        priceSteps: 4, priceState: 'Florida', priceNone: 'Asana adds no steps for a price change in Florida. It may tell the people who follow this task.', listedSteps: 2, listedWords: 'Asana may add steps. The people on them and anyone following the task may get an email.' },   // not confirmed: none came with its two changes looked at 2027-01-01, so it is counted as the most seen elsewhere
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
  var X = '🗓️ Exclusive Date';
  function relistReady(row) {
    var steps = asanaRule(row && row.market, 'prepSteps'), f = (row && row.asana && row.asana.fields) || {};
    if (steps === false) return 'ok';
    if (steps !== true || f[X] === undefined) return 'unread';
    return String(f[X] === null ? '' : f[X]).trim() ? 'ok' : 'blank';
  }
  function prepWho(code) { var a = BY[code] && BY[code].asana; return a && a.prepTells ? a.prepTells + ' and anyone following the task' : 'people'; }
  function asanaAdds(row, stage) {
    var code = row && row.market, f = (row && row.asana && row.asana.fields) || {};
    if (stage !== 'Prep') return false;
    if (asanaRule(code, 'prepSteps') !== true) return asanaRule(code, 'prepSteps');
    if (/new dev/i.test(String(f['ℹ️ Property Type'] || ''))) return false;
    if (asanaRule(code, 'listSideOnly') && row.side === 'buy') return false;
    if (f[X]) return false;
    if (asanaRule(code, 'listSideOnly') && row.kind === 'rental') return null;   // its Deal Side is Landlord: nobody has seen whether the rule counts that
    return X in f ? true : null;
  }
  function moveWords(row, move, dateChanges) {
    var code = row && row.market, all = (BY[code] && BY[code].asana.moveAdds) || {}, f = (row && row.asana && row.asana.fields) || {};
    if (!Object.prototype.hasOwnProperty.call(all, move)) return '';
    if (move === 'go-active' && (!dateChanges || (code === 'NYC' && /new dev/i.test(String(f['ℹ️ Property Type'] || ''))))) return '';
    if (move === 'signed' && (row.kind === 'rental' || f['Sale/Rent'] === 'For Rent')) return '';
    return all[move];
  }
  function listedSteps(row) {
    return moveWords(row, 'go-active', true) ? BY[row.market].asana.listedSteps : 0;
  }
  function priceSteps(row) { var b = BY[row && row.market]; return b ? b.asana.priceSteps : 4; }
  function priceWords(row) {
    var a = (BY[row && row.market] || {}).asana || {}, t = (row && row.asana) || {}, f = t.fields || {}, state = String(f['📍 State'] || '').trim();
    var active = t.section ? /\bactive\b/i.test(t.section) : !!row && row.stage === 'Live';
    return a.priceWords && active && (!state || state === a.priceState) && !/new dev/i.test(String(f['ℹ️ Property Type'] || '')) ? a.priceWords : '';
  }
  function priceNone(row) {
    var a = (BY[row && row.market] || {}).asana || {}, state = String((((row && row.asana) || {}).fields || {})['📍 State'] || '').trim();
    return a.priceNone && (!state || state === a.priceState) ? a.priceNone : '';
  }
  function listedWords(row) {
    return moveWords(row, 'go-active', true) ? BY[row.market].asana.listedWords : 'Anyone following the task may get an email.';
  }
  function startWords(code, type) {
    var adds = asanaAdds({ market: code, side: 'list', kind: type === 'rental' ? 'rental' : 'sale', asana: { fields: { '🗓️ Exclusive Date': '' } } }, 'Prep'), wait = ' It takes a few minutes.';
    if (adds && asanaRule(code, 'prepEmails')) return { before: 'Asana will email your teammates on the listing\'s checklist.' + wait, after: 'The checklist is in Asana and your teammates have been emailed.' };
    if (adds === false) return { before: 'Asana adds the ' + BY[code].name + ' team to the task, and they may be emailed. It also adds one step for its picture.' + wait, after: '' };
    return { before: 'Asana ' + (adds ? 'adds its checklist and may email ' + prepWho(code) + '.' : 'may add its checklist and email people.') + wait, after: '' };
  }
  function pitchWords(code) {
    var add = 'Asana adds teammates to the task, and they may be emailed.', wait = ' It takes a few minutes.';
    return (code === 'NYC' ? add + ' No checklist is made.' : code === 'NJ' ? add + ' It also adds one step for its picture.' : 'Asana may add teammates to the task and email them.') + wait;
  }
  function flag(k) { return function (code) { var m = get(code); return !!(m && m[k]); }; }

  var NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });   // made once: making one costs far more than using it
  function nyDay(at) {
    var d = at === undefined || at === null ? new Date() : new Date(at), p = {};
    if (isNaN(d)) return '';
    NY.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + '-' + p.month + '-' + p.day;
  }

  return {
    LIST: LIST, CODES: LIST.map(function (m) { return m.code; }),
    get: get, byState: byState, usualDev: function (code) { var m = get(code); return (m && m.usualDev) || null; },
    devOrder: function () { return ['NJ', 'FL', 'NYC']; },
    name: function (code) { var m = get(code); return m ? m.name : ''; },
    signage: flag('signage'), houses: flag('houses'), hasStreetEasy: flag('streeteasy'), cheatSheet: flag('cheatSheet'), comingUp: flag('comingUp'),
    DEFAULT: DEFAULT,
    orDefault: function (code) { return BY[code] ? code : DEFAULT; },
    key: function (code) { return (BY[code] ? code : DEFAULT).toLowerCase(); },
    buildings: flag('buildingFolders'), nycStreets: flag('nycStreets'), hoodAfterStreet: flag('hoodAfterStreet'),
    coopMaintenance: flag('coopMaintenance'), piedATerre: flag('piedATerre'), monthlyCosts: monthlyCosts, listedEmailNoFile: flag('listedEmailNoFile'), devHousesOnResale: flag('devHousesOnResale'), townMatters: flag('townMatters'), oneHouseStages: flag('oneHouseStages'), pointPerson: function (code) { return (get(code) || BY[DEFAULT]).pointPerson; }, asanaRule: asanaRule, asanaAdds: asanaAdds, relistReady: relistReady, startWords: startWords, prepWho: prepWho, moveWords: moveWords, listedSteps: listedSteps, priceSteps: priceSteps, priceWords: priceWords, priceNone: priceNone, listedWords: listedWords, pitchWords: pitchWords,
    deck: function (code) { var m = get(code); return m ? m.deck : null; },
    folders: function (code) { var m = get(code); return m ? { resale: m.folders.resale, rental: m.folders.rental, newdev: m.folders.newdev } : null; },
    PITCHES: 'GVC - Marketing/02 - Assets/Pitches',
    driveAccess: function (drive) {
      var m = LIST.filter(function (x) { return x.drive === drive; })[0], who = m ? m.addsPeople : drive === 'GVC - Marketing' ? 'Sydney Manno' : '';
      return 'You don\'t have access to the shared drive this folder is in (' + (m ? m.name : String(drive).replace(/^GVC - /, '')) + '). ' + (who ? who + ' can add you.' : 'Ask Matt who can add you.');
    },
    timeZone: function (code) { var m = get(code); return m ? m.timeZone : 'America/New_York'; },
    zoneLabel: function (code) { var m = get(code); return m ? m.zoneLabel : 'ET'; },
    nyDay: nyDay
  };
});
