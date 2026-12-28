// テンプレートデッキ（20枚、上から順にドロー）
import { F, A, AT, T } from './rules.js';

const rush = [F(1, { fx: 'abil' }), A('強襲', T('mill')), F(3, { fx: 'disc' }), A('強襲', T('mill')), A('連撃', T('mill', 2)), A('足止め', T('lock')), F(1), A('掘削', T('mill'), T('draw')), A('猛襲', T('mill', 3)), F(3, { fx: 'disc' }), A('連撃', T('mill', 2)), A('封印', T('lock', 1, { period: 'long' })), A('強襲', T('mill')), A('補給', T('draw', 2)), A('連撃', T('mill', 2)), F(1), A('猛襲', T('mill', 3)), A('強襲', T('mill')), A('足止め', T('lock')), A('連撃', T('mill', 2))];
const control = [F(2, { fx: 'abil' }), A('誘い', T('force')), F(3), A('掃除', T('gexile')), A('底なし', T('bexile', 3)), A('はたき落とし', T('hexile')), F(2, { fx: 'disc' }), A('底抜け', T('bexile')), A('押しつけ', T('force'), T('gexile')), F(3), A('はたき落とし', T('hexile')), A('底抜け', T('bexile', 2)), A('過剰供給', T('force', 2)), A('選別', T('gexile', 1, { sel: 'any' })), F(2, { adds: [3] }), A('一掃', T('hexile', 2)), A('氾濫', T('force', 3)), A('底抜け', T('bexile')), A('補給', T('draw', 2)), A('過剰供給', T('force', 2))];
const attrition = [F(1, { fx: 'abil' }), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile')), A('', T('mill', 2)), A('', T('hdisc')), F(1, { fx: 'disc' }), A('', T('gexile')), A('', T('mill')), F(2, { fx: 'disc' }), A('', T('bexile', 2)), A('', T('hdisc')), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill'), T('bexile')), A('', T('gexile', 1, { sel: 'any' })), F(2), A('', T('mill', 3)), A('', T('hdisc')), A('', T('bexile'))];
const mono = [F(1, { fx: 'abil' }), A('', T('mill')), F(1, { fx: 'disc' }), A('', T('mill')), A('', T('mill', 2)), A('', T('mill')), F(1, { fx: 'disc' }), A('', T('mill', 2)), A('', T('mill')), A('', T('mill', 3)), F(1), A('', T('mill', 2)), A('', T('mill')), A('', T('mill', 3)), F(1), A('', T('mill')), A('', T('mill', 2)), F(1, { fx: 'disc' }), A('', T('mill', 3)), A('', T('mill'))];

// 誘発（青）：「引く」で手札を溜め、相手に引かされたり削られたりした瞬間に、手札1枚で撃ち返す
const trigger = [F(3, { fx: 'abil' }), AT('', T('force', 2)), AT('', T('force', 2)), A('', T('draw', 3)), A('', T('draw')), A('', T('draw', 3)), A('', T('draw', 3)), F(3), AT('', T('force', 2)), F(3), AT('', T('force', 3)), AT('', T('force', 3)), AT('', T('force', 3)), AT('', T('force', 3)), A('', T('force', 3)), AT('', T('force', 3)), AT('', T('force', 3)), F(3, { fx: 'disc' }), AT('', T('force', 2)), F(3, { fx: 'disc' })];

export const TEMPLATES = [
  { id: 't-rush', name: '速攻（赤＋青）', desc: '削りとロックで押し切る', cards: rush },
  { id: 't-control', name: 'コントロール（紫＋青）', desc: '引かせて手札を落とす', cards: control },
  { id: 't-attrition', name: '消耗戦（赤＋紫）', desc: '底を抜き、手札を剥ぎ取る', cards: attrition },
  { id: 't-mono', name: '単色削り（赤）', desc: '色事故なしで削るだけ', cards: mono },
  { id: 't-trigger', name: '誘発（青）', desc: '手札を溜めて、引かされた瞬間に撃ち返す', cards: trigger },
];
export const templateById = id => TEMPLATES.find(t => t.id === id);
