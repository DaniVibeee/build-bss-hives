/* Prints every mutation roll range at levels 1, 10, 20 and 25. */
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['assets/data.js', 'assets/stats-data.js', 'assets/stats.js']) {
  vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
}
const S = ctx.BSS_STATS_DATA;
const HS = ctx.HiveStats;

function fmt(m, v) {
  if (m.op === 'Mul') return '+' + Math.round((v - 1) * 100) + '%';
  if (m.step < 0.1) return '+' + Math.round(v * 100) + '%';
  return '+' + v;
}

for (const m of S.MUTATIONS) {
  const parts = [1, 10, 20, 25].map((lvl) => {
    const r = HS.mutationRange(m, lvl);
    return `L${lvl}: ${fmt(m, r.min)}..${fmt(m, r.max)}`;
  });
  console.log((m.name + ' / ' + m.op).padEnd(34), parts.join('  |  '));
}
