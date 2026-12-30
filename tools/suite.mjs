/* Large regression suite for combo placement, tracking and rules. */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import vm from 'node:vm';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9299;
const BASE = 'http://127.0.0.1:8124/';

/* ---------- data-side helpers ---------- */

const ctx = { console };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['site/assets/data.js', 'site/assets/hive.js']) {
  vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
}
const D = ctx.BSS_DATA;
const H = ctx.HiveCore;
const grid = H.visibleCells(50);

function anchorIndex(combo) {
  const n = combo.slots.length;
  let sc = 0, su = 0;
  combo.slots.forEach((s) => { sc += s.c; su += H.upOf(s.c, s.r); });
  sc /= n; su /= n;
  let best = 0, bd = Infinity;
  combo.slots.forEach((s, i) => {
    const d = (s.c - sc) ** 2 + (H.upOf(s.c, s.r) - su) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

function exactTargets(combo) {
  const ai = anchorIndex(combo);
  const a = combo.slots[ai];
  const aUp = H.upOf(a.c, a.r);
  const out = [];
  for (const cell of grid) {
    const dc = cell.col - a.c;
    const du = cell.up - aUp;
    const ok = combo.slots.every((s) => H.validCell(s.c + dc, H.upOf(s.c, s.r) + du, 50));
    if (ok) out.push(cell);
  }
  return out;
}

function buildDense() {
  const used = new Set();
  const cells = [];
  for (const c of H.visibleCells(50)) {
    used.add(H.keyOf(c.col, c.up));
    cells.push([c.col, c.up, 'Basic', 0, 1, null, null, null, null]);
  }
  return { cells, filled: used };
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const dense = buildDense();
const denseUrl = BASE + '?dense=1#h=' + b64url({ v: 3, slots: 50, cells: dense.cells });

const hc301 = D.COMBOS.find((c) => c.id === 'HC1');
const ai301 = anchorIndex(hc301);
const denseTarget = H.keyOf(1, 4);

/* ---------- browser driver ---------- */

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run',
  '--user-data-dir=' + process.env.COMMANDCODE_SCRATCHPAD + '\\suite-prof',
  '--remote-debugging-port=' + PORT, '--window-size=1600,1100', 'about:blank'
], { stdio: 'ignore' });

let ws, nextId = 1;
const pending = new Map();
const errors = [];
const bad = [];

const send = (m, p = {}) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method: m, params: p }));
});

const evaluate = async (exp) => {
  const r = await send('Runtime.evaluate', { expression: exp, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result.value;
};

const rectOf = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, bottom: r.bottom }; })()`);
const cellCenter = (k) => rectOf(`g.cell[data-key="${k}"]`);

const moveTo = async (p) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'none', buttons: 0 });
  await sleep(70);
};
const clickAt = async (p) => {
  await moveTo(p);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(20);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(90);
};

const imgCount = (bee) => evaluate(`document.querySelectorAll('#hive image[href*="${bee}"]').length`);
const beeCount = () => evaluate('document.querySelector("#hiveCounts").textContent.split("/")[0]');
const outlineCount = () => evaluate('document.querySelectorAll(".combo-outline").length');
const attribute = (id, attr) => evaluate(`document.getElementById(${JSON.stringify(id)})?.${attr}`);

let fails = 0, passes = 0;
const check = (ok, msg) => { if (ok) passes++; else { fails++; console.log('FAIL ' + msg); } };
const section = (name) => console.log('\n== ' + name);

async function armCombo(id) {
  const open = await evaluate(`!!document.querySelector('.combo-detail button[data-place="${id}"]')`);
  if (!open) {
    await evaluate(`document.querySelector('.combo-tile[data-combo="${id}"]').click()`);
    await sleep(70);
  }
  await evaluate(`document.querySelector('.combo-detail button[data-place="${id}"]').click()`);
  await sleep(80);
}

function nearestPlacement(combo, hover) {
  const ai = anchorIndex(combo);
  let best = null;
  let bd = Infinity;
  for (const pl of H.placementsFor(combo, 50)) {
    const a = pl.cells[ai];
    const d = (a.x - H.xOf(hover.col)) ** 2 + (a.y - H.yOf(hover.up)) ** 2;
    if (d < bd) { bd = d; best = pl; }
  }
  return best;
}

async function navigate(url) {
  await send('Page.navigate', { url });
  await sleep(250);
  for (let i = 0; i < 50; i++) {
    try {
      const ready = await evaluate('document.readyState === "complete" && !!document.getElementById("libraryCount") && document.getElementById("libraryCount").textContent.trim() === "204"');
      if (ready) break;
    } catch {}
    await sleep(100);
  }
  await sleep(350);
}

try {
  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
    if (!target) await sleep(250);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception && d.exception.description) || d.text || 'Uncaught');
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || '').join(' '));
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) bad.push(m.params.response.status + ' ' + m.params.response.url);
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await navigate(BASE + '?suite=1');

  /* A. layout */
  section('A. layout');
  check(await evaluate('document.querySelectorAll(".layout > *").length') === 4, 'four panels');
  check(await evaluate('document.querySelectorAll(".combo-tile").length') === 204, '204 combo tiles');
  check(await evaluate('document.querySelectorAll(".bee-tile").length') === 46, '46 bee tiles');
  check(await evaluate('document.querySelectorAll("g.cell").length') === 50, '50 hive cells');
  check(await evaluate('getComputedStyle(document.querySelector(".combo-grid")).gridTemplateColumns.split(" ").length') === 3, 'combo grid is three wide');
  const gameFirst = ['HC1', 'HC2', 'HC3', 'HC4', 'HC5', 'HC6', 'HC7', 'HC8'];
  const libOrder = await evaluate('[...document.querySelectorAll(".combo-tile")].slice(0, 8).map(t => t.dataset.combo)');
  check(JSON.stringify(libOrder) === JSON.stringify(gameFirst), 'library uses in-game combo order' + (JSON.stringify(libOrder) === JSON.stringify(gameFirst) ? '' : ': ' + libOrder.join(',')));
  await evaluate('document.getElementById("comboIndexBtn").click()');
  await sleep(200);
  const idxOrder = await evaluate('[...document.querySelectorAll(".ci-card")].slice(0, 8).map(t => t.dataset.combo)');
  check(JSON.stringify(idxOrder) === JSON.stringify(gameFirst), 'index Game order matches in-game combo order' + (JSON.stringify(idxOrder) === JSON.stringify(gameFirst) ? '' : ': ' + idxOrder.join(',')));
  check(await evaluate('document.getElementById("ciSort").value') === 'game', 'index defaults to Game order sort');
  await evaluate('document.getElementById("comboIndexClose").click()');
  await sleep(120);

  await evaluate('document.querySelector(\'[data-brush-step="1"]\').click()');
  const brushUp = await evaluate('document.getElementById("levelInput").value');
  await evaluate('document.querySelector(\'[data-brush-step="-1"]\').click()');
  const brushDown = await evaluate('document.getElementById("levelInput").value');
  check(brushUp === '2' && brushDown === '1', 'brush level steppers work');

  /* B. anchor tracking for every combo */
  section('B. every combo lands on the pointer');
  let anchorBad = [];
  for (const combo of D.COMBOS) {
    const targets = exactTargets(combo);
    if (!targets.length) { anchorBad.push(combo.id + ' no exact targets'); continue; }
    const pick = [targets[Math.floor(targets.length * 0.35)], targets[Math.floor(targets.length * 0.7)]];
    await armCombo(combo.id);
    for (const cell of pick) {
      const p = await cellCenter(H.keyOf(cell.col, cell.up));
      await moveTo(p);
      const anchor = combo.slots[anchorIndex(combo)];
      const ghost = await rectOf(`#ghostLayer > polygon:nth-of-type(${anchorIndex(combo) + 1})`);
      if (!ghost || !p || Math.abs(ghost.x - p.x) > 1.6 || Math.abs(ghost.y - p.y) > 1.6) {
        anchorBad.push(combo.id + ' @ ' + H.keyOf(cell.col, cell.up));
      }
    }
  }
  check(anchorBad.length === 0, 'all 204 combos pinned to the pointer' + (anchorBad.length ? ': ' + anchorBad.slice(0, 6).join(', ') : ''));
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');

  /* C. stability: deltas match */
  section('C. pointer tracking deltas');
  const sample = ['HC1', 'HC92', 'HC23', 'HC189', 'HC161', 'HC202', 'HC86', 'HC178', 'HC78', 'HC195', 'HC165', 'HC16'];
  let stabilityBad = [];
  for (const id of sample) {
    const combo = D.COMBOS.find((c) => c.id === id);
    const targets = exactTargets(combo);
    if (targets.length < 2) continue;
    const aCell = targets[Math.floor(targets.length * 0.2)];
    const bCell = targets[Math.floor(targets.length * 0.8)];
    await armCombo(id);
    const pa = await cellCenter(H.keyOf(aCell.col, aCell.up));
    await moveTo(pa);
    const ga = await evaluate(`(() => { const g = document.getElementById('ghostLayer').getBoundingClientRect(); return { x: g.x + g.width / 2, y: g.y + g.height / 2 }; })()`);
    const pb = await cellCenter(H.keyOf(bCell.col, bCell.up));
    await moveTo(pb);
    const gb = await evaluate(`(() => { const g = document.getElementById('ghostLayer').getBoundingClientRect(); return { x: g.x + g.width / 2, y: g.y + g.height / 2 }; })()`);
    if (Math.abs((gb.x - ga.x) - (pb.x - pa.x)) > 2 || Math.abs((gb.y - ga.y) - (pb.y - pa.y)) > 2) {
      stabilityBad.push(id);
    }
  }
  check(stabilityBad.length === 0, 'ghost deltas equal cell deltas' + (stabilityBad.length ? ': ' + stabilityBad.join(', ') : ''));

  /* D. dense hive: occupied cells do not cause jumps */
  section('D. dense hive replacement');
  await navigate(denseUrl);
  const denseStart = await beeCount();
  let jumpBad = [];
  const denseKeys = ['1:4', '2:5', '3:6', '4:5', '5:8'];
  for (const id of ['HC1', 'HC92', 'HC23', 'HC189']) {
    const combo = D.COMBOS.find((c) => c.id === id);
    await armCombo(id);
    for (const k of denseKeys) {
      const p = await cellCenter(k);
      if (!p) continue;
      const expected = nearestPlacement(combo, H.parseKey(k));
      const anchorCell = expected.cells[anchorIndex(combo)];
      const expKey = H.keyOf(anchorCell.col, anchorCell.up);
      await moveTo(p);
      const ghost = await rectOf(`#ghostLayer > polygon:nth-of-type(${anchorIndex(combo) + 1})`);
      const ep = await cellCenter(expKey);
      if (!ghost || !ep || Math.abs(ghost.x - ep.x) > 1.6 || Math.abs(ghost.y - ep.y) > 1.6) {
        jumpBad.push(id + '@' + k + ' anchor');
      }
      const overlap = expected.cells.filter((c) => dense.filled.has(H.keyOf(c.col, c.up))).length;
      const label = await evaluate('document.getElementById("ghostLabel").textContent');
      if (overlap && !label.includes('replaces')) jumpBad.push(id + '@' + k + ' missing replace label');
      if (!overlap && label.includes('replaces')) jumpBad.push(id + '@' + k + ' false replace label');
    }
  }
  check(jumpBad.length === 0, 'ghost uses the nearest in-bounds spot, never a distant free one' + (jumpBad.length ? ': ' + jumpBad.slice(0, 5).join(', ') : ''));

  if (denseTarget) {
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
    await armCombo('HC1');
    const p = await cellCenter(denseTarget);
    await clickAt(p);
    await sleep(250);
    const after = await beeCount();
    const toast = await evaluate('document.getElementById("toast").textContent');
    check(after === denseStart, 'replacement keeps the bee count (' + denseStart + ' -> ' + after + ')');
    check(toast.startsWith('Placed') || toast.startsWith('Bees placed'), 'replacement reports a normal placement: "' + toast + '"');
  } else {
    check(false, 'dense target not found');
  }

  /* D2. every cursor cell resolves to the nearest placement */
  section('D2. all cells resolve consistently');
  await navigate(BASE + '?cells=1');
  let cellBad = [];
  for (const id of ['HC1', 'HC92', 'HC189', 'HC202', 'HC195']) {
    const combo = D.COMBOS.find((c) => c.id === id);
    await armCombo(id);
    for (const cell of grid) {
      const p = await cellCenter(H.keyOf(cell.col, cell.up));
      if (!p) continue;
      await moveTo(p);
      const expected = nearestPlacement(combo, cell);
      const a = expected.cells[anchorIndex(combo)];
      const ep = await cellCenter(H.keyOf(a.col, a.up));
      const ghost = await rectOf(`#ghostLayer > polygon:nth-of-type(${anchorIndex(combo) + 1})`);
      if (!ghost || !ep || Math.abs(ghost.x - ep.x) > 1.6 || Math.abs(ghost.y - ep.y) > 1.6) {
        cellBad.push(id + '@' + H.keyOf(cell.col, cell.up));
      }
    }
  }
  check(cellBad.length === 0, 'all 250 cursor positions resolve to the expected cell' + (cellBad.length ? ': ' + cellBad.slice(0, 5).join(', ') : ''));

  /* D3. drag-and-drop path tracks the pointer too */
  section('D3. drag path');
  let dragBad = [];
  for (const id of ['HC1', 'HC189', 'HC202']) {
    const combo = D.COMBOS.find((c) => c.id === id);
    for (const k of ['2:5', '3:6', '4:5']) {
      const p = await cellCenter(k);
      await evaluate(`(() => {
        const card = document.querySelector('.combo-tile[data-combo="${id}"]');
        const dt = new DataTransfer();
        card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const wrap = document.getElementById('hiveWrap');
        wrap.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: ${p.x}, clientY: ${p.y} }));
      })()`);
      await sleep(90);
      const expected = nearestPlacement(combo, H.parseKey(k));
      const a = expected.cells[anchorIndex(combo)];
      const ep = await cellCenter(H.keyOf(a.col, a.up));
      const ghost = await rectOf(`#ghostLayer > polygon:nth-of-type(${anchorIndex(combo) + 1})`);
      if (!ghost || !ep || Math.abs(ghost.x - ep.x) > 1.6 || Math.abs(ghost.y - ep.y) > 1.6) {
        dragBad.push(id + '@' + k);
      }
      await evaluate(`document.querySelector('.combo-tile[data-combo="${id}"]').dispatchEvent(new DragEvent('dragend', { bubbles: true }))`);
      await sleep(40);
    }
  }
  check(dragBad.length === 0, 'drag preview lands on the expected cell' + (dragBad.length ? ': ' + dragBad.slice(0, 5).join(', ') : ''));

  /* D4. dragging moves exactly one bee, never a combo group */
  section('D4. single-bee drag');
  const singleHive = {
    v: 3, slots: 50,
    cells: [
      [1, 2, 'Hasty', 0, 1, null, null, null, null],
      [1, 4, 'Ninja', 0, 1, null, null, null, null],
      [1, 6, 'Lion', 0, 1, null, null, null, null]
    ]
  };
  await navigate(BASE + '?single=1#h=' + b64url(singleHive));
  for (let i = 0; i < 24; i++) {
    if (await evaluate('document.querySelectorAll("g.cell").length === 50 && !!document.querySelector(\'g.cell[data-key="1:4"]\')')) break;
    await sleep(150);
  }
  check(await evaluate('document.querySelectorAll(\'.combo-outline[data-combo="HC1"]\').length === 1'), 'single-drag setup has HC1');
  const dragFrom = await cellCenter('1:4');
  const dragTo = await cellCenter('3:4');
  await moveTo(dragFrom);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragFrom.x, y: dragFrom.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(30);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragTo.x, y: dragTo.y, button: 'left', buttons: 1 });
  await sleep(80);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragTo.x, y: dragTo.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(200);
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="3:4"] image[href*="Ninja"]\')'), 'only the dragged bee arrives');
  check(await evaluate('!!document.querySelector(\'g.cell.empty[data-key="1:4"]\')'), 'source cell becomes empty');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] image[href*="Hasty"]\')'), 'other combo bee stays (Hasty)');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:6"] image[href*="Lion"]\')'), 'other combo bee stays (Lion)');
  check(await evaluate('document.querySelectorAll(".combo-outline").length === 0'), 'moving one bee breaks the combo');

  /* E. duplicate + event bee rules */
  section('E. duplicate and event bee rules');
  await navigate(BASE + '?rules=1');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Photon"]\').click()');
  let p = await cellCenter('5:2');
  await clickAt(p);
  check((await imgCount('Photon')) === 1, 'first Photon placed');
  p = await cellCenter('3:2');
  await clickAt(p);
  await sleep(120);
  check(!(await evaluate('document.getElementById("notice").hidden')), 'second Photon raises the popup');
  check((await imgCount('Photon')) === 1, 'second Photon not added');
  await evaluate('document.getElementById("noticeOk").click()');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Photon"]\').click()');

  await armCombo('HC23');
  p = await cellCenter('1:8');
  await clickAt(p);
  await sleep(250);
  check(!(await evaluate('document.getElementById("notice").hidden')), 'combo skip raises the popup');
  check((await imgCount('Photon')) === 1, 'combo did not add a second Photon');
  check((await imgCount('Looker')) >= 1 && (await imgCount('Precise')) >= 1, 'combo placed the non-event bees');
  await evaluate('document.getElementById("noticeOk").click()');

  const dropBee = async (bee, k) => {
    const pt = await cellCenter(k);
    await evaluate(`(() => {
      const tile = document.querySelector('.bee-tile[data-bee="${bee}"]');
      const dt = new DataTransfer();
      tile.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const wrap = document.getElementById('hiveWrap');
      wrap.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: ${pt.x}, clientY: ${pt.y} }));
      wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: ${pt.x}, clientY: ${pt.y} }));
    })()`);
    await sleep(160);
  };

  await dropBee('Photon', '1:2');
  check(!(await evaluate('document.getElementById("notice").hidden')), 'dropped duplicate event bee raises the popup');
  check((await imgCount('Photon')) === 1, 'dropped duplicate event bee is not added');
  check(await evaluate('!document.querySelector(\'g.cell[data-key="1:2"] image\')'), 'blocked drop leaves the cell empty');
  await evaluate('document.getElementById("noticeOk").click()');

  await dropBee('Basic', '1:2');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] image[href*="Basic"]\')'), 'normal bee drop still places');

  await armCombo('HC92');
  p = await cellCenter('3:2');
  await clickAt(p);
  const beforeDup = await beeCount();
  await armCombo('HC92');
  p = await cellCenter('5:8');
  await clickAt(p);
  await sleep(200);
  const afterDup = await beeCount();
  check(Number(afterDup) === Number(beforeDup) + 3, 'duplicate combo still places its bees');
  check((await outlineCount()) >= 1, 'duplicate combo keeps a single outline');
  check((await evaluate('document.querySelectorAll(\'.combo-outline[data-combo="HC92"]\').length')) === 1, 'only one Honey Fountain outline');

  /* F. mutation slider */
  section('F. mutation slider');
  await navigate(BASE + '?mut=1');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Rad"]\').click()');
  p = await cellCenter('5:2');
  await clickAt(p);
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Rad"]\').click()');
  p = await cellCenter('5:2');
  await clickAt(p);
  await sleep(150);
  const baseText = await evaluate('document.getElementById("beeStats").textContent');
  check(baseText.includes('13 white, 20 red, 13 blue'), 'level 1 Rad uses the +50% colour bonus');

  await evaluate(`(() => { const i = document.getElementById('beeLevel'); i.value = '20'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(120);
  await evaluate('document.querySelector(\'.choice[data-mut="GatherMul"]\').click()');
  await sleep(120);
  const range = await evaluate(`(() => { const s = document.getElementById('mutSlider'); return s ? { min: s.min, max: s.max, step: s.step } : null; })()`);
  check(range && range.min === '1.1' && range.max === '1.28' && range.step === '0.01', 'mutation slider range');
  const stats0 = await evaluate('document.getElementById("beeStats").textContent');
  await evaluate(`(() => { const s = document.getElementById('mutSlider'); s.value = s.max; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(150);
  const stats1 = await evaluate('document.getElementById("beeStats").textContent');
  check(stats0 !== stats1, 'mutation slider updates stats live');
  check(stats1.includes('Gather48 white, 72 red, 48 blue'), 'Gather percentages follow the wiki at level 20');
  check(stats1.includes('Convert232'), 'Convert follows the wiki at level 20');
  check((await evaluate('document.getElementById("mutValue").textContent')).includes('+28%'), 'mutation label follows the slider');

  const level0 = await evaluate(`(() => { const t = document.querySelector('g.cell[data-key="5:2"] text'); return t ? { text: t.textContent, fill: t.getAttribute('fill') } : null; })()`);
  check(level0 && level0.text === '20', 'bee cell shows the level');
  check(level0 && level0.fill === 'rgb(206,255,128)', 'level uses the mutation colour (' + (level0 && level0.fill) + ')');
  check(!(await evaluate('!!document.querySelector(\'g.cell[data-key="5:2"] image[href*="icons/mutations"]\')')), 'no mutation icon badge remains on the cell');
  check(await evaluate('!!document.querySelector(\'#hive polygon[stroke="#a78bfa"]\')'), 'selected bee shows the purple dashed ring');

  await evaluate('document.querySelector(\'[data-bee-step="1"]\').click()');
  await sleep(140);
  const leveled = await evaluate(`(() => { const t = document.querySelector('g.cell[data-key="5:2"] text'); const i = document.getElementById('beeLevel'); return { text: t && t.textContent, input: i && i.value }; })()`);
  check(leveled && leveled.text === '21' && leveled.input === '21', 'level stepper raises the level and the cell text');

  await evaluate('document.querySelector(\'.choice[data-mut="GatherMul"]\').click()');
  await sleep(140);
  const noMut = await evaluate(`(() => { const t = document.querySelector('g.cell[data-key="5:2"] text'); return t ? { text: t.textContent, fill: t.getAttribute('fill') } : null; })()`);
  check(noMut && noMut.text === '21' && noMut.fill === '#f2f6ff', 'level keeps its value and returns to default colour');

  await evaluate('document.querySelector(\'#beeBody [data-act="close"]\').click()');
  await sleep(120);
  check(!(await evaluate('!!document.querySelector(\'#hive polygon[stroke="#a78bfa"]\')')), 'deselecting removes the dashed ring');

  /* G. hive tools */
  section('G. hive slots and tools');

  const setSlotCount = async (n) => {
    await evaluate(`(() => { const s = document.getElementById('slotRange'); s.value = ${n}; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(120);
  };

  await setSlotCount(25);
  check((await evaluate('document.querySelectorAll("g.cell").length')) === 25, '25-slot hive');
  check((await evaluate('document.getElementById("hiveCounts").textContent')).includes('/25'), 'capacity shows 25');
  check(await evaluate('!document.querySelector(\'g.cell[data-key="1:12"]\')'), 'slot 26 is locked at 25');

  await setSlotCount(26);
  check((await evaluate('document.querySelectorAll("g.cell").length')) === 26, '26-slot hive');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:12"]\')'), 'slot 26 appears at row 6 col 1');

  await setSlotCount(27);
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="2:13"]\')'), 'slot 27 appears at row 6 col 2');

  await setSlotCount(30);
  check((await evaluate('document.querySelectorAll("g.cell").length')) === 30, '30-slot hive');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="5:12"]\')'), 'slot 30 completes row 6');

  await setSlotCount(31);
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:14"]\')'), 'slot 31 starts row 7');

  await setSlotCount(50);
  check((await evaluate('document.querySelectorAll("g.cell").length')) === 50, 'back to 50 slots');

  check(await evaluate('document.getElementById("slotValue").textContent') === '50', 'slot readout follows the slider');

  const dl = process.env.COMMANDCODE_SCRATCHPAD + '\\suite-dl';
  fs.rmSync(dl, { recursive: true, force: true });
  fs.mkdirSync(dl, { recursive: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
  await evaluate('document.getElementById("pngBtn").click()');
  await sleep(80);
  await evaluate('document.getElementById("exportGo").click()');
  let files = [];
  for (let i = 0; i < 20 && !files.length; i++) {
    await sleep(300);
    files = fs.readdirSync(dl).filter((f) => f.endsWith('.png'));
  }
  check(files.length > 0 && fs.statSync(dl + '\\' + files[0]).size > 20000, 'PNG export');

  /* H. share round-trip */
  section('H. share round-trip');
  const altHive = {
    v: 3, slots: 50,
    cells: [[3, 2, 'Rad', 1, 20, 'GatherMul', 1.2, null, ['Basic', 1, 5]]]
  };
  await navigate(BASE + '?alt=1#h=' + b64url(altHive));
  const pc = await cellCenter('3:2');
  await clickAt(pc);
  await sleep(150);
  const beeText = await evaluate('document.getElementById("beeBody").textContent');
  check(beeText.includes('Rad Bee'), 'share restores the bee');
  check(beeText.includes('+10%') || beeText.includes('x1.1') || beeText.includes('Gather Amount'), 'share restores the mutation');
  check(beeText.includes('Alternative') && beeText.includes('Basic'), 'share restores the alternative');

  const hive27 = { v: 3, slots: 27, cells: [[1, 12, 'Basic', 0, 1, null, null, null, null]] };
  await navigate(BASE + '#h=' + b64url(hive27));
  for (let i = 0; i < 24; i++) {
    if ((await evaluate('document.querySelectorAll("g.cell").length')) === 27) break;
    await sleep(150);
  }
  check((await evaluate('document.querySelectorAll("g.cell").length')) === 27, 'share restores 27 slots');
  check((await evaluate('document.getElementById("slotValue").textContent')) === '27', 'share restores the slot readout');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:12"]\')'), 'share restores the 27th slot');

  const dupHive = {
    v: 3, slots: 50,
    cells: [
      [1, 2, 'Photon', 0, 1, null, null, null, null],
      [3, 2, 'Photon', 0, 1, null, null, null, null],
      [5, 2, 'Basic', 0, 1, null, null, null, null]
    ]
  };
  await navigate(BASE + '#h=' + b64url(dupHive));
  for (let i = 0; i < 24; i++) {
    if ((await imgCount('Photon')) === 1) break;
    await sleep(150);
  }
  check((await imgCount('Photon')) === 1, 'share load drops duplicate event bees');
  check((await evaluate('document.getElementById("toast").textContent')).includes('Removed 1 duplicate event bee'), 'share load reports the dropped duplicate');

  /* I. free place */
  section('I. free place');
  await navigate(BASE + '?free=1');
  check(await evaluate('!!document.getElementById("freePlaceBtn")'), 'free place button sits in the header');
  await evaluate('document.getElementById("freePlaceBtn").click()');
  await sleep(120);
  check(await attribute('freePlaceBtn', 'getAttribute("aria-pressed")') === 'true', 'free place toggles on');
  check(await evaluate('document.getElementById("freePlaceBtn").classList.contains("active")'), 'free place shows as active');

  await evaluate('document.querySelector(\'.bee-tile[data-bee="Photon"]\').click()');
  let fp = await cellCenter('5:2');
  await clickAt(fp);
  fp = await cellCenter('3:2');
  await clickAt(fp);
  await sleep(150);
  check((await imgCount('Photon')) === 2, 'free place allows a second event bee');
  check(await evaluate('document.getElementById("notice").hidden'), 'free place adds no event bee popup');

  await armCombo('HC92');
  fp = await cellCenter('3:2');
  await clickAt(fp);
  await armCombo('HC92');
  fp = await cellCenter('5:8');
  await clickAt(fp);
  await sleep(200);
  check(await evaluate('document.querySelectorAll(\'.combo-outline[data-combo="HC92"]\').length') === 2, 'free place counts every combo copy');

  const freeHive = {
    v: 3, slots: 50, free: 1,
    cells: [
      [1, 2, 'Photon', 0, 1, null, null, null, null],
      [3, 2, 'Photon', 0, 1, null, null, null, null]
    ]
  };
  await navigate(BASE + '?freeshare=1#h=' + b64url(freeHive));
  for (let i = 0; i < 24; i++) {
    if ((await imgCount('Photon')) === 2) break;
    await sleep(150);
  }
  check((await imgCount('Photon')) === 2, 'free share link keeps duplicate event bees');
  check(await attribute('freePlaceBtn', 'getAttribute("aria-pressed")') === 'true', 'free share link restores the mode');

  /* J. right-drag erase */
  section('J. right-drag erase');
  await navigate(BASE + '?erase=1');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Basic"]\').click()');
  const eraseA = await cellCenter('1:2');
  await clickAt(eraseA);
  const eraseB = await cellCenter('3:2');
  await clickAt(eraseB);
  check((await imgCount('Basic')) === 2, 'two bees placed for the erase stroke');
  await moveTo(eraseA);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: eraseA.x, y: eraseA.y, button: 'right', buttons: 2, clickCount: 1 });
  await sleep(30);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: eraseB.x, y: eraseB.y, button: 'right', buttons: 2 });
  await sleep(80);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: eraseB.x, y: eraseB.y, button: 'right', buttons: 0, clickCount: 1 });
  await sleep(150);
  check((await imgCount('Basic')) === 0, 'right-drag erases every bee it crosses');
  check(await evaluate('!!document.querySelector(\'g.cell.empty[data-key="1:2"]\') && !!document.querySelector(\'g.cell.empty[data-key="3:2"]\')'), 'erased cells become empty');

  /* K. chosen bee outline */
  section('K. chosen bee outline');
  const chosenHive = {
    v: 3, slots: 50,
    cells: [
      [1, 2, 'Basic', 0, 1, null, null, null, null],
      [3, 2, 'Basic', 0, 1, null, null, null, null],
      [5, 2, 'Rad', 0, 1, null, null, null, null]
    ]
  };
  await navigate(BASE + '?chosen=1#h=' + b64url(chosenHive));
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 0, 'no outlines before choosing a bee');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Basic"]\').click()');
  await sleep(120);
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 2, 'choosing a bee outlines both of its cells');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] polygon[stroke="#a78bfa"]\') && !!document.querySelector(\'g.cell[data-key="3:2"] polygon[stroke="#a78bfa"]\')'), 'outlines hug the chosen bees');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Rad"]\').click()');
  await sleep(120);
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 1, 'choosing another bee moves the outlines');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="5:2"] polygon[stroke="#a78bfa"]\')'), 'the Rad cell is outlined');
  await evaluate('document.querySelector(\'.bee-tile[data-bee="Rad"]\').click()');
  await sleep(120);
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 0, 'unchoosing clears the outlines');

  /* L. hold the level arrows */
  section('L. hold the level arrows');
  await navigate(BASE + '?hold=1');
  const holdUpBtn = await rectOf('[data-brush-step="1"]');
  await moveTo(holdUpBtn);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: holdUpBtn.x, y: holdUpBtn.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(900);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: holdUpBtn.x, y: holdUpBtn.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(300);
  const brushHeld = Number(await evaluate('document.getElementById("levelInput").value'));
  check(brushHeld >= 4, 'palette arrow repeats while held (' + brushHeld + ')');
  await sleep(500);
  check(Number(await evaluate('document.getElementById("levelInput").value')) === brushHeld, 'palette arrow stops on release');
  await clickAt(holdUpBtn);
  check(Number(await evaluate('document.getElementById("levelInput").value')) === brushHeld + 1, 'palette arrow steps once on a click');

  const holdBeeHive = {
    v: 3, slots: 50,
    cells: [[1, 2, 'Basic', 0, 1, null, null, null, null]]
  };
  await navigate(BASE + '?holdbee=1#h=' + b64url(holdBeeHive));
  await clickAt(await cellCenter('1:2'));
  const beeUp = await rectOf('button[data-bee-step="1"]');
  await moveTo(beeUp);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: beeUp.x, y: beeUp.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(900);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: beeUp.x, y: beeUp.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(300);
  const beeHeld = Number(await evaluate('document.getElementById("beeLevel").value'));
  check(beeHeld >= 4, 'bee editor arrow repeats while held (' + beeHeld + ')');
  await sleep(500);
  check(Number(await evaluate('document.getElementById("beeLevel").value')) === beeHeld, 'bee editor arrow stops on release');

  /* M. export image includes active combos */
  section('M. export image includes active combos');
  await navigate(BASE + '?export=1');
  const hiveBox = H.boundsForCount(50);
  const hookToBlob = () => evaluate(`(() => {
    window.__exportSize = null;
    if (!HTMLCanvasElement.prototype.__origToBlob) {
      HTMLCanvasElement.prototype.__origToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type) {
        window.__exportSize = { w: this.width, h: this.height };
        return this.__origToBlob(cb, type);
      };
    }
  })()`);
  const waitExport = async () => {
    for (let i = 0; i < 20; i++) {
      if (await evaluate('!!window.__exportSize')) return;
      await sleep(120);
    }
  };

  await hookToBlob();
  await evaluate('document.getElementById("pngBtn").click()');
  await sleep(80);
  check(await evaluate('!document.getElementById("exportMenu").hidden'), 'download opens the export options menu');
  check((await evaluate('document.querySelectorAll(\'#exportMenu input[type="checkbox"]\').length')) === 2, 'the export menu has two checkboxes');
  check(await evaluate('document.getElementById("exportCounts").checked && document.getElementById("exportCombos").checked'), 'bee counts and combos default on');
  await evaluate('document.getElementById("exportGo").click()');
  await waitExport();
  check(Number(await evaluate('window.__exportSize && window.__exportSize.w')) === Math.round(hiveBox.w * 2), 'export without bees keeps the hive-only width');
  check(Number(await evaluate('window.__exportSize && window.__exportSize.h')) === Math.round((hiveBox.h + 26) * 2), 'export footer adds to the image height');

  await armCombo('HC1');
  await clickAt(await cellCenter('1:4'));
  await sleep(150);
  check((await evaluate('document.querySelectorAll(".combo-outline").length')) >= 1, 'combo detected before exporting');
  await evaluate('window.__exportSize = null');
  await evaluate('document.getElementById("pngBtn").click()');
  await evaluate('document.getElementById("exportGo").click()');
  await waitExport();
  check(Number(await evaluate('window.__exportSize && window.__exportSize.w')) === Math.round((hiveBox.w + 16 + 300 + 16 + 300) * 2), 'export adds the two detail cards');
  check(Number(await evaluate('window.__exportSize && window.__exportSize.h')) === Math.round((hiveBox.h + 26) * 2), 'one combo keeps the hive height plus footer');

  await evaluate('window.__exportSize = null');
  await evaluate('document.getElementById("pngBtn").click()');
  await evaluate('document.getElementById("exportCounts").checked = false; document.getElementById("exportCombos").checked = false; document.getElementById("exportGo").click()');
  await waitExport();
  check(Number(await evaluate('window.__exportSize && window.__exportSize.w')) === Math.round(hiveBox.w * 2), 'unchecked export options omit the side panel');

  await evaluate('window.__exportSize = null');
  await evaluate('document.getElementById("pngBtn").click()');
  await evaluate('document.getElementById("exportCounts").checked = true; document.getElementById("exportCombos").checked = false; document.getElementById("exportGo").click()');
  await waitExport();
  check(Number(await evaluate('window.__exportSize && window.__exportSize.w')) === Math.round((hiveBox.w + 16 + 300) * 2), 'bee counts alone still add their card');

  /* N. export / import menu */
  section('N. export / import menu');
  const CODE_BEES = ['Baby','Basic','Bear','Bomber','Brave','Bubble','Bucko','Bumble','Buoyant','Carpenter','Cobalt','Commander','Cool','Crimson','Demo','Demon','Diamond','Digital','Exhausted','Festive','Fire','Frosty','Fuzzy','Gummy','Hasty','Honey','Lion','Looker','Music','Ninja','Photon','Precise','Puppy','Rad','Rage','Rascal','Riley','Shocked','Shy','Spicy','Stubborn','Tabby','Tadpole','Vector','Vicious','Windy'];
  const CODE_MUTS = ['ConvRateMul','ConvRateAdd','AttackMul','AttackAdd','GatherMul','GatherAdd','Energy','InstantConversion','Movespeed','CriticalChance','AbilityRate'];
  const decodeB64 = (s) => {
    if (!s.startsWith('h1.')) return JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
    const raw = s.slice(3).replace(/-/g, '+').replace(/_/g, '/');
    const bin = Buffer.from(raw + '='.repeat((4 - raw.length % 4) % 4), 'base64');
    let pos = 0;
    const get = (n) => { let v = 0; for (let i = 0; i < n; i++) { if ((bin[pos >> 3] >> (pos & 7)) & 1) v |= (1 << i); pos++; } return v; };
    const readBee = () => { const bee = CODE_BEES[get(6)], gifted = get(1), level = get(5) + 1, hm = get(1); let id = null, val = null; if (hm) { id = CODE_MUTS[get(4)]; val = get(14) / 100; } return [bee, gifted, level, id, val]; };
    const slots = get(5) + 25, free = get(1), count = get(6);
    const cells = [];
    for (let i = 0; i < count; i++) {
      const col = get(3) + 1, up = get(5);
      const [bee, gifted, level, id, val] = readBee();
      let alt = null;
      if (get(1)) { const [ab, ag, al, aid, av] = readBee(); alt = [ab, ag, al, aid, av]; }
      cells.push([col, up, bee, gifted, level, id, val, null, alt]);
    }
    return { v: 3, slots, free, cells };
  };
  const radHive = {
    v: 3, slots: 50, free: 0,
    cells: [[1, 2, 'Rad', 1, 7, 'GatherMul', 1.2, null, ['Basic', 1, 5]]]
  };
  await navigate(BASE + '?code=1#h=' + b64url(radHive));
  await evaluate('document.getElementById("exportBtn").click()');
  await sleep(120);
  check(await evaluate('!document.getElementById("codeMenu").hidden'), 'export menu opens');
  const hiveCode = await evaluate('document.getElementById("codeText").value');
  check(typeof hiveCode === 'string' && hiveCode.length > 10, 'menu shows a hive code');
  check(hiveCode.startsWith('h1.') && hiveCode.length < b64url(radHive).length, 'export code uses the shorter compact format');
  check(await evaluate('document.getElementById("codeText").readOnly'), 'the export code is read only');
  let exported = null;
  try { exported = decodeB64(hiveCode); } catch (e) { exported = null; }
  const ec = exported && Array.isArray(exported.cells) ? exported.cells[0] : null;
  check(ec && exported.cells.length === 1 && ec[2] === 'Rad' && ec[3] === 1 && ec[4] === 7 && ec[5] === 'GatherMul' && Math.abs(ec[6] - 1.2) < 1e-9 && ec[8] && ec[8][0] === 'Basic', 'the compact code holds the whole hive');
  await evaluate(`(() => { const el = document.getElementById('codePaste'); el.value = ${JSON.stringify(hiveCode)}; el.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('codeImport').click(); })()`);
  await sleep(250);
  check(await evaluate('document.getElementById("codeMenu").hidden && !!document.querySelector(\'g.cell[data-key="1:2"] image[href*="Rad"]\')'), 'the exported compact code imports back');
  await evaluate('document.getElementById("exportBtn").click()');
  await sleep(120);

  const lionCode = b64url({ v: 3, slots: 50, free: 0, cells: [[5, 2, 'Lion', 0, 3, null, null, null, null]] });
  await evaluate(`(() => { const el = document.getElementById('codePaste'); el.value = ${JSON.stringify(lionCode)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(150);
  check(await evaluate('!document.getElementById("codeMenu").hidden'), 'typing or pasting a code keeps the menu open');
  check((await evaluate('document.getElementById("codePaste").value')) === lionCode, 'the pasted code stays in the box');
  await evaluate('document.getElementById("codeImport").click()');
  await sleep(250);
  check(await evaluate('document.getElementById("codeMenu").hidden'), 'Import loads the pasted code and closes the menu');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="5:2"] image[href*="Lion"]\')'), 'the pasted hive is on the grid');
  check(!(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] image\')')), 'import replaces the previous hive');

  await evaluate('document.getElementById("exportBtn").click()');
  await sleep(120);
  const lionExported = decodeB64(await evaluate('document.getElementById("codeText").value'));
  check(lionExported.cells.length === 1 && lionExported.cells[0][2] === 'Lion' && lionExported.cells[0][4] === 3, 'reopening exports the imported hive (old code still accepted)');
  await evaluate(`(() => { const el = document.getElementById('codePaste'); el.value = ${JSON.stringify(b64url(radHive))}; document.getElementById('codeImport').click(); })()`);
  await sleep(250);
  check(await evaluate('document.getElementById("codeMenu").hidden'), 'the Import button closes the menu');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] image[href*="Rad"]\')'), 'the Import button loads the typed code');

  await evaluate('document.getElementById("exportBtn").click()');
  await sleep(100);
  await evaluate(`(() => {
    const code = ${JSON.stringify(lionCode)};
    try {
      Object.defineProperty(navigator.clipboard, 'readText', { configurable: true, value: function () { return Promise.resolve(code); } });
    } catch (e) {
      navigator.clipboard.readText = function () { return Promise.resolve(code); };
    }
  })()`);
  await evaluate('document.getElementById("codePasteBtn").click()');
  await sleep(250);
  check(await evaluate('!document.getElementById("codeMenu").hidden'), 'the Paste button only fills the box');
  check((await evaluate('document.getElementById("codePaste").value')) === lionCode, 'the Paste button reads the clipboard code');
  await evaluate('document.getElementById("codeImport").click()');
  await sleep(250);
  check(await evaluate('document.getElementById("codeMenu").hidden'), 'Import loads the clipboard code');
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="5:2"] image[href*="Lion"]\')'), 'the clipboard hive is on the grid');

  await evaluate('document.getElementById("exportBtn").click()');
  await sleep(100);
  await evaluate(`(() => { document.getElementById('codePaste').value = 'nonsense'; document.getElementById('codeImport').click(); })()`);
  await sleep(100);
  check(await evaluate('!document.getElementById("codeMenu").hidden'), 'an invalid code keeps the menu open');
  check((await evaluate('document.getElementById("codeStatus").textContent')).includes('not look'), 'an invalid code is reported');
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
  await sleep(100);
  check(await evaluate('document.getElementById("codeMenu").hidden'), 'Escape closes the menu');

  /* O. clicking away deselects the bee */
  section('O. deselect the bee');
  const deselectHive = {
    v: 3, slots: 50, free: 0,
    cells: [[1, 2, 'Basic', 0, 1, null, null, null, null]]
  };
  await navigate(BASE + '?deselect=1#h=' + b64url(deselectHive));
  await clickAt(await cellCenter('1:2'));
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] polygon[stroke="#a78bfa"]\')'), 'clicking a bee selects it');
  await clickAt(await cellCenter('1:2'));
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 0, 'clicking the selected bee again deselects it');
  await clickAt(await cellCenter('1:2'));
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] polygon[stroke="#a78bfa"]\')'), 'the bee can be selected again');
  await clickAt(await cellCenter('1:4'));
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 0, 'clicking an empty cell deselects the bee');
  await clickAt(await cellCenter('1:2'));
  check(await evaluate('!!document.querySelector(\'g.cell[data-key="1:2"] polygon[stroke="#a78bfa"]\')'), 'the bee can be selected again');
  await evaluate(`(() => { document.getElementById('hiveWrap').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); })()`);
  await sleep(80);
  check((await evaluate('document.querySelectorAll(\'g.cell polygon[stroke="#a78bfa"]\').length')) === 0, 'clicking the space around the hive deselects the bee');

  /* P. duplicate gifted bees stack */
  section('P. duplicate gifted bees stack');
  const giftStack = {
    v: 3, slots: 50, free: 0,
    cells: [
      [1, 2, 'Precise', 1, 1, null, null, null, null],
      [3, 2, 'Precise', 1, 1, null, null, null, null]
    ]
  };
  await navigate(BASE + '?giftstack=1#h=' + b64url(giftStack));
  await evaluate('document.querySelector(\'[data-tab="bonuses"]\').click()');
  await sleep(150);
  const bonusText = await evaluate('document.getElementById("bonusesBody").textContent');
  check(bonusText.includes('+6% Super-Crit Chance'), 'two gifted Precise bees stack to +6%');
  check(!bonusText.includes('+3% Super-Crit Chance'), 'the Precise bonus is no longer capped at +3%');

  /* Q. discovery rewards */
  section('Q. discovery rewards');
  await navigate(BASE + '?rewards=1');
  await evaluate('document.querySelector(\'.combo-tile[data-combo="HC111"]\').click()');
  await sleep(120);
  const rewardDetail = await evaluate('document.querySelector(".combo-detail").textContent');
  check(rewardDetail.includes('Discovery Reward: StarJelly'), 'new combo detail shows its discovery reward');
  check(await evaluate('!!document.querySelector(\'.combo-detail .combo-reward img[src*="assets/icons/rewards/StarJelly.png"]\')'), 'reward icon renders in the combo detail');
  await evaluate('document.querySelector(\'.combo-tile[data-combo="HC1"]\').click()');
  await sleep(120);
  const rewardDetail2 = await evaluate('document.querySelector(".combo-detail").textContent');
  check(rewardDetail2.includes('Discovery Reward: Stinger x5'), 'existing combos show their discovery reward too');

  /* R. responsive layout: hive on the right, menus stacked on the left */
  section('R. responsive layout');
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(BASE + '?responsive=1200');
  const resp = await evaluate(`(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const c = r('.center'), combos = r('.panel-combos'), bees = r('.panel-bees'), right = r('.panel-right');
    return {
      rightOfLeft: c.l >= Math.max(combos.r, bees.r, right.r) - 1,
      stacked: combos.b <= bees.t + 1 && bees.b <= right.t + 1,
      sticky: getComputedStyle(document.querySelector('.center')).position === 'sticky',
      overflow: document.documentElement.scrollWidth > innerWidth
    };
  })()`);
  check(resp.rightOfLeft, '1200px: hive column sits to the right of the stacked menus');
  check(resp.stacked, '1200px: combos, bees and details stack vertically on the left');
  check(resp.sticky, '1200px: hive column is sticky while the page scrolls');
  check(!resp.overflow, '1200px: no horizontal overflow');
  await evaluate('window.scrollTo(0, 600)');
  await sleep(200);
  const pinned = await evaluate('(() => { const r = document.querySelector(\'.hive-card\').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight && r.bottom > 0; })()');
  check(pinned, '1200px: hive stays in view after scrolling down the left stack');
  await send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(BASE + '?responsive=700');
  const phone = await evaluate(`(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const c = r('.center'), combos = r('.panel-combos'), right = r('.panel-right');
    return {
      hiveOnTop: c.top < combos.top && c.top < right.top,
      singleCol: Math.abs(c.left - combos.left) < 1 && Math.abs(combos.right - c.right) < 1,
      overflow: document.documentElement.scrollWidth > innerWidth
    };
  })()`);
  check(phone.hiveOnTop, '700px: hive comes first on a single column');
  check(phone.singleCol, '700px: everything is in one column');
  check(!phone.overflow, '700px: no horizontal overflow');
  const mobHead = await evaluate(`(() => {
    const vis = (s) => { const el = document.querySelector(s); if (!el) return false; const r = el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; };
    const b = document.querySelector('#mobileMenuBtn').getBoundingClientRect();
    return { menuBtn: vis('#mobileMenuBtn'), right: innerWidth - b.right < 24, optionsHidden: !vis('#optionsBtn'), pngHidden: !vis('#pngBtn'), helpHidden: !vis('.help-card') };
  })()`);
  check(mobHead.menuBtn && mobHead.right, '700px: three-line menu button sits at the top right');
  check(mobHead.optionsHidden && mobHead.pngHidden, '700px: header action buttons moved into the menu');
  check(mobHead.helpHidden, '700px: How combos work card moved out of the page into the menu');
  await evaluate('document.getElementById("mobileMenuBtn").click()');
  await sleep(120);
  const mobMenu = await evaluate(`(() => {
    const el = document.getElementById('mobileMenu');
    return { open: !el.hidden && getComputedStyle(el).display !== 'none', items: [...el.querySelectorAll('.mm-item')].map(b => b.textContent.trim()) };
  })()`);
  check(mobMenu.open && mobMenu.items.some(t => t.includes('Slot Swapper')) && mobMenu.items.some(t => t.includes('Download image')), 'mobile menu holds Slot Swapper / Free place / Export / Download / help');
  await evaluate('document.getElementById("mmHelp").click()');
  await sleep(150);
  const mobHelp = await evaluate(`(() => { const m = document.getElementById('helpMenu'); return { open: !m.hidden && getComputedStyle(m).display !== 'none', items: document.querySelectorAll('#helpBody li').length, menuClosed: document.getElementById('mobileMenu').hidden }; })()`);
  check(mobHelp.open && mobHelp.menuClosed && mobHelp.items === 14, 'mobile How combos work opens a popup with the instructions');
  await evaluate('document.getElementById("helpClose").click()');
  await sleep(80);
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await navigate(BASE + '?responsive=844');
  const land = await evaluate(`(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const c = r('.center'), combos = r('.panel-combos');
    const mb = document.querySelector('#mobileMenuBtn');
    const mr = mb.getBoundingClientRect();
    return {
      singleCol: Math.abs(c.left - combos.left) < 1 && Math.abs(c.right - combos.right) < 1,
      hiveOnTop: c.top < combos.top,
      menuBtn: getComputedStyle(mb).display !== 'none' && mr.width > 0 && innerWidth - mr.right < 24,
      overflow: document.documentElement.scrollWidth > innerWidth
    };
  })()`);
  check(land.singleCol && land.hiveOnTop && !land.overflow, '844x390 phone landscape keeps the mobile single-column layout');
  check(land.menuBtn, '844x390 phone landscape keeps the three-line menu');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });

  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  check(bad.length === 0, 'no failed requests' + (bad.length ? ': ' + bad.slice(0, 3).join(' | ') : ''));

  console.log(`\n${passes} passed, ${fails} failed`);
} catch (e) {
  console.error('ERROR', e);
  fails++;
} finally {
  try { ws && ws.close(); } catch {}
  chrome.kill();
  process.exit(fails ? 1 : 0);
}
