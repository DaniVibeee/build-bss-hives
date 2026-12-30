# Hive Combos

A Bee Swarm Simulator hive builder that understands hive combos and shows real bee
stats. Plan a hive on the 5-wide honeycomb wall, drop combos in from the library, edit
each bee, and read the resulting gather, convert and attack numbers.

Live site: <https://build-bss-hives.vercel.app>

Everything is static: no build step, no dependencies, no server code.

The deployable site lives in `site/`. The beequip menu is parked in `addOns/beequips/`
with its full code, data, icons and restore instructions.

## Layout

Four columns, left to right:

1. **Hive combos** - all 204 combos in the in-game index order (game order), three per row. Click a tile to open
   its boosts and Discovery Reward under that row (the rows below move down); drag the
   tile onto the hive, or press Place and tap a cell. Used combos are marked in the grid.
2. **Bees** - the palette. Rarity tabs, search, gifted toggle, level, drag or tap to
   place. Dragging with a bee selected paints several cells, and choosing a bee outlines
   its cells in the hive. Event bees are limited to one per hive unless Free place is on.
3. **Hive** - the 5x10 wall with a 25-50 slot control in the official bottom-up slot
   order, eraser, Gift all, Set all level,
   Clear, saved hives and the PNG export. Downloading opens a small dialog with two
   checkboxes: **Show bee counts** adds a "Bees in hive" card (every bee type, its face and
   how many are placed) and **Show active combos** adds an "Active combos" card (each combo
   with its effect and Discovery Reward). The two cards sit side by side next to the hive.
   The site address is always added to the image footer.
4. **Bee / Stats / Bonuses** - the details panel.

When the window is narrower than 1361px, the hive stays pinned on the right while Hive combos,
Bees and the Bee / Stats / Bonuses panel stack on top of each other in a left column (the page
scrolls, and each list keeps its own bounded scroll area). At 760px and below, everything falls
back to a single column with the hive on top.

## Export / import

The header's **Export / import** button opens a small dialog with two boxes. The top box
holds the hive code: one self-contained compact string (`h1.…`, bit-packed) with the hive
size, every placed bee's cell, level, gifted flag, mutation and alternative, plus the Free
place flag. Copy it and send it to a friend. Your friend pastes it into the bottom box
(Ctrl+V or the Paste button), then presses Import to load it; pasting never replaces the
hive by itself. Codes and old `#h=` share links are interchangeable: the import box accepts
either, including the older longer JSON codes.

## What the right panel does

- **Bee** - click any bee in the hive. Click the selected bee again, an empty cell, or the
  space around the hive to deselect it. The selected cell gets a dashed purple ring while
  its details are open. Edit its gifted flag and level (the level field has stepper arrows;
  press and hold one to keep stepping), add an alternative bee, and roll a mutation. Mutations use a five-wide choice
  grid; picking one reveals a slider with the roll
  range for that bee's level (disabled when the roll is fixed). The bee's level is drawn
  on its cell, coloured by the mutation (white when there is none). The panel shows that
  bee's gather split
  (white/red/blue), convert, attack, energy, speed and instant conversion, plus its
  gifted hive bonus. The trash button removes the bee, x deselects it.
- **Stats** - bees, gifted (and gifted types), average level, colour split, rarities,
  white/red/blue gather per second, convert per second, convert at hive per second and
  total attack.
- **Bonuses** - every gifted hive bonus, merged the way the game merges them (x1.1 and
  x1.2 of the same bonus become x1.3, not x1.32), with the bees that provide it. Also
  lists the bonuses of every detected combo.

## Hive slots

The editor supports every hive size from 25 to 50. The first 25 slots are the bottom five
rows. Each extra slot continues left to right in the next row: slot 26 is row 6 column 1,
slot 30 completes row 6, slot 31 starts row 7, and slot 50 is row 10 column 5. Lowering
the count hides the slots above it without deleting the bees in them; raising it brings
them back. Combo detection and placement only use the active slots.

## Combos

- A detected combo is outlined with a single inset line in its site-1 colour, lifted 15%
  toward white, with a thin black edge around it. The line runs through the inner corner
  points, uses clean corner intersections, and does not cross the shared walls between the
  combo's cells.
- A combo is detected the moment the hive contains its exact layout: the right bees in
  the right cells with the same gifted flags.
- Each combo can only count once per hive. Detection claims at most one instance of a
  combo, used combos are marked in the library, and placing a second copy still drops
  its bees but never creates a second outline.
- Event bees (Bear, Cobalt, Crimson, Digital, Festive, Gummy, Photon, Puppy, Tabby,
  Vicious, Windy) can only be placed once. If a combo contains an event bee that is
  already in the hive, the other bees are still placed, the event bee is skipped, and a
  popup explains which bee was left out. A second copy of an event bee is never placed.
- **Free place** (the header button next to Export / import) lifts both limits: event
  bees can be placed as many times as you want, and every copy of a combo is detected,
  outlined and counted. The mode travels in hive codes (`free: 1`), saved hives and
  share links, so a loaded hive keeps its duplicate bees.
- Each detected combo is outlined around its outside edge only, in the combo's colour,
  with a dark under-stroke and a soft halo.
- Placement always pins the combo to the cell you point at; it only shifts when the
  shape would otherwise leave the hive. It never hunts for an empty spot, so the preview
  cannot jump around. Hovering over cells that already hold bees marks them in amber and
  the label reads "replaces N bees".
- A cell belongs to one combo, but placing on top of another combo replaces those cells,
  which breaks the overlapped combo.
- Drag a single bee to move it; moving any bee out of a combo breaks the combo.
- Right-click a bee to remove it. Hold the right button and drag across the hive to erase
  every cell the pointer crosses, the same way the left button paints.
- Stamping a combo over existing bees replaces them, including bees from another combo.

## Stats model

The formulas follow the Bee Swarm Simulator Wiki:

- gifted bees get x1.5 gather, convert and attack (instant conversion is unaffected);
- each level adds 10% gather, 10% convert, 5% energy and 3% speed;
- a matching flower colour gives +50% gather (colourless bees get no bonus);
- flat mutations (`+2 Gather Amount`) are added to the base stat before multipliers;
- percentage mutations (`+10% Gather Amount`) multiply the final stat after every other
  modifier;
- mutation roll ranges come from the wiki: Convert Amount 10%-30% (or 20-80 flat),
  Attack 5%-20% (or 1-2), Gather Amount 10%-30% (or 2-10), Energy 10%-40%, Instant
  Conversion 8%-20%, Movespeed 2-6, Critical Chance 1%-3%, Ability Rate 1%-5%; the upper
  bound scales from its level-1 value to its level-25 value;
- gifted hive bonuses merge additively on their multiplier, and multiple copies of the
  same gifted bee add their bonus again (two gifted Precise bees give +6% Super-Crit
  Chance, two gifted Basic bees give x1.4 Pollen).
- alternative bees are displayed on the cell but do not count towards stats.

## Run locally

```bash
cd site
python -m http.server 8123
# http://127.0.0.1:8123
```

Opening `site/index.html` directly works too, except the PNG export (it needs
same-origin image loads).

## Files

```
site/                     the website (deploy this)
  index.html              app shell (4-panel layout)
  assets/styles.css       dark UI theme
  assets/data.js          46 bees, 204 combos, rarity/mutation colours
  assets/stats-data.js    bee stat lines and mutation rolls
  assets/stats.js         hive math (gather, convert, attack, bonuses)
  assets/hive.js          honeycomb geometry, combo detection, SVG parts
  assets/app.js           state, panels, drag and drop, stats, export/import
  assets/bees/*.png       46 bee faces
  assets/icons/mutations/ mutation icons
  assets/icons/rewards/   42 discovery reward icons
addOns/beequips/          parked beequip feature (code, data, 50 icons, README)
tools/verify.mjs          engine checks: combos, formulas, uniqueness
tools/suite.mjs           browser suite: placement tracking, rules, stats, export
tools/ranges.mjs          prints every mutation roll range by level
```

## Tests

Start the site locally, then:

- `node tools/verify.mjs` - engine checks: every combo has a placement in both hive
  sizes, a stamped combo round-trips through detection, a duplicated pattern yields one
  combo, and 200 random hives never produce overlapping or duplicate outlines.
- `node tools/suite.mjs` - headless Chrome suite against `http://127.0.0.1:8123`:
  layout, anchor tracking for all 204 combos (two targets each), pointer-delta
  stability, dense-hive replacement (no free-spot hunting), every cursor cell for five
  combos, the HTML5 drag path, duplicate and event-bee rules, free place (duplicate
  event bees, combo copies and its code payload), the mutation slider, the 25-50 slot
  layouts, connected outline loops for all 204 combos, PNG export (hive plus the active
  combos column) and share-link round-trip. Edit the `CHROME` constant if your
  Chrome is not at the default Windows path.

## Rule invariants

Placement rules are enforced in shared code, not in a single UI handler: clicks, paint drags,
and HTML5 drops all go through `placeBee`; combo stamping goes through `applyCombo`; and
`loadPayload` sanitizes invalid hive data (including duplicate event bees) before it enters
state. Free place is a single `state.freePlace` flag checked in those same write paths
(`placeBee`, `applyCombo`, `onDragOver`, `loadPayload`) and passed to `HiveCore.detect` as
its third argument. When you add a rule, check every write to `state.cells`, then add a
browser test for each path. The suite covers click, drop, combo, and share-link/code load enforcement.

## Credits

Combo layouts, boosts and colours come from
[hive-combos.netlify.app](https://hive-combos.netlify.app/). Local combo codes are renumbered
HC1-HC204 in in-game index order; the source site uses its own HC301-HC506 codes. Bee stat lines and mutation
rolls come from [bss-tools.com](https://bss-tools.com/tools/hive-builder), with beequip
data parked in `addOns/beequips/`.
Mutation ranges and the stat formulas follow the
[Bee Swarm Simulator Wiki Mutation page](https://bee-swarm-simulator.fandom.com/wiki/Mutation)
and [Stats page](https://bee-swarm-simulator.fandom.com/wiki/Stats). Bee picker icons are the
colored faces from [bss-tools.com](https://bss-tools.com/tools/hive-builder); the hive
cells use the local face masks tinted per bee. Bee faces and item icons are game assets
used locally. This is an independent fan project, not affiliated with Roblox Corporation
or Onett.
