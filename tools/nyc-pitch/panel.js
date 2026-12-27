/* ============================================================
   tools/nyc-pitch/panel.js: drawing the deck (redraw, the overflow checks)
   and the side panel. Last of the scripts (see content.js).
   ============================================================ */
'use strict';

let builder = null;

function redraw() {
  if (!builder) return;
  GVC_UNSAVED.touch();   // only a change redraws, so leaving after one asks first
  P.runHead = 'The GVC Team / Listing Proposal';
  reassign();
  /* the backs come and go with their switch, which renumbers the sheets */
  PAGES = pageList();
  if (builder.state.pages !== PAGES.length) builder.setPages(PAGES.length);
  else builder.rebuild();
  paintPhotos();
  PD.wireReframe(document.getElementById('pages'), state.pos, REFRAME);
  paintSlotGrips();
  setTimeout(checkAll, 0);
}

const RULES = [
  { key:'reviews', box:'warnReviews', msg:'Testimonials run past the page — untick one, or pick shorter quotes.' },
  { key:'videos',  box:'warnVideos',  msg:'Video cards run past the page — untick one.' }
];
/* The closing page sets each agent's details in a fixed column on the navy
   band, so a long name or email is checked here rather than left to clip. */
function checkAgents() {
  const box = document.getElementById('warnAgents');
  if (!box) return;
  const over = [...document.querySelectorAll('#pages .close3 .cl-who > div')]
    .some(el => el.scrollWidth > el.clientWidth + 1);
  box.innerHTML = over ? '<div class="warn-item">A name or email on the closing page is too long for its column.</div>' : '';
  box.hidden = !over;
}
/* The NYC cover sets the address in tracked Nunito Sans caps rather than
   the shared Playfair title (Matt, Dec 9), so it is fitted here after the
   shared fit: 34pt at most, stepped down to keep a long address on one line
   inside the photo's width. */
function fitNycTitle() {
  const el = document.querySelector('#pages .fcv-ttl');
  if (!el) return;
  const MAX = 34, MEASURE = 500;
  el.style.fontSize = MAX + 'pt';
  const r = document.createRange(); r.selectNodeContents(el);
  const w = r.getBoundingClientRect().width * 0.75;
  if (w > MEASURE) el.style.fontSize = (MAX * MEASURE / w) + 'pt';
}
function checkAll() {
  P.fitCover();
  fitNycTitle();
  P.checkOverflow(document.getElementById('pages'), RULES, 'warnGeneral');
  checkAgents();
}

function bindFields() {
  document.querySelectorAll('[data-f]').forEach(el => {
    const k = el.dataset.f;
    el.value = state[k] || '';
    el.addEventListener('input', () => { state[k] = el.value; redraw(); });
  });
}

function renderThumbs(hostId, arr, onRemove) {
  const host = document.getElementById(hostId);
  host.innerHTML = '';
  arr.forEach((p, i) => {
    const d = document.createElement('div');
    d.className = 'thumb';
    const img = document.createElement('img'); img.src = p.url; img.alt = '';
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '×';
    b.setAttribute('aria-label', 'Remove the map');
    b.addEventListener('click', () => { onRemove(i); });
    d.appendChild(img); d.appendChild(b); host.appendChild(d);
  });
}

let paintVideoPick = () => {}, wireReviewPick = () => {};

document.addEventListener('DOMContentLoaded', () => {
  bindFields();

  P.wireDrop(document.getElementById('dropPhotos'), document.getElementById('filePhotos'), files => {
    files.forEach(f => state.photos.push({ id: ++uid, name: f.name, url: f.url, role: 'auto' }));
    redraw(); GVC_UNSAVED.touch();
  });
  P.wireDrop(document.getElementById('dropMap'), document.getElementById('fileMap'), files => {
    state.map = files[0];
    paintMap(); redraw(); GVC_UNSAVED.touch();
  });

  /* blank backs for two-sided printing */
  P.segPick(document.getElementById('backsPick'), 'on',
    () => (state.backs ? '1' : '0'),
    v => { state.backs = v === '1'; redraw(); GVC_UNSAVED.touch(); });

  /* up to three agents; the quotes follow them until ticked by hand */
  P.wireRoster(document.getElementById('rosterPick'), state, 3,
    () => { wireReviewPick(); paintPickModes(); redraw(); });

  /* ---------- which films print (New York's) ---------- */
  paintVideoPick = P.tickList(document.getElementById('vidPick'),
    NYC_FILMS.map(v => [v.id, v.title]),
    id => videoIds().indexOf(id) > -1,
    (id, on) => {
      const now = videoIds();
      state.videos = NYC_FILMS.filter(v => (v.id === id ? on : now.indexOf(v.id) > -1)).map(v => v.id);
      paintVideoPick(); paintPickModes(); redraw();
    });
  document.getElementById('vidAll').addEventListener('click', () => {
    state.videos = null; paintVideoPick(); paintPickModes(); redraw();
  });

  /* ---------- which testimonials print ----------
     Grouped as in the Seller Package: one group per picked agent, then the
     team's, then the rest of New York's. New Jersey reviews are not offered. */
  wireReviewPick = () => {
    const host = document.getElementById('revPick');
    host.replaceChildren();
    const nyc = REVIEWS.filter(r => r.market === MARKET || teamReview(r));
    const mine = agents().map(a => [a.name, nyc.filter(r => r.agents.indexOf(a.id) > -1)]);
    const lent = mine.reduce((all, g) => all.concat(g[1]), []);
    const groups = mine
      .concat([['Team', nyc.filter(r => teamReview(r) && lent.indexOf(r) < 0)]])
      .filter(g => g[1].length);
    const shown = groups.reduce((all, g) => all.concat(g[1]), []);
    const rest = nyc.filter(r => shown.indexOf(r) < 0);
    if (rest.length) groups.push(['Other New York reviews', rest]);
    groups.forEach(([name, rs]) => {
      const field = document.createElement('div'); field.className = 'field';
      const lab = document.createElement('label'); lab.textContent = name;
      const box = document.createElement('div');
      field.append(lab, box); host.appendChild(field);
      P.tickList(box, rs.map(r => [r.id, r.who, r.quote.slice(0, 72) + '…']),
        id => reviewIds().indexOf(id) > -1,
        (id, on) => {
          const now = reviewIds();
          state.reviews = REVIEWS.filter(r => (r.id === id ? on : now.indexOf(r.id) > -1)).map(r => r.id);
          wireReviewPick(); paintPickModes(); redraw();
        });
    });
    /* the page holds three: with three ticked, the rest wait until one is unticked */
    if (reviewIds().length >= REVIEW_SLOTS) host.querySelectorAll('input:not(:checked)').forEach(b => { b.disabled = true; });
  };
  wireReviewPick();
  document.getElementById('revFollow').addEventListener('click', () => {
    state.reviews = null; wireReviewPick(); paintPickModes(); redraw();
  });
  paintPickModes();
  paintMap();

  builder = Builder.init({
    pages: PAGES.length,
    label: 'Page',
    printName: () => {
      const addr = String(state.address || '').trim();
      return addr ? 'NYC Pitch - ' + addr : 'NYC Pitch';
    },
    render: (page, i) => {
      const p = PAGES[i];
      page.innerHTML = RENDER[p.key](p.n, p);
      const pg = page.querySelector('.pg');
      if (pg) { pg.dataset.key = p.key; if (p.n) pg.dataset.n = String(p.n); }
    }
  });
  document.fonts && document.fonts.ready.then(() => setTimeout(checkAll, 0));
  setTimeout(checkAll, 0);
  GVC_UNSAVED.watch();
});

function paintPickModes() {
  document.getElementById('vidHint').textContent = chosenVideos().length + ' of ' + VIDEO_SLOTS;
  document.getElementById('revHint').textContent = chosenReviews().length + ' of ' + REVIEW_SLOTS;
  document.getElementById('revMode').textContent = state.reviews === null
    ? 'Following your agents — changing them refills these.'
    : 'Manual. Changing your agents no longer moves these.';
  if (reviewIds().length >= REVIEW_SLOTS) document.getElementById('revMode').textContent += ' To swap one, untick it first.';
}

function paintPhotos() {
  PD.tray(document.getElementById('imgList'), state.photos, {
    idOf: img => img.id,
    onGrab: (e, img) => beginPhotoDnD(e, img, 'tray'),
    badgeOf: img => {
      const place = P.placementOf(img, assign, ROLES);
      return {
        text: place.text, cls: place.cls,
        title: (img.role && img.role !== 'auto')
          ? 'Placed by hand — click to change'
          : 'Placed automatically — click to pin it somewhere'
      };
    },
    onBadge: (img, badge) => PD.menu(badge, ROLES, value => {
      if (value === 'auto' || value === 'exclude') { img.role = value; redraw(); }
      else placeInRole(img, value);
    }, img.role || 'auto'),
    onRemove: img => { state.photos = state.photos.filter(x => x.id !== img.id); redraw(); },
    removeTitle: 'Remove this photo from the deck',
    note: document.getElementById('imgNote'),
    hint: 'The first photo is the cover. Drag a thumbnail onto a divider or the Digital Reach ' +
          'photo to replace it. Drag a photo off a page and onto this list to take it out.'
  });
}
function paintMap() {
  renderThumbs('thumbsMap', state.map ? [state.map] : [], () => {
    state.map = null; paintMap(); redraw();
  });
}
