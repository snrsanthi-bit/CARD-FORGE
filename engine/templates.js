// テンプレートデッキ（20枚、上から順にドロー）
import { F, A, AT, T } from './rules.js';

const rush = [F(1, { fx: 'abil' }), A('強襲', T('mill')), F(3, { fx: 'disc' }), A('強襲', T('mill')), A('連撃', T('mill', 2)), A('足止め', T('lock')), F(1), A('掘削', T('mill'), T('draw')), A('猛襲', T('mill', 3)), F(3, { fx: 'disc' }), A('連撃', T('mill', 2)), A('封印', T('lock', 1, { period: 'long' })), A('強襲', T('mill')), A('補給', T('draw', 2)), A('連撃', T('mill', 2)), F(1), A('猛襲', T('mill', 3)), A('強襲', T('mill')), A('足止め', T('lock')), A('連撃', T('mill', 2))];
const control = [F(2, { fx: 'abil' }), A('誘い', T('force')), F(3), A('掃除', T('gexile')), A('底なし', T('bexile', 3)), A('はたき落とし', T('hexile')), F(2, { fx: 'disc' }), A('底抜け', T('bexile')), A('押しつけ', T('force'), T('gexile')), F(3), A('はたき落とし', T('hexile')), A('底抜け', T('bexile', 2)), A('過剰供給', T('force', 2)), A('選別', T('gexile', 1, { sel: 'any' })), F(2, { adds: [3] }), A('一掃', T('hexile', 2)), A('氾濫', T('force', 3)), A('底抜け', T('bexile')), A('補給', T('draw', 2)), A('過剰供給', T('force', 2))];
const attrition = [F(1, { fx: 'abil' }), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile')), A('', T('mill', 2)), A('', T('hdisc')), F(1, { fx: 'disc' }), A('', T('gexile')), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile', 2)), A('', T('hdisc')), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill'), T('bexile')), A('', T('gexile', 1, { sel: 'any' })), F(2), A('', T('mill', 3)), A('', T('hdisc')), A('', T('bexile'))];
const mono = [F(1, { fx: 'abil' }), A('', T('mill')), F(1, { fx: 'disc' }), A('', T('mill')), A('', T('mill', 2)), A('', T('mill')), F(1, { fx: 'disc' }), A('', T('mill', 2)), A('', T('mill')), A('', T('mill', 3)), F(1), A('', T('mill', 2)), A('', T('mill')), A('', T('mill', 3)), F(1), A('', T('mill')), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill', 3)), A('', T('mill'))];

// 誘発（青）：「引く」で手札を溜め、「戻す」で山札を回復しながら、相手の番に攻撃されたら手札を払って撃ち返す
const R = t => ({ ...t, ret: true });
const trigger = [F(3, { fx: 'disc' }), A('', T('draw', 3)), F(3, { fx: 'abil' }), AT('', T('force', 2)), A('', R(T('force', 2))), F(3), A('', R(T('force', 2))), AT('', T('force')), A('', R(T('force', 2))), A('', T('draw', 3)), A('', R(T('force', 3))), AT('', T('force')), F(3, { fx: 'abil' }), AT('', T('force')), AT('', T('force', 3)), AT('', T('force', 2)), A('', T('draw', 2)), A('', T('force', 4)), AT('', T('force', 2)), A('', T('draw', 3))];

// 反射（青＋金）：「引く」で手札を溜めて構え、相手の攻撃を「反射」で跳ね返しながら、「引かせる」で削る
const reflect = [A('', T('refl')), F(4), A('', R(T('force', 2))), A('', T('force', 2)), F(3, { fx: 'abil' }), A('', T('force', 3)), A('', T('draw')), A('', R(T('force', 2))), A('', T('refl')), F(3, { fx: 'disc' }), A('', T('refl')), A('', T('draw', 2)), A('', R(T('force', 2))), A('', R(T('force', 2))), F(3, { fx: 'disc' }), A('', T('refl')), A('', T('draw')), A('', T('draw', 3)), F(4, { fx: 'disc' }), A('', T('refl'))];

// line：何をして勝つデッキか（デッキ一覧に出す一文）　face：一覧に出す代表カードの位置　first：初めての人に勧める
export const TEMPLATES = [
  { id: 't-rush', name: '速攻（赤＋青）', line: '毎ターン攻撃して相手の山札を削り、危ないときは相手の場を止めて逃げ切る', face: 8, first: true, cards: rush },
  { id: 't-control', name: 'コントロール（紫＋青）', line: '相手にたくさん引かせて山札を減らし、増えた手札は捨てさせる', face: 12, first: true, cards: control },
  { id: 't-attrition', name: '消耗戦（赤＋紫）', line: '山札を上と下の両方から減らし、相手の手札も奪って動けなくする', face: 14, cards: attrition },
  { id: 't-mono', name: '単色削り（赤）', line: '赤だけを使い、迷わず毎ターン山札を削る', face: 9, cards: mono },
  { id: 't-trigger', name: '誘発（青）', line: '手札をためて山札も回復しながら、相手の番に攻撃されたら撃ち返す', face: 3, first: true, cards: trigger },
  { id: 't-refl', name: '反射（青＋金）', line: '手札をためて構え、相手の攻撃を跳ね返しながら山札を引かせる', face: 0, cards: reflect },
];
export const templateById = id => TEMPLATES.find(t => t.id === id);
