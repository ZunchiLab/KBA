# 共通データ契約 v1.0

更新：2026-10-07 JST。[共通仕様](common-spec.md)のデータ項目と旧形式の対応表。

**本書は新規実装の契約。10/8の地方新規予想から予想形式を採用。既存JSONは変換していない。** 旧原本を保持し、アダプターの出力を別ファイルとして保存する。欠損は `null`、未確認は明示した状態で扱い、0や推定値で埋めない。地方結果は当面旧 `schema_version: 1` のままとし、共通結果形式や真の返還精算とは区別する。

## 1. 識別子・日時・出典

| 項目 | 契約 |
|---|---|
| `authority` | `jra` または `nar`。海外は別契約 |
| `date_jst` | `YYYY-MM-DD`、開催地の日付 |
| `venue_key` | 公式コードに対応する安定したキー。例 `tokyo`、`kyoto`、`sonoda`、`ooi` |
| `race_uid` | `authority-date_jst-venue_key-r番号`。例 `nar-2026-10-07-ooi-r11` |
| `official_race_id` | 取得元が確認できる識別子。未取得は `null`。netkeibaのIDを無条件に公式IDと呼ばない |
| `source_race_id` | サイト名・そのサイトのIDをセットで保持 |
| 日時 | オフセット付きISO 8601。取得・固定・公開・購入確認を別項目へ。画面はJSTで表示 |
| `source` | `provider`、`url`、`retrieved_at`、`raw_sha256`、`raw_file`、`encoding` |
| 原文ハッシュ | 受信した元バイト列を保存してSHA-256。デコードや改行変換後のファイルとは区別 |
| 予想の照合ハッシュ | UTF-8・BOMなし・改行LFで正規化。`hash_method: "utf8-no-bom-lf-sha256"`を記録 |

旧JRAの取得処理はCP932の受信バイト列に対するハッシュを記録し、保存HTMLはUTF-8へ変換している。**その保存HTMLのハッシュが旧 `source_hash` と同じだとは扱わない。** 新規取得では元バイト列を先に保存する。

## 2. 開催日の予想JSON

| 項目 | 内容 |
|---|---|
| `schema_version` | `kba.forecast/1` |
| `document_type` | `prediction`。開催後は別ファイルで `review` |
| `authority`, `date_jst` | 区分・開催日 |
| `forecast_version` | 公開予想の版。モデル版は `model_version` に分ける |
| `fixed_at` | 開催日ページの版を固定した時刻。レースごとの確認時刻を上書きしない |
| `phase` | `pre_race`、`remaining_races`、`post_event_presentation`。結果後の再構成を事前予想にしない |
| `venues` | `venue_key`、`label`、公式コードの対応 |
| `races` | 全予想対象レース。会場付き識別子・時刻を必ず持つ |
| `excluded_races` | 対象外Rとその理由。終了済み・見送り・出馬表不足を区別 |
| `budget` | `mode: "example"/"user_specified"`、1日上限、選択した本線の合計、会場配分 |
| `model` | モデル版・指数の定義・未学習／未校正・既知の制約 |
| `publication` | リポジトリ・ブランチ・公開先・原本ハッシュ。公開済みJSON自体のハッシュを自分自身へ入れない |

開催日の統合JSONが大きい場合は、`venues[].forecast_file` から会場別の固定JSONを参照するday manifestを置ける。その場合も元版・固定時刻・ハッシュを記録する。HTMLのタブを理由に、会場別の原本や取得時刻を捨てない。

### 各レース

- `race_uid`、`venue_key`、`race_no`、`official_race_id`、`source_race_id`。
- `name`、`class_text`、`surface`、`distance_m`、`start_at`、`weather`、`going`、`field_size_at_sale_start`。確認できないものは `null`。
- `fixed_at`、`source_checked_at`、`sources[]`、`model_version`。
- `analysis`：本線の展開・別展開、買う／見送る理由、信頼度の定義、波乱指数の定義。未校正の指数は確率にしない。
- `horses[]`：`number`、`frame`、`name`、`source_horse_id`、`jockey`、`status_at_snapshot`、`score`、`score_definition`、`rank`、`mark`、`reasons[]`、`risks[]`、`missing[]`、`evidence_refs[]`。
- JRAの勝・安定・上振れ・調教、地方の近走・転入・級などは、元の意味を保った `model_features` へ保存する。未検証の共通クラス点へ置き換えない。
- `bet_plans[]`：以下の買い目契約。
- `actual_purchase` は固定予想へ後付けしない。実購入記録は別データにする。

10/9の地方追加項目（互換の任意項目）：`analysis.win_view`・`place_view` は人手で記述した勝つ／圏内の説明、`win_candidates`・`place_candidates` は評価上の候補。`popular_compare` は保存時の単勝最小値との比較。`horses[].comparison` の `suitability`・`recency`・`last_actual_start`・`days_since_actual_start`・`position`・`roles`・`ticket_review` は全頭の比較と採否理由。`past[].full_name`・`additional_source` は省略競走名を補う公式原文で、元の `name` を保持する。

## 3. 買い目

### 券種の正規化

| `kind` | 画面名・旧形式の別名 | 数字の意味・順序 |
|---|---|---|
| `win` | 単勝 | 馬番1つ |
| `place` | 複勝 | 馬番1つ |
| `wide` | ワイド | 馬番2つ・順不同 |
| `quinella` | 馬連・馬複・馬連複・`umaren` | 馬番2つ・順不同 |
| `exacta` | 馬単・馬連単・`umatan` | 馬番2つ・1→2着 |
| `trio` | 三連複・3連複 | 馬番3つ・順不同 |
| `trifecta` | 三連単・3連単・`tierce` | 馬番3つ・1→2→3着 |
| `bracket_quinella` | 枠連・枠複・枠連複・`wakuren` | 枠番2つ・順不同。同枠の組合せもある |
| `bracket_exacta` | 枠単・枠連単 | 枠番2つ・着順指定。同枠の組合せもある |

`number_type` は `horse` / `bracket`。馬番用の「同じ番号を使わない」処理を枠式へ適用しない。WIN5は `legs[]` の5つの `race_uid` と候補馬を順番どおり保持する別商品で、単一レースの買い目へ混ぜない。

### プランと各点

| 項目 | 内容 |
|---|---|
| `plan_id` | レース内で一意 |
| `role` | `main` 本線、`alternative` 代案、`reference` 説明用 |
| `selected_for_example` | 例示の予算へ含める案か。別券種の全案を自動で加算しない |
| `kind`, `number_type`, `ordered` | 正規化した券種・番号種別・順序指定 |
| `method`, `groups` | `individual` / `box` / `formation` と元の候補群 |
| `tickets[]` | 重複除去済みの全点。各点の `numbers`・`example_stake_yen` |
| `points`, `maximum_example_yen` | 点数と全点購入時の金額例。券種を問わず再計算できる形 |
| `reason`, `stop_conditions[]` | 買う根拠・購入を止める条件 |
| 各点の `market` | `lower_odds`、`upper_odds`、`checked_at`、`source`。取得できなければ `null` |
| 各点の `minimum_odds` | 価格下限。設定がなければ `null` |
| 各点の `price_condition_at_snapshot` | 保存時に達成 `true`、不達成 `false`、比較不能 `null` |

価格条件達成は購入証明ではない。直前の取消・価格・馬場の再確認と、ユーザーの実購入記録を分けて扱う。

旧JRAには点ごとの保存価格や最低オッズがない。変換時に `true` や推測値を補完しない。旧JRAの券種ごとの掲載案は代案として保持し、どれが本線だったか未指定なら `selected_for_example: null` とする。

## 4. 結果JSON（会場別）

| 項目 | 内容 |
|---|---|
| `schema_version` | `kba.results/1` |
| `authority`, `date_jst`, `venue_key` | 固定予想の対象と照合 |
| `forecast_ref` | 公開ファイル・版・正規化SHA-256・ハッシュ方法 |
| `updated_at` | 結果データが変わった時刻 |
| `last_poll_at` | 最新の取得試行時刻。既知の公式確認時刻と区別 |
| `published_at` | 公開が確認できる場合の時刻。不明なら `null` |
| `races[]` | 下記のレース結果 |

各レースは `race_uid`、`status`、`official_confirmed`、`source`、`source_checked_at`、`rows_complete` を持つ。

- `rows[]`：`number`、`name`、`finish: integer/null`、`runner_status`、`official_status_text`、`time`、`margin`、`last_3f`、`final_popularity`、`final_win_odds`。
- `runner_status`：`finished` / `withdrawn` / `excluded` / `did_not_finish` / `disqualified` / `unknown`。元の表示文言を残す。
- `payouts[]`：`kind`、`number_type`、`numbers`、`yen_per_100`、`popularity`。同着の複数的中を全て保存する。
- `payouts_status`：券種別に `pending` / `partial` / `confirmed` / `not_offered`。JRAの新しい取得では通常8式別の全キーを記録する。`not_offered` は公式の発売なし明示または確認済み発売開始時頭数が根拠。現在の出走頭数や空欄だけで断定しない。払戻未掲載を0円として扱わない。
- `refunds[]`：公式で確認した券種・番号・返還率・理由・出典。`refund_status`が未確認なら返還判定を保留する。
- `refresh_error`：失敗した時刻・理由。以前の確定結果を消して `error` のみへ置き換えない。
- 非公式を使う場合は `official_confirmed: false` と情報源を明示し、公式確定の集計へ入れない。

速報で未掲載の馬は `finish: null`。不的中・取消・返還を推定しない。確定判定には対象馬の照合と必要な公式払戻・返還の確認を使う。

## 5. 購入記録

今後の取込用契約は `schema_version: "kba.purchases/1"`。固定予想と別ファイルにする。

- 記録：`id`、`recorded_at`、`authority`、`date_jst`、`venue_key`、`venue_label`、`race_uid`、`forecast_ref`。
- 状態：`planned` / `skipped` / `purchased`。`purchased` は `user_reported: true` など、申告記録だと分かる項目を保持する。
- 内容：`kind`、全点の `numbers` と `stake_yen`、点数、合計、価格確認時刻、各点の購入時価格（不明は `null`）、採否理由。
- 予算：レース上限・1日上限。予定金額と購入済み金額を区別する。
- 実結果：後から公式結果へ照合し、的中・不的中・返還・未確定、払戻・返還額・差引を別項目へ保存する。

**現在の補助ページは互換を保って `schema_version: 1` の端末記録を出力する。** 新規記録に `authority` と `field_size_at_sale_start` を追加。`date`、`venue`、`race`、日本語 `kind`、`tickets[].stake_yen`、`total_yen`、`checked_at_local`、`checked_at_timezone` を上記へ変換する取込処理は未実装。区分・固定予想へのリンクがない旧記録を自動推定で結び付けない。

## 6. 旧JSONからの対応表

| 共通項目 | 旧JRA（10/4） | 旧地方（10/7） |
|---|---|---|
| 開催日 | `target_date` | `date_jst` |
| 予想版・固定時刻 | ファイルの公開版／`model_version`、`generated_at` | `version`、`fixed_at` |
| レース | `races[].key`、`venue`、`no` | `races[].venue_key`、`race` |
| サイトのレースID | `race_id`はnetkeiba由来。出典付きで保持 | `baba_code`・日付・R、公式URL |
| 発走 | `time`に開催日とJSTを付加 | `start_at`または日付付き`start` |
| 馬番・印・順位 | `horses[].num`、`mark`、`rank` | `horses[].number`、`mark`、`rank` |
| 評価の根拠・懸念 | `reason[]`、`concern[]`、特徴・近走 | `reason`、`risk`、`past`、根拠ID |
| 指数 | `score/win/place/upside`と各定義 | `score`と`score_method` |
| 買い目 | `bets[].type/tickets/stake_each/points/cost` | `bets[].type/tickets[]/yen_per_ticket/points` |
| 価格 | 未取得は `null` | `tickets[].price/minimum_odds/price_condition_at_snapshot/source` |
| 結果のレース | `races`が`T1/K1`等をキーにした辞書 | 会場別JSONのレース一覧 |
| 結果の着順 | `horses[].num/finish/status` | `rows[].number/finish`等 |
| 公式払戻 | `payouts`辞書の英語券種→文字列組合せ→円 | `refunds`配列の日本語券種・組合せ・`yen_per_100` |
| 返還 | 旧`refund_notes`の一般文言を自動判定に使わない | `refunds`は払戻配列名。真の返還情報と区別して変換 |

JRAの `tierce` は三連単、地方の旧 `refunds` は**払戻金**。名称だけで意味を取り違えない。どちらも公式原文と対応を残す。

## 7. 導入時の記録

変換したファイルには `origin` として元ファイル・元版・元ハッシュ・変換処理の版・変換日時を残す。取得後・結果判明後の時刻を、元の予想固定時刻へ転記しない。

形式の変更は互換性を保って版を上げ、共通仕様と両チャットの参照指示も同時に更新する。ここにある項目の存在だけで、校正・取得・購入照合が実装済みだとは扱わない。

## 8. 2026-10-10追加：JRAの明示的比較と開催後レビュー

既存の `kba.forecast/1` の固定内容は変更しない。2026-10-11以降に作成するJRA予想の本線対象レースは `analysis.preflight_review` を追加する。詳細は [jra-next-review-checklist.md](jra-next-review-checklist.md)。

- `single_win_edge`：単勝本線の馬番、全有力相手の馬番、圏内安定性とは別の先着理由、採用馬と各相手の実際の根拠走ID。
- `exclusions[]`：除外馬、直接比較した採用馬、同基準の理由、双方の根拠走。指数保留の除外には `unknown_is_not_inferior_reason` も必要。記録不足なら本線を見送る。
- `scenario_checks[]`：`main` / `alternate` の買い目への対応 `keep` / `skip` / `replace`、理由、根拠走ID。説明だけで別案を購入済みへ変換しない。
- `fact_checks[]`：馬番・根拠走ID・実際のフィールド名・期待値。値の一致はその自由文全体の正しさや予測力の保証ではない。

開催後のJRAレビューは `kba.jra-review/1` / `document_type: review`。`forecast_fixed_at` と `reviewed_at` を分け、元の固定SHA、公開JSONの参照SHA、全頭の固定値と公式結果、掲載点と朝価格、仮想収支、同費用基準、診断、限界、改善の実装状態を保持する。実購入なしでは `actual_purchase: null`。元予想を結果後の評価へ書き換えない。

## 9. 的中を重視するフォーメーションの比較記録

2026-10-10の追加合意。次回の指定形式を検討するレースでは `analysis.formation_review` に以下を保存する。既存原本へ後付けしない。既存の指数・`rank`・`bet_plans`の意味を変えない追加項目であり、専用の描画・公開前ゲート・自動集計は未実装。

- `objective`：`hit_within_fixed_budget`。所定の点数・予算での的中を重視し、費用・回収も確認する作成方針。最適化済み確率の宣言ではない。
- `reviewed_at`：発走前の比較確認時刻。未確認は `null` と理由を残す。
- `plans[]`：券種 `kind`、検討した馬番の群 `groups`、`decision`（`main` / `alternative` / `skip` / `reference`）、`linked_plan_id`（採用案の `bet_plans[].plan_id`。見送り等で案がなければ `null`）、`reason`。群は着順ではなく券種の組合せ条件。実際の全点・金額・価格条件は対応する買い目に保存する。
- `plans[].role_reviews[]`：`number`、`role`（`top_two_axis` / `top_three_axis` / `counterpart`）、有力相手と直接比較した `compared_with`、`reason`、実際の根拠 `evidence_refs`。勝つ候補・総合順位とは別に記述する。
- `plans[].scenario_checks[]`：`main` / `alternate` の展開、同時好走を想定する馬と組合せ、その根拠と崩れる条件、案の採否。未校正指数から同時的中確率を生成しない。
- `plans[].excluded_combinations[]`：群の制限で外す組合せ `numbers`、残した点との比較 `reason`、`evidence_refs`。単なる順位が下位という説明で代替しない。通常の相手候補外の比較も残し、JRAでは既存 `preflight_review.exclusions` を併用する。
- `missing[]`：不足材料と、採否への影響。未確認を適性あり・安全な軸・価格達成へ変換しない。

検証用の従来順位・人気基準も同じ発走前スナップショットへ固定する。開催後は軸の捕捉と相手の同時捕捉、群の除外、的中・費用・払戻を分離。実購入・掲載案・新規の事後診断を混ぜない。判断手順は [betting-formations.md](betting-formations.md) を参照する。

## 10. 2026-10-11追加：相手枠の除外比較（JRA）

既存`kba.forecast/1`と固定原本は維持。10/12以降の新規JRA本線馬連・三連複では、`analysis.formation_review.plans[]`の当該`linked_plan_id`に`counterpart_exclusions[]`を追加する。対象は保存単勝上位4頭・条件戻り候補のうち、その券種の全買い目候補外の馬。

```json
{"number": 1, "compared_with": [12, 15], "reason": "当該相手枠を同じ条件・時点で比較した採否理由", "evidence_refs": ["除外馬の実際のrun_id", "相手12の実際のrun_id", "相手15の実際のrun_id"]}
```

数値は構造例であり次の購入案ではない。比較先は当該券種の採用馬だけとし、馬連の第一群2頭・三連複の軸1頭以外の採用相手を少なくとも1頭含める。参照は各馬の実際の根拠走を含める。`check_jra_forecast.py --strict`が不足を停止し、既存公開コマンドが呼び出す。意味・実力差・未来の的中はこの検査で保証しない。地方への同検査は未接続。

## 11. 2026-10-12追加：簡潔表示の指定

新規JRAは任意の `presentation` に `layout: compact-v1`、`default_race_mode: single`、`details_collapsed: true` を保存できる。描画はこの値で選択し、旧原本の契約を変更しない。全頭の印・比較指数・着順は選択レースで常時表示。全頭の根拠・採否・出典・予算例・各点価格は固定JSONに保持する。画面用JSONの縮小は固定JSONのデータ削除ではない。新馬の市場参考値・障害の暫定比較・指数保留の意味も維持する。

## 12. 2026-10-17：掲載戦歴の範囲と簡潔表示の初期選択

`horses[].history_audit` は `status`・`summary`・公式の `source`・`listed_races`・`same_surface_count`・`near_condition_count`・`exact_distance_count`・`scope` を保持する。確認範囲外の不存在を断定しない。10/17以降の本線レースでは全出走予定馬の有効な発走前確認記録を必須とし、strict公開ゲートが検査する。全文の意味・予測力の検査ではない。補足過去走は `supplemental: true` / `used_in_score: false` で、四走指数と区別する。

新規JRAの任意指定 `presentation.price_eligible_defaults: true` は、簡潔表示の仮プラン初期選択を保存価格の全点条件達成案に限る。`selected_for_example` は本線候補の記録を保持し、`budget.selected_main_yen` は全候補費用、`price_eligible_main_yen` は保存価格条件達成案の費用例。直前条件や実購入の達成を意味しない。旧版の初期選択を一律変更しない。

`comparison_baselines.plans[]` には同時刻の市場順・従来指数順を、各掲載案と同じ券種・形式・点数・金額で展開した比較用の全点・価格・下限・時刻・出典を保存できる。購入推奨へ合算しない。

## 13. 2026-10-18以降：本線ワイド相手・指数上位の降格

10/17の開催後検証から追加。既存の固定原本は変更しない。新規JRA本線ワイドでは `analysis.formation_review.plans[].counterpart_exclusions[]` に、朝単勝上位4頭・指数上位3頭・条件戻り候補のうち買い目全点の候補外馬を保存する。`number`・`compared_with`・`reason`・双方の実際の `evidence_refs` が必要。比較先は採用馬のみで、共通軸がある場合は少なくとも1頭の採用相手を含める。現行データでは全点共通の `analysis.trio[0]` または一意の全点共通馬を軸の対応に使う。新しい構成でこの対応が取れない場合は役割を明示して契約を確認する。

同じ日以降、本線レースの指数上位3頭を総合5位以下・順位保留にする場合、`analysis.preflight_review.rank_override_reviews[]` に `number`・`compared_with`・`reason`・双方の `evidence_refs` を保存する。比較先は総合上位4頭の別馬を少なくとも1頭。既定の「印・総合順位は今回条件と展開…」という定型文だけでは未完了。上位指数を自動採用する指示ではなく、降格の説明と参照を必須化する。

`check_jra_forecast.py --strict` を既存公開コマンドが呼び出し、不足なら停止。Python26件と合成JSONのCLI停止を確認。自由文の全意味・実力差・同時的中確率・収益・未来の改善効果は検証しない。指数の採点係数は変更していない。明日の実際の予想取得・作成・公開を自動で開始したものでもない。


## 2026-10-18追加：地方の指数と共通compact表示

2026-11-30以降の新規地方では `presentation.nar_live` と `presentation.live_trends` を有効にし、`horses[].role_indices` に `nar-role-relative-v1` を保存する。`first/second/top2/top3` の `value`（資料不足・対象外はnull）、`computed_at`、`input_cutoff_at`、`source`、`source_refs`、`components`（根拠走ID・日付・着順・頭数・着差・距離・馬場・級原文・重み・役割別寄与）、`omitted_runs`、`reliability_weight`、`method`、`reason` を記録する。`check_nar_forecast.py --strict` が発走前の計算時点と4値・根拠の再現を確認。従来の `score`、印、予想順位と別項目。

可変のNAR結果JSONは `races`（予想対象の着順・払戻）を維持し、`market[レース番号].snapshots` と `trend_races` を任意追加する。価格記録は取得・公式表示時刻、競走条件、全頭の単勝・状態・騎手・馬体重、本線の券種と組合せ別価格・下限・取得元を含む。`trend_races` は予想対象外の先行レースも含み、取得時刻が対象発走より前の公式確定結果だけを当日傾向に使う。これらの取得内容を固定JSONへ逆流させない。

10/19以降の新規地方は `presentation.layout: compact-v1` を必須とする。`default_race_mode: single`・`details_collapsed: true` を基本とし、JRA共通の描画・操作を利用。旧地方schema_version:1の結果は表示アダプターで変換し、原本を書き換えない。枠連複→枠連、馬連複→馬連、馬連単→馬単、枠連単→枠単の名称対応は、番号種別と着順指定を保持する。

- 総合印・`rank`は比較上の評価順位。`score`と独立し、順位から等間隔に変換した数値を能力指数へ用いない。
- 指数未算出は `score:null`、`score_method:not_computed`、未算出理由を `score_definition` へ。`model_rank`も未算出ならnull。未知をゼロ点・最下位へ自動配置しない。
- 計算した数値指数は `score_method`・`score_definition` と `score_evidence.formula`・`score_evidence.components[]` を保存。各成分は実在する `run_id`、`inputs`（入力・単位・補正）、`contribution`（寄与）を持ち、馬の `evidence_refs` へ接続する。採点式は開催前に固定し、今回2Rの結果へ合わせない。
- strict検査は記録・参照の有無を確認する。計算式全文の意味、他場の級換算、校正、予測精度、収益性の確認とは別。未知開催の改善を断定しない。
- `presentation.storage_namespace`は表示見本・反省の仮プランを原本の仮プランから分ける任意項目。購入履歴を削除・変更しない。
- 開催後の表示見本・レビューは `post_event_presentation` / `post_event_review` と明示し、元の固定予想・SHAを参照する。結果後に新しい事前予想版として公開しない。

2026/10/18の原本に保存されたscore値は保持し、能力指数ではないことを訂正注記へ保存。未算出表示は元の数値を再計算した意味ではない。

## 2026-10-26追加：JRAの印候補選定

`analysis.mark_selection`は`policy: field-size-v1`、`field_size_at_review`（取消/除外を除く）、`suggested_limit`、`marked_numbers`、`reviewed_at`、`reason`、`boundary_reviews[]`（`number/compared_with/reason/evidence_refs`）、`exception_reason`。全頭の`rank/score`と券種ごとの役割は独立して保持。印のない馬は`mark: 無印`、取消等は状態名を維持。選定時刻は固定以前・発走前。

次の新規JRAは[jra-mark-policy.md](jra-mark-policy.md)を参照し、公開前ゲートで記録・頭数・印・本線の一致と境界比較を検査。保存された目安は最適頭数・確率ではない。旧予想の固定項目へ追加しない。開催後の印数診断は`post_event_diagnostic`で、元の順位/印/買い目を変更しない。compact描画は記録があるJRAだけに印数と理由を表示する。

結果行の障害`average_1f`は公式見出し「平均1F」の秒数文字列（未掲載はnull等の元状態）。後3Fではないので`last_3f:null`と分離する。原文と確認時刻を保持し、能力指数・事前予想へ転記しない。


## 2026-10-31追加：4役割指標と3頭捕捉

11/1以降の新規JRAは[jra-role-indices.md](jra-role-indices.md)と[jra-mark-policy.md](jra-mark-policy.md)の10/31更新を読む。1着・2着ちょうど・連対（2着以内）・3着内の実績指数を別表示し、全指標で並べ替える。欠損削減は全掲載履歴→異馬場参考→明示した市場参考の順で確認し、未校正の数値を確率と呼ばない。印は少数化より上位3頭の捕捉を優先し、買い目の点数と範囲を分離。過去の印・スコア・買い目は不変。新指標の表示見本は開催後の計算であり、事前成績と混ぜない。

データは`horses[].role_indices`（version/calibrated/probability/computed_at/input_cutoff_at/method/label/reason/confidence/source_refs/components/omitted_runs/first.value/second.value/top2.value/top3.value）。各valueは0〜100または理由付きnull。市場参考の4値は役割未分離と明記。印は`analysis.mark_selection.policy: coverage-first-v2`と`coverage_review`に4役割候補、主/別展開、非保証、採否理由を発走前保存。新規公開のstrict検査へ接続済み。未知日の精度改善は未検証。


## 2026-10-31セルフレビュー：v2と判断の点検

現行はjra-role-relative-v2。定義は[jra-role-indices.md](jra-role-indices.md)。満点の過信を抑える相手比較・資料量補正を導入。市場値の4項目コピーを廃止し、保存単勝オッズへ分離。「~」をやめ、参考の種類と採点走数・資料量を表示する。独自比較が未解決な箇所を無理に埋めない。

8開催日193Rの事後比較で全般的優位性なし。指標は補助用途。新規JRAはanalysis.role_index_usage_review（mode=auxiliary_only、benchmark_edge_unproven=true、independent_comparison_reason）、有力な除外馬のbest_caseと採用相手のpeer_case、共通必須馬を含まない組合せのdependency_reviewsを保存。11/1以降のstrictへ接続。過去の固定印・旧指数・買い目・保存価格は不変。仕様・実装・形式検査と未来の効果は分ける。


## 2026-10-31 新馬の関連実績参考

`horses[].role_indices.method: debut_cohort_reference`、`estimator_version: jra-debut-cohort-v1`。親のversionはjra-role-relative-v2を維持し、4項目のvalueとreference、本人runs=0、matched_starters、weighted_sample_mass、effective_runs、reliability_weight、training_status、missing、target_card_source、components（observation_id/date/name/horse_id/sire/trainer/jockey/surface/distance_m/field/finish/matched_features/weight/residuals/card_source/result_source）を保存。入力のコーパスSHAは別保存。`analysis.debut_index_review`へ使用定義・入力時点・市場未使用・調教未採点を記録。対象日以前の同種馬場・時点付き確定資料だけを使用。資料なしは理由付き50で差を作らず、指標順の利用不可として事後集計。取得済み市場を4項目へコピーしない。詳細[jra-debut-indices.md](jra-debut-indices.md)。

## 2026-11-30 当日傾向ラベル
既存のmarket.final.revision（ない場合は期限内保存revision）のhorse_evidence[].factors[]を利用。field=style/jockey/frame/sideかつweight>0の場合だけ表示。group, starts, races, placed, expected_placed, difference, weight, calculated_atを根拠にする。後発結果から遡及再計算しない。新しいデータ項目はない。

追記：参考ラベルは新規保存項目ではなく、期限内公式確定成績・朝版の脚質／枠／騎手（保存snapshotの騎手を優先）から表示時算出。対象区分2R以上、頭数補正期待比1.08以上。予想補正の保存値を優先し重複なし。前提の期限・入力時刻制限は維持。

2026-11-30 単勝変動ラベル：朝版horses[].win / market_at と market[].snapshots[].runners[].win/status、checked_at の保存値を使用。新規保存項目なし。発走予定時刻を超えるスナップショットを除外、最新保存値のみ比較。価格の上昇・下落の方向を示し、支持確率の変動とは区別する。

## 2026-11-30 自動試行表示
既存のsimulationModelとhorse.simulation、朝版単勝/期限内market.snapshotを利用。新データ項目なし。入力時刻、馬番集合、価格、モデル版、方式、試行数をキーとしてブラウザ内キャッシュ。1万回の1・2・3着回数が各1万になることを確認。勝率等は未校正の試行値として区別する。

追記：autoRunの価格時刻priceAtと出走情報時刻runnerAtは独立。最新完全状態と同じ全頭statusの完全価格を選択。前回／朝版代用はpriceNote/statusNoteに明示。キャッシュキーに両noteも含む。発走6分前を超える取得は使用しない。
