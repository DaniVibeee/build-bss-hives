# Beequips (parked add-on)

The beequip menu was removed from the site on request. Everything needed to bring it
back is in this folder. The code is the same feature the site had: a searchable icon grid
in the Bee tab, a small beequip badge on the hive cell (SVG and PNG export), and the
share/save packing. Beequips do not affect stats.

## Files

```
beequips.js        drop-in module, exposes window.BSSBeequips
beequips.css       styles for the search grid
beequips-data.js   50 beequips: id, name, rarity, limit, requires, icon
icons/             the 50 icon files (webp)
```

The icon name in the data (for example `Bandage` or `BeekeepersMedal`) is the file name
inside `icons/`.

## Restoring it

1. Copy the assets into the site:
   - `icons/` -> `site/assets/icons/beequips/`
   - `beequips-data.js`, `beequips.js`, `beequips.css` -> `site/assets/`

2. Load them in `site/index.html`, after `stats.js` and before `app.js`:

   ```html
   <link rel="stylesheet" href="assets/beequips.css">
   ...
   <script src="assets/beequips-data.js"></script>
   <script src="assets/beequips.js"></script>
   <script src="assets/app.js"></script>
   ```

3. Wire it into `site/assets/app.js`:

   - `newEntry()`: add `beequip: null,` to the returned object.
   - `renderBeeTab()`: insert `BSSBeequips.sectionHTML(entry)` right after the `slider`
     entry in the innerHTML concatenation (after the mutation slider, before "Bee stats").
   - `preloadFaces()`: call `BSSBeequips.preload();` so the canvas export can draw icons.
   - `bind()`: call `BSSBeequips.bind(els.beeBody, selectedEntry, refresh);` once.
   - `renderHive()`: after `out += badgesSVG(...)`, add
     `out += BSSBeequips.badgeSVG(H, c.x, c.y, entry);`
   - `drawBadges()` (canvas export): add
     `BSSBeequips.drawBadge(ctx, cx, cy, r, entry);`
   - `packBee()`: append `e.beequip || null` as the last array item.
   - `unpackBee()`: add `beequip: row[5] ? String(row[5]) : null,`
   - `serialize()`: the share row already keeps a slot for it. Replace the `null` at
     index 7 with `v.beequip || null`.
   - `loadPayload()`: add `beequip: row[7] ? String(row[7]) : null,`

4. Reload. The Bee tab should show the Beequip section under Mutation, and equipped
   beequips should draw a badge on the bottom-left of the cell.

## Share format

A cell is stored as:

```
[col, up, bee, gifted, level, mutationId, mutationValue, beequip, altBeeArray]
altBeeArray = [bee, gifted, level, mutationId, mutationValue, beequip]
```

Index 7 is already reserved (currently written as `null`), so old links with beequips
can be restored without changing the format.

## Notes

- Beequips are checks against their level/type/rarity requirements in the old UI; they
  were never added to stat totals because their rolled stats vary per copy.
- The mutation icon grid and level badges are separate from this add-on and stay in the
  site.
