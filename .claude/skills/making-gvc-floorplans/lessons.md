# Floorplan lessons

What earlier runs learned that `SKILL.md`, `plan-format.md` and `sources.md` don't already say.
**Newest first, under a dated heading.** Read the whole file before every run. When a lesson comes up
a third time, move it into `SKILL.md` or `sources.md` and delete it here. Fixes that went into the
scripts are not lessons: they live in the code and its tests.

(Pruned 2026-10-30 and 2026-11-04: lessons already moved into the other files, fixed in the scripts, or
overruled by a later one were taken out. Since 11-03 the maker counts `lines` in a floor's size, so linework
past the walls no longer needs a `floor` area under it.)

## 2026-12-14: 200 E57 8K v4 (Jonathan's notes on v3)

- **FR came from the run's own prompt** though REF was the standard. A prompt's wording never overrides the
  standard labels; the validator now warns on FR, FRIDGE and REFRIGERATOR.
- **WINE FRIDGE ran over the whole foyer cabinet** though the photo (DSC03593-Edit.jpg) shows a 24 in column
  between the glass niche and the bar. Size and place appliances from the Photos folder; the validator now
  warns on WINE FRIDGE and WINE COOLER.
- **6 in dashed rods alone didn't read** in the walk-in closets. Each hanging wall gets a solid shelf line
  about 12 in off, with the dashed rod between it and the wall.

## 2026-12-02: 200 E57 8K (the first Cubicasa SVG; asked for by name, no Make Floorplan prompt)

- **The first reference was the old GVC converter's copy** (labels on `data-gvc="text-bg"` boxes). Cubicasa's own
  download (`svg-with-dim` / `svg-without-dim`) came later. It is the same drawing in the same 4000 x 3000 frame,
  but the converter had scaled the plan by 1.076 and redrawn the windows and sliding doors. Registered on the outer
  walls, they agree on everything that matters, so either works; ask for the original when the folder has only the
  copy. Cubicasa's own SVGs already draw door swings, and its window runs are one framed box with dividers. Read it
  in the browser, not as text: Playwright opens it at 4000 x 3000, and every shape's
  `getBoundingClientRect` and every path's `getPointAtLength` x `getScreenCTM` give one pixel space for walls,
  doors, fixtures and labels alike (the job's `Design/gen/render.js` and `dump.js`). Trace the walls from a render
  with the text and its white boxes hidden.
- **A converted door's path is closed and starts at its far jamb**; the hinge is the arc's centre (the bbox corner
  most arc points sit a radius from). Measure the wall at both jambs and keep the thinner: one side may run
  into a crossing wall.
- **Where two thin lines cross at a shallow angle** (two door arcs, an arc and a leaf, a shower's X) the tracer keeps
  a thick spot, which `C.clean` leaves as a small piece of its own: it printed as a black slash. Drop cleaned pieces
  under about 2,000 px2, and `--cut` a faucet or shower head drawn against a wall.
- **Plain `lines` draw under the fixtures**: a strip or a shower head inside a fixture's box vanishes. Draw the
  strip as its own small `counter`, or the whole fixture as `lines` (the shower: box, X, head).
- **On Windows, open the browser's JSON in Python with `encoding="utf-8"`**: the default codepage garbled the
  size marks and every size failed validation.
- **After `square_ends`, list every outline step of 2 px or less** and look for a lip at each window jamb. `band()` rounds
  a wall's centre, so a wall an odd number of px thick (666-701) puts its window half a pixel off, and squaring the
  ends leaves 1 px lips and jogs that the joints check misses. Centre windows exactly between the faces, and remove
  only the jogs (the job's `dejog` in `Design/gen/buildall.py`). A second `C.clean` also removes them, but it moved
  faces up to 5 px off the source.
- **No job row:** the reference was loose in the unit's folder. Copy it into `Floorplan/Design/` (leave the
  original), use the label the building's other units use (`200 E57 - 8K`), pass no facts, and skip the
  `floorplans` row.

## 2026-11-17: 806 Riverview Dr v6 (Matt: a text audit of every label, all-floors sheet too)

- **A fresh model reading every full-size tile finds what the maker's own checks miss.** An Opus pass over the four PNGs found 34 label
  problems: text over a sofa line or door swing, white backings cutting arcs, labels off-centre, and tiny text on the all-floors sheet.
- **A white backing is a last resort.** Where a label sat over linework, v3 backed it; the backing then hid door arcs and vanity corners.
  Prefer a clear spot beside the object; where the room is too narrow for the name (a powder room), set it beside the room.
- **The all-floors sheet's hand-set `allScale` multiplies the sheet's `textScale`** (0.5 x 0.45 is about 5 px, 1.6 pt in print). Keep
  `allScale` at 0.7 or more; use 0.6 only for a name in a closet-sized room.
- **Floor sheets never shrink text** (no scale field), so fix a crowded label there by moving it; the all-floors sheet may set it smaller.
- **`allAt` is copied from `at` for the hand-set names**, so moving a label on the floor sheet moves it on the all-floors sheet too; set `allAt` after.
- **Where a void's crossed lines end in a closet corner**, a small label in that closet still touches a line at the all-floors scale.
  Left as is; the way out would be a leader or a bigger closet, which is Matt's call.

## 2026-11-03: 806 Riverview Dr v5 (a fresh look at the branded sheets)

- Look at every BRANDED sheet, not only the unbranded ones and the overlays. v3 passed the overlay check, but its
  second-floor trellis ran up through the address in the header.
- When a room is too small for its name and size at the sheet's text size, back the label with white rather than
  squeeze it against a door swing or a counter.

## 2026-11-03: 806 Riverview Dr v3 (Matt: "100% accurate and LOOK good")
- **Review the overlay in tiles at full size** (about 1,400 x 1,000 px each, every one), not a shrunk whole sheet.
  The scaled-down views hid a roof bar drawn hollow and a 5 px step in an edge.
- **Then read the Unbranded PNG quarter by quarter for looks.** In v2 almost every miss was a label sitting on
  something: furniture, a door's swing, a void's X, or brick. The fixes:
  - Where the source itself sets the label over linework, back it (`"backing": true`). Small labels take it now
    too.
  - Otherwise, move it to the clear spot beside the linework.
  - A word too wide for a narrow room (PANTRY) goes upright (`rot` 90).
- **Change labels after a level's coordinates shift with a lookup by name and old place** (`fix()` in the 806 job's
  `gen/first_out.py`), not by editing the list where it was first written. A name used twice (BATH, UP,
  SHELVING) needs its old place to pick the right one.

## 2026-11-03: 806 Riverview Dr v2 (Matt: "first floor is missing a ton")
- **A house's plan includes its whole site's hardscape.** v1 drew only the house and left out the decks,
  the pool, the paths, the outdoor kitchen, the pergola and the fire-pit patio as "landscape". Matt wanted
  them all, and the roofs below on the upper floor too.
  - Leave out only planting: lawn, trees, hedges, shrubs and mulch beds.
  - Crop the floor's picture to the whole site, not the house.
  - On an upper floor, draw each roof below as a `roof` area, with the hips, ridges and caps the source
    draws. Draw a pergola seen from above as its girders and rafters (closed `lines`).
- **Surfaces:**
  - A wood deck is a plain `terrace`; brick is `brick-patio`; stone coping is `pavers`.
  - The house style has no water, so a pool's water is a `floor` with the `tile` swatch, outlined with an
    open line.
  - Cut the house out of each terrace (its walls plus its openings, unioned and closed:
    `first_out.house_outline` in the 806 job's `gen/`), so the terrace's edge runs under the outer walls.
- **Many small pieces (stepping stones, pavers):** lift them from the picture with a colour mask
  (low-saturation grey) and a `minimum_rotated_rectangle` per piece. Don't measure each one.
- **A curved mass that the clean-up squared off** (a curved fireplace wall with cubbies): fit its circle
  to the inner edge, then replace everything traced in that sector with the source's own black pixels
  (contours, `simplify(0.9)`), added after `C.clean`. Concentric site pieces (a round patio, its bench)
  then share the fitted centre.
- **Moving a level onto a new crop:** shift every coordinate, including `walls` entries (`a`/`b`). A
  sliding panel on a `walls` entry was left behind once.
- **A label over a patterned terrace:** make it a room with `"backing": true`. The joints check rings
  brick-pattern cells that meet a wall face; those are not gaps.

## 2026-11-03: 806 Riverview Dr (NJ architect PDF, three floors, a big page)

- **`trace-walls.py` drops any piece under 4% of the picture's width.** On a page this size (about 5,000 px)
  that is 200 px, so the short solid wall stubs between windows and the closet returns vanished. Trace with a
  copy whose small-piece rule keeps short solid stubs (the job's `gen/trace806.py`), on the black-only picture,
  which is already clean of text.
- **Windows drawn over a solid wall:** some of the architect's windows are a thin frame laid across (or on the
  face of) an unbroken black wall, so the trace has no gap there. Cut a box the window's length out of the
  solids, then draw the window across the cut.
- **`clean_solids.clean` steps a curved wall.** It squares near-level edges, so a traced arc comes back as
  facets and stairs. Put the arc back on its circle *after* the clean (fit a circle to the ring's points in the
  curve and resample it), both faces.
- **A room narrower than its name:** small labels can't turn, so put the name in the space at its door (LAUNDRY
  in the hall). Three floors in a row make a small all-floors sheet: set `allSheet.textScale` (0.45 here), then
  set the names fit-labels still lists by hand with `allScale` and `allLock`.

## 2026-10-28: 366 N 3rd v3, Matt's markups on v2 (pink = wrong or missing, red circle = joint, red tick = good)

- **Arcs outside a wall are doors, not casements.** The first floor's west wall had swing arcs outside
  it: two pairs of glazed French doors opening out. Look for the leaf hinges and where the arcs meet.
- **A long thin line beside a stair or wall may be the architect's dimension line.** One at the entry
  stair was drawn as a stair line. A dimension line runs on past the drawing and has ticks; leave it out.
- **Round columns over a wall split the trace.** The ground floor's stair wall had white breaks where
  the source draws column circles on it. `clean_solids.close` joins masses split by less than 60 px;
  run it on the traced walls before adding free-standing columns with round holes.
- **Draw a stair's foot:** its last tread and the closing edge line (both were missing).
- **A balcony's open side has a rail** (a double line), like the 2nd floor's, not a single line.
- **Sidelights in a thin wall join it:** fill the thin wall from each sidelight to the next wall's face.

## 2026-10-27: labels on the all-floors sheet (366 N 3rd)

Matt: "scale and move them, they should fit nicely". `fit-labels.js` does it; what to expect of it:
- **A label stays in its own room**, smaller, and never wanders into the next room.
- **Small labels (W, D, REF) never move,** only shrink. **Labels backed in white (ELEVATOR, SHOWERS)
  stay put** and only shrink clear of the walls.
- **Still look at it.** FOYER found clear space above the foyer stair, which is open to the hall and
  read wrong. It was set by hand inside the foyer, with `allLock`.

## 2026-10-27: 366 N 3rd St, windows and Matt's library sheet

- **A window beside a column:** the measured wall band takes in the column, which made the window too
  wide and laid it over the post. Give such windows the plain wall's own centre and thickness.
- **Reading Matt's returned library sheet:** compare it with a fresh `style-sheet.js` run, cell by cell.
  Take each named group's bounding box from the browser, render both sheets at 4x, rank the cells by
  how many pixels differ, then look at side-by-side crops and read sizes and weights in the browser.
  Also search for shapes he drew **outside** the named groups (the tub faucet and fridge handle sat
  loose on the layer). Illustrator rounds to one decimal place, so FINE 0.25 comes back as .2: a weight
  that changed for real is one rounding can't explain.
- **Still to ask Matt:** the 6-burner range keeps one small ring on its back right burner, as he drew
  it; the other rings were removed.

## 2026-10-27: 366 N 3rd St FIRST FLOOR v2 (revising one floor of a hand-edited job)

- **Revising one floor of a hand-edited job: run the maker in a scratch copy.** It moves every other
  version's files to the archive, so a v2 run in the job folder would have swept Matt's hand-edited v1
  2ND FLOOR out of Unbranded/. Copy the job's `Design/plan.json` to `tmp/<x>/Floorplan/Design/`, run
  there, and copy only that floor's `v<N> - <LEVEL>` files across. Archive the old `plan.json` first.
- **Always check the cleaned walls against the raw trace** (red lost, green added) before using them:
  `clean_solids.py` can drop slivers. Look at anything over a few hundred pixels.
- **Read grid crops by their printed labels, not by row offsets.** Several first readings were off by
  the crop's origin. Measure windows by scanning the wall centre for gaps instead (exact ends, and
  pane splits where the source shows mullions).
- **Setting a fixture flush (`clean_solids.run` to the wall face) needs a probe point beside the window**
  when a window opens behind the fixture (a tub or a bed under a window): read the wall face beside the
  window, and keep the fixture's own centre along the wall.
- **Label pass on both PNGs.** A label clear on the Unbranded sheet can touch a bed or a wall on the
  Branded one (smaller plan, same type size). Check both. A label never goes on the far side of a
  wall from its object (WET BAR first landed in bedroom 3).

## 2026-10-27: 366 N 3rd St, 2ND FLOOR (Matt's review and his hand edits)

- **Look for walls drawn as an outline, not solid.** A thin low wall ran from the west wall across the
  living room and turned down to the balcony wall. The tracer skips outlined walls: find every
  double-line wall in the source and draw it as `lines`.
- **Counters follow the source's outline.** Both ends of the kitchen run step (a deeper return at one
  end, a turn down the wall at the other): one box per run is wrong where the source steps.
- **A vanity counter runs the full wall** when the source's counter-front line runs from wall to wall
  with the sinks in it.
- **Measure fixtures at their real size** (a toilet is about 90 x 142 px at 54 px/ft). Sinks and the
  shower must match the source's drawing: a shower drawn as a glass box with an inner tray and an X is
  `glass` walls plus `lines`, not the plain crossed-box fixture.
- **One range is one range.** A 48" range is a single `range` the width of its space, not two 30"
  ranges. The library has 4 or 6 burners only; use 6 and say so.
- **Furniture the architect draws** comes in from the library (bed, nightstands, armchairs, sectional,
  coffee table, dining table, sofa, `chair` for stools) at the source's placement and size. Armchairs
  in pairs are angled to match (rot 45 / 315).
- **Labels we do not use:** OVEN'S. Leave the box, drop the label.
- **Read each thing as the source draws it, not as the nearest library item.** The living-room
  sectional is a U with a round-ended arm and a thin outer back line, drawn as `lines`; the library
  `sectional` is only an L. Use a library symbol only when its shape is the source's.
- **Count every cell of a cabinet run.** The oven bank was one box in the plan but two cells (oven,
  then a plain cabinet) down to the fridge.
- **One door per opening:** the pantry showed two swings in the source but is one door.
- **Do not invent arrows.** The stair's walking line ends at the break mark with no arrowhead; the
  direction is the UP label and the line's path.
- **Stairs are not a pile of treads.** Read the whole stair: the walking line (it climbs, then turns),
  the flights and their rails (double lines with end caps), each flight's own tread positions (not
  evenly spaced), the break line with its jog and `>` mark, and every dashed line above the cut. Give
  stairs their own zoomed pass at 3x, in two crops, and check them on the overlay before moving on.

## 2026-10-27: 366 N 3rd St (NJ architect PDF, three floors)

- **The plans in these PDFs are pictures** (only dimension lines are vector). Render each plan at 216 dpi (54 px to the foot at 1/4" = 1'-0") and give every level `unitsPerFoot: 54`.
- **`trace-walls.py` drops big parts of a plan when thin grid lines or dimension ticks join the wall masses** (its small-bump trim then removes real walls). Fix: make a copy of the render keeping only dark runs at least 9 px thick (`skimage.morphology.opening`), then trace that copy. Light-grey partitions (value about 196) need `--dark 222`; shadows are about 242.
- Columns drawn as a square with a round post are dropped by the tracer; add them as a square plus a round hole.
- Casement windows are drawn as a thin V or triangle outside the wall; French doors as arc-and-leaf pairs. Do not mix them up.

## 2026-10-26: real-plan test, round 1 (six of Matt's jobs)

- **What Matt adds that the source lacks** (fixtures in a Cubicasa plan, renamed rooms, a second level,
  CL labels, sizes) comes from sales agents' requests (Matt, 10-26). Never learn it as house style, and
  never add it unless the prompt asks.

## 2026-10-26: Matt's style sheet, round 3

- The compass "N" was live Avenir LT Pro Black text. Avenir isn't on file, so it was outlined in
  Nunito Sans Black. If Matt wants Avenir, he outlines the N in Illustrator (Type > Create Outlines).

## 2026-10-26: pilot on the sample plan (555 W59 PHC, `tools/showsheet/sample/floorplan.jpg`)

The worked result is `scripts/floorplan/fixtures/555-w59-phc.json`.

- **"FIRST FLOOR" with a stair going UP but only one floor supplied:** draw that floor and say in
  `missing` that the upper floor wasn't given. (The pilot used `name: null`; since 10-27 a floor the
  source names keeps its name, `plan-format.md`.) Never draw a floor you weren't given.
- **Small labels next to walls** (a CL beside a closet door) were placed on top of the wall on the
  first pass. Always check the PNG for labels touching linework, and nudge them into the space.

## 2026-10-26: audit of the last ten NYC plans

- 333 E43 and 310 W99 contain a pasted picture rather than a drawing. Treat files like these as
  picture sources.
