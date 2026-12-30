/* Sanity checks for the hive engine. Run: node tools/verify.mjs */
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['site/assets/data.js', 'site/assets/stats-data.js', 'site/assets/hive.js', 'site/assets/stats.js']) {
  vm.runInContext(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx, { filename: f });
}

const D = ctx.BSS_DATA;
const H = ctx.HiveCore;
let fails = 0;
const fail = (msg) => { fails++; console.log('FAIL ' + msg); };

console.log(`loaded ${D.COMBOS.length} combos, ${D.BEE_NAMES.length} bees`);

const counts = { 25: 0, 50: 0 };
for (const slots of [25, 50]) {
  for (const combo of D.COMBOS) {
    const pls = H.placementsFor(combo, slots);
    if (!pls.length) fail(`${combo.id} ${combo.name}: no placement in a ${slots}-slot hive`);
    else counts[slots] += pls.length;
  }
}
console.log(`placements available: 25-slot=${counts[25]} 50-slot=${counts[50]}`);

for (const combo of D.COMBOS) {
  const pl = H.placementsFor(combo, 50)[0];
  if (!pl) continue;
  const entries = new Map();
  pl.cells.forEach((c, i) => {
    const s = combo.slots[i];
    entries.set(H.keyOf(c.col, c.up), { bee: s.bee, gifted: !!s.gifted, mutGroup: combo.mutation || null });
  });
  const found = H.detect(entries, 50);
  const mine = found.find((f) => f.combo.id === combo.id);
  if (!mine) fail(`${combo.id} ${combo.name}: stamped combo was not detected`);
  else if (mine.keys.slice().sort().join() !== pl.cells.map((c) => H.keyOf(c.col, c.up)).sort().join()) {
    fail(`${combo.id} ${combo.name}: detected at a different translation`);
  }
  if (found.length > 1) console.log(`note ${combo.id}: ${found.length} combos matched when stamped alone`);
}

// A combo may only be detected once, even if the pattern is stamped twice.
{
  const combo = D.COMBOS.find((c) => c.id === 'HC92');
  const entries = new Map();
  for (const [dc, du] of [[0, 0], [2, 0]]) {
    for (const s of combo.slots) {
      const col = s.c + dc;
      const up = (s.c % 2 === 0 ? s.r * 2 + 1 : s.r * 2) + du;
      entries.set(H.keyOf(col, up), { bee: s.bee, gifted: !!s.gifted });
    }
  }
  const found = H.detect(entries, 50).filter((f) => f.combo.id === 'HC92');
  if (found.length !== 1) fail(`duplicate combo detected ${found.length} times (expected 1)`);
  else console.log('duplicate pattern yields one combo instance');
}

// Free place (detect's third argument) reports every non-overlapping copy.
{
  const combo = D.COMBOS.find((c) => c.id === 'HC92');
  const pls = H.placementsFor(combo, 50);
  const first = pls[0];
  const firstKeys = new Set(first.cells.map((c) => H.keyOf(c.col, c.up)));
  // Use the opposite corner so the two copies are far apart and no other
  // equal-size combo can accidentally bridge the combined six cells.
  const second = pls[pls.length - 1];
  if (!second || !second.cells.every((c) => !firstKeys.has(H.keyOf(c.col, c.up)))) fail('free place: no second non-overlapping placement for HC92');
  else {
    const entries = new Map();
    for (const pl of [first, second]) {
      pl.cells.forEach((c, i) => {
        const s = combo.slots[i];
        entries.set(H.keyOf(c.col, c.up), { bee: s.bee, gifted: !!s.gifted, mutGroup: combo.mutation || null });
      });
    }
    const single = H.detect(entries, 50).filter((f) => f.combo.id === combo.id);
    const many = H.detect(entries, 50, true).filter((f) => f.combo.id === combo.id);
    if (single.length !== 1) fail(`free place off: ${single.length} copies of HC92 (expected 1)`);
    if (many.length !== 2) fail(`free place on: ${many.length} copies of HC92 (expected 2)`);
    else console.log('free place reports every combo copy');
  }
}

const every = D.BEE_NAMES;
for (let trial = 0; trial < 200; trial++) {
  const entries = new Map();
  const cells = H.visibleCells(50);
  for (const c of cells) {
    if (Math.random() < 0.55) {
      entries.set(H.keyOf(c.col, c.up), {
        bee: every[Math.floor(Math.random() * every.length)],
        gifted: Math.random() < 0.3
      });
    }
  }
  const found = H.detect(entries, 50);
  const seen = new Set();
  const ids = new Set();
  for (const f of found) {
    if (ids.has(f.combo.id)) fail(`combo ${f.combo.id} detected twice in trial ${trial}`);
    ids.add(f.combo.id);
    for (const k of f.keys) {
      if (seen.has(k)) fail(`overlap at ${k} between combos in trial ${trial}`);
      seen.add(k);
      const [col, up] = k.split(':').map(Number);
      if (!H.validCell(col, up, 50)) fail(`out of bounds ${k}`);
    }
    f.combo.slots.forEach((s, i) => {
      const c = f.cells[i];
      const e = entries.get(H.keyOf(c.col, c.up));
      if (!e || e.bee !== s.bee || (s.gifted && !e.gifted)) fail(`bad match ${f.combo.id} trial ${trial}`);
    });
  }
}
// Slot-count layouts: every 25..50 must have exactly N unique active cells,
// the first 25 must be the bottom five rows, and the next slot must stay locked.
{
  if (H.SLOT_ORDER.length !== 50) fail('slot order does not have 50 cells');
  const first25 = H.SLOT_ORDER.slice(0, 25);
  if (!first25.every((c) => c.row <= 5)) fail('first 25 slots are not the bottom five rows');
  const s26 = H.SLOT_ORDER[25];
  if (!s26 || s26.row !== 6 || s26.col !== 1) fail('slot 26 is not row 6 col 1');
  const s50 = H.SLOT_ORDER[49];
  if (!s50 || s50.row !== 10 || s50.col !== 5) fail('slot 50 is not row 10 col 5');

  for (let n = 25; n <= 50; n++) {
    const cells = H.visibleCells(n);
    if (cells.length !== n) fail(`slot ${n}: expected ${n} cells, got ${cells.length}`);
    const keys = new Set(cells.map((c) => H.keyOf(c.col, c.up)));
    if (keys.size !== n) fail(`slot ${n}: duplicate cells`);
    for (const c of cells) if (!H.validCell(c.col, c.up, n)) fail(`slot ${n}: ${H.keyOf(c.col, c.up)} not active`);
    const next = H.SLOT_ORDER[n];
    if (next && H.validCell(next.col, next.up, n)) fail(`slot ${n}: next slot is already active`);
    const places = H.placementsFor(D.COMBOS[0], n);
    if (!places.length) fail(`slot ${n}: no placement for the first combo`);
  }
  console.log('slot layouts 25-50 verified');
}

// Perimeter sides: every outer edge must be drawn; every shared edge must be skipped.
{
  const dirs = [
    { a: 30, dc: 1, du: 1 },
    { a: 90, dc: 0, du: 2 },
    { a: 150, dc: -1, du: 1 },
    { a: 210, dc: -1, du: -1 },
    { a: 270, dc: 0, du: -2 },
    { a: 330, dc: 1, du: -1 }
  ];
  const bad = [];
  for (const combo of D.COMBOS) {
    const cells = combo.slots.map((s) => {
      const up = H.upOf(s.c, s.r);
      return { col: s.c, up, x: H.xOf(s.c), y: H.yOf(up) };
    });
    const set = new Set(cells.map((c) => c.col + ',' + c.up));
    const mids = H.outlineEdges(cells, H.R, 0).map((e) => ({ x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2 }));
    for (const c of cells) {
      for (const d of dirs) {
        const shared = set.has((c.col + d.dc) + ',' + (c.up + d.du));
        const a = d.a * Math.PI / 180;
        const x = c.x + Math.cos(a) * H.AP;
        const y = c.y - Math.sin(a) * H.AP;
        const found = mids.some((m) => Math.abs(m.x - x) < 0.05 && Math.abs(m.y - y) < 0.05);
        if (shared === found) bad.push(`${combo.id} ${c.col}:${c.up}@${d.a} ${shared ? 'shared-but-drawn' : 'outer-but-missing'}`);
      }
    }
  }
  if (bad.length) fail(`perimeter sides: ${bad.slice(0, 6).join(', ')}`);
  else console.log('perimeter sides verified for all combos');
}

// Connected outline loops: every combo must produce one or more clean loops.
{
  const bad = [];
  const r = H.R;
  for (const combo of D.COMBOS) {
    const cells = combo.slots.map((s) => {
      const up = H.upOf(s.c, s.r);
      return { col: s.c, up, x: H.xOf(s.c), y: H.yOf(up) };
    });
    const edges = H.outlineEdges(cells, r, r * 0.2);
    const loops = H.outlineLoops(cells, r, r * 0.2);
    const points = loops.reduce((n, loop) => n + loop.length, 0);
    if (!loops.length) bad.push(`${combo.id}: no loops`);
    else if (points !== edges.length) bad.push(`${combo.id}: ${points} points for ${edges.length} edges`);
    if (loops.some((loop) => loop.length < 3)) bad.push(`${combo.id}: degenerate loop`);
    if (!H.outlinePathSVG(cells, combo.color, r).includes('<path')) bad.push(`${combo.id}: no path`);
  }
  if (bad.length) fail(`outline loops: ${bad.slice(0, 6).join(', ')}`);
  else console.log('connected outline loops verified for all combos');
}

// Wiki formula checks: 10% gather per level, +50% matching colour, flat before
// multipliers, percentage mutations last, gifted x1.5 only for gather/convert/attack.
{
  const HS = ctx.HiveStats;
  const mk = (bee, level, gifted, mutation) => ({
    bee, level, gifted: !!gifted,
    mutation: mutation ? { id: mutation[0], value: mutation[1] } : null,
    beequip: null, alt: null
  });
  const per = (e) => HS.perBee(e, HS.globals([]));
  const eq = (a, b, label) => {
    if (Math.abs(a - b) > 1e-6) fail(`${label}: got ${a}, expected ${b}`);
  };

  const basic1 = per(mk('Basic', 1));
  eq(basic1.gather.white, 10, 'Basic lvl1 white gather');
  eq(basic1.convert, 80, 'Basic lvl1 convert');
  eq(basic1.attack, 1, 'Basic lvl1 attack');
  eq(basic1.energy, 20, 'Basic lvl1 energy');
  eq(basic1.speed, 14, 'Basic lvl1 speed');

  const rad1 = per(mk('Rad', 1));
  eq(rad1.gather.white, 13, 'Rad lvl1 white gather');
  eq(rad1.gather.red, 20, 'Rad lvl1 red gather (+50% colour)');
  eq(rad1.gather.blue, 13, 'Rad lvl1 blue gather');

  const basic20g = per(mk('Basic', 20, true));
  eq(basic20g.gather.white, 44, 'Basic lvl20 gifted gather (10% per level)');
  eq(basic20g.convert, 348, 'Basic lvl20 gifted convert');
  eq(basic20g.attack, 1.5, 'Basic lvl20 gifted attack');
  eq(basic20g.energy, 39, 'Basic lvl20 energy');
  eq(basic20g.speed, 21.98, 'Basic lvl20 speed');

  eq(per(mk('Basic', 20, true, ['GatherMul', 1.3])).gather.white, 57, '%Gather applied after modifiers');
  eq(per(mk('Basic', 20, true, ['GatherAdd', 10])).gather.white, 87, '+Gather added before modifiers');
  eq(per(mk('Basic', 20, true, ['ConvRateMul', 1.3])).convert, 452, '%Convert applied after modifiers');
  eq(per(mk('Basic', 20, true, ['ConvRateAdd', 20])).convert, 435, '+Convert added before modifiers');
  eq(per(mk('Basic', 20, false, ['Movespeed', 6])).speed, 31.4, '+Movespeed before level multiplier');
  eq(per(mk('Basic', 20, false, ['Energy', 1.3])).energy, 50.7, '%Energy multiplier');
  eq(per(mk('Basic', 1, false, ['InstantConversion', 0.08])).instant, 0.08, '+Instant Conversion is flat');
  eq(per(mk('Basic', 1, true, ['InstantConversion', 0.08])).instant, 0.08, 'gifted does not boost instant conversion');
  eq(per(mk('Basic', 1, false, ['CriticalChance', 0.03])).critChance, 0.03, '+Critical Chance is flat');

  // Duplicate gifted bees stack their hive bonus; different perks still merge.
  const preciseOne = HS.bonuses([mk('Precise', 1, true)]);
  const scOne = preciseOne.find((b) => b.type === 'SuperCritChance');
  if (!scOne || Math.abs(scOne.value - 0.03) > 1e-9) fail(`one gifted Precise: expected 0.03 Super-Crit, got ${scOne ? scOne.value : 'nothing'}`);

  const preciseTwo = HS.bonuses([mk('Precise', 1, true), mk('Precise', 1, true)]);
  const scTwo = preciseTwo.find((b) => b.type === 'SuperCritChance');
  if (!scTwo || Math.abs(scTwo.value - 0.06) > 1e-9) fail(`two gifted Precise: expected 0.06 Super-Crit, got ${scTwo ? scTwo.value : 'nothing'}`);
  if (preciseTwo.length !== 1) fail(`duplicate perks should merge into one entry, got ${preciseTwo.length}`);

  const basicTwo = HS.bonuses([mk('Basic', 1, true), mk('Basic', 1, true)]);
  const pollenTwo = basicTwo.find((b) => b.type === 'PollenBonus' && !b.params);
  if (!pollenTwo || Math.abs(pollenTwo.value - 1.4) > 1e-9) fail(`two gifted Basic: expected x1.4 Pollen, got ${pollenTwo ? pollenTwo.value : 'nothing'}`);

  // Gifted matching: only star slots require gifted; optional slots accept either state.
  const stamp = (combo, pl, gifted) => {
    const m = new Map();
    pl.cells.forEach((c, i) => {
      const s = combo.slots[i];
      m.set(H.keyOf(c.col, c.up), { bee: s.bee, gifted: gifted, mutGroup: combo.mutation || null });
    });
    return m;
  };
  const optCombo = D.COMBOS.find((c) => c.id === 'HC1'); // all slots gifted:false
  const optPl = H.placementsFor(optCombo, 50)[0];
  const optNormal = H.detect(stamp(optCombo, optPl, false), 50).some((f) => f.combo.id === 'HC1');
  const optGifted = H.detect(stamp(optCombo, optPl, true), 50).some((f) => f.combo.id === 'HC1');
  if (!optNormal || !optGifted) fail(`optional slots must accept normal and gifted bees (normal=${optNormal}, gifted=${optGifted})`);

  const reqCombo = D.COMBOS.find((c) => c.id === 'HC40'); // all slots gifted:true
  const reqPl = H.placementsFor(reqCombo, 50)[0];
  const reqGifted = H.detect(stamp(reqCombo, reqPl, true), 50).some((f) => f.combo.id === 'HC40');
  const reqNormal = H.detect(stamp(reqCombo, reqPl, false), 50).some((f) => f.combo.id === 'HC40');
  if (!reqGifted || reqNormal) fail(`star slots must require gifted bees (gifted pass=${reqGifted}, normal detected=${reqNormal})`);

  console.log('gifted matching rules verified');
  console.log('wiki formula checks complete');
}

{
  const mutCombo = D.COMBOS.find((c) => c.mutation && c.slots.every((s) => !s.gifted));
  if (!mutCombo) {
    fail('no non-gifted mutation combo found for mutation tests');
  } else {
    const pl = H.placementsFor(mutCombo, 50)[0];
    const group = mutCombo.mutation;
    const wrongGroup = group === 'Attack' ? 'Energy' : 'Attack';
    const stampMut = (mutGroup) => {
      const m = new Map();
      pl.cells.forEach((c, i) => {
        const s = mutCombo.slots[i];
        m.set(H.keyOf(c.col, c.up), { bee: s.bee, gifted: !!s.gifted, mutGroup: mutGroup });
      });
      return m;
    };
    const detected = (map) => H.detect(map, 50).some((f) => f.combo.id === mutCombo.id);

    if (detected(stampMut(null))) fail(`${mutCombo.id}: mutation combo detected with no mutation`);
    if (detected(stampMut(wrongGroup))) fail(`${mutCombo.id}: mutation combo detected with wrong group`);
    if (!detected(stampMut(group))) fail(`${mutCombo.id}: mutation combo not detected with matching group`);
    else console.log(`mutation requirement matching verified (${mutCombo.id} ${group})`);
  }
}

// Every combo has a Discovery reward and its icon exists locally.
{
  const noReward = D.COMBOS.filter((c) => !c.reward || !c.reward.Type || !(c.reward.Amount > 0));
  if (noReward.length) fail(`combos missing a discovery reward: ${noReward.slice(0, 6).map((c) => c.id).join(', ')}`);
  const iconDir = new URL('../site/assets/icons/rewards/', import.meta.url);
  const missingIcons = new Set();
  for (const c of D.COMBOS) {
    if (!c.reward || !c.reward.Type) continue;
    if (!fs.existsSync(new URL(c.reward.Type + '.png', iconDir))) missingIcons.add(c.reward.Type);
  }
  if (missingIcons.size) fail(`missing reward icons: ${[...missingIcons].join(', ')}`);
  else console.log(`discovery rewards verified for ${D.COMBOS.length} combos`);
}

console.log(fails ? `\n${fails} failure(s)` : '\nall checks passed');
process.exit(fails ? 1 : 0);
