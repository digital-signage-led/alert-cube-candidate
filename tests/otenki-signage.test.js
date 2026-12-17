/**
 * お天気クラウド 512×128
 * 実行: node tests/otenki-signage.test.js
 */
var assert = require('assert');
var board = require('../contents/otenki-signage/board.js');

var passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('OK  ' + name);
}

var now = Date.parse('2026-12-17T11:56:00+09:00');
var series = [];
for (var h = 11; h <= 23; h++) {
  series.push({
    datetime: '2026-12-17T' + (h < 10 ? '0' : '') + h + ':00:00+09:00',
    weather: h === 12 ? '3' : '2',
    rain: h === 12 ? 0.4 : -99,
    temp: 15,
    wind: 6,
    direction: 'wsw',
    wbgt: 14
  });
}
['00', '03', '06', '09', '12', '15', '18', '21'].forEach(function (hour) {
  series.push({
    datetime: '2026-12-18T' + hour + ':00:00+09:00',
    weather: '1',
    rain: -99,
    temp: 10,
    wind: 4,
    direction: 'w',
    wbgt: 10
  });
});

test('8時間先は、今より後の1時間を4面', function () {
  var slots = board.windowSlots(series, { now: now, step: 1, start: 1, end: 4 });
  assert.deepStrictEqual(slots.map(function (row) { return row.datetime.slice(11, 13); }), ['12', '13', '14', '15']);
});

test('8時間先の次の分割は16時から', function () {
  var slots = board.windowSlots(series, { now: now, step: 1, start: 5, end: 8 });
  assert.deepStrictEqual(slots.map(function (row) { return row.datetime.slice(11, 13); }), ['16', '17', '18', '19']);
});

test('24時間先は3時間毎の4面', function () {
  var slots = board.windowSlots(series, { now: now, step: 3, start: 1, end: 4 });
  assert.deepStrictEqual(slots.map(function (row) { return row.datetime.slice(0, 13); }), [
    '2026-12-17T12', '2026-12-17T15', '2026-12-17T18', '2026-12-17T21'
  ]);
});

test('現在は観測、1時間後はその次の予報', function () {
  var current = {
    datetime: '2026-12-17T11:00:00+09:00',
    weather: 3,
    temperatureK: 285.5,
    wbgt: 12.67,
    rain: 0.4,
    snow: 0,
    wind: 1.47,
    direction: 260
  };
  var model = board.build({ current: current, series: series }, { view: 'now', now: now });
  assert.strictEqual(model.cards[0].temp, '12');
  assert.strictEqual(model.cards[0].wbgt, 13);
  assert.strictEqual(model.cards[0].speed, '1');
  assert.strictEqual(model.cards[0].directionLabel, '西');
  assert.strictEqual(model.cards[0].rain, '0.4');
  assert.strictEqual(model.cards[1].hourLabel, '12時');
  assert.strictEqual(model.cards[1].temp, '15');
  assert.strictEqual(model.cards[1].directionLabel, '西南西');
  assert.strictEqual(model.cards[1].speed, '6');
});

test('降水なしと欠測は出さない', function () {
  assert.strictEqual(board.formatRain(0), null);
  assert.strictEqual(board.formatRain(-99), null);
  assert.strictEqual(board.formatRain(0.4), '0.4');
  assert.strictEqual(board.formatTemp(285.5), '12');
  assert.strictEqual(board.formatTemp(15), '15');
});

test('公開は現在、8時間先、24時間先の順', function () {
  var steps = board.cycleSteps();
  assert.deepStrictEqual(steps.map(function (step) { return step.view; }), ['now', '8h', '24h']);
  assert.strictEqual(steps[1].start, 1);
  assert.strictEqual(steps[1].end, 4);
  assert.strictEqual(steps[2].start, 1);
  assert.strictEqual(steps[2].end, 4);
});

console.log(passed + ' passed');
