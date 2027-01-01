/* ============================================================
   PHOTO: a listing's picture on the workspace's lists.

   Elliman's own photos are up to 1.8 MB each, so the desktop app keeps small copies of the open listings' (helper/de/cover-copies.js) in
   the public `covers` bucket (migration "small photos"). A copy's name is worked out from the photo's address, so a page needs nothing
   but the address it already has, and a new photo has a new name.

     GVC_PHOTO.html({ name, cover }, { w: 240, cls, eager })  → the picture in its box, or the street number on a tile. The box's size is the page's.
     (o.others: more photos, tried in turn when the first has no copy: a development's other homes)
     GVC_PHOTO.src(cover, w)       → the copy's address, or '' when the photo isn't one of Elliman's
     GVC_PHOTO.file(cover, w)      → its file name
     GVC_PHOTO.tile(name)          → { big, small }: '120 E75 - 1C' → 120, E75; '405 Old Bridge Rd (House 2)' → 405, Old Bridge (the title beside it says which house)

   A copy that isn't there (or doesn't load) leaves the tile, never a broken picture. The picture says nothing to a screen reader: the name is beside it.
   ============================================================ */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(root); else root.GVC_PHOTO = make(root);
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var WIDTHS = [240, 480, 960], BUCKET = 'covers';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  /* Elliman's own site and its one storage account: the only photos that are copied */
  function isElliman(u) {
    var m = /^https:\/\/([a-z0-9.-]+)\/[^\s"'<>]*$/i.exec(String(u || '')), h = m && m[1].toLowerCase();
    return !!h && (h === 'samlsprod.blob.core.windows.net' || h === 'elliman.com' || /\.elliman\.com$/.test(h));
  }
  /* 53 bits of an address (cyrb53): short, the same in the browser and the desktop app, and nothing secret rides on it */
  function hash(s, seed) {
    var a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return ('0000000' + (b >>> 0).toString(16)).slice(-8) + ('0000000' + (a >>> 0).toString(16)).slice(-8);
  }
  function file(cover, w) { return isElliman(cover) ? hash(String(cover), 0) + hash(String(cover), 7) + '-' + w + '.webp' : ''; }
  function src(cover, w) {
    var f = file(cover, w), at = root.GVC_SUPABASE && root.GVC_SUPABASE.url;
    return f && at ? at + '/storage/v1/object/public/' + BUCKET + '/' + f : '';
  }

  function tile(name) {
    var n = String(name || '').trim(), d = /^\d+[A-Za-z]?(?=[\s-]|$)/.exec(n);
    if (!d) return { big: (/^\S{1,3}\s+\S+/.exec(n) || /^\S*/.exec(n))[0].slice(0, 14), small: '', word: true };
    var st = n.slice(d[0].length).replace(/\([^)]*\)/g, '').trim().split(/ - |,/)[0].trim().replace(/^[ENSW] (?=[A-Za-z]{3,} )/, '');
    var short = st.replace(/ (St|Ln|Rd|Ave|Ct|Dr|Way|Street|Drive|Plaza|Road|Lane|Avenue|Court)\.?$/i, '');
    return { big: d[0], small: short.length > 1 ? short : st };
  }

  function html(o, opt) {
    var t = tile(o && o.name), w = opt && opt.w || 240, at = src(o && o.cover, w), at2 = at && w < 960 ? src(o.cover, w * 2) : '', more = at && o.others ? o.others.map(function (c) { return src(c, w); }).filter(Boolean) : [];
    return '<span class="pic' + (opt && opt.cls ? ' ' + opt.cls : '') + '" aria-hidden="true"><span class="pic-n' + (t.word ? ' word' : '') + '" data-raw><b>' + esc(t.big) + '</b>' + (t.small ? '<small>' + esc(t.small) + '</small>' : '') + '</span>' +
      (at ? '<img src="' + esc(at) + '"' + (at2 ? ' srcset="' + esc(at) + ' 1x, ' + esc(at2) + ' 2x"' : '') + ' alt=""' + (opt && opt.eager ? '' : ' loading="lazy"') + ' decoding="async" onerror="if(this.srcset)this.removeAttribute(\'srcset\');else if(this.dataset.next){var n=this.dataset.next.split(\' \');this.src=n.shift();this.dataset.next=n.join(\' \')}else this.remove()"' + (more.length ? ' data-next="' + esc(more.join(' ')) + '"' : '') + '>' : '') + '</span>';
  }

  return { WIDTHS: WIDTHS, BUCKET: BUCKET, isElliman: isElliman, file: file, src: src, tile: tile, html: html };
});
