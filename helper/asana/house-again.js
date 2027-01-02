/* ============================================================
   A HOUSE LISTED AGAIN: a development that is one house opens its house's listing (dev_projects.house_listing_id, D141). When that
   listing is lost and the house gets a new one, the development has to open the new one.

     lost(p)              → the listing is off the market or archived (a sold or rented one isn't: that house is done)
     fits(dev, props)     → [{ row, sure }] the open listings that could be the same house, [] unless the development's own listing is lost.
                            The same street and unit, the same kind (a rental never takes a sale's place), our side, no other town and no
                            other development's. `sure`: it is already this development's, and it isn't a two-home lot's with no house number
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

const OPEN = ['Pitch', 'Prep', 'Live', 'Accepted offer', 'In contract'];
const lost = p => !!p && (p.stage === 'Off market' || p.stage === 'Archived');
const unitOf = p => A.unitKey(String(P.unitOf(p.core || {}).unit || '').trim().replace(/^house\s+/i, '')) || '';
const streetOf = p => L.oneSpelling(P.unitOf(p.core || {}).address || '');
const townOf = p => (p.core || {}).city || L.asanaTown(p) || '';

function fits(dev, props) {
  if (!W.isLiveDev(dev) || !dev.house_listing_id) return [];
  const old = (props || []).find(p => p.id === dev.house_listing_id);
  if (!lost(old) || !streetOf(old)) return [];
  return props.filter(p => p.id !== old.id && p.side !== 'buy' && OPEN.indexOf(p.stage) !== -1 && (p.kind || 'sale') === (old.kind || 'sale') &&
    !(p.asana && (p.asana.gone || L.isDuplicate(p.asana.name || ''))) && (!p.dev_project_id || p.dev_project_id === dev.id) &&
    !!streetOf(p) && A.sameStreet(streetOf(p), streetOf(old)) && unitOf(p) === unitOf(old) && (!townOf(p) || !townOf(old) || GP.sameTown(townOf(p), townOf(old))))
    .map(p => ({ row: p, sure: p.dev_project_id === dev.id && !(W.homesOf(dev) === 2 && !unitOf(p)) }));
}

/* who made the link that stands: true only when the log's last word on it is the sync's own */
async function ours(client, dev) {
  const rows = (await client.select('changes', { dev_project_id: dev.id, field: 'house_listing_id' }, 'at,new_value,source,asked_by,user_id')) || [];
  const last = rows.reduce((m, c) => (!m || String(c.at || '') >= String(m.at || '') ? c : m), null);
  return !!last && last.new_value === dev.house_listing_id && last.source === 'Asana' && !last.asked_by && !last.user_id;
}

async function houseAgain({ client, devs, props, save, log }) {
  const moved = [], errors = [];
  for (const d of devs || []) {
    const f = fits(d, props);
    if (f.length !== 1 || !f[0].sure) continue;
    const was = props.find(p => p.id === d.house_listing_id), now = f[0].row;
    try {
      if (!await ours(client, d)) continue;
      if (await save('dev_projects', d, { house_listing_id: now.id }, [log({ dev_project_id: d.id }, 'house_listing_id', was.id, now.id,
        'The house is listed again: its earlier listing is ' + (was.stage === 'Archived' ? 'archived' : 'off the market'))])) moved.push({ dev: d.id, from: was.id, to: now.id });
    } catch (e) { errors.push({ what: 'warning', detail: 'A house listed again: its development\'s link couldn\'t be looked at or moved (' + e.message + ').', row: d.slug || d.id }); }
  }
  return { moved, errors };
}

module.exports = { fits, lost, houseAgain };
