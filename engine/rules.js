// ルールの定義：色、動詞、コスト、命名規則。DOMにも対戦の状態にも触れない。

export const COL = { 1: '山札破壊', 2: '墓地破壊', 3: '手札補充', 4: 'カウンター' };
export const CJ = { 1: '赤', 2: '紫', 3: '青', 4: '金' }; // 4 は♦。今は反射だけが使う
export const HEX = { 1: '#D8433B', 2: '#8450C6', 3: '#2A7AD6', 4: '#D9A41F' };
export const TRIGGER_HEX = '#1B8A7A'; // 誘発の目印の色（場の色ではない）
// 場のカードが出せる色
export const COLORS = [1, 2, 3, 4];
// 誘発：攻撃カードに付けるキーワード。相手のターン中に、相手の効果で引かされたとき、その場で手札を払って使える（任意。2枚までのテキストは1枚、3枚以上は2枚）。
// 場の色の条件はない。中のテキストは場に色がある分だけ発動する。自分で使うときは、誘発を付けたテキスト1つにつきコスト+2

// コストの数値。UIの「コストの数値」から書き換えられる（Object.assignで中身を更新する）
export const DEF_CFG = { addText: 1, step: 1, anySel: 1, lockLong: 1, addColor: 1, resist: 1, trigger: 2, ret: 1, drawBase: 1, minAtk: 1, fieldFx: 1, fieldDisc: 1, decay: true, richAt: 4, richN: 3, rich: 1, reflPay: 1, reflStop: 1, trigPay: 1, trigBig: 3, trigPayBig: 2 };
export const cfg = { ...DEF_CFG };
export function setCfg(c) {
  const o = { ...DEF_CFG };
  for (const k in o) {
    if (c && typeof c[k] === typeof o[k] && (typeof o[k] !== 'number' || isFinite(c[k]))) o[k] = c[k];
  }
  Object.assign(cfg, o);
  return cfg;
}

// 動詞。colors は発動に必要な色、count/sel/period は付けられる修飾
export const VERBS = {
  mill:   { name: '削る',           colors: [1],    count: 1, d: t => `相手の山札の上から${t.n}枚を墓地へ` },
  gexile: { name: '除外する',       colors: [2],    count: 1, sel: 1, d: t => `相手の墓地から${t.sel === 'any' ? '選んだ' : '最も新しい'}${t.n}枚を除外` },
  bexile: { name: '山札の下を除外', colors: [2],    count: 1, d: t => `相手の山札の下から${t.n}枚を除外` },
  draw:   { name: '引く',           colors: [3],    count: 1, d: t => `自分の山札から${t.n}枚引く` },
  force:  { name: '引かせる',       colors: [3],    count: 1, d: t => `相手に山札から${t.n}枚引かせる${t.rich ? `。自分の手札が${cfg.richAt}枚以上なら${t.n + cfg.richN}枚` : ''}` },
  lock:   { name: '止める',         colors: [1, 3], period: 1, d: t => `相手の場の1枚を${t.period === 'long' ? '相手の次のターン終了まで' : 'このターンの間'}止める` },
  hdisc:  { name: '捨てさせる',     colors: [1, 2], count: 1, d: t => `相手の手札からランダムに${t.n}枚を墓地へ` },
  hexile: { name: '除外させる',     colors: [2, 3], count: 1, d: t => `相手が選んだ手札${t.n}枚を除外` },
  // 拾う：コストは引くと同じ
  back:   { name: '拾う',           colors: [3],    count: 1, d: t => `自分の除外から最も新しい${t.n}枚を手札へ` },
  // 反射：自分の番には使えない。場に♦がいる。相手が攻撃カードを使ったとき、手札から使う（コストは reflPay）
  refl:   { name: '反射',           colors: [4],    hand: true, d: t => '相手の攻撃カードのテキスト1つを跳ね返す' + (t && t.stop ? '。そのあと、相手のターンを終わらせる' : '') },
};

// 場のカードに付けられる効果（fx）。付けられるのは1つだけ。付けなければノーマル（色を出すだけ）
//   軽減（disc）：基本の色を使う攻撃カードのコストが-1／能力（abil）：自分のターン開始時に、基本の色ごとの効果
//   同じ色の同じ効果は重ならない。止められている場は、色も効果も働かない。色を足しても、効果は基本の色のものだけ
export const FIELD_FX = { disc: '軽減', abil: '能力', guard: '守り' };
// その色の場に付けられる効果。青に軽減はない（「引く」が安くなると手札が増え続け、先攻1ターン目に勝ててしまう。除外の枚数で条件を付けても止まらなかった）
// ♦の能力はまだ決めていないので、軽減だけ
export const fxFor = k => ({ 3: ['abil', 'guard'], 4: ['disc'] })[k] || ['disc', 'abil'];
export const ABIL = {
  1: '相手の山札の上から1枚を墓地へ',
  2: '相手の墓地の一番古い1枚を除外（墓地が空なら、山札の下から1枚を除外）',
  3: '1枚多く引く',
};
// 盤面の小さいカードに書く短い文（詳しい文は fxText）
export const ABIL_SHORT = { 1: '毎ターン山札を1枚削る', 2: '毎ターン墓地か山札の下を除外', 3: '毎ターン1枚多く引く' };
export const fxText = c => c.fx === 'disc' ? `${CJ[c.color]}を使うカードが${cfg.fieldDisc}安い` : c.fx === 'abil' ? `自分のターン開始時、${ABIL[c.color]}` : c.fx === 'guard' ? '相手のターンに、相手の攻撃カード1枚を防げる。防いだ場は、次の自分のターン開始まで止まる' : '';

// テキストに付けるキーワード。1つのテキストに付けられるのは1つだけ（反射の「ターン終了」は別）
//   誘発（trig）：相手のターン中に相手の効果で山札から離れたとき、手札を払って使える（枚数が trigBig 未満なら trigPay 枚、以上なら trigPayBig 枚）。発動するのは誘発テキスト1つ
//   戻す（ret）：そのテキストで実際に動かした枚数だけ、自分の除外から山札の下へ（新しい順）。山札はライフなので回復になる。枚数のない「止める」には付けられない
// 誘発で使うときに払う手札の枚数。大きいテキストを安く撃ち返せないように、枚数で分ける
export const trigPayOf = t => (t.n || 1) >= cfg.trigBig ? cfg.trigPayBig : cfg.trigPay;
// 反射のカードか。反射は単独のカードで、ほかのテキストやキーワードとは組み合わせられない
// （付けるだけならタダなので、混ぜられると全部のカードに付けるのが得になってしまう）
export const isRefl = c => !!c && c.type === 'atk' && (c.texts || []).some(t => t.v === 'refl');
// 跳ね返せるテキストか。「引く」「拾う」のような自分向けの効果は跳ね返せない
export const canRefl = t => !['draw', 'back', 'refl'].includes(t.v);
// 反射に付けられるキーワード「ターン終了」（stop）：跳ね返したカードの処理が全部終わったら、相手のターンが終わる
export const isStop = c => isRefl(c) && c.texts.some(t => t.stop);
// 反射のコスト：何枚の効果を返しても同じ。ターン終了つきは+1
export const reflPay = stop => cfg.reflPay + (stop ? cfg.reflStop : 0);
export const canRet = t => !!VERBS[t.v].count;
// 潤沢（rich）：使う人の手札が richAt 枚以上なら、枚数が richN 増える。数えるのは、コストを払って効果が出るとき。今は「引かせる」だけに付けられる
export const canRich = t => t.v === 'force';
export const amount = (t, hand) => (t.n || 1) + (t.rich && hand >= cfg.richAt ? cfg.richN : 0);

// ---- コスト（＝手札から墓地へ送る枚数。攻撃カードは最低1、場のカードは0から） ----
export const tReq = t => VERBS[t.v].colors;
export function tUp(t) {
  const v = VERBS[t.v];
  let s = 0;
  if (v.count) s += ((t.n || 1) - 1) * cfg.step;
  if (t.v === 'draw' || t.v === 'back') s += cfg.drawBase; // 引くは手札が増えるぶん重い（0だと墓地から回し続けて1ターンで勝ててしまう）
  if (v.sel && t.sel === 'any') s += cfg.anySel;
  if (v.period && t.period === 'long') s += cfg.lockLong;
  return s;
}
export const tCost = t => tUp(t);
// idx：発動するテキストの番号。2つ目からはテキスト追加分もかかる
// 場のカードの色：基本の1色＋足した色。場にある間、全部の色を同時に出す
export const fieldColors = c => [...new Set([c.color, ...(c.adds || [])])].filter(k => COLORS.includes(k));
// 自分で使うときは、発動するテキストのうち誘発1つにつき+2、戻す1つにつき+1。誘発で使うときはこの計算をせず、trigPayOf の枚数
// costOf は最低コストを当てはめる前の値（場の軽減を引いてから最低1にするため）。表示や支払いには cCost／costP を使う
// 場のカード：効果（軽減か能力）を付けると+1。色を1色足すごとに+1（コストを払って1枚で済ませるか、タダで2枚置くかの選択）
export const costOf = (c, idx) => c.type === 'field'
  ? (fieldColors(c).length - 1) * cfg.addColor + (c.resist ? cfg.resist : 0) + (c.fx ? cfg.fieldFx : 0)
  : idx.reduce((a, i) => a + tCost(c.texts[i]), 0) + Math.max(0, idx.length - 1) * cfg.addText + idx.filter(i => c.texts[i].trig).length * cfg.trigger + idx.filter(i => c.texts[i].ret).length * cfg.ret + idx.filter(i => c.texts[i].rich).length * cfg.rich;
export const cCost = c => { const k = costOf(c, (c.texts || []).map((_, i) => i)); return c.type === 'field' ? k : Math.max(cfg.minAtk, k); };

// ---- 命名規則 ----
// 攻撃カード：テキストごとに「枚数＋選び＋長＋動詞の名詞形」を「・」でつなぐ
// 場のカード：「（軽減の／能力の）（堅牢な）赤／紫／青の場」。色を足したら「赤青の場」のように並べる
export const NW = { mill: '削り', gexile: '墓掃き', bexile: '底抜き', draw: '補給', force: '押し付け', lock: '封じ', hdisc: '払い落とし', hexile: '剥ぎ取り', refl: '反射', back: '拾い' };
const NN = { 2: '二連', 3: '三連', 4: '四連' };
export function autoName(c) {
  if (c.type === 'field') return (c.fx ? FIELD_FX[c.fx] + 'の' : '') + (c.resist ? '堅牢な' : '') + fieldColors(c).map(k => CJ[k]).join('') + 'の場';
  return (c.trigger ? '誘発・' : '') + (c.texts || []).map(t => {
    const V = VERBS[t.v];
    return (t.rich ? '潤沢' : '') + (V.count && NN[t.n] || '') + (V.sel && t.sel === 'any' ? '選び' : '') + (V.period && t.period === 'long' ? '長' : '') + NW[t.v] + (t.ret ? '回収' : t.stop ? '・終了' : '');
  }).join('・') || '白紙';
}
export const sync = c => { if (c && c.type === 'atk') c.trigger = (c.texts || []).some(t => t.trig); if (c && c.auto) c.name = autoName(c); return c; };

// ---- デッキ ----
export const DECK_SIZE = 20;
// 対戦に使えないデッキなら理由を返す（使えるなら null）
export const deckProblem = cards => cards.length !== DECK_SIZE ? `${cards.length}枚です（${DECK_SIZE}枚ちょうどにしてください）` : null;

// ---- カードを作る ----
export const T = (v, n = 1, o = {}) => ({ v, n, sel: o.sel || 'new', period: o.period || 'short' });
export const F = (color, o = {}) => sync({ type: 'field', name: o.name || '', auto: !o.name, color, adds: (o.adds || []).filter(k => k !== color), resist: !!o.resist, ...(FIELD_FX[o.fx] ? { fx: o.fx } : {}), texts: [] });
export const A = (name, ...texts) => sync({ type: 'atk', name: name || '', auto: !name, color: 1, adds: [], resist: false, trigger: false, texts });
// 誘発付きのカード
// 誘発付き：渡したテキスト全部に誘発を付ける。一部だけなら T(...) に { trig: true } を付けたものを A に渡す
export const AT = (name, ...texts) => A(name, ...texts.map(t => ({ ...t, trig: true })));

// 外から来たカード（JSON読み込みなど）を正しい形に直す
export function normalizeCard(c) {
  c = { ...c };
  c.type = c.type === 'field' ? 'field' : 'atk';
  // 誘発はテキストごと。旧形式（カードに誘発）は、全テキストに誘発が付いたものとして読む
  const anyTrig = (c.texts || []).some(t => t && t.trig), oldTrig = c.type !== 'field' && !anyTrig && !!c.trigger;
  const stop = (c.texts || []).some(t => t && t.v === 'refl' && t.stop);
  // 旧形式の動詞「戻す」（墓地→山札）はなくなったので、同じ青で枚数も同じ「引く」に置き換える
  c.texts = (c.texts || []).map(t => t && t.v === 'recycle' ? { ...t, v: 'draw' } : t).filter(t => t && VERBS[t.v]).map(t => ({ ...T(t.v, Math.min(4, Math.max(1, +t.n || 1)), t), ...((anyTrig ? t.trig : oldTrig) ? { trig: true } : t.ret && canRet(t) ? { ret: true } : t.rich && canRich(t) ? { rich: true } : {}) }));
  if (c.type === 'atk' && !c.texts.length) c.texts = [T('mill')];
  if (isRefl(c)) c.texts = [{ ...T('refl'), ...(stop ? { stop: true } : {}) }];
  c.color = COLORS.includes(+c.color) ? +c.color : 1;
  // 旧形式の「何色としても使える」は、残りの色を全部足したものとして読み込む
  c.adds = c.rainbow ? [1, 2, 3].filter(k => k !== c.color) : (Array.isArray(c.adds) ? c.adds.map(Number).filter(k => COLORS.includes(k) && k !== c.color) : []);
  delete c.rainbow;
  c.resist = !!c.resist;
  if (c.type !== 'field' || !fxFor(c.color).includes(c.fx)) delete c.fx; // 効果のない場（以前のデッキも）はノーマル
  if (c.type === 'atk') c.trigger = c.texts.some(t => t.trig); else delete c.trigger;
  if (c.key !== true) delete c.key; // キーカードの印（デッキ一覧に出す。ルールには関係しない）
  c.auto = !!c.auto;
  c.name = String(c.name || '').slice(0, 30);
  if (!c.name) c.auto = true;
  delete c.uid;
  return sync(c);
}
