# カード編集ゲーム UI設計README（Google Stitch用）

プレイヤーが自分でカードのテキストを編集してデッキを組み、対戦するカードゲームのMVPです。
このREADMEは、UIデザインをGoogle Stitchで作るための仕様書です。末尾に、画面ごとにそのまま貼れる英語プロンプトがあります。

---

## 1. 作りたいもの

次の3画面と、対戦中のダイアログを作ります。

1. **デッキ編集画面**：20枚のデッキの並び順を組む
2. **カード編集画面**：1枚のカードのテキストを組み立てる
3. **対戦画面**：1台で2人分を操作する一人回し（ホットシート）

目的は**バランス調整のための試し遊び**です。見た目の派手さより、次の3つを優先してください。

- 盤面の状況（ライフ・使える色・コスト）が一目で分かる
- 1手にかかるクリック数が少ない
- 縦スクロールなしで盤面全体が見える（対戦画面）

## 2. 今のモックのUXの問題

| 問題 | 直したい方向 |
|---|---|
| 対戦画面が縦に長く、自分と相手の盤面を同時に見られない | 1画面に収まるプレイマット型のレイアウト |
| カードが大きく、手札や墓地が増えると折り返して崩れる | 小さいカード表示と、ホバーまたはタップで詳細を出す |
| すべてのカードに「使う」ボタンがあり、画面がうるさい | カードをクリック（またはドラッグ）で使う |
| 今の場の色で何が撃てるかが分かりにくい | 盤面に「使える色」のバーを常時表示し、撃てないテキストを薄くする |
| デッキの並び順をボタンの↑↓でしか変えられない | ドラッグで並べ替え、位置ごとの流れが見える縦のトラック |
| カード編集がドロップダウンだらけ | 動詞をチップで選び、枚数などはステッパーで増減 |

## 3. ルールの要約（UIに必要な分だけ）

### 色（＝役割）
| 色 | 役割 | 表示色の案 |
|---|---|---|
| 1 | 山札破壊 | 赤 #D8433B |
| 2 | 墓地破壊 | 紫 #8450C6 |
| 3 | 手札補充 | 青 #2A7AD6 |

MVP後に色4（墓地誘発）と色5（山札誘発）が増えます。色が5つになっても破綻しない表現にしてください。

### ゾーン
| ゾーン | 公開 | 内容 | UIで見せたいこと |
|---|---|---|---|
| 山札 | 非公開 | ライフ。0枚で負け | 残り枚数を一番大きく |
| 手札 | 非公開 | 使える。コストに使える | 枚数、撃てるかどうか |
| 墓地 | 公開 | 使える。コストには使えない | 古い順の並び。一番古い1枚は次のターン開始時に除外される |
| 除外 | 公開 | 使い終わったカード | 枚数だけ。中身は開けば見られる |
| 場 | 公開 | 色を出すカード。何枚でも置ける | 各色の数、止められているカード |

### カード
- **場のカード**：色を1つ出すだけ。オプションとして「何色としても使える」「ロックが効かない」を付けられる。
- **攻撃カード**：テキストを1つ以上持つ。各テキストの色は動詞で決まる。場に色が揃っているテキストだけ発動する（カード自体は色が足りなくても使える）。

### テキスト＝動詞＋修飾
| 動詞 | 色 | 処理 | 修飾 |
|---|---|---|---|
| 削る | 1 | 相手の山札の上から墓地へ | 枚数 |
| 除外する | 2 | 相手の墓地から除外 | 枚数、選び方（最も新しい／任意） |
| 山札の下を除外 | 2 | 相手の山札の下から除外 | 枚数 |
| 引く | 3 | 自分が引く | 枚数 |
| 引かせる | 3 | 相手に引かせる | 枚数 |
| 止める | 1＋3 | 相手の場のカード1枚を止める | 期間（このターン／相手の次のターン終了まで） |
| 捨てさせる | 2＋3 | 相手の手札からランダムに墓地へ | 枚数 |
| 除外させる | 1＋2 | 相手が選んだ手札を除外 | 枚数 |

### コスト
- コスト＝手札から墓地へ送る枚数。無編集のカードは0。
- テキストを1つ追加するごとに+1、修飾を強めるごとに+1（枚数+1、任意に選ぶ、期間を延ばす）。
- 対戦では、発動するテキストの分だけ払う。

### 名前
- 中身から自動で付く（例：三連削り、三連削り・長封じ、堅牢な万色の場）。自由記述にもできる。

### ターン
1枚ドロー（任意）→ 場のカードを置く（何枚でも）→ カードを使う → ターンエンド。勝利条件は相手の山札を0枚にすることだけ。

---

## 4. 画面仕様

### 4-1. デッキ編集画面
**目的**：20枚の並び順を設計する。上から順に引くので、「何ターン目あたりに何が来るか」が見えることが大事。

- 左：**デッキトラック**（縦の20スロット）
  - 各スロット：位置番号、色ドット、名前、コストバッジ
  - ドラッグで並べ替え。空きスロットにはプラスボタン
  - 位置の目安を区切りで表示（例：1〜2＝初期手札、3〜7＝序盤、8〜14＝中盤、15〜20＝終盤）
  - 上部に枚数（20/20）と、色ごとの枚数、場のカードと攻撃カードの比率
- 右：選んだカードの**カード編集パネル**（4-2）
- 上部：P1／P2のデッキ切り替えタブ、「対戦を始める」ボタン
- 補助：複製、削除、サンプルに戻す、JSONの書き出しと読み込み

### 4-2. カード編集パネル
**目的**：ドロップダウンを使わず、数タップでテキストを組み立てる。

- 種類の切り替え：場のカード／攻撃カード（セグメントボタン）
- 攻撃カードの場合、テキストごとに1つのブロック
  - **動詞の選択**：色ごとにグループ分けしたチップ（1色の動詞6つ、2色の動詞3つ）。2色の動詞には2色のドットを付ける
  - **修飾**：枚数はステッパー（1〜4）、選び方と期間はトグル
  - ブロックの右上にそのテキストのコスト内訳（例：テキスト追加+1・修飾+2＝3）
  - テキストの追加と削除
- 場のカードの場合：色を3つのスウォッチから選ぶ、オプション2つのトグル
- **名前**：自動の名前を表示。書き換えると自由記述になり、「自動に戻す」リンクが出る
- 右側または上部に**プレビュー**：対戦画面と同じカードコンポーネントを大きく表示
- 下部に合計コストを大きく表示

### 4-3. 対戦画面（ホットシート）
**目的**：1画面で両者の盤面を見ながら、少ないクリックで1ターンを回す。

- **レイアウト**：横長のプレイマット。上が相手（P2）、下が自分（P1）。手番の側を強調する
- 各プレイヤーのエリア
  - 山札：カードの束のイラストと、**残り枚数を大きく**（ライフ）
  - 使える色バー：各色の数（止められている場のカードは除く）
  - 場：小さい色カードを横に並べる。止められているカードはグレーにして期間を表示
  - 手札：扇形または横並び。自分の手番では撃てるカードが浮き上がり、撃てないテキストは薄い
  - 墓地：横並びで古い順。一番左（最も古い）に「次に除外」の印
  - 除外：枚数だけ。クリックで一覧
- **中央のアクションバー**：ターン数と手番、「1枚ドロー」「ターンエンド」「元に戻す」「最初から」
- **ログ**：右端の折りたたみパネル
- **切り替え**：手番でない側の手札を裏向きにするトグル
- **勝敗**：山札が0枚になったら勝敗をオーバーレイで表示

**カードを使う流れ**
1. 手札または墓地のカードをクリック
2. 発動できるテキストが2つ以上あれば → 発動するテキストを選ぶダイアログ
3. コストが1以上あれば → 手札から墓地へ送るカードを選ぶダイアログ
4. 対象を選ぶ効果があれば → 対象選択ダイアログ（止める、任意に選んで除外する、除外させる）

### 4-4. ダイアログ
| ダイアログ | 内容 | 操作 |
|---|---|---|
| 発動するテキストを選ぶ | テキストごとの行、色ドット、コスト。色が足りない行は無効 | トグルで選び、合計コストをライブ表示 |
| コストを払う | 手札（今使うカードを除く）を並べる。必要枚数の表示 | n枚選ぶと決定が有効になる。やめるも可 |
| 対象を選ぶ | 対象のゾーンのカードを並べる。誰が選ぶかを明記（除外させるは相手が選ぶ） | n枚選んで決定 |

---

## 5. カードコンポーネント

対戦画面とデッキ編集のプレビューで共通に使います。

- **サイズ**：対戦画面では小（幅およそ96〜110px）。ホバー・タップ・選択時に大きく
- **上辺**：色の帯（場のカードはその色、万色は3色のグラデーション、攻撃カードはテキストの色）
- **名前**と**コストバッジ**（0のときは非表示）
- **テキスト行**：色ドット＋処理の文
- **状態**
  - 通常
  - 撃てる（手番のとき、軽く浮かせる）
  - テキストの一部が撃てない（その行だけ薄く）
  - 止められている（グレー＋鍵のマーク＋期間）
  - 選択中（太い枠）
  - 裏向き（非公開の手札）

## 6. ビジュアルの方針

- 卓上のカードゲームらしさは、プレイマットの区画とカードの影程度で十分。装飾は控えめ
- 色1〜3は役割を表す大事な情報なので、他の装飾色とぶつからないようにする（背景は無彩色に近く）
- ライト／ダーク両対応
- 日本語UI。フォントは Zen Kaku Gothic New など読みやすいゴシック
- 主な画面幅：デスクトップ1440px。タブレット横（1024px）でも盤面が1画面に収まること

## 7. 今回の範囲外

オンライン対戦、アカウント、カードイラスト、アニメーション演出、誘発効果（色4・色5）、カウンター。

---

## 8. Stitchに貼るプロンプト（英語）

Stitchは1画面ずつ生成すると精度が上がるので、画面ごとに分けています。

### プロンプトA：対戦画面
```
Design a desktop (1440px wide) hotseat battle screen for a Japanese card game prototype. Japanese UI text, clean flat style, light theme with neutral background.

Layout: a horizontal play mat that fits on one screen without scrolling. Opponent (P2) area on top, player (P1) area at bottom, a slim action bar in the middle, and a collapsible log panel on the right edge. Highlight the active player's area.

Each player area contains:
- Deck pile with a very large remaining-count number labeled "山札（ライフ）" (this is the life total).
- A color availability bar showing counts of three colors: red (山札破壊), purple (墓地破壊), blue (手札補充).
- Field zone "場": small color-source cards in a row; locked cards are greyed with a lock icon and duration label.
- Hand zone "手札": compact cards in a fan; playable cards are slightly raised, unplayable text lines are faded. Opponent hand can be face-down.
- Graveyard zone "墓地（公開）": cards in a row ordered oldest to newest, the leftmost has a small "次に除外" tag.
- Exile count "除外" as a small badge.

Middle action bar: "ターン3・P1の番", buttons "1枚ドロー", "ターンエンド" (primary), "元に戻す", "最初から", and a toggle "相手の手札を隠す".

Cards are small (about 100px wide): a colored top stripe, card name, a cost badge in the corner, and 1-3 text lines each starting with colored dots, e.g. "● 相手の山札の上から2枚を墓地へ".
```

### プロンプトB：デッキ編集画面＋カード編集パネル
```
Design a desktop (1440px wide) deck builder screen for a Japanese card game where players write their own card text. Japanese UI text, clean flat style, light theme.

Left column: a vertical "deck track" of exactly 20 ordered slots (top card is drawn first). Each slot shows position number, colored dots, card name, and a cost badge, with a drag handle. Group the track with subtle dividers: 1-2 "初期手札", 3-7 "序盤", 8-14 "中盤", 15-20 "終盤". Above the track: tabs "P1のデッキ" / "P2のデッキ", a counter "20 / 20枚", and small stats of cards per color (red, purple, blue).

Right column: a card editor panel for the selected card.
- Segmented control: "場のカード" / "攻撃カード".
- For attack cards, one block per text line:
  - Verb chips grouped by color: red "削る"; purple "除外する", "山札の下を除外"; blue "引く", "引かせる"; two-color chips "止める" (red+blue), "捨てさせる" (purple+blue), "除外させる" (red+purple).
  - A stepper for count (1-4), toggles for "任意に選ぶ" and "次のターンまで" when relevant.
  - Cost breakdown at the top right of the block, e.g. "テキスト追加+1・修飾+2 = 3".
  - "テキストを追加" button.
- Name field showing an auto-generated name like "三連削り・長封じ", with a small "自動に戻す" link when edited.
- A large live preview of the card on the right side, and a big total cost "コスト 3（手札3枚を墓地へ）" at the bottom.
- Primary button "この2つのデッキで対戦を始める".
```

### プロンプトC：対戦中のダイアログ
```
Design three modal dialogs for a Japanese card game battle screen, same visual style as a clean flat light theme.

1. "発動するテキストを選ぶ": a list of the card's text lines as toggle rows, each with colored dots, the effect text, and its cost on the right. Rows whose colors are missing are disabled with the label "色が足りない". Live total "コスト：3（手札3枚を墓地へ）". Buttons "やめる" and "決定".

2. "コスト：手札から2枚選んで墓地へ": the player's hand cards (small cards) to select, a counter "選択 1 / 2", "決定" enabled only when the count is met, and "やめる".

3. "P2が手札から1枚選んで除外": target selection showing the target zone's cards, a clear label of who chooses ("選ぶ人：P2"), counter, and "決定".
```
