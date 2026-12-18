# Criteria — New Hive Combos & Discovery Rewards

Last updated: 2026-12-18
Source of truth: https://hive-combos.netlify.app (redirects to https://hive-combos.mixante.workers.dev/)

Current data: 125 combos (HC301–HC427).
Source data: 200 combos (HC301–HC502) — **75 new combos** (HC428–HC502) and a **reward** on every combo.

## Working rules
- Ask questions instead of guessing.
- Work in groups; after each meaningful group, stop and ask for approval before continuing.
- Tick tasks off as they are finished.

## Answers (2026-12-18)
1. Sync ALL existing combos to the source (effects, mutations, slots, HC309 rename).
2. Discovery rewards: **new 75 combos only** (HC428–HC502).
3. Rewards appear in: **combo detail panel + exported PNG Active combos card**.
4. Reward icons: **download locally** into `site/assets/icons/rewards/`.
5. Outline icons: existing auto-generated outline previews (`HiveCore.previewSVG`) — no separate files.

## Group 1 — Data & assets ✅
- [x] Add the 75 new combos (HC428–HC502) to `site/assets/data.js` (quote marks stripped; id, level, mutation, color, slots, effect kept).
- [x] Sync all existing combos (HC301–HC427) to source data (name/effect/color/level/mutation/slots); no reward field on them.
- [x] Add Discovery rewards (`reward: { Type, Amount, Category }`) to the new 75 combos only (75/75).
- [x] Download all 42 reward icons locally into `site/assets/icons/rewards/` (42/42, 930 KB).
- [x] Derived fields (`bees`, `size`) set for the new combos (data.js auto-derives).
- [x] Every new combo has a valid placement in both 25- and 50-slot hives (75/75 fit both; `verify.mjs` passing for 200 combos incl. outline loops).

## Group 2 — App UI
- [ ] Show the Discovery reward in the combo detail panel (icon + name + `xN`, same wording as source: `Discovery Reward: ...`).
- [ ] Decide whether the reward also shows in the tile tooltip / library list (pending answer).
- [ ] Confirm new combos appear in the Hive combos library, render their outline preview, can be armed / dragged / placed on the hive, and are detected + counted.
- [ ] Update README (combo count 125 → 200, rewards docs).
- [ ] Update hardcoded `125` references in `tools/suite.mjs` (layout check, `navigate()` ready check, README/tests wording).

## Group 3 — Export image
- [ ] New combos appear in the Active combos card (comes from the same combo data).
- [ ] Include the Discovery reward in the export image (pending answer where/how).
- [ ] Keep existing export layout intact: two side-by-side cards, bee faces + counts, permanent site URL pill.

## Group 4 — Stability
- [ ] `node tools/verify.mjs` passes for all 200 combos (placements in 25 and 50 slots, round-trip detect, duplicate rules, non-overlap).
- [ ] `node tools/suite.mjs` passes (update counts where needed).
- [ ] Visual checks: combo tiles, placing new combos, reward display, exported image.

## Group 5 — Release
- [ ] Commit and push to GitHub (`DaniVibeee/build-bss-hives`) so Netlify auto-deploys.
- [ ] Verify the live site serves the new build and the new combos are present.

## Open questions (answered — see Answers above)
1. **Sync existing combos?** → Yes, sync all to source.
2. **Rewards on which combos?** → New 75 only.
3. **Where to show Discovery rewards?** → Detail panel + export Active combos card.
4. **Reward icons:** → Download local files (42 icons).
5. **Outline icons:** → Auto-generated previews (confirmed).
