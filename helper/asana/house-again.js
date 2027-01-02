/* ============================================================
   A HOUSE LISTED AGAIN: a development that is one house opens its house's listing (dev_projects.house_listing_id, D141). When that
   listing is lost and the house gets a new one, the development has to open the new one.

     lost(p)              → the listing is off the market, archived, or its Asana task is gone (a sold or rented one isn't: that house is done)
     fits(dev, props)     → { asks, rows: [{ row, sure }] } the open listings that could be the same house, when the development's own listing is
                            lost ('lost') or is open too ('both', so two are open at once); none when it is sold or rented. A pitch isn't a listing
                            yet, so it never counts. The same street and house, the same kind (a rental never takes a sale's place), our side, no
                            other town and no other development's. `sure`: it is already this development's, and which house it is, is certain
     houseAgain({ client, devs, props, save, log }) → moves the link, each read (apply.js, after the listings). Only when one listing fits,
                            it is sure, and the link that stands was made by the sync itself. One a person chose, or whose maker isn't
                            on record, is never changed
   Where it doesn't move it, the new listing's page and Errors ask (M29, match-check.js; match-store.js gives each development `house_asks`).
   ============================================================ */
'use strict';

const A = require('../../assets/js/address-aliases.js');
const P = require('../../assets/js/property-library.js');
const GP = require('../../assets/js/places.js');
const W = require('../../assets/js/workspace-data.js');
const L = require('./link.js');

const OPEN = ['Prep', 'Live', 'Accepted offer', 'In contract'], DONE = ['Sold', 'Rented'];
const goneFrom = p => !!(p.asana && (p.asana.gone || L.isDuplicate(p.asana.name || '')));
const lost = p => !!p && DONE.indexOf(p.stage) === -1 && (p.stage === 'Off market' || p.stage === 'Archived' || goneFrom(p));
const unitOf = p => A.unitKey(String(P.unitOf(p.core || {}).unit || '').trim().replace(/^house\s+/i, '')) || '';
const streetOf = p => L.oneSpelling(P.unitOf(p.core || {}).address || '');
const townOf = p => (p.core || {}).city || L.asanaTown(p) || '';

/* is it the same house on the lot: 'yes', 'maybe' or 'no'. The house listing is house 1 whatever its unit says (homeNo in workspace-data.js), so "House 1"
   is it; on a lot of two homes a listing with no number could be either */
function sameHouse(dev, old, p) {
  const a = unitOf(old), b = unitOf(p), homes = W.homesOf(dev);
  if (a === b) return a || homes !== 2 ? 'yes' : 'maybe';
  if (!((a === '' && b === '1') || (a === '1' && b === ''))) return 'no';
  return homes === 1 || (homes === 2 && b === '1') ? 'yes' : 'maybe';
}

function fits(dev, props) {
  const none = { asks: null, rows: [] };
  if (!W.isLiveDev(dev) || !dev.house_listing_id) return none;
  const old = (props || []).find(p => p.id === dev.house_listing_id);
  if (!old || !streetOf(old) || !(lost(old) || OPEN.indexOf(old.stage) !== -1)) return none;
  const town = townOf(old) || (dev.facts || {}).town || '';
  const rows = props.filter(p => p.id !== old.id && p.side !== 'buy' && OPEN.indexOf(p.stage) !== -1 && (p.kind || 'sale') === (old.kind || 'sale') &&
    !goneFrom(p) && (!p.dev_project_id || p.dev_project_id === dev.id) && !!streetOf(p) && A.sameStreet(streetOf(p), streetOf(old)) &&
    sameHouse(dev, old, p) !== 'no' && (!townOf(p) || !town || GP.sameTown(townOf(p), town)))
    .map(p => ({ row: p, sure: p.dev_project_id === dev.id && sameHouse(dev, old, p) === 'yes' }));
  return rows.length ? { asks: lost(old) ? 'lost' : 'both', rows } : none;
}

/* who made the link that stands: true only when the log's last word on it is the sync's own. The database stamps every line with whoever is signed in, and this
   app signs in as its own member (role helper): a line under any other account is a person's */
async function ours(client, dev) {
  const rows = (await client.select('changes', { dev_project_id: dev.id, field: 'house_listing_id' }, 'at,new_value,source,asked_by,user_id')) || [];
  const at = c => Date.parse(c.at) || 0, newest = Math.max(...rows.map(at)), ties = rows.filter(c => at(c) === newest);
  const last = ties.find(c => c.new_value === dev.house_listing_id) || ties[0];   // one read's lines share its time and come back in any order
  if (!last || last.new_value !== dev.house_listing_id || last.source !== 'Asana' || last.asked_by) return false;
  return !last.user_id || ((await client.select('members', { user_id: last.user_id }, 'role')) || []).some(m => m.role === 'helper');
}

async function houseAgain({ client, devs, props, save, log }) {
  const moved = [], errors = [];
  for (const d of devs || []) {
    const got = fits(d, props), f = got.rows;
    if (got.asks !== 'lost' || f.length !== 1 || !f[0].sure) continue;
    const was = props.find(p => p.id === d.house_listing_id), now = f[0].row;
    try {
      if (!await ours(client, d)) continue;
      if (await save('dev_projects', d, { house_listing_id: now.id }, [log({ dev_project_id: d.id }, 'house_listing_id', was.id, now.id,
        'The house is listed again: its earlier listing is ' + (was.stage === 'Archived' ? 'archived' : was.stage === 'Off market' ? 'off the market' : 'gone from Asana'))])) moved.push({ dev: d.id, from: was.id, to: now.id });
    } catch (e) { errors.push({ what: 'warning', detail: 'A house listed again: its development\'s link couldn\'t be looked at, moved, or written in the log (' + e.message + ').', row: d.slug || d.id }); }
  }
  return { moved, errors };
}

module.exports = { fits, lost, houseAgain };
