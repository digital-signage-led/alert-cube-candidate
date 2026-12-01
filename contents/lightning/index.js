/**
 * 雷接近情報。
 * 地図と雷注意を交互に並べ、雷ナウキャストを現在から60分先まで再生し、
 * 1周ごとに128pxずらす。指定周回が終わったら次のコンテンツへ渡す。
 * 現場の範囲に雷が写っているときだけ巡回に入れる。どの案件でも同じ。
 * 活動度から独自の危険度色は付けない。
 */
(function (global) {
  'use strict';

  var VIEW = 128;
  var DRAW = 4;
  var FRAME_MS = 1500;
  var SHIFT_MS = 400;
  var SHIFT_PX = 128;

  function locationOf(site) {
    var geo = (site && site.geo) || {};
    var block = (site && site.lightning) || {};
    var lat = block.latitude != null ? Number(block.latitude) : (geo.lat != null ? Number(geo.lat) : Number(site && site.latitude));
    var lon = block.longitude != null ? Number(block.longitude) : (geo.lon != null ? Number(geo.lon) : Number(site && site.longitude));
    if (!isFinite(lat) || !isFinite(lon)) return null;
    return { lat: lat, lon: lon };
  }

  function faceCount(site) {
    var n = Number(site && site.faces);
    if (!isFinite(n) || n < 1) return 4;
    if (n > 4) return 4;
    return Math.round(n);
  }

  function zoomOf(raw) {
    var z = Number(raw);
    if (!isFinite(z)) z = 8;
    z = Math.round(z);
    if (z < 4) z = 4;
    if (z > 10) z = 10;
    if (z % 2) z += 1;
    if (z > 10) z = 10;
    return z;
  }

  function configOf(site) {
    var block = (site && site.lightning) || {};
    var speed = Number(block.animationSpeed);
    var cycles = Number(block.cycleCount);
    var mode = String(block.fallbackMode || 'skip');
    if (mode !== 'unavailable') mode = 'skip';
    return {
      mapZoom: zoomOf(block.mapZoom),
      animationSpeed: speed > 0 ? speed : 1,
      cycleCount: cycles >= 1 ? Math.round(cycles) : 4,
      shiftPixels: SHIFT_PX,
      fallbackMode: mode,
      faces: faceCount(site)
    };
  }

  function frameMs(cfg) {
    var speed = cfg && cfg.animationSpeed > 0 ? cfg.animationSpeed : 1;
    return Math.max(200, Math.round(FRAME_MS / speed));
  }

  function trackCount(faces, cycles) {
    var f = faces >= 1 ? faces : 4;
    var c = cycles >= 1 ? cycles : 4;
    return f + c - 1;
  }

  function kindAt(index) {
    return index % 2 === 0 ? 'map' : 'icon';
  }

  function shellHtml(faces, cycles) {
    var n = trackCount(faces, cycles);
    var clip = (faces >= 1 ? faces : 4) * VIEW;
    var html = '<div class="ln-clip" style="width:' + clip + 'px"><div class="ln-track">';
    var i;
    for (i = 0; i < n; i++) {
      var kind = kindAt(i);
      html += '<div class="ln-face" data-kind="' + kind + '"><canvas class="ln-' + kind + '" width="' + (VIEW * DRAW) + '" height="' + (VIEW * DRAW) + '"></canvas></div>';
    }
    return html + '</div></div>';
  }

  function canvasList(canvases) {
    if (!canvases) return [];
    if (typeof canvases.length === 'number' && !canvases.getContext) {
      var list = [];
      var i;
      for (i = 0; i < canvases.length; i++) list.push(canvases[i]);
      return list;
    }
    return [canvases];
  }

  function loadImage(url, attempt) {
    return new Promise(function (resolve) {
      if (typeof Image === 'undefined') { resolve(null); return; }
      var done = false;
      function finish(img) {
        if (done) return;
        done = true;
        resolve(img || null);
      }
      var img = new Image();
      var timer = setTimeout(function () {
        img.onload = null;
        img.onerror = null;
        img.src = '';
        if (attempt) finish(null);
        else loadImage(url, 1).then(finish);
      }, 6000);
      img.onload = function () { clearTimeout(timer); finish(img); };
      img.onerror = function () {
        clearTimeout(timer);
        if (attempt) finish(null);
        else loadImage(url, 1).then(finish);
      };
      img.src = url;
    });
  }

  function loadFrame(plan, frame) {
    var jma = global.AlertCubeLightningJma;
    if (!plan || plan.demo || !frame || !jma) return Promise.resolve([]);
    if (frame.images) return Promise.resolve(frame.images);
    return Promise.all((plan.tiles || []).map(function (tile) {
      return loadImage(jma.tileUrl(frame, tile));
    })).then(function (imgs) {
      if (imgs.some(Boolean)) frame.images = imgs;
      return imgs;
    });
  }

  function countOpaque(data, width, height, step) {
    if (!data || !width || !height) return 0;
    var stride = step > 1 ? step : 1;
    var n = 0;
    var y;
    var x;
    var i;
    for (y = 0; y < height; y += stride) {
      for (x = 0; x < width; x += stride) {
        i = (y * width + x) * 4 + 3;
        if (data[i] >= 128) n += 1;
      }
    }
    return n;
  }

  function loadImageCors(url) {
    return new Promise(function (resolve) {
      if (typeof Image === 'undefined') { resolve(null); return; }
      var img = new Image();
      var timer = setTimeout(function () { resolve(null); }, 6000);
      img.crossOrigin = 'anonymous';
      img.onload = function () { clearTimeout(timer); resolve(img); };
      img.onerror = function () { clearTimeout(timer); resolve(null); };
      img.src = url;
    });
  }

  function frameHasThunder(plan, frame) {
    var jma = global.AlertCubeLightningJma;
    if (!plan || !frame || plan.demo || !jma || typeof document === 'undefined') return Promise.resolve(false);
    return Promise.all((plan.tiles || []).map(function (tile) {
      return loadImageCors(jma.tileUrl(frame, tile));
    })).then(function (imgs) {
      var canvas = document.createElement('canvas');
      canvas.width = VIEW;
      canvas.height = VIEW;
      var ctx = canvas.getContext('2d');
      var i;
      for (i = 0; i < imgs.length; i++) {
        if (!imgs[i]) continue;
        try { ctx.drawImage(imgs[i], plan.tiles[i].left, plan.tiles[i].top); } catch (e) { /* 1枚失敗は無視 */ }
      }
      var data;
      try {
        data = ctx.getImageData(0, 0, VIEW, VIEW).data;
      } catch (e) {
        return false;
      }
      return countOpaque(data, VIEW, VIEW, 2) > 0;
    });
  }

  function viewHasThunder(plan) {
    var frames = plan && plan.frames;
    if (!frames || !frames.length || plan.demo) return Promise.resolve(false);
    var index = 0;
    function next() {
      if (index >= frames.length) return Promise.resolve(false);
      var frame = frames[index];
      index += 1;
      return frameHasThunder(plan, frame).then(function (hit) {
        if (hit) return true;
        return next();
      });
    }
    return next();
  }

  function preload(plan) {
    if (!plan || plan.demo || !plan.frames) return Promise.resolve([]);
    return Promise.all(plan.frames.map(function (frame) { return loadFrame(plan, frame); }));
  }

  function prepare(site, nowMs) {
    var jma = global.AlertCubeLightningJma;
    var rr = global.AlertCubeRainRadar;
    var loc = locationOf(site);
    var cfg = configOf(site);
    if (!jma || !rr || !loc) return Promise.resolve(null);
    var view = rr.tilesForView(loc.lat, loc.lon, cfg.mapZoom, VIEW, VIEW);
    return jma.loadTimes().then(function (times) {
      var picked = jma.selectFrames(times, nowMs);
      if (!picked) return null;
      return {
        demo: false,
        issuedAt: picked.issuedAt,
        zoom: cfg.mapZoom,
        tiles: view.tiles,
        originX: view.originX,
        originY: view.originY,
        frames: picked.frames
      };
    });
  }

  function demoPlan(site) {
    var frames = [];
    var i;
    for (i = 0; i <= 6; i++) frames.push({ label: 'デモ', demoStep: i });
    var cfg = configOf(site);
    return {
      demo: true,
      issuedAt: '',
      zoom: cfg.mapZoom,
      tiles: [],
      originX: 0,
      originY: 0,
      frames: frames
    };
  }

  function withScale(canvas, draw) {
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var scale = canvas.width / VIEW || 1;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    draw(ctx);
  }

  function drawMarker(ctx) {
    ctx.beginPath();
    ctx.arc(VIEW / 2, VIEW / 2, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#d00000';
    ctx.stroke();
  }

  function drawDemoMap(canvas, step) {
    withScale(canvas, function (ctx) {
      ctx.fillStyle = '#4f8fbf';
      ctx.fillRect(0, 0, VIEW, VIEW);
      ctx.fillStyle = '#bac0c4';
      ctx.beginPath();
      ctx.arc(64, 72, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,225,74,0.9)';
      ctx.beginPath();
      ctx.arc(22 + (step || 0) * 14, 46, 16, 0, Math.PI * 2);
      ctx.fill();
      drawMarker(ctx);
      ctx.fillStyle = '#111111';
      ctx.font = '700 20px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('デモ', 64, 118);
    });
  }

  function drawMessage(canvas, text) {
    withScale(canvas, function (ctx) {
      ctx.fillStyle = '#06284A';
      ctx.fillRect(0, 0, VIEW, VIEW);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px "Noto Sans JP", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var lines = String(text || '雷情報取得不可').split('\n');
      var y0 = VIEW / 2 - (lines.length - 1) * 14;
      var i;
      for (i = 0; i < lines.length; i++) ctx.fillText(lines[i], VIEW / 2, y0 + i * 28);
    });
  }

  var CAUTION_SRC = './assets/lightning/caution.jpg?v=20261012-square';
  var cautionImg_ = null;
  var cautionLoad_ = null;

  function loadCaution_() {
    if (cautionImg_) return Promise.resolve(cautionImg_);
    if (cautionLoad_) return cautionLoad_;
    cautionLoad_ = loadImage(CAUTION_SRC).then(function (img) {
      if (img) cautionImg_ = img;
      else cautionLoad_ = null;
      return img || null;
    });
    return cautionLoad_;
  }

  function drawCautionMark(ctx) {
    ctx.fillStyle = '#FFE600';
    ctx.fillRect(0, 0, VIEW, VIEW);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(64, 8);
    ctx.lineTo(114, 88);
    ctx.lineTo(14, 88);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFE600';
    ctx.beginPath();
    ctx.moveTo(64, 20);
    ctx.lineTo(102, 80);
    ctx.lineTo(26, 80);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.moveTo(72, 30);
    ctx.lineTo(50, 58);
    ctx.lineTo(63, 58);
    ctx.lineTo(52, 76);
    ctx.lineTo(84, 48);
    ctx.lineTo(70, 48);
    ctx.closePath();
    ctx.fill();
    ctx.font = '700 22px "Noto Sans JP", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('雷注意', 64, 108);
  }

  function drawIcon(canvas) {
    function paint(img) {
      withScale(canvas, function (ctx) {
        if (img) ctx.drawImage(img, 0, 0, VIEW, VIEW);
        else drawCautionMark(ctx);
      });
    }
    if (cautionImg_) {
      paint(cautionImg_);
      return;
    }
    paint(null);
    loadCaution_().then(function (img) {
      if (img) paint(img);
    });
  }

  function drawMaps(canvases, plan, index) {
    var list = canvasList(canvases);
    var frame = plan && plan.frames && plan.frames[index];
    if (!plan || !frame) {
      list.forEach(function (canvas) { drawMessage(canvas, '雷情報\n取得不可'); });
      return Promise.resolve();
    }
    if (plan.demo) {
      list.forEach(function (canvas) { drawDemoMap(canvas, frame.demoStep || index); });
      return Promise.resolve();
    }
    var rr = global.AlertCubeRainRadar;
    if (!rr || plan.zoom !== rr.ZOOM) {
      list.forEach(function (canvas) { drawMessage(canvas, '雷情報\n取得不可'); });
      return Promise.resolve();
    }
    return loadFrame(plan, frame).then(function () {
      return rr.drawFrame(list, {
        tiles: plan.tiles,
        originX: plan.originX,
        originY: plan.originY,
        frames: [frame]
      }, 0);
    });
  }

  function drawIcons(canvases) {
    canvasList(canvases).forEach(drawIcon);
  }

  var api = {
    VIEW: VIEW,
    FRAME_MS: FRAME_MS,
    SHIFT_MS: SHIFT_MS,
    SHIFT_PX: SHIFT_PX,
    locationOf: locationOf,
    configOf: configOf,
    frameMs: frameMs,
    trackCount: trackCount,
    kindAt: kindAt,
    shellHtml: shellHtml,
    prepare: prepare,
    preload: preload,
    viewHasThunder: viewHasThunder,
    countOpaque: countOpaque,
    demoPlan: demoPlan,
    drawMaps: drawMaps,
    drawIcons: drawIcons,
    drawMessage: drawMessage
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AlertCubeLightning = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
