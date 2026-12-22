# Alert Cube

このフォルダが Alert Cube の全体です。Smart Signage とは別です。

## 起動

```
npx --yes serve -l 3200
```

短時間予報（DM-0008）は APIキーをブラウザに置かない。このPCでは `node scripts/wxtech-preview.js` で中継を出す。公開ページは、GitHub が10分ごとに置いたスナップショットを読む。ファイルの時刻が過ぎても、先の予報が残っていれば出す。出せる時刻が無くなったときは「取得できません」を面に出す。

- http://127.0.0.1:3200/?site=DM-0008
- キーは `.env` の `WXTECH_API_KEY`。公開側は同じ名前の GitHub secret。取得間隔 `WXTECH_REFRESH_MS` の初期値は暫定

- http://127.0.0.1:3200/ （本番 AC-0001。4面）
- http://127.0.0.1:3200/?site=AC-0001 （デジタルサイネージ 住之江区。4面）
- http://127.0.0.1:3200/?site=AC-0001&layout=640 （デジタルサイネージ 住之江区。5面）
- http://127.0.0.1:3200/?site=AC-0002 （ENEOS磯子 V2.0）
- http://127.0.0.1:3200/?site=AC-0003 （但南建設。本番URLは未切替）
- http://127.0.0.1:3200/?site=AC-0004 （佐藤工業 福山）
- http://127.0.0.1:3200/?site=AC-0005&demo=1 （デモ 三菱重工・名古屋市。本番端末へ登録しない）
- http://127.0.0.1:3200/?site=AC-0006 （錦建設 広島市中区。騒音・振動あり）
- http://127.0.0.1:3200/?site=AC-0007 （佐々木建設 北島町）
- http://127.0.0.1:3200/?site=AC-0008 （淺沼組 / 小牧市）
- http://127.0.0.1:3200/?site=AC-0009 （大島組 米岡橋梁下部工）
- http://127.0.0.1:3200/?site=AC-0010 （有限会社フジケン長崎 諫早市永昌町）
- http://127.0.0.1:3200/?site=AC-0011 （起産建設 博多区）
- http://127.0.0.1:3200/?site=AC-0012 （株式会社ヒカリ 丸亀市）
- http://127.0.0.1:3200/?site=AC-0013 （宮川興業 山本8号。本番サイネージは公開URLだけで動く。このPCの中継は不要）
- http://127.0.0.1:3200/?site=AC-0014 （デモ レンタルのニッケン 近江八幡。無償。表示は本番仕様。5面 640×128。本番端末へ登録しない）
- http://127.0.0.1:3200/?site=AC-0015 （井原工業 四国中央市川之江）
- http://127.0.0.1:3200/?site=AC-0016 （IHI瀧上特定建設工事共同企業体 神戸市東灘区）
- http://127.0.0.1:3200/?site=AC-0017 （株式会社ヒカリ 塩飽町）
- http://127.0.0.1:3200/?site=AC-0018 （五洋建設 品川区平塚）
- http://127.0.0.1:3200/?site=AC-0019 （戸田建設 東近江市 E3棟）
- http://127.0.0.1:3200/?site=AC-0020 （森下組 奈良市）
- http://127.0.0.1:3200/?site=AC-0021 （大鉄工業 奈良高架作業所）
- http://127.0.0.1:3200/?site=AC-0022 （松鶴建設 墨田区）
- http://127.0.0.1:3200/?site=AC-0023 （株式会社落合組 菊川市大石）
- http://127.0.0.1:3200/?site=AC-0024 （川崎重工 千葉・中部作業所。騒音・振動）
- http://127.0.0.1:3200/?site=AC-0025 （宇佐美工業 名古屋市・広域河川堀川浚渫工事）
- http://127.0.0.1:3200/?site=AC-0026 （日立プラントサービス 東広島市八本松町。5面）
- http://127.0.0.1:3200/?site=AC-0027 （カナモト 仙台営業所。無償。5面。表示は本番仕様）
- http://127.0.0.1:3200/?site=AC-0028 （JGC 千代田町赤岩。5面）
- http://127.0.0.1:3200/?site=AC-0029 （志摩機械 舞鶴市。4面）
- http://127.0.0.1:3200/?site=AC-0033 （山陽工業 西広島バイパス。4面）
- http://127.0.0.1:3200/?site=AC-0034 （昭和土木 潮凪橋改良工事。4面）
- http://127.0.0.1:3200/?site=AC-0035 （ノバック 姫路市。4面）
- http://127.0.0.1:3200/?site=AC-0036 （淺沼組 一宮市。4面）
- http://127.0.0.1:3200/?site=AC-0038 （西松建設 枚方市。4面）
- http://127.0.0.1:3200/?site=AC-0039 （安藤ハザマ クボタ大正工場。4面）
- http://127.0.0.1:3200/?site=AC-0041 （フジタ 旧みずほゴルフ。4面）
- http://127.0.0.1:3200/?site=AC-0042 （塩浜工業 東海市・ＧＬＰ名和。4面）
- http://127.0.0.1:3200/?site=AC-0000 （内部テスト。本番端末へ登録しない）
- http://127.0.0.1:3200/contents/ （V2.0コンテンツ確認一覧）
- http://127.0.0.1:3200/?offseason=1

## 中身

```
index.html          表示本体
offseason.html      期間外プレビュー
config/             本番 last-good site-config.js
scripts/            既存エンジン
styles/             フォント・警報CSS
images/             共通ロゴ
core/               起動・案件・ON/OFF・隔離
contents/           共通コンテンツ
services/           データ取得
data/               気象庁天気コード・地域
sites/              案件設定。index.json の production / test / demo で分ける
custom/             案件専用
safety/             Version / Fallback / Retry / Rollback
docs/               運用
```

## 案件

| ID | status | 内容 |
|---|---|---|
| AC-0000 | test | 内部システムテスト。本番端末へ登録しない |
| AC-0001 | active | デジタルサイネージ / 〒559-0066 大阪市住之江区新北島1-9-13。標準4面。5面は ?layout=640 |
| AC-0002 | active | エネオス株式会社 / 横浜市磯子区鳳町1番1号 |
| AC-0003 | active | 但南建設株式会社 / 兵庫県朝来市生野町円山862-1 |
| AC-0004 | active | 佐藤工業 / 広島県福山市 |
| AC-0005 | demo | 三菱重工業株式会社 / 愛知県名古屋市。本番端末へ登録しない |
| AC-0006 | active | 錦建設株式会社 / 広島県広島市中区舟入本町7。騒音・振動（記録ｃｈセカンド rs58012） |
| AC-0007 | active | 佐々木建設株式会社 / 徳島県板野郡北島町 |
| AC-0008 | active | 淺沼組 / 愛知県小牧市 |
| AC-0009 | active | 株式会社大島組 / 〒943-0104 新潟県上越市鶴町52 |
| AC-0010 | active | 有限会社フジケン長崎 / 〒854-0072 長崎県諫早市永昌町５−２３ |
| AC-0011 | active | 起産建設株式会社 / 〒812-0041 福岡県福岡市博多区吉塚4丁目9-31 |
| AC-0012 | active | 株式会社ヒカリ / 〒763-0085 香川県丸亀市飯野町東分592-1 |
| AC-0013 | active | 宮川興業株式会社 / 広島県広島市安佐南区山本6丁目地内 |
| AC-0014 | demo | レンタルのニッケン / 滋賀県近江八幡市。5面。本番端末へ登録しない |
| AC-0015 | active | 井原工業株式会社 / 愛媛県四国中央市川之江 |
| AC-0016 | active | IHI瀧上特定建設工事共同企業体 / 兵庫県神戸市東灘区 |
| AC-0017 | active | 株式会社ヒカリ / 〒763-0024 香川県丸亀市塩飽町48-1 |
| AC-0018 | active | 五洋建設 / 〒142-0051 東京都品川区平塚３-９-１ |
| AC-0019 | active | 戸田建設 / 滋賀県東近江市東沖野丁目４－１ E3棟建設工事作業所 |
| AC-0020 | active | 株式会社森下組 / 奈良県奈良市 |
| AC-0021 | active | 大鉄工業株式会社 / 奈良県奈良市 奈良高架作業所 |
| AC-0022 | active | 松鶴建設株式会社 / 〒131-0031 東京都墨田区墨田4丁目12-8 |
| AC-0023 | active | 株式会社落合組 / 〒437-1524 静岡県菊川市大石（西嶺田） |
| AC-0024 | active | 川崎重工業株式会社 / 千葉県（中部作業所） |
| AC-0025 | active | 宇佐美工業株式会社 / 愛知県名古屋市・広域河川堀川浚渫工事 |
| AC-0026 | active | 株式会社日立プラントサービス / 広島県東広島市八本松町吉川2518。レンタルのニッケンから日立プラントサービスへ |
| AC-0027 | active | 株式会社カナモト / 〒983-0007 宮城県仙台市宮城野区仙台港北1丁目2番地の5。無償。5面 |
| AC-0028 | active | 日揮株式会社 / 〒370-0503 群馬県邑楽郡千代田町赤岩くらかけ2716-1。5面 |
| AC-0029 | active | 志摩機械株式会社 / 〒624-0951 京都府舞鶴市字上福井117番地。4面 |
| AC-0033 | active | 山陽工業株式会社 / 西広島バイパス国泰寺高架橋（広島市中区東千田町1丁目）。4面。仙台銘板 |
| AC-0034 | active | 昭和土木株式会社 / 潮凪橋改良工事（その5）（名古屋市港区）。4面。窓口は仙台銘板の石黒 |
| AC-0035 | active | 株式会社ノバック / 兵庫県姫路市北条1丁目92番地。4面。窓口はレンタルのニッケン姫路営業所の清明太郎 |
| AC-0036 | active | 株式会社淺沼組 / 愛知県一宮市。4面。小牧のAC-0008とは別 |
| AC-0038 | active | 西松建設株式会社 / 大阪府枚方市。4面 |
| AC-0039 | active | 株式会社安藤・間 / 大阪市大正区南恩加島7-1-22 クボタ大正工場内。4面 |
| AC-0041 | active | 株式会社フジタ / 東広島市八本松町吉川 旧みずほゴルフカントリー。4面。地点名は八本松。末尾ロゴは白地 |
| AC-0042 | active | 塩浜工業株式会社 / 愛知県東海市名和町四番割 ＧＬＰ名和物流倉庫。4面。淺沼組のAC-0008とは別。時刻下帯は横ロゴ、末尾はマーク。近隣挨拶は共通ポスターを2周 |

発行済み ID は再利用しない。追加するときは `sites/_template.json` を新しい番号へ複製する。環境クラウドの騒音・振動がある案件は `sites/_template-ssc.json` を複製し、地点と `edamSsc.idNum` を入れる。デモは別番号で `status: demo` とし、`demoSites` にだけ入れる。`?demo=1` は演出で、外してもその番号は本番にならない。

## テスト

```
node tests/alert-cube-core.test.js
node tests/foundation.test.js
node tests/data-flow.test.js
node tests/visual-live.js http://127.0.0.1:3200
```

## プレビュー用 GitHub Pages（現行本番ではない）

端末の本番URLはまだ差し替えない。

- リポジトリ: https://github.com/digital-signage-led/alert-cube-candidate
- AC-0001: https://digital-signage-led.github.io/alert-cube-candidate/ （4面）
- AC-0001: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0001 （4面）
- AC-0001 5面: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0001&layout=640
- AC-0002: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0002
- AC-0003: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0003
- AC-0004: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0004
- AC-0005: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0005&demo=1
- AC-0006: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0006
- AC-0007: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0007
- AC-0008: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0008
- AC-0009: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0009
- AC-0010: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0010
- AC-0011: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0011
- AC-0012: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0012
- AC-0013: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0013 （端末はこのURLだけを開く。現地センサーは GitHub が10分ごとに更新し、端末が自分で読む）
- AC-0014: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0014
- AC-0015: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0015
- AC-0016: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0016
- AC-0017: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0017
- AC-0018: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0018
- AC-0019: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0019
- AC-0020: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0020
- AC-0021: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0021
- AC-0022: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0022
- AC-0023: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0023
- AC-0024: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0024
- AC-0025: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0025
- AC-0026: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0026
- AC-0027: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0027
- AC-0028: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0028
- AC-0029: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0029
- AC-0033: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0033 （山陽工業 西広島バイパス。4面）
- AC-0034: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0034 （昭和土木 潮凪橋改良工事。4面）
- AC-0035: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0035 （ノバック 姫路市。4面）
- AC-0036: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0036 （淺沼組 一宮市。4面）
- AC-0038: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0038 （西松建設 枚方市。4面）
- AC-0039: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0039 （安藤ハザマ クボタ大正工場。4面）
- AC-0041: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0041 （フジタ 旧みずほゴルフ。4面）
- AC-0042: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0042 （塩浜工業 東海市・ＧＬＰ名和。4面）
- DM-0004: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0004 （インテックス大阪 展示会。レンタルのニッケン。5面。本番端末へ登録しない）
- DM-0008: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0008 （短時間予報。本番端末へ登録しない）
- DM-0015: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0015&layout512=1&native640=0 （新しい見出しを2件。画面にはNHKニュースと書かない。パソコンでは画面いっぱいに拡大。本番端末へ登録しない）
- DM-0017: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0017&native640=1 （ドトキューブ。5面。本番端末へ登録しない）
- DM-0018: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0018 （ノバック 姫路市。4面。本番端末へ登録しない）
- DM-0018: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0018 （ノバック 姫路市。4面。本番端末へ登録しない）
- DM-0019: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0019 （季節の背景。行事は出さない。本番端末へ登録しない）
- DM-0020: https://digital-signage-led.github.io/alert-cube-candidate/?site=DM-0020 （行事の絵だけを流す。本番端末へ登録しない）
- AC-0000: https://digital-signage-led.github.io/alert-cube-candidate/?site=AC-0000
- コンテンツ一覧: https://digital-signage-led.github.io/alert-cube-candidate/contents/
