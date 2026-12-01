/**
 * 気象庁・雷ナウキャスト（雷活動度）の時刻選択。
 * 時刻一覧は targetTimes_N3.json、画像は surf/thns。
 * 要素 thns の行だけを使う。欠けた時刻は補わない。
 * 時刻数字は協定世界時。
 */
(function (global) {
  'use strict';

  var TIMES_URL = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/targetTimes_N3.json';
  var TILE_URL = 'https://www.jma.go.jp/bosai/jmatile/data/nowc/{basetime}/none/{validtime}/surf/thns/{z}/{x}/{y}.png';
  var MAX_AGE_MS = 30 * 60 * 1000;
  var FORECAST_MS = 60 * 60 * 1000;

  function parseUtcMs(s) {
    var t = String(s || '');
    if (!/^\d{14}$/.test(t)) return null;
    return Date.UTC(
      Number(t.slice(0, 4)), Number(t.slice(4, 6)) - 1, Number(t.slice(6, 8)),
      Number(t.slice(8, 10)), Number(t.slice(10, 12)), Number(t.slice(12, 14))
    );
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function labelOf(validtime) {
    var ms = parseUtcMs(validtime);
    if (ms == null) return '';
    var jst = new Date(ms + 9 * 60 * 60 * 1000);
    return pad2(jst.getUTCHours()) + ':' + pad2(jst.getUTCMinutes());
  }

  function hasThns(row) {
    return !!(row && Array.isArray(row.elements) && row.elements.indexOf('thns') >= 0);
  }

  function selectFrames(times, nowMs) {
    if (!Array.isArray(times) || !times.length || nowMs == null) return null;
    var latest = '';
    var i;
    for (i = 0; i < times.length; i++) {
      if (!hasThns(times[i]) || !times[i].basetime) continue;
      if (times[i].basetime > latest) latest = String(times[i].basetime);
    }
    if (!latest) return null;
    var baseMs = parseUtcMs(latest);
    if (baseMs == null) return null;
    var age = nowMs - baseMs;
    if (age > MAX_AGE_MS || age < -5 * 60 * 1000) return null;
    var end = baseMs + FORECAST_MS;
    var frames = [];
    var seen = Object.create(null);
    for (i = 0; i < times.length; i++) {
      var row = times[i];
      if (!hasThns(row) || String(row.basetime) !== latest || !row.validtime) continue;
      var key = String(row.validtime);
      if (seen[key]) continue;
      var at = parseUtcMs(key);
      if (at == null || at < baseMs || at > end) continue;
      seen[key] = 1;
      frames.push({
        basetime: latest,
        validtime: key,
        at: at,
        label: labelOf(key)
      });
    }
    frames.sort(function (a, b) { return a.at - b.at; });
    if (!frames.length) return null;
    return { issuedAt: latest, frames: frames };
  }

  function tileUrl(frame, tile) {
    return TILE_URL
      .replace('{basetime}', frame.basetime)
      .replace('{validtime}', frame.validtime)
      .replace('{z}', tile.z)
      .replace('{x}', tile.x)
      .replace('{y}', tile.y);
  }

  function loadTimes(fetchFn) {
    var run = fetchFn || (typeof fetch === 'function' ? fetch : null);
    if (!run) return Promise.resolve(null);
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
    return run(TIMES_URL, ctrl ? { cache: 'no-store', signal: ctrl.signal } : { cache: 'no-store' }).then(function (res) {
      clearTimeout(timer);
      if (!res || !res.ok) throw new Error('thns times');
      return res.json();
    }).then(function (times) {
      return times;
    }).catch(function () {
      clearTimeout(timer);
      return null;
    });
  }

  var api = {
    TIMES_URL: TIMES_URL,
    MAX_AGE_MS: MAX_AGE_MS,
    parseUtcMs: parseUtcMs,
    labelOf: labelOf,
    selectFrames: selectFrames,
    tileUrl: tileUrl,
    loadTimes: loadTimes
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AlertCubeLightningJma = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
