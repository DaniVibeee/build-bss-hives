(function () {
  'use strict';

  var D = window.BSS_DATA;
  var SD = window.BSS_STATS_DATA;
  var H = window.HiveCore;
  var HS = window.HiveStats;

  var SAVE_KEY = 'bss-hive-combos.saves.v1';
  var MAX_LEVEL = 25;

  var state = {
    slots: 50,
    cells: new Map(),
    combos: [],            // detected combos
    comboByKey: new Map(), // cell key -> detected combo
    globals: null,         // gifted hive multipliers, recomputed on each refresh
    brushBee: null,
    brushGifted: false,
    brushLevel: 1,
    eraser: false,
    armedCombo: null,
    selectedCombo: null,
    selectedKey: null,
    expandedCombo: null,
    altMode: false,
    freePlace: false,
    rarity: 'All',
    beeQuery: '',
    comboQuery: '',
    preview: null,
    dragPayload: null
  };

  var els = {};
  var faceEls = {};
  var rewardEls = {};
  var tintCache = new Map();
  var toastTimer = null;
  var drag = null;
  var paint = null;
  var refreshFrame = 0;
  var liveFrame = 0;
  var svgPt = null;
  var lastMouse = { x: 0, y: 0 };

  /* ---------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* The picker uses the colored face icon for each bee. */
  function faceHTML(name, cls) {
    return '<img class="bee-face' + (cls ? ' ' + cls : '') +
      '" src="assets/bees/color/' + name + '.webp" alt="" draggable="false">';
  }

  function key(col, up) { return col + ':' + up; }

  function clampLevel(v) {
    v = Math.round(Number(v) || 1);
    return Math.max(1, Math.min(MAX_LEVEL, v));
  }

  function newEntry(bee, gifted, level) {
    return {
      bee: bee,
      gifted: !!gifted,
      level: clampLevel(level || 1),
      mutation: null,
      alt: null
    };
  }

  function selectedEntry() {
    return state.selectedKey ? state.cells.get(state.selectedKey) || null : null;
  }

  function isEventBee(name) {
    var info = D.BEES[name];
    return !!info && info.rarity === 'Event';
  }

  function eventBeePresent(name, exceptKeys) {
    var skip = new Set(exceptKeys || []);
    var found = false;
    state.cells.forEach(function (v, k) {
      if (v.bee === name && !skip.has(k)) found = true;
    });
    return found;
  }

  function showNotice(title, html, beeNames) {
    els.noticeTitle.textContent = title;
    els.noticeText.innerHTML = html;
    els.noticeFaces.innerHTML = (beeNames || []).map(function (n) {
      return '<span class="notice-face">' + faceHTML(n) + '</span>';
    }).join('');
    els.notice.hidden = false;
    els.noticeOk.focus();
  }

  function hideNotice() {
    els.notice.hidden = true;
  }

  var effectCache = {};

  function effectLines(combo) {
    var raw = String(combo.effect || '');
    var cached = effectCache[raw];
    if (cached) return cached;
    var lines = raw
      .split('\n')
      .map(function (s) { return s.replace(/^\s*[•\-]\s*/, '').trim(); })
      .filter(Boolean);
    effectCache[raw] = lines;
    return lines;
  }

  function toast(msg, bad) {
    els.toast.textContent = msg;
    els.toast.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.className = 'toast'; }, 2400);
  }

  function cellFromEvent(e) {
    var svg = els.hive;
    var m = svg.getScreenCTM();
    if (!m) return null;
    if (!svgPt) svgPt = svg.createSVGPoint();
    svgPt.x = e.clientX;
    svgPt.y = e.clientY;
    var p = svgPt.matrixTransform(m.inverse());

    var best = null;
    var bestD = Infinity;
    var cells = H.visibleCells(state.slots);
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      var dx = c.x - p.x;
      var dy = c.y - p.y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = c; }
    }
    if (best && bestD > Math.pow(H.R * 1.15, 2)) return null;
    return best;
  }

  /* ---------------------------------------------------------------- render: bees */

  function renderBeeGrid() {
    var q = state.beeQuery.trim().toLowerCase();
    var list = D.BEE_NAMES.slice().sort(function (a, b) {
      var ra = D.RARITY_ORDER.indexOf(D.BEES[a].rarity);
      var rb = D.RARITY_ORDER.indexOf(D.BEES[b].rarity);
      return ra - rb || a.localeCompare(b);
    });

    var html = '';
    var shown = 0;
    list.forEach(function (name) {
      var info = D.BEES[name];
      if (state.rarity !== 'All' && info.rarity !== state.rarity) return;
      if (q && name.toLowerCase().indexOf(q) === -1) return;
      shown++;
      html += '<button type="button" class="bee-tile" data-bee="' + esc(name) + '" data-rarity="' + info.rarity +
        '" draggable="true" title="' + esc(info.rarity + ' bee') + '">' +
        faceHTML(name, 'bee-face-tile') +
        '<span class="bee-name">' + esc(name) + '</span></button>';
    });
    if (!shown) html = '<div class="empty-note" style="grid-column:1/-1">No bees match.</div>';

    els.beeGrid.innerHTML = html;
    els.beeCount.textContent = shown + ' / ' + D.BEE_NAMES.length;
    syncBeeSelection();
  }

  function syncBeeSelection() {
    var tiles = els.beeGrid.querySelectorAll('.bee-tile');
    for (var i = 0; i < tiles.length; i++) {
      tiles[i].classList.toggle('active', tiles[i].dataset.bee === state.brushBee);
    }
  }

  function selectBee(name) {
    if (state.altMode && state.selectedKey) {
      var entry = state.cells.get(state.selectedKey);
      if (entry) {
        entry.alt = newEntry(name, state.brushGifted, state.brushLevel);
        state.altMode = false;
        refresh();
        toast('Alternative set to ' + name + '.');
      }
      return;
    }
    state.altMode = false;

    state.brushBee = (state.brushBee === name) ? null : name;
    state.eraser = false;
    state.armedCombo = null;
    syncBeeSelection();
    renderComboSelection();
    renderHive();
    renderHint();
  }

  /* ---------------------------------------------------------------- render: combos */

  function rewardText(reward) {
    if (!reward || !reward.Type) return '';
    var amt = reward.Amount && reward.Amount > 1 ? ' x' + reward.Amount : '';
    return reward.Type + amt;
  }

  function rewardIconSrc(type) {
    return 'assets/icons/rewards/' + encodeURIComponent(type) + '.png';
  }

  function comboDetail(c) {
    var boosts = effectLines(c).map(function (line) {
      return '<div class="combo-boost">' + esc(line) + '</div>';
    }).join('');

    var mut = '';
    if (c.mutation && D.MUTATION_COLORS[c.mutation]) {
      mut = '<span class="combo-mut" style="background:' + D.MUTATION_COLORS[c.mutation] + '">' +
        esc(c.mutation) + ' mutation</span>';
    }

    var reward = '';
    if (c.reward && c.reward.Type) {
      reward = '<div class="combo-reward">' +
        '<img src="' + rewardIconSrc(c.reward.Type) + '" alt="" width="16" height="16">' +
        '<span>Discovery Reward: <b>' + esc(rewardText(c.reward)) + '</b></span>' +
        '</div>';
    }

    return '<div class="combo-detail" style="--combo-color:' + c.color + '">' +
      '<div class="combo-detail-top">' +
        '<div class="combo-detail-thumb">' + H.previewSVG(c, 12) + '</div>' +
        '<div class="combo-detail-text">' +
          '<b>' + esc(c.name) + '</b>' +
          '<span>' + c.id + '</span>' +
          '<span>' + esc(c.bees.join(' · ')) + '</span>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-sm" data-place="' + c.id + '">Place</button>' +
      '</div>' +
      '<div class="combo-boosts">' + boosts + '</div>' +
      mut +
      reward +
      '<p class="combo-detail-hint">Drag the tile onto the hive, or hit Place and tap a cell.</p>' +
    '</div>';
  }

  function comboPresent(id) {
    for (var i = 0; i < state.combos.length; i++) {
      if (state.combos[i].combo.id === id) return true;
    }
    return false;
  }

  function syncComboPresence() {
    var present = {};
    state.combos.forEach(function (found) { present[found.combo.id] = true; });
    var tiles = els.comboList.querySelectorAll('.combo-tile');
    for (var i = 0; i < tiles.length; i++) {
      tiles[i].classList.toggle('present', !!present[tiles[i].dataset.combo]);
    }
  }

  function renderComboList() {
    var q = state.comboQuery.trim().toLowerCase();
    var filtered = D.COMBOS.filter(function (c) {
      if (!q) return true;
      var hay = (c.name + ' ' + c.effect + ' ' + c.bees.join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var html = '';
    for (var i = 0; i < filtered.length; i += 3) {
      var row = filtered.slice(i, i + 3);

      row.forEach(function (c) {
        var active = c.id === state.armedCombo || c.id === state.selectedCombo || c.id === state.expandedCombo;
        var present = comboPresent(c.id);
        html += '<div class="combo-tile' + (active ? ' active' : '') + (present ? ' present' : '') +
          '" data-combo="' + c.id + '" draggable="true" style="--combo-color:' + c.color +
          '" title="' + esc(c.name + (present ? ' (already in the hive)' : '')) + '">' +
          H.previewSVG(c, 13) + '</div>';
      });

      if (state.expandedCombo && row.some(function (c) { return c.id === state.expandedCombo; })) {
        var exp = comboById(state.expandedCombo);
        if (exp) html += comboDetail(exp);
      }
    }

    if (!filtered.length) html = '<div class="empty-state">No combos match that search.</div>';

    var top = els.comboList.scrollTop;
    els.comboList.innerHTML = '<div class="combo-grid">' + html + '</div>';
    els.comboList.scrollTop = top;
    els.libraryCount.textContent = filtered.length;
    renderComboSelection();
  }

  function renderComboSelection() {
    var tiles = els.comboList.querySelectorAll('.combo-tile');
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      t.classList.toggle('active', t.dataset.combo === state.armedCombo ||
        t.dataset.combo === state.selectedCombo || t.dataset.combo === state.expandedCombo);
    }
  }

  function comboById(id) {
    for (var i = 0; i < D.COMBOS.length; i++) if (D.COMBOS[i].id === id) return D.COMBOS[i];
    return null;
  }

  function armCombo(id) {
    var c = comboById(id);
    if (!c) return;

    if (state.armedCombo === id) {
      state.armedCombo = null;
    } else {
      state.armedCombo = id;
    }

    state.brushBee = null;
    state.eraser = false;
    state.altMode = false;
    state.preview = null;
    renderGhost();
    syncBeeSelection();
    renderComboSelection();
    renderHive();
    renderHint();
    if (state.armedCombo) {
      if (comboPresent(id) && !state.freePlace) {
        toast(c.name + ' is already in this hive, so it will not count twice. Tap a cell to place its bees.');
      } else if (comboPresent(id)) {
        toast('Tap a cell to place another ' + c.name + '. Esc cancels.');
      } else {
        toast('Tap a hive cell to place ' + c.name + '. Esc cancels.');
      }
    }
  }

  /* ---------------------------------------------------------------- render: hive */

  function tintFilter(bee) {
    var info = D.BEES[bee];
    if (!info) return '';
    if (info.fc === '20,20,23') return ' filter="url(#tint-dark)"';
    if (info.fc === '243,73,45') return ' filter="url(#tint-red)"';
    if (info.fc === '59,142,209') return ' filter="url(#tint-blue)"';
    return '';
  }

  function levelColor(entry) {
    if (entry.mutation) {
      var m = mutationDef(entry.mutation.id);
      if (m) {
        return D.MUTATION_COLORS[m.name] || D.MUTATION_COLORS[m.group] || '#8b5cf6';
      }
    }
    return '#f2f6ff';
  }

  function levelSVG(x, y, entry) {
    if (entry.level <= 1 && !entry.mutation) return '';
    var fs = H.R * 0.44;
    return '<text x="' + (x - H.R * 0.47).toFixed(1) + '" y="' + (y + H.R * 0.04).toFixed(1) +
      '" text-anchor="middle" dominant-baseline="central" font-size="' + fs.toFixed(1) +
      '" font-weight="800" font-family="ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"' +
      ' fill="' + levelColor(entry) + '" stroke="#0b0f16" stroke-width="' + (H.R * 0.1).toFixed(1) +
      '" paint-order="stroke" stroke-linejoin="round">' + entry.level + '</text>';
  }

  function badgesSVG(x, y, entry) {
    var s = '';
    var size = H.R * 0.54;

    if (entry.alt) {
      var ax = x + H.R * 0.54;
      var ay = y + H.R * 0.56;
      s += '<g pointer-events="none">' +
        '<rect x="' + (ax - size / 2).toFixed(1) + '" y="' + (ay - size / 2).toFixed(1) +
        '" width="' + size.toFixed(1) + '" height="' + size.toFixed(1) + '" rx="' + (size * 0.28).toFixed(1) +
        '" fill="#0b0f16" stroke="#000" stroke-width="1.4"/>' +
        '<image href="assets/bees/' + entry.alt.bee + '.png" x="' + (ax - size / 2 + 1.2).toFixed(1) +
        '" y="' + (ay - size / 2 + 1.2).toFixed(1) + '" width="' + (size - 2.4).toFixed(1) +
        '" height="' + (size - 2.4).toFixed(1) + '"' + tintFilter(entry.alt.bee) + '/>' +
        '</g>';
    }

    return s;
  }

  function renderHive() {
    var b = H.boundsForCount(state.slots);
    var svg = els.hive;
    svg.setAttribute('viewBox', b.x.toFixed(1) + ' ' + b.y.toFixed(1) + ' ' + b.w.toFixed(1) + ' ' + b.h.toFixed(1));

    var out = '';
    out += '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h +
      '" rx="16" fill="url(#plateGrad)" stroke="#4d3a23" stroke-width="2"/>';

    var cells = H.visibleCells(state.slots);
    cells.forEach(function (c) {
      var k = key(c.col, c.up);
      var entry = state.cells.get(k);
      var selected = state.selectedKey === k;
      var chosen = !!state.brushBee && !!entry && entry.bee === state.brushBee;

      out += '<g class="cell' + (entry ? ' filled' : ' empty') + '" data-key="' + k + '" data-col="' + c.col + '" data-up="' + c.up + '">';
      if (entry) {
        out += H.cellSVG(c.x, c.y, H.R, entry.bee, entry.gifted, null);
        out += badgesSVG(c.x, c.y, entry);
        out += levelSVG(c.x, c.y, entry);
      } else {
        out += '<polygon class="empty-hex" points="' + H.hexPoints(c.x, c.y, H.R) +
          '" fill="#3f2f1c" stroke="#745536" stroke-width="1.6"/>';
        out += '<polygon points="' + H.hexPoints(c.x, c.y, H.R * 0.72) +
          '" fill="none" stroke="#58422a" stroke-width="1"/>';
      }
      if (selected || chosen) {
        out += '<polygon points="' + H.hexPoints(c.x, c.y, H.R + 2.5) +
          '" fill="none" stroke="#a78bfa" stroke-width="2.4" stroke-dasharray="6 4"/>';
      }
      out += '<polygon class="cell-hit" points="' + H.hexPoints(c.x, c.y, H.R) + '" fill="transparent"/>';
      out += '</g>';
    });

    state.combos.forEach(function (found) {
      var color = found.combo.color;
      var isSel = state.selectedCombo === found.combo.id;
      out += '<g class="combo-outline" data-combo="' + found.combo.id + '" pointer-events="none">' +
        H.outlinePathSVG(found.cells, color, H.R) + '</g>';
      if (isSel) {
        out += '<g pointer-events="none" opacity="0.5">' +
          H.outlineEdges(found.cells, H.R).map(function (e) {
            return '<line x1="' + e.x1 + '" y1="' + e.y1 + '" x2="' + e.x2 + '" y2="' + e.y2 +
              '" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>';
          }).join('') + '</g>';
      }
    });

    out += '<g id="ghostLayer" pointer-events="none"></g>';

    svg.innerHTML = out;
    renderGhost();
    renderHint();
  }

  function renderGhost() {
    var layer = $('ghostLayer');
    if (!layer) return;
    var p = state.preview;

    if (!p) {
      layer.innerHTML = '';
      els.ghostLabel.style.display = 'none';
      return;
    }

    var color = p.valid ? (p.color || '#a78bfa') : '#f0506e';
    var s = '';

    if (p.bee) {
      s += '<g opacity="' + (p.valid ? '0.85' : '0.55') + '">' +
        H.cellSVG(p.cells[0].x, p.cells[0].y, H.R, p.bee, p.gifted, null) + '</g>';
    } else {
      p.cells.forEach(function (c) {
        var hot = p.replaces && p.replaces.indexOf(key(c.col, c.up)) !== -1;
        var stroke = hot ? '#ffb000' : color;
        s += '<polygon points="' + H.hexPoints(c.x, c.y, H.R - 1) + '" fill="' + stroke +
          '" fill-opacity="0.16" stroke="' + stroke + '" stroke-width="2.4" stroke-dasharray="7 5"/>';
      });
      s += '<g opacity="0.55">';
      p.cells.forEach(function (c, i) {
        var bee = p.bees ? p.bees[i] : null;
        if (bee) s += H.cellSVG(c.x, c.y, H.R, bee, p.gifteds ? p.gifteds[i] : false, null);
      });
      s += '</g>';
    }

    layer.innerHTML = s;

    els.ghostLabel.textContent = p.label || '';
    els.ghostLabel.className = 'ghost-label' + (p.valid ? '' : ' bad');
    els.ghostLabel.style.display = 'block';
    els.ghostLabel.style.left = (lastMouse.x + 16) + 'px';
    els.ghostLabel.style.top = (lastMouse.y + 18) + 'px';
  }

  function renderHint() {
    var text = state.freePlace
      ? 'Free place on - unlimited event bees and combo copies.'
      : 'Drag a combo in from the left, or place bees by hand.';
    var cls = '';

    if (state.altMode) {
      text = 'Pick a bee from the Bees panel to use as the alternative. Esc cancels.';
      cls = 'armed';
    } else if (state.armedCombo) {
      var c = comboById(state.armedCombo);
      text = 'Placing ' + (c ? c.name : 'combo') + ' - tap a cell. Esc cancels.';
      cls = 'armed';
    } else if (state.eraser) {
      text = 'Eraser on - tap a cell to remove its bee.';
      cls = 'armed';
    } else if (state.brushBee) {
      text = 'Painting ' + state.brushBee + (state.brushGifted ? ' (gifted)' : '') +
        ' at level ' + state.brushLevel + ' - tap cells. Esc cancels.';
      cls = 'armed';
    }

    els.hiveHint.innerHTML = cls ? '<span class="armed">' + esc(text) + '</span>' : esc(text);

    var filled = visibleEntries().length;
    var hidden = 0;
    state.cells.forEach(function (v, k) {
      var c = H.parseKey(k);
      if (!H.validCell(c.col, c.up, state.slots)) hidden++;
    });
    els.hiveCounts.textContent = filled + '/' + state.slots + ' bees · ' + state.combos.length + ' combos' +
      (hidden ? ' · ' + hidden + ' hidden' : '');
  }

  /* ---------------------------------------------------------------- state ops */

  function visibleEntries() {
    var out = [];
    state.cells.forEach(function (entry, k) {
      var c = H.parseKey(k);
      if (H.validCell(c.col, c.up, state.slots)) out.push({ key: k, entry: entry, col: c.col, up: c.up });
    });
    return out;
  }

  function refresh() {
    if (refreshFrame) {
      cancelAnimationFrame(refreshFrame);
      refreshFrame = 0;
    }
    var detectEntries = new Map();
    state.cells.forEach(function (v, k) {
      var def = v.mutation ? mutationDef(v.mutation.id) : null;
      detectEntries.set(k, {
        bee: v.bee,
        gifted: v.gifted,
        mutGroup: def ? def.group : null
      });
    });
    state.combos = H.detect(detectEntries, state.slots, state.freePlace);

    state.comboByKey = new Map();
    state.combos.forEach(function (found) {
      found.keys.forEach(function (k) { state.comboByKey.set(k, found); });
    });

    if (liveFrame) {
      cancelAnimationFrame(liveFrame);
      liveFrame = 0;
    }
    renderHive();
    var entries = allEntries();
    var h = HS.hive(entries);
    state.globals = h.globals;
    renderStats(h);
    renderBonuses(h);
    renderBeeTab(h.globals);
    syncComboPresence();
  }

  /* Paint drags can move many cells per frame; render them once. */
  function scheduleRefresh() {
    if (refreshFrame) return;
    refreshFrame = requestAnimationFrame(function () {
      refreshFrame = 0;
      refresh();
    });
  }

  function setBee(cell, beeName) {
    var name = beeName || state.brushBee;
    if (!name) return false;
    var k = key(cell.col, cell.up);

    if (!state.freePlace && isEventBee(name) && eventBeePresent(name, [k])) {
      showNotice('Event bee already placed',
        '<b>' + esc(name) + '</b> is already in this hive. Event bees can only be placed once, so it was not placed again.',
        [name]);
      return false;
    }

    state.cells.set(k, newEntry(name, state.brushGifted, state.brushLevel));
    return true;
  }

  function placeBee(cell, beeName) {
    if (!setBee(cell, beeName)) return false;
    refresh();
    return true;
  }

  function removeBee(cell) {
    var k = key(cell.col, cell.up);
    if (!state.cells.delete(k)) return false;
    if (state.selectedKey === k) state.selectedKey = null;
    return true;
  }

  function clearCell(cell) {
    if (removeBee(cell)) refresh();
  }

  function applyCombo(combo, placement) {
    var existed = comboPresent(combo.id);
    var overwritten = {};
    placement.cells.forEach(function (c) { overwritten[key(c.col, c.up)] = true; });

    var skipped = [];
    var placedEvents = {};

    placement.cells.forEach(function (c, i) {
      var slot = combo.slots[i];

      if (isEventBee(slot.bee) && !state.freePlace) {
        var duplicate = placedEvents[slot.bee] || eventBeePresent(slot.bee, Object.keys(overwritten));
        if (duplicate) {
          if (skipped.indexOf(slot.bee) === -1) skipped.push(slot.bee);
          return;
        }
        placedEvents[slot.bee] = true;
      }

      var placedEntry = newEntry(slot.bee, slot.gifted, state.brushLevel);
      if (combo.mutation) {
        var requiredMut = defaultMutationForGroup(combo.mutation, placedEntry.level);
        if (requiredMut) placedEntry.mutation = requiredMut;
      }
      state.cells.set(key(c.col, c.up), placedEntry);
    });

    state.preview = null;
    refresh();

    if (skipped.length) {
      var plural = skipped.length > 1;
      var msg = '<b>' + skipped.map(esc).join(', ') + '</b> ' + (plural ? 'are' : 'is') +
        ' already in this hive. Event bees can only be placed once, so this combo was placed without ' +
        (plural ? 'them' : 'it') + '.';
      if (existed) {
        msg += '<br>This combo is already in the hive, so the extra copy will not count.';
      }
      showNotice('Event bee' + (plural ? 's' : '') + ' left out', msg, skipped);
    } else if (existed && !state.freePlace) {
      toast('Bees placed. ' + combo.name + ' is already in this hive, so it will not count twice.');
    } else {
      toast('Placed ' + combo.name + '.');
    }
  }

  /* Pick the slot nearest the combo's centre. That slot is pinned under the
     cursor, so the preview follows the pointer instead of jumping between
     equally-close translations. */
  var anchorCache = {};

  function anchorIndex(combo) {
    if (anchorCache[combo.id] !== undefined) return anchorCache[combo.id];

    var n = combo.slots.length;
    var sc = 0;
    var su = 0;
    combo.slots.forEach(function (s) {
      sc += s.c;
      su += H.upOf(s.c, s.r);
    });
    sc /= n;
    su /= n;

    var best = 0;
    var bestD = Infinity;
    combo.slots.forEach(function (s, i) {
      var d = Math.pow(s.c - sc, 2) + Math.pow(H.upOf(s.c, s.r) - su, 2);
      if (d < bestD) { bestD = d; best = i; }
    });

    anchorCache[combo.id] = best;
    return best;
  }

  /* Pin the combo to the cursor: choose the in-bounds translation whose anchor
     cell is closest to the hovered cell. It never hunts for a free spot, so the
     preview cannot jump elsewhere; overlapping cells are replaced. */
  function bestPlacement(combo, target) {
    var placements = H.placementsFor(combo, state.slots);
    var anchor = anchorIndex(combo);
    var best = null;
    var bestD = Infinity;

    for (var i = 0; i < placements.length; i++) {
      var cells = placements[i].cells;
      var a = cells[anchor];
      var dx = a.x - target.x;
      var dy = a.y - target.y;
      var d = dx * dx + dy * dy;

      if (d < bestD) { bestD = d; best = placements[i]; }
    }

    return best;
  }

  function replacedKeys(cells) {
    return cells
      .map(function (c) { return key(c.col, c.up); })
      .filter(function (k) { return state.cells.has(k); });
  }

  function previewCombo(combo, target) {
    var placement = bestPlacement(combo, target);
    if (!placement) {
      state.preview = null;
      renderGhost();
      return null;
    }

    var replaced = replacedKeys(placement.cells);

    state.preview = {
      cells: placement.cells,
      valid: true,
      color: combo.color,
      replaces: replaced,
      bees: combo.slots.map(function (s) { return s.bee; }),
      gifteds: combo.slots.map(function (s) { return !!s.gifted; }),
      label: combo.name + (replaced.length
        ? ' · replaces ' + replaced.length + ' bee' + (replaced.length === 1 ? '' : 's')
        : '')
    };
    renderGhost();
    return placement;
  }

  /* ---------------------------------------------------------------- drag inside hive */

  function dragDestination(startCell, targetCell) {
    var dc = targetCell.col - startCell.col;
    var du = targetCell.up - startCell.up;
    if (!dc && !du) return null;
    if (!H.validCell(targetCell.col, targetCell.up, state.slots)) return null;

    var dk = key(targetCell.col, targetCell.up);
    if (state.cells.has(dk)) return null;          // do not flatten another bee
    if (state.comboByKey.has(dk)) return null;     // cannot combine with a combo
    return {
      cell: { col: targetCell.col, up: targetCell.up, x: H.xOf(targetCell.col), y: H.yOf(targetCell.up) }
    };
  }

  function beginHiveDrag(e, cell) {
    drag = {
      key: key(cell.col, cell.up),
      start: cell,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      dest: null
    };
    try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }

  function moveHiveDrag(e) {
    if (!drag) return;
    var cell = cellFromEvent(e);
    if (!cell) { state.preview = null; renderGhost(); return; }

    var dist = Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY);
    if (!drag.moved) {
      if (dist < 4) return;
      drag.moved = true;
    }

    var dest = dragDestination(drag.start, cell);
    drag.dest = dest;

    if (!dest) {
      state.preview = {
        cells: [{ col: cell.col, up: cell.up, x: H.xOf(cell.col), y: H.yOf(cell.up) }],
        valid: false,
        color: '#8b5cf6',
        label: 'No room'
      };
      renderGhost();
      return;
    }

    var entry = state.cells.get(drag.key);
    state.preview = {
      cells: [dest.cell],
      valid: true,
      color: '#8b5cf6',
      bees: [entry ? entry.bee : ''],
      gifteds: [entry ? entry.gifted : false],
      label: 'Move bee'
    };
    renderGhost();
  }

  function endHiveDrag(e) {
    if (!drag) return;
    var d = drag;
    drag = null;
    try { els.hive.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    if (d.moved && d.dest) {
      var entry = state.cells.get(d.key);
      if (entry) {
        var targetKey = key(d.dest.cell.col, d.dest.cell.up);
        state.cells.delete(d.key);
        state.cells.set(targetKey, entry);
        if (state.selectedKey === d.key) state.selectedKey = targetKey;
      }
      state.preview = null;
      refresh();
      return;
    }

    state.preview = null;
    if (!d.moved) handleCellClick(d.start);
    renderGhost();
  }

  function deselectBee() {
    if (!state.selectedKey && !state.selectedCombo) return false;
    state.selectedKey = null;
    state.selectedCombo = null;
    renderComboSelection();
    renderHive();
    renderBeeTab();
    return true;
  }

  function handleCellClick(cell) {
    if (state.eraser) { clearCell(cell); return; }
    if (state.brushBee) { placeBee(cell); return; }

    var k = key(cell.col, cell.up);
    if (!state.cells.has(k)) {
      deselectBee();
      showTab('bee');
      return;
    }

    if (state.selectedKey === k) {
      deselectBee();
      showTab('bee');
      return;
    }

    state.selectedKey = k;
    var found = state.comboByKey.get(k);
    state.selectedCombo = found ? found.combo.id : null;
    renderComboSelection();
    renderHive();
    renderBeeTab();
    showTab('bee');
  }

  /* ---------------------------------------------------------------- pointer wiring */

  function onPointerDown(e) {
    lastMouse.x = e.clientX;
    lastMouse.y = e.clientY;
    var cell = cellFromEvent(e);
    if (!cell) {
      if (e.button === 0) deselectBee();
      return;
    }

    /* Hold the right button and drag to erase, the way the left button paints. */
    if (e.button === 2) {
      clearCell(cell);
      paint = { col: cell.col, up: cell.up, erase: true };
      try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }

    if (e.button !== 0) return;

    if (state.armedCombo) {
      var combo = comboById(state.armedCombo);
      var placement = combo ? bestPlacement(combo, cell) : null;
      if (combo && placement) {
        applyCombo(combo, placement);
        state.armedCombo = null;
        renderComboSelection();
      } else {
        toast('No room for that combo here.', true);
      }
      return;
    }

    if (state.brushBee) {
      if (!placeBee(cell)) return;
      paint = { col: cell.col, up: cell.up };
      try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }

    if (state.eraser) {
      clearCell(cell);
      paint = { col: cell.col, up: cell.up, erase: true };
      try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }

    if (!state.cells.has(key(cell.col, cell.up))) {
      deselectBee();
      return;
    }

    beginHiveDrag(e, cell);
  }

  function onPointerMove(e) {
    lastMouse.x = e.clientX;
    lastMouse.y = e.clientY;

    if (paint) {
      var pc = cellFromEvent(e);
      if (pc && (pc.col !== paint.col || pc.up !== paint.up)) {
        paint.col = pc.col;
        paint.up = pc.up;
        if (paint.erase) removeBee(pc);
        else if (!setBee(pc)) paint = null;
        scheduleRefresh();
      }
      return;
    }

    if (drag) { moveHiveDrag(e); return; }

    if (state.armedCombo) {
      var combo = comboById(state.armedCombo);
      var cell = cellFromEvent(e);
      if (combo && cell) previewCombo(combo, cell);
      else { state.preview = null; renderGhost(); }
    }
  }

  function onPointerUp(e) {
    if (paint) { paint = null; try { els.hive.releasePointerCapture(e.pointerId); } catch (err) {} return; }
    endHiveDrag(e);
  }

  /* ---------------------------------------------------------------- drag & drop from panels */

  function onDragStart(e) {
    var tile = e.target.closest ? e.target.closest('.bee-tile') : null;
    if (tile) {
      state.dragPayload = { type: 'bee', bee: tile.dataset.bee };
      e.dataTransfer.setData('text/plain', 'bee:' + tile.dataset.bee);
      e.dataTransfer.effectAllowed = 'copy';
      return;
    }
    var card = e.target.closest ? e.target.closest('.combo-tile') : null;
    if (card) {
      state.dragPayload = { type: 'combo', id: card.dataset.combo };
      e.dataTransfer.setData('text/plain', 'combo:' + card.dataset.combo);
      e.dataTransfer.effectAllowed = 'copy';
    }
  }

  function onDragOver(e) {
    if (!state.dragPayload) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    lastMouse.x = e.clientX;
    lastMouse.y = e.clientY;

    var cell = cellFromEvent(e);
    if (!cell) { state.preview = null; renderGhost(); return; }

    if (state.dragPayload.type === 'bee') {
      var blocked = !state.freePlace && isEventBee(state.dragPayload.bee) && eventBeePresent(state.dragPayload.bee, [key(cell.col, cell.up)]);
      state.preview = {
        cells: [cell],
        valid: !blocked,
        bee: state.dragPayload.bee,
        gifted: state.brushGifted,
        label: blocked ? 'Already in hive' : state.dragPayload.bee
      };
      renderGhost();
    } else {
      var combo = comboById(state.dragPayload.id);
      if (combo) previewCombo(combo, cell);
    }
  }

  function onDrop(e) {
    if (!state.dragPayload) return;
    e.preventDefault();
    var payload = state.dragPayload;
    state.dragPayload = null;

    var cell = cellFromEvent(e);
    if (!cell) { state.preview = null; renderGhost(); return; }

    if (payload.type === 'bee') {
      state.preview = null;
      placeBee(cell, payload.bee);
      renderGhost();
      return;
    }

    var combo = comboById(payload.id);
    var placement = combo ? bestPlacement(combo, cell) : null;
    if (combo && placement) {
      applyCombo(combo, placement);
    } else {
      state.preview = null;
      renderGhost();
      toast('No room for that combo here.', true);
    }
  }

  /* ---------------------------------------------------------------- stats */

  /* ---------------------------------------------------------------- stats / bee / bonuses */

  function mutIcon(m) {
    var name = (m.group === 'Convert Rate') ? 'ConvertAmount' : m.group.replace(/\s+/g, '');
    return 'assets/icons/mutations/' + name + '.webp';
  }

  function mutationDisplay(m, v) {
    if (m.op === 'Mul') return '+' + Math.round((v - 1) * 100) + '% ' + m.name;
    if (m.step < 0.1) return '+' + Math.round(v * 100) + '% ' + m.name;
    return '+' + (Math.round(v * 100) / 100) + ' ' + m.name;
  }

  function beeStatRows(entry, s) {
    var rows = [
      ['Gather', s.gather.white + ' white, ' + s.gather.red + ' red, ' + s.gather.blue + ' blue'],
      ['Convert', HS.format(s.convert)],
      ['Attack', HS.format(s.attack)],
      ['Energy', isFinite(s.energy) ? HS.format(s.energy) : 'Unlimited'],
      ['Speed', HS.format(s.speed)]
    ];
    if (s.instant > 0) rows.push(['Instant conversion', Math.round(s.instant * 100) + '%']);
    return rows;
  }

  function statsRowsHTML(rows) {
    return rows.map(function (r) {
      return '<div class="stat-row"><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
    }).join('');
  }

  function updateBeeLive(entry) {
    var def = entry.mutation ? mutationDef(entry.mutation.id) : null;
    var label = $('mutValue');
    if (label) label.textContent = def ? 'Mutation: ' + mutationDisplay(def, entry.mutation.value) : 'Mutation';

    var box = $('beeStats');
    if (box) {
      var s = HS.perBee(entry, globalPerks());
      if (s) box.innerHTML = statsRowsHTML(beeStatRows(entry, s));
    }

    if (!liveFrame) {
      liveFrame = requestAnimationFrame(function () {
        liveFrame = 0;
        renderHive();
        renderStats();
        renderBonuses();
      });
    }
  }

  function mutationDef(id) {
    for (var i = 0; i < SD.MUTATIONS.length; i++) if (SD.MUTATIONS[i].id === id) return SD.MUTATIONS[i];
    return null;
  }

  function clampMutation(entry) {
    if (!entry.mutation) return;
    var m = mutationDef(entry.mutation.id);
    if (!m) { entry.mutation = null; return; }
    var range = HS.mutationRange(m, entry.level);
    entry.mutation.value = Math.min(range.max, Math.max(range.min, entry.mutation.value));
  }

  function defaultMutationForGroup(group, level) {
    var defs = SD.MUTATIONS.filter(function (m) { return m.group === group; });
    if (!defs.length) return null;
    var def = null;
    for (var i = 0; i < defs.length; i++) {
      if (defs[i].op === 'Mul') { def = defs[i]; break; }
    }
    if (!def) def = defs[0];
    var range = HS.mutationRange(def, level);
    return { id: def.id, value: range.min };
  }

  function allEntries() {
    return visibleEntries().map(function (e) { return e.entry; });
  }

  function globalPerks() {
    return state.globals || HS.globals(HS.bonuses(allEntries()));
  }

  function renderStats(h) {
    h = h || HS.hive(allEntries());

    if (!h.count) {
      els.statsBody.innerHTML = '<div class="empty-state">Place a bee to see hive stats.</div>';
      return;
    }

    var rarityText = D.RARITY_ORDER
      .filter(function (r) { return h.rarities[r]; })
      .map(function (r) { return h.rarities[r] + ' ' + r; })
      .join(', ');

    var rows = [
      ['Bees', h.count + ' / ' + state.slots],
      ['Gifted', h.gifted + ' (' + h.giftedTypes + ' ' + (h.giftedTypes === 1 ? 'type' : 'types') + ')'],
      ['Average level', HS.format(h.averageLevel)],
      ['Colors', h.colors.Red + ' red, ' + h.colors.Blue + ' blue, ' + h.colors.None + ' white'],
      ['Rarities', rarityText || '—'],
      ['White gather /s', HS.format(h.totals.white)],
      ['Red gather /s', HS.format(h.totals.red)],
      ['Blue gather /s', HS.format(h.totals.blue)],
      ['Convert /s', HS.format(h.totals.convert)],
      ['Convert at hive /s', HS.format(h.totals.convertAtHive)],
      ['Total attack', HS.format(h.totals.attack)]
    ];

    els.statsBody.innerHTML = '<div class="section-label"><span>Hive stats</span><span>' + h.count + '/' + state.slots + '</span></div>' +
      '<dl class="stat-list">' + rows.map(function (r) {
        return '<div class="stat-row"><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
      }).join('') + '</dl>';
  }

  function renderBonuses(h) {
    h = h || HS.hive(allEntries());
    var html = '';

    html += '<div class="section-label"><span>Gifted hive bonuses</span><span>' + h.bonuses.length + '</span></div>';

    if (!h.bonuses.length) {
      html += '<div class="empty-state">Mark a bee as gifted to see its hive bonus.</div>';
    } else {
      html += '<ul class="bonus-list">' + h.bonuses.map(function (b) {
        var faces = b.from.slice(0, 3).map(function (name) {
          return '<span class="bonus-face">' + faceHTML(name, 'bee-face-xs') + '</span>';
        }).join('');
        return '<li class="bonus-item" title="' + esc(b.from.join(', ')) + '">' +
          '<span class="bonus-faces">' + faces + '</span>' +
          '<span><b>' + esc(HS.bonusValue(b)) + '</b> ' + esc(b.label) + '</span>' +
          '</li>';
      }).join('') + '</ul>';
    }

    html += '<div class="section-label"><span>Combo bonuses</span><span>' + state.combos.length + '</span></div>';

    if (!state.combos.length) {
      html += '<div class="empty-state">No combos detected yet.<br>Drag one in from the combo library.</div>';
    } else {
      html += '<div class="active-combos">';
      state.combos.forEach(function (found) {
        var c = found.combo;
        var lines = effectLines(c).map(function (l) { return esc(l); }).join('<br>');
        html += '<div class="active-combo" style="--combo-color:' + c.color + '">' +
          '<div class="active-combo-top">' +
            '<b>' + esc(c.name) + '</b>' +
            '<span>' + c.size + ' bee' + (c.size === 1 ? '' : 's') + '</span>' +
          '</div>' +
          '<p>' + lines + '</p>' +
          '</div>';
      });
      html += '</div>';
    }

    els.bonusesBody.innerHTML = html;
  }

  var beeTabEmpty = false;

  function renderBeeTab(globals) {
    var entry = selectedEntry();

    if (!entry) {
      if (!beeTabEmpty) {
        els.beeBody.innerHTML = '<div class="empty-state">Select a bee in the hive to edit its level, gifted flag and mutation.</div>';
        beeTabEmpty = true;
      }
      return;
    }
    beeTabEmpty = false;

    var info = D.BEES[entry.bee];
    var line = SD.BEE_STATS[entry.bee];
    if (!info || !line) {
      els.beeBody.innerHTML = '<div class="empty-state">Unknown bee.</div>';
      return;
    }

    clampMutation(entry);

    var s = HS.perBee(entry, globals || globalPerks());
    var def = entry.mutation ? mutationDef(entry.mutation.id) : null;
    var range = def ? HS.mutationRange(def, entry.level) : null;

    var muts = SD.MUTATIONS.map(function (m) {
      var active = entry.mutation && entry.mutation.id === m.id;
      var flat = (m.op === 'Add' && m.step >= 0.1);
      return '<button type="button" class="choice' + (active ? ' active' : '') + '" data-mut="' + m.id +
        '" aria-pressed="' + (active ? 'true' : 'false') + '" title="' + esc(m.name + (flat ? ' (flat)' : ' (%)')) + '">' +
        '<img src="' + mutIcon(m) + '" alt="" width="26" height="26">' +
        '<span>' + (flat ? '+' : '%') + '</span></button>';
    }).join('');

    var slider = '';
    if (def && range) {
      slider = '<input type="range" id="mutSlider" class="mut-slider" min="' + range.min + '" max="' + range.max +
        '" step="' + range.step + '" value="' + entry.mutation.value + '"' +
        (range.min === range.max ? ' disabled' : '') + '>';
    }

    var altRow = '';
    if (entry.alt) {
      altRow = '<div class="field-row">' +
        '<span class="field-label">Alternative</span>' +
        '<span style="display:flex;align-items:center;gap:6px;font-size:11.5px">' +
          faceHTML(entry.alt.bee, 'bee-face-sm') +
          esc(entry.alt.bee) +
          ' <button type="button" class="icon-btn danger" data-act="remove-alt" title="Remove alternative">×</button>' +
        '</span></div>';
    }

    var rows = beeStatRows(entry, s);

    els.beeBody.innerHTML =
      '<div class="bee-editor">' +
        '<div class="bee-head">' +
          '<span class="bee-avatar">' + faceHTML(entry.bee, 'bee-face-lg') + '</span>' +
          '<span class="bee-title"><b>' + esc(entry.bee) + ' Bee</b>' +
            '<span>' + esc(info.rarity) + ', ' + esc(line.color === 'None' ? 'Colorless' : line.color) + '</span></span>' +
          '<button type="button" class="icon-btn danger" data-act="delete" title="Remove bee">' +
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>' +
          '</button>' +
          '<button type="button" class="icon-btn" data-act="close" title="Deselect">×</button>' +
        '</div>' +

        '<button type="button" class="link-btn" data-act="alt">+ Add alternative bee</button>' +
        altRow +

        '<div class="field-row">' +
          '<label class="check"><input type="checkbox" id="beeGifted"' + (entry.gifted ? ' checked' : '') + '> Gifted</label>' +
          '<label class="level-field">Level <span class="stepper">' +
            '<input class="input input-sm" id="beeLevel" type="number" min="1" max="25" value="' + entry.level + '" aria-label="Bee level">' +
            '<span class="stepper-btns">' +
              '<button type="button" data-bee-step="1" aria-label="Increase level"><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5 5 1 9 5"/></svg></button>' +
              '<button type="button" data-bee-step="-1" aria-label="Decrease level"><svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1 5 5 9 1"/></svg></button>' +
            '</span>' +
          '</span></label>' +
        '</div>' +

        '<div class="bonus-line">Gifted hive bonus: <b>' + esc(line.giftedDesc) + '</b></div>' +

        '<div class="section-label"><span id="mutValue">' +
          (def ? esc('Mutation: ' + mutationDisplay(def, entry.mutation.value)) : 'Mutation') +
        '</span></div>' +
        '<div class="choice-grid">' + muts + '</div>' +
        slider +

        '<div class="section-label"><span>Bee stats</span><span>lvl ' + entry.level + '</span></div>' +
        '<dl class="stat-list" id="beeStats">' + statsRowsHTML(rows) + '</dl>' +
        '<p class="bee-note">Stats include level scaling, gifted x1.5 and this bee\'s mutation. Hive-wide gifted bonuses are applied too.</p>' +
      '</div>';
  }

  function showTab(tab) {
    var buttons = els.sideTabs.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', buttons[i].dataset.tab === tab);
    }
    $('beePane').hidden = tab !== 'bee';
    $('statsPane').hidden = tab !== 'stats';
    $('bonusesPane').hidden = tab !== 'bonuses';
    if (tab === 'bee') renderBeeTab();
    if (tab === 'stats') renderStats();
    if (tab === 'bonuses') renderBonuses();
  }

  /* ---------------------------------------------------------------- share / save */

  function packBee(e) {
    if (!e) return null;
    return [
      e.bee,
      e.gifted ? 1 : 0,
      clampLevel(e.level),
      e.mutation ? e.mutation.id : null,
      e.mutation ? e.mutation.value : null
    ];
  }

  function unpackBee(row) {
    if (!Array.isArray(row) || !D.BEES[row[0]]) return null;
    return {
      bee: String(row[0]),
      gifted: !!row[1],
      level: clampLevel(row[2] || 1),
      mutation: row[3] ? { id: String(row[3]), value: Number(row[4]) || 0 } : null,
      alt: null
    };
  }

  function serialize() {
    var cells = [];
    state.cells.forEach(function (v, k) {
      var c = H.parseKey(k);
      cells.push([c.col, c.up, v.bee, v.gifted ? 1 : 0, clampLevel(v.level),
        v.mutation ? v.mutation.id : null, v.mutation ? v.mutation.value : null,
        null, packBee(v.alt)]);
    });
    return { v: 3, slots: state.slots, cells: cells, free: state.freePlace ? 1 : 0 };
  }

  var lastLoadDropped = 0;

  function loadDropNote() {
    if (!lastLoadDropped) return '';
    return ' Removed ' + lastLoadDropped + ' duplicate event bee' + (lastLoadDropped === 1 ? '' : 's') + '.';
  }

  function loadPayload(obj) {
    if (!obj || !Array.isArray(obj.cells)) return false;
    var free = !!obj.free;
    state.freePlace = free;
    updateFreePlace();
    var next = new Map();
    var seenEvents = {};
    lastLoadDropped = 0;
    obj.cells.forEach(function (row) {
      if (!Array.isArray(row) || row.length < 3) return;
      var col = Number(row[0]);
      var up = Number(row[1]);
      var bee = String(row[2]);
      if (!D.BEES[bee]) return;
      if (!H.inGrid(col, up)) return;
      if (!free && isEventBee(bee)) {
        if (seenEvents[bee]) { lastLoadDropped++; return; }
        seenEvents[bee] = true;
      }
      next.set(key(col, up), {
        bee: bee,
        gifted: !!row[3],
        level: clampLevel(row[4] || 1),
        mutation: row[5] ? { id: String(row[5]), value: Number(row[6]) || 0 } : null,
        alt: unpackBee(row[8])
      });
    });
    state.cells = next;
    var loadedSlots = Math.round(Number(obj.slots || obj.rows));
    if (!isFinite(loadedSlots)) loadedSlots = 50;
    state.slots = Math.max(25, Math.min(50, loadedSlots));
    updateSlotControl();
    state.selectedKey = null;
    state.preview = null;
    state.armedCombo = null;
    state.selectedCombo = null;
    refresh();
    renderComboSelection();
    syncBeeSelection();
    return true;
  }

  function encodeState() {
    var json = JSON.stringify(serialize());
    return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeState(str) {
    try {
      var s = str.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(atob(s));
    } catch (err) {
      return null;
    }
  }

  function updateFreePlace() {
    if (!els.freePlaceBtn) return;
    els.freePlaceBtn.classList.toggle('active', state.freePlace);
    els.freePlaceBtn.setAttribute('aria-pressed', String(state.freePlace));
  }

  function toggleFreePlace() {
    state.freePlace = !state.freePlace;
    updateFreePlace();
    refresh();
    toast(state.freePlace
      ? 'Free place on - place any event bee and as many combo copies as you want.'
      : 'Free place off - event bees are unique and each combo counts once.');
  }

  function openCodeMenu() {
    els.codeText.value = encodeState();
    els.codePaste.value = '';
    els.codeStatus.textContent = '';
    els.codeMenu.hidden = false;
    els.codeText.focus();
    els.codeText.select();
  }

  function openExportMenu() {
    els.exportMenu.hidden = false;
    els.exportGo.focus();
  }

  function closeExportMenu() {
    els.exportMenu.hidden = true;
  }

  function runExport() {
    closeExportMenu();
    exportPNG({ counts: els.exportCounts.checked, combos: els.exportCombos.checked });
  }

  function closeCodeMenu() {
    els.codeMenu.hidden = true;
  }

  function copyHiveCode() {
    var code = els.codeText.value;
    var done = function () {
      els.codeStatus.textContent = 'Code copied.';
      toast('Hive code copied.');
    };
    var fail = function () {
      els.codeText.focus();
      els.codeText.select();
      els.codeStatus.textContent = 'Press Ctrl+C to copy.';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, fail);
    } else {
      fail();
    }
  }

  function pasteHiveCode() {
    var fallback = function () {
      els.codePaste.focus();
      els.codeStatus.textContent = 'Press Ctrl+V to paste.';
    };
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      fallback();
      return;
    }
    navigator.clipboard.readText().then(function (text) {
      els.codePaste.value = String(text || '').trim();
      els.codePaste.focus();
    }, fallback);
  }

  /* Accepts a raw hive code or a full share URL with #h= in it. */
  function decodeHiveCode(raw) {
    var code = String(raw || '').trim();
    if (!code) return null;
    var link = code.match(/[#&]h=([^&]+)/);
    if (link) code = link[1];
    code = code.replace(/\s+/g, '');
    var payload = decodeState(code);
    return payload && Array.isArray(payload.cells) ? payload : null;
  }

  function importHiveCode(raw) {
    var payload = decodeHiveCode(raw);
    if (!payload) {
      els.codeStatus.textContent = 'That does not look like a hive code.';
      return false;
    }
    if (!loadPayload(payload)) {
      els.codeStatus.textContent = 'That code holds no hive data.';
      return false;
    }
    closeCodeMenu();
    toast('Hive imported.' + loadDropNote());
    return true;
  }

  function readSaves() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (err) { return []; }
  }

  function writeSaves(list) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); } catch (err) { /* ignore */ }
  }

  function renderSaves() {
    var saves = readSaves();
    if (!saves.length) {
      els.saveList.innerHTML = '<div class="empty-note">No saved hives yet.</div>';
      return;
    }
    var html = '';
    saves.forEach(function (s) {
      var when = new Date(s.at || 0);
      var stamp = when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      html += '<div class="save-item" data-id="' + esc(s.id) + '">' +
        '<span class="save-name">' + esc(s.name || 'Untitled hive') + '</span>' +
        '<span class="save-meta">' + s.slots + ' slots · ' + stamp + '</span>' +
        '<button type="button" class="load" data-act="load">Load</button>' +
        '<button type="button" class="del" data-act="del">Delete</button>' +
        '</div>';
    });
    els.saveList.innerHTML = html;
  }

  function saveHive() {
    var name = els.saveName.value.trim() || ('Hive ' + (readSaves().length + 1));
    var saves = readSaves();
    var payload = serialize();
    var id = String(Date.now());
    saves.unshift({ id: id, name: name, slots: state.slots, cells: payload.cells, free: payload.free, at: Date.now() });
    saves = saves.slice(0, 24);
    writeSaves(saves);
    els.saveName.value = '';
    renderSaves();
    toast('Saved "' + name + '".');
  }

  function onSaveListClick(e) {
    var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn) return;
    var item = btn.closest('.save-item');
    var id = item.dataset.id;
    var saves = readSaves();
    var found = null;
    for (var i = 0; i < saves.length; i++) if (saves[i].id === id) found = saves[i];

    if (btn.dataset.act === 'load' && found) {
      loadPayload({ v: 2, slots: found.slots || found.rows, cells: found.cells, free: found.free });
      toast('Loaded "' + found.name + '".' + loadDropNote());
    }
    if (btn.dataset.act === 'del') {
      if (!window.confirm('Delete "' + (found ? found.name : 'this hive') + '"?')) return;
      saves = saves.filter(function (s) { return s.id !== id; });
      writeSaves(saves);
      renderSaves();
    }
  }

  /* ---------------------------------------------------------------- png export */

  function hexPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 3) * i;
      var x = cx + r * Math.cos(a);
      var y = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function tintedFace(name) {
    var info = D.BEES[name];
    var img = faceEls[name];
    if (!info || !img || !img.complete || !img.naturalWidth) return null;

    var cached = tintCache.get(name);
    if (cached) return cached;

    var canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 128, 128);
    if (info.fc !== '255,255,255') {
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = 'rgb(' + info.fc + ')';
      ctx.fillRect(0, 0, 128, 128);
    }
    tintCache.set(name, canvas);
    return canvas;
  }

  function roundRect(ctx, x, y, w, h, rad) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawBadges(ctx, cx, cy, r, entry) {
    var size = r * 0.54;

    if (entry.alt) {
      var ax = cx + r * 0.54 - size / 2;
      var ay = cy + r * 0.56 - size / 2;
      roundRect(ctx, ax, ay, size, size, size * 0.28);
      ctx.fillStyle = '#0b0f16';
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      var altFace = tintedFace(entry.alt.bee);
      if (altFace) ctx.drawImage(altFace, ax + 1.2, ay + 1.2, size - 2.4, size - 2.4);
    }
  }

  function drawHiveCell(ctx, cx, cy, r, entry) {
    var info = D.BEES[entry.bee];
    if (!info) return;
    var rarity = D.RARITY_COLORS[info.rarity] || '#d9dee3';

    hexPath(ctx, cx, cy, r + 0.5);
    ctx.fillStyle = '#ffb000';
    ctx.fill();

    if (entry.gifted) {
      hexPath(ctx, cx, cy, r * 0.84);
      ctx.fillStyle = '#ffd509';
      ctx.fill();
      hexPath(ctx, cx, cy, r * 0.68);
      ctx.fillStyle = rarity;
      ctx.fill();
    } else {
      hexPath(ctx, cx, cy, r * 0.84);
      ctx.fillStyle = rarity;
      ctx.fill();
    }

    var face = tintedFace(entry.bee);
    var size = r * 1.15;
    if (face) ctx.drawImage(face, cx - size / 2, cy - size / 2, size, size);

    if (entry.gifted) {
      var star = [];
      for (var i = 0; i < 10; i++) {
        var rr = (i % 2 === 0) ? r * 0.17 : r * 0.074;
        var a = (Math.PI / 5) * i - Math.PI / 2;
        star.push([cx + r * 0.44 + rr * Math.cos(a), cy - r * 0.44 + rr * Math.sin(a)]);
      }
      ctx.beginPath();
      star.forEach(function (p, idx) { if (idx === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.closePath();
      ctx.fillStyle = '#ffd509';
      ctx.fill();
      ctx.strokeStyle = 'rgb(135,114,28)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    drawBadges(ctx, cx, cy, r, entry);
    drawLevel(ctx, cx, cy, r, entry);
  }

  function drawLevel(ctx, cx, cy, r, entry) {
    if (entry.level <= 1 && !entry.mutation) return;
    var fs = r * 0.44;
    ctx.font = '800 ' + fs + 'px ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 0.1;
    ctx.strokeStyle = '#0b0f16';
    ctx.strokeText(String(entry.level), cx - r * 0.47, cy + r * 0.04);
    ctx.fillStyle = levelColor(entry);
    ctx.fillText(String(entry.level), cx - r * 0.47, cy + r * 0.04);
  }

  function drawOutlineCore(ctx, found) {
    var loops = H.outlineLoops(found.cells, H.R, H.R * 0.2);
    if (!loops.length) return;
    var w = H.R * 0.13;
    var color = H.brighten(found.combo.color, 0.15);

    function path() {
      ctx.beginPath();
      loops.forEach(function (loop) {
        loop.forEach(function (p, i) {
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
      });
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = w * 2.2;
    ctx.shadowColor = color;
    ctx.shadowBlur = H.R * 0.2;
    path();
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#05070a';
    ctx.lineWidth = w + H.R * 0.044;
    path();
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    path();
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- export: active combo panel ---------- */

  var EXPORT_FONT = 'ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
  var EXPORT_TEXT = {
    title: '800 15px ' + EXPORT_FONT,
    name: '700 12.5px ' + EXPORT_FONT,
    meta: '600 10.5px ' + EXPORT_FONT,
    effect: '400 11px ' + EXPORT_FONT,
    reward: '600 11px ' + EXPORT_FONT
  };
  var EXPORT_CARD_W = 300;
  var EXPORT_CARD_GAP = 16;
  var EXPORT_PANEL_GAP = 16;
  var EXPORT_PAD = 16;
  var EXPORT_FOOTER_H = 26;

  /* One row per detected combo, with a count when free place repeats it. */
  function exportComboGroups() {
    var groups = [];
    var byId = {};
    state.combos.forEach(function (found) {
      var id = found.combo.id;
      if (!byId[id]) {
        byId[id] = { combo: found.combo, count: 0 };
        groups.push(byId[id]);
      }
      byId[id].count++;
    });
    groups.sort(function (a, b) {
      return (b.combo.size - a.combo.size) || (a.combo.id < b.combo.id ? -1 : 1);
    });
    return groups;
  }

  function wrapText(ctx, text, maxWidth, font) {
    ctx.font = font;
    var words = String(text).split(/\s+/);
    var lines = [];
    var line = '';
    words.forEach(function (word) {
      var test = line ? line + ' ' + word : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    });
    if (line) lines.push(line);
    return lines;
  }

  /* Counts of each main bee type in the visible hive. */
  function exportBeeCounts() {
    var counts = {};
    visibleEntries().forEach(function (e) {
      counts[e.entry.bee] = (counts[e.entry.bee] || 0) + 1;
    });
    return Object.keys(counts).map(function (name) {
      return { name: name, count: counts[name] };
    }).sort(function (a, b) {
      return (b.count - a.count) || a.name.localeCompare(b.name);
    });
  }

  function exportComboLayout(ctx, groups) {
    var textW = EXPORT_CARD_W - EXPORT_PAD * 2 - 16;
    var y = EXPORT_PAD + 26;
    var rows = [];
    groups.forEach(function (group) {
      var effects = [];
      effectLines(group.combo).forEach(function (line) {
        wrapText(ctx, line, textW, EXPORT_TEXT.effect).forEach(function (wrapped) {
          effects.push(wrapped);
        });
      });
      var reward = rewardText(group.combo.reward);
      var h = 27 + effects.length * 14.5 + (reward ? 18 : 0);
      rows.push({ group: group, effects: effects, reward: reward, y: y, h: h });
      y += h + 12;
    });
    return { rows: rows, height: Math.max(y - 12 + EXPORT_PAD, 70) };
  }

  function exportBeeLayout(counts) {
    var y = EXPORT_PAD + 26;
    var total = 0;
    var rows = counts.map(function (row) {
      total += row.count;
      var item = { name: row.name, count: row.count, y: y };
      y += 24;
      return item;
    });
    return { rows: rows, total: total, height: Math.max(y - 8 + EXPORT_PAD, 70) };
  }

  function drawCardShell(ctx, x, y, w, h) {
    var grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#121a26');
    grad.addColorStop(1, '#0f1520');
    roundRect(ctx, x, y, w, h, 14);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#202a3a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  function drawCardTitle(ctx, x, y, w, title, meta) {
    ctx.font = EXPORT_TEXT.title;
    ctx.fillStyle = '#e9f0fc';
    ctx.fillText(title, x + EXPORT_PAD, y + EXPORT_PAD + 12);
    ctx.font = EXPORT_TEXT.meta;
    ctx.fillStyle = '#8b9ab3';
    ctx.textAlign = 'right';
    ctx.fillText(meta, x + w - EXPORT_PAD, y + EXPORT_PAD + 12);
    ctx.textAlign = 'left';
  }

  function drawComboCard(ctx, x, y, w, h, layout) {
    drawCardShell(ctx, x, y, w, h);
    drawCardTitle(ctx, x, y, w, 'Active combos',
      layout.rows.length + (layout.rows.length === 1 ? ' combo' : ' combos'));

    layout.rows.forEach(function (row) {
      var ry = y + row.y;
      var combo = row.group.combo;
      var meta = combo.size + (combo.size === 1 ? ' bee' : ' bees') +
        (row.group.count > 1 ? ' · ×' + row.group.count : '');

      ctx.beginPath();
      ctx.arc(x + EXPORT_PAD + 4, ry + 6, 4, 0, Math.PI * 2);
      ctx.fillStyle = H.brighten(combo.color, 0.15);
      ctx.fill();

      ctx.font = EXPORT_TEXT.name;
      ctx.fillStyle = '#e9f0fc';
      ctx.fillText(combo.name, x + EXPORT_PAD + 16, ry + 10);

      ctx.font = EXPORT_TEXT.meta;
      ctx.fillStyle = '#8b9ab3';
      ctx.textAlign = 'right';
      ctx.fillText(meta, x + w - EXPORT_PAD, ry + 10);
      ctx.textAlign = 'left';

      ctx.font = EXPORT_TEXT.effect;
      ctx.fillStyle = '#aeb9cc';
      row.effects.forEach(function (line, j) {
        ctx.fillText(line, x + EXPORT_PAD + 16, ry + 26 + j * 14.5);
      });

      if (row.reward) {
        var rbase = ry + 26 + row.effects.length * 14.5 + 13;
        var rx = x + EXPORT_PAD + 16;
        var rewardType = combo.reward && combo.reward.Type;
        var rimg = rewardType ? rewardEls[rewardType] : null;
        if (rimg && rimg.complete && rimg.naturalWidth) {
          ctx.drawImage(rimg, rx, rbase - 12, 14, 14);
          rx += 18;
        }
        ctx.font = EXPORT_TEXT.reward;
        ctx.fillStyle = '#a9e6bb';
        ctx.fillText('Discovery Reward: ' + row.reward, rx, rbase);
      }
    });
  }

  function drawBeeCard(ctx, x, y, w, h, layout) {
    drawCardShell(ctx, x, y, w, h);
    drawCardTitle(ctx, x, y, w, 'Bees in hive',
      layout.rows.length + ' types · ' + layout.total + ' bees');

    layout.rows.forEach(function (row) {
      var ry = y + row.y;
      var icon = tintedFace(row.name);
      var info = D.BEES[row.name];
      var rarity = (info && D.RARITY_COLORS[info.rarity]) || '#d9dee3';

      roundRect(ctx, x + EXPORT_PAD, ry, 20, 20, 6);
      ctx.fillStyle = rarity;
      ctx.fill();
      ctx.strokeStyle = '#0b0f16';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (icon) ctx.drawImage(icon, x + EXPORT_PAD + 2, ry + 2, 16, 16);

      ctx.font = EXPORT_TEXT.name;
      ctx.fillStyle = '#e9f0fc';
      ctx.fillText(row.name, x + EXPORT_PAD + 28, ry + 14);

      ctx.font = EXPORT_TEXT.meta;
      ctx.fillStyle = '#8b9ab3';
      ctx.textAlign = 'right';
      ctx.fillText('×' + row.count, x + w - EXPORT_PAD, ry + 14);
      ctx.textAlign = 'left';
    });
  }

  function exportPNG(opts) {
    opts = opts || {};
    var groups = opts.combos !== false ? exportComboGroups() : [];
    var counts = opts.counts ? exportBeeCounts() : [];

    var pending = [];
    groups.forEach(function (group) {
      var r = group.combo.reward;
      var img = r && r.Type ? rewardEls[r.Type] : null;
      if (img && !img.complete) {
        pending.push(new Promise(function (resolve) {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
        }));
      }
    });
    if (pending.length) {
      Promise.all(pending).then(function () { renderExport(groups, counts); });
      return;
    }
    renderExport(groups, counts);
  }

  function renderExport(groups, counts) {
    var b = H.boundsForCount(state.slots);
    var scale = 2;

    var probe = document.createElement('canvas').getContext('2d');
    var comboLayout = groups.length ? exportComboLayout(probe, groups) : null;
    var beeLayout = counts.length ? exportBeeLayout(counts) : null;
    var cards = (comboLayout ? 1 : 0) + (beeLayout ? 1 : 0);
    var panelW = cards ? cards * EXPORT_CARD_W + (cards - 1) * EXPORT_CARD_GAP : 0;
    var panelGap = cards ? EXPORT_PANEL_GAP : 0;
    var contentH = Math.max(comboLayout ? comboLayout.height : 0, beeLayout ? beeLayout.height : 0);

    var width = b.w + panelGap + panelW;
    var plateH = Math.max(b.h, contentH);
    var height = plateH + EXPORT_FOOTER_H;

    var canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.translate(-b.x, -b.y);

    var r = 18;
    ctx.beginPath();
    ctx.moveTo(b.x + r, b.y);
    ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r);
    ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r);
    ctx.arcTo(b.x, b.y + b.h, b.x, b.y, r);
    ctx.arcTo(b.x, b.y, b.x + b.w, b.y, r);
    ctx.closePath();
    ctx.fillStyle = '#271f12';
    ctx.fill();
    ctx.strokeStyle = '#4d3a23';
    ctx.lineWidth = 2;
    ctx.stroke();

    H.visibleCells(state.slots).forEach(function (c) {
      var entry = state.cells.get(key(c.col, c.up));
      if (entry) {
        drawHiveCell(ctx, c.x, c.y, H.R, entry);
      } else {
        hexPath(ctx, c.x, c.y, H.R);
        ctx.fillStyle = '#3f2f1c';
        ctx.fill();
        ctx.strokeStyle = '#745536';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    });

    state.combos.forEach(function (found) { drawOutlineCore(ctx, found); });

    var cardX = b.x + b.w + panelGap;
    if (comboLayout) {
      drawComboCard(ctx, cardX, b.y, EXPORT_CARD_W, plateH, comboLayout);
      cardX += EXPORT_CARD_W + EXPORT_CARD_GAP;
    }
    if (beeLayout) {
      drawBeeCard(ctx, cardX, b.y, EXPORT_CARD_W, plateH, beeLayout);
    }

    var footerText = 'build-bss-hives.netlify.app';
    ctx.font = '600 12px ' + EXPORT_FONT;
    var pillW = ctx.measureText(footerText).width + 22;
    var pillH = 20;
    var pillX = b.x + (width - pillW) / 2;
    var pillY = b.y + plateH + 2;
    roundRect(ctx, pillX, pillY, pillW, pillH, 10);
    ctx.fillStyle = '#0f1520';
    ctx.fill();
    ctx.strokeStyle = '#303c50';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#aeb9cc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerText, b.x + width / 2, pillY + pillH / 2 + 1);

    canvas.toBlob(function (blob) {
      if (!blob) { toast('Could not build the image.', true); return; }
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = 'bss-hive-combos.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
      toast('Image downloaded.');
    }, 'image/png');
  }

  /* ---------------------------------------------------------------- toolbar */

  function updateSlotControl() {
    if (!els.slotRange) return;
    els.slotRange.value = state.slots;
    els.slotValue.textContent = state.slots;
    els.slotsDown.disabled = state.slots <= 25;
    els.slotsUp.disabled = state.slots >= 50;
  }

  function setSlots(slots) {
    slots = Math.max(25, Math.min(50, Math.round(Number(slots) || 25)));
    if (state.slots === slots) {
      updateSlotControl();
      return;
    }
    state.slots = slots;
    updateSlotControl();
    state.preview = null;
    if (state.selectedKey) {
      var sel = H.parseKey(state.selectedKey);
      if (!H.validCell(sel.col, sel.up, state.slots)) state.selectedKey = null;
    }
    refresh();
  }

  function giftAll() {
    if (!state.cells.size) { toast('Place some bees first.', true); return; }
    state.cells.forEach(function (v) { v.gifted = true; });
    refresh();
    toast('All bees gifted.');
  }

  function levelAll() {
    if (!state.cells.size) { toast('Place some bees first.', true); return; }
    var answer = window.prompt('Set every bee to level:', String(state.brushLevel));
    if (answer === null) return;
    var level = clampLevel(answer);
    state.cells.forEach(function (v) {
      v.level = level;
      clampMutation(v);
    });
    refresh();
    toast('All bees set to level ' + level + '.');
  }

  function clearAll() {
    if (!state.cells.size) return;
    if (!window.confirm('Clear the whole hive?')) return;
    state.cells.clear();
    state.selectedCombo = null;
    state.selectedKey = null;
    refresh();
  }

  function toggleEraser() {
    state.eraser = !state.eraser;
    state.brushBee = null;
    state.armedCombo = null;
    state.altMode = false;
    els.eraserBtn.classList.toggle('active', state.eraser);
    els.eraserBtn.setAttribute('aria-pressed', String(state.eraser));
    syncBeeSelection();
    renderComboSelection();
    renderHive();
    renderHint();
  }

  /* ---------------------------------------------------------------- hold steppers */

  var HOLD_DELAY = 320;
  var HOLD_STEP = 130;
  var holdTimer = null;
  var holdInterval = null;
  var holdStepped = false;

  function stopHold() {
    clearTimeout(holdTimer);
    clearInterval(holdInterval);
    holdTimer = holdInterval = null;
  }

  /* Press an arrow once to step once; keep it down to keep stepping. */
  function startHold(step) {
    stopHold();
    holdStepped = false;
    holdTimer = setTimeout(function () {
      holdStepped = true;
      step();
      holdInterval = setInterval(function () {
        holdStepped = true;
        step();
      }, HOLD_STEP);
    }, HOLD_DELAY);
  }

  /* A click that follows a held press is ignored; the hold already stepped. */
  function consumeHoldStep() {
    var stepped = holdStepped;
    holdStepped = false;
    return stepped;
  }

  function stepBrushLevel(dir) {
    var next = clampLevel(state.brushLevel + dir);
    if (next === state.brushLevel) return;
    state.brushLevel = next;
    els.levelInput.value = next;
    renderHint();
  }

  function stepBeeLevel(dir) {
    var entry = selectedEntry();
    if (!entry) return;
    var next = clampLevel(entry.level + dir);
    if (next === entry.level) return;
    entry.level = next;
    clampMutation(entry);
    refresh();
  }

  /* ---------------------------------------------------------------- init */

  function cacheElements() {
    [
      'hive', 'hiveWrap', 'hiveHint', 'hiveCounts', 'beeGrid', 'beeCount', 'beeSearch',
      'rarityTabs', 'giftedToggle', 'levelInput', 'slotRange', 'slotValue', 'slotsUp', 'slotsDown', 'eraserBtn', 'giftAllBtn',
      'levelAllBtn', 'clearBtn', 'comboList', 'comboSearch', 'libraryCount', 'sideTabs',
      'beeBody', 'statsBody', 'bonusesBody', 'toast', 'ghostLabel', 'saveName', 'saveBtn', 'saveList',
      'exportBtn', 'freePlaceBtn', 'pngBtn', 'exportMenu', 'exportCounts', 'exportCombos',
      'exportGo', 'exportClose', 'codeMenu', 'codeText', 'codePaste',
      'codeCopy', 'codeImport', 'codePasteBtn', 'codeClose', 'codeStatus',
      'notice', 'noticeTitle', 'noticeText', 'noticeFaces', 'noticeOk'
    ].forEach(function (id) { els[id] = $(id); });
  }

  function buildRarityTabs() {
    var html = '<button type="button" data-rarity="All" class="active">All</button>';
    D.RARITY_ORDER.forEach(function (r) {
      html += '<button type="button" data-rarity="' + r + '">' + r + '</button>';
    });
    els.rarityTabs.innerHTML = html;
  }

  function preloadFaces() {
    D.BEE_NAMES.forEach(function (name) {
      var img = new Image();
      img.src = 'assets/bees/' + name + '.png';
      faceEls[name] = img;
    });
    var seen = {};
    D.COMBOS.forEach(function (c) {
      var r = c.reward;
      if (!r || !r.Type || seen[r.Type]) return;
      seen[r.Type] = true;
      var img = new Image();
      img.src = rewardIconSrc(r.Type);
      rewardEls[r.Type] = img;
    });
  }

  function bind() {
    els.rarityTabs.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-rarity]') : null;
      if (!btn) return;
      state.rarity = btn.dataset.rarity;
      var all = els.rarityTabs.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      renderBeeGrid();
    });

    els.beeSearch.addEventListener('input', function () {
      state.beeQuery = els.beeSearch.value;
      renderBeeGrid();
    });

    els.beeGrid.addEventListener('click', function (e) {
      var tile = e.target.closest ? e.target.closest('.bee-tile') : null;
      if (tile) selectBee(tile.dataset.bee);
    });

    els.giftedToggle.addEventListener('change', function () {
      state.brushGifted = els.giftedToggle.checked;
      renderHint();
    });
    els.levelInput.addEventListener('change', function () {
      state.brushLevel = clampLevel(els.levelInput.value);
      els.levelInput.value = state.brushLevel;
      renderHint();
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-brush-step]'), function (btn) {
      btn.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        startHold(function () { stepBrushLevel(Number(btn.dataset.brushStep)); });
      });
      btn.addEventListener('click', function () {
        if (consumeHoldStep()) return;
        stepBrushLevel(Number(btn.dataset.brushStep));
      });
    });

    window.addEventListener('pointerup', stopHold);
    window.addEventListener('pointercancel', stopHold);
    window.addEventListener('blur', stopHold);

    els.comboSearch.addEventListener('input', function () {
      state.comboQuery = els.comboSearch.value;
      renderComboList();
    });

    els.comboList.addEventListener('click', function (e) {
      var place = e.target.closest ? e.target.closest('button[data-place]') : null;
      if (place) {
        armCombo(place.dataset.place);
        return;
      }
      var tile = e.target.closest ? e.target.closest('.combo-tile') : null;
      if (!tile) return;
      state.expandedCombo = (state.expandedCombo === tile.dataset.combo) ? null : tile.dataset.combo;
      renderComboList();
    });

    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragend', function () {
      state.dragPayload = null;
      state.preview = null;
      renderGhost();
    });

    els.hiveWrap.addEventListener('dragover', onDragOver);
    els.hiveWrap.addEventListener('drop', onDrop);
    els.hiveWrap.addEventListener('dragleave', function (e) {
      if (!els.hiveWrap.contains(e.relatedTarget)) {
        state.preview = null;
        renderGhost();
      }
    });

    els.hive.addEventListener('pointerdown', onPointerDown);
    els.hiveWrap.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || els.hive.contains(e.target)) return;
      deselectBee();
    });
    els.hive.addEventListener('pointermove', onPointerMove);
    els.hive.addEventListener('pointerup', onPointerUp);
    els.hive.addEventListener('pointercancel', onPointerUp);
    els.hive.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      var cell = cellFromEvent(e);
      if (cell) clearCell(cell);
    });

    els.slotRange.addEventListener('input', function () {
      setSlots(Number(els.slotRange.value));
    });
    els.slotsUp.addEventListener('click', function () {
      setSlots(state.slots + 1);
    });
    els.slotsDown.addEventListener('click', function () {
      setSlots(state.slots - 1);
    });

    els.eraserBtn.addEventListener('click', toggleEraser);
    els.giftAllBtn.addEventListener('click', giftAll);
    els.levelAllBtn.addEventListener('click', levelAll);
    els.clearBtn.addEventListener('click', clearAll);
    els.exportBtn.addEventListener('click', openCodeMenu);
    els.codeCopy.addEventListener('click', copyHiveCode);
    els.codeImport.addEventListener('click', function () { importHiveCode(els.codePaste.value); });
    els.codePasteBtn.addEventListener('click', pasteHiveCode);
    els.codeClose.addEventListener('click', closeCodeMenu);
    els.codeMenu.addEventListener('click', function (e) {
      if (e.target === els.codeMenu) closeCodeMenu();
    });
    els.freePlaceBtn.addEventListener('click', toggleFreePlace);
    els.pngBtn.addEventListener('click', openExportMenu);
    els.exportGo.addEventListener('click', runExport);
    els.exportClose.addEventListener('click', closeExportMenu);
    els.exportMenu.addEventListener('click', function (e) {
      if (e.target === els.exportMenu) closeExportMenu();
    });
    els.saveBtn.addEventListener('click', saveHive);
    els.saveList.addEventListener('click', onSaveListClick);

    els.sideTabs.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-tab]') : null;
      if (btn) showTab(btn.dataset.tab);
    });

    els.noticeOk.addEventListener('click', hideNotice);
    els.notice.addEventListener('click', function (e) {
      if (e.target === els.notice) hideNotice();
    });

    els.beeBody.addEventListener('pointerdown', function (e) {
      var t = e.target.closest ? e.target.closest('button[data-bee-step]') : null;
      if (!t || e.button !== 0) return;
      startHold(function () { stepBeeLevel(Number(t.dataset.beeStep)); });
    });

    els.beeBody.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t) return;
      var entry = selectedEntry();
      if (!entry) return;

      if (t.dataset.act === 'delete') {
        if (state.selectedKey) clearCell(H.parseKey(state.selectedKey));
        return;
      }
      if (t.dataset.act === 'close') {
        state.selectedKey = null;
        renderBeeTab();
        renderHive();
        return;
      }
      if (t.dataset.act === 'alt') {
        state.altMode = true;
        toast('Pick a bee from the Bees panel to use as the alternative.');
        return;
      }
      if (t.dataset.act === 'remove-alt') {
        entry.alt = null;
        refresh();
        return;
      }

      if (t.dataset.beeStep) {
        if (consumeHoldStep()) return;
        stepBeeLevel(Number(t.dataset.beeStep));
        return;
      }

      if (t.dataset.mut) {
        if (entry.mutation && entry.mutation.id === t.dataset.mut) {
          entry.mutation = null;
        } else {
          var def = mutationDef(t.dataset.mut);
          if (def) entry.mutation = { id: def.id, value: HS.mutationRange(def, entry.level).min };
        }
        refresh();
        return;
      }
    });

    els.beeBody.addEventListener('change', function (e) {
      var entry = selectedEntry();
      if (!entry) return;
      if (e.target.id === 'beeGifted') {
        entry.gifted = e.target.checked;
        refresh();
      }
      if (e.target.id === 'beeLevel') {
        entry.level = clampLevel(e.target.value);
        clampMutation(entry);
        refresh();
      }
    });

    els.beeBody.addEventListener('input', function (e) {
      if (e.target.id === 'mutSlider') {
        var entry = selectedEntry();
        if (!entry || !entry.mutation) return;
        entry.mutation.value = Number(e.target.value);
        updateBeeLive(entry);
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!els.notice.hidden) { hideNotice(); return; }
      if (!els.codeMenu.hidden) { closeCodeMenu(); return; }
      if (!els.exportMenu.hidden) { closeExportMenu(); return; }
      var changed = false;
      if (state.armedCombo) { state.armedCombo = null; changed = true; }
      if (state.brushBee) { state.brushBee = null; changed = true; }
      if (state.altMode) { state.altMode = false; changed = true; }
      if (state.eraser) { state.eraser = false; els.eraserBtn.classList.remove('active'); els.eraserBtn.setAttribute('aria-pressed', 'false'); changed = true; }
      if (changed) {
        state.preview = null;
        syncBeeSelection();
        renderComboSelection();
        renderGhost();
        renderHive();
        renderHint();
      }
    });
  }

  function loadFromHash() {
    var hash = location.hash || '';
    var m = hash.match(/[#&]h=([^&]+)/);
    if (!m) return false;
    var payload = decodeState(m[1]);
    if (!payload) return false;
    return loadPayload(payload);
  }

  function init() {
    cacheElements();
    updateFreePlace();
    buildRarityTabs();
    renderBeeGrid();
    renderComboList();
    renderSaves();
    preloadFaces();
    bind();

    updateSlotControl();
    els.libraryCount.textContent = D.COMBOS.length;
    showTab('bee');

    if (!loadFromHash()) refresh();
    else toast('Loaded hive from link.' + loadDropNote());

    window.addEventListener('hashchange', function () {
      if (loadFromHash()) toast('Loaded hive from link.' + loadDropNote());
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
