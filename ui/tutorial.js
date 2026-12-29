// チュートリアル：台本どおりに進む「遊びながら覚える」3部構成。
// シャッフルしないので、山札の並びを決めておけば毎回同じ展開になる。
// 画面側（main.js）とは ctx を通してだけやり取りする。
import { T, F, A, AT } from '../engine/rules.js';
import { tryPlay, endTurn } from '../engine/game.js';

// あなたのデッキ（上から順に引く）。初期手札2枚＋1ターン目のドロー1枚に加えて、練習用に3枚（TUT_EXTRA）多く配る
//  1〜6枚目：1ターン目の手札（赤の場・二刀・強襲・猛襲・軽減の赤の場・強襲）
//  7枚目：3ターン目のドロー（強襲）／8枚目：相手に引かされる誘発（削る2。コストは強襲）／9枚目：5ターン目のドロー（赤の場。とどめのコスト）
export const TUT_EXTRA = 3;
export const TUT_P1 = [F(1), A('二刀', T('mill'), T('force')), A('強襲', T('mill')), A('猛襲', T('mill', 3)), F(1, { fx: 'disc' }), A('強襲', T('mill')), A('強襲', T('mill')), AT('誘発・連撃', T('mill', 2)),
  ...Array.from({ length: 12 }, () => F(1))];
// 練習相手のデッキ（11枚。5ターン目にちょうど削り切れる枚数）
export const TUT_P2 = [F(3), A('誘い', T('force')), F(3), ...Array.from({ length: 8 }, () => F(3))];

// 練習相手の台本：2ターン目は青の場を置くだけ、4ターン目は「誘い」（1枚引かせる）を使う
export function tutorialBot(g) {
  const p = g.ps[1];
  if (g.turn === 2 && !p.field.length) { const f = p.hand.find(c => c.type === 'field'); if (f) return tryPlay(g, 'hand', f.uid); }
  if (g.turn === 4) { const c = p.hand.find(c => c.name === '誘い'); if (c) return tryPlay(g, 'hand', c.uid); }
  return endTurn(g);
}

const inHand = (g, name) => g.ps[0].hand.some(c => c.name === name);
const inExile = (g, name) => g.ps[0].exile.some(c => c.name === name);

/**
 * 手順。
 *  title/text：説明。wait：相手の番などで待っている間の説明
 *  target(ctx)：光らせる要素（周りは暗くなる）　also()：一緒に明るく残す要素
 *  allow：操作してよいもの（play：使ってよいカード名と場所、pay：コストに選んでよいカード名、end：ターンエンド、trigger：誘発の判断）
 *  done(ctx)：満たしたら次へ。ないときは「次へ」ボタンで進む
 *  enter(ctx)：始めに一度だけ呼ばれる
 */
export const STEPS = [
  // ---- 第1部：対戦の基本 ----
  { part: 1, title: '勝ち方', view: 'play',
    text: '上が練習相手、下があなたです。大きな数字は「山札＝ライフ」。<b>相手の山札を0枚にしたら勝ち</b>です。自分の山札が0枚になったら負けです。',
    target: () => document.querySelector('.side.top .life') },
  { part: 1, title: '場のカードを置く', view: 'play',
    text: 'ターンの始めに1枚引きました。まず手札の<b>「赤の場」</b>を押して場に置きましょう。場のカードが<b>色</b>を出します。',
    target: c => c.cardEl('赤の場'), allow: { play: [['hand', '赤の場']] },
    done: ({ G }) => G.ps[0].field.some(f => f.card.name === '赤の場') },
  { part: 1, title: '攻撃カードを使う', view: 'play',
    text: '攻撃カードを使うには、右上の数字の枚数だけ<b>手札を墓地へ</b>送ります（コスト）。攻撃カードは<b>最低1</b>かかります。<b>「二刀」</b>を使い、コストには<b>「軽減の赤の場」</b>を選びましょう。青のテキストは、場に青がないので<b>不発</b>になります。',
    target: c => document.querySelector('.modal') ? c.pickEl('軽減の赤の場') : c.cardEl('二刀'), allow: { play: [['hand', '二刀']], pay: '軽減の赤の場' },
    done: ({ G }) => inExile(G, '二刀') },
  { part: 1, title: 'ログを見る', view: 'play',
    text: '対戦ログに「不発（色が足りない）」と出ています。相手の山札は1枚減りました。使ったカードは<b>除外</b>されます。',
    target: () => document.querySelector('.logpanel .entry'), enter: ({ S }) => { S.slog = true; } },
  { part: 1, title: '墓地のカードも使える', view: 'play',
    text: 'コストで払った「軽減の赤の場」は墓地に行きました。<b>墓地のカードは、手札と同じように使えます</b>（コストの支払いには使えません）。<b>効果の付いた場のカード</b>は、置くのに1かかります。墓地の<b>「軽減の赤の場」</b>を置き、コストには<b>「強襲」</b>を選びましょう。',
    target: c => document.querySelector('.modal') ? c.pickEl('強襲') : c.cardEl('軽減の赤の場', 'grave'), allow: { play: [['grave', '軽減の赤の場']], pay: '強襲' },
    done: ({ G }) => G.ps[0].field.length === 2 },
  { part: 1, title: 'ターンエンド', view: 'play',
    text: '<b>ターンエンド</b>を押しましょう。相手の番が終わると、またあなたの番です。',
    wait: '相手の番です。青の場を置いています…',
    target: () => document.querySelector('[data-a=end]'), allow: { end: true },
    done: ({ G }) => G.turn >= 3 && G.cur === 0 && !G.pending },
  { part: 1, title: '軽減で安く使う', view: 'play',
    text: '<b>「猛襲」</b>（3枚削る）を使いましょう。枚数を増やすほどコストは上がり、本当は2かかります。でも<b>軽減の赤の場</b>があるので、赤のカードは<b>1安く</b>なっています。コストには「強襲」を選びます。',
    target: c => document.querySelector('.modal') ? c.pickEl('強襲') : c.cardEl('猛襲'), allow: { play: [['hand', '猛襲']], pay: '強襲' },
    done: ({ G }) => inExile(G, '猛襲') },
  { part: 1, title: 'ターンエンド', view: 'play',
    text: '<b>ターンエンド</b>を押しましょう。今度は相手が何かしてきます。',
    wait: '相手の番です。相手が「誘い」（1枚引かせる）を使いました…',
    target: () => document.querySelector('[data-a=end]'), allow: { end: true },
    done: ({ G }) => G.pending && G.pending.kind === 'trigger' && G.pending.who === 0 },
  { part: 1, title: '誘発', view: 'play',
    text: '相手に引かされたカードは<b>誘発</b>付きでした。誘発は、<b>相手の番に、相手の効果で山札から離れた瞬間</b>（引かされた・削られた・除外された）に、<b>手札を1枚払って</b>使えます（3枚以上動かすテキストは2枚）。自分の番に引いたときは誘発しません。<b>「誘発で使う」</b>を押して、コストには<b>「強襲」</b>を選びましょう。',
    target: c => document.querySelector('.modal [data-a=trigY]') || c.pickEl('強襲'), allow: { trigger: true, pay: '強襲' },
    done: ({ G }) => inExile(G, '誘発・連撃') },
  { part: 1, title: 'とどめ', view: 'play',
    text: '相手の山札は残り1枚です。さっきコストで払った<b>「強襲」が墓地にあります</b>。墓地から使って削り切りましょう。コストには「赤の場」を選びます。',
    wait: '相手の番です…',
    target: c => document.querySelector('.modal') ? c.pickEl('赤の場') : c.cardEl('強襲', 'grave'), allow: { play: [['grave', '強襲']], pay: '赤の場' },
    done: ({ G }) => G.winner === 0 },
  { part: 1, title: '勝利！', view: 'play',
    text: 'おめでとうございます！ これで対戦の基本はおしまいです。<br>次は、自分のデッキを作ってみましょう。' },
  // ---- 第2部：デッキ編集 ----
  { part: 2, title: 'テンプレートを選ぶ', view: 'edit',
    text: '最初から作るのは大変なので、<b>テンプレート</b>を元にします。「編集するデッキ」から、好きな<b>テンプレート</b>を選びましょう。',
    target: () => document.querySelector('#ed-deck'),
    done: ({ S }) => S.edit.startsWith('t-') },
  { part: 2, title: 'コピーする', view: 'edit',
    text: 'テンプレートはそのままでは編集できません。<b>「コピーしてマイデッキにする」</b>を押しましょう。',
    target: () => document.querySelector('[data-a=copyDeck]'),
    enter: ({ S, lib }) => { S.tut.n = lib.mine.length; },
    done: ({ S, lib }) => lib.mine.length > S.tut.n && S.edit.startsWith('m-') },
  { part: 2, title: 'カードを変える', view: 'edit',
    text: '一覧から<b>攻撃カード</b>を選び、<b>動詞</b>や<b>枚数</b>を変えてみましょう。<b>名前とコスト</b>が自動で変わります。強くするほどコストが上がります。テキストには<b>「誘発」か「戻す」</b>のどちらかを、場のカードには<b>「軽減」か「能力」</b>のどちらかを付けられます。',
    target: () => document.querySelector('.pane[data-p=edit]') || document.querySelector('.slots'), // スマホは一覧と編集が別の画面
    also: () => document.querySelector('.pane[data-p=edit]') && document.querySelector('.slots')?.closest('.pane'), // PCは、選ぶ一覧も一緒に明るく残す
    enter: ({ S, edDeck }) => { S.page = 'list'; S.tut.snap = JSON.stringify(edDeck().cards); },
    done: ({ S, edDeck }) => JSON.stringify(edDeck().cards) !== S.tut.snap },
  { part: 2, title: '並び順', view: 'edit',
    text: 'デッキは<b>シャッフルしません</b>。上から順に引きます。<b>1〜2枚目は初期手札</b>です（誘発カードは、相手に削られたり引かされたりしたときに撃ち返せます）。選んだカードの↑↓で並べ替えてみましょう（PCならドラッグ、スマホなら「移動」でも動かせます）。',
    target: () => document.querySelector('.slots'),
    enter: ({ S, edDeck }) => { S.page = 'list'; S.tut.snap = JSON.stringify(edDeck().cards.map(c => c.name)); },
    done: ({ S, edDeck }) => JSON.stringify(edDeck().cards.map(c => c.name)) !== S.tut.snap },
  // ---- 第3部：共有 ----
  { part: 3, title: 'デッキを共有する', view: 'edit',
    text: '最後に、<b>「デッキコード・Xに投稿」</b>を押しましょう。',
    target: () => document.querySelector('[data-a=openM][data-v=share]'), enter: ({ S }) => { S.page = 'preview'; },
    done: ({ S }) => S.modal === 'share' },
  { part: 3, title: 'おしまい', view: 'edit',
    text: 'このURLを送ると、相手はあなたのデッキ（BOT）に挑めます。Xに投稿もできます。<br><b>デッキは20枚ちょうど</b>で対戦できます。ルールは「☰」、チュートリアルは「遊び方」からいつでも見直せます。' },
];
export const PART_NAMES = { 1: '対戦の基本', 2: 'デッキ編集', 3: '共有' };
