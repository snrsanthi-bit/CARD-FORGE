// テンプレートデッキ（20枚、上から順にドロー）
import { F, A, AT, T } from './rules.js';

const R = t => ({ ...t, ret: true }); // 戻す
const rush = [F(1, { fx: 'abil' }), F(3), F(3, { fx: 'abil' }), A('', T('mill', 3)), A('', T('mill', 3)), A('', T('mill', 2)), F(3), A('', T('mill', 2)), A('', R(T('mill'))), A('', T('force', 2)), A('', T('lock', 1, { period: 'long' }), T('lock')), A('', T('mill', 2)), F(3), A('', T('mill', 3), T('lock')), F(3, { adds: [1] }), A('', T('draw')), A('', T('lock')), A('', T('mill', 3)), A('', T('mill')), A('', T('mill', 3))];
const control = [F(2, { fx: 'abil' }), A('', T('force')), F(3), A('', T('gexile')), A('', T('bexile', 3)), A('', T('hexile')), F(2, { fx: 'disc' }), A('', T('bexile')), A('', T('force'), T('gexile')), F(3), A('', T('hexile')), A('', T('bexile', 2)), A('', T('force', 2)), A('', T('gexile', 1, { sel: 'any' })), F(2, { adds: [3] }), A('', T('hexile', 2)), A('', T('force', 3)), A('', T('bexile')), A('', T('draw', 2)), A('', T('force', 2))];
const attrition = [F(1, { fx: 'abil' }), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile')), A('', T('mill', 2)), A('', T('hdisc')), F(1, { fx: 'disc' }), A('', T('gexile')), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile', 2)), A('', T('hdisc')), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill'), T('bexile')), A('', T('gexile', 1, { sel: 'any' })), F(2), A('', T('mill', 3)), A('', T('hdisc')), A('', T('bexile'))];
const mono = [F(1, { fx: 'disc' }), A('', T('mill', 2)), F(1), A('', T('mill', 2)), A('', T('mill', 2)), A('', T('mill', 3)), F(1, { fx: 'disc' }), A('', T('mill', 3)), A('', T('mill', 3)), A('', T('mill', 2)), A('', T('mill')), F(1), A('', T('mill')), F(1, { fx: 'disc' }), A('', T('mill', 2)), A('', T('mill')), A('', R(T('mill', 2))), F(1, { fx: 'abil' }), A('', T('mill', 3)), A('', T('mill', 3))];

// カウンター（青＋金）：「引く」で手札を溜めて構え、相手の番に「誘発」と「反射」で撃ち返す。「戻す」で山札も回復する
const trigger = [F(4, { adds: [3] }), A('', T('refl')), A('', T('refl')), A('', T('draw', 3)), A('', T('draw', 2)), A('', T('refl')), A('', T('back', 3)), F(3), AT('', T('back', 2)), A('', T('refl')), AT('', T('back', 2)), AT('', T('force', 2)), AT('', T('force', 4)), A('', T('force', 2)), AT('', T('back', 2)), AT('', T('force', 3)), A('', T('force', 2)), A('', T('force', 3)), A('', T('draw', 2)), A('', R(T('force', 2)))];

// 反射（青＋金）：「引く」で手札を溜めて構え、相手の攻撃を「反射」で跳ね返しながら、「引かせる」で削る
const reflect = [A('', T('back', 2)), A('', T('back', 2)), A('', T('back')), A('', T('draw', 2)), A('', T('refl')), A('', T('refl')), A('', T('back', 2)), A('', T('refl')), F(3, { adds: [4] }), A('', T('refl')), A('', T('refl')), A('', T('refl')), A('', T('refl')), A('', T('force', 2)), A('', T('back')), A('', T('force', 2)), A('', T('refl')), F(3), A('', T('force', 3)), A('', T('back', 4))];

// line：何をして勝つデッキか（デッキ一覧に出す一文）　av：アイコン　face：一覧に出す代表カードの位置　first：初めての人に勧める
export const TEMPLATES = [
  { id: 't-rush', name: '速攻（赤＋青）', line: '毎ターン攻撃して相手の山札を削り、危ないときは相手の場を止めて逃げ切る', av: 'wolf', face: 3, first: true, cards: rush },
  { id: 't-control', name: 'コントロール（紫＋青）', line: '相手にたくさん引かせて山札を減らし、増えた手札は除外させる', av: 'fedora', face: 12, first: true, cards: control },
  { id: 't-attrition', name: '消耗戦（赤＋紫）', line: '山札を上と下の両方から減らし、相手の手札も奪って動けなくする', av: 'skull', face: 14, cards: attrition },
  { id: 't-mono', name: '単色削り（赤）', line: '赤だけを使い、迷わず毎ターン山札を削る', av: 'rose', face: 5, cards: mono },
  { id: 't-trigger', name: 'カウンター（青＋金）', line: '手札をためて構え、相手の番に「誘発」と「反射」で撃ち返す', av: 'cobra', face: 11, first: true, cards: trigger },
  { id: 't-refl', name: '反射（青＋金）', line: '手札をためて構え、相手の攻撃を跳ね返しながら山札を引かせる', av: 'knight', face: 4, cards: reflect },
];
export const templateById = id => TEMPLATES.find(t => t.id === id);
