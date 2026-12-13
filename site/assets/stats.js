/* Hive math, following the Bee Swarm Simulator Wiki formulas:
   - gather grows 10% per level, convert 10%, energy 5%, speed 3%;
   - a matching flower colour gives +50% gather, not +100%;
   - gifted gives x1.5 gather, convert and attack (not instant conversion);
   - flat mutations (+X) are added to the base stat before multipliers;
   - percentage mutations (%X) multiply the final stat after every modifier. */
(function () {
  var D = window.BSS_DATA;
  var S = window.BSS_STATS_DATA;

  var LEVEL = { gather: 0.10, convert: 0.10, energy: 0.05, speed: 0.03 };
  var GIFT = 1.5;

  function r(v) { return Math.floor(v + 0.5); }

  function statFor(m, stat) {
    if (!m) return null;
    var found = null;
    for (var i = 0; i < S.MUTATIONS.length; i++) {
      if (S.MUTATIONS[i].id === m.id) { found = S.MUTATIONS[i]; break; }
    }
    return (found && found.stat === stat) ? found : null;
  }

  function mut(entry, stat, base) {
    var m = statFor(entry.mutation, stat);
    if (!m) return base;
    return m.op === 'Add' ? base + entry.mutation.value : base * entry.mutation.value;
  }

  function beeOf(name) { return S.BEE_STATS[name]; }

  function mutationRange(m, level) {
    var n = (Math.max(1, Math.min(25, level || 1)) - 1) / 24;
    function lerp(pair) { return pair[0] + (pair[1] - pair[0]) * n; }
    function snap(v) { return Number((Math.round(v / m.step) * m.step).toFixed(2)); }
    return { min: snap(lerp(m.min)), max: snap(lerp(m.max)), step: m.step };
  }

  function gather(entry, b) {
    var add = mut(entry, 'GatherAmountAdd', 0);
    var pct = mut(entry, 'GatherAmountMul', 1);
    var levelMul = 1 + (entry.level - 1) * LEVEL.gather;
    var giftMul = entry.gifted ? GIFT : 1;

    function value(matchesColor) {
      return r((b.gather + add) * (matchesColor ? 1.5 : 1) * levelMul * giftMul * pct);
    }

    return {
      white: value(false),
      red: value(b.color === 'Red'),
      blue: value(b.color === 'Blue')
    };
  }

  function convert(entry, b, g, atHive) {
    var has = !!entry.mutation;
    var a = has ? mut(entry, 'BaseConversionRate', b.convert) : b.convert;
    if (entry.gifted) a *= GIFT;
    a *= g.convertRate;
    if (atHive) a *= g.atHive;
    if (has) a = mut(entry, 'ConversionRateMultiplier', a);
    return r(a + a * ((entry.level - 1) * LEVEL.convert));
  }

  function attack(entry, b, g) {
    if (b.attack === 0) return 0;
    var v = mut(entry, 'AttackPowerAdd', b.attack) + g.attackAdd;
    if (entry.gifted) v *= GIFT;
    return mut(entry, 'AttackPowerMul', v) * b.attackMul * g.attackMul;
  }

  /* Merged gifted hive bonuses: one entry per perk kind, with the bees that give
     it. Duplicates of the same gifted bee stack; similar bonuses from different
     gifted bees merge additively on the multiplier. */
  function bonuses(entries) {
    var seen = {};
    entries.forEach(function (e) {
      if (e.gifted) seen[e.bee] = (seen[e.bee] || 0) + 1;
    });
    var names = Object.keys(seen).sort();
    var out = [];

    names.forEach(function (name) {
      var b = beeOf(name);
      if (!b) return;
      for (var copies = 0; copies < seen[name]; copies++) {
        b.perks.forEach(function (p) {
          var key = p.type + p.op + JSON.stringify(p.params || {});
          var found = null;
          for (var i = 0; i < out.length; i++) if (out[i].key === key) { found = out[i]; break; }

          if (found) {
            found.value += p.op === 'Mul' ? p.value - 1 : p.value;
            found.from.push(name);
            return;
          }

          var desc = String(b.giftedDesc).split(',')[0];
          out.push({
            key: key,
            type: p.type,
            op: p.op,
            value: p.value,
            params: p.params || null,
            label: desc.replace(/^[-+x]?[\d.]+%?\s*/, ''),
            percent: desc.indexOf('%') >= 0,
            negative: desc.charAt(0) === '-',
            from: [name]
          });
        });
      }
    });

    return out;
  }

  function globals(list) {
    function get(type, dflt) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].type === type && !list[i].params) return list[i].value;
      }
      return dflt;
    }
    return {
      attackAdd: get('BeeAttack', 0),
      attackMul: get('BeeAttackMultiplier', 0) + 1,
      convertRate: get('BaseProductionRate', 1),
      atHive: get('ConversionAtHive', 1),
      speedMul: get('BeeMovespeedMultiplier', 0) + 1
    };
  }

  function perBee(entry, g) {
    var b = beeOf(entry.bee);
    if (!b) return null;
    var ga = gather(entry, b);
    var cv = convert(entry, b, g, false);
    var ch = convert(entry, b, g, true);

    return {
      bee: entry.bee,
      color: b.color,
      gather: ga,
      gatherPerSec: {
        white: ga.white / b.gatherTime,
        red: ga.red / b.gatherTime,
        blue: ga.blue / b.gatherTime
      },
      convert: cv,
      convertPerSec: cv / b.convertTime,
      convertAtHive: ch,
      convertAtHivePerSec: ch / b.convertTime,
      attack: attack(entry, b, g),
      energy: b.energy >= 1e9 ? Infinity : mut(entry, 'MaxEnergy', b.energy) * (1 + (entry.level - 1) * LEVEL.energy),
      speed: mut(entry, 'Movespeed', b.speed) * (1 + (entry.level - 1) * LEVEL.speed) * g.speedMul,
      instant: mut(entry, 'InstantConversion', b.instant),
      critChance: mut(entry, 'CriticalChance', b.critChance)
    };
  }

  function hive(entries) {
    var list = entries.filter(Boolean);
    var bonusesList = bonuses(list);
    var g = globals(bonusesList);

    var totals = { white: 0, red: 0, blue: 0, convert: 0, convertAtHive: 0, attack: 0 };
    var colors = { Red: 0, Blue: 0, None: 0 };
    var rarities = {};
    var giftedTypes = {};
    var levelSum = 0;

    list.forEach(function (e) {
      var b = beeOf(e.bee);
      if (!b) return;
      var s = perBee(e, g);
      totals.white += s.gatherPerSec.white;
      totals.red += s.gatherPerSec.red;
      totals.blue += s.gatherPerSec.blue;
      totals.convert += s.convertPerSec;
      totals.convertAtHive += s.convertAtHivePerSec;
      totals.attack += s.attack;

      colors[b.color] = (colors[b.color] || 0) + 1;
      var info = D.BEES[e.bee] || {};
      rarities[info.rarity] = (rarities[info.rarity] || 0) + 1;
      levelSum += e.level;
      if (e.gifted) giftedTypes[e.bee] = true;
    });

    return {
      count: list.length,
      gifted: list.filter(function (e) { return e.gifted; }).length,
      giftedTypes: Object.keys(giftedTypes).length,
      averageLevel: list.length ? levelSum / list.length : 0,
      colors: colors,
      rarities: rarities,
      totals: totals,
      bonuses: bonusesList,
      globals: g
    };
  }

  function format(v) {
    if (!isFinite(v)) return 'Unlimited';
    return String(Math.round(v * 10) / 10);
  }

  function bonusValue(b) {
    if (b.op === 'Mul') return 'x' + (Math.round(b.value * 100) / 100);
    var sign = b.negative ? '-' : '+';
    return b.percent ? sign + Math.round(b.value * 100) + '%' : sign + b.value;
  }

  window.HiveStats = {
    mutationRange: mutationRange,
    bonuses: bonuses,
    globals: globals,
    perBee: perBee,
    hive: hive,
    format: format,
    bonusValue: bonusValue
  };
})();
