/**
 * お天気クラウドの地点サイネージを、先方の画面のまま出す。
 * now  現在と1時間後
 * 8h   先8時間を1時間毎、start〜end
 * 24h  先24時間を3時間毎、start〜end
 */
(function () {
  'use strict';

  var api = window.AlertCubeOtenkiSignage;
  var host = document.getElementById('screen');
  var q = new URLSearchParams(location.search);
  var view = q.get('view') || 'now';
  if (view === '1' || view === 'signage1') view = 'now';
  if (view === '8' || view === '8p1') view = '8h';
  if (view === '24' || view === '24p3') view = '24h';
  var start = q.get('start');
  var end = q.get('end');
  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function tokyo(ms) {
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
      month: Number(parts.month),
      day: Number(parts.day),
      hour: hour,
      week: WEEK[weekMap[parts.weekday]] || ''
    };
  }

  function issued(payload) {
    var ms = payload && payload.current ? Date.parse(payload.current.datetime) : NaN;
    if (!Number.isFinite(ms)) ms = Date.now();
    var p = tokyo(ms);
    return p.month + '月' + p.day + '日(' + p.week + ') ' + p.hour + '時 発表';
  }

  function icon(kind, cls) {
    var name = cls || 'sky';
    if (kind === 'sun') return '<img class="' + name + '" src="./wx-sun.png" alt="">';
    if (kind === 'cloud') return '<img class="' + name + '" src="./wx-cloud.png" alt="">';
    if (kind === 'rain' || kind === 'rain-light') {
      return '<svg class="' + name + '" viewBox="0 0 64 64" aria-hidden="true"><path d="M18 40h28a10 10 0 0 0 1-20 14 14 0 0 0-27 3 8 8 0 0 0-2 17z" fill="#d1d5db" stroke="#fff" stroke-width="3"/><path d="M22 46l-4 10M32 46l-4 10M42 46l-4 10" fill="none" stroke="#3b82f6" stroke-width="3" stroke-linecap="round"/></svg>';
    }
    if (kind === 'snow' || kind === 'sleet') {
      return '<svg class="' + name + '" viewBox="0 0 64 64" aria-hidden="true"><path d="M18 36h28a10 10 0 0 0 1-20 14 14 0 0 0-27 3 8 8 0 0 0-2 17z" fill="#d1d5db" stroke="#fff" stroke-width="3"/><path d="M24 46v10M19 51h10M40 46v10M35 51h10" fill="none" stroke="#60a5fa" stroke-width="2.4" stroke-linecap="round"/></svg>';
    }
    return '<span>---</span>';
  }

  function arrow(model, cls) {
    if (!model || model.speed == null || !model.direction) return '<span>---</span>';
    return '<img class="' + cls + '" src="./wind.png" alt="" style="transform:rotate(' + Number(model.rotate || 0) + 'deg)">';
  }

  function heatClass(model) {
    var map = { safe: 'hs-safety', caution: 'hs-caution', alert: 'hs-alert', high: 'hs-highalert', danger: 'hs-danger' };
    return model && model.band ? (map[model.band.cls] || '') : '';
  }

  function heatWord(model) {
    var word = model && model.band ? model.band.word : '';
    if (word === 'ほぼ安全') return 'ほぼ\n安全';
    if (word === '厳重警戒') return '厳重\n警戒';
    return word || '';
  }

  function card(model, title) {
    var temp = model && model.temp != null ? esc(model.temp) : '---';
    var rain = model && model.rain != null ? esc(model.rain) : '---';
    var unit = model && model.rainUnit === 'cm' ? 'cm/h' : 'mm/h';
    var rainName = model && model.snowing ? '降雪量' : '降水量';
    var wbgt = model && model.wbgt != null ? esc(model.wbgt) : '---';
    var speed = model && model.speed != null ? esc(model.speed) : '---';
    var dir = model && model.directionLabel ? esc(model.directionLabel) : '---';
    var clock = model && model.clock && model.clock !== '-' ? esc(model.clock) : '';
    return ''
      + '<article class="card ' + (title === '現在の天気' ? 'card-now' : 'card-next') + '">'
      + '<div class="pill">' + esc(title) + '</div>'
      + '<div class="when">' + clock + '</div>'
      + '<div class="metrics"><table><tr>'
      + '<td class="sky-cell" rowspan="3">' + icon(model && model.kind, 'sky') + '</td>'
      + '<td class="name">気温</td><td colspan="2">' + temp + ' ℃</td>'
      + '</tr><tr>'
      + '<td class="name">' + rainName + '</td><td colspan="2">' + rain + ' ' + unit + '</td>'
      + '</tr><tr>'
      + '<td class="heat-name">熱中症指数</td>'
      + '<td><span class="heatstroke ' + heatClass(model) + '">' + wbgt + '</span></td>'
      + '<td class="band">' + esc(heatWord(model)) + '</td>'
      + '</tr></table></div>'
      + '<div class="wind-title">風向・風速</div>'
      + '<div class="wind"><table><tr>'
      + '<td style="width:50%">' + arrow(model, 'wind-icon') + '</td>'
      + '<td>' + dir + '</td>'
      + '<td>' + speed + ' m/s</td>'
      + '</tr></table></div>'
      + '</article>';
  }

  function renderNow(payload, model) {
    var name = (payload && payload.name) || api.POINT.name;
    return ''
      + '<header class="head"><h1 class="title">' + esc(name) + ' の天気</h1>'
      + '<img class="logo" src="./logo.png" alt="お天気クラウド"></header>'
      + card(model.cards[0], '現在の天気')
      + card(model.cards[1], '1時間後の天気')
      + '<p class="foot">©2025 Japan Meteorological Corporation.</p>';
  }

  function cells(cards, draw) {
    return cards.map(function (model) { return '<td class="cell">' + draw(model) + '</td>'; }).join('');
  }

  function renderForecast(payload, model) {
    var name = (payload && payload.name) || api.POINT.name;
    var cards = model.cards;
    var hours = cards.map(function (model) {
      var label = model && model.hourLabel && model.hourLabel !== '-' ? model.hourLabel : '';
      return '<td class="hour">' + esc(label) + '</td>';
    }).join('');
    return ''
      + '<header class="head head-forecast"><h1 class="title">' + esc(name) + 'の天気予報</h1>'
      + '<img class="logo" src="./logo.png" alt="お天気クラウド"></header>'
      + '<div class="forecast">'
      + '<div class="issued">' + esc(issued(payload)) + '</div>'
      + '<table class="grid">'
      + '<tr><td></td>' + hours + '</tr>'
      + '<tr class="row-sky"><td class="label">天気</td>' + cells(cards, function (model) { return icon(model && model.kind, 'wx'); }) + '</tr>'
      + '<tr class="row-mid"><td class="label">降水量(mm)</td>' + cells(cards, function (model) {
        return model && model.rain != null ? esc(model.rain) : '-';
      }) + '</tr>'
      + '<tr class="row-mid"><td class="label">気温(℃)</td>' + cells(cards, function (model) {
        return '<span class="temp">' + (model && model.temp != null ? esc(model.temp) : '-') + '</span>';
      }) + '</tr>'
      + '<tr class="row-mid"><td class="label">熱中症指数</td>' + cells(cards, function (model) {
        if (!model || model.wbgt == null) return '-';
        return '<span class="heatstroke ' + heatClass(model) + '">' + esc(model.wbgt) + '</span>';
      }) + '</tr>'
      + '<tr class="row-wind"><td class="label">風向・風速<br>(m/s)</td>' + cells(cards, function (model) {
        var speed = model && model.speed != null ? esc(model.speed) : '-';
        return arrow(model, 'arrow') + '<span class="num">' + speed + '</span>';
      }) + '</tr>'
      + '</table></div>'
      + '<p class="foot-forecast">©2025 Japan Meteorological Corporation.</p>';
  }

  function paint(payload) {
    if (!host || !payload) return;
    var model = api.build(payload, { view: view, start: start, end: end });
    host.innerHTML = view === 'now' ? renderNow(payload, model) : renderForecast(payload, model);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'otenki-cloud-ready', view: view }, location.origin);
      }
    } catch (err) {}
  }

  function boot() {
    var seen = '';
    function adopt(payload) {
      if (!payload || (!payload.current && !(payload.series && payload.series.length))) return;
      var stamp = String(payload.fetchedAt || '') + '|' + ((payload.current && payload.current.datetime) || '');
      if (stamp === seen) return;
      seen = stamp;
      paint(payload);
    }
    function pull() {
      api.loadSnapshot().then(adopt).catch(function () {});
      api.loadLive().then(adopt).catch(function () {});
    }
    pull();
    setInterval(pull, 2 * 60 * 1000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
