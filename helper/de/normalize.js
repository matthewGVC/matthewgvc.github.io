/* ============================================================
   DE NORMALIZE — one DE listing row in the workspace's own words.

     normalize(raw, 'featured-sale') → NormRow
       { id, feed: 'featured'|'transactions', kind: 'sale'|'rental',
         status,            // DE's listingStatus on featured rows;
                            // 'Sold' / 'Rented' on transactions (DE sends none)
         street, unit,      // "555 W 59TH ST", "PHC" ('' for a house)
         city, state, zip, neighborhood,
         propertyLabel,     // "Condo", "Co-op", "Single Family Home" (transactions; null on featured rows)
         price, closePrice, closeDate, beds, baths, halfBaths, sqft,
         priceChangePercent, openHouses, listingUrl, cover }

   Field names were read off the 2026-10-19 recording. The street comes
   from samlsPartialAddress (streetName alone drops the "E"/"W" on
   transaction rows: "32ND" for "200 E 32ND St").

   A RENTAL'S CLOSING PRICE is a month's rent in New York and Florida, but New Jersey often sends the whole lease's total
   (60,000 for a year at 5,000; 35 of its 57 closed rentals on 2026-12-27). closePrice here is always a month's rent, or null:
     - up to one and a half times the asking rent: a month's rent already, left as it is
     - more, and a 12th or a 24th of it is within 15% of the asking rent: that month's rent
     - more, and neither is (a lease of another length), or no asking rent to hold it against: null, never a guess
   closeAsGiven then keeps Elliman's own figure. A sale is never touched.
   ============================================================ */
'use strict';

function num(v) { return v === null || v === undefined || v === '' ? null : Number(v); }

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

const TERMS = [12, 24], NEAR = 0.15, MONTHLY = 1.5;
function monthlyRent(asking, closed) {
  if (closed == null) return null;
  if (!(asking > 0)) return null;
  if (closed <= asking * MONTHLY) return closed;
  const fits = TERMS.map(n => closed / n).filter(m => Math.abs(m - asking) <= asking * NEAR);
  return fits.length ? Math.round(fits[0]) : null;
}

function normalize(raw, feedName) {
  const [feed, kind] = feedName.split('-');
  const a = raw.address || {};
  const unit = String(a.unitNumber || '').replace(/^#/, '').trim();
  let street = String(a.samlsPartialAddress || ((a.streetNumber || '') + ' ' + (a.streetName || ''))).trim();
  if (a.unitNumber && street.toUpperCase().endsWith(' ' + String(a.unitNumber).toUpperCase())) {
    street = street.slice(0, -(String(a.unitNumber).length + 1)).trim();
  }
  const zip = a.postalCode || ((/\b(\d{5})\s*$/.exec(a.samlsFullAddress || '') || [])[1]) || null;
  const id = String(raw.coreListingId);
  const given = num(raw.closePrice), closePrice = kind === 'rental' ? monthlyRent(num(raw.listPrice), given) : given;
  return Object.assign({
    id, feed, kind,
    status: feed === 'transactions' ? (kind === 'rental' ? 'Rented' : 'Sold') : raw.listingStatus,
    street: street.replace(/\s+/g, ' '), unit,
    city: a.city || null, state: a.stateOrProvince || null, zip,
    neighborhood: a.neighborhood || null,
    propertyLabel: raw.propertyLabel || null,
    price: num(raw.listPrice), closePrice, closeDate: raw.closeDate || null,
    beds: num(raw.bedroomsTotal), baths: num(raw.bathroomsFull), halfBaths: num(raw.bathroomsHalf),
    sqft: num(raw.livingAreaSquareFeet),
    priceChangePercent: num(raw.priceChangePercent),
    openHouses: raw.openHouses || [],
    listingUrl: a.samlsFullAddress ? 'https://www.elliman.com/listing/' + slugify(a.samlsFullAddress) + '/' + id : null,
    cover: raw.coverImage && raw.coverImage.url || null
  }, closePrice !== given ? { closeAsGiven: given } : {});
}

module.exports = { normalize, slugify, monthlyRent };
