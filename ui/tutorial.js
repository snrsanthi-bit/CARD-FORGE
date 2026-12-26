// チュートリアル：台本どおりに進む「遊びながら覚える」3部構成。
// シャッフルしないので、山札の並びを決めておけば毎回同じ展開になる。
// 画面側（main.js）とは ctx を通してだけやり取りする。
import { T, F, A, AT } from '../engine/rules.js';
import { tryPlay, endTurn } from '../engine/game.js';

// あなたのデッキ（上から順に引く）
//  1〜2枚目：初期手札（赤の場・強襲）／3枚目：1ターン目のドロー（二刀）
//  4枚目：3ターン目（猛襲）／5枚目：相手に引かされる誘発（誘発・猛攻：削る4、誘発では半分の2枚）／6枚目：5ターン目（強襲）
export const TUT_P1 = [F(1), A('強襲', T('mill')), A('二刀', T('mill'), T('force')), A('猛襲', T('mill', 2)), AT('誘発・猛攻', T('mill', 4)), A('強襲', T('mill')),
  ...Array.from({ length: 14 }, () => F(1))];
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
 *  target(ctx)：光らせる要素
 *  allow：操作してよいもの（play：使ってよいカード名と場所、end：ターンエンド、trigger：誘発の判断）
 *  done(ctx)：満たしたら次へ。ないときは「次へ」ボタンで進む
 *  enter(ctx)：始めに一度だけ呼ばれる
 */
export const STEPS = [
  // ---- 第1部：対戦の基本 ----
  { part: 1, title: '勝ち方', view: 'play',
    text: '上が練習相手、下があなたです。大きな数字は「山札＝ライフ」。<b>相手の山札を0枚にしたら勝ち</b>です。自分の山札が0枚になったら負けです。',
    target: () => document.querySelector('.side.top .life') },
  { part: 1, title: '場のカードを置く', view: 'play',
    text: 'ターンの始めに1枚引きました。まず手札の<b>「赤の場」</b>をクリックして場に置きましょう。場のカードが<b>色</b>を出します。',
    target: c => c.cardEl('赤の場'), allow: { play: [['hand', '赤の場']] },
    done: ({ G }) => G.ps[0].field.some(f => f.card.name === '赤の場') },
  { part: 1, title: '攻撃カードを使う', view: 'play',
    text: '<b>「二刀」</b>を使いましょう。赤（削る）と青（引かせる）のテキストがありますが、場には赤しかありません。<b>色がないテキストは不発</b>になります。',
    target: c => c.cardEl('二刀'), allow: { play: [['hand', '二刀']] },
    done: ({ G }) => inExile(G, '二刀') },
  { part: 1, title: 'ログを見る', view: 'play',
    text: '右の対戦ログに「不発（色が足りない）」と出ています。相手の山札は1枚減りました。使ったカードは<b>除外</b>されます。',
    target: () => document.querySelector('.logpanel .entry') },
  { part: 1, title: 'ターンエンド', view: 'play',
    text: '<b>ターンエンド</b>を押しましょう。相手の番が終わると、またあなたの番です。',
    wait: '相手の番です。青の場を置いています…',
    target: () => document.querySelector('[data-a=end]'), allow: { end: true },
    done: ({ G }) => G.turn >= 3 && G.cur === 0 && !G.pending },
  { part: 1, title: 'コスト', view: 'play',
    text: '<b>「猛襲」</b>（2枚削る）を使いましょう。枚数を増やしたカードは<b>コスト</b>がかかります。コストは<b>手札を墓地へ送る枚数</b>です。右上の数字がコストです。',
    target: c => c.cardEl('猛襲'), allow: { play: [['hand', '猛襲']] },
    done: ({ G }) => inExile(G, '猛襲') },
  { part: 1, title: '墓地のカードも使える', view: 'play',
    text: 'コストで払った「強襲」は墓地に行きました。<b>墓地のカードは、もう一度使えます</b>（ただし、コストの支払いには使えません）。墓地の<b>「強襲」</b>を使いましょう。',
    target: c => c.cardEl('強襲', 'grave'), allow: { play: [['grave', '強襲']] },
    done: ({ G }) => inExile(G, '強襲') },
  { part: 1, title: 'ターンエンド', view: 'play',
    text: '<b>ターンエンド</b>を押しましょう。今度は相手が何かしてきます。',
    wait: '相手の番です。相手が「誘い」（1枚引かせる）を使いました…',
    target: () => document.querySelector('[data-a=end]'), allow: { end: true },
    done: ({ G }) => G.pending && G.pending.kind === 'trigger' && G.pending.who === 0 },
  { part: 1, title: '誘発', view: 'play',
    text: '相手に引かされたカードは<b>誘発</b>付きでした。誘発は、<b>相手の番に、相手の効果で山札から離れた瞬間</b>（引かされた・削られた・除外された）にコスト0で使えます。自分の番に引いたときは誘発しません。誘発で使うと、誘発を付けたテキストのうち1つだけが、<b>枚数半分</b>（切り上げ）で発動します。このカードは「削る4」なので、2枚削ります。<b>「誘発で使う」</b>を押しましょう。',
    target: () => document.querySelector('.modal [data-a=trigY]'), allow: { trigger: true },
    done: ({ G }) => inExile(G, '誘発・猛攻') },
  { part: 1, title: 'とどめ', view: 'play',
    text: '相手の山札は残り1枚です。<b>「強襲」</b>で削り切りましょう。',
    wait: '相手の番です…',
    target: c => c.cardEl('強襲'), allow: { play: [['hand', '強襲']] },
    done: ({ G }) => G.winner === 0 },
  { part: 1, title: '勝利！', view: 'play',
    text: 'おめでとうございます！ これで対戦の基本はおしまいです。<br>次は、自分のデッキを作ってみましょう。' },
  // ---- 第2部：デッキ編集 ----
  { part: 2, title: 'テンプレートを選ぶ', view: 'edit',
    text: '最初から作るのは大変なので、<b>テンプレート</b>を元にします。左上の「編集するデッキ」から、好きな<b>テンプレート</b>を選びましょう。',
    target: () => document.querySelector('#ed-deck'),
    done: ({ S }) => S.edit.startsWith('t-') },
  { part: 2, title: 'コピーする', view: 'edit',
    text: 'テンプレートはそのままでは編集できません。<b>「コピーしてマイデッキにする」</b>を押しましょう。',
    target: () => document.querySelector('[data-a=copyDeck]'),
    enter: ({ S, lib }) => { S.tut.n = lib.mine.length; },
    done: ({ S, lib }) => lib.mine.length > S.tut.n && S.edit.startsWith('m-') },
  { part: 2, title: 'カードを変える', view: 'edit',
    text: '左の一覧から<b>攻撃カード</b>を選び、真ん中で<b>動詞</b>や<b>枚数</b>を変えてみましょう。<b>名前とコスト</b>が自動で変わります。強くするほどコストが上がります。',
    target: () => document.querySelector('.builder .pane:nth-child(2)'),
    enter: ({ S, edDeck }) => { S.tut.snap = JSON.stringify(edDeck().cards); },
    done: ({ S, edDeck }) => JSON.stringify(edDeck().cards) !== S.tut.snap },
  { part: 2, title: '並び順', view: 'edit',
    text: 'デッキは<b>シャッフルしません</b>。上から順に引きます。<b>1〜2枚目は初期手札</b>です（誘発カードは、相手に削られたり引かされたりしたときに撃ち返せます）。カードをドラッグするか、↑↓で並べ替えてみましょう。',
    target: () => document.querySelector('.slots'),
    enter: ({ S, edDeck }) => { S.tut.snap = JSON.stringify(edDeck().cards.map(c => c.name)); },
    done: ({ S, edDeck }) => JSON.stringify(edDeck().cards.map(c => c.name)) !== S.tut.snap },
  // ---- 第3部：共有 ----
  { part: 3, title: 'デッキを共有する', view: 'edit',
    text: '最後に、<b>「デッキコード・Xに投稿」</b>を押しましょう。',
    target: () => document.querySelector('[data-a=openM][data-v=share]'),
    done: ({ S }) => S.modal === 'share' },
  { part: 3, title: 'おしまい', view: 'edit',
    text: 'このURLを送ると、相手はあなたのデッキ（BOT）に挑めます。Xに投稿もできます。<br><b>デッキは20枚ちょうど</b>で対戦できます。チュートリアルはヘッダーの「遊び方」からいつでも見直せます。' },
];
export const PART_NAMES = { 1: '対戦の基本', 2: 'デッキ編集', 3: '共有' };
