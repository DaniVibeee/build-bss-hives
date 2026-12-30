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
    dragPayload: null,
    indexOpen: false,
    indexQuery: '',
    indexSort: 'game',
    indexEffects: new Set(),
    indexNeeds: 'all',
    indexSize: 'all',
    indexBeeMode: 'all',
    indexPickedBees: new Set(),
    indexShapes: new Set(),
    indexExpanded: null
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

  function findEventBeeKey(name, exceptKeys) {
    var skip = new Set(exceptKeys || []);
    var found = null;
    state.cells.forEach(function (v, k) {
      if (!found && v.bee === name && !skip.has(k)) found = k;
    });
    return found;
  }

  function eventBeePresent(name, exceptKeys) {
    return findEventBeeKey(name, exceptKeys) !== null;
  }

  var noticeActionRun = null;

  function showNotice(title, html, beeNames, action) {
    els.noticeTitle.textContent = title;
    els.noticeText.innerHTML = html;
    els.noticeFaces.innerHTML = (beeNames || []).map(function (n) {
      return '<span class="notice-face">' + faceHTML(n) + '</span>';
    }).join('');
    if (action && action.label) {
      noticeActionRun = action.run || null;
      els.noticeAction.textContent = action.label;
      els.noticeAction.hidden = false;
    } else {
      noticeActionRun = null;
      els.noticeAction.hidden = true;
      els.noticeAction.textContent = '';
    }
    els.notice.hidden = false;
    els.noticeOk.focus();
  }

  function hideNotice() {
    els.notice.hidden = true;
    els.noticeAction.hidden = true;
    noticeActionRun = null;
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

  function rewardDisplayName(type) {
    return String(type)
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .trim();
  }

  function rewardText(reward) {
    if (!reward || !reward.Type) return '';
    var amt = reward.Amount && reward.Amount > 1 ? ' x' + reward.Amount : '';
    return rewardDisplayName(reward.Type) + amt;
  }

  function rewardIconSrc(type) {
    return 'assets/icons/rewards/' + encodeURIComponent(type) + '.png';
  }

  function colorizeEffect(line) {
    var s = esc(line);
    s = s.replace(/\bRed\b/g, '<span class="txt-red">Red</span>');
    s = s.replace(/\bBlue\b/g, '<span class="txt-blue">Blue</span>');
    return s;
  }

  function comboDetail(c) {
    var boosts = effectLines(c).map(function (line) {
      return '<div class="combo-boost">' + colorizeEffect(line) + '</div>';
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
      '<div class="combo-detail-head">' +
        '<div class="combo-detail-thumb">' + H.previewSVG(c, 16) + '</div>' +
        '<div class="combo-detail-top">' +
          '<div class="combo-detail-text">' +
            '<b>' + esc(c.name) + '</b>' +
            '<span>' + esc(c.bees.join(' · ')) + '</span>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-place="' + c.id + '">Place</button>' +
        '</div>' +
      '</div>' +
      '<div class="combo-boosts">' + boosts + '</div>' +
      mut +
      reward +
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

  function searchTokens(q) {
    return String(q || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  }

  function comboSearchHay(c) {
    var hay = [c.name, c.effect, (c.bees || []).join(' '), c.mutation || ''].join(' ');
    if (c.reward) hay += ' ' + c.reward.Type + ' ' + rewardText(c.reward);
    return hay.toLowerCase();
  }

  function comboMatchesQuery(c, q) {
    var tokens = searchTokens(q);
    if (!tokens.length) return true;
    var hay = comboSearchHay(c);
    for (var i = 0; i < tokens.length; i++) {
      if (hay.indexOf(tokens[i]) === -1) return false;
    }
    return true;
  }

  function renderComboList() {
    var filtered = D.COMBOS.filter(function (c) {
      return comboMatchesQuery(c, state.comboQuery);
    });

    var html = '';
    for (var i = 0; i < filtered.length; i += 3) {
      var row = filtered.slice(i, i + 3);

      row.forEach(function (c) {
        var active = c.id === state.armedCombo || c.id === state.selectedCombo || c.id === state.expandedCombo;
        var present = comboPresent(c.id);
        html += '<div class="combo-tile' + (active ? ' active' : '') + (present ? ' present' : '') +
          '" data-combo="' + c.id + '" draggable="true" style="--combo-color:' + c.color + '">' +
          H.previewSVG(c, 10) + '</div>';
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

  /* ---------- combo hover preview (boosts + reward, no click) ---------- */

  var comboHoverEl = null;
  var comboHoverId = null;
  var comboHoverTimer = null;

  function comboHoverHTML(c, present) {
    var boosts = effectLines(c).map(function (line) {
      return '<div class="combo-boost">' + colorizeEffect(line) + '</div>';
    }).join('');

    var mut = '';
    if (c.mutation && D.MUTATION_COLORS[c.mutation]) {
      mut = '<div class="ch-mut-row"><span class="combo-mut" style="background:' +
        D.MUTATION_COLORS[c.mutation] + '">' + esc(c.mutation) + ' mutation</span></div>';
    }

    var reward = '';
    if (c.reward && c.reward.Type) {
      reward = '<div class="combo-reward">' +
        '<img src="' + rewardIconSrc(c.reward.Type) + '" alt="" width="16" height="16">' +
        '<span>Discovery Reward: <b>' + esc(rewardText(c.reward)) + '</b></span>' +
        '</div>';
    }

    return '<div class="ch-head"><b>' + esc(c.name) + '</b></div>' +
      '<div class="combo-boosts">' + boosts + '</div>' +
      mut + reward +
      (present ? '<div class="ch-present">Already in the hive</div>' : '');
  }

  function hoverEntersPopover(e) {
    var rt = e && e.relatedTarget;
    return !!(rt && rt.closest && rt.closest('.combo-hover'));
  }

  function ensureComboHoverEl() {
    if (comboHoverEl) return comboHoverEl;
    comboHoverEl = document.createElement('div');
    comboHoverEl.className = 'combo-hover';
    comboHoverEl.setAttribute('aria-hidden', 'true');
    comboHoverEl.addEventListener('mouseenter', clearComboHoverTimer);
    comboHoverEl.addEventListener('mouseleave', function (e) {
      var rt = e.relatedTarget;
      if (rt && rt.closest) {
        if (rt.closest('.combo-hover')) return;
        if (rt.closest('.combo-tile') || rt.closest('.ci-card')) { clearComboHoverTimer(); return; }
      }
      scheduleHideComboHover();
    });
    document.body.appendChild(comboHoverEl);
    return comboHoverEl;
  }

  function clearComboHoverTimer() {
    if (comboHoverTimer) { clearTimeout(comboHoverTimer); comboHoverTimer = null; }
  }

  function hideComboHover() {
    clearComboHoverTimer();
    comboHoverId = null;
    if (comboHoverEl) {
      comboHoverEl.style.display = 'none';
      comboHoverEl.innerHTML = '';
    }
  }

  function scheduleHideComboHover() {
    clearComboHoverTimer();
    comboHoverTimer = setTimeout(hideComboHover, 140);
  }

  function coarsePointer() {
    return !!(window.matchMedia &&
      (window.matchMedia('(hover: none)').matches || window.matchMedia('(pointer: coarse)').matches));
  }

  /* Place the hover card beside the cursor, flipping to the other side and
     clamping to the viewport so it never goes off screen. */
  function positionComboHover(x, y, tile) {
    var el = comboHoverEl;
    if (!el || el.style.display !== 'block') return;
    if (typeof x !== 'number' || typeof y !== 'number') {
      if (!tile) return;
      var r = tile.getBoundingClientRect();
      x = r.right;
      y = r.top;
    }
    var w = el.offsetWidth || 300;
    var h = el.offsetHeight || 120;
    var pad = 8, off = 16;
    var left = x + off;
    if (left + w > window.innerWidth - pad) left = x - w - off;
    left = Math.max(pad, Math.min(left, window.innerWidth - w - pad));
    var top = y + off;
    if (top + h > window.innerHeight - pad) top = y - h - off;
    top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  function showComboHover(tile, x, y) {
    clearComboHoverTimer();
    if (coarsePointer()) return; // touch taps expand the inline detail; no floating hover card
    if (!tile || !tile.dataset || !tile.dataset.combo) { scheduleHideComboHover(); return; }

    var id = tile.dataset.combo;
    if (id === comboHoverId && comboHoverEl && comboHoverEl.style.display === 'block') {
      positionComboHover(x, y, tile);
      return;
    }

    var c = comboById(id);
    if (!c) { hideComboHover(); return; }

    var el = ensureComboHoverEl();
    comboHoverId = id;
    el.style.setProperty('--combo-color', c.color || '#fff');
    var present = tile.classList.contains('present') || comboPresent(id);
    el.innerHTML = comboHoverHTML(c, present);
    el.style.display = 'block';
    el.style.visibility = 'hidden';
    positionComboHover(x, y, tile);
    el.style.visibility = 'visible';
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
        out += H.cellSVG(c.x, c.y, H.R, entry.bee, entry.gifted, null, { alt: entry.alt });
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

  var activeTab = 'bee';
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
    if (activeTab === 'stats') renderStats(h);
    else if (activeTab === 'bonuses') renderBonuses(h);
    else if (activeTab === 'count') renderCount();
    else if (activeTab === 'combos') renderCombos();
    else renderBeeTab(h.globals);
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

    if (!state.freePlace && isEventBee(name)) {
      var oldKey = findEventBeeKey(name, [k]);
      if (oldKey) {
        showNotice('Event bee already placed',
          '<b>' + esc(name) + '</b> is already in this hive. Event bees can only be placed once, so it was not placed again.',
          [name],
          { label: 'Replace', run: function () { replaceEventBee(name, oldKey, k); } });
        return false;
      }
    }

    state.cells.set(k, newEntry(name, state.brushGifted, state.brushLevel));
    return true;
  }

  function replaceEventBee(name, oldKey, targetKey) {
    var entry = state.cells.get(oldKey);
    if (!entry || entry.bee !== name || oldKey === targetKey) { hideNotice(); return; }
    var before = serialize();
    state.cells.delete(oldKey);
    state.cells.set(targetKey, entry);
    if (state.selectedKey === oldKey) state.selectedKey = targetKey;
    var after = serialize();
    ghRecordCustom({ before: before, after: after });
    hideNotice();
    refresh();
    toast(name + ' moved to the selected slot.');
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
    if (slotCounting()) { toast('Erasing is off while Slot Swapper is counting.', true); return; }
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
    var targetEntry = state.cells.get(dk);
    var cell = { col: targetCell.col, up: targetCell.up, x: H.xOf(targetCell.col), y: H.yOf(targetCell.up) };

    if (!targetEntry) {
      if (state.comboByKey.has(dk)) return null;   // empty cell inside a combo outline
      return { cell: cell, swap: false };
    }

    // Dropping onto another hive bee swaps the two; refresh() re-detects combos.
    return { cell: cell, swap: true };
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

  /* Touch: a short tap selects a bee; holding it briefly arms the drag so a
     finger sliding during a tap does not accidentally move bees.
     Slot Swapper (any phase) and mouse/pen drags stay instant. */
  var LONG_PRESS_MS = 450;
  var LONG_PRESS_SLOP = 8;
  var holdDrag = null;

  function isTouchPointer(e) {
    return e.pointerType === 'touch' || (!e.pointerType && coarsePointer());
  }

  function clearHoldClass() {
    if (!els.hive) return;
    var held = els.hive.querySelectorAll('g.cell.press-hold');
    for (var i = 0; i < held.length; i++) held[i].classList.remove('press-hold');
  }

  function cancelHiveHold() {
    if (!holdDrag) return;
    if (holdDrag.timer) clearTimeout(holdDrag.timer);
    holdDrag = null;
    clearHoldClass();
  }

  function startHiveHold(e, cell) {
    cancelHiveHold();
    var k = key(cell.col, cell.up);
    var h = {
      pointerId: e.pointerId,
      key: k,
      start: cell,
      startX: e.clientX,
      startY: e.clientY,
      activated: false,
      timer: null
    };
    holdDrag = h;
    var g = els.hive.querySelector('g.cell[data-key="' + k + '"]');
    if (g) g.classList.add('press-hold');
    try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    h.timer = setTimeout(function () {
      h.timer = null;
      if (holdDrag !== h || !state.cells.has(k)) return;
      h.activated = true;
      drag = {
        key: k,
        start: cell,
        startX: h.startX,
        startY: h.startY,
        moved: false,
        dest: null
      };
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
    }, LONG_PRESS_MS);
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
      label: dest.swap ? 'Swap bees' : 'Move bee'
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
        var other = state.cells.get(targetKey);
        var countedStep = null;
        if (slotCounting()) {
          countedStep = {
            sk: d.key, tk: targetKey, swap: !!other,
            src: JSON.parse(JSON.stringify(entry)),
            tgt: other ? JSON.parse(JSON.stringify(other)) : null
          };
        }
        if (other && targetKey !== d.key) {
          // Swap the two occupied cells. Whole entry objects move, so each
          // bee keeps every property (level, gifted, mutation, alt).
          state.cells.set(targetKey, entry);
          state.cells.set(d.key, other);
        } else {
          state.cells.delete(d.key);
          state.cells.set(targetKey, entry);
        }
        if (state.selectedKey === d.key) state.selectedKey = targetKey;
        if (countedStep) slotCountedCommit(countedStep);
      }
      state.preview = null;
      refresh();
      return;
    }

    state.preview = null;
    if (!d.moved && !slotCounting()) handleCellClick(d.start);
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
      if (slotCounting()) { toast('Erasing is off while Slot Swapper is counting.', true); return; }
      clearCell(cell);
      paint = { col: cell.col, up: cell.up, erase: true };
      try { els.hive.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }

    if (e.button !== 0) return;

    /* Slot Swapper active: the hive is a move/swap surface only. Combo placement,
       bee painting, the eraser tool and tap-to-select are all bypassed; drag bees. */
    if (slotCounting()) {
      if (state.eraser) { toast('Erasing is off while Slot Swapper is counting.', true); return; }
      if (!state.cells.has(key(cell.col, cell.up))) return;
      beginHiveDrag(e, cell);
      return;
    }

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

    if (!SW && isTouchPointer(e)) {
      startHiveHold(e, cell);
      return;
    }

    beginHiveDrag(e, cell);
  }

  function onPointerMove(e) {
    lastMouse.x = e.clientX;
    lastMouse.y = e.clientY;

    if (holdDrag && !holdDrag.activated) {
      var hd = Math.abs(e.clientX - holdDrag.startX) + Math.abs(e.clientY - holdDrag.startY);
      if (hd > LONG_PRESS_SLOP) {
        cancelHiveHold();
        try { els.hive.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      return;
    }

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

  /* Touch scrolling over the hive pans the page unless a drag/paint/placement
     gesture is active. touch-action: pan-y lets the browser start scrolling;
     once the long-press drag is armed we block the scroll with preventDefault. */
  function onHiveTouchMove(e) {
    if (!drag && !paint && !state.armedCombo && !state.brushBee && !state.eraser && !slotCounting()) return;
    if (e.cancelable) e.preventDefault();
  }

  function onPointerUp(e) {
    if (holdDrag) {
      var h = holdDrag;
      if (!h.activated) {
        cancelHiveHold();
        try { els.hive.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (e.type !== 'pointercancel') handleCellClick(h.start);
        return;
      }
      cancelHiveHold();
    }
    if (paint) { paint = null; try { els.hive.releasePointerCapture(e.pointerId); } catch (err) {} return; }
    endHiveDrag(e);
  }

  /* ---------------------------------------------------------------- Slot Swapper */

  var SW = null;
  var SLOT_ACTIVE_HINT = 'Drag bees onto each other to swap, or into empty slots to move. Erasing and level edits are off until Finish.';
  var SLOT_FIN_HINT = 'Free edits: drag, erase, and change levels/gifted/mutations. These changes are not counted.';

  function slotCounting() { return !!(SW && SW.phase === 'active'); }
  function slotClone(p) { return JSON.parse(JSON.stringify(p)); }
  function slotPayload() { return slotClone(serialize()); }

  function slotEnsurePopup() {
    if (SW.popup) return SW.popup;
    var p = document.createElement('div');
    p.className = 'slot-popup';
    p.id = 'slotPopup';
    p.innerHTML =
      '<div class="slot-popup-head" id="slotDragHandle">' +
        '<span class="slot-popup-title">Slot Swapper</span>' +
        '<button type="button" class="slot-x" id="slotX" title="Close">×</button>' +
      '</div>' +
      '<div class="slot-count"><b id="slotCount">0</b><small>slots swapped</small></div>' +
      '<p class="slot-hint" id="slotHint"></p>' +
      '<div class="slot-row">' +
        '<button type="button" id="slotUndo">Undo</button>' +
        '<button type="button" id="slotRedo">Redo</button>' +
      '</div>' +
      '<button type="button" class="slot-finish" id="slotFinish">Finish</button>' +
      '<div class="slot-menu3" id="slotMenu3" hidden>' +
        '<button type="button" class="slot-save" id="slotSave">Save Hive</button>' +
        '<button type="button" id="slotContinue">Continue</button>' +
        '<button type="button" class="slot-again" id="slotAgain">Start again</button>' +
      '</div>';
    document.body.appendChild(p);
    SW.popup = p;

    p.querySelector('#slotX').addEventListener('click', slotX);
    p.querySelector('#slotFinish').addEventListener('click', slotFinish);
    p.querySelector('#slotSave').addEventListener('click', slotSave);
    p.querySelector('#slotContinue').addEventListener('click', slotContinue);
    p.querySelector('#slotAgain').addEventListener('click', slotAgain);
    p.querySelector('#slotUndo').addEventListener('click', function () {
      if (!SW) return;
      if (SW.phase === 'finished') finUndo(); else countedUndo();
    });
    p.querySelector('#slotRedo').addEventListener('click', function () {
      if (!SW) return;
      if (SW.phase === 'finished') finRedo(); else countedRedo();
    });
    slotMakeDraggable(p);
    return p;
  }

  function slotMakeDraggable(popup) {
    var handle = popup.querySelector('#slotDragHandle');
    if (!handle) return;
    var pdrag = false, moved = false, justDragged = false;
    var sx = 0, sy = 0, ox = 0, oy = 0;
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      pdrag = true; moved = false; justDragged = false;
      sx = e.clientX; sy = e.clientY;
      var r = popup.getBoundingClientRect();
      ox = r.left; oy = r.top;
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    handle.addEventListener('pointermove', function (e) {
      if (!pdrag) return;
      if (Math.abs(e.clientX - sx) > 3 || Math.abs(e.clientY - sy) > 3) moved = true;
      var nx = ox + (e.clientX - sx), ny = oy + (e.clientY - sy);
      // Free dragging: no viewport clamping, so the panel can be pushed
      // partly off-screen to clear the hive. Clear mobile auto margins.
      popup.style.margin = '0';
      popup.style.left = nx + 'px';
      popup.style.top = ny + 'px';
      popup.style.right = 'auto';
      popup.style.bottom = 'auto';
    });
    function end() {
      if (pdrag && moved) {
        justDragged = true;
        setTimeout(function () { justDragged = false; }, 350);
      }
      pdrag = false;
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);

    /* Mobile: if the panel was pushed off-screen, a plain tap (not a drag,
       not a button) brings it back into view. */
    popup.addEventListener('click', function (e) {
      if (justDragged) { justDragged = false; return; }
      if (e.target && e.target.closest && e.target.closest('button')) return;
      var r = popup.getBoundingClientRect();
      var vw = window.innerWidth, vh = window.innerHeight, m = 8;
      var off = r.left < -24 || r.right > vw + 24 || r.top < -24 || r.bottom > vh + 24;
      if (!off) return;
      var w = popup.offsetWidth, h = popup.offsetHeight;
      var nx = Math.min(Math.max(r.left, m), Math.max(m, vw - w - m));
      var ny = Math.min(Math.max(r.top, m), Math.max(m, vh - h - m));
      popup.style.margin = '0';
      popup.style.right = 'auto';
      popup.style.bottom = 'auto';
      popup.style.left = nx + 'px';
      popup.style.top = ny + 'px';
    });
  }

  function slotUpdatePopup() {
    if (!SW || !SW.popup) return;
    var countEl = document.getElementById('slotCount');
    var undo = document.getElementById('slotUndo');
    var redo = document.getElementById('slotRedo');
    if (countEl) countEl.textContent = SW.phase === 'finished' ? SW.frozenCount : SW.undo.length;
    if (SW.phase === 'finished') {
      if (undo) undo.disabled = !SW.finUndo.length;
      if (redo) redo.disabled = !SW.finRedo.length;
    } else {
      if (undo) undo.disabled = !SW.undo.length;
      if (redo) redo.disabled = !SW.redo.length;
    }
  }

  function slotSetPhaseUI() {
    if (!SW || !SW.popup) return;
    var p = SW.popup;
    var finished = SW.phase === 'finished';
    p.querySelector('#slotMenu3').hidden = !finished;
    p.querySelector('#slotFinish').style.display = finished ? 'none' : '';
    p.querySelector('#slotX').style.display = finished ? 'none' : '';
    p.querySelector('#slotHint').textContent = finished ? SLOT_FIN_HINT : SLOT_ACTIVE_HINT;
    slotUpdatePopup();
  }

  /* counted (active-phase) swap/move history: delta inverse, keeps unrelated cells */
  function slotCountedCommit(st) {
    if (!SW) return;
    SW.undo.push(st);
    SW.redo = [];
    if (SW.finWipeOnNext) { SW.finUndo = []; SW.finRedo = []; SW.finWipeOnNext = false; }
    slotUpdatePopup();
  }
  function applyDeltaBefore(st) {
    if (st.src) state.cells.set(st.sk, JSON.parse(JSON.stringify(st.src)));
    if (st.tgt) state.cells.set(st.tk, JSON.parse(JSON.stringify(st.tgt)));
    else state.cells.delete(st.tk);
  }
  function applyDeltaAfter(st) {
    if (st.swap) {
      state.cells.set(st.sk, JSON.parse(JSON.stringify(st.tgt)));
      state.cells.set(st.tk, JSON.parse(JSON.stringify(st.src)));
    } else {
      state.cells.delete(st.sk);
      state.cells.set(st.tk, JSON.parse(JSON.stringify(st.src)));
    }
  }
  function countedUndo() {
    if (!SW || SW.phase !== 'active' || !SW.undo.length) return;
    var st = SW.undo.pop();
    applyDeltaBefore(st);
    SW.redo.push(st);
    refresh(); slotUpdatePopup();
  }
  function countedRedo() {
    if (!SW || SW.phase !== 'active' || !SW.redo.length) return;
    var st = SW.redo.pop();
    applyDeltaAfter(st);
    SW.undo.push(st);
    refresh(); slotUpdatePopup();
  }

  /* finished-phase free edits: full-hive mementos, temporary undo/redo only while finished */
  function finGestureStart(e) {
    if (!SW || SW.phase !== 'finished') return;
    if (!e.target || !e.target.closest) return;
    if (e.target.closest('.slot-popup,.slot-confirm,#slotSwapperBtn')) return;
    if (SW.finTracking) return;
    SW.finTracking = true;
    SW.finBefore = slotPayload();
  }
  function finGestureEnd() {
    if (!SW || SW.phase !== 'finished' || !SW.finTracking) return;
    var before = SW.finBefore;
    SW.finTracking = false;
    SW.finBefore = null;
    setTimeout(function () {
      if (!SW || SW.phase !== 'finished' || !before) return;
      var after = slotPayload();
      if (JSON.stringify(after.cells) !== JSON.stringify(before.cells)) {
        SW.finUndo.push({ before: before, after: after });
        SW.finRedo = [];
        slotUpdatePopup();
      }
    }, 0);
  }
  function finUndo() {
    if (!SW || SW.phase !== 'finished' || !SW.finUndo.length) return;
    var m = SW.finUndo.pop();
    SW.finRedo.push(m);
    loadPayload(m.before);
    slotUpdatePopup();
  }
  function finRedo() {
    if (!SW || SW.phase !== 'finished' || !SW.finRedo.length) return;
    var m = SW.finRedo.pop();
    SW.finUndo.push(m);
    loadPayload(m.after);
    slotUpdatePopup();
  }

  document.addEventListener('pointerdown', finGestureStart, true);
  document.addEventListener('focusin', finGestureStart, true);
  document.addEventListener('pointerup', finGestureEnd, true);
  document.addEventListener('change', finGestureEnd, true);
  document.addEventListener('focusout', finGestureEnd, true);
  document.addEventListener('pointercancel', finGestureEnd, true);

  function slotConfirm(o) {
    var old = document.getElementById('slotConfirm');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.className = 'slot-confirm';
    ov.id = 'slotConfirm';
    ov.innerHTML =
      '<div class="slot-confirm-card">' +
        (o.title ? '<div style="font-size:15px;font-weight:800;margin-bottom:8px;color:var(--text)">' + esc(o.title) + '</div>' : '') +
        '<div class="slot-confirm-msg">' + esc(o.msg || '') + '</div>' +
        '<div class="slot-confirm-actions">' +
          '<button type="button" class="slot-confirm-cancel">' + esc(o.cancelText || 'Cancel') + '</button>' +
          '<button type="button" class="slot-confirm-ok">' + esc(o.okText || 'OK') + '</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    function close() { ov.remove(); }
    ov.querySelector('.slot-confirm-cancel').addEventListener('click', function () { close(); if (o.onCancel) o.onCancel(); });
    ov.querySelector('.slot-confirm-ok').addEventListener('click', function () { close(); if (o.onOk) o.onOk(); });
    ov.addEventListener('click', function (e) { if (e.target === ov) { close(); if (o.onCancel) o.onCancel(); } });
  }

  function slotStart() {
    if (SW) return;
    SW = {
      phase: 'active',
      startPayload: slotPayload(),
      frozenCount: 0,
      undo: [], redo: [],
      finUndo: [], finRedo: [],
      finTracking: false, finBefore: null, finWipeOnNext: false,
      popup: null
    };
    document.body.classList.add('slot-active', 'slot-open');
    slotEnsurePopup();
    slotSetPhaseUI();
  }
  function slotClose() {
    var p = document.getElementById('slotPopup'); if (p) p.remove();
    var c = document.getElementById('slotConfirm'); if (c) c.remove();
    document.body.classList.remove('slot-active', 'slot-open');
    SW = null;
    ghReset();
  }
  function slotResetToStart() {
    if (!SW) return;
    loadPayload(slotClone(SW.startPayload));
    SW.undo = []; SW.redo = [];
    SW.finUndo = []; SW.finRedo = [];
    SW.finTracking = false; SW.finBefore = null; SW.finWipeOnNext = false;
    SW.frozenCount = 0;
    SW.phase = 'active';
    document.body.classList.add('slot-active');
    slotSetPhaseUI();
    toast('Slot Swapper reset.');
  }
  function slotFinish() {
    if (!SW || SW.phase !== 'active') return;
    SW.phase = 'finished';
    SW.frozenCount = SW.undo.length;
    SW.finUndo = []; SW.finRedo = [];
    SW.finTracking = false; SW.finBefore = null; SW.finWipeOnNext = false;
    document.body.classList.remove('slot-active');
    slotSetPhaseUI();
  }
  function slotContinue() {
    if (!SW || SW.phase !== 'finished') return;
    SW.phase = 'active';
    SW.finWipeOnNext = true;
    SW.finTracking = false; SW.finBefore = null;
    document.body.classList.add('slot-active');
    slotSetPhaseUI();
  }
  function slotSave() {
    slotClose();
    toast('Hive saved.');
  }
  function slotAgain() { slotResetToStart(); }
  function slotX() {
    if (!SW || SW.phase !== 'active') return;
    slotConfirm({
      title: 'Close Slot Swapper?',
      msg: 'All changes to the hive will be undone to the state before the Slot Swapper counter was activated.',
      okText: 'Close & undo',
      cancelText: 'Keep swapping',
      danger: true,
      onOk: function () {
        if (SW) loadPayload(slotClone(SW.startPayload));
        slotClose();
      }
    });
  }
  function slotOpenNewSessionConfirm() {
    slotConfirm({
      title: 'Start a new session?',
      msg: 'This resets your current Slot Swapper session and undoes its swaps.',
      okText: 'Start new',
      cancelText: 'Keep going',
      danger: true,
      onOk: function () { slotResetToStart(); }
    });
  }

  var slotEntryBtn = document.getElementById('slotSwapperBtn');
  if (slotEntryBtn) slotEntryBtn.addEventListener('click', function () {
    if (SW) slotOpenNewSessionConfirm(); else slotStart();
  });

  /* ---------------------------------------------------------------- global undo/redo */
  var GH_LIMIT = 120;
  var GH = { undo: [], redo: [], active: false, before: null, field: false, timer: null };

  function ghClone() { return JSON.parse(JSON.stringify(serialize())); }
  function ghUpdate() {
    var u = document.getElementById('histUndo'), r = document.getElementById('histRedo');
    if (u) u.disabled = !SW && GH.undo.length === 0;
    if (r) r.disabled = !SW && GH.redo.length === 0;
  }
  function ghReset() {
    if (GH.timer) { clearTimeout(GH.timer); GH.timer = null; }
    GH.undo = []; GH.redo = [];
    GH.active = false; GH.before = null; GH.field = false;
    ghUpdate();
  }
  function ghExcluded(t) {
    return !!(t && t.closest && t.closest('.slot-popup,.slot-confirm,#slotSwapperBtn,#histUndo,#histRedo,.opt-wrap,.opt-menu,#notice,#mobileMenu,#mobileMenuBtn,#mobileMenuBackdrop,#helpMenu'));
  }
  function ghIsField(t) {
    return !!(t && t.closest && t.closest('input,select,textarea,[contenteditable]'));
  }
  function ghBegin(e) {
    if (SW || GH.active) return;
    if (ghExcluded(e.target)) return;
    GH.active = true;
    GH.field = ghIsField(e.target);
    GH.before = ghClone();
  }
  function ghScheduleEnd(e) {
    if (!GH.active) return;
    var type = e && e.type;
    /* Form-field gestures continue through native popups/typing; end on change/focusout, not pointerup. */
    if (GH.field && (type === 'pointerup' || type === 'pointercancel')) return;
    if (GH.timer) return;
    GH.timer = setTimeout(function () {
      GH.timer = null;
      if (!GH.active) return;
      var before = GH.before;
      GH.active = false; GH.before = null; GH.field = false;
      if (SW || !before) return;
      var after = ghClone();
      if (JSON.stringify(after.cells) !== JSON.stringify(before.cells)) {
        GH.undo.push({ before: before, after: after });
        if (GH.undo.length > GH_LIMIT) GH.undo.shift();
        GH.redo.length = 0;
        ghUpdate();
      }
    }, 60);
  }
  function ghUndo() {
    if (SW || GH.active || GH.timer || !GH.undo.length) return;
    var act = GH.undo.pop();
    if (act && typeof act.undo === 'function') act.undo();
    else loadPayload(act.before);
    GH.redo.push(act);
    ghUpdate();
  }
  function ghRedo() {
    if (SW || GH.active || GH.timer || !GH.redo.length) return;
    var act = GH.redo.pop();
    if (act && typeof act.redo === 'function') act.redo();
    else loadPayload(act.after);
    GH.undo.push(act);
    ghUpdate();
  }
  /* Record a non-hive action (e.g. deleting a saved hive) so the same Undo/Redo
     buttons reverse it through its own inverse/redo callbacks. */
  function ghRecordCustom(entry) {
    if (SW) return;
    GH.undo.push(entry);
    if (GH.undo.length > GH_LIMIT) GH.undo.shift();
    GH.redo.length = 0;
    ghUpdate();
  }
  function ghRecordSavedDelete(saveObj, index) {
    ghRecordCustom({
      saveId: saveObj && saveObj.id,
      undo: function () {
        if (!saveObj) return;
        var list = readSaves().filter(function (s) { return s.id !== saveObj.id; });
        var at = Math.max(0, Math.min(index, list.length));
        list.splice(at, 0, saveObj);
        writeSaves(list);
        renderSaves();
      },
      redo: function () {
        if (!saveObj) return;
        writeSaves(readSaves().filter(function (s) { return s.id !== saveObj.id; }));
        renderSaves();
      }
    });
  }

  document.addEventListener('pointerdown', ghBegin, true);
  document.addEventListener('dragstart', ghBegin, true);
  document.addEventListener('focusin', ghBegin, true);
  document.addEventListener('pointerup', ghScheduleEnd, true);
  document.addEventListener('pointercancel', ghScheduleEnd, true);
  document.addEventListener('drop', ghScheduleEnd, true);
  document.addEventListener('dragend', ghScheduleEnd, true);
  document.addEventListener('change', ghScheduleEnd, true);
  document.addEventListener('focusout', ghScheduleEnd, true);

  var histUndoBtn = document.getElementById('histUndo');
  var histRedoBtn = document.getElementById('histRedo');
  if (histUndoBtn) histUndoBtn.addEventListener('click', ghUndo);
  if (histRedoBtn) histRedoBtn.addEventListener('click', ghRedo);
  document.addEventListener('keydown', function (e) {
    if (SW) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    var k = String(e.key || '').toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); ghUndo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); ghRedo(); }
  });
  ghUpdate();

  /* ---------------------------------------------------------------- drag & drop from panels */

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

  function renderCount() {
    var counts = exportBeeCounts();
    var total = counts.reduce(function (s, r) { return s + r.count; }, 0);
    if (!total) {
      els.countBody.innerHTML = '<div class="empty-state">Place bees in the hive to see counts.</div>';
      return;
    }
    var html = '<div class="section-label"><span>Bee counts</span><span>' + total + ' total</span></div>';
    html += '<ul class="bonus-list">' + counts.map(function (row) {
      var faces = '<span class="bonus-faces"><span class="bonus-face">' + faceHTML(row.name, 'bee-face-xs') + '</span></span>';
      return '<li class="bonus-item" title="' + esc(row.name) + '">' +
        faces +
        '<span><b>&times;' + row.count + '</b> ' + esc(row.name) + '</span>' +
        '</li>';
    }).join('') + '</ul>';
    els.countBody.innerHTML = html;
  }

  function renderCombos() {
    var byId = new Map();
    state.combos.forEach(function (found) {
      var c = found.combo;
      var cur = byId.get(c.id);
      if (cur) { cur.copies++; } else { byId.set(c.id, { combo: c, copies: 1 }); }
    });
    var rows = [];
    byId.forEach(function (v) { rows.push(v); });
    rows.sort(function (a, b) {
      return (b.copies - a.copies) || a.combo.name.localeCompare(b.combo.name);
    });
    var total = state.combos.length;
    if (!rows.length) {
      els.combosBody.innerHTML = '<div class="empty-state">No combos detected yet.<br>Drag one in from the combo library.</div>';
      return;
    }
    var html = '<div class="section-label"><span>Active combos</span><span>' + total + '</span></div>';
    html += '<ul class="bonus-list">' + rows.map(function (r) {
      var c = r.combo;
      var copies = r.copies > 1 ? ' &times;' + r.copies : '';
      var swatch = '<span style="flex:none;width:20px;height:20px;border-radius:6px;background:' + c.color +
        ';border:2px solid rgba(255,255,255,.28)"></span>';
      return '<li class="bonus-item" title="' + esc(c.name) + '">' +
        swatch +
        '<span><b>' + esc(c.name) + '</b>' + copies + ' &middot; ' + c.size + ' bees</span>' +
        '</li>';
    }).join('') + '</ul>';
    els.combosBody.innerHTML = html;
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
    activeTab = tab;
    var buttons = els.sideTabs.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', buttons[i].dataset.tab === tab);
    }
    $('beePane').hidden = tab !== 'bee';
    $('statsPane').hidden = tab !== 'stats';
    $('bonusesPane').hidden = tab !== 'bonuses';
    $('countPane').hidden = tab !== 'count';
    $('combosPane').hidden = tab !== 'combos';
    if (tab === 'bee') renderBeeTab();
    if (tab === 'stats') renderStats();
    if (tab === 'bonuses') renderBonuses();
    if (tab === 'count') renderCount();
    if (tab === 'combos') renderCombos();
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

  /* Compact hive code (prefix "h1."): bit-packed binary in URL-safe base64.
     Fixed bee/mutation orders keep old codes readable across releases; append
     new entries at the end instead of reordering. Unsupported data falls back
     to the legacy JSON base64 code, which decodeState still accepts. */
  var CODE_BEE_ORDER = [
    'Baby', 'Basic', 'Bear', 'Bomber', 'Brave', 'Bubble', 'Bucko', 'Bumble', 'Buoyant', 'Carpenter',
    'Cobalt', 'Commander', 'Cool', 'Crimson', 'Demo', 'Demon', 'Diamond', 'Digital', 'Exhausted', 'Festive',
    'Fire', 'Frosty', 'Fuzzy', 'Gummy', 'Hasty', 'Honey', 'Lion', 'Looker', 'Music', 'Ninja',
    'Photon', 'Precise', 'Puppy', 'Rad', 'Rage', 'Rascal', 'Riley', 'Shocked', 'Shy', 'Spicy',
    'Stubborn', 'Tabby', 'Tadpole', 'Vector', 'Vicious', 'Windy'
  ];
  var CODE_MUT_ORDER = [
    'ConvRateMul', 'ConvRateAdd', 'AttackMul', 'AttackAdd', 'GatherMul', 'GatherAdd',
    'Energy', 'InstantConversion', 'Movespeed', 'CriticalChance', 'AbilityRate'
  ];
  var CODE_BEE_INDEX = {};
  CODE_BEE_ORDER.forEach(function (b, i) { CODE_BEE_INDEX[b] = i; });
  var CODE_MUT_INDEX = {};
  CODE_MUT_ORDER.forEach(function (m, i) { CODE_MUT_INDEX[m] = i; });
  var CODE_PREFIX = 'h1.';

  function CodeBits() { this.bytes = []; this.cur = 0; this.n = 0; }
  CodeBits.prototype.put = function (val, bits) {
    val = val >>> 0;
    for (var i = 0; i < bits; i++) {
      if ((val >>> i) & 1) this.cur |= (1 << this.n);
      this.n++;
      if (this.n === 8) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; }
    }
  };
  CodeBits.prototype.finish = function () {
    if (this.n) { this.bytes.push(this.cur); this.cur = 0; this.n = 0; }
    return this.bytes;
  };

  function CodeReader(bytes) { this.bytes = bytes; this.pos = 0; }
  CodeReader.prototype.get = function (bits) {
    var v = 0;
    for (var i = 0; i < bits; i++) {
      var idx = this.pos >> 3;
      if (idx >= this.bytes.length) return -1;
      if ((this.bytes[idx] >>> (this.pos & 7)) & 1) v |= (1 << i);
      this.pos++;
    }
    return v;
  };

  function bytesToCode(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function codeToBytes(str) {
    var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var out = [];
    for (var i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i));
    return out;
  }

  function writeCodeBee(bits, bee, gifted, level, mutId, mutVal) {
    if (!Object.prototype.hasOwnProperty.call(CODE_BEE_INDEX, bee)) return false;
    bits.put(CODE_BEE_INDEX[bee], 6);
    bits.put(gifted ? 1 : 0, 1);
    bits.put(clampLevel(level) - 1, 5);
    if (mutId) {
      if (!Object.prototype.hasOwnProperty.call(CODE_MUT_INDEX, mutId)) return false;
      var scaled = Math.round((Number(mutVal) || 0) * 100);
      if (!isFinite(scaled) || scaled < 0 || scaled > 16383) return false;
      bits.put(1, 1);
      bits.put(CODE_MUT_INDEX[mutId], 4);
      bits.put(scaled, 14);
    } else {
      bits.put(0, 1);
    }
    return true;
  }

  function readCodeBee(rd) {
    var bi = rd.get(6); if (bi < 0 || bi >= CODE_BEE_ORDER.length) return null;
    var gifted = rd.get(1); if (gifted < 0) return null;
    var lv = rd.get(5); if (lv < 0) return null;
    var hasMut = rd.get(1); if (hasMut < 0) return null;
    var mutId = null, mutVal = null;
    if (hasMut) {
      var mi = rd.get(4); if (mi < 0 || mi >= CODE_MUT_ORDER.length) return null;
      var scaled = rd.get(14); if (scaled < 0) return null;
      mutId = CODE_MUT_ORDER[mi];
      mutVal = scaled / 100;
    }
    return { bee: CODE_BEE_ORDER[bi], gifted: gifted === 1, level: lv + 1, mutId: mutId, mutVal: mutVal };
  }

  function encodeCompact(payload) {
    if (!payload || !Array.isArray(payload.cells)) return null;
    var slots = Math.round(Number(payload.slots));
    if (!isFinite(slots) || slots < 25 || slots > 50) return null;
    var cells = payload.cells.slice().sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
    if (cells.length > 50) return null;
    var bits = new CodeBits();
    bits.put(slots - 25, 5);
    bits.put(payload.free ? 1 : 0, 1);
    bits.put(cells.length, 6);
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      var col = Number(c[0]), up = Number(c[1]);
      if (!(col >= 1 && col <= 5) || !(up >= 0 && up <= 31)) return null;
      bits.put(col - 1, 3);
      bits.put(up, 5);
      if (!writeCodeBee(bits, c[2], c[3], c[4], c[5], c[6])) return null;
      var alt = c[8];
      if (Array.isArray(alt) && alt.length >= 3) {
        bits.put(1, 1);
        if (!writeCodeBee(bits, alt[0], alt[1], alt[2], alt[3], alt[4])) return null;
      } else {
        bits.put(0, 1);
      }
    }
    return CODE_PREFIX + bytesToCode(bits.finish());
  }

  function decodeCompact(body) {
    var bytes = codeToBytes(body);
    var rd = new CodeReader(bytes);
    var sv = rd.get(5); if (sv < 0) return null;
    var free = rd.get(1); if (free < 0) return null;
    var count = rd.get(6); if (count < 0 || count > 50) return null;
    var cells = [];
    for (var i = 0; i < count; i++) {
      var col = rd.get(3); if (col < 0) return null;
      var up = rd.get(5); if (up < 0) return null;
      var c = readCodeBee(rd); if (!c) return null;
      var hasAlt = rd.get(1); if (hasAlt < 0) return null;
      var alt = null;
      if (hasAlt) {
        var a = readCodeBee(rd); if (!a) return null;
        alt = [a.bee, a.gifted ? 1 : 0, a.level, a.mutId, a.mutVal];
      }
      cells.push([col + 1, up, c.bee, c.gifted ? 1 : 0, c.level, c.mutId, c.mutVal, null, alt]);
    }
    return { v: 3, slots: sv + 25, free: free, cells: cells };
  }

  function encodeState() {
    var payload = serialize();
    try {
      var compact = encodeCompact(payload);
      if (compact) return compact;
    } catch (err) { /* fall back to legacy JSON code */ }
    var json = JSON.stringify(payload);
    return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeState(str) {
    try {
      var s = String(str || '').trim();
      if (s.indexOf(CODE_PREFIX) === 0) return decodeCompact(s.slice(CODE_PREFIX.length));
      s = s.replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(atob(s));
    } catch (err) {
      return null;
    }
  }

  function updateFreePlace() {
    if (els.freePlaceBtn) {
      els.freePlaceBtn.classList.toggle('active', state.freePlace);
      els.freePlaceBtn.setAttribute('aria-pressed', String(state.freePlace));
    }
    if (els.mmFreePlace) {
      els.mmFreePlace.classList.toggle('active', state.freePlace);
      els.mmFreePlace.setAttribute('aria-pressed', String(state.freePlace));
    }
    if (els.mmFreePlaceState) els.mmFreePlaceState.textContent = state.freePlace ? 'On' : 'Off';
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

  function syncExportSort() {
    var cb = document.getElementById('exportCounts');
    var row = document.getElementById('exportSortRow');
    var sel = document.getElementById('exportSort');
    if (!cb || !row) return;
    var off = !cb.checked;
    row.classList.toggle('is-off', off);
    if (sel) sel.disabled = off;
  }

  function openExportMenu() {
    els.exportMenu.hidden = false;
    syncExportSort();
    els.exportGo.focus();
  }

  function closeExportMenu() {
    els.exportMenu.hidden = true;
  }

  function runExport() {
    closeExportMenu();
    exportPNG({ counts: els.exportCounts.checked, combos: els.exportCombos.checked });
  }

  var exportCountsCb = document.getElementById('exportCounts');
  if (exportCountsCb) exportCountsCb.addEventListener('change', syncExportSort);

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
      var delIndex = found ? saves.indexOf(found) : -1;
      var removedSave = found;
      saves = saves.filter(function (s) { return s.id !== id; });
      writeSaves(saves);
      renderSaves();
      if (removedSave) ghRecordSavedDelete(removedSave, delIndex < 0 ? saves.length : delIndex);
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

    var size = r * 1.15;
    var face = tintedFace(entry.bee);
    var altBee = entry.alt && entry.alt.bee ? String(entry.alt.bee) : null;
    var altFace = (altBee && altBee !== entry.bee && D.BEES[altBee]) ? tintedFace(altBee) : null;
    var drawFaceImg = function (img) { if (img) ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size); };

    if (face && altFace) {
      /* Diagonal split, top-right(V5) -> bottom-left(V2): main upper-left, alt lower-right. */
      var V = [];
      for (var vi = 0; vi < 6; vi++) {
        var va = (Math.PI / 3) * vi;
        V.push({ x: cx + r * Math.cos(va), y: cy + r * Math.sin(va) });
      }
      var hexClipped = function (pts, img) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (var pi = 1; pi < pts.length; pi++) ctx.lineTo(pts[pi].x, pts[pi].y);
        ctx.closePath();
        ctx.clip();
        drawFaceImg(img);
        ctx.restore();
      };
      hexClipped([V[5], V[4], V[3], V[2]], face);
      hexClipped([V[5], V[0], V[1], V[2]], altFace);
      var dF = 0.8; // keep the divider inside the face; don't cross the gold rim/outline
      var d5x = cx + (V[5].x - cx) * dF, d5y = cy + (V[5].y - cy) * dF;
      var d2x = cx + (V[2].x - cx) * dF, d2y = cy + (V[2].y - cy) * dF;
      ctx.beginPath();
      ctx.moveTo(d5x, d5y);
      ctx.lineTo(d2x, d2y);
      ctx.strokeStyle = '#0b0f16';
      ctx.lineWidth = r * 0.08;
      ctx.lineCap = 'round';
      ctx.stroke();
    } else {
      drawFaceImg(face);
    }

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
  var EXPORT_BEE_WIDE = 352;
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

  /* Counts of each main bee type in the visible hive, with selectable ordering.
     Identical bees are grouped (Basic, Cool, Basic -> Basic x2, Cool x1).
     Hive order follows the official slot/unlock path (H.SLOT_ORDER): the bottom
     unlock row first, left to right, winding upward through the offset honeycomb —
     the numbered hive map (slot 1 .. slot 50). */
  function exportBeeCounts(sortMode) {
    if (!sortMode) {
      var sortSel = document.getElementById('exportSort');
      sortMode = sortSel ? sortSel.value : 'rarity-asc';
    }

    var slotIndex = {};
    (H.SLOT_ORDER || []).forEach(function (o, i) { slotIndex[key(o.col, o.up)] = i; });

    var counts = {};
    var firstSlot = {};
    H.visibleCells(state.slots).forEach(function (c) {
      var k = key(c.col, c.up);
      var entry = state.cells.get(k);
      if (!entry) return;
      var name = entry.bee;
      counts[name] = (counts[name] || 0) + 1;
      var si = slotIndex[k];
      if (si === undefined) si = 999;
      if (firstSlot[name] === undefined || si < firstSlot[name]) firstSlot[name] = si;
    });

    var rarityIdx = function (name) {
      var info = D.BEES[name];
      var i = info ? D.RARITY_ORDER.indexOf(info.rarity) : -1;
      return i < 0 ? 999 : i;
    };
    var rows = Object.keys(counts).map(function (name) {
      var si = firstSlot[name];
      return { name: name, count: counts[name], si: (si === undefined ? 999 : si) };
    });
    var hivePath = function (a, b) {
      return (a.si - b.si) || a.name.localeCompare(b.name);
    };

    if (sortMode === 'rarity-desc') {
      rows.sort(function (a, b) { return (rarityIdx(b.name) - rarityIdx(a.name)) || hivePath(a, b); });
    } else {
      rows.sort(function (a, b) { return (rarityIdx(a.name) - rarityIdx(b.name)) || hivePath(a, b); });
    }
    return rows;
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

  function exportBeeLayout(counts, columns, cardW) {
    columns = columns === 2 ? 2 : 1;
    cardW = cardW || EXPORT_CARD_W;
    var innerW = cardW - EXPORT_PAD * 2;
    var colGap = columns === 2 ? 20 : 0;
    var colW = columns === 2 ? (innerW - colGap) / 2 : innerW;
    var y0 = EXPORT_PAD + 26;
    var rowH = 24;
    var total = 0;
    var rows = counts.map(function (row, i) {
      total += row.count;
      var col = i % columns;
      var vr = Math.floor(i / columns);
      return {
        name: row.name,
        count: row.count,
        x: EXPORT_PAD + col * (colW + colGap),
        y: y0 + vr * rowH,
        colW: colW
      };
    });
    var visualRows = columns === 2 ? Math.ceil(counts.length / 2) : counts.length;
    var yEnd = y0 + visualRows * rowH;
    var height = Math.max(yEnd - 8 + EXPORT_PAD, 70);
    return {
      rows: rows,
      total: total,
      height: height,
      columns: columns,
      cardW: cardW,
      colW: colW
    };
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
      var rx = x + row.x;
      var colRight = rx + row.colW;
      var icon = tintedFace(row.name);
      var info = D.BEES[row.name];
      var rarity = (info && D.RARITY_COLORS[info.rarity]) || '#d9dee3';

      roundRect(ctx, rx, ry, 20, 20, 6);
      ctx.fillStyle = rarity;
      ctx.fill();
      ctx.strokeStyle = '#0b0f16';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (icon) ctx.drawImage(icon, rx + 2, ry + 2, 16, 16);

      ctx.font = EXPORT_TEXT.name;
      ctx.fillStyle = '#e9f0fc';
      ctx.fillText(row.name, rx + 28, ry + 14);

      ctx.font = EXPORT_TEXT.meta;
      ctx.fillStyle = '#8b9ab3';
      ctx.textAlign = 'right';
      ctx.fillText('×' + row.count, colRight, ry + 14);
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
    var beeLayout = null;
    if (counts.length) {
      beeLayout = exportBeeLayout(counts, 1);
      if (beeLayout.height > b.h) beeLayout = exportBeeLayout(counts, 2, EXPORT_BEE_WIDE);
    }
    var comboW = comboLayout ? EXPORT_CARD_W : 0;
    var beeW = beeLayout ? beeLayout.cardW : 0;
    var cards = (comboLayout ? 1 : 0) + (beeLayout ? 1 : 0);
    var panelW = comboW + beeW + (cards > 1 ? EXPORT_CARD_GAP : 0);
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
      drawComboCard(ctx, cardX, b.y, comboW, plateH, comboLayout);
      cardX += comboW + EXPORT_CARD_GAP;
    }
    if (beeLayout) {
      drawBeeCard(ctx, cardX, b.y, beeW, plateH, beeLayout);
    }

    var footerText = 'build-bss-hives.vercel.app';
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

  /* ---------------------------------------------------------------- combo index */
  function ciEffectCategories(c) {
    var e = (c.effect || '').toLowerCase();
    var out = [];
    if (/pollen/.test(e)) out.push('Pollen');
    if (/capacity/.test(e)) out.push('Capacity');
    if (/convert|conversion/.test(e)) out.push('Conversion');
    if (/nectar/.test(e)) out.push('Nectar');
    if (/attack/.test(e)) out.push('Attack');
    if (/stack|duration/.test(e)) out.push('Stacks & duration');
    if (/lob/.test(e)) out.push('Lobs');
    if (/star/.test(e)) out.push('Shooting Stars');
    if (!out.length) out.push('Other');
    return out;
  }

  function ciIsFiltered() {
    return state.indexQuery.trim() !== '' ||
      state.indexEffects.size > 0 ||
      state.indexNeeds !== 'all' ||
      state.indexSize !== 'all' ||
      state.indexPickedBees.size > 0;
  }

  function ciFiltered() {
    ensureShapes();
    var list = D.COMBOS.filter(function (c) {
      if (!comboMatchesQuery(c, state.indexQuery)) return false;
      if (state.indexEffects.size) {
        var cats = ciEffectCategories(c);
        var ok = false;
        state.indexEffects.forEach(function (cat) { if (cats.indexOf(cat) !== -1) ok = true; });
        if (!ok) return false;
      }
      var needs = state.indexNeeds;
      if (needs === 'gifted' && !c.slots.every(function (s) { return s.gifted; })) return false;
      if (needs === 'mutation' && !c.mutation) return false;
      if (needs === 'any') {
        if (c.slots.some(function (s) { return s.gifted; }) || c.mutation) return false;
      }
      if (state.indexSize !== 'all') {
        var n = c.slots.length;
        if (state.indexSize === '3' && n !== 3) return false;
        if (state.indexSize === '4' && n !== 4) return false;
        if (state.indexSize === '5+' && n < 5) return false;
      }
      if (state.indexPickedBees.size) {
        var comboBees = c.bees;
        if (state.indexBeeMode === 'all') {
          var ok2 = true;
          state.indexPickedBees.forEach(function (b) { if (comboBees.indexOf(b) === -1) ok2 = false; });
          if (!ok2) return false;
        } else {
          for (var i = 0; i < comboBees.length; i++) {
            if (!state.indexPickedBees.has(comboBees[i])) return false;
          }
        }
      }
      if (state.indexShapes.size && !state.indexShapes.has(c._shapeKey)) return false;
      return true;
    });
    var sort = state.indexSort;
    list = list.slice().sort(function (a, b) {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'fewest') return a.slots.length - b.slots.length;
      if (sort === 'most') return b.slots.length - a.slots.length;
      return D.COMBOS.indexOf(a) - D.COMBOS.indexOf(b);
    });
    return list;
  }

  function renderCiBeeGrid() {
    if (!els.ciBeeGrid) return;
    var beeList = D.BEE_NAMES.slice().sort(function (a, b) {
      var ra = D.RARITY_ORDER.indexOf(D.BEES[a].rarity);
      var rb = D.RARITY_ORDER.indexOf(D.BEES[b].rarity);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b);
    });
    var html = '';
    beeList.forEach(function (name) {
      var info = D.BEES[name];
      var color = D.RARITY_COLORS[info.rarity] || '#8b9ab3';
      var sel = state.indexPickedBees.has(name);
      html += '<button type="button" class="ci-bee-btn' + (sel ? ' selected' : '') +
        '" data-bee="' + esc(name) + '" title="' + esc(name) + '" style="--bee-color:' + color + '">' +
        '<img src="assets/bees/color/' + name + '.webp" alt="" draggable="false">' +
        '</button>';
    });
    els.ciBeeGrid.innerHTML = html;
  }

  function updateCiCaption() {
    if (!els.ciBeeCaption) return;
    var msg = state.indexBeeMode === 'only'
      ? 'Shows combos that only use the bees you pick.'
      : 'Shows combos that use every bee you pick.';
    els.ciBeeCaption.textContent = msg;
  }

  function comboShapeKey(slots) {
    var minC = Infinity, minR = Infinity;
    slots.forEach(function (s) {
      if (s.c < minC) minC = s.c;
      if (s.r < minR) minR = s.r;
    });
    var pts = slots.map(function (s) { return (s.c - minC) + ',' + (s.r - minR); });
    return Array.from(new Set(pts)).sort().join('|');
  }

  var SHAPE_LIST = null;
  function ensureShapes() {
    if (SHAPE_LIST) return SHAPE_LIST;
    var groups = new Map();
    D.COMBOS.forEach(function (c) {
      var key = comboShapeKey(c.slots);
      c._shapeKey = key;
      var g = groups.get(key);
      if (!g) { g = { key: key, size: c.slots.length, count: 0, rep: c.id }; groups.set(key, g); }
      g.count++;
    });
    SHAPE_LIST = Array.from(groups.values()).sort(function (a, b) {
      return (a.size - b.size) || (b.count - a.count) || a.rep.localeCompare(b.rep);
    });
    return SHAPE_LIST;
  }

  var shapeTabSize = 3;

  function shapesForTab() {
    return ensureShapes().filter(function (g) { return g.size === shapeTabSize; });
  }

  function selectedShapeSizes() {
    var sizes = new Set();
    ensureShapes().forEach(function (g) {
      if (state.indexShapes.has(g.key)) sizes.add(g.size);
    });
    return sizes;
  }

  function syncShapeTabs() {
    if (!els.ciShapeTabs) return;
    var selSizes = selectedShapeSizes();
    var btns = els.ciShapeTabs.querySelectorAll('button[data-size]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var sz = Number(b.dataset.size);
      b.classList.toggle('active', sz === shapeTabSize);
      b.classList.toggle('has-pick', selSizes.has(sz));
    }
  }

  function buildShapeGrid() {
    if (!els.ciShapeGrid) return;
    var shapes = shapesForTab();
    els.ciShapeGrid.innerHTML = shapes.map(function (g) {
      var rep = comboById(g.rep);
      var icon = rep ? H.shapeSVG(rep.slots, 15) : '';
      var sel = state.indexShapes.has(g.key) ? ' selected' : '';
      return '<button type="button" class="ci-shape-btn' + sel + '" data-shape="' + g.key +
        '" title="' + g.size + '-bee shape · ' + g.count + ' combo' + (g.count === 1 ? '' : 's') + '">' +
        icon + '</button>';
    }).join('');
  }

  function initShapePicker() {
    ensureShapes();
    syncShapeTabs();
    buildShapeGrid();
  }

  var indexCardsBuilt = false;
  var indexCardEls = new Map();
  var ciDetailEl = null;
  var ciEmptyEl = null;
  var ciDetailId = null;
  var indexDomSorted = false;

  function buildIndexCards() {
    indexCardsBuilt = true;
    indexCardEls.clear();
    var html = D.COMBOS.map(function (c) {
      var allGifted = c.slots.length > 0 && c.slots.every(function (s) { return s.gifted; });
      var card = '<div class="ci-card" data-combo="' + c.id + '" style="cursor:pointer">';
      card += '<div class="ci-card-thumb">' + H.previewSVG(c, 16) + '</div>';
      card += '<div class="ci-card-pills">';
      card += '<span class="ci-pill ci-pill-count">' + c.slots.length + ' bees</span>';
      if (allGifted) card += '<span class="ci-pill ci-pill-cond">All gifted</span>';
      if (c.mutation) card += '<span class="ci-pill ci-pill-mut">' + esc(c.mutation) + '</span>';
      card += '</div></div>';
      return card;
    }).join('');
    els.ciGrid.innerHTML = html;

    els.ciGrid.querySelectorAll('.ci-card').forEach(function (el) {
      indexCardEls.set(el.dataset.combo, el);
    });

    ciEmptyEl = document.createElement('div');
    ciEmptyEl.className = 'empty-state';
    ciEmptyEl.style.gridColumn = '1 / -1';
    ciEmptyEl.style.display = 'none';
    ciEmptyEl.textContent = 'No combos match your filters.';

    ciDetailEl = document.createElement('div');
    ciDetailEl.className = 'ci-detail';
    ciDetailEl.style.gridColumn = '1 / -1';
    ciDetailEl.style.display = 'none';

    els.ciGrid.appendChild(ciEmptyEl);
    els.ciGrid.appendChild(ciDetailEl);
  }

  function updateIndexDetail() {
    if (!ciDetailEl) return;
    var id = state.indexExpanded;
    if (!id && !ciDetailId) return;

    indexCardEls.forEach(function (el) { el.classList.remove('expanded'); });

    var cardEl = id ? indexCardEls.get(id) : null;
    var combo = id ? comboById(id) : null;
    var visible = cardEl && cardEl.style.display !== 'none' && combo;

    if (!visible) {
      ciDetailEl.style.display = 'none';
      ciDetailEl.innerHTML = '';
      ciDetailId = null;
      return;
    }

    cardEl.classList.add('expanded');
    if (ciDetailId !== id) {
      ciDetailEl.innerHTML = comboDetail(combo);
      ciDetailId = id;
    }
    ciDetailEl.style.display = '';

    var visCards = Array.prototype.slice.call(
      els.ciGrid.querySelectorAll('.ci-card')
    ).filter(function (el) { return el.style.display !== 'none'; });
    var idx = visCards.indexOf(cardEl);
    var anchor = cardEl;
    if (idx >= 0) {
      var rowTop = cardEl.offsetTop;
      var end = idx;
      while (end + 1 < visCards.length && Math.abs(visCards[end + 1].offsetTop - rowTop) < 2) end++;
      anchor = visCards[end];
    }
    if (anchor.nextElementSibling !== ciDetailEl) anchor.after(ciDetailEl);
  }

  function renderComboIndex() {
    if (!state.indexOpen) return;
    if (!indexCardsBuilt) buildIndexCards();

    var list = ciFiltered();
    var total = D.COMBOS.length;
    var filtered = ciIsFiltered();
    if (els.ciCount) els.ciCount.textContent = filtered ? (list.length + ' of ' + total + ' combos') : (total + ' combos');
    if (els.ciClear) els.ciClear.hidden = !filtered;

    var visible = new Set(list.map(function (c) { return c.id; }));
    indexCardEls.forEach(function (el, id) {
      el.style.display = visible.has(id) ? '' : 'none';
    });

    if (ciEmptyEl) ciEmptyEl.style.display = list.length ? 'none' : '';

    if (state.indexSort !== 'game') {
      list.forEach(function (c) {
        var el = indexCardEls.get(c.id);
        if (el) els.ciGrid.appendChild(el);
      });
      indexDomSorted = true;
    } else if (indexDomSorted) {
      D.COMBOS.forEach(function (c) {
        var el = indexCardEls.get(c.id);
        if (el) els.ciGrid.appendChild(el);
      });
      indexDomSorted = false;
    }

    updateIndexDetail();

    updateCiCaption();
  }

  function openComboIndex() {
    hideComboHover();
    state.indexOpen = true;
    if (els.comboIndexOverlay) {
      els.comboIndexOverlay.classList.add('open');
      els.comboIndexOverlay.removeAttribute('hidden');
    }
    document.body.classList.add('ci-lock');
    renderCiBeeGrid();
    renderComboIndex();
  }

  function closeComboIndex() {
    hideComboHover();
    state.indexExpanded = null;
    state.indexOpen = false;
    if (els.comboIndexOverlay) {
      els.comboIndexOverlay.classList.remove('open');
      els.comboIndexOverlay.setAttribute('hidden', '');
    }
    document.body.classList.remove('ci-lock');
  }

  function ciResetFilters() {
    state.indexExpanded = null;
    state.indexQuery = '';
    state.indexEffects = new Set();
    state.indexNeeds = 'all';
    state.indexSize = 'all';
    state.indexBeeMode = 'all';
    state.indexPickedBees = new Set();
    state.indexShapes = new Set();
    if (els.ciShapeGrid) {
      var shBtns = els.ciShapeGrid.querySelectorAll('.ci-shape-btn');
      for (var si = 0; si < shBtns.length; si++) shBtns[si].classList.remove('selected');
    }
    if (els.ciBeeGrid) {
      var beeBtns = els.ciBeeGrid.querySelectorAll('.ci-bee-btn.selected');
      for (var bi = 0; bi < beeBtns.length; bi++) beeBtns[bi].classList.remove('selected');
    }
    syncShapeTabs();
    if (els.ciSearch) els.ciSearch.value = '';
    if (els.ciSort) { els.ciSort.value = 'game'; state.indexSort = 'game'; }
    if (els.ciEffectPills) {
      var ps = els.ciEffectPills.querySelectorAll('.ci-pill-btn');
      for (var i = 0; i < ps.length; i++) ps[i].classList.remove('active');
    }
    if (els.ciNeedsSeg) {
      var ns = els.ciNeedsSeg.querySelectorAll('button');
      for (var j = 0; j < ns.length; j++) ns[j].classList.toggle('active', ns[j].dataset.needs === 'all');
    }
    if (els.ciSizeSeg) {
      var ss = els.ciSizeSeg.querySelectorAll('button');
      for (var k = 0; k < ss.length; k++) ss[k].classList.toggle('active', ss[k].dataset.size === 'all');
    }
    if (els.ciBeeModeSeg) {
      var bs = els.ciBeeModeSeg.querySelectorAll('button');
      for (var l = 0; l < bs.length; l++) bs[l].classList.toggle('active', bs[l].dataset.beemode === 'all');
    }
    renderComboIndex();
  }

  /* ---------------------------------------------------------------- init */

  function cacheElements() {
    [
      'hive', 'hiveWrap', 'hiveHint', 'hiveCounts', 'beeGrid', 'beeCount', 'beeSearch',
      'rarityTabs', 'giftedToggle', 'levelInput', 'slotRange', 'slotValue', 'slotsUp', 'slotsDown', 'eraserBtn', 'giftAllBtn',
      'levelAllBtn', 'clearBtn', 'comboList', 'comboSearch', 'libraryCount', 'comboIndexBtn', 'sideTabs',
      'beeBody', 'statsBody', 'bonusesBody', 'countBody', 'combosBody', 'toast', 'ghostLabel', 'saveName', 'saveBtn', 'saveList',
      'exportBtn', 'freePlaceBtn', 'optionsBtn', 'optionsMenu', 'pngBtn', 'exportMenu', 'exportCounts', 'exportCombos',
      'exportGo', 'exportClose', 'codeMenu', 'codeText', 'codePaste',
      'codeCopy', 'codeImport', 'codePasteBtn', 'codeClose', 'codeStatus',
      'notice', 'noticeTitle', 'noticeText', 'noticeFaces', 'noticeOk', 'noticeAction',
      'comboIndexOverlay', 'comboIndexBackdrop', 'comboIndexClose', 'ciSearch', 'ciSort', 'ciCount', 'ciClear', 'ciGrid', 'ciBeeGrid', 'ciBeeCaption', 'ciEffectPills', 'ciNeedsSeg', 'ciSizeSeg', 'ciBeeModeSeg', 'ciShapeGrid', 'ciShapeTabs', 'ciShapeClear',
      'mobileMenuBtn', 'mobileMenu', 'mobileMenuBackdrop', 'mobileMenuClose', 'giftedModeSelectMobile',
      'mmSlotSwapper', 'mmFreePlace', 'mmFreePlaceState', 'mmExport', 'mmDownload', 'mmHelp',
      'helpMenu', 'helpBody', 'helpClose'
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

    /* hover preview: show boosts + discovery reward without expanding the tile */
    els.comboList.addEventListener('mouseover', function (e) {
      var tile = e.target.closest ? e.target.closest('.combo-tile') : null;
      if (tile) showComboHover(tile, e.clientX, e.clientY);
      else scheduleHideComboHover();
    });
    els.comboList.addEventListener('mousemove', function (e) {
      if (comboHoverEl && comboHoverEl.style.display === 'block') positionComboHover(e.clientX, e.clientY);
    });
    els.comboList.addEventListener('mouseleave', function (e) {
      if (hoverEntersPopover(e)) { clearComboHoverTimer(); return; }
      scheduleHideComboHover();
    });
    els.comboList.addEventListener('click', hideComboHover);
    els.comboList.addEventListener('scroll', hideComboHover, { passive: true });
    els.comboList.addEventListener('dragstart', hideComboHover);
    window.addEventListener('resize', hideComboHover);

    /* same hover preview for combo index cards */
    if (els.ciGrid) {
      els.ciGrid.addEventListener('mouseover', function (e) {
        var card = e.target.closest ? e.target.closest('.ci-card') : null;
        if (card) showComboHover(card, e.clientX, e.clientY);
        else scheduleHideComboHover();
      });
      els.ciGrid.addEventListener('mousemove', function (e) {
        if (comboHoverEl && comboHoverEl.style.display === 'block') positionComboHover(e.clientX, e.clientY);
      });
      els.ciGrid.addEventListener('mouseleave', function (e) {
        if (hoverEntersPopover(e)) { clearComboHoverTimer(); return; }
        scheduleHideComboHover();
      });
      els.ciGrid.addEventListener('click', hideComboHover);
    }
    if (els.comboIndexOverlay) {
      els.comboIndexOverlay.addEventListener('scroll', hideComboHover, true);
    }

    /* minimize / restore the index filter panel */
    var ciFiltersToggle = document.getElementById('ciFiltersToggle');
    var ciFiltersEl = document.querySelector('.ci-filters');
    if (ciFiltersToggle && ciFiltersEl) {
      ciFiltersToggle.addEventListener('click', function () {
        var collapsed = ciFiltersEl.classList.toggle('collapsed');
        ciFiltersToggle.setAttribute('aria-expanded', String(!collapsed));
        var txt = ciFiltersToggle.querySelector('.ci-ft-text');
        if (txt) txt.textContent = collapsed ? 'Show filters' : 'Hide filters';
        ciFiltersToggle.title = collapsed ? 'Show filters' : 'Minimize filters';
      });
    }

    /* options: gifted bee indicator */
    var GIFT_KEY = 'bss-hive-combos.giftedMode.v1';
    var savedMode = 'both';
    try { savedMode = localStorage.getItem(GIFT_KEY) || 'both'; } catch (e) {}
    if (H.setGiftedMode) H.setGiftedMode(savedMode);
    var optSelect = document.getElementById('giftedModeSelect');
    var optSelectMobile = els.giftedModeSelectMobile;
    if (optSelect) optSelect.value = savedMode;
    if (optSelectMobile) optSelectMobile.value = savedMode;
    function applyGiftedMode(m) {
      if (H.setGiftedMode) H.setGiftedMode(m);
      try { localStorage.setItem(GIFT_KEY, m); } catch (e) {}
      if (els.optionsMenu) els.optionsMenu.classList.remove('open');
      if (optSelect && optSelect.value !== m) optSelect.value = m;
      if (optSelectMobile && optSelectMobile.value !== m) optSelectMobile.value = m;
      if (typeof refresh === 'function') refresh();
      renderComboList();
      renderComboIndex();
    }
    if (els.optionsBtn && els.optionsMenu) {
      els.optionsBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        els.optionsMenu.classList.toggle('open');
      });
      els.optionsMenu.addEventListener('click', function (e) { e.stopPropagation(); });
      document.addEventListener('click', function () {
        els.optionsMenu.classList.remove('open');
      });
    }
    if (optSelect) {
      optSelect.addEventListener('change', function () { applyGiftedMode(optSelect.value); });
    }

    /* mobile three-line menu + help popup */
    var MOBILE_MENU_MQ = '(max-width: 760px), (max-width: 1024px) and (max-height: 520px)';
    function setMobileMenu(open) {
      if (!els.mobileMenu || !els.mobileMenuBtn || !els.mobileMenuBackdrop) return;
      els.mobileMenu.hidden = !open;
      els.mobileMenuBackdrop.hidden = !open;
      els.mobileMenuBtn.setAttribute('aria-expanded', String(open));
      els.mobileMenuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      els.mobileMenuBtn.classList.toggle('active', open);
    }
    function closeMobileMenu() { setMobileMenu(false); }
    if (els.mobileMenuBtn) {
      els.mobileMenuBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        setMobileMenu(els.mobileMenu.hidden);
      });
    }
    if (els.mobileMenuClose) els.mobileMenuClose.addEventListener('click', closeMobileMenu);
    if (els.mobileMenuBackdrop) els.mobileMenuBackdrop.addEventListener('click', closeMobileMenu);
    if (optSelectMobile) {
      optSelectMobile.addEventListener('change', function () {
        applyGiftedMode(optSelectMobile.value);
        closeMobileMenu();
      });
    }
    if (els.mmSlotSwapper) {
      els.mmSlotSwapper.addEventListener('click', function () {
        closeMobileMenu();
        if (SW) slotOpenNewSessionConfirm(); else slotStart();
      });
    }
    if (els.mmFreePlace) {
      els.mmFreePlace.addEventListener('click', function () {
        toggleFreePlace();
        closeMobileMenu();
      });
    }
    if (els.mmExport) {
      els.mmExport.addEventListener('click', function () {
        closeMobileMenu();
        openCodeMenu();
      });
    }
    if (els.mmDownload) {
      els.mmDownload.addEventListener('click', function () {
        closeMobileMenu();
        openExportMenu();
      });
    }

    /* help instructions live in the desktop details card and in the mobile menu popup */
    var helpSource = document.querySelector('.help-card ul');
    if (helpSource && els.helpBody) els.helpBody.innerHTML = helpSource.innerHTML;
    function setHelpMenu(open) {
      if (!els.helpMenu) return;
      els.helpMenu.hidden = !open;
    }
    if (els.mmHelp) {
      els.mmHelp.addEventListener('click', function () {
        closeMobileMenu();
        setHelpMenu(true);
      });
    }
    if (els.helpClose) els.helpClose.addEventListener('click', function () { setHelpMenu(false); });
    if (els.helpMenu) {
      els.helpMenu.addEventListener('click', function (e) {
        if (e.target === els.helpMenu) setHelpMenu(false);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (els.helpMenu && !els.helpMenu.hidden) { setHelpMenu(false); return; }
      if (els.mobileMenu && !els.mobileMenu.hidden) closeMobileMenu();
    });
    if (window.matchMedia) {
      var mobileMenuMq = window.matchMedia(MOBILE_MENU_MQ);
      var onMobileMenuMq = function () { if (!mobileMenuMq.matches) closeMobileMenu(); };
      if (mobileMenuMq.addEventListener) mobileMenuMq.addEventListener('change', onMobileMenuMq);
      else if (mobileMenuMq.addListener) mobileMenuMq.addListener(onMobileMenuMq);
    }

    /* combo index */
    if (els.comboIndexBtn) els.comboIndexBtn.addEventListener('click', openComboIndex);
    if (els.comboIndexClose) els.comboIndexClose.addEventListener('click', closeComboIndex);
    if (els.comboIndexBackdrop) els.comboIndexBackdrop.addEventListener('click', closeComboIndex);
    if (els.ciSearch) els.ciSearch.addEventListener('input', function () {
      state.indexQuery = els.ciSearch.value;
      renderComboIndex();
    });
    if (els.ciSort) els.ciSort.addEventListener('change', function () {
      state.indexSort = els.ciSort.value;
      renderComboIndex();
    });
    if (els.ciEffectPills) els.ciEffectPills.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.ci-pill-btn') : null;
      if (!btn) return;
      var eff = btn.dataset.effect;
      if (state.indexEffects.has(eff)) { state.indexEffects.delete(eff); btn.classList.remove('active'); }
      else { state.indexEffects.add(eff); btn.classList.add('active'); }
      renderComboIndex();
    });
    if (els.ciNeedsSeg) els.ciNeedsSeg.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-needs]') : null;
      if (!btn) return;
      state.indexNeeds = btn.dataset.needs;
      var all = els.ciNeedsSeg.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      renderComboIndex();
    });
    if (els.ciSizeSeg) els.ciSizeSeg.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-size]') : null;
      if (!btn) return;
      state.indexSize = btn.dataset.size;
      var all = els.ciSizeSeg.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      renderComboIndex();
    });
    if (els.ciBeeModeSeg) els.ciBeeModeSeg.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-beemode]') : null;
      if (!btn) return;
      state.indexBeeMode = btn.dataset.beemode;
      var all = els.ciBeeModeSeg.querySelectorAll('button');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === btn);
      updateCiCaption();
      renderComboIndex();
    });
    if (els.ciBeeGrid) els.ciBeeGrid.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.ci-bee-btn') : null;
      if (!btn) return;
      var name = btn.dataset.bee;
      if (state.indexPickedBees.has(name)) { state.indexPickedBees.delete(name); btn.classList.remove('selected'); }
      else { state.indexPickedBees.add(name); btn.classList.add('selected'); }
      renderComboIndex();
    });

    initShapePicker();
    if (els.ciShapeTabs) els.ciShapeTabs.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-size]') : null;
      if (!btn) return;
      shapeTabSize = Number(btn.dataset.size);
      syncShapeTabs();
      buildShapeGrid();
    });
    if (els.ciShapeClear) els.ciShapeClear.addEventListener('click', function () {
      if (!state.indexShapes.size) return;
      state.indexShapes = new Set();
      if (els.ciShapeGrid) {
        var on = els.ciShapeGrid.querySelectorAll('.ci-shape-btn.selected');
        for (var i = 0; i < on.length; i++) on[i].classList.remove('selected');
      }
      syncShapeTabs();
      renderComboIndex();
    });
    if (els.ciShapeGrid) els.ciShapeGrid.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.ci-shape-btn') : null;
      if (!btn) return;
      var key = btn.dataset.shape;
      if (state.indexShapes.has(key)) { state.indexShapes.delete(key); btn.classList.remove('selected'); }
      else { state.indexShapes.add(key); btn.classList.add('selected'); }
      syncShapeTabs();
      renderComboIndex();
    });
    if (els.ciClear) els.ciClear.addEventListener('click', ciResetFilters);
    if (els.ciGrid) els.ciGrid.addEventListener('click', function (e) {
      var place = e.target.closest ? e.target.closest('button[data-place]') : null;
      if (place) {
        armCombo(place.dataset.place);
        closeComboIndex();
        return;
      }
      var card = e.target.closest ? e.target.closest('.ci-card') : null;
      if (card) {
        var id = card.dataset.combo;
        var willOpen = state.indexExpanded !== id;
        state.indexExpanded = willOpen ? id : null;
        renderComboIndex();
        if (willOpen) {
          requestAnimationFrame(function () {
            setTimeout(function () {
              var det = els.ciGrid ? els.ciGrid.querySelector('.ci-detail') : null;
              if (!det) return;
              var scroller = det.closest('.ci-modal');
              if (scroller) {
                var dr = det.getBoundingClientRect();
                var sr = scroller.getBoundingClientRect();
                if (dr.top >= sr.top - 4 && dr.bottom <= sr.bottom + 4) return;
              }
              det.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 70);
          });
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.indexOpen) closeComboIndex();
    });

    var ciResizeT = null;
    window.addEventListener('resize', function () {
      if (!state.indexOpen) return;
      clearTimeout(ciResizeT);
      ciResizeT = setTimeout(renderComboIndex, 150);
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
    els.hive.addEventListener('touchmove', onHiveTouchMove, { passive: false });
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
    els.noticeAction.addEventListener('click', function () {
      var fn = noticeActionRun;
      if (fn) fn();
    });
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
