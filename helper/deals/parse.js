/* ============================================================
   DEAL SHEET PARSER: one tab of a deal file (rows of cells) → what the workspace keeps of it.

     parseSheet(grid) → null for an empty tab or one that is not a deal sheet, else
       { address, unit, propertyName, kind, side, salePrice, shares, closingDate, contractDate,
         terms: { <key>: text }, parties: [{ role, position, name, firm, address, office, cell, home, fax,
         phone, email, ours }], dropped: { labels, values } }

   How a sheet is read (the layouts are in the plan, section 3): the label column is the column that holds
   most people-block labels. Walking it top to bottom, a block label ("Seller:", "Purchaser's Attorney:")
   opens a block and its value is the name; "Firm:", "Address:" (which runs on to the next unlabelled row)
   and "email:" under it fill the block; contact labels to the right of the value ("Office:", "Cell:") on the
   block's rows fill it too. A term label ("Sale Price:") closes the block. The milestone dates and listing
   facts further right are found wherever they sit. A line labelled with the team's own initials ("JC Office:")
   marks its agents block as ours, which is how the team's side is known.

   Only labels in guard.js are kept; every kept value goes through guard.clean. `dropped` counts the labels
   and values left out. Pure: no network, no database, nothing printed.
   ============================================================ */
'use strict';

const G = require('./guard.js');

const OURS = /^(jc|jg)\b/;                                    // the founders' initials on a contact line
const INITIALS = /^([a-z]{2,3}) (office|cell|email|fax|phone)$/;   // "PM Email:", "SB Office:": somebody's own line
const NOT_INITIALS = /^(ssn|ss|dob|tax|ein|tin|id|acct|aba|soc|bank|wire|visa|card)$/;   // never somebody's initials: a line so named is not kept
const at = (map, key) => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);   // a label is only ever looked up as the map's own key
const BOXES = /^(comments|notes|misc\.? comments|questions)$/;   // a free-text box beside a block: its row is not read, but the block below it goes on
const APT = /^(apt|apt\.|apt\. ?#|apt #|unit|unit #)$/;
const FIELDS = ['name', 'firm', 'address', 'office', 'cell', 'home', 'fax', 'phone', 'email'];

/* "$1,250,000", 1250000, "1,250,000.00" → a number; anything with other words → null */
function number(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = G.text(v).replace(/^\$\s*/, '').replace(/,/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/* "9/14/2012", "9/14/12", "2012-09-14" → "2012-09-14"; anything else → null */
function day(v) {
  const s = G.text(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    if (!m) return null;
    const y = m[3].length === 2 ? (Number(m[3]) > 50 ? '19' : '20') + m[3] : m[3];
    m = [null, y, m[1].padStart(2, '0'), m[2].padStart(2, '0')];
  }
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return +m[1] < 1980 || +m[1] > 2100 ? null : m[1] + '-' + m[2] + '-' + m[3];
}

/* the cell just right of column c, unless it is empty or itself a label */
function rightOf(row, c) {
  const v = row[c + 1];
  return v === '' || v === null || v === undefined || G.label(v) ? '' : v;
}

function parseSheet(grid) {
  grid = Array.isArray(grid) ? grid.map(r => (Array.isArray(r) ? r : [])) : [];
  const dropped = { labels: 0, values: 0 };
  const keep = v => { const t = G.text(v); if (!t) return ''; const c = G.clean(t); if (!c) dropped.values++; return c; };

  // the label column: where most block labels sit
  const votes = {};
  grid.forEach(row => row.forEach((cell, c) => { const l = G.label(cell); if (l && at(G.BLOCKS, l)) votes[c] = (votes[c] || 0) + 1; }));
  const cols = Object.keys(votes).map(Number).sort((a, b) => votes[b] - votes[a] || a - b);
  const LC = cols.length ? cols[0] : 0;

  const out = { address: '', unit: '', propertyName: '', kind: null, side: null, salePrice: null, shares: null,
    closingDate: null, contractDate: null, terms: {}, parties: [], dropped };
  const raw = {};            // the untrimmed first value of each term (a number stays a number)
  const counted = new Set(); // labels already counted as dropped, by place
  let block = null, sub = null, seenBlock = false;
  let paused = false;   // an "Other Contact:" came up beside the open block: the contact lines under it are theirs, until the block's next kept line
  let ran = 0;          // how many rows the open address has run on (two at most)

  const term = (key, v) => { if (key in out.terms) return; const t = keep(v); if (t) { out.terms[key] = t; raw[key] = v; } };
  const open = (role, v) => {
    const position = out.parties.filter(p => p.role === role).length + 1;
    block = { role, position, name: keep(v), firm: '', address: '', office: '', cell: '', home: '', fax: '', phone: '', email: '', ours: false };
    out.parties.push(block); sub = 'name'; seenBlock = true; paused = false;
  };
  const put = (field, v) => { const t = keep(v); if (t && block && !block[field]) block[field] = t; };

  grid.forEach((row, r) => {
    const l = G.label(row[LC]), v = rightOf(row, LC), bare = !G.text(row[LC]);
    let top = false, closed = false;   // closed: this row belongs to a label that is not kept, so nothing on it is filed

    // the sheet's own address and apartment: the first "ADDRESS:" before any block, and the "APT." beside it
    if (!seenBlock && !out.address && l === 'address') {
      out.address = keep(v);
      for (let c = LC + 1; c < row.length; c++) {
        const a = G.label(row[c]);
        if (a && APT.test(a)) { out.unit = keep(rightOf(row, c)); break; }
      }
      top = true;
    }

    if (top) { /* the address row: only the terms to its right are read, below */ }
    else if (l) {
      if (at(G.BLOCKS, l)) open(at(G.BLOCKS, l), v);
      else if (G.DROPPED_BLOCKS.includes(l)) { block = null; sub = null; dropped.labels++; }
      else if (at(G.TERMS, l)) { block = null; sub = null; term(at(G.TERMS, l), v); }
      else if (at(G.SUBS, l) && block) { sub = at(G.SUBS, l); paused = false; ran = 0; put(sub, v); }
      else { sub = null; closed = true; dropped.labels++; }   // a label that is not kept: its value is never read, nor its contact lines
    } else if (!bare) {
      sub = null; closed = true;                                             // loose text in the label column ("Tax ID", no colon): the row is not read
    } else if (block && sub === 'address' && G.text(v) && ran < 2) {
      const t = keep(v); ran++;
      if (t) block.address = block.address ? block.address + ', ' + t : t;   // an address runs on to the next row
    } else if (block && sub === 'address' && !G.text(v)) {
      ran = 2;                                                               // an empty row ends the address
    } else if (block && sub === 'name' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(G.text(v))) {
      put('email', v);                                                       // a bare email under a name
    }

    // everything right of the value: contact lines for the open block, and terms wherever they sit
    for (let c = 0; c < row.length; c++) {
      if (c === LC) continue;
      const a = G.label(row[c]);
      if (!a) continue;
      const val = rightOf(row, c);
      const own = !G.private(a) && a.match(INITIALS) && !NOT_INITIALS.test(a.match(INITIALS)[1]) ? a.match(INITIALS) : null;
      if (top && APT.test(a)) continue;
      if (c > LC && G.DROPPED_BLOCKS.includes(a)) { closed = true; dropped.labels++; if (!BOXES.test(a)) paused = true; }   // "Other Contact:" beside a block: the rest of the row is theirs, and so are the contact lines under it; what sits under the block's own name stays the block's
      else if (c > LC && block && at(G.CONTACTS, a)) { if (!closed && !paused) put(at(G.CONTACTS, a), val); }
      else if (c > LC && block && own) {
        if (OURS.test(a)) block.ours = true;        // our own agents' numbers are not copied
        else if (!closed && !paused) put(at(G.CONTACTS, own[2]), val);
      } else if (at(G.TERMS, a) && at(G.SUBS, a) === undefined) term(at(G.TERMS, a), val);
      else if (!counted.has(r + ',' + c)) { counted.add(r + ',' + c); dropped.labels++; }
    }
  });

  // the side is read before the empty blocks go: our own agents' block can hold nothing but their initials lines
  const ours = role => out.parties.some(p => p.role === role && p.ours);
  out.side = ours('seller_agent') && ours('buyer_agent') ? 'both' : ours('seller_agent') ? 'list' : ours('buyer_agent') ? 'buy' : null;
  out.parties = out.parties.filter(p => FIELDS.some(f => p[f]));
  out.parties.forEach((p, i, all) => { p.position = all.slice(0, i).filter(q => q.role === p.role).length + 1; });
  if (!out.address && !out.parties.length) return null;

  out.propertyName = out.terms.propertyName || '';
  out.kind = out.terms.shares ? 'coop' : out.terms.commonInterest ? 'condo' : null;
  out.salePrice = number(raw.salePrice);
  out.shares = number(raw.shares);
  out.closingDate = day(raw.closingDate);
  out.contractDate = day(raw.signedContract);
  return out;
}

module.exports = { parseSheet, number, day };
