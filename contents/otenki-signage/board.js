/**
 * お天気クラウド地点サイネージを、アラートキューブ 512×128 に合わせる。
 * now  現在と1時間後（point-signage1）
 * 8h   先8時間を1時間毎、start〜end の4面（point-signage8p1）
 * 24h  先24時間を3時間毎、start〜end の4面（point-signage24p3）
 */
(function (global) {
  'use strict';

  var POINT = {
    id: 3740,
    name: '建設フェア四国 2026 in 高松',
    lat: 34.354363,
    lon: 134.046832,
    alt: 3.94
  };

  var VIEWS = {
    now: { title: '現在と1時間後', source: 'point-signage1' },
    '8h': { title: '8時間先・1時間毎', source: 'point-signage8p1', step: 1 },
    '24h': { title: '24時間先・3時間毎', source: 'point-signage24p3', step: 3 }
  };

  var DIRECTION = {
    n: '北', nne: '北北東', ne: '北東', ene: '東北東',
    e: '東', ese: '東南東', se: '南東', sse: '南南東',
    s: '南', ssw: '南南西', sw: '南西', wsw: '西南西',
    w: '西', wnw: '西北西', nw: '北西', nnw: '北北西'
  };
  var CODES = ['n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw'];
  var ROTATE = {
    n: 180, nne: 202.5, ne: 225, ene: 247.5,
    e: 270, ese: 292.5, se: 315, sse: 337.5,
    s: 0, ssw: 22.5, sw: 45, wsw: 67.5,
    w: 90, wnw: 112.5, nw: 135, nnw: 157.5
  };
  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];

  function finite(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function directionCode(value) {
    if (value == null || value === '' || value === 'nan') return null;
    var key = String(value).toLowerCase();
    if (DIRECTION[key]) return key;
    var deg = finite(value);
    if (deg == null) return null;
    deg = ((deg % 360) + 360) % 360;
    return CODES[Math.round(deg / 22.5) % 16];
  }

  function tokyoParts(ms) {
    var parts = {};
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
      weekday: 'short'
    }).formatToParts(new Date(ms)).forEach(function (part) {
      if (part.type !== 'literal') parts[part.type] = part.value;
    });
    var weekMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    var hour = Number(parts.hour);
    if (hour === 24) hour = 0;
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: hour,
      week: WEEK[weekMap[parts.weekday]] || ''
    };
  }

  function formatClock(ms) {
    var p = tokyoParts(ms);
    return p.month + '月' + p.day + '日(' + p.week + ') ' + p.hour + '時';
  }

  function formatTemp(value) {
    var n = finite(value);
    if (n == null || n === -99) return null;
    if (n > 200) n = n - 273.15;
    return String(Math.round(n));
  }

  function formatRain(value) {
    var n = finite(value);
    if (n == null || n <= 0 || n === -99) return null;
    return (Math.round(n * 10) / 10).toFixed(1);
  }

  function formatSnow(value) {
    var n = finite(value);
    if (n == null || n <= 0 || n === -99) return null;
    return (Math.round(n * 10) / 10).toFixed(1);
  }

  function formatWbgt(value) {
    var n = finite(value);
    if (n == null || n < 0 || n === -99) return null;
    return Math.round(n);
  }

  function formatSpeed(value, asInteger) {
    var n = finite(value);
    if (n == null || n < 0 || n === -99) return null;
    if (asInteger) return String(Math.round(n));
    if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
    return (Math.round(n * 10) / 10).toFixed(1);
  }

  function wbgtBand(n) {
    if (n == null) return { cls: 'none', word: '' };
    if (n >= 31) return { cls: 'danger', word: '危険' };
    if (n >= 28) return { cls: 'high', word: '厳重警戒' };
    if (n >= 25) return { cls: 'alert', word: '警戒' };
    if (n >= 21) return { cls: 'caution', word: '注意' };
    return { cls: 'safe', word: 'ほぼ安全' };
  }

  function weatherKind(code, rain) {
    var n = finite(code);
    if (n == null) return 'none';
    if (n === 1) return 'sun';
    if (n === 2) return 'cloud';
    if (n === 3) return finite(rain) != null && finite(rain) >= 1 ? 'rain' : 'rain-light';
    if (n === 4) return 'snow';
    if (n === 5) return 'sleet';
    return 'cloud';
  }

  function windowSlots(series, options) {
    var opts = options || {};
    var now = opts.now != null ? opts.now : Date.now();
    var step = opts.step === 3 ? 3 : 1;
    var start = Math.max(1, Number(opts.start) || 1);
    var end = Math.max(start, Number(opts.end) || (start + 3));
    var cap = 8;
    var future = (series || []).filter(function (row) {
      var ms = Date.parse(row.datetime);
      if (!Number.isFinite(ms) || !(ms > now)) return false;
      if (step === 3 && tokyoParts(ms).hour % 3 !== 0) return false;
      return true;
    });
    var out = [];
    var seen = 0;
    future.forEach(function (row) {
      if (seen >= cap || seen >= end) return;
      if (seen < start - 1) {
        seen += 1;
        return;
      }
      out.push(row);
      seen += 1;
    });
    return out;
  }

  function nextHourRow(current, series) {
    if (!current || !current.datetime) return null;
    var ms = Date.parse(current.datetime);
    if (!Number.isFinite(ms)) return null;
    var target = ms + 60 * 60 * 1000;
    var hit = null;
    (series || []).forEach(function (row) {
      if (Date.parse(row.datetime) === target) hit = row;
    });
    if (hit) return hit;
    var parts = tokyoParts(target);
    if (parts.hour !== 0) return null;
    var prev = new Date(target - 60 * 60 * 1000);
    var p = tokyoParts(prev.getTime());
    var key = p.year + '-' + pad(p.month) + '-' + pad(p.day) + 'T24:00:00+09:00';
    (series || []).forEach(function (row) {
      if (row.datetime === key) hit = row;
    });
    return hit;
  }

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function faceModel(row) {
    var ms = row && row.datetime ? Date.parse(row.datetime) : NaN;
    var weather = row ? finite(row.weather) : null;
    var rain = row ? formatRain(row.rain != null ? row.rain : row.rain_value) : null;
    var snow = row ? formatSnow(row.snow != null ? row.snow : row.snow_value) : null;
    var temp = row ? formatTemp(row.temp != null ? row.temp : row.temperature) : null;
    var wbgt = row ? formatWbgt(row.wbgt) : null;
    var speed = row ? formatSpeed(row.wind != null ? row.wind : row.wind_speed, false) : null;
    var code = row ? directionCode(row.direction != null ? row.direction : row.wind_direction) : null;
    return {
      ms: ms,
      hourLabel: Number.isFinite(ms) ? tokyoParts(ms).hour + '時' : '-',
      clock: Number.isFinite(ms) ? formatClock(ms) : '-',
      kind: weatherKind(weather, rain),
      snowing: weather === 5,
      rain: weather === 5 ? snow : rain,
      rainUnit: weather === 5 ? 'cm' : 'mm',
      temp: temp,
      wbgt: wbgt,
      band: wbgtBand(wbgt),
      speed: speed,
      direction: code,
      directionLabel: code ? DIRECTION[code] : null,
      rotate: code ? ROTATE[code] : 0
    };
  }

  function currentModel(current) {
    if (!current) return faceModel(null);
    var model = faceModel({
      datetime: current.datetime,
      weather: current.weather,
      rain: current.rain,
      snow: finite(current.snow) != null ? Number(current.snow) * 100 : null,
      temp: current.temperatureK != null ? current.temperatureK : current.temp,
      wbgt: current.wbgt,
      wind: current.wind,
      direction: current.direction
    });
    model.speed = formatSpeed(current.wind, true);
    return model;
  }

  function build(payload, options) {
    var opts = options || {};
    var view = VIEWS[opts.view] ? opts.view : 'now';
    var body = payload || {};
    var series = Array.isArray(body.series) ? body.series : [];
    var meta = VIEWS[view];
    if (view === 'now') {
      var current = currentModel(body.current);
      var ahead = faceModel(nextHourRow(body.current, series));
      return { view: view, title: meta.title, source: meta.source, cards: [current, ahead] };
    }
    var slots = windowSlots(series, {
      now: opts.now,
      step: meta.step,
      start: opts.start,
      end: opts.end
    });
    while (slots.length < 4) slots.push(null);
    return {
      view: view,
      title: meta.title,
      source: meta.source,
      cards: slots.slice(0, 4).map(faceModel)
    };
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function skySvg(kind) {
    if (kind === 'sun') {
      return '<svg class="oc-sky oc-sky--sun" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="6" fill="#f5b400"/><path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.5 6.5l2.8 2.8M22.7 22.7l2.8 2.8M25.5 6.5l-2.8 2.8M9.3 22.7l-2.8 2.8" fill="none" stroke="#f5b400" stroke-width="2" stroke-linecap="round"/></svg>';
    }
    if (kind === 'rain' || kind === 'rain-light') {
      return '<svg class="oc-sky oc-sky--rain" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4c-2 4-6 7.5-6 13a6 6 0 0 0 12 0c0-5.5-4-9-6-13z" fill="#2563eb"/></svg>';
    }
    if (kind === 'snow' || kind === 'sleet') {
      return '<svg class="oc-sky oc-sky--snow" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 4v24M6 9l20 14M6 23l20-14" fill="none" stroke="#60a5fa" stroke-width="2.4" stroke-linecap="round"/></svg>';
    }
    if (kind === 'cloud') {
      return '<svg class="oc-sky oc-sky--cloud" viewBox="0 0 32 32" aria-hidden="true"><path d="M10 24h13a5 5 0 0 0 .3-10 7 7 0 0 0-13.4 2A4 4 0 0 0 10 24z" fill="#b7c0cb"/></svg>';
    }
    return '<span class="oc-missing">-</span>';
  }

  function arrowSvg(rotate) {
    return '<svg class="oc-arrow" viewBox="0 0 32 32" style="transform:rotate(' + Number(rotate || 0) + 'deg)" aria-hidden="true"><path d="M16 4v20M16 4l-7 8M16 4l7 8" fill="none" stroke="#16a34a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }

  function hourFace(model) {
    var temp = model.temp == null ? '-' : esc(model.temp);
    var rain = model.rain == null ? '—' : esc(model.rain);
    var wbgt = model.wbgt == null ? '-' : esc(model.wbgt);
    var speed = model.speed == null ? '-' : esc(model.speed);
    return ''
      + '<article class="oc-face">'
      + '<header class="oc-hour">' + esc(model.hourLabel) + '</header>'
      + '<div class="oc-mid">' + skySvg(model.kind) + '<div class="oc-temp">' + temp + '<span>℃</span></div></div>'
      + '<div class="oc-rain">' + rain + (model.rain == null ? '' : '<span>' + esc(model.rainUnit) + '</span>') + '</div>'
      + '<div class="oc-foot">'
      + '<span class="oc-wbgt oc-wbgt--' + model.band.cls + '">' + wbgt + '</span>'
      + '<span class="oc-wind">' + (model.speed == null ? '' : arrowSvg(model.rotate)) + '<b>' + speed + '</b></span>'
      + '</div></article>';
  }

  function nowFace(model, label) {
    var temp = model.temp == null ? '-' : esc(model.temp);
    var rain = model.rain == null ? '-' : esc(model.rain) + ' ' + esc(model.rainUnit) + '/h';
    var precipName = model.snowing ? '降雪' : '降水';
    var wbgt = model.wbgt == null ? '-' : esc(model.wbgt);
    var speed = model.speed == null ? '-' : esc(model.speed);
    var dir = model.directionLabel || '-';
    return ''
      + '<article class="oc-now">'
      + '<header class="oc-now-head"><span>' + esc(label) + '</span><time>' + esc(model.clock) + '</time></header>'
      + '<div class="oc-now-main">' + skySvg(model.kind)
      + '<div class="oc-now-read"><div class="oc-temp">' + temp + '<span>℃</span></div>'
      + '<div class="oc-rain"><em>' + precipName + '</em>' + rain + '</div></div></div>'
      + '<div class="oc-now-foot">'
      + '<span class="oc-wbgt oc-wbgt--' + model.band.cls + '">熱中症 ' + wbgt + '<small>' + esc(model.band.word) + '</small></span>'
      + '<span class="oc-wind">' + (model.speed == null ? '' : arrowSvg(model.rotate)) + '<b>' + esc(dir) + ' ' + speed + '</b><small>m/s</small></span>'
      + '</div></article>';
  }

  function renderHtml(model) {
    var body = model.view === 'now'
      ? nowFace(model.cards[0], '現在') + nowFace(model.cards[1], '1時間後')
      : model.cards.map(hourFace).join('');
    return '<section class="oc-board oc-board--' + model.view + '" aria-label="' + esc(model.title) + '">' + body + '</section>';
  }

  function render(host, payload, options) {
    var model = build(payload, options);
    var html = renderHtml(model);
    if (host) host.innerHTML = html;
    return model;
  }

  function lapGroups(steps) {
    var groups = [];
    (steps || []).forEach(function (step) {
      var last = groups[groups.length - 1];
      if (!last || last.view !== step.view) {
        groups.push({ view: step.view, title: step.title, steps: [step] });
      } else {
        last.steps.push(step);
      }
    });
    return groups;
  }

  function lapHtml(payload, group) {
    var boards = group.steps.map(function (step) {
      return renderHtml(build(payload, step));
    }).join('');
    return '<div class="oc-reel" aria-label="' + esc(group.title || '') + '">'
      + '<div class="oc-reel-track">'
      + '<div class="oc-reel-set">' + boards + '</div>'
      + '<div class="oc-reel-set" aria-hidden="true">' + boards + '</div>'
      + '</div></div>';
  }

  function armReel(root, onDone) {
    if (!root || !root.querySelector) return;
    var track = root.querySelector('.oc-reel-track');
    var set = root.querySelector('.oc-reel-set');
    if (!track || !set) return;
    var shift = set.offsetWidth;
    if (!(shift > 0)) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    var seconds = Math.max(16, Math.round(shift / 20));
    track.style.setProperty('--oc-reel-shift', shift + 'px');
    track.style.animationDuration = seconds + 's';
    track.style.animationIterationCount = '1';
    var finished = false;
    function finish(ev) {
      if (finished) return;
      if (ev && ev.target && ev.target !== track) return;
      if (ev && ev.animationName && ev.animationName !== 'oc-reel') return;
      finished = true;
      track.removeEventListener('animationend', finish);
      if (typeof onDone === 'function') onDone();
    }
    track.addEventListener('animationend', finish);
    setTimeout(finish, seconds * 1000 + 500);
    track.style.animationPlayState = 'running';
  }

  function apiBase() {
    var q = 'lat=' + POINT.lat + '&lon=' + POINT.lon + '&alt=' + POINT.alt;
    return {
      day: 'https://djm0ail1noja7.cloudfront.net/get-jikeid-otenkicloud?' + q + '&correction=false',
      temp: 'https://djm0ail1noja7.cloudfront.net/get-jikeih-otenkicloud?' + q + '&correction=false',
      wind: 'https://djm0ail1noja7.cloudfront.net/get-jikeiw-otenkicloud?' + q,
      wbgt: 'https://djm0ail1noja7.cloudfront.net/get-wbgt-otenkicloud?' + q + '&correction=false',
      recent: function (elements) {
        return 'https://de2f9cou7pd5o.cloudfront.net/past/get_point-weather_recent?lat=' + POINT.lat + '&lon=' + POINT.lon + '&limit=2&elements=' + encodeURIComponent(elements);
      }
    };
  }

  function getJson(url) {
    return fetch(url, { headers: { status_string: 'otenkicloud-test' }, cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    });
  }

  function mergeForecast(day, temp, wind, wbgt) {
    var points = {};
    function take(blocks, listKey, assign) {
      (blocks || []).forEach(function (block) {
        (block[listKey] || []).forEach(function (row) {
          if (!row.datetime) return;
          if (!points[row.datetime]) points[row.datetime] = { datetime: row.datetime };
          assign(points[row.datetime], row);
        });
      });
    }
    var days = day && day.result_list && day.result_list.hourly_data;
    var temps = temp && temp.result_list && temp.result_list.data;
    var winds = wind && wind.result_list && wind.result_list.data;
    var heats = wbgt && wbgt.result_list && wbgt.result_list.data;
    take(days, 'data', function (point, row) {
      point.weather = row.weather;
      point.rain = row.rain_value;
      point.snow = row.snow_value;
      if (row.temperature != null) point.temp = row.temperature;
    });
    take(temps, 'data', function (point, row) { point.temp = row.temperature; });
    take(winds, 'data', function (point, row) {
      point.wind = row.wind_speed;
      point.direction = row.wind_direction;
    });
    take(heats, 'list', function (point, row) { point.wbgt = row.wbgt; });
    return Object.keys(points).map(function (key) { return points[key]; }).sort(function (a, b) {
      return Date.parse(a.datetime) - Date.parse(b.datetime);
    });
  }

  function mergeCurrent(weather, rain, wind) {
    var wList = weather && weather.result && weather.result.DateTimeList;
    var rList = rain && rain.result && rain.result.DateTimeList;
    var dList = wind && wind.result && wind.result.DateTimeList;
    if (!wList || !rList || !dList) return null;
    var keys = Object.keys(wList).filter(function (key) {
      return rList[key] && dList[key];
    }).sort();
    var key = keys[keys.length - 1];
    if (!key) return null;
    return {
      datetime: key,
      weather: wList[key]['191_192'],
      temperatureK: wList[key]['0_0'],
      wbgt: wList[key].sacra_wbgt,
      rain: rList[key]['1_200'],
      snow: rList[key]['1_233'],
      wind: dList[key].wind_speed,
      direction: dList[key].wind_direction
    };
  }

  function loadLive() {
    var url = apiBase();
    return Promise.all([
      getJson(url.day),
      getJson(url.temp),
      getJson(url.wind),
      getJson(url.wbgt),
      getJson(url.recent('191_192,0_0,sacra_wbgt')),
      getJson(url.recent('1_200,1_233')),
      getJson(url.recent('wind_speed,wind_direction'))
    ]).then(function (packs) {
      return {
        source: 'live',
        name: POINT.name,
        id: POINT.id,
        fetchedAt: new Date().toISOString(),
        current: mergeCurrent(packs[4], packs[5], packs[6]),
        series: mergeForecast(packs[0], packs[1], packs[2], packs[3])
      };
    });
  }

  function snapshotUrl() {
    var base = 'snapshot.json';
    var scripts = document.getElementsByTagName('script');
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].src || '';
      if (src.indexOf('otenki-signage/board.js') >= 0) {
        base = src.replace(/board\.js.*$/, 'snapshot.json');
        break;
      }
    }
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
  }

  function loadSnapshot() {
    return fetch(snapshotUrl(), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('snapshot');
      return res.json();
    }).then(function (payload) {
      payload.source = payload.source || 'snapshot';
      return payload;
    });
  }

  function watchSnapshot(apply) {
    return setInterval(function () {
      loadSnapshot().then(apply).catch(function () {});
    }, 3 * 60 * 1000);
  }

  function viewSteps(view) {
    if (view === '8h') {
      return [
        { view: '8h', start: 1, end: 4, title: '8時間先・1時間毎' },
        { view: '8h', start: 5, end: 8, title: '8時間先・1時間毎' }
      ];
    }
    if (view === '24h') {
      return [
        { view: '24h', start: 1, end: 4, title: '24時間先・3時間毎' },
        { view: '24h', start: 5, end: 8, title: '24時間先・3時間毎' }
      ];
    }
    return [{ view: 'now', title: '現在と1時間後' }];
  }

  function cycleSteps() {
    return viewSteps('now').concat(viewSteps('8h'), viewSteps('24h'));
  }

  function play(host, options) {
    var opts = options || {};
    var groups = lapGroups(opts.steps || cycleSteps());
    var latest = { series: [], current: null, source: 'empty' };
    var index = 0;
    var turn = 0;
    var painted = false;
    var seen = '';
    function adopt(payload) {
      if (!payload || (!payload.current && !(payload.series && payload.series.length))) return payload;
      var stamp = String(payload.fetchedAt || '') + '|' + ((payload.current && payload.current.datetime) || '');
      latest = payload;
      if (stamp === seen) return payload;
      seen = stamp;
      showGroup();
      return payload;
    }
    function showGroup() {
      if (!host || !groups.length) return null;
      var group = groups[index % groups.length];
      var previous = host.innerHTML;
      var mine = ++turn;
      try {
        host.innerHTML = lapHtml(latest, group);
        if (!host.querySelector('.oc-now, .oc-face')) {
          host.innerHTML = previous;
          return null;
        }
        painted = true;
        if (typeof opts.onStep === 'function') opts.onStep({ view: group.view, title: group.title });
        armReel(host, function () {
          if (mine !== turn) return;
          index += 1;
          showGroup();
        });
        return latest;
      } catch (err) {
        host.innerHTML = previous;
        return null;
      }
    }
    return loadSnapshot().catch(function () {
      return { series: [], current: null, source: 'empty' };
    }).then(function (snapshot) {
      adopt(snapshot);
      watchSnapshot(adopt);
      return loadLive().then(function (live) {
        return adopt(live);
      }).catch(function () {
        return latest;
      });
    });
  }

  function mount(host, options) {
    var opts = options || {};
    var q = new URLSearchParams(global.location ? global.location.search : '');
    if (opts.view == null) opts.view = q.get('view') || 'now';
    if (opts.view === '8' || opts.view === '8p1') opts.view = '8h';
    if (opts.view === '24' || opts.view === '24p3') opts.view = '24h';
    if (opts.view === '1') opts.view = 'now';
    if (opts.start == null && q.get('start')) opts.start = Number(q.get('start'));
    if (opts.end == null && q.get('end')) opts.end = Number(q.get('end'));
    var painted = null;
    function paint(payload) {
      painted = render(host, payload, opts);
      painted.fetchedAt = payload && payload.fetchedAt;
      painted.origin = payload && payload.source;
      return painted;
    }
    function adopt(payload) {
      if (!payload || (!payload.current && !(payload.series && payload.series.length))) return painted;
      if (painted && payload.fetchedAt && painted.fetchedAt === payload.fetchedAt && painted.currentStamp === (payload.current && payload.current.datetime)) return painted;
      painted = paint(payload);
      painted.currentStamp = payload.current && payload.current.datetime;
      return painted;
    }
    return loadSnapshot().catch(function () { return { series: [], current: null }; }).then(function (snapshot) {
      adopt(snapshot);
      watchSnapshot(adopt);
      return loadLive().then(function (live) {
        return adopt(live);
      }).catch(function () {
        return painted;
      });
    });
  }

  var api = {
    POINT: POINT,
    VIEWS: VIEWS,
    directionCode: directionCode,
    formatTemp: formatTemp,
    formatRain: formatRain,
    formatWbgt: formatWbgt,
    formatSpeed: formatSpeed,
    weatherKind: weatherKind,
    windowSlots: windowSlots,
    nextHourRow: nextHourRow,
    currentModel: currentModel,
    faceModel: faceModel,
    build: build,
    render: render,
    mergeForecast: mergeForecast,
    mergeCurrent: mergeCurrent,
    viewSteps: viewSteps,
    cycleSteps: cycleSteps,
    lapGroups: lapGroups,
    lapHtml: lapHtml,
    play: play,
    mount: mount,
    loadLive: loadLive,
    loadSnapshot: loadSnapshot
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AlertCubeOtenkiSignage = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
