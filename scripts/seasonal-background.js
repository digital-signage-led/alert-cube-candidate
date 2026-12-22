/**
 * 4面 512×128 の季節背景。案件が seasonalBackground.on のときだけ使う。
 * 画像は加工しない。WBGT提供中は既存の段階色を残す。
 */
(function (global) {
  'use strict';

  var ASSET_DIR = './assets/seasonal/';
  var ASSETS = {
    sakura: '01_Sakura_512x128.png',
    moon: '06_Moon_Viewing_512x128.png',
    autumn: '07_Autumn_Leaves_512x128.png',
    snowman: '08_Snowman_512x128.png',
    christmas: '09_Christmas_512x128.png',
    'new-year': '10_New_Year_512x128.png',
    harvest: '11_Harvest_512x128.png',
    nandina: '12_Nandina_Snow_512x128.png',
    plum: '13_Plum_Bird_512x128.png',
    rapeseed: '14_Rapeseed_512x128.png',
    swallow: '15_May_Swallow_512x128.png'
  };

  /** 中秋の名月（十五夜）。実際の満月ではなく暦の十五夜。 */
  var TSUKIMI = {
    2024: { month: 9, day: 17 },
    2025: { month: 10, day: 6 },
    2026: { month: 9, day: 25 },
    2027: { month: 9, day: 15 },
    2028: { month: 10, day: 3 },
    2029: { month: 9, day: 22 },
    2030: { month: 9, day: 12 },
    2031: { month: 10, day: 1 },
    2032: { month: 9, day: 19 },
    2033: { month: 9, day: 8 },
    2034: { month: 9, day: 27 },
    2035: { month: 9, day: 16 },
    2036: { month: 10, day: 4 },
    2037: { month: 9, day: 24 },
    2038: { month: 9, day: 13 },
    2039: { month: 10, day: 2 },
    2040: { month: 9, day: 20 }
  };

  function mdKey_(month, day) {
    return (Number(month) * 100) + Number(day);
  }

  function parseMd_(raw, fallbackMonth, fallbackDay) {
    if (raw && typeof raw === 'object' && raw.month != null) {
      return { month: Number(raw.month), day: Number(raw.day) };
    }
    return { month: fallbackMonth, day: fallbackDay };
  }

  function daysInMonth_(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  var FOOT_BG = {
    sakura: '#753751',
    moon: '#200932',
    autumn: '#50100C',
    snowman: '#254D5F',
    christmas: '#022114',
    'new-year': '#490210',
    harvest: '#4D2A0E',
    nandina: '#0B303E',
    plum: '#302143',
    rapeseed: '#0E304B',
    swallow: '#07589E'
  };

  /* 4日予報の真ん中用。時刻と気象観測の真ん中は黒。上段と下段は白。 */
  var INK = {
    sakura: '#000',
    moon: '#ebebeb',
    autumn: '#ebebeb',
    snowman: '#000',
    christmas: '#ebebeb',
    'new-year': '#000',
    harvest: '#ebebeb',
    nandina: '#ebebeb',
    plum: '#ebebeb',
    rapeseed: '#ebebeb',
    swallow: '#000'
  };

  function asset_(id) {
    var file = ASSETS[id];
    if (!file) return null;
    return {
      id: id,
      file: file,
      src: ASSET_DIR + file + '?v=1',
      ink: INK[id] || '#ebebeb',
      footBg: FOOT_BG[id] || '#254D5F'
    };
  }

  function cfgOf_(site) {
    var raw = site && site.seasonalBackground;
    if (!raw || typeof raw !== 'object') return { on: false, events: false };
    return {
      on: raw.on === true,
      events: raw.events === true,
      afterChristmas: raw.afterChristmas ? String(raw.afterChristmas) : ''
    };
  }

  function isFourFace512_(site, layout640) {
    if (layout640) return false;
    if (!site) return false;
    if (Number(site.faces) === 5) return false;
    var res = String(site.resolution || '');
    var layout = String(site.layout || site.profile || '');
    if (res && res !== '512x128') return false;
    if (layout && layout !== 'AC-512' && layout.indexOf('512') < 0) return false;
    return true;
  }

  /**
   * WBGT提供中、または取得失敗で期間を判定できないときは季節背景を出さない。
   * 一時的な取得失敗を提供終了として扱わない。
   */
  function wbgtBlocks_(input) {
    if (!input) return true;
    if (input.wbgtActive === true) return true;
    if (input.annualMode === 'WBGT_ACTIVE' || input.annualMode === 'WBGT_TEMP_ERROR') return true;
    if (input.apiInService === true) return true;
    return false;
  }

  function wbgtStart_(input) {
    var raw = input && (input.wbgtStart || (input.seasonCfg && (input.seasonCfg.start || input.seasonCfg.seasonStart)));
    return parseMd_(raw, 4, 22);
  }

  function wbgtEnd_(input) {
    var raw = input && (input.wbgtEnd || (input.seasonCfg && (input.seasonCfg.end || input.seasonCfg.seasonEnd)));
    return parseMd_(raw, 10, 22);
  }

  function resolveSeasonalBackground(input) {
    input = input || {};
    var site = input.site || {};
    var cfg = cfgOf_(site);
    if (!cfg.on && !cfg.events) return null;
    if (!isFourFace512_(site, input.layout640)) return null;
    if (wbgtBlocks_(input)) return null;

    var parts = input.jstParts;
    if (!parts || parts.year == null || parts.month == null || parts.day == null) return null;
    var year = Number(parts.year);
    var month = Number(parts.month);
    var day = Number(parts.day);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;

    if (cfg.events) {
      if (month === 1 && day >= 1 && day <= 7) return withKind_(asset_('new-year'), 'event');
      if (month === 12 && day >= 18 && day <= 25) return withKind_(asset_('christmas'), 'event');
      var moon = TSUKIMI[year];
      if (moon && moon.month === month && moon.day === day) return withKind_(asset_('moon'), 'event');
    }

    if (!cfg.on) return null;

    if (month === 1 && day >= 8 && day <= 31) return withKind_(asset_('snowman'), 'season');
    if (month === 2 && day >= 1 && day <= daysInMonth_(year, 2)) return withKind_(asset_('plum'), 'season');
    if (month === 3 && day >= 1 && day <= 31) return withKind_(asset_('rapeseed'), 'season');

    var start = wbgtStart_(input);
    if (month === 4 && day >= 1) {
      if (start.month > 4 || (start.month === 4 && mdKey_(month, day) < mdKey_(start.month, start.day))) {
        return withKind_(asset_('sakura'), 'season');
      }
    }

    if (month === 5 && day >= 1 && day <= 31) return withKind_(asset_('swallow'), 'season');

    var end = wbgtEnd_(input);
    if (month === 10 && day <= 31) {
      if (end.month < 10 || (end.month === 10 && mdKey_(month, day) > mdKey_(end.month, end.day))) {
        return withKind_(asset_('harvest'), 'season');
      }
    }

    if (month === 11 && day >= 1 && day <= 30) return withKind_(asset_('autumn'), 'season');

    if (month === 12 && day >= 1 && day <= 17) return withKind_(asset_('nandina'), 'season');
    if (month === 12 && day >= 26 && day <= 31) {
      if (cfg.afterChristmas === 'snowman') return withKind_(asset_('snowman'), 'season');
      return withKind_(asset_('nandina'), 'season');
    }

    return null;
  }

  function withKind_(row, kind) {
    if (!row) return null;
    row.kind = kind;
    return row;
  }

  var api = {
    ASSETS: ASSETS,
    TSUKIMI: TSUKIMI,
    cfgOf: cfgOf_,
    resolve: resolveSeasonalBackground,
    isFourFace512: isFourFace512_
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AlertCubeSeasonalBackground = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
