/* ============================================================
   tools/nyc-pitch/photos.js: which photo fills which slot, and dragging
   photos between the tray and the pages. Second of the scripts (see
   content.js). The same gesture as the Seller Package, from
   assets/js/photo-dnd.js.

   Only the cover fills itself: the dividers and the Digital Reach page
   carry the model deck's own photos, so a listing photo lands on one of them
   only when the agent puts it there.
   ============================================================ */
'use strict';

const ROLES = [
  ['auto',         'Auto'],
  ['cover',        'Cover'],
  ['past',         'Past Sales divider'],
  ['building',     'Building Sales divider'],
  ['neighborhood', 'Neighborhood Sales divider'],
  ['reach',        'Digital Reach photo'],
  ['exclude',      'Unused']
];
const AUTO_SLOTS = ['cover'];
const SLOTS = ['cover', 'past', 'building', 'neighborhood', 'reach'];
let assign = {}, uid = 0;

function reassign() { assign = P.assignRoles(state.photos, AUTO_SLOTS); }
function slot(name) { return assign[name] ? assign[name].url : null; }

const REFRAME = { page: '.pg, .fcv', canvasIn: 8.5 };
const DROP_LABEL = {
  cover: 'Cover photo', past: 'Past Sales divider', building: 'Building Sales divider',
  neighborhood: 'Neighborhood Sales divider', reach: 'Digital Reach photo'
};

/* Pin a photo to a slot; whoever was pinned there goes back to auto. */
function placeInRole(img, role) {
  state.photos.forEach(p => { if (p !== img && p.role === role) p.role = 'auto'; });
  img.role = role;
  redraw();
}
function unusePhoto(img) { img.role = 'exclude'; redraw(); }

function beginPhotoDnD(e, img, from) {
  PD.drag(e, {
    url: img.url,
    from: from,
    scroller: document.getElementById('stage'),
    tray: document.getElementById('imgList'),
    labels: DROP_LABEL,
    onOut: () => unusePhoto(img),
    onDrop: kind => placeInRole(img, kind)
  });
}

/* The move grip and the ✕ on every placed photo of ours (not on the
   model deck's own photos, which are not in the tray). */
function paintSlotGrips() {
  SLOTS.forEach(name => {
    const img = assign[name];
    const box = document.querySelector('[data-drop="' + name + '"]');
    const shown = box && box.querySelector('img');
    if (!img || !shown || shown.getAttribute('src') !== img.url) return;
    PD.grip(box, {
      onMove: ev => beginPhotoDnD(ev, img, 'page'),
      onOff: () => unusePhoto(img)
    });
  });
}
