// L'inverse de combineConditions (condition.js) : relit la formule d'une règle que ce widget a écrite pour retrouver les lignes de condition (colonne, opérateur, valeur,
// « Et » / « Ou », groupes) et pouvoir les montrer à nouveau dans la fenêtre. Une formule d'une autre forme (écrite à la main, trop imbriquée, colonne disparue) n'est
// pas relue : on rend null plutôt que de deviner.
import { OPERATORS, columnKind } from './condition.js';

const IDENT = '[A-Za-z_]\\w*';
// Un nombre négatif s'écrit « 0 - 3 » : Grist refuse le signe moins devant une valeur (voir condition.js, numberLiteral). L'ancienne écriture « -3 » reste lue.
const NUMBER = '(?:0 - )?-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?';
const STRING = '"(?:[^"\\\\]|\\\\.)*"';
const LITERAL = `${STRING}|${NUMBER}`;
const COMPARE = new RegExp(`^\\$(${IDENT}) (==|!=|>=|<=|>|<) (${LITERAL}|user\\.${IDENT}\\.id)$`);
const CONTAINS = new RegExp(`^(${STRING}|${NUMBER}) (not in|in) \\$(${IDENT})$`);
const MINE_REFLIST = new RegExp(`^user\\.${IDENT}\\.id in \\$(${IDENT})$`);
const NOT_MINE_REFLIST = new RegExp(`^user\\.${IDENT}\\.id not in \\$(${IDENT})$`);
// « pas à la personne » sur une référence : la clause `or not user.X.id` écarte aussi la personne qui n'a pas de fiche (voir condition.js).
const NOT_MINE_REF = new RegExp(`^\\$(${IDENT}) != user\\.(${IDENT})\\.id or not user\\.\\2\\.id$`);
const MINE = new RegExp(`^\\$(${IDENT})\\.lower\\(\\) == user\\.Email\\.lower\\(\\)$`);
const NOT_MINE = new RegExp(`^\\$(${IDENT})\\.lower\\(\\) != user\\.Email\\.lower\\(\\)$`);
const NOT = new RegExp(`^not \\$(${IDENT})$`);
const COLUMN = new RegExp(`^\\$(${IDENT})$`);
const BY_SYMBOL = { '==': 'eq', '!=': 'ne', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' };
const NUMERIC = ['gt', 'gte', 'lt', 'lte'];

// Le texte coupé aux « and » / « or » du premier niveau (hors parenthèses et hors guillemets) : { parts, join }, ou null quand les deux se mêlent sans parenthèses.
function splitTop(text) {
  const parts = [];
  const joins = new Set();
  let depth = 0;
  let start = 0;
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === '"') quote = false;
    } else if (c === '"') quote = true;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (depth === 0 && (text.startsWith(' and ', i) || text.startsWith(' or ', i))) {
      const word = text.startsWith(' and ', i) ? ' and ' : ' or ';
      joins.add(word.trim());
      parts.push(text.slice(start, i));
      i += word.length - 1;
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return joins.size > 1 || depth !== 0 || quote ? null : { parts, join: [...joins][0] || 'and' };
}

// Le texte entre les parenthèses qui l'entourent entièrement (« (A) » -> « A »), ou null.
function unwrap(part) {
  if (!part.startsWith('(') || !part.endsWith(')')) return null;
  let depth = 0;
  let quote = false;
  for (let i = 0; i < part.length; i++) {
    const c = part[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === '"') quote = false;
    } else if (c === '"') quote = true;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0 && i < part.length - 1) return null;
  }
  return part.slice(1, -1);
}

const valueOf = literal => {
  if (literal.startsWith('"')) return JSON.parse(literal);
  return String(literal.startsWith('0 - ') ? -Number(literal.slice(4)) : Number(literal));
};

// Une condition simple : { colId, op, value? } d'après sa forme, ou null. `kindOf(colId)` : le genre de la colonne (null si elle n'existe plus).
function simple(text, kindOf) {
  let m;
  let cond = null;
  if ((m = COMPARE.exec(text))) {
    const op = BY_SYMBOL[m[2]];
    if (m[3].startsWith('user.')) cond = op === 'eq' ? { colId: m[1], op: 'mineRef' } : null;
    else if (!(NUMERIC.includes(op) && m[3].startsWith('"'))) cond = { colId: m[1], op, value: valueOf(m[3]) };
  } else if ((m = CONTAINS.exec(text))) cond = { colId: m[3], op: m[2] === 'in' ? 'contains' : 'notcontains', value: valueOf(m[1]) };
  else if ((m = MINE_REFLIST.exec(text))) cond = { colId: m[1], op: 'mineRef' };
  else if ((m = MINE.exec(text))) cond = { colId: m[1], op: 'mine' };
  else if ((m = NOT_MINE.exec(text))) cond = { colId: m[1], op: 'notmine' };
  else if ((m = NOT_MINE_REFLIST.exec(text)) || (m = NOT_MINE_REF.exec(text))) cond = { colId: m[1], op: 'notmineRef' };
  else if ((m = NOT.exec(text))) cond = { colId: m[1], op: kindOf(m[1]) === 'bool' ? 'false' : 'empty' };
  else if ((m = COLUMN.exec(text))) cond = { colId: m[1], op: kindOf(m[1]) === 'bool' ? 'true' : 'filled' };
  const kind = cond && kindOf(cond.colId);
  return kind && OPERATORS[kind].includes(cond.op) ? cond : null;
}

const one = cond => cond && { join: 'and', items: [cond] };

// Les éléments d'un niveau : des conditions simples, et (au premier niveau seulement) des groupes de conditions simples.
function level(text, kindOf, depth) {
  if (NOT_MINE_REF.test(text)) return one(simple(text, kindOf)); // son « ou » ne sépare pas deux conditions
  const top = splitTop(text);
  if (!top) return null;
  if (top.parts.length === 1) return one(simple(text, kindOf));
  const items = [];
  for (const part of top.parts) {
    const inner = unwrap(part);
    if (inner === null) return null;
    const nested = NOT_MINE_REF.test(inner) ? null : splitTop(inner);
    const item = nested && nested.parts.length > 1 ? (depth === 0 ? level(inner, kindOf, 1) : null) : simple(inner, kindOf);
    if (!item) return null;
    items.push(item);
  }
  return { join: top.join, items };
}

// La condition d'une formule de règle sur des lignes : { join, items } (les éléments sont { colId, op, value? } ou des groupes { join, items }), ou null si on ne la relit pas.
// `columns` : les colonnes de la table ({ colId, type }).
export function readCondition(formula, columns) {
  const kindOf = colId => {
    const column = columns.find(c => c.colId === colId);
    return column ? columnKind(column.type) : null;
  };
  return level(String(formula || '').trim(), kindOf, 0);
}
