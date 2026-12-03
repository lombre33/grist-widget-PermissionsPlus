// Une phrase pour chaque règle d'accès, écrite à la main ou posée par le widget : « Le groupe « Stagiaires » ne voit pas la colonne « Budget » de « Projets ». ».
// On lit la formule comme Grist (l'analyseur de formule-parse.js), on la découpe en « qui » (phrase-who.js) et en « quand » (ce qui lit la ligne, `rec`, ici),
// et on dit les droits (phrase-rights.js). Ce qu'on ne sait pas dire n'est pas inventé : la règle est donnée pour « règle que je ne sais pas expliquer », avec ce qu'elle refuse ou autorise.
import { parseFormula } from '../formula/formula-parse.js';
import { emptySet, parsePermissions } from '../rules/permissions.js';
import { quote } from './wording.js';
import { SPECIAL, impersonal, objectOf, rightsPhrase } from './phrase-rights.js';
import { cap, conjuncts, head, isRec, isUserAttr, lowered, personField, touchesRow, whoParts, whoText } from './phrase-who.js';

// ---- Quand : la condition sur la ligne ------------------------------------------------------------------------------------------------------------------------------

const COMPARE = {
  Eq: 'est égal à',
  NotEq: 'est différent de',
  Lt: 'est inférieur à',
  LtE: 'est au plus',
  Gt: 'est supérieur à',
  GtE: 'est au moins',
};
const NEGATE = { In: 'NotIn', NotIn: 'In', Eq: 'NotEq', NotEq: 'Eq', Is: 'IsNot', IsNot: 'Is', Lt: 'GtE', LtE: 'Gt', Gt: 'LtE', GtE: 'Lt' };
const SWAP = { Lt: 'Gt', LtE: 'GtE', Gt: 'Lt', GtE: 'LtE', Eq: 'Eq', NotEq: 'NotEq' };
// `cx` : { colLabels?, ref? } : les libellés des colonnes de la table visée et, pour une colonne Référence, `ref(colId, numéro)` qui dit la valeur de la fiche (voir ref-labels.js).
const colName = (node, cx) => {
  const id = node[2];
  return id === 'id' ? 'le numéro de ligne' : (cx && cx.colLabels && cx.colLabels[id]) || id;
};
const constText = node => (node[1] === null ? 'vide' : typeof node[1] === 'string' ? quote(node[1]) : String(node[1]));
// La valeur comparée à une colonne : pour une référence, la valeur de la fiche désignée plutôt que son numéro.
const valueText = (colNode, node, cx) => {
  const said = cx && cx.ref && colNode[2] !== 'id' ? cx.ref(colNode[2], node[1]) : null;
  return said ?? constText(node);
};
const isMeEmail = node => {
  const n = lowered(node);
  return isUserAttr(n) && n[2] === 'Email';
};
const isMeId = node => {
  const field = personField(node);
  return Boolean(field) && field.col === 'id';
};

const isConst = node => head(node) === 'Const';

// « est vide » / « est rempli » : une colonne seule, son contraire, ou sa comparaison à « rien » (`is None`).
function emptinessTest(node, cx) {
  const [op, a, b] = node;
  if (op === 'Not' && isRec(a)) return `${colName(a, cx)} est vide`;
  if ((op === 'Is' || op === 'IsNot') && isRec(a) && isConst(b) && b[1] === null)
    return `${colName(a, cx)} ${op === 'Is' ? 'est vide' : 'est rempli'}`;
  return null;
}

// Une comparaison ou un test sur la ligne, dit avec des mots ; null si on ne sait pas.
function rowTest(node, cx) {
  if (!Array.isArray(node)) return null;
  const [op, a, b] = node;
  if (isRec(node)) return `${colName(node, cx)} est rempli`;
  const empty = emptinessTest(node, cx);
  if (empty) return empty;
  if (op === 'Not' && NEGATE[head(a)]) return rowTest([NEGATE[a[0]], a[1], a[2]], cx);
  if (COMPARE[op]) return compareText(op, a, b, cx);
  if (op === 'In' || op === 'NotIn') return membershipText(op, a, b, cx);
  return null;
}

// Une colonne comparée à la personne connectée : son adresse, ou sa fiche dans la table des personnes.
function meComparison(op, a, b, cx) {
  const same = op === 'Eq';
  if (isMeEmail(b))
    return `${colName(a, cx)} ${same ? "est l'adresse de la personne connectée" : "n'est pas l'adresse de la personne connectée"}`;
  if (isMeId(b)) return `${colName(a, cx)} ${same ? 'désigne la personne connectée' : 'ne désigne pas la personne connectée'}`;
  return null;
}

function compareText(op, a, b, cx) {
  const me = isRec(a) ? meComparison(op, a, b, cx) : null;
  if (me) return me;
  if (isRec(lowered(a)) && isMeEmail(b)) return compareText(op, lowered(a), b, cx);
  if (isRec(a) && isConst(b)) return `${colName(a, cx)} ${COMPARE[op]} ${valueText(a, b, cx)}`;
  if (isRec(b) && isConst(a)) return compareText(SWAP[op], b, a, cx);
  if (isRec(a) && isRec(b)) return `${colName(a, cx)} ${COMPARE[op]} ${colName(b, cx)}`;
  return null;
}

function membershipText(op, a, b, cx) {
  const negative = op === 'NotIn';
  if (Array.isArray(a) && a[0] === 'Const' && isRec(b))
    return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} ${valueText(b, a, cx)}`;
  if (isMeId(a) && isRec(b)) return `${colName(b, cx)} ${negative ? 'ne contient pas' : 'contient'} la personne connectée`;
  if (isRec(a) && Array.isArray(b) && b[0] === 'List' && b.slice(1).every(n => n[0] === 'Const'))
    return `${colName(a, cx)} ${negative ? "n'est aucune de ces valeurs" : "est l'une de ces valeurs"} : ${b
      .slice(1)
      .map(n => valueText(a, n, cx))
      .join(', ')}`;
  return null;
}

// Le contraire d'un « et » ou d'un « ou » de conditions, dit terme par terme (« pas (A ou B) » = « pas A et pas B ») : `not (…)` est ce que « rien sauf ça » écrit sur des lignes.
const negated = ([op, ...terms]) => [op === 'And' ? 'Or' : 'And', ...terms.map(term => (head(term) === 'Not' ? term[1] : ['Not', term]))];

// Un « ou » de conditions : « A ou B » ; null si l'un des termes est inconnu.
function rowCondition(node, cx) {
  if (head(node) === 'Not' && ['And', 'Or'].includes(head(node[1]))) return rowCondition(negated(node[1]), cx);
  if (Array.isArray(node) && node[0] === 'Or') {
    // `… or not user.X.id` : la personne sans fiche est écartée aussi (voir condition.js) ; la phrase ne le répète pas.
    const terms = node.slice(1).filter(term => !(head(term) === 'Not' && isMeId(term[1])));
    if (terms.length === 1) return rowCondition(terms[0], cx);
    const parts = terms.map(n => rowCondition(n, cx));
    return parts.every(Boolean) ? parts.map(p => (p.includes(' ou ') || p.includes(' et ') ? `(${p})` : p)).join(' ou ') : null;
  }
  if (Array.isArray(node) && node[0] === 'And') {
    const parts = node.slice(1).map(n => rowCondition(n, cx));
    return parts.every(Boolean) ? parts.map(p => (p.includes(' ou ') ? `(${p})` : p)).join(' et ') : null;
  }
  return rowTest(node, cx);
}

// ---- La phrase -----------------------------------------------------------------------------------------------------------------------------------------------------

// `rule` : { aclFormula, permissionsText } ; `res` : { tableId, colIds } ; `ctx` : { people, words } (`words` : createWords de ref-labels.js, pour dire les colonnes par leur libellé et les références par leur valeur).
// Rend { text, understood } : `understood` est faux quand on n'a pas su dire la règle en entier (le texte le dit alors).
export function ruleSentence(rule, res, { people = null, words = null } = {}) {
  let set;
  try {
    set = parsePermissions(rule.permissionsText);
  } catch (e) {
    return { text: 'Règle que je ne sais pas expliquer : ses droits sont illisibles.', understood: false };
  }
  if (res.tableId === '*SPECIAL') return specialSentence(res, set);
  let tree = null;
  try {
    tree = parseFormula(rule.aclFormula);
  } catch (e) {
    return { text: 'Règle que je ne sais pas expliquer : sa formule est invalide.', understood: false };
  }
  const parts = tree ? conjuncts(tree) : [];
  const userParts = parts.filter(p => !touchesRow(p));
  const rowParts = parts.filter(touchesRow);
  const who = whoParts(userParts, people);
  const condition = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  const target = objectOf(res, condition);
  if (!who || (rowParts.length && !condition)) {
    const clause = impersonal(set, objectOf(res, ''));
    return { text: `Règle que je ne sais pas expliquer${clause ? ` : elle ${clause}` : ''} (voir la formule).`, understood: false };
  }
  const subject = whoText(who);
  const predicate = rightsPhrase(set, target, subject.plural);
  if (!predicate) return { text: "Règle sans effet : aucun droit n'est précisé.", understood: true };
  return { text: `${cap(subject.text)} ${predicate}.`, understood: true };
}

// Les mots de la table `res` : libellés des colonnes, valeur des références.
const wordsOf = (res, words) =>
  words ? { colLabels: words.colLabels(res.tableId), ref: (colId, value) => words.refText(res.tableId, colId, value) } : null;

// La condition sur les lignes d'une formule seule, dite avec des mots (« Statut est égal à « Secret » »), pour les pastilles : null si on ne sait pas la dire.
export function rowConditionSentence(formula, res, words = null) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  const rowParts = tree ? conjuncts(tree).filter(touchesRow) : [];
  if (!rowParts.length) return null;
  return rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words));
}

// La condition entière d'une formule dite avec des mots (« tout le monde sauf les propriétaires quand Statut est égal à « Secret » »), ou null si on ne sait pas la dire en entier.
export function formulaSentence(formula, res, { people = null, words = null } = {}) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  if (!tree) return 'toujours';
  const parts = conjuncts(tree);
  const who = whoParts(
    parts.filter(p => !touchesRow(p)),
    people,
  );
  const rowParts = parts.filter(touchesRow);
  const when = rowParts.length ? rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], wordsOf(res, words)) : '';
  if (!who || (rowParts.length && !when)) return null;
  return [who.length ? whoText(who).text : '', when].filter(Boolean).join(' quand ');
}

// Les lignes que vise une règle, dites avec des mots (« Statut est « Secret » ») : '' si la règle ne lit pas la ligne, null si on ne sait pas la dire. `colLabels` : { colId: libellé } ;
// `ref(colId, value)` : la valeur d'une référence (js/acl/formula/ref-labels.js), pour dire « Structure est égal à « Direction » » plutôt que « == 2 ».
export function rowConditionText(rule, colLabels = null, ref = null) {
  let tree;
  try {
    tree = parseFormula(rule.aclFormula);
  } catch (e) {
    return null;
  }
  const rowParts = tree ? conjuncts(tree).filter(touchesRow) : [];
  if (!rowParts.length) return '';
  return rowCondition(rowParts.length === 1 ? rowParts[0] : ['And', ...rowParts], colLabels || ref ? { colLabels, ref } : null);
}

function specialSentence(res, set) {
  const names = (res.colIds === '*' ? [] : res.colIds).map(c => SPECIAL[c] || c);
  const what = names.length ? names.join(', ') : 'une fonction spéciale';
  const yes = ['read', 'create', 'update', 'delete'].some(k => set[k] === 'allow');
  return { text: `Règle spéciale : ${yes ? 'autorise à' : 'interdit de'} ${what}.`, understood: true };
}

// Les mots de la partie « qui » d'une formule seule, pour la colonne « Qui » (null si on ne sait pas la dire).
export function whoSentence(formula, people = null) {
  let tree;
  try {
    tree = parseFormula(formula);
  } catch (e) {
    return null;
  }
  if (!tree) return 'tout le monde';
  const parts = whoParts(
    conjuncts(tree).filter(p => !touchesRow(p)),
    people,
  );
  return parts ? whoText(parts).text : null;
}

export { emptySet };
