/* ============================================================
   SALES THE TEAM'S OWN LIST LEAVES OUT (the track record, New Jersey): what TJ, Marli and James closed from July 2024 on, when the
   list starts, that is on neither the sold list nor Asana. Matt, 2026-12-28.

     history()          the three agents' closed sales, from the file behind the NJ Footprint (tools/nj-footprint/transactions.js):
                        day, town, price, agent and side, and no address
     COLS, MATCH        the one small read of Elliman's sold New Jersey rows (about 100, once a morning), which hold the address and no day
     add(o)             → { rows: the new ones, matched, left: [{ date, town, why }] }. Pure, and it changes one thing in o.rows: an agent
                        or a side nobody had recorded is filled in on a deal that is already there.
        o = { rows, history, elliman, same(a, b), alike(a, b), ours(row), idsOf(names), placeOf(row) }

   A sale counts only when both sources agree on its price and town and only one address fits. It is never added when the record may
   already have it: the same home within SAME_HOME days, the same price and town within NEAR days, or an address much like one there.
   A home bought for one of our own developments is left out, as the rest of the record does (ours). Each deal on the record answers for one sale. What is left out is counted by reason, never guessed at.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const { TOWN_ALIASES } = require('../../tools/nj-footprint/footprint.js');

const SINCE = '2024-07-01', NEAR = 60, SAME_HOME = 180;   // days
const COLS = 'property_id,ignored,raw->street,raw->unit,raw->city,raw->zip,raw->closePrice';
const MATCH = { feed: 'transactions', kind: 'sale', 'raw->>state': 'NJ', 'raw->>status': 'Sold' };
const SIDE = { Seller: 'list', Buyer: 'buy', Both: 'both' };
const POSTAL = { whiting: 'manchester', 'beach haven west': 'stafford', redbank: 'red bank' };   // a post office inside another town (or a town typed as one word), beyond the ones the NJ Footprint knows

const days = (a, b) => Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 86400000));
const bare = t => String(t || '').trim().toLowerCase().replace(/ (twp|township|boro|borough|city)\.?$/, '');
const ALIAS = Object.assign({}, POSTAL);
Object.values(TOWN_ALIASES).forEach(m => Object.keys(m).forEach(k => { ALIAS[bare(k)] = bare(m[k]); }));
const town = t => ALIAS[bare(t)] || bare(t);

function history() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../tools/nj-footprint/transactions.js'), 'utf8'), box);
  return box.window.NJ_TRANSACTIONS;
}

function add(o) {
  const record = o.rows.filter(r => r.market === 'NJ' && r.kind === 'sale'), taken = new Set(), used = new Set(), rows = [], left = [];
  let matched = 0;
  const sales = (o.history || []).filter(h => h.date >= SINCE && h.price > 0).slice().sort((a, b) => a.date.localeCompare(b.date) || a.price - b.price || a.town.localeCompare(b.town));
  const homes = (o.elliman || []).filter(e => !e.ignored && e.street && Number(e.closePrice) > 0);
  const asks = sales.map(h => {
    const fits = homes.filter(e => Number(e.closePrice) === h.price && town(e.city) === town(h.town)), e = fits.length === 1 ? fits[0] : null;
    return { h, e, fits: fits.length, home: e && { market: 'NJ', state: 'closed', kind: 'sale', address: String(e.street).trim(), unit: e.unit ? String(e.unit).trim() : null, town: e.city, closed_on: h.date } };
  });
  const free = f => record.filter(r => !taken.has(r) && r.state === 'closed' && f(r));
  const claim = (a, r) => {
    taken.add(r); a.done = true; matched++;
    if (a.e) used.add(a.e);
    if (!r.agents.length) r.agents = o.idsOf([a.h.agent]);
    if (!r.side) r.side = SIDE[a.h.side] || null;
  };
  // the home itself first, then the price: one sale's price must never take the deal another sale names
  asks.forEach(a => { const r = a.home && free(x => o.same(x, a.home) && (!x.closed_on || days(x.closed_on, a.h.date) <= NEAR)); if (r && r.length === 1) claim(a, r[0]); });
  asks.forEach(a => { if (a.done) return; const r = free(x => Number(x.price) === a.h.price && x.closed_on && days(x.closed_on, a.h.date) <= NEAR && town(x.town) === town(a.h.town)); if (r.length) claim(a, r[0]); });
  asks.filter(a => !a.done).forEach(a => {
    const skip = why => { left.push({ date: a.h.date, town: a.h.town, why }); };
    if (!a.home && free(x => x.closed_on === a.h.date && town(x.town) === town(a.h.town)).length) return skip('the record has a sale in that town that day');
    if (!a.home) return skip(a.fits ? 'more than one address fits' : 'no address');
    if (used.has(a.e)) return skip('its address is already another sale\'s');
    const all = record.concat(rows);
    if (all.some(r => o.same(r, a.home) && (!r.closed_on || days(r.closed_on, a.h.date) <= SAME_HOME))) return skip('the record has this home');
    if (all.some(r => o.alike(r, a.home))) return skip('the record has one much like it');
    if (a.h.side === 'Buyer' && o.ours && o.ours(a.home)) return skip('our own purchase');
    used.add(a.e);
    const row = Object.assign({}, a.home, { zip: /^\d{5}/.test(a.e.zip || '') ? a.e.zip : null, side: SIDE[a.h.side] || null, price: a.h.price, price_from: 'elliman', agents: o.idsOf([a.h.agent]),
      property_id: a.e.property_id || null, building_id: null, deal_id: null, from_list: false, asana_gids: [] });
    row.place_id = o.placeOf ? o.placeOf(row) : null;
    rows.push(row);
  });
  return { rows, matched, left };
}

module.exports = { history, add, COLS, MATCH, SINCE };
