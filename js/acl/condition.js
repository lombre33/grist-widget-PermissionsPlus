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
  text: ['eq', 'ne', 'contains', 'empty', 'filled', 'mine'],
  choice: ['eq', 'ne', 'empty', 'filled', 'mine'],
  list: ['contains', 'notcontains', 'empty', 'filled'],
  number: ['eq', 'ne', 'gt', 'lt', 'empty', 'filled'],
  bool: ['true', 'false'],
  ref: ['eq', 'ne', 'empty', 'filled', 'mineRef'],
  reflist: ['contains', 'notcontains', 'empty', 'filled', 'mineRef'],
};

const asNumber = cond => {
  const text = String(cond.value ?? '').trim();
  const num = Number(text);
  return (cond.kindOf === 'number' || cond.kindOf === 'ref') && text !== '' && Number.isFinite(num) ? num : null;
};

// Formule d'une condition sur la ligne. `mine` : la colonne contient l'adresse de la personne connectée ;
// `mineRef` : la colonne pointe vers la fiche de la personne dans la table des personnes (attrName).
export function conditionFormula(cond, attrName) {
  const col = `$${cond.colId}`;
  const value = cond.value;
  const num = asNumber(cond);
  const lit = num === null ? pyLiteral(value) : String(num);
  switch (cond.op) {
    case 'eq': return `${col} == ${lit}`;
    case 'ne': return `${col} != ${lit}`;
    case 'contains': return `${pyLiteral(value)} in ${col}`;
    case 'notcontains': return `${pyLiteral(value)} not in ${col}`;
    case 'gt': return `${col} > ${Number(value)}`;
    case 'lt': return `${col} < ${Number(value)}`;
    case 'empty': case 'false': return `not ${col}`;
    case 'filled': case 'true': return col;
    case 'mine': return `${col}.lower() == user.Email.lower()`;
    case 'mineRef':
      if (!attrName) return null;
      return cond.kindOf === 'reflist' ? `user.${attrName}.id in ${col}` : `${col} == user.${attrName}.id`;
    default: return null;
  }
}

// Combine plusieurs conditions : { join: 'and' | 'or', items: [condition…] } -> une formule.
export function combineConditions(group, attrName) {
  const parts = (group.items || []).map(c => conditionFormula(c, attrName)).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0];
  return parts.map(p => `(${p})`).join(group.join === 'or' ? ' or ' : ' and ');
}

// Une condition dite avec des mots : « Statut est égal à « Secret » ».
const OP_TEXT = {
  eq: 'est égal à', ne: 'est différent de', contains: 'contient', notcontains: 'ne contient pas', gt: 'est supérieur à', lt: 'est inférieur à',
  empty: 'est vide', filled: 'est rempli', true: 'est coché', false: 'n\'est pas coché', mine: 'est l\'adresse de la personne connectée',
  mineRef: 'désigne la personne connectée',
};
export const operatorLabel = op => OP_TEXT[op] || op;
export const needsValue = op => ['eq', 'ne', 'contains', 'notcontains', 'gt', 'lt'].includes(op);
export function conditionSentence(cond, colLabel) {
  const value = needsValue(cond.op) ? ` « ${cond.valueLabel ?? cond.value} »` : ''; // une référence se dit avec la valeur de la fiche, pas son numéro
  return `${colLabel || cond.colId} ${operatorLabel(cond.op)}${value}`;
}

// La condition « les lignes où cette colonne vaut comme dans cette cellule » : un clic sur une cellule suffit.
// `column` : { colId, type, label } ; `value` : la valeur de la cellule décodée ; `shownValue` : ce que la cellule affiche (pour une référence, la valeur de
// la fiche désignée : la formule garde le numéro, seul Grist sait évaluer ainsi une règle, mais la phrase dit la vraie valeur).
// Rend { cond, text } (la condition et sa phrase).
export function cellCondition(column, value, shownValue) {
  const kindOf = columnKind(column.type);
  const label = column.label || column.colId;
  const isEmpty = value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
  if (kindOf === 'bool') {
    const op = value === true ? 'true' : 'false';
    return { cond: { colId: column.colId, op, kindOf }, text: `${label} ${operatorLabel(op)}` };
  }
  if (isEmpty) return { cond: { colId: column.colId, op: 'empty', kindOf }, text: `${label} ${operatorLabel('empty')}` };
  const one = Array.isArray(value) ? value[0] : value;
  const op = kindOf === 'list' || kindOf === 'reflist' ? 'contains' : 'eq';
  const shown = kindOf === 'number' || kindOf === 'ref' || kindOf === 'reflist' ? one : String(one);
  const said = (kindOf === 'ref' || kindOf === 'reflist') && shownValue !== undefined && shownValue !== null && shownValue !== '' ? String(shownValue) : one;
  const cond = { colId: column.colId, op, value: shown, kindOf };
  if (said !== one) cond.valueLabel = said;
  return { cond, text: `${label} ${operatorLabel(op)} « ${said} »` };
}
