/**
 * 季節背景の期間判定
 * 実行: node tests/seasonal-background.test.js
 */
var assert = require('assert');
var seasonal = require('../scripts/seasonal-background.js');

var passed = 0;
var failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('OK  ' + name);
  } catch (e) {
    failed += 1;
    console.error('NG  ' + name);
    console.error('    ' + (e && e.message ? e.message : e));
  }
}

function site_(extra) {
  return Object.assign({
    faces: 4,
    resolution: '512x128',
    layout: 'AC-512',
    seasonalBackground: { on: true, events: true }
  }, extra || {});
}

function resolve_(parts, extra) {
  return seasonal.resolve(Object.assign({
    site: site_(),
    jstParts: parts,
    wbgtActive: false,
    annualMode: 'TEMPERATURE_WINTER',
    apiInService: false,
    wbgtStart: { month: 4, day: 22 },
    wbgtEnd: { month: 10, day: 22 }
  }, extra || {}));
}

test('案件がオフなら出さない', function () {
  var row = seasonal.resolve({
    site: { faces: 4, resolution: '512x128', layout: 'AC-512' },
    jstParts: { year: 2026, month: 12, day: 22 },
    wbgtActive: false,
    apiInService: false
  });
  assert.strictEqual(row, null);
});

test('5面には出さない', function () {
  var row = resolve_({ year: 2026, month: 12, day: 22 }, {
    site: site_({ faces: 5, resolution: '640x128', layout: 'AC-640' }),
    layout640: true
  });
  assert.strictEqual(row, null);
});

test('WBGT提供中は出さない', function () {
  var row = resolve_({ year: 2026, month: 5, day: 10 }, {
    wbgtActive: true,
    annualMode: 'WBGT_ACTIVE',
    apiInService: true
  });
  assert.strictEqual(row, null);
});

test('取得失敗を提供終了にしない', function () {
  var row = resolve_({ year: 2026, month: 12, day: 22 }, {
    wbgtActive: false,
    annualMode: 'WBGT_TEMP_ERROR',
    apiInService: null
  });
  assert.strictEqual(row, null);
});

test('クリスマスは12月18日から25日', function () {
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 17 }).id, 'nandina');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 18 }).id, 'christmas');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 25 }).id, 'christmas');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 26 }).id, 'nandina');
});

test('昭和土木はクリスマス後に雪だるま', function () {
  var showa = site_({ seasonalBackground: { on: true, events: true, afterChristmas: 'snowman' } });
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 25 }, { site: showa }).id, 'christmas');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 26 }, { site: showa }).id, 'snowman');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 31 }, { site: showa }).id, 'snowman');
  assert.strictEqual(resolve_({ year: 2027, month: 1, day: 1 }, { site: showa }).id, 'new-year');
  assert.strictEqual(resolve_({ year: 2027, month: 1, day: 8 }, { site: showa }).id, 'snowman');
});

test('正月の次は雪だるま', function () {
  assert.strictEqual(resolve_({ year: 2027, month: 1, day: 7 }).id, 'new-year');
  assert.strictEqual(resolve_({ year: 2027, month: 1, day: 8 }).id, 'snowman');
});

test('うるう年の2月末まで梅', function () {
  assert.strictEqual(resolve_({ year: 2028, month: 2, day: 29 }).id, 'plum');
  assert.strictEqual(resolve_({ year: 2027, month: 2, day: 28 }).id, 'plum');
  assert.strictEqual(resolve_({ year: 2027, month: 3, day: 1 }).id, 'rapeseed');
});

test('桜は4月1日からWBGT開始前日', function () {
  assert.strictEqual(resolve_({ year: 2027, month: 4, day: 1 }).id, 'sakura');
  assert.strictEqual(resolve_({ year: 2027, month: 4, day: 21 }).id, 'sakura');
  assert.strictEqual(resolve_({ year: 2027, month: 4, day: 22 }), null);
});

test('秋の実りはWBGT終了翌日以降', function () {
  assert.strictEqual(resolve_({ year: 2026, month: 10, day: 22 }), null);
  assert.strictEqual(resolve_({ year: 2026, month: 10, day: 23 }).id, 'harvest');
  assert.strictEqual(resolve_({ year: 2026, month: 10, day: 31 }).id, 'harvest');
  assert.strictEqual(resolve_({ year: 2026, month: 11, day: 1 }).id, 'autumn');
});

test('十五夜は年ごとの日付', function () {
  assert.strictEqual(resolve_({ year: 2026, month: 9, day: 25 }).id, 'moon');
  assert.strictEqual(resolve_({ year: 2026, month: 9, day: 24 }), null);
  assert.strictEqual(resolve_({ year: 2025, month: 10, day: 6 }).id, 'moon');
});

test('特別イベントをオフにするとクリスマスは出ない', function () {
  var row = resolve_({ year: 2026, month: 12, day: 22 }, {
    site: site_({ seasonalBackground: { on: true, events: false } })
  });
  assert.strictEqual(row, null);
});

test('6月から9月の通常背景は出さない', function () {
  assert.strictEqual(resolve_({ year: 2026, month: 6, day: 1 }), null);
  assert.strictEqual(resolve_({ year: 2026, month: 8, day: 15 }), null);
});

test('下帯の色は季節画像の帯に合わせる', function () {
  var snow = resolve_({ year: 2026, month: 12, day: 26 }, {
    site: site_({ seasonalBackground: { on: true, events: true, afterChristmas: 'snowman' } })
  });
  assert.strictEqual(snow.footBg, '#254D5F');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 22 }).footBg, '#022114');
});

test('明るい真ん中は黒文字、暗い真ん中は白文字', function () {
  var snow = resolve_({ year: 2026, month: 12, day: 26 }, {
    site: site_({ seasonalBackground: { on: true, events: true, afterChristmas: 'snowman' } })
  });
  assert.strictEqual(snow.ink, '#000');
  assert.strictEqual(resolve_({ year: 2027, month: 4, day: 1 }).ink, '#000');
  assert.strictEqual(resolve_({ year: 2026, month: 5, day: 10 }).ink, '#000');
  assert.strictEqual(resolve_({ year: 2026, month: 12, day: 22 }).ink, '#ebebeb');
  assert.strictEqual(resolve_({ year: 2027, month: 1, day: 1 }).ink, '#000');
  assert.strictEqual(resolve_({ year: 2026, month: 11, day: 1 }).ink, '#ebebeb');
});

console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
