import fs from 'node:fs';
import vm from 'node:vm';

const SCRATCH = 'C:/Users/Gamer/AppData/Local/Temp/commandcode/E--build-bss-hives/fc88f051-56ff-4f1e-b7db-f97f7f41d0ea/scratchpad';
const html = fs.readFileSync(SCRATCH + '/mixante3.html', 'utf8');

// dump inline app script for grepping
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
const appJs = scripts.sort((a, b) => b.length - a.length)[0] || '';
fs.writeFileSync(SCRATCH + '/source-app.js', appJs);

function extractJsonConst(src, name) {
  const start = src.indexOf('const ' + name + ' = ');
  let i = src.indexOf('=', start) + 1;
  while (src[i] === ' ') i++;
  const open = src[i], close = open === '[' ? ']' : '}';
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === open) depth++; else if (ch === close) { depth--; if (depth === 0) { end = j; break; } }
  }
  return JSON.parse(src.slice(i, end + 1));
}

const combos = extractJsonConst(html, 'COMBOS');
const report = [];
const log = (...a) => report.push(a.join(' '));

log('source combos:', combos.length);
const mutCombos = combos.filter((c) => c.mutation);
log('combos with mutation:', mutCombos.length);
for (const c of mutCombos) {
  log('MUT', c.id, c.mutation, '| slots:', JSON.stringify(c.slots), '| keys:', Object.keys(c).join(','));
}
const giftedMix = combos.filter((c) => c.slots.some((s) => s.gifted) && c.slots.some((s) => !s.gifted));
log('combos mixing gifted/non-gifted slots:', giftedMix.length, giftedMix.slice(0, 12).map((c) => c.id).join(','));
const allGifted = combos.filter((c) => c.slots.every((s) => s.gifted));
log('all-slots-gifted combos:', allGifted.length);

// our data
const ctx = { console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('E:/build-bss-hives/site/assets/data.js', 'utf8'), ctx);
const ours = new Set(ctx.BSS_DATA.COMBOS.map((c) => c.id));
log('new vs ours:', combos.filter((c) => !ours.has(c.id)).map((c) => c.id).join(',') || '(none)');

// keyword windows from app code (exclude giant data line)
const codeLines = appJs.split('\n').filter((l) => !/^const (COMBOS|BEES|BEEQUIPS|REWARD_ICONS)/.test(l.trim()));
const code = codeLines.join('\n');
const keywords = ['Requires Gifted', 'Requires Mutation', 'reqGifted', 'gifted &&', 'gifted !==', 'gifted ===', '.gifted)', 'slot.gifted', 's.gifted', 'mutationSelect', 'reqMut', 'slot.mutation', '.mutation', 'isCombo', 'comboMatch', 'activeCombo', 'detect'];
const seen = new Set();
for (const kw of keywords) {
  let idx = 0, hits = 0;
  while (hits < 4) {
    const pos = code.indexOf(kw, idx);
    if (pos < 0) break;
    idx = pos + kw.length;
    const a = Math.max(0, pos - 260), b = Math.min(code.length, pos + 360);
    const win = code.slice(a, b);
    const key = win.slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    log('\n===== [' + kw + '] @' + pos + ' =====\n' + win);
    hits++;
  }
}
fs.writeFileSync(SCRATCH + '/inspect3.txt', report.join('\n'));
console.log('appJs bytes', appJs.length, '| report lines', report.length);
