"""Build the outlines the Track record's map is drawn from: assets/js/deal-map-data.js.

    python scripts/destination-map/mkdealmap.py [streets.json]

Everything is public: New York City's 2020 neighborhood areas (NYC Open Data 9nt8-h7nd), New Jersey's and Florida's town and county
outlines (US Census, generalized 1:500k) and Manhattan's main streets (OpenStreetMap; an Overpass answer already in
scripts/manhattan-map/cache). No deal, address or price goes in or comes out: the file is the same for everyone.
Downloads are kept in ./cache (gitignored). Needs shapely.
"""
import json, os, re, sys, urllib.parse, urllib.request
from shapely.geometry import shape, box, LineString, MultiLineString
from shapely.ops import unary_union, linemerge
from shapely.validation import make_valid

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
OUT = os.path.join(HERE, '..', '..', 'assets', 'js', 'deal-map-data.js')
os.makedirs(CACHE, exist_ok=True)
TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/Generalized_ACS2024/'
K = 1e4   # coordinates are kept as whole ten-thousandths of a degree, about 10 metres


def get(name, url):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'map-outlines/1.0'}), timeout=120) as r:
            raw = r.read()
        json.loads(raw)
        open(p, 'wb').write(raw)
    return json.load(open(p, encoding='utf8'))


def tiger(name, service, layer, where, b=None):
    q = dict(where=where, outFields='*', outSR=4326, f='geojson')
    if b:
        q.update(geometry=','.join(map(str, b)), geometryType='esriGeometryEnvelope', inSR=4326, spatialRel='esriSpatialRelIntersects')
    return get(name, TIGER + service + '/MapServer/%d/query?' % layer + urllib.parse.urlencode(q))['features']


def pack(line):
    """a line as whole numbers: the first point, then each step from the one before"""
    pts, out = [(round(x * K), round(y * K)) for x, y in line], []
    px = py = 0
    for x, y in pts:
        if out and x == px and y == py:
            continue
        out += [x - px, y - py] if out else [x, y]
        px, py = x, y
    return out


def rings(g, eps, least=0):
    g = make_valid(g).simplify(eps, preserve_topology=True)
    polys = [p for p in (g.geoms if hasattr(g, 'geoms') else [g]) if p.geom_type == 'Polygon' and p.area > least]
    return [pack(r.coords) for p in polys for r in [p.exterior] + [i for i in p.interiors if box(*i.bounds).area > 4e-6]]


def area(name, g, eps, least=0):
    return {'n': name, 'd': rings(g, eps, least)}


# ---------- New York: the city's own neighborhood areas, in the words a broker uses ----------
SAY = {
    'Upper West Side-Lincoln Square': 'Lincoln Square', 'Upper West Side (Central)': 'Upper West Side', 'Upper West Side-Manhattan Valley': 'Manhattan Valley',
    'Upper East Side-Lenox Hill-Roosevelt Island': 'Lenox Hill', 'Upper East Side-Carnegie Hill': 'Upper East Side', 'Upper East Side-Yorkville': 'Yorkville',
    'Financial District-Battery Park City': 'Financial District', 'Tribeca-Civic Center': 'Tribeca', 'SoHo-Little Italy-Hudson Square': 'SoHo', 'Chinatown-Two Bridges': 'Chinatown',
    'Chelsea-Hudson Yards': 'Chelsea', 'Midtown South-Flatiron-Union Square': 'Flatiron', 'Midtown-Times Square': 'Midtown', 'Stuyvesant Town-Peter Cooper Village': 'Stuy Town',
    'Murray Hill-Kips Bay': 'Murray Hill', 'East Midtown-Turtle Bay': 'Turtle Bay', 'Manhattanville-West Harlem': 'West Harlem', 'Hamilton Heights-Sugar Hill': 'Hamilton Heights',
    'Long Island City-Hunters Point': 'Long Island City', 'Downtown Brooklyn-DUMBO-Boerum Hill': 'Downtown Brooklyn', 'Flatbush (West)-Ditmas Park-Parkville': 'Ditmas Park',
    'Windsor Terrace-South Slope': 'Windsor Terrace', 'Carroll Gardens-Cobble Hill-Gowanus-Red Hook': 'Carroll Gardens',
}
nyc, parks, land = [], [], []
nta = get('nyc_nta.json', 'https://data.cityofnewyork.us/resource/9nt8-h7nd.json?$select=ntaname,boroname,ntatype,the_geom&$limit=400')
merged = {}
for a in nta:
    if a['boroname'] == 'Staten Island':
        continue
    g = make_valid(shape(a['the_geom']))
    if a['ntatype'] == '0':
        n = SAY.get(a['ntaname']) or re.sub(r'\s*\((?:North|South|East|West|Central)\)$', '', a['ntaname'])
        merged.setdefault((a['boroname'], n), []).append(g)
    else:
        (parks if a['ntatype'] == '9' else land).append((a['ntaname'], g))
for (boro, n), gs in sorted(merged.items()):
    it = area(n, unary_union(gs), .00012 if boro == 'Manhattan' else .0004, 2e-6)
    if boro != 'Manhattan':
        it['b'] = boro
    nyc.append(it)
green = [area(n, g, .00015, 2e-6) for n, g in parks if g.area > 2e-5]
other = [area('', g, .0004, 2e-6) for n, g in land]
near = [f for f in tiger('nj_near_counties.json', 'State_County', 11, "STATE='34' AND NAME IN ('Hudson County','Bergen County','Essex County')")]
ny_back = [area('', unary_union([shape(f['geometry']) for f in near]).intersection(box(-74.12, 40.6, -73.85, 40.95)), .0004)]

# just north of the city: one Westchester town's outline, on its county
west_c = tiger('ny_westchester.json', 'State_County', 11, "STATE='36' AND NAME='Westchester County'")
west_t = [f for f in tiger('ny_westchester_towns.json', 'Places_CouSub_ConCity_SubMCD', 7, "STATE='36' AND COUNTY='119'") if re.sub(r' (city|town)$', '', f['properties']['NAME']) == 'Harrison']
ny_back.append(area('', unary_union([shape(f['geometry']) for f in west_c]).intersection(box(-73.95, 40.87, -73.45, 41.08)), .0006))
for f in west_t[:1]:
    nyc.append(dict(area('Harrison', shape(f['geometry']), .0006, 1e-6), b='Westchester'))

STREETS = ['Broadway', '1st Avenue', '2nd Avenue', '3rd Avenue', 'Lexington Avenue', 'Park Avenue', 'Park Avenue South', 'Madison Avenue', '5th Avenue', '6th Avenue', '7th Avenue', '8th Avenue',
           '9th Avenue', '10th Avenue', '11th Avenue', 'Amsterdam Avenue', 'Columbus Avenue', 'Central Park West', 'West End Avenue', 'Riverside Drive', 'York Avenue', 'East End Avenue', 'West Street', '12th Avenue',
           'FDR Drive', 'Henry Hudson Parkway', 'Bowery', 'Canal Street', 'East Houston Street', 'West Houston Street', 'Frederick Douglass Boulevard', 'Adam Clayton Powell Jr. Boulevard', 'Malcolm X Boulevard',
           'Hudson Street', 'Lafayette Street', 'Delancey Street', 'Chambers Street', 'Saint Nicholas Avenue'] + \
    ['%s %s Street' % (s, n) for s in ('East', 'West') for n in ('14th', '23rd', '34th', '42nd', '57th', '72nd', '79th', '86th', '96th', '110th', '116th', '125th', '145th')]
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'manhattan-map', 'cache', 'streets.json')
lines = {}
manhattan = unary_union([make_valid(shape(a['the_geom'])) for a in nta if a['boroname'] == 'Manhattan']).buffer(.001)
for w in json.load(open(src, encoding='utf8', errors='replace'))['elements']:
    t = w.get('tags', {})
    if t.get('name') in STREETS and len(w.get('geometry') or []) > 1 and t.get('highway') in ('primary', 'secondary', 'tertiary', 'trunk', 'motorway', 'residential'):
        ln = LineString([(p['lon'], p['lat']) for p in w['geometry']])
        if manhattan.contains(ln):
            lines.setdefault(t['name'], []).append(ln)
SHORT = lambda n: re.sub(r'^(East|West) (\d)', r'\2', re.sub(r' Street$', ' St', re.sub(r' Avenue\b', ' Av', n)))
streets = []
for n in STREETS:
    if n not in lines:
        print('no street', n)
        continue
    m = linemerge(unary_union(lines[n]).simplify(.0001))
    parts = [p for p in (m.geoms if hasattr(m, 'geoms') else [m]) if p.length > .0015]
    streets.append({'n': SHORT(n), 'd': [pack(p.simplify(.00015).coords) for p in parts]})

# ---------- New Jersey and Florida: every town, from the Census ----------
def tidy(n):
    return re.sub(r'\s+(city|town|village|borough|township|CDP)$', '', n)

nj_c = tiger('nj_counties.json', 'State_County', 11, "STATE='34'")
CORE = ('Monmouth County', 'Ocean County', 'Middlesex County')
fips = {f['properties']['COUNTY']: f['properties']['NAME'] for f in nj_c}
nj_t = []
for c, n in sorted(fips.items()):
    nj_t += tiger('nj_towns_%s.json' % c, 'Places_CouSub_ConCity_SubMCD', 7, "STATE='34' AND COUNTY='%s'" % c)
nj, seen = [], {}
for f in nj_t:
    n, core = tidy(f['properties']['NAME']), fips[f['properties']['COUNTY']] in CORE
    if not f['geometry'] or 'not defined' in n:
        continue
    it = area(n, shape(f['geometry']), .0006 if core else .003, 1e-6 if core else 8e-5)
    if it['d']:
        nj.append(it)
nj_back = [area('', unary_union([shape(f['geometry']) for f in nj_c]), .002, 1e-5)]
fl_b = (-80.45, 26.0, -79.95, 27.05)
fl_c = tiger('fl_counties.json', 'State_County', 11, "STATE='12' AND NAME IN ('Palm Beach County','Broward County','Martin County','Miami-Dade County','Hendry County')")
fl_t = tiger('fl_places.json', 'Places_CouSub_ConCity_SubMCD', 10, "STATE='12'", fl_b) + tiger('fl_cdps.json', 'Places_CouSub_ConCity_SubMCD', 11, "STATE='12'", fl_b)
fl = [it for it in (area(tidy(f['properties']['NAME']), shape(f['geometry']), .0006, 1e-6) for f in fl_t if f['geometry']) if it['d']]
fl_back = [area('', unary_union([shape(f['geometry']) for f in fl_c]).intersection(box(-81.2, 25.5, -79.8, 27.4)), .001, 1e-5)]

# home: the view a market opens on [west, south, east, north]; turn: how far New York is turned so the avenues run across the page
data = {
    'NYC': {'home': [-74.02, 40.70, -73.925, 40.835], 'turn': 61, 'back': ny_back + other, 'parks': green, 'streets': streets, 'areas': nyc},
    'NJ': {'home': [-74.32, 40.02, -73.93, 40.49], 'turn': 0, 'back': nj_back, 'parks': [], 'streets': [], 'areas': nj},
    'FL': {'home': [-80.30, 26.20, -79.99, 26.76], 'turn': 0, 'back': fl_back, 'parks': [], 'streets': [], 'areas': fl},
}
head = '''/* The outlines under the Track record's map. Made by scripts/destination-map/mkdealmap.py; do not edit by hand.
   New York: NYC Department of City Planning, 2020 neighborhood areas, some in shorter words. New Jersey and Florida: US Census Bureau.
   Manhattan's streets: OpenStreetMap contributors. Nothing about any deal is in here.
   A line is whole ten-thousandths of a degree: lng, lat of its first point, then the step to each next one. */
'''
body = json.dumps(data, separators=(',', ':'), ensure_ascii=True)
open(OUT, 'w', encoding='utf8', newline='\n').write(head + '(function (g, d) { if (typeof module === \'object\' && module.exports) module.exports = d; else g.GVC_DEAL_MAP_DATA = d; })(typeof window !== \'undefined\' ? window : globalThis, ' + body + ');\n')
print({k: (len(v['areas']), len(json.dumps(v, separators=(',', ':')))) for k, v in data.items()}, os.path.getsize(OUT))
