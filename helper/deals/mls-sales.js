/* ============================================================
   SALES THE TEAM'S OWN LIST LEAVES OUT (the track record, New Jersey): what TJ, Marli and James closed from July 2024 on, when the
   list starts, that is on neither the sold list nor Asana. Matt, 2026-12-28.

     history()          the three agents' closed sales, from the file behind the NJ Footprint (tools/nj-footprint/transactions.js):
                        day, town, price, agent and side, and no address
     COLS, MATCH        the one small read of Elliman's sold New Jersey rows (about 100, once a morning), which hold the address and no day
     add(o)             → { rows: the new ones, matched, left: [{ date, town, why }] }. Pure, and it changes one thing in o.rows: an agent
                        or a side nobody had recorded is filled in on a deal that is already there.
        An agent filled in, or named on an added row, is marked agents_from 'mls', to tell it from a name a person entered; a side is not marked.
        o = { rows, history, elliman, same(a, b), alike(a, b), ours(row) → why it is left out, or '', idsOf(names), placeOf(row) }

   A sale counts only when both sources agree on its price and town and only one address fits. It is never added when the record may
   already have it: the same home within SAME_HOME days (or its building, when one side has no unit), or an address much like one there.
   Sales and deals within NEAR days are paired closest first (the home itself, then its price and town, then an address much like it),
   so the order the rows come in changes nothing. same, alike and ours are asked with each town as its municipality, and no dates.
   A home bought for one of our own developments is left out, as the rest of the record does (ours). Each deal on the record answers for one sale. What is left out is counted by reason, never guessed at.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), vm = require('vm');
const G = require('./guard.js');
const { TOWN_ALIASES } = require('../../tools/nj-footprint/footprint.js');

const SINCE = '2024-07-01', NEAR = 60, SAME_HOME = 180;   // days
const COLS = 'property_id,ignored,raw->street,raw->unit,raw->city,raw->zip,raw->closePrice';
const MATCH = { feed: 'transactions', kind: 'sale', 'raw->>state': 'NJ', 'raw->>status': 'Sold' };
const SIDE = { Seller: 'list', Buyer: 'buy', Both: 'both' };
const POSTAL = { whiting: 'manchester', 'beach haven west': 'stafford', redbank: 'red bank' };   // a post office inside another town (or a town typed as one word), beyond the ones the NJ Footprint knows

const days = (a, b) => Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 86400000));
const bare = t => String(t || '').trim().toLowerCase().replace(/ (twp|township|boro|borough)\.?$/, '');
const ALIAS = Object.assign({}, POSTAL);
Object.values(TOWN_ALIASES).forEach(m => Object.keys(m).forEach(k => { ALIAS[bare(k)] = bare(m[k]); }));
const town = t => ALIAS[bare(t)] || bare(t);

function history() {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../tools/nj-footprint/transactions.js'), 'utf8'), box);
  return box.window.NJ_TRANSACTIONS;
}

function add(o) {
  const record = o.rows.filter(r => r.market === 'NJ' && r.kind === 'sale'), rows = [], left = [];
  const sales = (o.history || []).filter(h => h.date >= SINCE && h.price > 0).slice().sort((a, b) => a.date.localeCompare(b.date) || a.price - b.price || a.town.localeCompare(b.town) || a.agent.localeCompare(b.agent));
  const homes = (o.elliman || []).filter(e => !e.ignored && e.street && Number(e.closePrice) > 0);
  const inTown = (r, more) => Object.assign({}, r, { town: town(r.town) }, more);
  const same = (a, b) => o.same(inTown(a), inTown(b)) || ((!a.unit || !b.unit) && o.same(inTown(a, { unit: null }), inTown(b, { unit: null })));
  const alike = (a, b) => o.alike(inTown(a), inTown(b));
  const gap = (r, h) => (r.closed_on ? days(r.closed_on, h.date) : NEAR);
  const asks = sales.map(h => {
    const fits = homes.filter(e => Number(e.closePrice) === h.price && town(e.city) === town(h.town)), e = fits.length === 1 ? fits[0] : null;
    return { h, e, fits: fits.length, home: e && { market: 'NJ', state: 'closed', kind: 'sale', address: String(e.street).trim(), unit: e.unit ? String(e.unit).trim() : null, town: e.city, closed_on: h.date } };
  });

  /* every sale and deal that could be one, the surest and closest first */
  const pairs = [], name = r => [r.address, r.unit || '', r.closed_on || ''].join('|');
  asks.forEach((a, n) => record.filter(r => r.state === 'closed' && gap(r, a.h) <= NEAR).forEach(r => {
    const priced = Number(r.price) === a.h.price;
    const sure = a.home && same(r, a.home) ? (priced ? 0 : 1) : priced && r.closed_on && town(r.town) === town(a.h.town) ? 2 : a.home && r.closed_on && alike(r, a.home) ? 3 : null;
    if (sure !== null) pairs.push({ a, r, n, sure, gap: gap(r, a.h) });
  }));
  pairs.sort((x, y) => x.sure - y.sure || x.gap - y.gap || name(x.r).localeCompare(name(y.r)) || x.n - y.n);
  const taken = new Set();
  let matched = 0;
  pairs.forEach(({ a, r }) => {
    if (a.done || taken.has(r)) return;
    a.done = true; taken.add(r); matched++;
    if (!r.agents.length) { r.agents = o.idsOf([a.h.agent]); if (r.agents.length) r.agents_from = 'mls'; }
    if (!r.side) r.side = SIDE[a.h.side] || null;
  });

  const open = asks.filter(a => !a.done);
  open.forEach(a => {
    const skip = why => { left.push({ date: a.h.date, town: a.h.town, why }); };
    if (!a.home && record.some(r => r.state === 'closed' && r.closed_on === a.h.date && town(r.town) === town(a.h.town))) return skip('the record has a sale in that town that day');
    if (!a.home) return skip(a.fits ? 'more than one address fits' : 'no address');
    if (asks.some(b => b !== a && b.e === a.e)) return skip('its address fits another sale too');
    if (record.some(r => Number(r.price) === a.h.price && same(r, a.home))) return skip('the record has this home');   // the same home at the same price is one sale, however far apart the two dates
    const all = record.concat(rows).filter(r => !r.closed_on || days(r.closed_on, a.h.date) <= SAME_HOME);
    if (all.some(r => same(r, a.home))) return skip('the record has this home');
    if (all.some(r => alike(r, a.home))) return skip('the record has one much like it');
    const own = a.h.side !== 'Seller' && o.ours && (o.ours(a.home) || o.ours(inTown(a.home)));
    if (own) return skip(own);
    if ([a.home.address, a.home.unit, a.home.town].some(v => v && G.private(v))) return skip('its address holds a number that may be private');
    const agents = o.idsOf([a.h.agent]);
    const row = Object.assign({}, a.home, { zip: /^\d{5}/.test(a.e.zip || '') ? a.e.zip : null, side: SIDE[a.h.side] || null, price: a.h.price, price_from: 'elliman', agents, agents_from: agents.length ? 'mls' : null,
      property_id: a.e.property_id || null, building_id: null, deal_id: null, from_list: false, asana_gids: [] });
    row.place_id = o.placeOf ? o.placeOf(row) : null;
    rows.push(row);
  });
  return { rows, matched, left };
}

module.exports = { history, add, COLS, MATCH, SINCE };
