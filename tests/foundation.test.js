/**
 * 共通基盤テスト
 * 実行: node tests/foundation.test.js
 */
var assert = require('assert');
var core = require('../scripts/alert-cube-core.js');
var icons = require('../data/jma-weather-icons.js');
var registry = require('../contents/registry.js');
var foundation = require('../core/foundation.js');
var version = require('../safety/version.js');
var remote = require('../services/remote.js');
var modules = require('../contents/modules.js');
var typhoonSvc = require('../services/typhoon/index.js');
var rollback = require('../safety/rollback.js');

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

test('既存コア: 気温9段階は維持', function () {
  assert.strictEqual(core.temperatureBand(32).bg, '#D61914');
  assert.strictEqual(core.temperatureBand(-2).bg, '#7030A0');
});

test('既存コア: WBGT本番色は維持（プロンプト色へ置換しない）', function () {
  assert.strictEqual(core.wbgtBand(20).bg, '#218CFF');
  assert.strictEqual(core.wbgtBand(23).bg, '#A0D2FF');
  assert.strictEqual(core.wbgtBand(26).bg, '#FAF500');
  assert.strictEqual(core.wbgtBand(29).bg, '#FF9600');
  assert.strictEqual(core.wbgtBand(32).bg, '#FF2800');
});

test('天気コード: 気象庁公式アイコンへ解決', function () {
  assert.strictEqual(icons.resolveFile('100').file, '100');
  assert.strictEqual(icons.resolveFile('414').file, '414');
  assert.strictEqual(icons.resolveFile(101).unknown, false);
});

test('天気コード: 別名は気象庁公式アイコンへ寄せる', function () {
  assert.strictEqual(icons.resolveFile('103').file, '102');
  assert.strictEqual(icons.resolveFile('450').file, '400');
});

test('天気コード: 未知でも停止せず fallback 100', function () {
  var r = icons.resolveFile('999');
  assert.strictEqual(r.file, '100');
  assert.strictEqual(r.unknown, true);
  assert.strictEqual(icons.href('not-a-code'), 'https://www.jma.go.jp/bosai/forecast/img/100.svg');
});

test('案件ID: 空は AC-0001、不正は fallback', function () {
  assert.strictEqual(foundation.resolveSiteId('').siteId, 'AC-0001');
  assert.strictEqual(foundation.resolveSiteId('?site=AC-0001').siteId, 'AC-0001');
  var bad = foundation.resolveSiteId('?site=osaka');
  assert.strictEqual(bad.siteId, 'AC-0001');
  assert.strictEqual(bad.valid, false);
});

test('設定Validation: 壊れても例外にしない', function () {
  var v = foundation.validateSiteConfig(null);
  assert.strictEqual(v.ok, false);
  var v2 = foundation.validateSiteConfig({ projectId: 'AC-0001', resolution: '512x128', contents: {} });
  assert.strictEqual(v2.ok, true);
});

test('ON/OFF: OFFはfetchしない。OFFは削除ではない', function () {
  var cfg = foundation.applyContentsDefaults({
    projectId: 'AC-0001',
    contents: { typhoon: { on: false }, weather: { on: true } }
  });
  assert.strictEqual(foundation.isContentOn(cfg, 'typhoon'), false);
  assert.strictEqual(foundation.isContentOn(cfg, 'weather'), true);
  assert.strictEqual(foundation.neededFetches(cfg).indexOf('jma-typhoon') >= 0, false);
  assert.strictEqual(foundation.neededFetches(cfg).indexOf('jma-forecast') >= 0, true);
  assert.ok(registry.byId('typhoon'));
});

test('安全系の明示OFFが季節より優先', function () {
  var cfg = foundation.applyContentsDefaults({
    contents: { warning: { on: false }, wbgt: { on: true } }
  });
  assert.strictEqual(foundation.isContentOn(cfg, 'warning', { hideSeasonal: false }), false);
  assert.strictEqual(foundation.isContentOn(cfg, 'wbgt', { hideSeasonal: false }), true);
});

test('花粉・PM2.5 は未実装のまま OFF', function () {
  var cfg = foundation.applyContentsDefaults({ contents: {} });
  assert.strictEqual(foundation.isContentOn(cfg, 'pollen'), false);
  assert.strictEqual(foundation.isContentOn(cfg, 'pm25'), false);
  assert.strictEqual(registry.byId('pollen').existing, false);
});

test('障害隔離: 1コンテンツ例外で全体を止めない', function () {
  var out = foundation.isolate('typhoon', function () { throw new Error('boom'); }, 'held');
  assert.strictEqual(out, 'held');
  var ok = foundation.isolate('weather', function () { return 1; }, 0);
  assert.strictEqual(ok, 1);
});

test('Retry間隔は段階的で上限がある', function () {
  assert.ok(foundation.backoffMs(0) >= 15000);
  assert.ok(foundation.backoffMs(8) <= 300000);
  assert.ok(foundation.backoffMs(3) > foundation.backoffMs(1));
});

test('起動はURLの案件だけ。別案件や全コンテンツ初期値では始めない', function () {
  var site7 = {
    projectId: 'AC-0007',
    resolution: '512x128',
    contents: { clock: { on: true }, schedule: { on: false } }
  };
  var site1 = {
    projectId: 'AC-0001',
    resolution: '512x128',
    contents: { clock: { on: true }, schedule: { on: true } }
  };
  var fromNet = foundation.chooseBootConfig('AC-0007', site7, site1);
  assert.strictEqual(fromNet.ready, true);
  assert.strictEqual(fromNet.source, 'network');
  assert.strictEqual(fromNet.json.projectId, 'AC-0007');
  var fromCache = foundation.chooseBootConfig('AC-0007', null, site7);
  assert.strictEqual(fromCache.ready, true);
  assert.strictEqual(fromCache.source, 'cache');
  assert.strictEqual(fromCache.json.projectId, 'AC-0007');
  var wrongCache = foundation.chooseBootConfig('AC-0007', null, site1);
  assert.strictEqual(wrongCache.ready, false);
  assert.strictEqual(wrongCache.source, 'waiting');
  var none = foundation.chooseBootConfig('AC-0007', null, null);
  assert.strictEqual(none.ready, false);
  var store = {};
  global.localStorage = {
    setItem: function (k, v) { store[k] = v; },
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; }
  };
  foundation.rememberSiteJson('AC-0007', site7);
  foundation.rememberSiteJson('AC-0007', site1);
  assert.strictEqual(foundation.readRememberedSiteJson('AC-0007').projectId, 'AC-0007');
  assert.strictEqual(foundation.readRememberedSiteJson('AC-0001'), null);
  delete global.localStorage;
});

test('共通更新で案件設定を消さない merge', function () {
  var legacy = {
    projectId: 'AC-0001',
    site: { customer: 'KEEP', locationLabel: '南部平野部' },
    contents: { typhoon: { on: false } }
  };
  var merged = foundation.mergeJsonOntoLegacy({
    projectId: 'AC-0001',
    siteName: '南部平野部',
    contents: { typhoon: { on: false }, weather: { on: true } }
  }, legacy);
  assert.strictEqual(merged.site.customer, 'KEEP');
  assert.strictEqual(merged.contents.typhoon.on, false);
});

test('将来APIパスへ差し替え可能', function () {
  assert.strictEqual(remote.siteConfigUrl('AC-0000'), './sites/AC-0000.json');
  assert.strictEqual(
    remote.siteConfigUrl('AC-0000', { type: 'api', path: '/api/sites/{id}' }),
    '/api/sites/AC-0000'
  );
});

test('Release と直前版が記録されている', function () {
  assert.ok(version.RELEASE.releaseId);
  assert.ok(version.RELEASE.previousReleaseId);
});

test('コンテンツ契約に台風と気圧がある', function () {
  assert.ok(modules.MODULES.typhoon);
  assert.ok(modules.MODULES.pressure);
  assert.strictEqual(modules.MODULES.pollen.future, true);
});

test('台風サービスはOFFなら通信しない', function () {
  global.AlertCubeContent = { isOn: function (id) { return id !== 'typhoon'; } };
  assert.strictEqual(typhoonSvc.should(), false);
  global.AlertCubeContent = undefined;
});

test('Rollback情報に直前リリースがある', function () {
  assert.ok(rollback.info().previous);
  assert.ok(rollback.info().how);
});

test('気圧パネルは共通pressureに対応', function () {
  assert.strictEqual(registry.panelContentId('pres'), 'pressure');
  var cfg = foundation.applyContentsDefaults({ contents: { pressure: { on: false } } });
  assert.strictEqual(foundation.isScene2PanelOn(cfg, 'pres'), false);
  assert.strictEqual(foundation.isScene2PanelOn(cfg, 'temp'), true);
});

test('Project Lifecycle: test/demo/active のみ通信可。ended/archived は停止', function () {
  assert.strictEqual(foundation.isStatusOperable('test', 'AC-0000'), true);
  assert.strictEqual(foundation.isStatusOperable('active', 'AC-0001'), true);
  assert.strictEqual(foundation.isStatusOperable('demo', 'AC-0005'), true);
  assert.strictEqual(foundation.isStatusOperable('demo', 'AC-0000'), false);
  assert.strictEqual(foundation.isStatusOperable('test', 'AC-0001'), false);
  assert.strictEqual(foundation.isStatusOperable('ended', 'AC-0001'), false);
  assert.strictEqual(foundation.isStatusOperable('archived', 'AC-0001'), false);
  assert.strictEqual(foundation.isStatusOperable('suspended', 'AC-0001'), false);
});

test('durationMs 未指定は fallback を使う', function () {
  foundation.applyToGlobals({
    projectId: 'AC-0001',
    resolution: '512x128',
    contents: { weather: { on: true } }
  });
  assert.strictEqual(foundation.contentDurationMs('weather', 2800), 2800);
});

test('DEFAULT_SITE は本番 AC-0001、AC-0000 はテスト', function () {
  assert.strictEqual(foundation.DEFAULT_SITE, 'AC-0001');
  var index = require('../sites/index.json');
  var defaultSite = require('../sites/AC-0001.json');
  assert.strictEqual(index.defaultSite, 'AC-0001');
  assert.strictEqual(defaultSite.presentation.observationMode, 'scroll');
  assert.ok(index.testSites.indexOf('AC-0000') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0001') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0002') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0003') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0004') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0005') < 0);
  assert.ok(index.productionSites.indexOf('AC-0006') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0007') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0009') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0010') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0011') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0012') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0013') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0015') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0016') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0017') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0018') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0019') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0020') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0021') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0022') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0023') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0024') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0025') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0026') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0027') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0028') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0029') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0031') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0033') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0034') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0000') < 0);
  assert.ok(Array.isArray(index.demoSites));
  index.demoSites.forEach(function (id) {
    assert.ok(index.productionSites.indexOf(id) < 0, id + ' is both demo and production');
    assert.ok(index.testSites.indexOf(id) < 0, id + ' is both demo and test');
  });
  assert.ok(index.productionSites.indexOf('AC-0008') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0008') < 0);
});

test('AC-0002 はENEOS磯子の独立した本番案件設定', function () {
  var site = require('../sites/AC-0002.json');
  assert.strictEqual(site.projectId, 'AC-0002');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, 'エネオス株式会社');
  assert.strictEqual(site.moe.point, '46106');
  assert.strictEqual(site.jma.warnCity, '1410012');
  assert.strictEqual(site.contents.schedule.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
});

test('AC-0003 は但南建設の本番案件設定', function () {
  var site = require('../sites/AC-0003.json');
  assert.strictEqual(site.projectId, 'AC-0003');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '但南建設株式会社');
  assert.strictEqual(site.rental, 'グリーンクロス');
  assert.strictEqual(site.label, '但南建設');
  assert.strictEqual(site.siteName, '下郷川砂防堰堤工事(その1)');
  assert.strictEqual(site.moe.point, '63201');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.jma.amedasPoint, '63201');
  assert.strictEqual(site.jma.amedasSupplementPoint, '63518');
  assert.strictEqual(site.jma.warnCity, '2822500');
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.schedule.on, false);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.ok(site.logo.src.indexOf('AC-0003/tannan_logo_128.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('tannan_logo_128.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '下郷川砂防堰堤工事(その1)');
  assert.strictEqual(merged.site.label, '但南建設');
  assert.strictEqual(foundation.isContentOn(site, 'heat'), false);
  assert.strictEqual(foundation.isContentOn(site, 'wbgt'), true);
});

test('AC-0000 は内部テスト・全共通Contents ON、未実装はOFF', function () {
  var site = require('../sites/AC-0000.json');
  assert.strictEqual(site.projectId, 'AC-0000');
  assert.strictEqual(site.status, 'test');
  assert.strictEqual(site.customer, '');
  assert.ok(foundation.validateSiteConfig(site).ok);
  registry.CONTENTS.forEach(function (c) {
    var item = site.contents[c.id];
    assert.ok(item, 'missing contents.' + c.id);
    if (c.id === 'heat' || c.id === 'warning' || c.id === 'warning-hero' || c.id === 'short-forecast' || c.id === 'news') {
      assert.strictEqual(item.on, false, c.id + ' stays off');
      assert.strictEqual(foundation.isContentOn(site, c.id), false, c.id + ' isContentOn');
      return;
    }
    if (c.existing) {
      assert.strictEqual(item.on, true, c.id + ' should be on for AC-0000');
      assert.strictEqual(foundation.isContentOn(site, c.id), true, c.id + ' isContentOn');
    } else {
      assert.strictEqual(item.on, false, c.id + ' should stay off');
      assert.strictEqual(foundation.isContentOn(site, c.id), false, c.id + ' isContentOn');
    }
  });
  assert.strictEqual(foundation.isScene2PanelOn(site, 'pres'), true);
  assert.ok(site.schedule && site.schedule.enabled);
  assert.ok(site.schedule.items && site.schedule.items.length > 0);
  var prod = require('../sites/AC-0001.json');
  assert.strictEqual(prod.projectId, 'AC-0001');
  assert.strictEqual(prod.status, 'active');
  assert.strictEqual(prod.customer, 'デジタルサイネージ');
  assert.strictEqual(prod.location, '〒559-0066 大阪市住之江区新北島1-9-13');
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.deepStrictEqual(site.contentOrder, ["clock", "observation", "wbgt", "forecast", "rain-radar", "schedule", "greeting", "progress", "boards"]);
  assert.strictEqual(site.contents.progress.on, true);
  assert.strictEqual(foundation.isContentOn(site, 'progress'), true);
  assert.strictEqual(site.progress.projectName, '工事名（確認用）');
  assert.strictEqual(site.progress.location, '場所（確認用）');
  assert.deepStrictEqual(site.progress.progressMessages, [
    '工期　確認用（進捗率10%）　1件目',
    '工期　確認用（進捗率20%）　2件目'
  ]);
  assert.strictEqual(site.boards.phases[0].id, 'fall-signs');
  assert.strictEqual(site.boards.phases[0].images[0].alt, '墜落・転落災害防止');
  assert.strictEqual(site.greeting.mode, 'image');
  assert.ok(site.greeting.image.indexOf('assets/greeting/neighborhood.jpg') >= 0);
  assert.strictEqual(site.greeting.title, '近隣の皆様へ');
  assert.strictEqual(site.contents.greeting.on, true);
  assert.deepStrictEqual(prod.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "schedule"]);
});

test('applyToGlobals: 既存 SignageConfig 参照を置き換えず中身を更新する', function () {
  var held = {
    projectId: 'AC-0001',
    site: { locationLabel: '住之江区' },
    moe: { point: '62078' },
    schedule: { enabled: true, items: [{ work: '足場組立', sub: '' }] }
  };
  global.SignageConfig = held;
  var next = foundation.mergeJsonOntoLegacy({
    projectId: 'AC-0000',
    siteName: '内部テスト',
    moe: { point: '62078', gasUrl: 'https://example.test/exec' },
    schedule: { enabled: true, items: [{ work: '検証A', sub: '内部確認' }] },
    contents: { clock: { on: true } },
    resolution: '512x128'
  }, held);
  foundation.applyToGlobals(next);
  assert.strictEqual(global.SignageConfig, held);
  assert.strictEqual(held.projectId, 'AC-0000');
  assert.strictEqual(held.site.locationLabel, '内部テスト');
  assert.strictEqual(held.schedule.items[0].work, '検証A');
});

test('AC-0004 は佐藤工業福山の本番設定で、共通コンテンツに社名を埋め込まない', function () {
  var fs = require('fs');
  var path = require('path');
  var site = require('../sites/AC-0004.json');
  assert.strictEqual(site.projectId, 'AC-0004');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '佐藤工業');
  assert.strictEqual(site.siteName, '福山市');
  assert.strictEqual(site.moe.point, '67401');
  assert.strictEqual(site.moe.region, '08');
  assert.strictEqual(site.moe.prefecture, '67');
  assert.strictEqual(site.moe.alertArea, '広島県');
  assert.strictEqual(site.jma.forecastArea, '340000');
  assert.strictEqual(site.jma.warnArea, '340000');
  assert.strictEqual(site.jma.warnCity, '3420700');
  assert.strictEqual(site.latitude, 34.4433);
  assert.strictEqual(site.longitude, 133.2486);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.observationStamp, 'now');
  assert.strictEqual(site.presentation.ambient, 'brand');
  assert.strictEqual(site.presentation.brandAlways, true);
  assert.strictEqual(site.presentation.brand.body, '#8476B4');
  assert.strictEqual(site.presentation.brand.top, '#A69CC9');
  assert.strictEqual(site.presentation.brand.darkText, false);
  assert.strictEqual(site.presentation.scrollSpeedPx, undefined);
  assert.strictEqual(site.news.speed, 1);
  assert.strictEqual(site.news.pageUrl, 'https://www.satokogyo.co.jp/news/');
  assert.strictEqual(site.news.maxItems, 2);
  assert.strictEqual(site.boards.speed, 1);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "boards"]);
  assert.strictEqual(site.contents.observation.on, true);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.boards.on, true);
  assert.strictEqual(site.contents['logo-scroll'].on, false);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.ok(site.contentOrder.indexOf('logo-scroll') < 0);
  ['AC-0001', 'AC-0002', 'AC-0003'].forEach(function (id) {
    var other = require('../sites/' + id + '.json');
    assert.strictEqual(other.presentation && other.presentation.sequence, 'contentOrder');
    assert.strictEqual(other.contents.news.on, false);
    assert.strictEqual(other.contents.boards.on, false);
    assert.strictEqual(other.contents['logo-scroll'].on, false);
  });
  var news = require('../contents/news/index.js');
  var boards = require('../contents/boards/index.js');
  var logo = require('../contents/logo-scroll/index.js');
  var sample = './assets/sites/AC-EXAMPLE/mark.png';
  var newsHtml = news.buildTrackHtml(
    [{ date: '09/01', title: '確認用ニュース' }],
    { logoSrc: sample, badge: '新着情報' }
  ).html;
  var boardHtml = boards.buildPhaseHtml({
    layout: 'columns',
    columns: [
      { kind: 'message', lines: ['共通表示'] },
      { kind: 'logo', src: sample, name: '確認', en: 'EXAMPLE' }
    ]
  }, '').html;
  var logoHtml = logo.buildTrackHtml({
    laps: 1,
    panelWidth: 256,
    images: [{ src: sample, alt: 'example' }]
  }).html;
  [newsHtml, boardHtml, logoHtml].forEach(function (html) {
    assert.ok(html.indexOf(sample) >= 0);
    assert.ok(html.indexOf('佐藤') < 0);
    assert.ok(html.indexOf('sato') < 0);
    assert.ok(html.indexOf('福山') < 0);
    assert.ok(html.indexOf('67401') < 0);
  });
  assert.strictEqual(logo.lapsOf({ laps: 1 }), 1);
  assert.strictEqual(news.lapsOf({ laps: 1 }), 1);
  assert.strictEqual(boards.speedOf({ speed: 0.95 }), 0.95);
  var posters = boards.buildPhaseHtml({
    layout: 'posters',
    images: [{ src: sample, alt: '確認' }]
  }, '').html;
  assert.ok(posters.indexOf('kotei-poster') >= 0);
  assert.ok(posters.indexOf(sample) >= 0);
  var frame = boards.posterFrameHtml({
    images: [{ src: 'a.png', alt: 'A' }, { src: 'b.png', alt: 'B' }]
  }, 1, 4);
  assert.strictEqual((frame.match(/b\.png/g) || []).length, 4);
  assert.ok(frame.indexOf('a.png') < 0);
  var swap = boards.posterSwapHtml({
    images: [{ src: 'a.png', alt: 'A' }, { src: 'b.png', alt: 'B' }]
  }, 1, 0, 4);
  assert.strictEqual((swap.match(/a\.png/g) || []).length, 4);
  assert.strictEqual((swap.match(/b\.png/g) || []).length, 4);
  assert.ok(swap.indexOf('kotei-reel') >= 0);
  assert.ok(swap.indexOf('kotei-seam') >= 0);
  var opened = boards.posterSwapHtml({ images: [{ src: 'a.png', alt: 'A' }] }, 0, -1, 4);
  assert.ok(opened.indexOf('kotei-blank') >= 0);
  var slide = boards.posterSlideHtml({
    images: [{ src: 'a.png', alt: 'A' }, { src: 'b.png', alt: 'B' }, { src: 'c.png', alt: 'C' }, { src: 'd.png', alt: 'D' }]
  }, 4);
  assert.strictEqual((slide.html.match(/a\.png/g) || []).length, 2);
  assert.strictEqual((slide.html.match(/b\.png/g) || []).length, 2);
  assert.strictEqual((slide.html.match(/c\.png/g) || []).length, 2);
  assert.strictEqual((slide.html.match(/d\.png/g) || []).length, 2);
  assert.strictEqual(slide.setWidth, 512);
  var twoLaps = boards.posterSlideHtml({
    images: [{ src: 'a.png', alt: 'A' }, { src: 'b.png', alt: 'B' }, { src: 'c.png', alt: 'C' }, { src: 'd.png', alt: 'D' }]
  }, 4, 2);
  assert.strictEqual((twoLaps.html.match(/a\.png/g) || []).length, 3);
  assert.strictEqual(twoLaps.setWidth, 512);
  assert.strictEqual((opened.match(/a\.png/g) || []).length, 4);
  var plainSafety = boards.buildPhaseHtml({ layout: 'safety', card: { line: '保護具' } }, '').html;
  var iconSafety = boards.buildPhaseHtml({ layout: 'safety', card: { line: '着用', icon: 'harness' } }, '').html;
  assert.ok(plainSafety.indexOf('kotei-triangle') >= 0);
  assert.ok(iconSafety.indexOf('kotei-pict') >= 0);
  assert.ok(iconSafety.indexOf('kotei-triangle') < 0);
  ['contents/news/index.js', 'contents/boards/index.js', 'contents/logo-scroll/index.js', 'contents/progress/index.js'].forEach(function (rel) {
    var text = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(text.indexOf('佐藤') < 0, rel);
    assert.ok(text.indexOf('福山') < 0, rel);
    assert.ok(text.indexOf('67401') < 0, rel);
  });
  var page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.indexOf('function playlistHandoff_()') >= 0);
  assert.ok(page.indexOf('function applyLiveSiteJson_(') >= 0);
  assert.ok(page.indexOf('function cutPlaylistForLiveReload_()') < 0);
  assert.ok(page.indexOf('function requestLiveReload_()') < 0);
  var watchStart = page.indexOf('function watchLiveUpdates_()');
  var watchEnd = page.indexOf('function startClockTicker()');
  assert.ok(watchStart >= 0 && watchEnd > watchStart);
  var watchFn = page.slice(watchStart, watchEnd);
  assert.ok(watchFn.indexOf('location.reload') < 0);
  assert.ok(watchFn.indexOf('applyLiveSiteJson_') >= 0);
  assert.ok(page.indexOf('function sceneDomOpen_(') >= 0);
  assert.ok(page.indexOf('function lockVisiblePlayback_(') >= 0);
  assert.ok(page.indexOf('let signagePlaybackLive_ = false') >= 0);
  var orderStart = page.indexOf('function startContentOrder_()');
  var orderEnd = page.indexOf('function advanceContentOrder_()');
  assert.ok(orderStart >= 0 && orderEnd > orderStart);
  var orderFn = page.slice(orderStart, orderEnd);
  assert.ok(orderFn.indexOf('if (signagePlaybackLive_ && !DEMO_SIGNAGE) return;') >= 0);
  var seqStart = page.indexOf('function startSequence()');
  var seqEnd = page.indexOf('function s1FootPhraseKnown_()');
  assert.ok(seqStart >= 0 && seqEnd > seqStart);
  var seqFn = page.slice(seqStart, seqEnd);
  assert.ok(seqFn.indexOf('if (signagePlaybackLive_ && !DEMO_SIGNAGE) return;') >= 0);
  assert.ok(page.indexOf('if (result && result.configReady && !signagePlaybackLive_) location.reload();') >= 0);
  assert.ok(page.indexOf('const paintObs = sceneDomOpen_(s2);') >= 0);
  assert.ok(page.indexOf('function playSceneNews()') >= 0);
  assert.ok(page.indexOf('function playSceneBoards()') >= 0);
  assert.ok(page.indexOf('function playSceneLogoScroll(opts)') >= 0);
  assert.ok(page.indexOf('function playSceneProgress()') >= 0);
  assert.ok(page.indexOf('function startContentOrder_()') >= 0);
  assert.ok(page.indexOf("p.sequence === 'contentOrder'") >= 0);
  assert.ok(page.indexOf("if (id === 'observation') return observationInPlaylist_()") >= 0);
  var humStart = page.indexOf('function saturationVaporPressureHpa_');
  var humEnd = page.indexOf('function d5FootHtml_');
  assert.ok(humStart >= 0 && humEnd > humStart);
  var forecastHumidityPct_ = new Function(page.slice(humStart, humEnd) + '\nreturn forecastHumidityPct_;')();
  assert.strictEqual(forecastHumidityPct_(32, 21), 52);
  assert.strictEqual(forecastHumidityPct_(30, 20), 55);
  assert.strictEqual(forecastHumidityPct_(30, 30), null);
  assert.strictEqual(forecastHumidityPct_(null, 20), null);
});

test('AC-0005 は三菱重工・名古屋市のデモ', function () {
  var site = require('../sites/AC-0005.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0005');
  assert.strictEqual(site.status, 'demo');
  assert.strictEqual(site.customer, '三菱重工業株式会社');
  assert.strictEqual(site.label, '三菱重工');
  assert.strictEqual(site.projectName, '');
  assert.strictEqual(site.siteName, '名古屋市');
  assert.strictEqual(site.location, '愛知県名古屋市');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.latitude, 35.1669);
  assert.strictEqual(site.longitude, 136.9653);
  assert.strictEqual(site.clockFoot, '');
  assert.strictEqual(site.moe.point, '51106');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '名古屋');
  assert.strictEqual(site.moe.region, '05');
  assert.strictEqual(site.moe.prefecture, '51');
  assert.strictEqual(site.moe.alertArea, '愛知県');
  assert.strictEqual(site.jma.amedasPoint, '51106');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '230000');
  assert.strictEqual(site.jma.forecastDetail, '230010');
  assert.strictEqual(site.jma.forecastPoint, '51106');
  assert.strictEqual(site.jma.forecastLabel, '名古屋市');
  assert.strictEqual(site.jma.warnArea, '230000');
  assert.strictEqual(site.jma.warnCity, '2310000');
  assert.strictEqual(site.jma.warnCityLabel, '名古屋市');
  assert.ok(site.logo.src.indexOf('AC-0005/logo_mark.png') >= 0);
  assert.ok(site.logo.endSrc.indexOf('AC-0005/logo_end.png') >= 0);
  assert.strictEqual(site.logo.corpSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0005/logo_foot.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).contentLogoSrc.indexOf('logo_end.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_foot.png') >= 0);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.typhoonLaps, 2);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "lightning", "wbgt", "wbgt-i18n", "forecast"]);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.ok(index.demoSites.indexOf('AC-0005') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0005') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '名古屋市');
  assert.strictEqual(merged.site.label, '三菱重工');
  assert.strictEqual(merged.status, 'demo');
  assert.strictEqual(merged.faces, 4);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0006 は錦建設広島市中区の通常版', function () {
  var site = require('../sites/AC-0006.json');
  assert.strictEqual(site.projectId, 'AC-0006');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '錦建設株式会社');
  assert.strictEqual(site.label, '錦建設');
  assert.strictEqual(site.siteName, '広島市中区');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.moe.point, '67437');
  assert.strictEqual(site.moe.pointName, '広島');
  assert.strictEqual(site.moe.alertArea, '広島県');
  assert.strictEqual(site.jma.amedasPoint, '67437');
  assert.strictEqual(site.jma.forecastArea, '340000');
  assert.strictEqual(site.jma.warnCity, '3410100');
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "observation", "rain-radar", "lightning", "ssc", "wbgt", "wbgt-i18n", "forecast"]);
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.disaster.on, true);
  assert.strictEqual(site.contents.clock.on, false);
  assert.strictEqual(site.contents.rain.on, false);
  assert.strictEqual(site.contents.wind.on, false);
  assert.strictEqual(site.contents.humidity.on, false);
  assert.strictEqual(site.contents.pressure.on, false);
  assert.strictEqual(site.contents.weather.on, true);
  assert.strictEqual(site.contents.temperature.on, true);
  assert.strictEqual(site.contents['temp-range'].on, true);
  assert.strictEqual(site.contents.ssc.on, true);
  assert.strictEqual(site.presentation.sscLaps, 2);
  assert.strictEqual(site.presentation.sscFoot, 'off');
  assert.strictEqual(site.contents.news.on, false);
  assert.ok(site.contentOrder.indexOf('news') < 0);
  var news = require('../contents/news/index.js');
  assert.strictEqual(site.news.pageUrl, 'https://str-nishiki.co.jp/');
  assert.strictEqual(site.news.maxItems, 2);
  assert.ok(site.news.urls[0].indexOf('AC-0006/news.json') >= 0);
  var live = news.parsePage([
    '2026-09-25',
    '',
    '[令和8年度ひろしま企業健康宣言「健康づくり優良事業所」認定について](https://str-nishiki.co.jp/pages/1)_NEW_',
    '',
    '2026-09-02',
    '',
    '[優良建設工事表彰を受賞しました。](https://str-nishiki.co.jp/pages/1)',
    '',
    '2026-08-12',
    '',
    '[工事だより](https://str-nishiki.co.jp/pages/1)'
  ].join('\n'), 2);
  assert.strictEqual(live.length, 2);
  assert.strictEqual(live[0].date, '2026年09月25日');
  assert.strictEqual(live[0].title, '令和8年度ひろしま企業健康宣言「健康づくり優良事業所」認定について');
  assert.strictEqual(live[1].title, '優良建設工事表彰を受賞しました。');
  var htmlNews = news.parsePage(
    '<div data-switch="date"><span></span>2026-09-25</div>' +
    '<span data-field="title">健康宣言</span>' +
    '<div data-switch="date">2026-09-02</div>' +
    '<span data-field="title">表彰</span>',
    2
  );
  assert.strictEqual(htmlNews.length, 2);
  assert.strictEqual(htmlNews[0].title, '健康宣言');
  assert.deepStrictEqual(news.pageFetchUrls('https://str-nishiki.co.jp/'), [
    'https://str-nishiki.co.jp/',
    'https://r.jina.ai/https://str-nishiki.co.jp/'
  ]);
  assert.strictEqual(site.contents.boards.on, false);
  assert.ok(site.logo.src.indexOf('AC-0006/logo_stack.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0006/logo_wide.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0007 は佐々木建設北島町の4面本番設定', function () {
  var site = require('../sites/AC-0007.json');
  assert.strictEqual(site.projectId, 'AC-0007');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '佐々木建設株式会社');
  assert.strictEqual(site.label, '佐々木建設');
  assert.strictEqual(site.siteName, '北島町');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.moe.point, '71106');
  assert.strictEqual(site.moe.alertArea, '徳島県');
  assert.strictEqual(site.jma.amedasPoint, '71106');
  assert.strictEqual(site.jma.forecastArea, '360000');
  assert.strictEqual(site.jma.warnCity, '3640200');
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationMode, 'scroll');
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.pageUrl, 'https://www.ssk-con.co.jp/wp-json/wp/v2/posts?per_page=5&_fields=date,title');
  assert.strictEqual(site.news.maxItems, 2);
  assert.ok(site.logo.src.indexOf('AC-0007/logo_mark.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0007/logo_banner.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0008 は淺沼組・小牧市の本番設定', function () {
  var site = require('../sites/AC-0008.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0008');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社淺沼組');
  assert.strictEqual(site.rental, '');
  assert.strictEqual(site.label, '淺沼組');
  assert.strictEqual(site.projectName, '');
  assert.strictEqual(site.siteName, '小牧市');
  assert.strictEqual(site.location, '愛知県小牧市');
  assert.strictEqual(site.clockFoot, '');
  assert.strictEqual(site.greeting.enabled, true);
  assert.strictEqual(site.greeting.mode, 'image');
  assert.ok(site.greeting.image.indexOf('assets/greeting/neighborhood.jpg') >= 0);
  assert.strictEqual(site.greeting.scrollLaps, 2);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.ok(site.contentOrder.indexOf('greeting') > site.contentOrder.indexOf('clock'));
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.ok(site.contentOrder.indexOf('warning') < 0);
  assert.ok(site.contentOrder.indexOf('warning-hero') < 0);
  assert.strictEqual(site.contents.schedule.on, true);
  assert.strictEqual(site.schedule.enabled, true);
  assert.strictEqual(site.schedule.items[0].work, '足場組立');
  assert.strictEqual(site.schedule.items[1].work, '鉄筋工事');
  assert.strictEqual(site.schedule.items[2].work, '型枠工事');
  assert.strictEqual(site.schedule.items[3].work, '防水工事');
  assert.strictEqual(site.schedule.items[4].work, '塗装工事');
  assert.strictEqual(site.contentOrder[site.contentOrder.length - 1], 'schedule');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.moe.point, '51106');
  assert.strictEqual(site.moe.pointName, '名古屋');
  assert.strictEqual(site.moe.alertArea, '愛知県');
  assert.strictEqual(site.moe.region, '05');
  assert.strictEqual(site.moe.prefecture, '51');
  assert.strictEqual(site.jma.amedasPoint, '51106');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '230000');
  assert.strictEqual(site.jma.forecastDetail, '230010');
  assert.strictEqual(site.jma.forecastPoint, '51106');
  assert.strictEqual(site.jma.forecastLabel, '小牧市');
  assert.strictEqual(site.jma.warnCity, '2321900');
  assert.strictEqual(site.jma.warnCityLabel, '小牧市');
  assert.strictEqual(site.latitude, 35.2911);
  assert.strictEqual(site.longitude, 136.9122);
  assert.ok(site.logo.src.indexOf('AC-0008/logo_mark.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0008/logo_foot.png') >= 0);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.ok(index.demoSites.indexOf('AC-0008') < 0);
  assert.ok(index.productionSites.indexOf('AC-0008') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  var brand = foundation.toLegacyBrand(site);
  assert.strictEqual(merged.site.locationLabel, '小牧市');
  assert.strictEqual(merged.site.customer, '株式会社淺沼組');
  assert.strictEqual(merged.site.label, '淺沼組');
  assert.strictEqual(merged.status, 'active');
  assert.strictEqual(merged.moe.point, '51106');
  assert.ok(brand.logoSrc.indexOf('AC-0008/logo_mark.png') >= 0);
  assert.ok(brand.contentLogoSrc.indexOf('AC-0008/logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('AC-0008/logo_foot.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('警報の中段色は要素本体に塗る（サイネージは ::before を欠く）', function () {
  var fs = require('fs');
  var path = require('path');
  var page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var white = fs.readFileSync(path.join(__dirname, '..', 'styles', 'white-hero.css'), 'utf8');
  assert.ok(page.indexOf('.ra-pair.ra-advisory.ra-hero-mode .ra-mid-band-unit,\n        .ra-pair.ra-advisory.ra-hero-mode .ra-mid-band-unit::before { background: #CDB800; }') >= 0);
  assert.ok(page.indexOf('.ra-pair.ra-warning.ra-hero-mode .ra-mid-band-unit,\n        .ra-pair.ra-warning.ra-hero-mode .ra-mid-band-unit::before { background: #C82400; }') >= 0);
  assert.ok(page.indexOf('.ra-mid-band-unit {\n            width: 256px;\n            height: 48px;') >= 0);
  assert.ok(page.indexOf('ra-mid-band-unit {\n            width: 256px;\n            height: 48px;\n            flex-shrink: 0;\n            box-sizing: border-box;\n            border: none;\n            box-shadow: none;\n            position: relative;\n            background: transparent !important;') < 0);
  assert.ok(page.indexOf('inset: 0') < 0);
  assert.ok(white.indexOf('.band-mid {\n  height: 48px;\n  max-height: 48px;\n  flex: 0 0 48px;\n  background: #d5d1c9;') >= 0);
});

test('AC-0009 は大島組・米岡橋梁下部工の4面本番設定', function () {
  var site = require('../sites/AC-0009.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0009');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社大島組');
  assert.strictEqual(site.label, '大島組');
  assert.strictEqual(site.siteName, '米岡橋梁下部工');
  assert.strictEqual(site.location, '〒943-0104 新潟県上越市鶴町52');
  assert.strictEqual(site.memo, 'レンタルのニッケン上越営業。順は警報・台風（発表中のみ）、社名PR、時刻、気象、雨雲レーダー、暑さ指数、日本語の暑さ指数、4日間予報、工事進捗、墜落・転落。ニュースは出さない。社名PRは上白・中緑・下白。時刻・気象は上中が緑、下が白。暑さ指数は気象庁のWBGT段階色。雨雲レーダーは現場を中心に気象庁の降水ナウキャストを出す。墜落・転落は4面別々の標識を横スライドで2周。工事進捗はR8.5からR8.9のPDFを、ページを分けずに1枚ずつ高さ128pxで横に続ける。');
  assert.strictEqual(site.greeting.enabled, true);
  assert.strictEqual(site.greeting.mode, 'promo');
  assert.strictEqual(site.greeting.title, '株式会社 大島組');
  assert.ok(site.greeting.titleLogo.indexOf('AC-0009/logo_banner.png') >= 0);
  assert.strictEqual(site.greeting.nameSlot, 256);
  assert.strictEqual(site.greeting.seamless, true);
  assert.strictEqual(site.greeting.gapPx, 24);
  assert.strictEqual(site.greeting.bandGapPx, 0);
  assert.strictEqual(site.greeting.lines[0], '『想い』が未来をつくる　Create the bright FUTURE！');
  assert.deepStrictEqual(site.greeting.emphasis[0], ['『想い』', 'FUTURE']);
  assert.strictEqual(site.greeting.footSlot, 512);
  assert.strictEqual(site.greeting.foot, 'おかげさまで創業88年を迎えました！');
  assert.deepStrictEqual(site.greeting.footEmphasis, ['88年']);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.strictEqual(site.contents.boards.on, true);
  assert.strictEqual(site.boards.phases.length, 1);
  assert.strictEqual(site.boards.phases[0].layout, 'posters');
  assert.strictEqual(site.boards.phases[0].play, 'slide');
  assert.strictEqual(site.boards.phases[0].laps, 2);
  assert.strictEqual(site.boards.phases[0].width, 512);
  assert.strictEqual(site.boards.phases[0].images.length, 4);
  assert.ok(site.boards.phases[0].images[0].src.indexOf('safety_fall.png') >= 0);
  assert.ok(site.boards.phases[0].images[1].src.indexOf('safety_harness.jpg') >= 0);
  assert.ok(site.boards.phases[0].images[2].src.indexOf('safety_opening.png') >= 0);
  assert.ok(site.boards.phases[0].images[3].src.indexOf('safety_lifeline.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "greeting", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "progress", "boards"]);
  assert.strictEqual(site.presentation.heatLabel, 'ja');
  assert.deepStrictEqual(site.presentation.i18nLangs, ['jp']);
  assert.strictEqual(site.presentation.scrollHoldMs, 1000);
  assert.strictEqual(site.presentation.endHoldMs, 1000);
  assert.ok(!site.presentation.sceneSlideMs);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.progress.on, true);
  assert.strictEqual(site.progress.projectName, 'R7上沼道 米岡第一高架橋下部その8工事');
  assert.strictEqual(site.progress.location, '上越市米岡地先');
  assert.strictEqual(site.progress.images.length, 5);
  assert.ok(site.progress.images[0].src.indexOf('r85.png') >= 0);
  assert.ok(site.progress.images[4].src.indexOf('r89.png') >= 0);
  var progress = require('../contents/progress/index.js');
  var progressData = progress.configOf(site);
  assert.strictEqual(progressData.title, 'R7上沼道 米岡第一高架橋下部その8工事');
  assert.strictEqual(progressData.location, '上越市米岡地先');
  assert.strictEqual(progressData.messages.length, 0);
  assert.strictEqual(progressData.images.length, 5);
  assert.strictEqual(progressData.images[0].src, site.progress.images[0].src);
  var sheet = progress.sheetHtml(progressData.images);
  assert.strictEqual(sheet.split('pr-sheet-set').length - 1, 2);
  assert.ok(sheet.indexOf('r85.png') >= 0);
  assert.ok(sheet.indexOf('r89.png') >= 0);
  assert.strictEqual(site.greeting.scrollLaps, 1);
  assert.strictEqual(site.presentation.clockLaps, 1);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.wbgtLaps, 1);
  assert.strictEqual(site.presentation.i18nLaps, 1);
  assert.strictEqual(site.presentation.forecastLaps, 1);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.typhoonLaps, 2);
  assert.strictEqual(site.boards.laps, 2);
  assert.strictEqual(site.boards.phases[0].laps, 2);
  assert.strictEqual(site.presentation.footColor, '#ffffff');
  assert.strictEqual(site.greeting.bodyPx, 36);
  assert.deepStrictEqual(site.presentation.solid.clock, { top: '#4FBE6A', body: '#36A852', foot: '#ffffff' });
  assert.deepStrictEqual(site.presentation.solid.observation, site.presentation.solid.clock);
  assert.deepStrictEqual(site.presentation.solid.forecast, site.presentation.solid.clock);
  assert.deepStrictEqual(site.presentation.solid.greeting, { top: '#ffffff', body: '#36A852', foot: '#ffffff', ink: '#ffffff' });
  assert.deepStrictEqual(site.presentation.solid.progress, { top: '#4FBE6A', body: '#36A852', foot: '#ffffff', ink: '#ffffff', footInk: '#1a1a1a' });
  assert.ok(!site.presentation.solid.wbgt);
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.moe.point, '54651');
  assert.strictEqual(site.moe.pointName, '高田');
  assert.strictEqual(site.moe.alertArea, '新潟県');
  assert.strictEqual(site.moe.region, '06');
  assert.strictEqual(site.moe.prefecture, '54');
  assert.strictEqual(site.jma.amedasPoint, '54651');
  assert.strictEqual(site.jma.forecastArea, '150000');
  assert.strictEqual(site.jma.forecastDetail, '150030');
  assert.strictEqual(site.jma.forecastPoint, '54651');
  assert.strictEqual(site.jma.warnCity, '1522200');
  assert.strictEqual(site.jma.warnCityLabel, '上越市');
  assert.strictEqual(site.latitude, 37.1292);
  assert.strictEqual(site.longitude, 138.3062);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.pageUrl, '');
  assert.strictEqual(site.news.maxItems, 0);
  assert.ok(site.logo.src.indexOf('AC-0009/logo_mark.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0009/logo_banner.png') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0009') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0009') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '米岡橋梁下部工');
  assert.strictEqual(merged.site.label, '大島組');
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0010 はフジケン長崎・諫早市永昌町の4面本番設定', function () {
  var site = require('../sites/AC-0010.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0010');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '有限会社フジケン長崎');
  assert.strictEqual(site.rental, 'レンタルはフジケン長崎へ');
  assert.strictEqual(site.label, 'フジケン長崎');
  assert.strictEqual(site.siteName, '諫早市永昌町');
  assert.strictEqual(site.location, '〒854-0072 長崎県諫早市永昌町５−２３');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.moe.point, '84496');
  assert.strictEqual(site.moe.pointName, '長崎');
  assert.strictEqual(site.moe.alertArea, '長崎県');
  assert.strictEqual(site.moe.region, '10');
  assert.strictEqual(site.moe.prefecture, '84');
  assert.strictEqual(site.jma.amedasPoint, '84496');
  assert.strictEqual(site.jma.forecastArea, '420000');
  assert.strictEqual(site.jma.forecastLabel, '諫早市');
  assert.strictEqual(site.jma.warnCity, '4220400');
  assert.strictEqual(site.latitude, 32.8842);
  assert.strictEqual(site.longitude, 130.0431);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.strictEqual(site.greeting.enabled, true);
  assert.strictEqual(site.greeting.lines[0], 'レンタルはフジケン長崎へ');
  assert.strictEqual(site.greeting.fill, 'body');
  assert.strictEqual(site.greeting.scrollLaps, 2);
  assert.strictEqual(site.logo.src, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0010/logo_banner.png') >= 0);
  assert.strictEqual(site.presentation.observationTrailingLogo, false);
  assert.strictEqual(site.presentation.wording, 'public');
  assert.strictEqual(site.contents['logo-scroll'].on, true);
  assert.strictEqual(site.logoScroll.laps, 2);
  assert.strictEqual(site.logoScroll.images[0].panelWidth, 873);
  assert.ok(site.logoScroll.images[0].src.indexOf('AC-0010/logo_banner.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "greeting", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "logo-scroll"]);
  assert.ok(index.productionSites.indexOf('AC-0010') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0010') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: { rental: 'デジタルサイネージ' } });
  assert.strictEqual(merged.site.rental, 'レンタルはフジケン長崎へ');
  assert.strictEqual(merged.site.label, 'フジケン長崎');
  assert.strictEqual(merged.site.locationLabel, '諫早市永昌町');
  assert.strictEqual(foundation.toLegacyBrand(site).logoSrc, '');
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('AC-0010/logo_banner.png') >= 0);
  assert.ok(foundation.toLegacyBrand({ customer: 'x' }).logoSrc.indexOf('logo.svg') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0011 は起産建設・博多区の4面本番設定', function () {
  var site = require('../sites/AC-0011.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0011');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '起産建設株式会社');
  assert.strictEqual(site.label, '起産建設');
  assert.strictEqual(site.siteName, '博多区');
  assert.strictEqual(site.location, '〒812-0041 福岡県福岡市博多区吉塚4丁目9-31');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.moe.point, '82182');
  assert.strictEqual(site.moe.pointName, '福岡');
  assert.strictEqual(site.moe.alertArea, '福岡県');
  assert.strictEqual(site.moe.region, '10');
  assert.strictEqual(site.moe.prefecture, '82');
  assert.strictEqual(site.jma.amedasPoint, '82182');
  assert.strictEqual(site.jma.forecastArea, '400000');
  assert.strictEqual(site.jma.forecastDetail, '400010');
  assert.strictEqual(site.jma.forecastLabel, '博多区');
  assert.strictEqual(site.jma.warnArea, '400000');
  assert.strictEqual(site.jma.warnCity, '4013000');
  assert.strictEqual(site.jma.warnCityLabel, '博多区');
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.disaster.on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.pageUrl, 'https://kisan-k.co.jp/topics/');
  assert.strictEqual(site.news.maxItems, 2);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.wording, 'public');
  assert.ok(site.logo.src.indexOf('AC-0011/logo_mark.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0011/logo_banner.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0011') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0011') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '博多区');
  assert.strictEqual(merged.site.label, '起産建設');
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_banner.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0012 は株式会社ヒカリ・丸亀市の4面本番設定', function () {
  var site = require('../sites/AC-0012.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0012');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社ヒカリ');
  assert.strictEqual(site.rental, '株式会社ヒカリ');
  assert.strictEqual(site.label, 'ヒカリ');
  assert.strictEqual(site.siteName, '丸亀市');
  assert.strictEqual(site.location, '〒763-0085 香川県丸亀市飯野町東分592-1');
  assert.strictEqual(site.memo, 'レンタルのニッケン。香川県立香川丸亀支援学校の表示をv2.0化');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.moe.point, '72111');
  assert.strictEqual(site.moe.pointName, '多度津');
  assert.strictEqual(site.moe.alertArea, '香川県');
  assert.strictEqual(site.moe.region, '09');
  assert.strictEqual(site.moe.prefecture, '72');
  assert.strictEqual(site.jma.amedasPoint, '72111');
  assert.strictEqual(site.jma.forecastArea, '370000');
  assert.strictEqual(site.jma.forecastLabel, '丸亀市');
  assert.strictEqual(site.jma.warnArea, '370000');
  assert.strictEqual(site.jma.warnCity, '3720200');
  assert.strictEqual(site.jma.warnCityLabel, '丸亀市');
  assert.strictEqual(site.latitude, 34.2915);
  assert.strictEqual(site.longitude, 133.825);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.disaster.on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.pageUrl, 'https://www.hikari-c.co.jp/');
  assert.strictEqual(site.news.maxItems, 2);
  assert.ok(site.news.urls[0].indexOf('AC-0012/news.json') >= 0);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.observation.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.wording, 'public');
  assert.ok(site.logo.src.indexOf('AC-0012/logo_stack.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0012/logo_banner.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  var news = require('../contents/news/index.js');
  var hikari = news.parsePage(
    '<div class="news-area"><dl><dt>2026.9.26</dt><dd class="category">お知らせ</dd><dd class="title">ケアーズ日誌を更新しました</dd></dl>' +
    '<dl><dt>2026.9.11</dt><dd class="title">【フードドライブ】第22回 ～参画企業様より～</dd></dl>' +
    '<dl><dt>2026.9.11</dt><dd class="title">【フードドライブ】 第22回 寄贈してまいりました</dd></dl></div>' +
    '<div class="blog-area"><dl><dt>お陰様で10周年</dt><dd class="date">2026.9.11</dd></dl></div>',
    2
  );
  assert.strictEqual(hikari.length, 2);
  assert.strictEqual(hikari[0].date, '2026年09月26日');
  assert.strictEqual(hikari[0].title, 'ケアーズ日誌を更新しました');
  assert.strictEqual(hikari[1].title, '【フードドライブ】第22回 ～参画企業様より～');
  var hikariMd = news.parsePage('[2026.9.26 お知らせ ケアーズ日誌を更新しました](https://www.hikari-c.co.jp/news/info/entry-627.html)\n[2026.9.11 【フードドライブ】第22回 ～参画企業様より～](https://www.hikari-c.co.jp/news/entry-626.html)', 2);
  assert.strictEqual(hikariMd[0].title, 'ケアーズ日誌を更新しました');
  assert.strictEqual(hikariMd[0].date, '2026年09月26日');
  assert.ok(index.productionSites.indexOf('AC-0012') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0012') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '丸亀市');
  assert.strictEqual(merged.site.label, 'ヒカリ');
  assert.strictEqual(merged.site.rental, '株式会社ヒカリ');
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('logo_stack.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_banner.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0013 は宮川興業・見守り伝書鳩の4面本番設定', function () {
  var densho = require('../services/densho/index.js');
  var news = require('../contents/news/index.js');
  var site = require('../sites/AC-0013.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0013');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '宮川興業株式会社');
  assert.strictEqual(site.siteName, '山本8号');
  assert.strictEqual(site.location, '広島県広島市安佐南区山本6丁目地内');
  assert.strictEqual(site.footSource, '出典：みまわり伝書鳩');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.latitude, 34.4366);
  assert.strictEqual(site.longitude, 132.4382);
  assert.ok(site.densho.apiUrl.indexOf('densho-bato.com') >= 0);
  assert.ok(site.densho.apiUrl.indexOf('pgn=miyagawa01') >= 0);
  assert.strictEqual(site.densho.dataIntervalSec, 600);
  assert.strictEqual(site.moe.gasUrl, '');
  assert.strictEqual(site.jma.amedasPoint, '');
  assert.strictEqual(site.jma.forecastArea, '340000');
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.disaster.on, true);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.uv.on, true);
  assert.strictEqual(site.contents.illuminance.on, true);
  assert.strictEqual(site.contents.cumtemp.on, true);
  assert.strictEqual(site.contents['rain-1h'].on, true);
  assert.strictEqual(site.contents['rain-24h'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.jma.warnCity, '3410500');
  assert.strictEqual(site.news.pageUrl, 'https://www.miyagawa-a2.co.jp/news/');
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.ok(site.logo.src.indexOf('AC-0013/logo_mark.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0013/logo_banner.png') >= 0);
  assert.ok(site.densho.snapshotUrl.indexOf('densho-latest.json') >= 0);
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_banner.png') >= 0);
  assert.strictEqual(foundation.toLegacyBrand(site).hideFootMark, false);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0013') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {}, moe: {}, jma: {} });
  assert.strictEqual(merged.densho.pointName, '山本8号');
  assert.strictEqual(merged.footSource, '出典：みまわり伝書鳩');
  assert.strictEqual(merged.site.locationLabel, '山本8号');
  assert.strictEqual(merged.site.label, '宮川興業株式会社');
  var fetches = foundation.neededFetches(site);
  assert.ok(fetches.indexOf('densho-sensor') >= 0);
  assert.strictEqual(fetches.indexOf('jma-amedas'), -1);
  assert.strictEqual(fetches.indexOf('moe-wbgt'), -1);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-nowc') >= 0);
  var miyagawaNews = news.parsePage('<li class="c-newslist__item"><dl><dt><span class="c-newslist__date"> 2026/9/01</span></dt><dd> 優良工事として表彰されました。 </dd></dl></li>', 2);
  assert.strictEqual(miyagawaNews[0].date, '2026年09月01日');
  assert.ok(miyagawaNews[0].title.indexOf('表彰') >= 0);
  var parsed = densho.parseLatest({
    term: [{
      name: '山本8号',
      data: [{
        date: '20260929142620',
        sea_level_pressure: 1011,
        sensu15xx: {
          temp: 22.3, humi: 78, rain: 0, rain_1h: 0.5, rain_24h: 21.5,
          uvi: 1, illumi: 16761, cumtemp: 4507.6,
          wind_dir: 90, wind_dir_str: '東', wind_speed: 0.2,
          max_wind_speed: 1.5, wbgt: 22, wbgt_str: '注意'
        }
      }]
    }]
  });
  assert.strictEqual(parsed.termName, '山本8号');
  assert.strictEqual(parsed.temp, 22.3);
  assert.strictEqual(parsed.windDirStr, '東');
  assert.strictEqual(parsed.obs.windDirection[0], 4);
  assert.strictEqual(parsed.obs.normalPressure[0], 1011);
  assert.strictEqual(parsed.wbgtSlots.length, 4);
  assert.strictEqual(parsed.wbgtSlots[0].wbgt, 22);
  var wrapped = densho.unwrapPayload({
    data: { content: JSON.stringify({ term: [{ name: '山本8号', data: [{ date: '20260929153620', sensu15xx: { temp: 22.4, humi: 80, rain: 0, wind_dir: 90, wind_dir_str: '東', wind_speed: 0.2, max_wind_speed: 1.2, wbgt: 22, wbgt_str: '注意' } }] }] }) }
  });
  assert.strictEqual(densho.parseLatest(wrapped).temp, 22.4);
  assert.ok(densho.readerUrl(site.densho.apiUrl).indexOf('https://r.jina.ai/https://densho-bato.com/') === 0);
  assert.strictEqual(parsed.extra.uvIndex, 1);
  assert.strictEqual(parsed.extra.illuminance, 16761);
  assert.strictEqual(parsed.extra.cumTemp, 4507.6);
  assert.strictEqual(parsed.extra.rain1h, 0.5);
  assert.strictEqual(parsed.extra.rain24h, 21.5);
  assert.strictEqual(parsed.wbgtSlots[0].levelIdx, 1);
  assert.strictEqual(parsed.wbgtSlots[3].hour, '現在');
  assert.strictEqual(parsed.observedAt.toISOString(), '2026-09-29T05:26:20.000Z');
  assert.strictEqual(densho.allowedApiUrl('https://densho-bato.com/member/get_json_data_latest?pgn=miyagawa01'), true);
  assert.strictEqual(densho.allowedApiUrl('https://example.com/latest'), false);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0014 はレンタルのニッケン近江八幡の5面デモ', function () {
  var site = require('../sites/AC-0014.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0014');
  assert.strictEqual(site.status, 'demo');
  assert.strictEqual(site.customer, '株式会社レンタルのニッケン');
  assert.strictEqual(site.label, 'レンタルのニッケン');
  assert.strictEqual(site.siteName, '近江八幡市');
  assert.strictEqual(site.location, '滋賀県近江八幡市');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.resolution, '640x128');
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.latitude, 35.1286);
  assert.strictEqual(site.longitude, 136.0978);
  assert.strictEqual(site.moe.point, '60131');
  assert.strictEqual(site.moe.pointName, '彦根');
  assert.strictEqual(site.moe.alertArea, '滋賀県');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '60');
  assert.strictEqual(site.jma.amedasPoint, '60131');
  assert.strictEqual(site.jma.forecastArea, '250000');
  assert.strictEqual(site.jma.forecastDetail, '250010');
  assert.strictEqual(site.jma.forecastLabel, '近江八幡市');
  assert.strictEqual(site.jma.warnArea, '250000');
  assert.strictEqual(site.jma.warnCity, '2520400');
  assert.strictEqual(site.jma.warnCityLabel, '近江八幡市');
  assert.strictEqual(site.presentation.observationTrailingLogo, false);
  assert.ok(!site.presentation.previewAlerts);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.observation.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.heat.on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.rental, '無償');
  assert.ok(site.logo.src.indexOf('AC-0014/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.panelFollow, 'bar');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0014/logo_banner.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "heat"]);
  assert.ok(index.demoSites.indexOf('AC-0014') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0014') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.faces, 5);
  assert.strictEqual(merged.profile, 'AC-640');
  assert.strictEqual(merged.site.locationLabel, '近江八幡市');
  assert.strictEqual(merged.site.label, 'レンタルのニッケン');
  assert.strictEqual(merged.site.rental, '無償');
  assert.strictEqual(merged.status, 'demo');
  assert.ok(foundation.toLegacyBrand(site).logoSrc.indexOf('logo_mark.png') >= 0);
  assert.strictEqual(foundation.toLegacyBrand(site).logoPanelFollow, 'bar');
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_banner.png') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0015 は井原工業・四国中央市川之江の4面本番設定', function () {
  var site = require('../sites/AC-0015.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0015');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '井原工業株式会社');
  assert.strictEqual(site.rental, '井原工業株式会社');
  assert.strictEqual(site.label, '井原工業');
  assert.strictEqual(site.siteName, '川之江');
  assert.strictEqual(site.location, '愛媛県四国中央市川之江');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 33.9817);
  assert.strictEqual(site.longitude, 133.5817);
  assert.strictEqual(site.elevation, 75);
  assert.strictEqual(site.moe.point, '73151');
  assert.strictEqual(site.moe.pointName, '四国中央');
  assert.strictEqual(site.moe.alertArea, '愛媛県');
  assert.strictEqual(site.moe.region, '09');
  assert.strictEqual(site.moe.prefecture, '73');
  assert.strictEqual(site.jma.amedasPoint, '73151');
  assert.strictEqual(site.jma.forecastArea, '380000');
  assert.strictEqual(site.jma.forecastDetail, '380020');
  assert.strictEqual(site.jma.forecastPoint, '73141');
  assert.strictEqual(site.jma.forecastLabel, '四国中央市');
  assert.strictEqual(site.jma.warnArea, '380000');
  assert.strictEqual(site.jma.warnCity, '3821300');
  assert.strictEqual(site.jma.warnCityLabel, '四国中央市');
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.disaster.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.observation.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.pageUrl.indexOf('api.cms.studiodesignapp.com/v2/search') >= 0, true);
  assert.strictEqual(site.news.maxItems, 2);
  assert.ok(site.news.urls[0].indexOf('AC-0015/news.json') >= 0);
  assert.strictEqual(site.presentation.observationTrailingLogo, false);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.logo.src, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0015/logo_banner.png') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  var news = require('../contents/news/index.js');
  var ihara = news.parsePage(JSON.stringify([{
    document: {
      fields: {
        _meta: { mapValue: { fields: { publishedAt: { timestampValue: '2026-09-11T01:04:42+00:00' } } } },
        default: { mapValue: { fields: { title: { stringValue: '施工実績を更新しました。' } } } }
      }
    }
  }, {
    document: {
      fields: {
        _meta: { mapValue: { fields: { publishedAt: { timestampValue: '2026-07-13T23:25:02+00:00' } } } },
        default: { mapValue: { fields: { title: { stringValue: '独立行政法人水資源機構より「優良工事表彰」を受賞しました' } } } }
      }
    }
  }, {
    document: {
      fields: {
        _meta: { mapValue: { fields: { publishedAt: { timestampValue: '2025-12-08T06:45:25+00:00' } } } },
        default: { mapValue: { fields: { title: { stringValue: '愛媛労働局よりユースエール認定取得のお知らせ' } } } }
      }
    }
  }]), 2);
  assert.strictEqual(ihara.length, 2);
  assert.strictEqual(ihara[0].date, '2026年09月11日');
  assert.strictEqual(ihara[0].title, '施工実績を更新しました。');
  assert.strictEqual(ihara[1].date, '2026年07月14日');
  assert.strictEqual(ihara[1].title, '独立行政法人水資源機構より「優良工事表彰」を受賞しました');
  assert.ok(index.productionSites.indexOf('AC-0015') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0015') < 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '川之江');
  assert.strictEqual(merged.site.label, '井原工業');
  assert.strictEqual(merged.jma.forecastPoint, '73141');
  assert.strictEqual(merged.jma.warnCity, '3821300');
  assert.strictEqual(foundation.toLegacyBrand(site).logoSrc, '');
  assert.ok(foundation.toLegacyBrand(site).footBannerSrc.indexOf('logo_banner.png') >= 0);
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0016 はIHI瀧上・神戸市東灘区の4面本番設定', function () {
  var site = require('../sites/AC-0016.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0016');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, 'IHI瀧上特定建設工事共同企業体');
  assert.strictEqual(site.rental, 'IHI瀧上特定建設工事共同企業体');
  assert.strictEqual(site.label, 'IHI瀧上特定建設工事共同企業体');
  assert.strictEqual(site.siteName, '東灘区');
  assert.strictEqual(site.location, '兵庫県神戸市東灘区');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.7205);
  assert.strictEqual(site.longitude, 135.2655);
  assert.strictEqual(site.moe.point, '63518');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '神戸');
  assert.strictEqual(site.moe.alertArea, '兵庫県');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '63');
  assert.strictEqual(site.jma.amedasPoint, '63518');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '280000');
  assert.strictEqual(site.jma.forecastLabel, '東灘区');
  assert.strictEqual(site.jma.warnArea, '280000');
  assert.strictEqual(site.jma.warnCity, '2810100');
  assert.strictEqual(site.jma.warnCityLabel, '神戸市東灘区');
  assert.ok(site.logo.src.indexOf('AC-0016/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.bannerSrc, '');
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, true);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.news.maxItems, 3);
  assert.strictEqual(site.news.itemLogo, true);
  assert.strictEqual(site.news.pageUrl, 'https://www.toda.co.jp/news/');
  assert.ok(site.news.urls[0].indexOf('AC-0019/news.json') >= 0);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "heat"]);
  assert.ok(index.productionSites.indexOf('AC-0016') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0016') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('AC-0016/logo_mark.png') >= 0);
  assert.strictEqual(brand.footBannerSrc, '');
  assert.ok(brand.footLogoSrc.indexOf('AC-0016/logo_mark.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '東灘区');
  assert.strictEqual(merged.site.label, 'IHI瀧上特定建設工事共同企業体');
  assert.strictEqual(merged.site.customer, 'IHI瀧上特定建設工事共同企業体');
  assert.strictEqual(merged.moe.point, '63518');
  assert.strictEqual(merged.jma.warnCity, '2810100');
  assert.strictEqual(merged.geo.lat, 34.7205);
  assert.strictEqual(merged.geo.lon, 135.2655);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0017 は株式会社ヒカリ・塩飽町の4面本番設定', function () {
  var site = require('../sites/AC-0017.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0017');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社ヒカリ');
  assert.strictEqual(site.rental, '株式会社ヒカリ');
  assert.strictEqual(site.label, '株式会社ヒカリ');
  assert.strictEqual(site.siteName, '塩飽町');
  assert.strictEqual(site.location, '〒763-0024 香川県丸亀市塩飽町48-1');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.28997);
  assert.strictEqual(site.longitude, 133.79423);
  assert.strictEqual(site.moe.point, '72111');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '多度津');
  assert.strictEqual(site.moe.alertArea, '香川県');
  assert.strictEqual(site.moe.region, '09');
  assert.strictEqual(site.moe.prefecture, '72');
  assert.strictEqual(site.jma.amedasPoint, '72111');
  assert.strictEqual(site.jma.amedasSupplementPoint, '72086');
  assert.strictEqual(site.jma.forecastArea, '370000');
  assert.strictEqual(site.jma.forecastLabel, '塩飽町');
  assert.strictEqual(site.jma.warnArea, '370000');
  assert.strictEqual(site.jma.warnCity, '3720200');
  assert.strictEqual(site.jma.warnCityLabel, '丸亀市');
  assert.strictEqual(site.logo.src, '');
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0017/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, false);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0017') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0017') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.strictEqual(brand.logoSrc, '');
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '塩飽町');
  assert.strictEqual(merged.site.label, '株式会社ヒカリ');
  assert.strictEqual(merged.site.customer, '株式会社ヒカリ');
  assert.strictEqual(merged.moe.point, '72111');
  assert.strictEqual(merged.jma.amedasSupplementPoint, '72086');
  assert.strictEqual(merged.jma.warnCity, '3720200');
  assert.strictEqual(merged.geo.lat, 34.28997);
  assert.strictEqual(merged.geo.lon, 133.79423);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0018 は五洋建設・品川区平塚の4面本番設定', function () {
  var site = require('../sites/AC-0018.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0018');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '五洋建設');
  assert.strictEqual(site.rental, 'カナモト');
  assert.strictEqual(site.label, '五洋建設');
  assert.strictEqual(site.siteName, '品川区');
  assert.strictEqual(site.location, '〒142-0051 東京都品川区平塚３-９-１');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 35.6148);
  assert.strictEqual(site.longitude, 139.7113);
  assert.strictEqual(site.moe.point, '44132');
  assert.strictEqual(site.moe.fallbackPoint, '44136');
  assert.strictEqual(site.moe.pointName, '東京');
  assert.strictEqual(site.moe.alertArea, '東京都');
  assert.strictEqual(site.moe.region, '04');
  assert.strictEqual(site.moe.prefecture, '13');
  assert.strictEqual(site.jma.amedasPoint, '44132');
  assert.strictEqual(site.jma.amedasSupplementPoint, '44136');
  assert.strictEqual(site.jma.forecastArea, '130000');
  assert.strictEqual(site.jma.forecastDetail, '130010');
  assert.strictEqual(site.jma.forecastPoint, '44132');
  assert.strictEqual(site.jma.forecastLabel, '品川区');
  assert.strictEqual(site.jma.warnArea, '130000');
  assert.strictEqual(site.jma.warnCity, '1310900');
  assert.strictEqual(site.jma.warnCityLabel, '品川区');
  assert.ok(site.logo.src.indexOf('AC-0018/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0018/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.clockFoot, '五洋・松本建設共同企業体／第二戸越幹線整備工事（ひらさん広場）');
  assert.strictEqual(site.greeting.enabled, false);
  assert.strictEqual(site.contents.greeting.on, false);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0018') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0018') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.clockFoot, '五洋・松本建設共同企業体／第二戸越幹線整備工事（ひらさん広場）');
  assert.strictEqual(merged.site.locationLabel, '品川区');
  assert.strictEqual(merged.site.label, '五洋建設');
  assert.strictEqual(merged.site.customer, '五洋建設');
  assert.strictEqual(merged.site.rental, 'カナモト');
  assert.strictEqual(merged.moe.point, '44132');
  assert.strictEqual(merged.moe.fallbackPoint, '44136');
  assert.strictEqual(merged.jma.amedasSupplementPoint, '44136');
  assert.strictEqual(merged.jma.warnCity, '1310900');
  assert.strictEqual(merged.geo.lat, 35.6148);
  assert.strictEqual(merged.geo.lon, 139.7113);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0019 は戸田建設・東近江市E3棟の4面本番設定', function () {
  var site = require('../sites/AC-0019.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0019');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '戸田建設');
  assert.strictEqual(site.rental, 'レンタルのニッケン');
  assert.strictEqual(site.label, '戸田建設　E3棟建設工事作業所');
  assert.strictEqual(site.siteName, '東近江市');
  assert.strictEqual(site.location, '滋賀県東近江市東沖野丁目４－１');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.latitude, 35.1126);
  assert.strictEqual(site.longitude, 136.2078);
  assert.strictEqual(site.moe.point, '60131');
  assert.strictEqual(site.moe.pointName, '彦根');
  assert.strictEqual(site.moe.alertArea, '滋賀県');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '60');
  assert.strictEqual(site.jma.amedasPoint, '60131');
  assert.strictEqual(site.jma.forecastArea, '250000');
  assert.strictEqual(site.jma.forecastDetail, '250010');
  assert.strictEqual(site.jma.forecastLabel, '東近江市');
  assert.strictEqual(site.jma.warnArea, '250000');
  assert.strictEqual(site.jma.warnCity, '2521300');
  assert.strictEqual(site.jma.warnCityLabel, '東近江市');
  assert.strictEqual(site.footSource, 'データ提供：気象庁、環境省');
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents['logo-scroll'].on, true);
  assert.strictEqual(site.contents.brand.on, true);
  assert.strictEqual(site.news.maxItems, 3);
  assert.strictEqual(site.news.itemLogo, true);
  assert.strictEqual(site.news.pageUrl, 'https://www.toda.co.jp/news/');
  assert.strictEqual(site.logoScroll.laps, 2);
  assert.strictEqual(site.logoScroll.images.length, 2);
  assert.strictEqual(site.logoScroll.images[0].panelWidth, 441);
  assert.strictEqual(site.logoScroll.images[1].panelWidth, 577);
  assert.strictEqual(site.brandScroll.images.length, 4);
  assert.ok(site.logo.src.indexOf('AC-0019/toda_logo_stack.png') >= 0);
  assert.strictEqual(site.logo.bannerSrc, '');
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "logo-scroll", "brand", "wbgt", "logo-scroll", "wbgt-i18n", "logo-scroll", "forecast", "logo-scroll", "brand"]);
  assert.ok(index.productionSites.indexOf('AC-0019') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0019') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('toda_logo_stack.png') >= 0);
  assert.strictEqual(brand.footBannerSrc, '');
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '東近江市');
  assert.strictEqual(merged.site.label, '戸田建設　E3棟建設工事作業所');
  assert.strictEqual(merged.site.customer, '戸田建設');
  assert.strictEqual(merged.site.rental, 'レンタルのニッケン');
  assert.strictEqual(merged.moe.point, '60131');
  assert.strictEqual(merged.jma.warnCity, '2521300');
  assert.strictEqual(merged.jma.forecastDetail, '250010');
  assert.strictEqual(merged.geo.lat, 35.1126);
  assert.strictEqual(merged.geo.lon, 136.2078);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  assert.strictEqual(merged.brandScroll.images[0].panelWidth, 128);
  assert.ok(foundation.isContentOn(site, 'brand'));
  assert.strictEqual(foundation.isContentOn(site, 'heat'), false);
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
  var news = require('../contents/news/index.js');
  var parsed = news.parsePage([
    '<article class="cmn-news__article"><a href="https://www.toda.co.jp/news/2026/a.html">',
    '<span class="cmn-news__date">2026/09/29</span>',
    '<h3 class="cmn-news__title">AIカメラを用いたシールド掘削土砂の土質自動判別技術を実証</h3></a></article>',
    '<article class="cmn-news__article"><a href="https://www.toda.co.jp/news/x.pdf">',
    '<span class="cmn-news__date">2026/09/17</span>',
    '<h3 class="cmn-news__title">PDFは除外</h3></a></article>',
    '<article class="cmn-news__article"><a href="https://www.toda.co.jp/news/2026/b.html">',
    '<span class="cmn-news__date">2026/\n09/25</span>',
    '<h3 class="cmn-news__title">サイレントドロップ<sup>&reg;</sup>を利用</h3></a></article>'
  ].join(''), 3);
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].date, '2026年09月29日');
  assert.strictEqual(parsed[0].title, 'AIカメラを用いたシールド掘削土砂の土質自動判別技術を実証');
  assert.strictEqual(parsed[1].date, '2026年09月25日');
  assert.strictEqual(parsed[1].title, 'サイレントドロップを利用');
  var built = news.buildTrackHtml(parsed, { logoSrc: './logo.png', badge: '新着情報', itemLogo: true });
  assert.ok(built.html.indexOf('news-item') >= 0);
  assert.ok(built.html.split('news-badge-logo').length > 3);
});

test('AC-0020 は森下組・奈良市の4面本番設定', function () {
  var site = require('../sites/AC-0020.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0020');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社森下組');
  assert.strictEqual(site.rental, '無償');
  assert.strictEqual(site.label, '森下組');
  assert.strictEqual(site.siteName, '奈良市');
  assert.strictEqual(site.location, '奈良県奈良市');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.6851);
  assert.strictEqual(site.longitude, 135.8048);
  assert.strictEqual(site.footSource, 'データ提供：気象庁、環境省');
  assert.strictEqual(site.moe.point, '64036');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '奈良');
  assert.strictEqual(site.moe.alertArea, '奈良県');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '64');
  assert.strictEqual(site.jma.amedasPoint, '64036');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '290000');
  assert.strictEqual(site.jma.forecastDetail, '290010');
  assert.strictEqual(site.jma.forecastPoint, '64036');
  assert.strictEqual(site.jma.forecastLabel, '奈良市');
  assert.strictEqual(site.jma.warnArea, '290000');
  assert.strictEqual(site.jma.warnCity, '2920101');
  assert.strictEqual(site.jma.warnCityLabel, '奈良市西部');
  assert.ok(site.logo.src.indexOf('AC-0020/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0020/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0020') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0020') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '奈良市');
  assert.strictEqual(merged.site.label, '森下組');
  assert.strictEqual(merged.site.customer, '株式会社森下組');
  assert.strictEqual(merged.site.rental, '無償');
  assert.strictEqual(merged.moe.point, '64036');
  assert.strictEqual(merged.moe.fallbackPoint, '');
  assert.strictEqual(merged.jma.warnCity, '2920101');
  assert.strictEqual(merged.jma.forecastDetail, '290010');
  assert.strictEqual(merged.geo.lat, 34.6851);
  assert.strictEqual(merged.geo.lon, 135.8048);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0021 は大鉄工業・奈良高架作業所の5面本番設定', function () {
  var site = require('../sites/AC-0021.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0021');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '大鉄工業株式会社');
  assert.strictEqual(site.rental, '大鉄工業');
  assert.strictEqual(site.label, '大鉄工業');
  assert.strictEqual(site.siteName, '奈良市');
  assert.strictEqual(site.location, '奈良県奈良市 奈良高架作業所');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.resolution, '640x128');
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.6697);
  assert.strictEqual(site.longitude, 135.8069);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.moe.point, '64036');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '奈良市');
  assert.strictEqual(site.moe.alertArea, '奈良県');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '64');
  assert.strictEqual(site.jma.amedasPoint, '64036');
  assert.strictEqual(site.jma.forecastArea, '290000');
  assert.strictEqual(site.jma.forecastDetail, '290010');
  assert.strictEqual(site.jma.forecastPoint, '64036');
  assert.strictEqual(site.jma.forecastLabel, '奈良市');
  assert.strictEqual(site.logo.panelFollow, 'bar');
  assert.ok(site.logo.src.indexOf('AC-0021/logo_mark.png') >= 0);
  assert.ok(site.greeting.footLogo.indexOf('logo_wordmark.png') >= 0);
  assert.strictEqual(site.greeting.footSlot, 128);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0021/logo_wordmark.png') >= 0);
  assert.strictEqual(site.greeting.mode, 'promo');
  assert.strictEqual(site.greeting.lines.length, 3);
  assert.strictEqual(site.greeting.lines[0], '熱中症のリスク要因　温度28℃以上、湿度75%以上、WBGT値28℃以上は厳重警戒！');
  assert.strictEqual(site.greeting.lines[1], '体重1kgあたり10ml/時の水分補給を心掛け、熱中症予防！');
  assert.strictEqual(site.greeting.lines[2], '休憩するのも仕事のうち、水分・塩分補給・休息行い、みんなで防ごう熱中症！');
  assert.strictEqual(site.greeting.i18n.length, 3);
  assert.ok(site.greeting.i18n[0].en.indexOf('Heat stroke risk factors') === 0);
  assert.ok(site.greeting.i18n[0].vn.indexOf('Yếu tố nguy cơ say nắng') === 0);
  assert.ok(site.greeting.i18n[0].tl.indexOf('Mga salik sa panganib') === 0);
  assert.ok(site.greeting.i18n[1].en.indexOf('10ml of water') >= 0);
  assert.ok(site.greeting.i18n[2].vn.indexOf('Nghỉ ngơi cũng là') === 0);
  assert.strictEqual(site.clockFoot, '大鉄工業株式会社　土木支店　奈良高架作業所');
  assert.deepStrictEqual(site.presentation.observationOrder, ['weather', 'temp', 'rain', 'wdir', 'wind', 'humi', 'pres', 'tmaxmin', 'gust']);
  assert.strictEqual(site.presentation.forecastPlaceFoot, false);
  assert.strictEqual(site.presentation.wbgtLaps, 1);
  assert.ok(!site.presentation.rainRadarAlways);
  assert.strictEqual(site.contents.boards.on, true);
  assert.strictEqual(site.boards.phases[0].id, 'fall-signs');
  assert.deepStrictEqual(site.presentation.i18nLangs, ['jp', 'en', 'vn', 'tl']);
  assert.strictEqual(site.presentation.wording, 'daitetsu');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.skipWbgtOffSeason, true);
  assert.strictEqual(site.presentation.skipHeatWhenWbgtDown, true);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-radar'].on, true);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, true);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "wbgt", "observation", "rain-radar", "forecast", "wbgt", "greeting", "wbgt-i18n", "wbgt", "greeting", "heat", "boards"]);
  assert.ok(site.memo.indexOf('1周につき1本') >= 0);
  var page = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  var passStart = page.indexOf('function finishPromoPass_()');
  var passEnd = page.indexOf('function promoLogoWidth_');
  assert.ok(passStart >= 0 && passEnd > passStart);
  var passFn = page.slice(passStart, passEnd);
  assert.ok(passFn.indexOf('playPromoJapanese_') < 0);
  assert.ok(index.productionSites.indexOf('AC-0021') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0021') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.strictEqual(brand.logoPanelFollow, 'bar');
  assert.ok(brand.footBannerSrc.indexOf('logo_wordmark.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '奈良市');
  assert.strictEqual(merged.site.customer, '大鉄工業株式会社');
  assert.strictEqual(merged.moe.point, '64036');
  assert.strictEqual(merged.moe.alertArea, '奈良県');
  assert.strictEqual(merged.jma.forecastArea, '290000');
  assert.strictEqual(merged.geo.lat, 34.6697);
  assert.strictEqual(merged.geo.lon, 135.8069);
  assert.strictEqual(merged.faces, 5);
  assert.strictEqual(merged.profile, 'AC-640');
  assert.strictEqual(merged.greeting.mode, 'promo');
  assert.strictEqual(merged.clockFoot, '大鉄工業株式会社　土木支店　奈良高架作業所');
  assert.strictEqual(merged.presentation.forecastPlaceFoot, false);
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('jma-nowc') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
  assert.strictEqual(foundation.isContentOn(site, 'heat'), true);
  assert.strictEqual(foundation.isContentOn(site, 'greeting'), true);
  assert.strictEqual(foundation.isContentOn(site, 'warning'), false);
});

test('AC-0022 は松鶴建設・墨田区の4面本番設定', function () {
  var site = require('../sites/AC-0022.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0022');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '松鶴建設株式会社');
  assert.strictEqual(site.rental, '松鶴建設株式会社');
  assert.strictEqual(site.label, '松鶴建設');
  assert.strictEqual(site.siteName, '墨田区');
  assert.strictEqual(site.location, '〒131-0031 東京都墨田区墨田4丁目12-8');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 35.7325);
  assert.strictEqual(site.longitude, 139.8218);
  assert.strictEqual(site.moe.point, '44132');
  assert.strictEqual(site.moe.fallbackPoint, '44136');
  assert.strictEqual(site.moe.pointName, '東京');
  assert.strictEqual(site.moe.alertArea, '東京都');
  assert.strictEqual(site.moe.region, '04');
  assert.strictEqual(site.moe.prefecture, '13');
  assert.strictEqual(site.jma.amedasPoint, '44132');
  assert.strictEqual(site.jma.amedasSupplementPoint, '44136');
  assert.strictEqual(site.jma.forecastArea, '130000');
  assert.strictEqual(site.jma.forecastDetail, '130010');
  assert.strictEqual(site.jma.forecastPoint, '44132');
  assert.strictEqual(site.jma.forecastLabel, '墨田区');
  assert.strictEqual(site.jma.warnArea, '130000');
  assert.strictEqual(site.jma.warnCity, '1310700');
  assert.strictEqual(site.jma.warnCityLabel, '墨田区');
  assert.strictEqual(site.logo.src, '');
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0022/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, false);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0022') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0022') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.strictEqual(brand.logoSrc, '');
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '墨田区');
  assert.strictEqual(merged.site.label, '松鶴建設');
  assert.strictEqual(merged.site.customer, '松鶴建設株式会社');
  assert.strictEqual(merged.moe.point, '44132');
  assert.strictEqual(merged.moe.fallbackPoint, '44136');
  assert.strictEqual(merged.jma.amedasSupplementPoint, '44136');
  assert.strictEqual(merged.jma.warnCity, '1310700');
  assert.strictEqual(merged.geo.lat, 35.7325);
  assert.strictEqual(merged.geo.lon, 139.8218);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0023 は落合組・菊川市大石の4面本番設定', function () {
  var site = require('../sites/AC-0023.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0023');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社落合組');
  assert.strictEqual(site.rental, '');
  assert.strictEqual(site.label, '落合組');
  assert.strictEqual(site.projectName, '令和7年度　菊川大石上地区河道整備工事');
  assert.strictEqual(site.siteName, '菊川市');
  assert.strictEqual(site.location, '〒437-1524 静岡県菊川市大石（西嶺田）');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.691222);
  assert.strictEqual(site.longitude, 138.073278);
  assert.strictEqual(site.clockFoot, '令和7年度　菊川大石上地区河道整備工事');
  assert.strictEqual(site.moe.point, '50476');
  assert.strictEqual(site.moe.fallbackPoint, '50551');
  assert.strictEqual(site.moe.pointName, '菊川牧之原');
  assert.strictEqual(site.moe.alertArea, '静岡県');
  assert.strictEqual(site.moe.region, '05');
  assert.strictEqual(site.moe.prefecture, '50');
  assert.strictEqual(site.jma.amedasPoint, '50476');
  assert.strictEqual(site.jma.amedasSupplementPoint, '50551');
  assert.strictEqual(site.jma.forecastArea, '220000');
  assert.strictEqual(site.jma.forecastDetail, '220040');
  assert.strictEqual(site.jma.forecastPoint, '50551');
  assert.strictEqual(site.jma.forecastLabel, '菊川市');
  assert.strictEqual(site.jma.warnArea, '220000');
  assert.strictEqual(site.jma.warnCity, '2222400');
  assert.strictEqual(site.jma.warnCityLabel, '菊川市');
  assert.ok(site.logo.src.indexOf('AC-0023/logo_mark.png') >= 0);
  assert.ok(site.logo.endSrc.indexOf('AC-0023/logo_end.png') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0023/logo_foot.png') >= 0);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0023') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0023') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.contentLogoSrc.indexOf('logo_end.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.clockFoot, '令和7年度　菊川大石上地区河道整備工事');
  assert.strictEqual(merged.site.locationLabel, '菊川市');
  assert.strictEqual(merged.site.customer, '株式会社落合組');
  assert.strictEqual(merged.moe.point, '50476');
  assert.strictEqual(merged.moe.fallbackPoint, '50551');
  assert.strictEqual(merged.jma.forecastDetail, '220040');
  assert.strictEqual(merged.jma.warnCity, '2222400');
  assert.strictEqual(merged.geo.lat, 34.691222);
  assert.strictEqual(merged.geo.lon, 138.073278);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0024 は川崎重工・千葉中部作業所の騒音振動4面', function () {
  var site = require('../sites/AC-0024.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0024');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '川崎重工業株式会社');
  assert.strictEqual(site.label, '川崎重工');
  assert.strictEqual(site.siteName, '中部作業所');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.moe.point, '45212');
  assert.strictEqual(site.moe.alertArea, '千葉県');
  assert.strictEqual(site.moe.prefecture, '12');
  assert.strictEqual(site.jma.amedasPoint, '45212');
  assert.strictEqual(site.jma.forecastArea, '120000');
  assert.strictEqual(site.jma.forecastDetail, '120010');
  assert.strictEqual(site.jma.forecastPoint, '45212');
  assert.strictEqual(site.edamSsc.idNum, 2526);
  assert.strictEqual(site.edamSsc.publicId, '18237');
  assert.ok(site.edamSsc.gasUrl.indexOf('script.google.com') >= 0);
  assert.ok(site.logo.bannerSrc.indexOf('AC-0024/logo_foot.png') >= 0);
  assert.strictEqual(site.edamSsc.laps, 2);
  assert.strictEqual(site.presentation.sscLaps, 2);
  assert.strictEqual(site.presentation.sscFoot, 'off');
  assert.ok(site.presentation.sscIcons.noise.indexOf('AC-0024/ssc-noise.png') >= 0);
  assert.ok(site.presentation.sscIcons.vibration.indexOf('AC-0024/ssc-vib.png') >= 0);
  assert.strictEqual(site.presentation.ambient, 'brand');
  assert.strictEqual(site.presentation.brandAlways, true);
  assert.strictEqual(site.presentation.brand.body, '#218CFF');
  assert.strictEqual(site.presentation.brand.top, '#5FACFF');
  assert.strictEqual(site.contents.ssc.on, true);
  assert.strictEqual(site.contents.heat.on, true);
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-radar'].on, true);
  assert.strictEqual(site.contents.lightning.on, true);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.typhoonLaps, 2);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "observation", "rain-radar", "lightning", "ssc", "wbgt", "wbgt-i18n", "forecast", "heat"]);
  assert.ok(index.productionSites.indexOf('AC-0024') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '中部作業所');
  assert.strictEqual(merged.site.label, '川崎重工');
  assert.strictEqual(merged.edamSsc.siteName, '中部作業所');
  assert.strictEqual(merged.edamSsc.idNum, 2526);
  assert.strictEqual(merged.moe.point, '45212');
  assert.strictEqual(foundation.isContentOn(site, 'ssc'), true);
  assert.strictEqual(foundation.isContentOn(site, 'heat'), true);
  assert.strictEqual(foundation.isContentOn(site, 'warning'), true);
  assert.strictEqual(foundation.isContentOn(require('../sites/AC-0001.json'), 'ssc'), false);
});

test('AC-0025 は宇佐美工業・名古屋市堀川浚渫の4面本番設定', function () {
  var site = require('../sites/AC-0025.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0025');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '宇佐美工業株式会社');
  assert.strictEqual(site.rental, '');
  assert.strictEqual(site.label, '宇佐美工業');
  assert.strictEqual(site.projectName, '広域河川堀川浚渫工事');
  assert.strictEqual(site.siteName, '名古屋市');
  assert.strictEqual(site.location, '愛知県名古屋市');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 35.1669);
  assert.strictEqual(site.longitude, 136.9653);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.clockFoot, '広域河川堀川浚渫工事');
  assert.strictEqual(site.moe.point, '51106');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '名古屋');
  assert.strictEqual(site.moe.alertArea, '愛知県');
  assert.strictEqual(site.moe.region, '05');
  assert.strictEqual(site.moe.prefecture, '51');
  assert.strictEqual(site.jma.amedasPoint, '51106');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '230000');
  assert.strictEqual(site.jma.forecastDetail, '230010');
  assert.strictEqual(site.jma.forecastPoint, '51106');
  assert.strictEqual(site.jma.forecastLabel, '名古屋市');
  assert.strictEqual(site.jma.warnArea, '230000');
  assert.strictEqual(site.jma.warnCity, '2310000');
  assert.strictEqual(site.jma.warnCityLabel, '名古屋市');
  assert.ok(site.logo.src.indexOf('AC-0025/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0025/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0025') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0025') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.clockFoot, '広域河川堀川浚渫工事');
  assert.strictEqual(merged.site.locationLabel, '名古屋市');
  assert.strictEqual(merged.site.label, '宇佐美工業');
  assert.strictEqual(merged.site.customer, '宇佐美工業株式会社');
  assert.strictEqual(merged.moe.point, '51106');
  assert.strictEqual(merged.moe.fallbackPoint, '');
  assert.strictEqual(merged.jma.warnCity, '2310000');
  assert.strictEqual(merged.jma.forecastDetail, '230010');
  assert.strictEqual(merged.geo.lat, 35.1669);
  assert.strictEqual(merged.geo.lon, 136.9653);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0026 は日立プラントサービス・東広島市八本松の5面本番設定', function () {
  var site = require('../sites/AC-0026.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0026');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社日立プラントサービス');
  assert.strictEqual(site.rental, 'レンタルのニッケン');
  assert.strictEqual(site.label, '日立プラントサービス');
  assert.strictEqual(site.projectName, '東広島 WBGTサイネージ');
  assert.strictEqual(site.siteName, '東広島市');
  assert.strictEqual(site.location, '広島県東広島市八本松町吉川2518');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.resolution, '640x128');
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 34.392071);
  assert.strictEqual(site.longitude, 132.66655);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.moe.point, '67376');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '東広島');
  assert.strictEqual(site.moe.alertArea, '広島県');
  assert.strictEqual(site.moe.region, '08');
  assert.strictEqual(site.moe.prefecture, '67');
  assert.strictEqual(site.jma.amedasPoint, '67376');
  assert.strictEqual(site.jma.amedasSupplementPoint, '67437');
  assert.strictEqual(site.jma.forecastArea, '340000');
  assert.strictEqual(site.jma.forecastDetail, '340010');
  assert.strictEqual(site.jma.forecastPoint, '67437');
  assert.strictEqual(site.jma.forecastLabel, '東広島市');
  assert.strictEqual(site.jma.warnArea, '340000');
  assert.strictEqual(site.jma.warnCity, '3421200');
  assert.strictEqual(site.jma.warnCityLabel, '東広島市');
  assert.ok(site.logo.src.indexOf('AC-0026/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0026/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.wbgtLaps, 1);
  assert.strictEqual(site.presentation.forecastLaps, 1);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.typhoonLaps, 2);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.deepStrictEqual(site.presentation.i18nLangs, ['jp', 'en', 'vn']);
  assert.strictEqual(site.contents.boards.on, true);
  assert.strictEqual(site.boards.phases[0].id, 'fall-signs');
  assert.strictEqual(site.boards.laps, 1);
  assert.strictEqual(site.boards.phases[0].laps, 1);
  assert.strictEqual(site.boards.phases[0].images.length, 4);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast", "boards"]);
  assert.ok(index.productionSites.indexOf('AC-0026') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0026') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '東広島市');
  assert.strictEqual(merged.site.label, '日立プラントサービス');
  assert.strictEqual(merged.site.customer, '株式会社日立プラントサービス');
  assert.strictEqual(merged.moe.point, '67376');
  assert.strictEqual(merged.moe.fallbackPoint, '');
  assert.strictEqual(merged.jma.warnCity, '3421200');
  assert.strictEqual(merged.jma.forecastDetail, '340010');
  assert.strictEqual(merged.jma.forecastPoint, '67437');
  assert.strictEqual(merged.geo.lat, 34.392071);
  assert.strictEqual(merged.geo.lon, 132.66655);
  assert.strictEqual(merged.faces, 5);
  assert.strictEqual(merged.profile, 'AC-640');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0027 はカナモト仙台営業所の5面無償本番設定', function () {
  var site = require('../sites/AC-0027.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0027');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '株式会社カナモト');
  assert.strictEqual(site.rental, '無償');
  assert.strictEqual(site.label, 'カナモト');
  assert.strictEqual(site.projectName, 'カナモト 仙台営業所');
  assert.strictEqual(site.siteName, '仙台営業所');
  assert.strictEqual(site.location, '〒983-0007 宮城県仙台市宮城野区仙台港北1丁目2番地の5');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.resolution, '640x128');
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 38.280594);
  assert.strictEqual(site.longitude, 140.99571);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.moe.point, '34392');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '仙台');
  assert.strictEqual(site.moe.alertArea, '宮城県');
  assert.strictEqual(site.moe.region, '02');
  assert.strictEqual(site.moe.prefecture, '34');
  assert.strictEqual(site.jma.amedasPoint, '34392');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '040000');
  assert.strictEqual(site.jma.forecastDetail, '040010');
  assert.strictEqual(site.jma.forecastPoint, '34392');
  assert.strictEqual(site.jma.forecastLabel, '仙台市');
  assert.strictEqual(site.jma.warnArea, '040000');
  assert.strictEqual(site.jma.warnCity, '0410001');
  assert.strictEqual(site.jma.warnCityLabel, '仙台市東部');
  assert.ok(site.logo.src.indexOf('AC-0027/logo_mark.png') >= 0);
  assert.ok(site.logo.endSrc.indexOf('AC-0027/logo_end.png') >= 0);
  assert.strictEqual(site.logo.footSrc, '');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0027/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.strictEqual(site.presentation.resume, false);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0027') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0027') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.contentLogoSrc.indexOf('logo_end.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '仙台営業所');
  assert.strictEqual(merged.site.label, 'カナモト');
  assert.strictEqual(merged.site.customer, '株式会社カナモト');
  assert.strictEqual(merged.site.rental, '無償');
  assert.strictEqual(merged.status, 'active');
  assert.strictEqual(merged.moe.point, '34392');
  assert.strictEqual(merged.jma.warnCity, '0410001');
  assert.strictEqual(merged.jma.forecastDetail, '040010');
  assert.strictEqual(merged.jma.forecastPoint, '34392');
  assert.strictEqual(merged.geo.lat, 38.280594);
  assert.strictEqual(merged.geo.lon, 140.99571);
  assert.strictEqual(merged.faces, 5);
  assert.strictEqual(merged.profile, 'AC-640');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0028 はJGC・千代田町の5面本番設定', function () {
  var site = require('../sites/AC-0028.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0028');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '日揮株式会社');
  assert.strictEqual(site.rental, '');
  assert.strictEqual(site.label, 'JGC');
  assert.strictEqual(site.projectName, 'JGC WBGTサイネージ');
  assert.strictEqual(site.siteName, '千代田町');
  assert.strictEqual(site.location, '〒370-0503 群馬県邑楽郡千代田町赤岩くらかけ2716-1');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.resolution, '640x128');
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 36.214874);
  assert.strictEqual(site.longitude, 139.443558);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.moe.point, '42366');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '館林');
  assert.strictEqual(site.moe.alertArea, '群馬県');
  assert.strictEqual(site.moe.region, '03');
  assert.strictEqual(site.moe.prefecture, '42');
  assert.strictEqual(site.jma.amedasPoint, '42366');
  assert.strictEqual(site.jma.amedasSupplementPoint, '43056');
  assert.strictEqual(site.jma.forecastArea, '100000');
  assert.strictEqual(site.jma.forecastDetail, '100010');
  assert.strictEqual(site.jma.forecastPoint, '42251');
  assert.strictEqual(site.jma.forecastLabel, '千代田町');
  assert.strictEqual(site.jma.warnArea, '100000');
  assert.strictEqual(site.jma.warnCity, '1052300');
  assert.strictEqual(site.jma.warnCityLabel, '千代田町');
  assert.ok(site.logo.src.indexOf('AC-0028/logo_mark.png') >= 0);
  assert.ok(site.logo.endSrc.indexOf('AC-0028/logo_end.png') >= 0);
  assert.strictEqual(site.logo.panelBg, '#e30518');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0028/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, false);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["typhoon", "clock", "observation", "rain-radar", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0028') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0028') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.contentLogoSrc.indexOf('logo_end.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  assert.strictEqual(brand.logoPanelBg, '#e30518');
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '千代田町');
  assert.strictEqual(merged.site.label, 'JGC');
  assert.strictEqual(merged.site.customer, '日揮株式会社');
  assert.strictEqual(merged.status, 'active');
  assert.strictEqual(merged.moe.point, '42366');
  assert.strictEqual(merged.jma.warnCity, '1052300');
  assert.strictEqual(merged.jma.forecastDetail, '100010');
  assert.strictEqual(merged.jma.forecastPoint, '42251');
  assert.strictEqual(merged.jma.amedasSupplementPoint, '43056');
  assert.strictEqual(merged.geo.lat, 36.214874);
  assert.strictEqual(merged.geo.lon, 139.443558);
  assert.strictEqual(merged.faces, 5);
  assert.strictEqual(merged.profile, 'AC-640');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0029 は志摩機械・舞鶴市の4面本番設定', function () {
  var site = require('../sites/AC-0029.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0029');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '志摩機械株式会社');
  assert.strictEqual(site.rental, '');
  assert.strictEqual(site.label, '志摩機械');
  assert.strictEqual(site.projectName, '志摩機械 WBGTサイネージ');
  assert.strictEqual(site.siteName, '舞鶴市');
  assert.strictEqual(site.location, '〒624-0951 京都府舞鶴市字上福井117番地');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.timeZone, 'Asia/Tokyo');
  assert.strictEqual(site.latitude, 35.446386);
  assert.strictEqual(site.longitude, 135.299612);
  assert.strictEqual(site.footSource, '出典：気象庁・環境省データ');
  assert.strictEqual(site.moe.point, '61111');
  assert.strictEqual(site.moe.fallbackPoint, '');
  assert.strictEqual(site.moe.pointName, '舞鶴');
  assert.strictEqual(site.moe.alertArea, '京都府');
  assert.strictEqual(site.moe.region, '07');
  assert.strictEqual(site.moe.prefecture, '61');
  assert.strictEqual(site.jma.amedasPoint, '61111');
  assert.strictEqual(site.jma.amedasSupplementPoint, '');
  assert.strictEqual(site.jma.forecastArea, '260000');
  assert.strictEqual(site.jma.forecastDetail, '260010');
  assert.strictEqual(site.jma.forecastPoint, '61111');
  assert.strictEqual(site.jma.forecastLabel, '舞鶴市');
  assert.strictEqual(site.jma.warnArea, '260000');
  assert.strictEqual(site.jma.warnCity, '2620200');
  assert.strictEqual(site.jma.warnCityLabel, '舞鶴市');
  assert.ok(site.logo.src.indexOf('AC-0029/logo_mark.png') >= 0);
  assert.strictEqual(site.logo.panelBg, '#2ca8de');
  assert.ok(site.logo.bannerSrc.indexOf('AC-0029/logo_foot.png') >= 0);
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.contents.typhoon.on, true);
  assert.strictEqual(site.contents['rain-nowcast'].on, true);
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents.news.on, false);
  assert.strictEqual(site.contents.clock.on, true);
  assert.strictEqual(site.contents.wbgt.on, true);
  assert.strictEqual(site.contents.forecast.on, true);
  assert.strictEqual(site.contents['wbgt-i18n'].on, true);
  assert.strictEqual(site.presentation.sequence, 'contentOrder');
  assert.strictEqual(site.presentation.clockLaps, 1);
  assert.strictEqual(site.presentation.observationLaps, 1);
  assert.strictEqual(site.presentation.wbgtLaps, 1);
  assert.strictEqual(site.presentation.forecastLaps, 1);
  assert.strictEqual(site.presentation.i18nLaps, 1);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.typhoonLaps, 2);
  assert.strictEqual(site.presentation.logoRotate, false);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.i18nTrailingLogo, true);
  assert.notStrictEqual(site.presentation.hideWbgtAfterSeason, true);
  assert.strictEqual(site.greeting.enabled, true);
  assert.strictEqual(site.greeting.mode, 'image');
  assert.ok(site.greeting.image.indexOf('assets/greeting/neighborhood.jpg') >= 0);
  assert.strictEqual(site.greeting.scrollLaps, 2);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.strictEqual(site.schedule.enabled, true);
  assert.strictEqual(site.schedule.advisoryChip, false);
  assert.strictEqual(site.schedule.items[0].work, '足場組立');
  assert.strictEqual(site.schedule.items[1].work, '外装工事');
  assert.strictEqual(site.schedule.items[2].work, '内装工事');
  assert.strictEqual(site.schedule.items[3].work, '仕上げ');
  assert.strictEqual(site.schedule.items[4].work, '検査');
  assert.strictEqual(site.contents.schedule.on, true);
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "greeting", "observation", "rain-radar", "lightning", "wbgt", "wbgt-i18n", "forecast", "schedule"]);
  assert.ok(index.productionSites.indexOf('AC-0029') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0029') < 0);
  var brand = foundation.toLegacyBrand(site);
  assert.ok(brand.logoSrc.indexOf('logo_mark.png') >= 0);
  assert.ok(brand.footBannerSrc.indexOf('logo_foot.png') >= 0);
  assert.strictEqual(brand.logoPanelBg, '#2ca8de');
  var merged = foundation.mergeJsonOntoLegacy(site, { site: {} });
  assert.strictEqual(merged.site.locationLabel, '舞鶴市');
  assert.strictEqual(merged.site.label, '志摩機械');
  assert.strictEqual(merged.site.customer, '志摩機械株式会社');
  assert.strictEqual(merged.status, 'active');
  assert.strictEqual(merged.moe.point, '61111');
  assert.strictEqual(merged.jma.warnCity, '2620200');
  assert.strictEqual(merged.jma.forecastDetail, '260010');
  assert.strictEqual(merged.jma.forecastPoint, '61111');
  assert.strictEqual(merged.geo.lat, 35.446386);
  assert.strictEqual(merged.geo.lon, 135.299612);
  assert.strictEqual(merged.faces, 4);
  assert.strictEqual(merged.profile, 'AC-512');
  var fetches = foundation.neededFetches(site);
  assert.strictEqual(
    fetches.indexOf('jma-warning') >= 0,
    foundation.isContentOn(site, 'warning') || foundation.isContentOn(site, 'warning-hero') || foundation.isContentOn(site, 'disaster')
  );
  assert.ok(fetches.indexOf('jma-typhoon') >= 0);
  assert.ok(fetches.indexOf('jma-amedas') >= 0);
  assert.ok(fetches.indexOf('jma-forecast') >= 0);
  assert.ok(fetches.indexOf('moe-wbgt') >= 0);
  assert.ok(fetches.indexOf('moe-heat') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('AC-0030 は志摩機械・舞鶴市の5面本番設定', function () {
  var site = require('../sites/AC-0030.json');
  assert.strictEqual(site.projectId, 'AC-0030');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.greeting.enabled, true);
  assert.strictEqual(site.greeting.mode, 'image');
  assert.ok(site.greeting.image.indexOf('assets/greeting/neighborhood.jpg') >= 0);
  assert.strictEqual(site.greeting.scrollLaps, 2);
  assert.strictEqual(site.contents.greeting.on, true);
  assert.strictEqual(site.schedule.enabled, true);
  assert.strictEqual(site.schedule.advisoryChip, false);
  assert.strictEqual(site.schedule.items[0].work, '足場組立');
  assert.strictEqual(site.schedule.items[1].work, '外装工事');
  assert.strictEqual(site.schedule.items[2].work, '内装工事');
  assert.strictEqual(site.schedule.items[3].work, '仕上げ');
  assert.strictEqual(site.schedule.items[4].work, '検査');
  assert.strictEqual(site.contents.schedule.on, true);
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "greeting", "observation", "rain-radar", "lightning", "wbgt", "wbgt-i18n", "forecast", "schedule"]);
  assert.ok(foundation.validateSiteConfig(site).ok);
});

test('注意報・警報・危険警報・特別警報は全案件でオフ、台風は出す', function () {
  var index = require('../sites/index.json');
  var tpl = require('../sites/_template.json');
  index.sites.forEach(function (row) {
    var site = require('../sites/' + row.projectId + '.json');
    if (row.projectId === 'AC-0024' || row.projectId === 'AC-0029' || row.projectId === 'AC-0030' || row.projectId === 'AC-0033' || row.projectId === 'AC-0034') {
      assert.strictEqual(site.contents.warning.on, true, row.projectId + ' warning');
      assert.strictEqual(site.contents['warning-hero'].on, false, row.projectId + ' warning-hero');
      assert.strictEqual(site.contentOrder[0], 'warning', row.projectId + ' order warning');
      assert.ok(site.contentOrder.indexOf('warning-hero') < 0, row.projectId + ' order warning-hero');
    } else {
      assert.strictEqual(site.contents.warning.on, false, row.projectId + ' warning');
      assert.strictEqual(site.contents['warning-hero'].on, false, row.projectId + ' warning-hero');
      assert.ok(site.contentOrder.indexOf('warning') < 0, row.projectId + ' order warning');
      assert.ok(site.contentOrder.indexOf('warning-hero') < 0, row.projectId + ' order warning-hero');
    }
    if (row.projectId === 'AC-0037') {
      assert.strictEqual(site.contents.typhoon.on, false, row.projectId + ' typhoon');
      assert.strictEqual(site.contents['rain-radar'].on, false, row.projectId + ' rain-radar');
      return;
    }
    assert.strictEqual(site.contents.typhoon.on, true, row.projectId + ' typhoon');
    assert.strictEqual(site.contents['rain-radar'].on, true, row.projectId + ' rain-radar');
    assert.ok(!(site.presentation && site.presentation.rainRadarAlways), row.projectId + ' rain radar only when rain is in view');
    assert.ok(site.contentOrder.indexOf('rain-radar') >= 0, row.projectId + ' order rain-radar');
    if (site.presentation && site.presentation.sequence === 'contentOrder') {
      assert.ok(site.contentOrder.indexOf('typhoon') >= 0, row.projectId + ' order typhoon');
    }
  });
  assert.strictEqual(tpl.contents.warning.on, false);
  assert.strictEqual(tpl.contents['warning-hero'].on, false);
  assert.strictEqual(tpl.contents.typhoon.on, true);
  assert.strictEqual(tpl.contents['rain-radar'].on, true);
  assert.ok(tpl.contentOrder.indexOf('warning') < 0);
  assert.ok(tpl.contentOrder.indexOf('observation') < tpl.contentOrder.indexOf('rain-radar'));
  assert.strictEqual(tpl.contentOrder[0], 'typhoon');
});

test('熱中症警戒アラートは明示した案件以外と新規テンプレートでオフ', function () {
  var index = require('../sites/index.json');
  var tpl = require('../sites/_template.json');
  var heatOn = { 'AC-0014': true, 'AC-0016': true, 'AC-0021': true, 'AC-0024': true };
  index.sites.forEach(function (row) {
    var site = require('../sites/' + row.projectId + '.json');
    if (heatOn[row.projectId]) {
      assert.strictEqual(site.contents.heat.on, true, row.projectId + ' heat');
      assert.strictEqual(foundation.isContentOn(site, 'heat'), true, row.projectId + ' isContentOn heat');
      assert.ok(site.contentOrder.indexOf('heat') >= 0, row.projectId + ' order heat');
      return;
    }
    assert.strictEqual(site.contents.heat.on, false, row.projectId + ' heat');
    assert.strictEqual(foundation.isContentOn(site, 'heat'), false, row.projectId + ' isContentOn heat');
    if (Array.isArray(site.contentOrder)) {
      assert.ok(site.contentOrder.indexOf('heat') < 0, row.projectId + ' order heat');
    }
  });
  assert.strictEqual(tpl.contents.heat.on, false);
  assert.ok(tpl.contentOrder.indexOf('heat') < 0);
  assert.ok(!tpl.contents.ssc || tpl.contents.ssc.on !== true);
});

test('騒音・振動テンプレートは環境クラウド用で本番一覧に入らない', function () {
  var tpl = require('../sites/_template-ssc.json');
  var index = require('../sites/index.json');
  var merged = foundation.mergeJsonOntoLegacy(tpl, { site: {} });
  assert.strictEqual(foundation.validateSiteConfig(tpl).ok, true);
  assert.ok(index.productionSites.indexOf('AC-0000') < 0);
  assert.ok(index.sites.every(function (row) { return row.projectId !== '_template-ssc'; }));
  assert.strictEqual(tpl.faces, 4);
  assert.strictEqual(tpl.layout, 'AC-512');
  assert.strictEqual(tpl.edamSsc.idNum, null);
  assert.strictEqual(tpl.edamSsc.loId, null);
  assert.strictEqual(tpl.edamSsc.laps, 2);
  assert.strictEqual(tpl.presentation.sscLaps, 2);
  assert.ok(tpl.presentation.sscIcons.noise.indexOf('assets/ssc/noise.png') >= 0);
  assert.ok(tpl.presentation.sscIcons.vibration.indexOf('assets/ssc/vibration.png') >= 0);
  var sscPage = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(sscPage.indexOf('./assets/ssc/noise.png?v=1') >= 0);
  assert.ok(sscPage.indexOf('./assets/ssc/vibration.png?v=1') >= 0);
  assert.strictEqual(tpl.presentation.sequence, 'contentOrder');
  assert.deepStrictEqual(tpl.contentOrder, ['clock', 'observation', 'ssc', 'forecast', 'wbgt-i18n', 'wbgt', 'heat']);
  assert.strictEqual(tpl.contents.ssc.on, true);
  assert.strictEqual(foundation.isContentOn(tpl, 'ssc'), true);
  assert.strictEqual(tpl.contents.warning.on, false);
  assert.strictEqual(tpl.contents.typhoon.on, false);
  assert.strictEqual(tpl.contents['rain-radar'].on, false);
  assert.strictEqual(tpl.contents.heat.on, true);
  assert.strictEqual(tpl.moe.point, '');
  assert.strictEqual(tpl.jma.amedasPoint, '');
  assert.strictEqual(merged.edamSsc.idNum, null);
  assert.strictEqual(merged.presentation.sscLaps, 2);
});

test('雨雲レーダーは現場を中心にした降水ナウキャスト画像', function () {
  var radar = require('../contents/rain-radar/index.js');
  var site0 = require('../sites/AC-0000.json');
  var site9 = require('../sites/AC-0009.json');
  assert.strictEqual(site0.contents['rain-radar'].on, true);
  assert.strictEqual(foundation.isContentOn(site0, 'rain-radar'), true);
  assert.ok(site0.contentOrder.indexOf('forecast') < site0.contentOrder.indexOf('rain-radar'));
  assert.strictEqual(site9.contents['rain-radar'].on, true);
  assert.strictEqual(foundation.isContentOn(site9, 'rain-radar'), true);
  assert.ok(site9.contentOrder.indexOf('observation') < site9.contentOrder.indexOf('rain-radar'));
  assert.ok(site9.contentOrder.indexOf('rain-radar') < site9.contentOrder.indexOf('wbgt'));
  assert.ok(site9.contentOrder.indexOf('wbgt') < site9.contentOrder.indexOf('forecast'));
  assert.strictEqual(foundation.isContentOn(require('../sites/AC-0001.json'), 'rain-radar'), true);
  var osaka = radar.worldPixel(34.605184, 135.470949, 8);
  assert.strictEqual(Math.floor(osaka.x / 256), 224);
  assert.strictEqual(Math.floor(osaka.y / 256), 101);
  assert.strictEqual(radar.VIEW_W, 128);
  assert.strictEqual(radar.VIEW_H, 128);
  assert.strictEqual(radar.FACES, 4);
  var view = radar.tilesForView(34.605184, 135.470949, 8, 128, 128);
  assert.ok(view.tiles.some(function (tile) { return tile.x === 224 && tile.y === 101; }));
  assert.ok(view.tiles.some(function (tile) {
    return tile.left <= 64 && tile.left + 256 >= 64 && tile.top <= 64 && tile.top + 256 >= 64;
  }));
  assert.ok(view.tiles.every(function (tile) {
    return tile.left < 128 && tile.left + 256 > 0 && tile.top < 128 && tile.top + 256 > 0;
  }));
  var joetsu = radar.locationOf(site9);
  var view9 = radar.tilesForView(joetsu.lat, joetsu.lon, 8, 128, 128);
  assert.ok(view9.tiles.length >= 1);
  assert.strictEqual(radar.labelOf('20261005092000'), '18:20');
  var times = [
    { basetime: '20261005091500', validtime: '20261005101500' },
    { basetime: '20261005091500', validtime: '20261005092000' }
  ];
  var fresh = radar.selectFrames(times, radar.parseUtcMs('20261005092100'));
  assert.strictEqual(fresh.length, 2);
  assert.strictEqual(fresh[0].label, '18:20');
  assert.strictEqual(fresh[1].label, '19:15');
  assert.strictEqual(radar.selectFrames(times, radar.parseUtcMs('20261005100000')), null);
  assert.ok(radar.radarUrl(fresh[0], view.tiles[0]).indexOf('/hrpns/8/') >= 0);
  assert.strictEqual(radar.gsiUrl, undefined);
  assert.strictEqual(radar.ZOOM, 8);
  var japan = radar.tilesForView(34.605184, 135.470949, radar.ZOOM, 128, 128);
  assert.ok(radar.radarUrl(fresh[0], japan.tiles[0]).indexOf('/hrpns/8/') >= 0);
  assert.ok(japan.tiles.some(function (tile) {
    return tile.left <= 64 && tile.left + 256 >= 64 && tile.top <= 64 && tile.top + 256 >= 64;
  }));
  var shell = radar.shellHtml();
  assert.strictEqual((shell.match(/class="rr-face"/g) || []).length, 4);
  assert.strictEqual((shell.match(/class="rr-canvas"/g) || []).length, 4);
  assert.ok(shell.indexOf('width="512"') >= 0);
  var fs = require('fs');
  var path = require('path');
  var page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.indexOf('contents/rain-radar/prefectures.js') >= 0);
  assert.ok(page.indexOf('contents/rain-radar/index.js') >= 0);
  assert.ok(page.indexOf('function playSceneRainRadar()') >= 0);
  assert.ok(page.indexOf("case 'rain-radar':") >= 0);
  assert.ok(page.indexOf('function startRainRadarOrSkip_()') >= 0);
  var dry = new Uint8ClampedArray(16);
  assert.strictEqual(radar.countRainPixels(dry, 2, 2, 1), 0);
  var wet = new Uint8ClampedArray(16);
  wet[3] = 255;
  assert.strictEqual(radar.countRainPixels(wet, 2, 2, 1), 1);
  wet[3] = 40;
  assert.strictEqual(radar.countRainPixels(wet, 2, 2, 1), 0);
  var pale = new Uint8ClampedArray(16);
  pale[0] = 160; pale[1] = 210; pale[2] = 255; pale[3] = 255;
  assert.strictEqual(radar.isPaleRainWash(160, 210, 255), true);
  assert.strictEqual(radar.isPaleRainWash(242, 242, 255), true);
  assert.strictEqual(radar.isPaleRainWash(0, 65, 255), false);
  assert.strictEqual(radar.isPaleRainWash(250, 245, 0), false);
  assert.strictEqual(radar.countRainPixels(pale, 2, 2, 1), 0);
  var strong = new Uint8ClampedArray(16);
  strong[0] = 0; strong[1] = 65; strong[2] = 255; strong[3] = 255;
  assert.strictEqual(radar.countRainPixels(strong, 2, 2, 1), 1);
});

test('時刻・気象・予報・多言語はWBGT提供中は暑さ指数の色', function () {
  var fs = require('fs');
  var path = require('path');
  var page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.indexOf('function ambientBgArgs_()') >= 0);
  assert.ok(page.indexOf('if (!temperatureDisplay_()) return null;') >= 0);
  assert.ok(page.indexOf('function repaintAmbientStrips_') >= 0);
  assert.ok(page.indexOf('function repaintWbgtStrips_') >= 0);
  assert.ok(page.indexOf('setTemperatureColors(null)') < 0);
});

test('ニュースは各社の最新見出しを2件に揃える', function () {
  var news = require('../contents/news/index.js');
  var sato = news.parsePage('[＜協力会社のみなさまへ＞通報・相談窓口を設置しました お知らせ 2026年09月01日](https://www.satokogyo.co.jp/news/)\n[令和8年熊本地震へのお見舞いと対応について お知らせ 2026年08月07日](https://www.satokogyo.co.jp/news/)\n[古い記事 お知らせ 2026年07月01日](https://www.satokogyo.co.jp/news/)', 2);
  assert.strictEqual(sato.length, 2);
  assert.strictEqual(sato[0].date, '2026年09月01日');
  assert.strictEqual(sato[0].title, '＜協力会社のみなさまへ＞通報・相談窓口を設置しました');
  var ssk = news.parsePage(JSON.stringify([
    { date: '2026-07-16T19:16:30', title: { rendered: '富士インパルス株式会社  三好工場  増築工事　地鎮祭' } },
    { date: '2026-07-05T19:15:18', title: { rendered: 'アドプト・プログラム吉野川に参加' } },
    { date: '2026-06-19T19:19:23', title: { rendered: '佐々木建設安全衛生協力会通常総会・安全大会開催' } }
  ]), 2);
  assert.strictEqual(ssk.length, 2);
  assert.strictEqual(ssk[0].date, '2026年07月16日');
  assert.strictEqual(ssk[0].title, '富士インパルス株式会社 三好工場 増築工事 地鎮祭');
  var oshima = news.parsePage(JSON.stringify([
    { date: '2026-07-06T13:19:20', title: { rendered: 'オオシまガジン更新！' } },
    { date: '2026-07-06T13:18:26', title: { rendered: 'ホームページリニューアルのお知らせ' } }
  ]), 2);
  assert.strictEqual(oshima[0].title, 'オオシまガジン更新！');
  assert.strictEqual(oshima[1].title, 'ホームページリニューアルのお知らせ');
  var kisan = news.parsePage('[2026.9.28（仮称）SmAvCm新宮FM店新築工事の進捗状況【9/21-9/27】](https://kisan-k.co.jp/topics/a/)\n[2026.9.28（仮称）ジオガーデン中洲2丁目新築工事の進捗状況【9/21-9/26】](https://kisan-k.co.jp/topics/b/)\n[2026.9.24（仮称）古い進捗](https://kisan-k.co.jp/topics/c/)', 2);
  assert.strictEqual(kisan.length, 2);
  assert.strictEqual(kisan[0].date, '2026年09月28日');
  assert.strictEqual(kisan[0].title, '（仮称）SmAvCm新宮FM店新築工事の進捗状況【9/21-9/27】');
  var now = Date.parse('2026-10-06T12:00:00+09:00');
  var kept = news.recentItems([
    { date: '2026年09月28日', title: '新しい' },
    { date: '2026年07月01日', title: '古い' }
  ], now);
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(kept[0].title, '新しい');
  assert.strictEqual(news.recentItems([{ date: '2026年09月07日', title: '30日以内' }], now).length, 1);
  assert.strictEqual(news.recentItems([{ date: '2026年09月01日', title: '30日より前' }], now).length, 0);
  assert.strictEqual(news.recentItems([{ date: '2026年07月06日', title: '数か月前' }], now).length, 0);
  assert.strictEqual(news.recentItems([{ date: '', title: '日付なし' }], now).length, 0);
  var page = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(page.indexOf('function startNewsOrSkip_()') >= 0);
  assert.ok(page.indexOf('newsRowsNow_') >= 0);
});

test('1周は開始位置に戻る距離', function () {
  var page = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  var start = page.indexOf('function fullPassScrollPx_');
  var end = page.indexOf('function scrollCopyCount_');
  assert.ok(start >= 0 && end > start);
  var fn = new Function('setWidth', 'laps', page.slice(start, end) + '\nreturn fullPassScrollPx_(setWidth, laps);');
  assert.strictEqual(fn(1024, 1), 1024);
  assert.strictEqual(fn(640, 1), 640);
  assert.strictEqual(fn(640, 2), 1280);
  assert.ok(page.indexOf('function scrollCopyCount_') >= 0);
  assert.ok(page.indexOf('pass < passNeed') >= 0);
  assert.ok(page.indexOf('width: 256px; max-width: 256px; flex: 0 0 256px;') >= 0);
  assert.ok(page.indexOf("src + src + logo") >= 0);
});


test('未確定案件: ニッケン白浜町は DM-0011', function () {
  var fs = require('fs');
  var path = require('path');
  var root = path.join(__dirname, '..');
  var catalog = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'index.json'), 'utf8'));
  var template = JSON.parse(fs.readFileSync(path.join(root, 'demo', '_template.json'), 'utf8'));
  var site = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'DM-0011.json'), 'utf8'));
  assert.strictEqual(catalog.nextId, 'DM-0016');
  assert.strictEqual(template.projectId, 'DM-0016');
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0015' && row.siteName === '住之江区'; }));
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0017' && row.customer === '株式会社ドトキューブ' && row.siteName === '東京ビッグサイト'; }));
  var dotocube = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'DM-0017.json'), 'utf8'));
  assert.strictEqual(dotocube.presentation.logoWeatherScroll, false);
  assert.strictEqual(dotocube.presentation.logoEdgeSigns.length, 15);
  assert.strictEqual(dotocube.presentation.logoEdgeSigns[0].alt, '騒音');
  assert.strictEqual(dotocube.presentation.logoEdgeSigns[14].alt, '照度');
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0018' && row.customer === '株式会社ノバック' && row.siteName === '姫路市'; }));
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0018' && row.customer === '株式会社ノバック' && row.siteName === '姫路市'; }));
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0013' && row.customer === '株式会社仙台銘板' && row.siteName === '高松市'; }));
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0014' && row.customer === '株式会社仙台銘板' && row.siteName === '高松市'; }));
  var meiban = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'DM-0013.json'), 'utf8'));
  assert.strictEqual(meiban.siteName, '高松市');
  assert.strictEqual(meiban.location, '〒760-0019 香川県高松市サンポート6番11号');
  assert.strictEqual(meiban.latitude, 34.353849);
  assert.strictEqual(meiban.longitude, 134.046075);
  assert.strictEqual(meiban.jma.amedasPoint, '72086');
  assert.strictEqual(meiban.jma.amedasSupplementPoint, '72111');
  assert.strictEqual(meiban.jma.forecastLabel, '高松市');
  assert.strictEqual(meiban.jma.warnCity, '3720100');
  assert.strictEqual(meiban.jma.warnCityLabel, '高松市');
  var meiban5 = JSON.parse(fs.readFileSync(path.join(root, 'demo', 'DM-0014.json'), 'utf8'));
  assert.strictEqual(meiban5.siteName, '高松市');
  assert.strictEqual(meiban5.location, meiban.location);
  assert.strictEqual(meiban5.jma.amedasPoint, '72086');
  assert.strictEqual(meiban5.jma.warnCity, '3720100');
  assert.strictEqual(meiban.greeting.lines[0], '株式会社仙台銘板ブースへようこそ！');
  assert.strictEqual(meiban5.greeting.lines[0], '株式会社仙台銘板ブースへようこそ！');
  assert.strictEqual(meiban.contentOrder[0], 'icing');
  assert.strictEqual(meiban5.contentOrder[0], 'icing');
  assert.strictEqual(meiban.icingScroll.images[1].faceMs, 1000);
  assert.strictEqual(meiban5.icingScroll.images[2].laps, 2);
  assert.strictEqual(foundation.toLegacySignageConfig(meiban).icingScroll.images[0].motion, 'icing-quad');
  assert.ok(meiban.footSource.indexOf('記録ｃｈセカンド') >= 0);
  assert.ok(meiban5.footSource.indexOf('記録ｃｈセカンド') >= 0);
  assert.ok(meiban.densho.sourceLogo.indexOf('kiroku-ch-second.png') >= 0);
  assert.ok(meiban5.densho.sourceLogo.indexOf('kiroku-ch-second.png') >= 0);
  assert.ok(fs.existsSync(path.join(root, 'assets', 'demo', 'DM-0013', 'kiroku-ch-second.png')));
  assert.strictEqual(meiban.logoScroll.caption.lines.map(function (line) {
    return line.map(function (part) { return part.text || ''; }).join('');
  }).join(''), '今日もふたりで、安全と笑顔を。');
  assert.strictEqual(meiban5.logoScroll.caption.lines.map(function (line) {
    return line.map(function (part) { return part.text || ''; }).join('');
  }).join(''), '今日もふたりで、安全と笑顔を。');
  assert.strictEqual(meiban.logoScroll.caption.place, 'split');
  assert.strictEqual(meiban5.logoScroll.caption.place, 'split');
  assert.deepStrictEqual(meiban.logoScroll.caption.widths, [256]);
  assert.deepStrictEqual(meiban5.logoScroll.caption.widths, [256]);
  assert.strictEqual(meiban.logoScroll.images[0].panelWidth, 128);
  assert.strictEqual(meiban.logoScroll.images[1].panelWidth, 128);
  assert.strictEqual(meiban5.logoScroll.images[0].panelWidth, 128);
  assert.strictEqual(meiban5.logoScroll.images[1].panelWidth, 128);
  var logoApi = require('../contents/logo-scroll/index.js');
  var splitHtml = logoApi.buildTrackHtml(meiban.logoScroll).html;
  var birdAt = splitHtml.indexOf('meibird.svg');
  var line1 = splitHtml.indexOf('今日');
  var doryAt = splitHtml.indexOf('meidory.svg');
  assert.ok(birdAt >= 0 && line1 > birdAt && doryAt > line1);
  assert.strictEqual((splitHtml.slice(birdAt, doryAt).match(/logo-cap-line/g) || []).length, 2);
  assert.ok(splitHtml.indexOf('color:#EF7A00') >= 0);
  assert.ok(splitHtml.indexOf('color:#0269B8') >= 0);
  assert.ok(catalog.sites.some(function (row) { return row.projectId === 'DM-0011' && row.siteName === '白浜町'; }));
  assert.strictEqual(site.projectId, 'DM-0011');
  assert.strictEqual(site.status, 'demo');
  assert.strictEqual(site.customer, '株式会社レンタルのニッケン');
  assert.strictEqual(site.siteName, '白浜町');
  assert.strictEqual(site.faces, 5);
  assert.strictEqual(site.layout, 'AC-640');
  assert.strictEqual(site.jma.amedasPoint, '65288');
  assert.strictEqual(site.jma.amedasSupplementPoint, '65356');
  assert.strictEqual(site.jma.forecastDetail, '300020');
  assert.strictEqual(site.jma.forecastPoint, '65356');
  assert.strictEqual(site.jma.warnArea, '300000');
  assert.strictEqual(site.jma.warnCity, '3040100');
  assert.strictEqual(site.jma.warnCityLabel, '白浜町');
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.presentation.warningLaps, 2);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.strictEqual(site.presentation.ambient, 'brand');
  assert.strictEqual(site.presentation.brand.top, '#A5CE20');
  assert.strictEqual(site.presentation.brand.body, '#8CB808');
  assert.strictEqual(site.presentation.brand.darkText, true);
  assert.ok(site.logo.src.indexOf('assets/demo/DM-0011/logo_mark.png') >= 0);
  assert.ok(fs.existsSync(path.join(root, 'assets', 'demo', 'DM-0011', 'logo_mark.png')));
  assert.ok(fs.existsSync(path.join(root, 'assets', 'demo', 'DM-0011', 'logo_foot.png')));
});
test('AC-0033 は山陽工業・西広島バイパスの4面本番設定', function () {
  var site = require('../sites/AC-0033.json');
  var index = require('../sites/index.json');
  var fs = require('fs');
  var path = require('path');
  assert.strictEqual(site.projectId, 'AC-0033');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '山陽工業株式会社');
  assert.strictEqual(site.rental, '仙台銘板');
  assert.strictEqual(site.siteName, '西広島バイパス');
  assert.strictEqual(site.location, '〒730-0053 広島県広島市中区東千田町1丁目（西広島バイパス国泰寺高架橋第1下部工事）');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.latitude, 34.380526);
  assert.strictEqual(site.longitude, 132.458469);
  assert.strictEqual(site.moe.point, '67437');
  assert.strictEqual(site.jma.forecastDetail, '340010');
  assert.strictEqual(site.jma.warnCity, '3410100');
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "observation", "rain-radar", "lightning", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0033') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0033') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'sites', 'AC-0033', 'logo_mark.png')));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'sites', 'AC-0033', 'logo_foot.png')));
});

test('AC-0034 は昭和土木・名古屋市港区の4面本番設定', function () {
  var site = require('../sites/AC-0034.json');
  var index = require('../sites/index.json');
  var fs = require('fs');
  var path = require('path');
  assert.strictEqual(site.projectId, 'AC-0034');
  assert.strictEqual(site.status, 'active');
  assert.strictEqual(site.customer, '昭和土木株式会社');
  assert.strictEqual(site.rental, '仙台銘板');
  assert.strictEqual(site.siteName, '名古屋市港区');
  assert.strictEqual(site.location, '愛知県名古屋市港区（潮凪橋改良工事（その5））');
  assert.strictEqual(site.faces, 4);
  assert.strictEqual(site.resolution, '512x128');
  assert.strictEqual(site.layout, 'AC-512');
  assert.strictEqual(site.latitude, 35.07345);
  assert.strictEqual(site.longitude, 136.855746);
  assert.strictEqual(site.moe.point, '51106');
  assert.strictEqual(site.jma.forecastDetail, '230010');
  assert.strictEqual(site.jma.forecastLabel, '名古屋市港区');
  assert.strictEqual(site.jma.warnCity, '2310000');
  assert.strictEqual(site.jma.warnCityLabel, '名古屋市港区');
  assert.strictEqual(site.contents.heat.on, false);
  assert.strictEqual(site.contents['warning-hero'].on, false);
  assert.strictEqual(site.contents.warning.on, true);
  assert.strictEqual(site.presentation.observationTrailingLogo, true);
  assert.deepStrictEqual(site.contentOrder, ["warning", "typhoon", "clock", "observation", "rain-radar", "lightning", "wbgt", "wbgt-i18n", "forecast"]);
  assert.ok(index.productionSites.indexOf('AC-0034') >= 0);
  assert.ok(index.demoSites.indexOf('AC-0034') < 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'sites', 'AC-0034', 'logo_mark.png')));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'sites', 'AC-0034', 'logo_foot.png')));
});

test('AC-0037 は記録chセカンドのJSONだけを出す', function () {
  var densho = require('../services/densho/index.js');
  var site = require('../sites/AC-0037.json');
  var index = require('../sites/index.json');
  assert.strictEqual(site.projectId, 'AC-0037');
  assert.strictEqual(site.status, 'active');
  assert.ok(site.densho.apiUrl.indexOf('pgn=rs58012') >= 0);
  assert.ok(site.densho.snapshotUrl.indexOf('AC-0037/densho-latest.json') >= 0);
  assert.deepStrictEqual(site.contentOrder, ["observation"]);
  assert.strictEqual(site.contents.weather.on, false);
  assert.strictEqual(site.contents['temp-range'].on, false);
  assert.strictEqual(site.contents.typhoon.on, false);
  assert.strictEqual(site.contents['rain-radar'].on, false);
  assert.ok(site.presentation.observationOrder.indexOf('weather') < 0);
  assert.ok(site.presentation.observationOrder.indexOf('tmaxmin') < 0);
  assert.ok(site.presentation.observationOrder.indexOf('temp') >= 0);
  assert.ok(site.presentation.observationOrder.indexOf('uvraw') >= 0);
  assert.ok(site.presentation.observationOrder.indexOf('uvindex') >= 0);
  assert.ok(site.presentation.observationOrder.indexOf('vib1') >= 0);
  assert.ok(site.presentation.observationOrder.indexOf('noi10') >= 0);
  assert.ok(index.productionSites.indexOf('AC-0037') >= 0);
  assert.ok(foundation.validateSiteConfig(site).ok);
  var parsed = densho.parseLatest(require('../assets/sites/AC-0037/densho-latest.json'));
  assert.strictEqual(parsed.record.sensors[0].ch, '7');
  assert.strictEqual(parsed.record.sensors[1].ch, '8');
  assert.strictEqual(parsed.record.sensors[0].metrics.length, 10);
  assert.ok(parsed.record.signal);
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);

test('DM-0015 はNHKの新しい見出しを取る', function () {
  var site = require('../demo/DM-0015.json');
  var news = require('../contents/news/index.js');
  assert.strictEqual(site.news.pageUrl, 'https://www.nhk.or.jp/rss/news/cat0.xml');
  assert.strictEqual(site.news.badge, '');
  assert.strictEqual(site.news.refreshMs, 60000);
  assert.strictEqual(site.news.items.length, 0);
  var parsed = news.parsePage('<rss version="2.0"><channel><item><title>確認見出し</title><pubDate>Thu, 12 Nov 2026 13:28:41 +0900</pubDate></item></channel></rss>', 2);
  assert.deepStrictEqual(parsed, [{ date: '2026年11月12日', title: '確認見出し' }]);
  var newest = news.parsePage('<rss version="2.0"><channel><item><title>古い</title><pubDate>Thu, 12 Nov 2026 10:00:00 +0900</pubDate></item><item><title>新しい</title><pubDate>Thu, 12 Nov 2026 18:00:00 +0900</pubDate></item></channel></rss>', 1);
  assert.deepStrictEqual(newest, [{ date: '2026年11月12日', title: '新しい' }]);
});
