/* Beequip add-on (parked, not loaded by the site).
 *
 * To restore it, follow README.md in this folder. The module expects:
 *   window.BSS_DATA, window.BSS_STATS_DATA, window.HiveCore,
 *   window.BSS_BEEQUIPS_DATA (beequips-data.js).
 *
 * It provides the Bee-tab section, the hive badge, PNG badge drawing and the
 * share/save packing helpers that the site used before beequips were removed.
 */
(function () {
  var DATA = window.BSS_BEEQUIPS_DATA;
  var BEEQUIPS = (DATA && DATA.BEEQUIPS) || [];
  var ICON_BASE = 'assets/icons/beequips/';

  var byId = {};
  var images = {};
  var query = '';

  BEEQUIPS.forEach(function (b) { byId[b.id] = b; });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function preload() {
    BEEQUIPS.forEach(function (b) {
      var img = new Image();
      img.src = ICON_BASE + b.icon + '.webp';
      images[b.id] = img;
    });
  }

  function sectionHTML(entry) {
    var equips = BEEQUIPS.map(function (b) {
      var on = entry.beequip === b.id;
      return '<button type="button" class="equip-tile' + (on ? ' active' : '') + '" data-equip="' + esc(b.id) +
        '" data-name="' + esc(b.name.toLowerCase()) + '" title="' + esc(b.name + ' - ' + b.rarity) + '">' +
        '<img src="' + ICON_BASE + b.icon + '.webp" alt="" loading="lazy"></button>';
    }).join('');

    return '<div class="section-label"><span>Beequip</span><span>' +
        (entry.beequip ? 'equipped' : 'none') + '</span></div>' +
      '<div class="search"><svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>' +
        '<input class="input input-sm" id="equipSearch" type="text" placeholder="Search beequips" value="' +
        esc(query) + '"></div>' +
      '<div class="equip-grid" id="equipGrid">' + equips + '</div>';
  }

  function filterGrid(root) {
    var grid = root.querySelector ? root.querySelector('#equipGrid') : document.getElementById('equipGrid');
    if (!grid) return;
    var q = query.trim().toLowerCase();
    var tiles = grid.querySelectorAll('.equip-tile');
    for (var i = 0; i < tiles.length; i++) {
      tiles[i].style.display = (!q || tiles[i].dataset.name.indexOf(q) !== -1) ? '' : 'none';
    }
  }

  /* Bind once to the element that holds the Bee tab (survives re-renders). */
  function bind(container, getEntry, onChange) {
    container.addEventListener('click', function (e) {
      var tile = e.target.closest ? e.target.closest('button[data-equip]') : null;
      if (!tile) return;
      var entry = getEntry();
      if (!entry) return;
      entry.beequip = (entry.beequip === tile.dataset.equip) ? null : tile.dataset.equip;
      onChange();
    });

    container.addEventListener('input', function (e) {
      if (e.target.id === 'equipSearch') {
        query = e.target.value;
        filterGrid(container);
      }
    });
  }

  function badgeSVG(H, x, y, entry) {
    if (!entry.beequip || !byId[entry.beequip]) return '';
    var size = H.R * 0.54;
    var bx = x - H.R * 0.54;
    var by = y + H.R * 0.56;
    return '<g pointer-events="none">' +
      '<rect x="' + (bx - size / 2).toFixed(1) + '" y="' + (by - size / 2).toFixed(1) +
      '" width="' + size.toFixed(1) + '" height="' + size.toFixed(1) + '" rx="' + (size * 0.28).toFixed(1) +
      '" fill="#0b0f16" stroke="#000" stroke-width="1.4"/>' +
      '<image href="' + ICON_BASE + byId[entry.beequip].icon + '.webp" x="' + (bx - size / 2 + 1.1).toFixed(1) +
      '" y="' + (by - size / 2 + 1.1).toFixed(1) + '" width="' + (size - 2.2).toFixed(1) +
      '" height="' + (size - 2.2).toFixed(1) + '" preserveAspectRatio="xMidYMid meet"/>' +
      '</g>';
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

  function drawBadge(ctx, cx, cy, r, entry) {
    var img = entry.beequip && images[entry.beequip];
    if (!img || !img.complete) return;
    var size = r * 0.54;
    var bx = cx - r * 0.54 - size / 2;
    var by = cy + r * 0.56 - size / 2;
    roundRect(ctx, bx, by, size, size, size * 0.28);
    ctx.fillStyle = '#0b0f16';
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.drawImage(img, bx + 1.1, by + 1.1, size - 2.2, size - 2.2);
  }

  function pack(entry) { return entry.beequip || null; }
  function unpack(value) { return value ? String(value) : null; }

  window.BSSBeequips = {
    BEEQUIPS: BEEQUIPS,
    byId: byId,
    images: images,
    ICON_BASE: ICON_BASE,
    preload: preload,
    sectionHTML: sectionHTML,
    filterGrid: filterGrid,
    bind: bind,
    badgeSVG: badgeSVG,
    drawBadge: drawBadge,
    pack: pack,
    unpack: unpack
  };
})();
