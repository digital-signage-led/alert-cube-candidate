/**
 * お天気クラウドの最新観測と予報を snapshot.json に書く。
 * ブラウザは配信元を直接読めないため、公開側はこのファイルを配る。
 * 実行: node contents/otenki-signage/fetch-snapshot.js
 */
var fs = require('fs');
var https = require('https');
var path = require('path');
var board = require('./board.js');

var point = board.POINT;
var q = 'lat=' + point.lat + '&lon=' + point.lon + '&alt=' + point.alt;
var urls = {
  day: 'https://djm0ail1noja7.cloudfront.net/get-jikeid-otenkicloud?' + q + '&correction=false',
  temp: 'https://djm0ail1noja7.cloudfront.net/get-jikeih-otenkicloud?' + q + '&correction=false',
  wind: 'https://djm0ail1noja7.cloudfront.net/get-jikeiw-otenkicloud?' + q,
  wbgt: 'https://djm0ail1noja7.cloudfront.net/get-wbgt-otenkicloud?' + q + '&correction=false',
  weather: 'https://de2f9cou7pd5o.cloudfront.net/past/get_point-weather_recent?lat=' + point.lat + '&lon=' + point.lon + '&limit=2&elements=' + encodeURIComponent('191_192,0_0,sacra_wbgt'),
  rain: 'https://de2f9cou7pd5o.cloudfront.net/past/get_point-weather_recent?lat=' + point.lat + '&lon=' + point.lon + '&limit=2&elements=' + encodeURIComponent('1_200,1_233'),
  windNow: 'https://de2f9cou7pd5o.cloudfront.net/past/get_point-weather_recent?lat=' + point.lat + '&lon=' + point.lon + '&limit=2&elements=' + encodeURIComponent('wind_speed,wind_direction')
};

function getJson(url, attempt) {
  var n = attempt || 1;
  return new Promise(function (resolve, reject) {
    var req = https.get(url, { headers: { status_string: 'otenkicloud-test' } }, function (res) {
      var chunks = [];
      res.on('data', function (chunk) { chunks.push(chunk); });
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) {
          if (n < 4) return setTimeout(function () { resolve(getJson(url, n + 1)); }, 700 * n);
          return reject(new Error(res.statusCode + ' ' + url));
        }
        try {
          resolve(JSON.parse(text));
        } catch (err) {
          if (n < 4) setTimeout(function () { resolve(getJson(url, n + 1)); }, 700 * n);
          else reject(err);
        }
      });
    });
    req.setTimeout(40000, function () { req.destroy(new Error('timeout ' + url)); });
    req.on('error', function (err) {
      if (n < 4) setTimeout(function () { resolve(getJson(url, n + 1)); }, 700 * n);
      else reject(err);
    });
  });
}

function tokyoStamp(date) {
  var shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, '+09:00');
}

Promise.all([
  getJson(urls.day),
  getJson(urls.temp),
  getJson(urls.wind),
  getJson(urls.wbgt),
  getJson(urls.weather),
  getJson(urls.rain),
  getJson(urls.windNow)
]).then(function (packs) {
  var now = Date.now();
  var current = board.mergeCurrent(packs[4], packs[5], packs[6]);
  var series = board.mergeForecast(packs[0], packs[1], packs[2], packs[3]).filter(function (row) {
    var ms = Date.parse(row.datetime);
    return ms >= now - 3 * 60 * 60 * 1000 && ms <= now + 36 * 60 * 60 * 1000;
  });
  if (!current || !current.datetime || series.length < 8) {
    throw new Error('latest weather was incomplete');
  }
  var payload = {
    source: 'https://oc.n-kishou.co.jp',
    id: point.id,
    name: point.name,
    lat: point.lat,
    lon: point.lon,
    alt: point.alt,
    fetchedAt: tokyoStamp(new Date()),
    current: current,
    series: series
  };
  var file = path.join(__dirname, 'snapshot.json');
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
  console.log(payload.fetchedAt + ' current ' + current.datetime + ' hours ' + series.length);
}).catch(function (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
