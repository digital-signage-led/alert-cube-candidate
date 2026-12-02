/**
 * 公開ページ用の短時間予報を1地点分書く。
 * APIキーは環境変数 WXTECH_API_KEY か、gitignore 済みの .env だけから読む。
 * 応答ファイル・ログには出さない。
 *
 * 公開ファイルの時刻が過ぎても、先の予報が残っていれば画面は出す。
 * 出せる時刻が無くなったときは「取得できません」を面に出す。空にはしない。
 */
var https = require('https');
var fs = require('fs');
var path = require('path');

var root = path.resolve(__dirname, '..');
var HOLD_MS = 45 * 60 * 1000;
var SITES = ['DM-0008', 'DM-0007'];
var UPSTREAM = 'https://wxtech.weathernews.com/api/v1/ss1wx/kakuho';

function loadEnvFile() {
  var file = path.join(root, '.env');
  if (!fs.existsSync(file)) return;
  fs.readFileSync(file, 'utf8').split(/\r?\n/).forEach(function (line) {
    var m = /^([A-Za-z0-9_]+)=(.*)$/.exec(line);
    if (!m || process.env[m[1]]) return;
    process.env[m[1]] = m[2];
  });
}

loadEnvFile();

var key = process.env.WXTECH_API_KEY || '';
if (!key) {
  console.log('[wxtech-snapshot] not configured');
  process.exit(1);
}

function writeSite(id) {
  var site = JSON.parse(fs.readFileSync(path.join(root, 'demo', id + '.json'), 'utf8'));
  var lat = Number(site.latitude);
  var lon = Number(site.longitude);
  var out = path.join(root, 'assets', 'demo', id, 'wxtech-latest.json');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return Promise.reject(new Error('coords'));
  }
  var target = UPSTREAM + '?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon);
  return new Promise(function (resolve, reject) {
    var req = https.request(target, {
      method: 'GET',
      family: 4,
      timeout: 15000,
      headers: { 'X-API-Key': key, 'Accept': 'application/json' }
    }, function (res) {
      var chunks = [];
      res.on('data', function (chunk) { chunks.push(chunk); });
      res.on('end', function () {
        var json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { json = null; }
        var rows = json && json.wxdata && json.wxdata[0] && json.wxdata[0].data;
        if (!json || res.statusCode !== 200 || (json.errors && json.errors.length) || !Array.isArray(rows)) {
          console.log('[wxtech-snapshot]', id, res.statusCode || 0);
          reject(new Error('upstream'));
          return;
        }
        var now = Date.now();
        var body = {
          ok: true,
          fetchedAt: new Date(now).toISOString(),
          freshUntil: new Date(now + HOLD_MS).toISOString(),
          refreshMs: 600000,
          refreshBasis: 'published',
          wxdata: json.wxdata
        };
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(body, null, 2) + '\n');
        console.log('[wxtech-snapshot]', id, 'slots', rows.length);
        resolve();
      });
    });
    req.on('timeout', function () { req.destroy(); });
    req.on('error', function () {
      console.log('[wxtech-snapshot]', id, 'upstream failed');
      reject(new Error('network'));
    });
    req.end();
  });
}

Promise.all(SITES.map(writeSite)).then(function () {
  process.exit(0);
}).catch(function () {
  process.exit(1);
});
