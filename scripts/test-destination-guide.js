'use strict';

require('../tools/destination-guide/guide-data.js');

const data = global.GVC_DESTINATION_GUIDES;
const errors = [];

function check(ok, message) {
  if (!ok) errors.push(message);
}

check(data && data.regions, 'guide registry is missing');
check(data && data.regions && data.regions[data.defaultRegion], 'default guide is missing');

Object.values((data && data.regions) || {}).forEach(region => {
  check(region.title && region.state && region.subtitle, region.id + ': cover identity is incomplete');
  check(Array.isArray(region.welcome) && region.welcome.length >= 2, region.id + ': welcome needs two paragraphs');
  check(region.overview && region.overview.knownFor && region.overview.history && region.overview.architecture,
    region.id + ': overview is incomplete');
  check(Array.isArray(region.places) && region.places.length >= 6, region.id + ': needs at least six featured places');
  check(Array.isArray(region.bucket) && region.bucket.length === 10, region.id + ': bucket list must contain ten items');
  (region.bucket || []).forEach(item => check(region.sources[item.source], region.id + ': bucket item "' + item.title + '" has no source'));
  check(Array.isArray(region.favorites) && region.favorites.length === 4, region.id + ': editor expects four favorites');
  check(region.bucketLede, region.id + ': bucket list needs its lede line');

  const map = region.map || {};
  const point = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  check(map.title, region.id + ': map needs a title');
  check(Array.isArray(map.water) && map.water.every(poly => poly.length >= 3 && poly.every(point)), region.id + ': map water polygons are invalid');
  check(Array.isArray(map.coasts) && map.coasts.every(line => line.length >= 2 && line.every(point)), region.id + ': map coastlines are invalid');
  check(Array.isArray(map.labels) && map.labels.every(l => l.text && (l.corner || (Number.isFinite(l.lat) && Number.isFinite(l.lon)))),
    region.id + ': map labels need a corner or a lat/lon');

  check(region.categories.every(c => (region.pois || []).some(p => p.category === c.id)), region.id + ': a directory group has no entries');
  const ids = new Set();
  (region.pois || []).forEach(poi => {
    check(Number.isInteger(poi.id) && poi.id > 0, region.id + ': invalid POI id');
    check(!ids.has(poi.id), region.id + ': duplicate POI id ' + poi.id);
    ids.add(poi.id);
    check(Number.isFinite(poi.lat) && poi.lat >= -90 && poi.lat <= 90, region.id + ': invalid latitude for ' + poi.name);
    check(Number.isFinite(poi.lon) && poi.lon >= -180 && poi.lon <= 180, region.id + ': invalid longitude for ' + poi.name);
    check(region.sources[poi.source], region.id + ': missing source ' + poi.source + ' for ' + poi.name);
  });

  Object.entries(region.sources || {}).forEach(([key, source]) => {
    check(source.label && /^https?:\/\//.test(source.url || ''), region.id + ': invalid source ' + key);
    // http is allowed only where a venue's own site has no valid https certificate
    if (/^http:\/\//.test(source.url || '')) console.warn('note: ' + region.id + ' source ' + key + ' is http: ' + source.url);
  });
});

/* ---------- the tool itself, on a page made of stand-ins (no browser): the map as drawn, and switching county ---------- */
{
  const els = {}, el = id => els[id] || (els[id] = { value: '', innerHTML: '', textContent: '', files: [], on: {}, addEventListener(t, f) { this.on[t] = f; } });
  let ready, render, pages;
  global.document = { addEventListener: (t, f) => { ready = f; }, getElementById: el, querySelectorAll: () => [], body: { classList: { toggle() {} } } };
  global.window = Object.assign(global, { addEventListener() {}, Builder: { init: o => { render = o.render; pages = o.pages; return { state: { pages }, rebuild() {}, setPages() {} }; } } });
  require('../tools/destination-guide/destination-guide.js');
  ready();
  const mapPage = () => { for (let i = 0; i < pages; i++) { const p = { dataset: {} }; render(p, i); if (p.dataset.key === 'map') return p.innerHTML; } };
  const go = id => el('regionPick').on.click({ target: { closest: () => ({ dataset: { region: id } }) } });
  const type = (id, v) => { el(id).value = v; el(id).on.input(); };

  Object.values(data.regions).forEach(region => {
    go(region.id);
    const html = mapPage(), at = html.indexOf('<svg class="map-inset"'), main = html.slice(0, at < 0 ? undefined : at), W = region.map.tall ? 380 : 650;
    const pins = [...main.matchAll(/class="map-pin cat-[^>]*translate\(([\d.-]+) ([\d.-]+)\)">.*?<text y="1">(\d+)/g)].map(m => ({ x: +m[1], y: +m[2], id: m[3] }));
    const panels = html.split('<svg class="map-inset"').slice(1).map(s => ({ s: s.slice(0, s.indexOf('</svg>')), n: /x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(s).slice(1).map(Number) }));
    check(panels.length === (region.map.insets || [region.map.inset]).length, region.id + ': a zoom panel is missing');
    const shown = pins.length + panels.reduce((n, p) => n + (p.s.match(/class="map-pin cat-/g) || []).length, 0);
    check(shown === region.pois.length, region.id + ': ' + shown + ' of ' + region.pois.length + ' places are numbered on the map');
    panels.forEach(({ s, n: [x, y, w, h] }) => {
      const under = pins.filter(p => p.x > x - 9 && p.x < x + w + 9 && p.y > y - 9 && p.y < y + h + 9).map(p => p.id);
      check(!under.length, region.id + ': a zoom panel covers place ' + under.join(', '));
      check(x >= 14 && x + w <= W - 14, region.id + ': a zoom panel runs off the edge the page trims');
      [...s.matchAll(/<text class="map-town( is-major)?[^"]*" x="([\d.-]+)" y="[\d.-]+" text-anchor="(\w+)">([^<]+)/g)].forEach(t => {
        const wide = t[4].length * (t[1] ? 6.7 : 5.6), left = +t[2] - (t[3] === 'start' ? 0 : t[3] === 'end' ? wide : wide / 2);
        check(left >= 0 && left + wide <= w, region.id + ': "' + t[4] + '" is cut off in its zoom panel');
      });
      [...s.matchAll(/class="map-pin cat-[^>]*translate\([\d.-]+ ([\d.-]+)\)">.*?<text y="1">(\d+)/g)].forEach(p => check(+p[1] <= h - 26, region.id + ': place ' + p[2] + ' sits on its zoom panel\'s title'));
    });
  });

  const [one, two] = Object.keys(data.regions);
  go(one); type('guideTitle', 'Typed here'); type('welcomeCopy', 'One.\n\nTwo.');
  go(two);
  check(el('guideTitle').value === data.regions[two].title, 'another county starts from its own words');
  go(one);
  check(el('guideTitle').value === 'Typed here' && el('welcomeCopy').value === 'One.\n\nTwo.', 'switching county and back lost what was typed');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

console.log('Destination guide data is valid.');
