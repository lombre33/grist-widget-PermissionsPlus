// Une condition « de ligne » écrite avec des mots (colonne, opérateur, valeur) et sa formule Grist.
// Sert à « masquer les lignes où… » sans écrire de formule. `kind` : le type de la colonne (voir columnKind).
import { pyLiteral } from './formula-parse.js';

// Le genre de colonne qui décide des opérateurs proposés.
export function columnKind(type) {
  const t = String(type || 'Text');
  if (t === 'Bool') return 'bool';
  if (t === 'Numeric' || t === 'Int' || t === 'Date' || t.startsWith('DateTime')) return 'number';
  if (t === 'ChoiceList' || t === 'Attachments') return 'list';
  if (t === 'Choice') return 'choice';
  if (t.startsWith('RefList')) return 'reflist';
  if (t.startsWith('Ref:')) return 'ref';
  return 'text';
}

export const OPERATORS = {
  text: ['eq', 'ne', 'contains', 'empty', 'filled', 'mine', 'notmine'],
  choice: ['eq', 'ne', 'empty', 'filled', 'mine', 'notmine'],
  list: ['contains', 'notcontains', 'empty', 'filled'],
  number: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'filled'],
  bool: ['true', 'false'],
  ref: ['eq', 'ne', 'empty', 'filled', 'mineRef', 'notmineRef'],
  reflist: ['contains', 'notcontains', 'empty', 'filled', 'mineRef', 'notmineRef'],
};

// Un nombre saisi par une personne : « 12 », « -3 », « 1,5 » (virgule décimale), « 1 200 » (espaces entre les milliers) ; null quand ce n'en est pas un (« abc », « 1,2,3 », vide).
const THOUSANDS = /^([+-]?\d{1,3})((?:[\s  ]\d{3})+)([.,]\d+)?$/;
export function parseNumber(text) {
  const raw = String(text ?? '').trim();
  const grouped = THOUSANDS.exec(raw);
  const clean = grouped
    ? `${grouped[1]}${grouped[2].replace(/\D/g, '')}${grouped[3] ? `.${grouped[3].slice(1)}` : ''}`
    : raw.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(clean)) return null;
  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

// Un nombre écrit comme Grist le lit : il refuse le signe moins devant une valeur (« -3 » : « Unsupported syntax », mesuré dans Grist 1.7.23), alors « 0 - 3 » passe.
export const numberLiteral = num => (num < 0 ? `0 - ${-num}` : String(num === 0 ? 0 : num));

const asNumber = cond => (cond.kindOf === 'number' || cond.kindOf === 'ref' ? parseNumber(cond.value) : null);

// « plus grand que », « au plus »… : la formule n'existe que pour un vrai nombre.
const compared = (col, sign, value) => {
  const num = parseNumber(value);
  return num === null ? null : `${col} ${sign} ${numberLiteral(num)}`;
};

// Formule d'une condition sur la ligne, une façon de l'écrire par opérateur. `mine` : la colonne contient l'adresse de la personne
// connectée ; `mineRef` : la colonne pointe vers la fiche de la personne dans la table des personnes (attrName).
const mineRefFormula = ({ cond, col, attrName }) => {
  if (!attrName) return null;
  return cond.kindOf === 'reflist' ? `user.${attrName}.id in ${col}` : `${col} == user.${attrName}.id`;
};
// Le contraire : « les lignes qui ne sont pas à la personne » (pour ne montrer à chacun que les siennes, on masque les autres). Une personne connectée mais absente de la table des personnes n'a
// pas de fiche (son identifiant vaut 0, comme celui d'une référence vide) : sans la clause `not user.X.id`, elle verrait les lignes dont la référence est vide.
const notMineRefFormula = ({ cond, col, attrName }) => {
  if (!attrName) return null;
  return cond.kindOf === 'reflist' ? `user.${attrName}.id not in ${col}` : `${col} != user.${attrName}.id or not user.${attrName}.id`;
};
const FORMULA_OF = {
  eq: ({ col, lit }) => `${col} == ${lit}`,
  ne: ({ col, lit }) => `${col} != ${lit}`,
  contains: ({ col, value }) => `${pyLiteral(value)} in ${col}`,
  notcontains: ({ col, value }) => `${pyLiteral(value)} not in ${col}`,
  gt: ({ col, value }) => compared(col, '>', value),
  gte: ({ col, value }) => compared(col, '>=', value),
  lt: ({ col, value }) => compared(col, '<', value),
  lte: ({ col, value }) => compared(col, '<=', value),
  empty: ({ col }) => `not ${col}`,
  false: ({ col }) => `not ${col}`,
  filled: ({ col }) => col,
  true: ({ col }) => col,
  mine: ({ col }) => `${col}.lower() == user.Email.lower()`,
  mineRef: mineRefFormula,
  notmine: ({ col }) => `${col}.lower() != user.Email.lower()`,
  notmineRef: notMineRefFormula,
};

export function conditionFormula(cond, attrName) {
  const num = asNumber(cond);
  const parts = {
    cond,
    attrName,
    col: `$${cond.colId}`,
    value: cond.value,
    lit: num === null ? pyLiteral(cond.value) : numberLiteral(num),
  };
  return Object.hasOwn(FORMULA_OF, cond.op) ? FORMULA_OF[cond.op](parts) : null;
}

// Un groupe (les « parenthèses » d'une condition : « A et (B ou C) ») est { join, items } ; une condition simple a une colonne (`colId`) et un opérateur.
export const isGroup = item => Boolean(item) && Array.isArray(item.items);

// Une condition qui compare à une valeur (« est égal à », « contient », « est au moins »…) sans qu'on l'ait donnée, dans la condition ou dans un de ses groupes : elle ne pourrait rien retenir de voulu.
export const missingValue = group =>
  (group.items || []).some(item => (isGroup(item) ? missingValue(item) : needsValue(item.op) && String(item.value ?? '').trim() === ''));

// Une colonne de nombres comparée à une valeur qui n'en est pas un (« abc », « 12 € ») : Grist refuserait la formule (« Unknown variable 'NaN' »), ou elle ne retiendrait aucune ligne.
// Rend la première condition fautive, ou null.
const COMPARES_A_NUMBER = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'];
export function notANumber(group) {
  for (const item of group.items || []) {
    if (isGroup(item)) {
      const found = notANumber(item);
      if (found) return found;
    } else if (
      item.kindOf === 'number' &&
      COMPARES_A_NUMBER.includes(item.op) &&
      String(item.value ?? '').trim() !== '' &&
      parseNumber(item.value) === null
    )
      return item;
  }
  return null;
}

// La phrase qui dit pourquoi cette valeur n'est pas un nombre, et quoi faire (une date ne se saisit pas à la main : un clic sur une de ses cases écrit la condition).
export function numberProblem(item) {
  const said = String(item.value).trim();
  const where = `colonne « ${item.colLabel || item.colId} »`;
  if (/^Date/.test(item.colType || ''))
    return `« ${said} » : une date se compare par son numéro (secondes depuis 1970), que le widget ne sait pas lire à la saisie (${where}). Cliquez plutôt sur une case de cette colonne : la condition « vaut comme dans cette case » s'écrit pour vous.`;
  return `« ${said} » n'est pas un nombre (${where}) : écrivez par exemple 12, -3 ou 1,5, sans unité ni texte.`;
}

// Combine plusieurs conditions : { join: 'and' | 'or', items: [condition ou groupe…] } -> une formule. Un groupe s'écrit entre parenthèses, il compte pour un seul élément.
export function combineConditions(group, attrName) {
  const parts = (group.items || []).map(c => (isGroup(c) ? combineConditions(c, attrName) : conditionFormula(c, attrName)));
  // Une condition qu'on ne sait pas écrire (une valeur qui n'est pas un nombre, une table des personnes qui n'est pas reliée) ne s'efface pas : les autres retiendraient plus de lignes que voulu.
  if (!parts.length || !parts.every(Boolean)) return '';
  if (parts.length === 1) return parts[0];
  return parts.map(p => `(${p})`).join(group.join === 'or' ? ' or ' : ' and ');
}

// Une condition dite avec des mots : « Statut est égal à « Secret » ».
const OP_TEXT = {
  eq: 'est égal à',
  ne: 'est différent de',
  contains: 'contient',
  notcontains: 'ne contient pas',
  gt: 'est supérieur à',
  gte: 'est au moins',
  lt: 'est inférieur à',
  lte: 'est au plus',
  empty: 'est vide',
  filled: 'est rempli',
  true: 'est coché',
  false: "n'est pas coché",
  mine: "est l'adresse de la personne connectée",
  mineRef: 'désigne la personne connectée',
  notmine: "n'est pas l'adresse de la personne connectée",
  notmineRef: 'ne désigne pas la personne connectée',
};
export const operatorLabel = op => OP_TEXT[op] || op;
export const needsValue = op => ['eq', 'ne', 'contains', 'notcontains', 'gt', 'gte', 'lt', 'lte'].includes(op);
export function conditionSentence(cond, colLabel) {
  const value = needsValue(cond.op) ? ` « ${cond.valueLabel ?? cond.value} »` : ''; // une référence se dit avec la valeur de la fiche, pas son numéro
  return `${colLabel || cond.colId} ${operatorLabel(cond.op)}${value}`;
}

// La condition entière dite avec des mots, groupes compris : « Statut est égal à « Secret » et (Salaire est au moins « 20 » ou Nom est vide) ». Une condition simple porte
// `colLabel` (le libellé de sa colonne, pour la dire comme à l'écran) ; un groupe d'un seul élément se dit sans parenthèses.
export function groupSentence(group) {
  const glue = group.join === 'or' ? ' ou ' : ' et ';
  const parts = (group.items || [])
    .map(item => (isGroup(item) ? groupSentence(item) : conditionSentence(item, item.colLabel)))
    .filter(Boolean);
  return parts.map((part, at) => (isGroup(group.items[at]) && group.items[at].items.length > 1 ? `(${part})` : part)).join(glue);
}

// La condition « les lignes où cette colonne vaut comme dans cette cellule » : un clic sur une cellule suffit.
// `column` : { colId, type, label } ; `value` : la valeur de la cellule décodée ; `shownValue` : ce que la cellule affiche (pour une référence, la valeur de
// la fiche désignée : la formule garde le numéro, seul Grist sait évaluer ainsi une règle, mais la phrase dit la vraie valeur).
// Rend { cond, text } (la condition et sa phrase).
const isBlank = value => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
const hasText = value => value !== undefined && value !== null && value !== '';

// Une condition sans valeur : coché, décoché, vide.
function plainCondition(column, kindOf, op) {
  return { cond: { colId: column.colId, op, kindOf }, text: `${column.label || column.colId} ${operatorLabel(op)}` };
}

// Une condition « vaut comme cette cellule » : égal à la valeur, ou contient la valeur pour une liste.
function valueCondition(column, kindOf, value, shownValue) {
  const one = Array.isArray(value) ? value[0] : value;
  const isRef = kindOf === 'ref' || kindOf === 'reflist';
  const op = kindOf === 'list' || kindOf === 'reflist' ? 'contains' : 'eq';
  const shown = kindOf === 'number' || isRef ? one : String(one);
  const said = isRef && hasText(shownValue) ? String(shownValue) : one;
  const cond = { colId: column.colId, op, value: shown, kindOf };
  if (said !== one) cond.valueLabel = said;
  return { cond, text: `${column.label || column.colId} ${operatorLabel(op)} « ${said} »` };
}

export function cellCondition(column, value, shownValue) {
  const kindOf = columnKind(column.type);
  if (kindOf === 'bool') return plainCondition(column, kindOf, value === true ? 'true' : 'false');
  if (isBlank(value)) return plainCondition(column, kindOf, 'empty');
  return valueCondition(column, kindOf, value, shownValue);
}
