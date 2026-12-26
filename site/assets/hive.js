/* Hive geometry, combo detection and SVG building blocks.
   Coordinate system: a cell is (col, up).
   col 1..5 (left to right), up increases upwards.
   Odd columns sit on even up values, even columns on odd up values,
   which is what gives the honeycomb its half-row offset. */
(function () {
  var D = window.BSS_DATA;

  var COLS = 5;
  var ROWS = 10;
  var R = 30;
  var SQ3 = Math.sqrt(3);
  var AP = R * SQ3 / 2;      // apothem: centre to edge
  var DX = R * 1.5;          // horizontal distance between column centres
  var MAXUP = ROWS * 2 + 1;  // 21

  var EDGE_DIRS = [
    { angle: 30, dc: 1, du: 1 },
    { angle: 90, dc: 0, du: 2 },
    { angle: 150, dc: -1, du: 1 },
    { angle: 210, dc: -1, du: -1 },
    { angle: 270, dc: 0, du: -2 },
    { angle: 330, dc: 1, du: -1 }
  ];

  function upOf(col, row) {
    return (col % 2 === 0) ? (row * 2 + 1) : (row * 2);
  }

  function rowOf(col, up) {
    return (col % 2 === 0) ? (up - 1) / 2 : up / 2;
  }

  function inGrid(col, up) {
    if (col < 1 || col > COLS) return false;
    if (((col % 2 === 0) !== (up % 2 === 1))) return false;
    var row = rowOf(col, up);
    return row % 1 === 0 && row >= 1 && row <= ROWS;
  }

  /* Official slot order: the first 25 slots are the bottom five rows; each extra
     slot continues left to right, one row at a time. Slot 25 is row 5 col 5,
     slot 26 is row 6 col 1, and slot 50 is row 10 col 5. */
  var SLOT_ORDER = [];
  for (var slotRow = 1; slotRow <= ROWS; slotRow++) {
    for (var slotCol = 1; slotCol <= COLS; slotCol++) {
      SLOT_ORDER.push({ col: slotCol, up: upOf(slotCol, slotRow), row: slotRow });
    }
  }

  var activeCache = {};
  var slotCache = {};

  function slotCells(count) {
    if (slotCache[count]) return slotCache[count];
    var list = SLOT_ORDER.slice(0, count);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      out.push({
        col: list[i].col,
        up: list[i].up,
        row: list[i].row,
        x: xOf(list[i].col),
        y: yOf(list[i].up)
      });
    }
    slotCache[count] = out;
    return out;
  }

  function activeSet(count) {
    if (!activeCache[count]) {
      activeCache[count] = new Set(slotCells(count).map(function (c) { return keyOf(c.col, c.up); }));
    }
    return activeCache[count];
  }

  function validCell(col, up, count) {
    return activeSet(count).has(keyOf(col, up));
  }

  function keyOf(col, up) { return col + ':' + up; }

  function parseKey(key) {
    var p = key.split(':');
    return { col: Number(p[0]), up: Number(p[1]) };
  }

  function xOf(col) { return (col - 1) * DX + R + 10; }

  function yOf(up) { return (MAXUP - up) * AP + R + 10; }

  function hexPoints(cx, cy, r) {
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 3) * i;
      pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }

  function starPoints(cx, cy, outerR, innerR) {
    var pts = [];
    for (var i = 0; i < 10; i++) {
      var r = (i % 2 === 0) ? outerR : innerR;
      var a = (Math.PI / 5) * i - Math.PI / 2;
      pts.push((cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2));
    }
    return pts.join(' ');
  }

  function tintId(fc) {
    if (fc === '20,20,23') return 'tint-dark';
    if (fc === '243,73,45') return 'tint-red';
    if (fc === '59,142,209') return 'tint-blue';
    return null;
  }

  function mutationBadge(cx, cy, r, color) {
    var g = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="rgb(25,25,25)"/>';
    g += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.22).toFixed(2) + '" fill="' + color + '"/>';
    [90, 210, 330].forEach(function (base) {
      var a1 = (base - 28) * Math.PI / 180;
      var a2 = (base + 28) * Math.PI / 180;
      var r1 = r * 0.34, r2 = r * 0.86;
      var x1 = cx + r1 * Math.cos(a1), y1 = cy + r1 * Math.sin(a1);
      var x2 = cx + r2 * Math.cos(a1), y2 = cy + r2 * Math.sin(a1);
      var x3 = cx + r2 * Math.cos(a2), y3 = cy + r2 * Math.sin(a2);
      var x4 = cx + r1 * Math.cos(a2), y4 = cy + r1 * Math.sin(a2);
      g += '<path d="M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
        ' L ' + x2.toFixed(1) + ' ' + y2.toFixed(1) +
        ' A ' + r2.toFixed(1) + ' ' + r2.toFixed(1) + ' 0 0 1 ' + x3.toFixed(1) + ' ' + y3.toFixed(1) +
        ' L ' + x4.toFixed(1) + ' ' + y4.toFixed(1) + ' Z" fill="' + color + '"/>';
    });
    return g;
  }

  var mutationColors = D.MUTATION_COLORS;
  var giftedMode = 'both'; // 'both' | 'outline' | 'star'
  function setGiftedMode(m) { if (m === 'both' || m === 'outline' || m === 'star') giftedMode = m; }

  /* One honeycomb cell: gold rim, rarity fill, gifted ring/star, tinted face. */
  function cellSVG(cx, cy, r, bee, gifted, mutation, opts) {
    var info = D.BEES[bee];
    if (!info) return '';
    var rarity = D.RARITY_COLORS[info.rarity] || '#d9dee3';
    var rim = (opts && opts.rimColor) || '#cf8f0e'; // deep honey-wax gold for hive slots; combo previews pass bright #ffb000
    var out = '';

    out += '<polygon points="' + hexPoints(cx, cy, r + 0.5) + '" fill="' + rim + '"/>';
    var giftedOutline = gifted && (giftedMode === 'both' || giftedMode === 'outline');
    var forceStar = !!(opts && opts.forceGiftedStar);
    var giftedStar = gifted && (forceStar || giftedMode === 'both' || giftedMode === 'star');
    if (giftedOutline) {
      out += '<polygon points="' + hexPoints(cx, cy, r * 0.84) + '" fill="#ffd509"/>';
      out += '<polygon points="' + hexPoints(cx, cy, r * 0.68) + '" fill="' + rarity + '"/>';
    } else {
      out += '<polygon points="' + hexPoints(cx, cy, r * 0.84) + '" fill="' + rarity + '"/>';
    }

    var size = r * 1.15;
    var imgX = (cx - size / 2).toFixed(2);
    var imgY = (cy - size / 2).toFixed(2);
    function faceImage(beeName) {
      var fInfo = D.BEES[beeName];
      var t = fInfo ? tintId(fInfo.fc) : null;
      return '<image href="assets/bees/' + beeName + '.png" x="' + imgX + '" y="' + imgY +
        '" width="' + size.toFixed(2) + '" height="' + size.toFixed(2) + '"' +
        (t ? ' filter="url(#' + t + ')"' : '') +
        ' preserveAspectRatio="xMidYMid meet"/>';
    }

    var altEntry = opts && opts.alt;
    var altBee = altEntry && altEntry.bee ? String(altEntry.bee) : null;
    if (altBee && altBee !== bee && D.BEES[altBee]) {
      /* Diagonal split: main face upper-left of the top-right(V5)->bottom-left(V2)
         diagonal, alternative face lower-right. Two clipped halves + divider. */
      var V = [];
      for (var vi = 0; vi < 6; vi++) {
        var va = (Math.PI / 3) * vi;
        V.push({ x: cx + r * Math.cos(va), y: cy + r * Math.sin(va) });
      }
      var clipSeq = (cellSVG._seq = (cellSVG._seq || 0) + 1);
      var idM = 'hclipM' + clipSeq, idA = 'hclipA' + clipSeq;
      var pt = function (p) { return p.x.toFixed(2) + ',' + p.y.toFixed(2); };
      var mainPts = [V[5], V[4], V[3], V[2]].map(pt).join(' ');
      var altPts = [V[5], V[0], V[1], V[2]].map(pt).join(' ');
      out += '<defs>' +
        '<clipPath id="' + idM + '" clipPathUnits="userSpaceOnUse"><polygon points="' + mainPts + '"/></clipPath>' +
        '<clipPath id="' + idA + '" clipPathUnits="userSpaceOnUse"><polygon points="' + altPts + '"/></clipPath>' +
        '</defs>';
      out += '<g clip-path="url(#' + idM + ')">' + faceImage(bee) + '</g>';
      out += '<g clip-path="url(#' + idA + ')">' + faceImage(altBee) + '</g>';
      var dF = 0.8; // inset divider ends so they stop at the inner face, not the gold rim/outline
      var d5x = cx + (V[5].x - cx) * dF, d5y = cy + (V[5].y - cy) * dF;
      var d2x = cx + (V[2].x - cx) * dF, d2y = cy + (V[2].y - cy) * dF;
      out += '<line x1="' + d5x.toFixed(2) + '" y1="' + d5y.toFixed(2) +
        '" x2="' + d2x.toFixed(2) + '" y2="' + d2y.toFixed(2) +
        '" stroke="#0b0f16" stroke-width="' + (r * 0.08).toFixed(2) +
        '" stroke-linecap="round"/>';
    } else {
      out += faceImage(bee);
    }

    if (giftedStar) {
      out += '<polygon points="' + starPoints(cx + r * 0.44, cy - r * 0.44, r * 0.17, r * 0.074) +
        '" fill="#ffd509" stroke="rgb(135,114,28)" stroke-width="' + (r * 0.03).toFixed(2) + '"/>';
    }
    if (mutation && mutationColors[mutation]) {
      out += mutationBadge(cx - r * 0.44, cy + r * 0.44, r * 0.155, mutationColors[mutation]);
    }
    return out;
  }

  /* Perimeter edges of a set of hexagons (interior edges are skipped). */
  var outlineSeq = 0;

  function outlineEdges(cells, r, inset) {
    var set = new Set();
    cells.forEach(function (c) { set.add(c.col + ',' + c.up); });

    var ap = r * SQ3 / 2;
    var off = inset || 0;
    var edges = [];
    cells.forEach(function (c) {
      EDGE_DIRS.forEach(function (d) {
        if (set.has((c.col + d.dc) + ',' + (c.up + d.du))) return;
        var a = d.angle * Math.PI / 180;
        var mx = c.x + Math.cos(a) * ap - Math.cos(a) * off;
        var my = c.y - Math.sin(a) * ap + Math.sin(a) * off;
        var tx = -Math.sin(a) * (r / 2);
        var ty = -Math.cos(a) * (r / 2);
        edges.push({
          x1: +(mx - tx).toFixed(2), y1: +(my - ty).toFixed(2),
          x2: +(mx + tx).toFixed(2), y2: +(my + ty).toFixed(2)
        });
      });
    });
    return edges;
  }

  function intersectLines(a, b) {
    var x1 = a.a.x, y1 = a.a.y, x2 = a.b.x, y2 = a.b.y;
    var x3 = b.a.x, y3 = b.a.y, x4 = b.b.x, y4 = b.b.y;
    var den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(den) < 1e-6) return null;
    var t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
  }

  /* Ordered inset loops. Corner stubs are replaced by the intersection of the
     two offset edge lines, so the path closes cleanly with no loose ends. */
  function outlineLoops(cells, r, inset) {
    var segs = outlineEdges(cells, r, inset).map(function (e) {
      return { a: { x: e.x1, y: e.y1 }, b: { x: e.x2, y: e.y2 }, used: false };
    });
    var loops = [];
    var tol = r * 0.35;
    for (var i = 0; i < segs.length; i++) {
      if (segs[i].used) continue;
      var ordered = [];
      var s = segs[i];
      s.used = true;
      ordered.push(s);
      var current = s.b;
      var guard = 0;
      while (guard++ < segs.length + 2) {
        var best = null, bestD = Infinity, bestEnd = -1;
        for (var j = 0; j < segs.length; j++) {
          var t = segs[j];
          if (t.used) continue;
          var da = Math.hypot(t.a.x - current.x, t.a.y - current.y);
          var db = Math.hypot(t.b.x - current.x, t.b.y - current.y);
          if (da < bestD) { bestD = da; best = t; bestEnd = 0; }
          if (db < bestD) { bestD = db; best = t; bestEnd = 1; }
        }
        if (!best || bestD > tol) break;
        ordered.push(best);
        best.used = true;
        current = bestEnd === 0 ? best.b : best.a;
      }

      var pts = [];
      for (var k = 0; k < ordered.length; k++) {
        var p = intersectLines(ordered[k], ordered[(k + 1) % ordered.length]);
        if (!p) p = { x: ordered[k].b.x, y: ordered[k].b.y };
        pts.push(p);
      }
      var clean = [];
      pts.forEach(function (p) {
        var last = clean[clean.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.005) clean.push(p);
      });
      if (clean.length >= 3) loops.push(clean);
    }
    return loops;
  }

  /* Slightly lift a combo colour toward white without changing its hue. */
  function brighten(hex, amount) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return hex;
    function mix(v) { return Math.round(v + (255 - v) * amount); }
    return '#' + [mix(r), mix(g), mix(b)].map(function (v) {
      return ('0' + v.toString(16)).slice(-2);
    }).join('');
  }

  /* Thin line through the inset corner dots, in the combo colour. No bridges. */
  function outlinePathSVG(cells, color, r, opts) {
    if (!cells.length) return '';
    var icon = !!(opts && opts.icon);
    var loops = outlineLoops(cells, r, icon ? 0 : r * 0.2);
    var w = icon ? r * 0.21 : r * 0.13;
    var edge = r * 0.022;
    var darkW = icon ? r * 0.33 : w + edge * 2;
    var cap = icon ? 'round' : 'butt';
    var stroke = brighten(color, 0.15);
    var id = 'pathglow' + (++outlineSeq);
    var d = loops.map(function (loop) {
      if (loop.length < 2) return '';
      return 'M ' + loop.map(function (p) { return p.x.toFixed(2) + ' ' + p.y.toFixed(2); }).join(' L ') + ' Z';
    }).join(' ');

    var out = '';
    if (!icon) {
      out += '<defs><filter id="' + id + '" x="-80%" y="-80%" width="260%" height="260%" color-interpolation-filters="sRGB">' +
        '<feGaussianBlur stdDeviation="' + (r * 0.06).toFixed(2) + '"/></filter></defs>';
      out += '<g filter="url(#' + id + ')" opacity="0.38"><path d="' + d + '" fill="none" stroke="' + stroke +
        '" stroke-width="' + (w * 2.2).toFixed(2) + '" stroke-linejoin="round" stroke-linecap="butt"/></g>';
    }
    out += '<path d="' + d + '" fill="none" stroke="#191919" stroke-width="' + darkW.toFixed(2) +
      '" stroke-linejoin="round" stroke-linecap="' + cap + '"/>';
    out += '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="' + w.toFixed(2) +
      '" stroke-linejoin="round" stroke-linecap="' + cap + '"/>';
    return out;
  }

  /* ---------- placement ---------- */

  var placementCache = {};

  function placementsFor(combo, rows) {
    var cacheKey = combo.id + '@' + rows;
    if (placementCache[cacheKey]) return placementCache[cacheKey];

    var base = combo.slots.map(function (s) {
      return { col: s.c, up: upOf(s.c, s.r) };
    });

    var list = [];
    for (var dc = -4; dc <= 4; dc++) {
      for (var du = -MAXUP; du <= MAXUP; du++) {
        var cells = [];
        var ok = true;
        for (var i = 0; i < base.length; i++) {
          var col = base[i].col + dc;
          var up = base[i].up + du;
          if (!validCell(col, up, rows)) { ok = false; break; }
          cells.push({ col: col, up: up, x: xOf(col), y: yOf(up) });
        }
        if (ok) list.push({ dc: dc, du: du, cells: cells });
      }
    }
    placementCache[cacheKey] = list;
    return list;
  }

  var sortedCombos = null;

  /* Greedy, biggest-first detection. Combos never share a cell. With
     allowMultiple, every non-overlapping copy of a combo is reported. */
  function detect(entries, rows, allowMultiple) {
    if (!sortedCombos) {
      sortedCombos = D.COMBOS.slice().sort(function (a, b) {
        return (b.size - a.size) || (a.id < b.id ? -1 : 1);
      });
    }

    var claimed = new Set();
    var found = [];

    for (var ci = 0; ci < sortedCombos.length; ci++) {
      var combo = sortedCombos[ci];
      if (combo.size > entries.size) continue;
      var placements = placementsFor(combo, rows);

      for (var pi = 0; pi < placements.length; pi++) {
        var cells = placements[pi].cells;
        var ok = true;

        for (var i = 0; i < cells.length; i++) {
          var key = keyOf(cells[i].col, cells[i].up);
          if (claimed.has(key)) { ok = false; break; }
          var entry = entries.get(key);
          if (!entry) { ok = false; break; }
          var slot = combo.slots[i];
          if (entry.bee !== slot.bee) { ok = false; break; }
          // A star slot (gifted:true) must be gifted; ordinary slots accept gifted or normal bees.
          if (slot.gifted && !entry.gifted) { ok = false; break; }
          if (combo.mutation && entry.mutGroup !== combo.mutation) { ok = false; break; }
        }
        if (!ok) continue;

        cells.forEach(function (c) { claimed.add(keyOf(c.col, c.up)); });
        found.push({
          combo: combo,
          cells: cells,
          keys: cells.map(function (c) { return keyOf(c.col, c.up); })
        });
        if (!allowMultiple) break; // one copy of a combo per hive
      }
    }
    return found;
  }

  /* ---------- grid helpers ---------- */

  function visibleCells(count) {
    return slotCells(count);
  }

  var boundsCache = {};

  function boundsForCount(count) {
    if (boundsCache[count]) return boundsCache[count];
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    visibleCells(count).forEach(function (c) {
      minX = Math.min(minX, c.x - R);
      maxX = Math.max(maxX, c.x + R);
      minY = Math.min(minY, c.y - R);
      maxY = Math.max(maxY, c.y + R);
    });
    var pad = 12;
    boundsCache[count] = {
      x: minX - pad,
      y: minY - pad,
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2
    };
    return boundsCache[count];
  }

  /* ---------- combo library preview ---------- */

  var previewCache = {};
  function previewSVG(combo, r) {
    var cacheKey = r + '|' + giftedMode + '|' + combo.id;
    if (previewCache[cacheKey]) return previewCache[cacheKey];
    var dx = r * 1.5;
    var ap = r * SQ3 / 2;
    var pts = combo.slots.map(function (s) {
      return { col: s.c, up: upOf(s.c, s.r), bee: s.bee, gifted: s.gifted };
    });

    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    var cells = pts.map(function (p) {
      var x = (p.col - 1) * dx;
      var y = -(p.up) * ap;
      minX = Math.min(minX, x - r);
      maxX = Math.max(maxX, x + r);
      minY = Math.min(minY, y - r);
      maxY = Math.max(maxY, y + r);
      return { col: p.col, up: p.up, x: x, y: y, bee: p.bee, gifted: p.gifted };
    });

    var pad = Math.max(3, r * 0.12);
    var vb = (minX - pad).toFixed(1) + ' ' + (minY - pad).toFixed(1) + ' ' +
      (maxX - minX + pad * 2).toFixed(1) + ' ' + (maxY - minY + pad * 2).toFixed(1);

    var out = '<svg viewBox="' + vb + '" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">';
    cells.forEach(function (c) {
      out += cellSVG(c.x, c.y, r, c.bee, c.gifted, combo.mutation, { rimColor: '#ffb000', forceGiftedStar: true });
    });
    out += outlinePathSVG(cells, combo.color, r, { icon: true });
    out += '</svg>';
    previewCache[cacheKey] = out;
    return out;
  }

  function shapeSVG(cells, r) {
    var dx = r * 1.5;
    var ap = r * SQ3 / 2;
    var xy = cells.map(function (s) {
      var up = upOf(s.c, s.r);
      return { x: s.c * dx, y: -up * ap };
    });
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    xy.forEach(function (p) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
    var pad = r * 1.1;
    var vb = (minX - pad).toFixed(1) + ' ' + (minY - pad).toFixed(1) + ' ' +
      (maxX - minX + pad * 2).toFixed(1) + ' ' + (maxY - minY + pad * 2).toFixed(1);
    var out = '<svg viewBox="' + vb + '" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">';
    xy.forEach(function (p) {
      out += '<polygon points="' + hexPoints(p.x, p.y, r * 0.9) +
        '" fill="#3a4a63" stroke="#c3d2e6" stroke-width="' + (r * 0.13).toFixed(2) +
        '" stroke-linejoin="round"/>';
    });
    out += '</svg>';
    return out;
  }

  window.HiveCore = {
    R: R,
    AP: AP,
    upOf: upOf,
    inGrid: inGrid,
    validCell: validCell,
    SLOT_ORDER: SLOT_ORDER,
    keyOf: keyOf,
    parseKey: parseKey,
    xOf: xOf,
    yOf: yOf,
    hexPoints: hexPoints,
    cellSVG: cellSVG,
    outlineEdges: outlineEdges,
    outlineLoops: outlineLoops,
    outlinePathSVG: outlinePathSVG,
    brighten: brighten,
    placementsFor: placementsFor,
    detect: detect,
    visibleCells: visibleCells,
    boundsForCount: boundsForCount,
    previewSVG: previewSVG,
    shapeSVG: shapeSVG,
    setGiftedMode: setGiftedMode
  };
})();
