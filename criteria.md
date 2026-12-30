# Criteria — New Hive Combos & Discovery Rewards

Last updated: 2026-12-21

> Note (2026-12-30): local combo IDs are now renumbered `HC1`–`HC204` in in-game index (game) order.
> Older entries below still use the upstream source's original `HC301`–`HC506` codes.

Source of truth: https://hive-combos.netlify.app (redirects to https://hive-combos.mixante.workers.dev/)

Current data: 125 combos (HC301–HC427).
Source data: 200 combos (HC301–HC502) — **75 new combos** (HC428–HC502) and a **reward** on every combo.

## Working rules
- Ask questions instead of guessing.
- Work in groups; after each meaningful group, stop and ask for approval before continuing.
- Tick tasks off as they are finished.

## Answers (2026-12-18)
1. Sync ALL existing combos to the source (effects, mutations, slots, HC309 rename).
2. Discovery rewards: **all combos** (updated by user: "Add the rewards for each combo").
3. Rewards appear in: **combo detail panel + exported PNG Active combos card**.
4. Reward icons: **download locally** into `site/assets/icons/rewards/`.
5. Outline icons: existing auto-generated outline previews (`HiveCore.previewSVG`) — no separate files.

## Group 1 — Data & assets ✅
- [x] Add the 75 new combos (HC428–HC502) to `site/assets/data.js` (quote marks stripped; id, level, mutation, color, slots, effect kept).
- [x] Sync all existing combos (HC301–HC427) to source data (name/effect/color/level/mutation/slots).
- [x] Add Discovery rewards (`reward: { Type, Amount, Category }`) to every combo (200/200).
- [x] Download all 42 reward icons locally into `site/assets/icons/rewards/` (42/42, 930 KB).
- [x] Derived fields (`bees`, `size`) set for the new combos (data.js auto-derives).
- [x] Every new combo has a valid placement in both 25- and 50-slot hives (75/75 fit both; `verify.mjs` passing for 200 combos incl. outline loops).

## Group 2 — App UI ✅
- [x] Show the Discovery reward in the combo detail panel (icon + `Discovery Reward: Type xN`).
- [x] Tile tooltip: not included (answer was detail + export only).
- [x] Confirmed new combos appear in the library with outline previews, can be armed/dragged/placed, and are detected + counted.
- [x] Update README (200 combos, rewards, reward icons).
- [x] Update hardcoded `125` references in `tools/suite.mjs` and README → 200.

## Group 3 — Export image ✅
- [x] New combos appear in the Active combos card.
- [x] Discovery reward line (icon + text) in the Active combos card; export waits for reward icons to load.
- [x] Existing export layout intact: two side-by-side cards, bee faces + counts, permanent site URL pill.

## Group 4 — Stability ✅
- [x] `node tools/verify.mjs` passes for all 200 combos + rewards/icon checks.
- [x] `node tools/suite.mjs` passes — 129/129 (includes reward checks).
- [x] Visual checks: combo detail reward, exported image reward line, cards layout.

## Group 5 — Release ✅
- [x] Commit and push to GitHub (`DaniVibeee/build-bss-hives`) so Netlify auto-deploys.
- [x] Verify the live site serves the new build and the new combos are present (live: app.js v20261213-24, data.js v20261213-7).

## Round 2 — HC503–HC504 added to source (2026-12-19)
- [x] Re-synced all combos from source: 202 total — 2 new (HC503 Lobflation, HC504 Cool Catchers) + 13 existing effect-text updates.
- [x] Rewards added for the 2 new combos (WhiteBalloon x1, JellyBeans x3); local icons already present.
- [x] Outline previews, placement, detail reward, and export-card reward work automatically from the data.
- [x] Counts updated 200 → 202 (README, suite); `data.js` cache-busted to `v=20261213-8`.
- [x] `verify.mjs` passes (202 combos + rewards/icons) and suite passes 129/129.
- [x] Commit, push, and verify live deploy (commit `4f54038`; live: `data.js?v=20261213-8` with HC503–HC504).

## Round 3 — Gifted/mutation logic correction (2026-12-21)
- [x] Re-downloaded source: now 204 combos (HC505/HC506 new — not imported; awaiting user confirmation).
- [x] Confirmed source detection rule: only star slots (`gifted:true`) require gifted; ordinary slots accept gifted or normal bees (`(s.gifted && !placed.gifted)` is the only gifted failure).
- [x] Fixed `hive.js` combo detection: removed exact gifted match; optional slots no longer reject gifted bees.
- [x] Added `verify.mjs` cases: HC301 optional slots pass normal + all-gifted; HC311 star slots require gifted.
- [x] `verify.mjs` + browser suite pass (129/129).
- [x] Mutation handling: 53 combos carry a required mutation group. Resolved in Round 5 — strict group enforcement in detection plus auto-assign of the lowest required roll when a combo is placed (see Round 5).
- [x] Gifted fix committed and pushed with the Round 4 release (`5e8251a`).

## Round 4 — HC505/HC506 + gifted matching fix (2026-12-21)
- [x] Re-synced from latest source: 204 combos — added HC505 "Dazzling Drain" (Glitter x1) and HC506 "Fleeting Marks" (Whirligig x20); 10 existing effect updates synced; no new reward icons.
- [x] Counts updated 202 → 204 (README, suite); `data.js` cache-busted to `v=20261213-9`.
- [x] Gifted detection corrected: only star slots require gifted; optional slots accept gifted or normal bees (source rule `(s.gifted && !placed.gifted)`).
- [x] `verify.mjs` fuzz validator updated to the same rule; gifted rule tests added; verify stable over repeated random runs.
- [x] `verify.mjs` + suite pass (129/129).
- [x] Committed and pushed (`5e8251a`); Netlify auto-deploy verified live (`data.js?v=20261213-9`, HC505/HC506 present).

## Round 5 — Mutation enforcement + auto-assign (2026-12-21)
- [x] Source rule confirmed from latest download (`mixante3.html`, HC505/HC506): the detector hard-requires the combo mutation group on every slot — `(combo.mutation && placed.mutation !== combo.mutation)`; the source paints groups with a Mutate tool + 8-group dropdown.
- [x] Decision (user): strict enforcement — a mutation combo only counts when all its bees carry the required group; placing such a combo auto-gives every newly placed bee that mutation at its lowest roll. Flat-vs-percentage groups use the Percentage/Mul id (Convert Rate `ConvRateMul` 1.1, Attack `AttackMul` 1.05, Gather Amount `GatherMul` 1.1); single-roll groups use their only id (Energy 1.1, Instant Conversion 0.08, Movespeed 2, Critical Chance 0.01, Ability Rate 1.01).
- [x] `hive.js` detect: mutation group check added alongside bee/gifted matching (`combo.mutation && entry.mutGroup !== combo.mutation` fails the slot).
- [x] `app.js`: `refresh()` builds detect entries with `mutGroup` derived from the real mutation id via `SD.MUTATIONS` group (map renamed `detectEntries`); `applyCombo` auto-assigns the minimum required mutation via new `defaultMutationForGroup(group, level)`.
- [x] Scope: auto-assign fires on combo placement (library drag / Place button). Hand-painted single bees are not auto-mutated — add mutations in the bee editor; strict detection still applies. Old saves/codes keep their data, but mutation combos with unmutated bees won't detect until those bees are re-placed via the combo or manually mutated (no save migration).
- [x] `verify.mjs`: positive stamps carry `mutGroup`; added a mutation enforcement block (HC368 Convert Rate — no mutation blocks, wrong group blocks, matching group passes). `node tools/verify.mjs` all checks pass.
- [x] Browser suite: `node tools/suite.mjs` → 129/129 passed (static server on 8124).
- [x] Release: bumped `app.js` (`20261213-25`) and `hive.js` (`20261213-9`) cache versions in `index.html`; live link added to the GitHub description and README; committed and pushed to `main`.

## Open questions (answered — see Answers above)
1. **Sync existing combos?** → Yes, sync all to source.
2. **Rewards on which combos?** → New 75 only.
3. **Where to show Discovery rewards?** → Detail panel + export Active combos card.
4. **Reward icons:** → Download local files (42 icons).
5. **Outline icons:** → Auto-generated previews (confirmed).
