// テンプレートデッキ（20枚、上から順にドロー）
import { F, A, AT, T } from './rules.js';

const H = t => ({ ...t, rich: true }); // 潤沢
const R = t => ({ ...t, ret: true }); // 戻す
const rush = [F(1, { fx: 'abil' }), A('', T('mill', 2)), A('', T('force', 4)), A('', R(T('mill'))), A('', R(T('mill'))), F(1, { fx: 'disc' }), A('', R(T('mill'))), A('', T('mill', 4)), A('', T('back', 4)), A('', T('draw', 4)), A('', T('force', 2)), A('', T('mill', 2)), A('', R(T('mill', 2))), A('', R(T('mill')), T('lock', 1, { period: 'long' })), F(1, { adds: [3] }), A('', T('lock')), A('', T('mill', 4)), A('', T('lock', 1, { period: 'long' })), A('', T('mill', 3)), A('', T('mill', 3))];
const control = [F(2, { fx: 'abil' }), A('', T('force', 2)), F(3, { adds: [2] }), A('', T('back', 2)), A('', T('hexile', 2)), F(2, { fx: 'disc' }), A('', T('gexile', 2, { sel: 'any' })), A('', T('force')), A('', T('bexile', 4)), A('', T('back', 2)), A('', R(T('bexile', 2))), A('', T('back', 2)), F(2, { fx: 'disc' }), A('', T('bexile', 2)), A('', T('bexile', 2)), A('', T('hexile', 3)), A('', T('gexile', 4)), A('', T('force')), A('', T('force', 4)), A('', R(T('force', 4)))];
const attrition = [F(1, { fx: 'abil' }), AT('', T('bexile', 4)), A('', T('mill', 2)), A('', R(T('mill', 2))), A('', T('mill')), A('', R(T('bexile', 2))), F(2), A('', T('hdisc')), A('', T('hdisc')), A('', T('mill', 2)), A('', T('hdisc', 4)), A('', T('bexile', 2)), A('', T('bexile', 2)), A('', T('hdisc')), A('', R(T('gexile', 2))), A('', T('bexile', 4), T('bexile', 4)), AT('', T('bexile', 4)), A('', T('gexile', 2)), A('', T('mill', 2)), A('', T('mill', 2))];
const mono = [A('', T('mill', 2)), A('', T('mill', 2)), F(1, { fx: 'abil' }), F(1, { fx: 'abil' }), A('', T('mill', 2)), A('', T('mill', 2)), A('', T('mill', 2)), F(1, { fx: 'abil' }), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill')), A('', R(T('mill', 3))), AT('', T('mill', 2)), A('', T('mill')), AT('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill')), F(1), A('', R(T('mill', 4))), A('', T('mill'))];

// カウンター（青＋金）：相手の攻撃を「守り」の場で防ぎながら手札を溜め、相手の番に「誘発」と「反射」で撃ち返す
const trigger = [F(4, { adds: [3] }), F(3, { fx: 'guard' }), F(3, { fx: 'guard' }), A('', T('back', 3)), A('', T('draw', 2)), A('', T('refl')), F(3, { fx: 'guard' }), A('', T('refl')), AT('', T('back', 2)), A('', T('refl')), AT('', T('back', 2)), A('', T('refl')), AT('', T('force', 4)), A('', T('force', 2)), AT('', T('back', 2)), AT('', T('back', 4)), A('', T('force', 2)), A('', T('force', 3)), A('', T('draw', 2)), A('', R(T('force', 2)))];

// 反射（青＋金）：「引く」で手札を溜めて構え、相手の攻撃を「反射」で跳ね返しながら、「引かせる」で削る。使った反射は「拾う」で手札に戻す
const reflect = [A('', T('back')), A('', T('refl')), A('', T('refl')), A('', T('refl')), A('', T('back')), A('', T('back', 2)), A('', T('back', 2)), A('', T('back')), F(4, { adds: [3] }), A('', T('back', 3)), A('', T('refl')), A('', T('refl')), A('', T('refl')), A('', T('force', 2)), A('', T('back')), AT('', T('back', 4)), A('', T('back')), A('', T('draw', 4)), A('', T('force', 2), T('back', 3)), A('', T('refl'))];

// 単色押し付け（青）：使ったカードを「拾う」で手札に戻して手札をため、「潤沢」の付いた「引かせる」で一度に4枚引かせる
const blue = [A('', T('force', 2)), A('', H(T('force'))), A('', T('back')), A('', T('force', 2)), A('', T('back')), A('', T('back')), A('', H(T('force'))), AT('', T('draw', 3)), F(3), AT('', T('draw', 2)), A('', H(T('force'))), AT('', T('back', 3)), A('', T('back')), A('', R(T('force', 2))), A('', H(T('force'))), F(3), A('', T('back')), A('', R(T('back', 2))), A('', R(T('back', 2))), F(3, { fx: 'abil' })];

// line：何をして勝つデッキか（デッキ一覧に出す一文）　av：アイコン　face：一覧に出す代表カードの位置　first：初めての人に勧める
export const TEMPLATES = [
  { id: 't-rush', name: '速攻（赤＋青）', line: '毎ターン攻撃して相手の山札を削り、危ないときは相手の場を止めて逃げ切る', av: 'wolf', face: 18, first: true, cards: rush },
  { id: 't-control', name: 'コントロール（紫＋青）', line: '相手にたくさん引かせて山札を減らし、増えた手札は除外させる', av: 'fedora', face: 18, first: true, cards: control },
  { id: 't-attrition', name: '消耗戦（赤＋紫）', line: '山札を上と下の両方から減らし、相手の手札も奪って動けなくする', av: 'skull', face: 10, cards: attrition },
  { id: 't-mono', name: '単色削り（赤）', line: '赤だけを使い、迷わず毎ターン山札を削る', av: 'rose', face: 11, cards: mono },
  { id: 't-trigger', name: 'カウンター（青＋金）', line: '相手の攻撃を場で防ぎ、相手の番に「誘発」と「反射」で撃ち返す', av: 'cobra', face: 12, first: true, cards: trigger },
  { id: 't-refl', name: '反射（青＋金）', line: '手札をためて構え、相手の攻撃を跳ね返しながら山札を引かせる', av: 'knight', face: 1, cards: reflect },
  { id: 't-blue', name: '単色押し付け（青）', line: '使ったカードを拾い直しながら、毎ターン相手に山札を引かせて削り切る', av: 'owl', face: 6, cards: blue },
];
export const templateById = id => TEMPLATES.find(t => t.id === id);
