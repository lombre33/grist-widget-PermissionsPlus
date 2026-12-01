// Les règles dites avec des mots, pour trois endroits : le panneau « Règles d'accès » (comme la page des règles de Grist, avec ce qui est
// nouveau, existant, modifié ou supprimé par rapport au document), les pastilles des éléments cachés ou limités sous chaque table, et
// la liste des tables cachées. Aucune interface ici : de simples listes, essayables sans navigateur.
import { audienceFormula } from './draft.js';
import { RowView, compileFormula } from './formula-eval.js';
import { parseFormula } from './formula-parse.js';
import { treeOf } from './model.js';
import { emptySet, parsePermissions } from './permissions.js';
import { decidedAbove, prepare } from './shadow.js';
import { formulaSentence, ruleSentence, rowConditionSentence } from './phrase.js';

// Dans l'ordre de la page des règles de Grist : Lire, Modifier, Créer, Supprimer.
export const RIGHTS = [['read', 'Lire', 'R'], ['update', 'Modifier', 'U'], ['create', 'Créer', 'C'], ['delete', 'Supprimer', 'D']];
const OWNER_FORMULA = 'user.Access == OWNER';

// Les publics qu'on sait reconnaître dans une formule (ceux que le widget écrit, plus les rôles).
function candidates(people) {
  const list = [{ kind: 'all' }, { kind: 'anon' }, { kind: 'role', value: 'editors' }, { kind: 'role', value: 'viewers' }];
  if (people) {
    list.push({ kind: 'outsider' });
    for (const g of people.groups || []) list.push({ kind: 'group', value: g.value }, { kind: 'notgroup', value: g.value });
  }
  return list;
}

const groupLabel = (value, people) => ((people && people.groups || []).find(g => String(g.value) === String(value)) || { label: String(value) }).label;

// Le nom court d'un public, pour la colonne « Qui ».
export function whoLabel(audience, people) {
  switch (audience.kind) {
    case 'all': return 'Tout le monde';
    case 'anon': return 'Visiteurs';
    case 'outsider': return 'Connectés inconnus';
    case 'role': return audience.value === 'editors' ? 'Editors' : 'Viewers';
    case 'owner': return 'Owners';
    case 'group': return `Groupe ${groupLabel(audience.value, people)}`;
    case 'notgroup': return `Sauf le groupe ${groupLabel(audience.value, people)}`;
    case 'email': return audience.value;
    default: return '?';
  }
}

const tail = (formula, who) => {
  if (formula === who) return '';
  const open = `(${who}) and (`;
  return formula.startsWith(open) && formula.endsWith(')') ? formula.slice(open.length, -1) : null;
};
const EMAIL = /^\(?user\.Access != OWNER and user\.Email\.lower\(\) == ("(?:[^"\\]|\\.)*")/;

// Sépare la formule d'une règle en « qui » (un public reconnu) et « condition » (le reste, sur la ligne).
// Rend { audience, label, cond, who } : `who` est la formule du public seul ('' si la formule n'est pas reconnue).
export function splitWho(formula, people) {
  const formulaText = String(formula || '').trim();
  if (!formulaText) return { audience: null, label: 'Tout le monde', cond: '', who: '' };
  if (formulaText === OWNER_FORMULA) return { audience: { kind: 'owner' }, label: 'Owners', cond: '', who: formulaText };
  for (const audience of candidates(people)) {
    const who = audienceFormula(audience, people);
    const rest = who ? tail(formulaText, who) : null;
    if (rest !== null) return { audience, label: whoLabel(audience, people), cond: rest, who };
  }
  return splitEmail(formulaText, people) || { audience: null, label: 'Selon la formule', cond: formulaText, who: '' };
}

// Ce qui suit l'adresse en tête d'une formule : '' (rien), la condition sur la ligne, ou null si la formule n'a pas la forme que le widget écrit.
function emailCondition(formulaText, after) {
  if (!formulaText.startsWith('(')) return after === '' ? '' : null;
  if (after === ')') return '';
  return after.startsWith(') and (') && after.endsWith(')') ? after.slice(7, -1) : null;
}

// Une formule qui vise une personne par son adresse : { audience, label, cond, who }, ou null.
function splitEmail(formulaText, people) {
  const m = EMAIL.exec(formulaText);
  if (!m) return null;
  const cond = emailCondition(formulaText, formulaText.slice(m[0].length));
  if (cond === null) return null;
  const audience = { kind: 'email', value: JSON.parse(m[1]) };
  return { audience, label: whoLabel(audience, people), cond, who: audienceFormula(audience, people) };
}

const permsOf = text => { try { return parsePermissions(text); } catch (e) { return emptySet(); } };
const isEmpty = rule => !rule.aclFormula && !rule.permissionsText;
const colsKey = colIds => (colIds === '*' ? '*' : colIds.join(','));
const sameTarget = (a, b) => a.tableId === b.tableId && colsKey(a.colIds) === colsKey(b.colIds);

export function targetTitle(res) {
  if (res.tableId === '*') return 'Règles par défaut du document';
  if (res.tableId === '*SPECIAL') return 'Règles spéciales';
  if (res.colIds === '*') return `Table ${res.tableId}`;
  return `Table ${res.tableId} · ${res.colIds.length > 1 ? 'colonnes' : 'colonne'} ${res.colIds.join(', ')}`;
}

const rightsText = rights => RIGHTS.filter(([k]) => rights[k] === 'deny').map(([, label]) => label.toLowerCase()).join(', ') || 'aucun refus';

// Les règles du modèle voulu (`next`) comparées à celles du document (`base`) : nouvelle (sans identifiant connu du document), existante, modifiée
// (même identifiant, droits, formule ou cible changés) ou supprimée (présente dans le document, absente de `next`).
// `choices` : les choix du brouillon, qui portent la condition dite avec des mots. `tableOrder` : l'ordre des tables du document.
// `ignoreMemos` : les règles techniques du widget (la réserve de la table des sauvegardes) qu'on ne montre ni ne compte : la personne ne les a pas posées.
export function ruleRows({ base, next, choices = [], people = null, words = null, tableOrder = [], ignoreMemos = [] }) {
  const technical = rule => ignoreMemos.includes(rule.memo);
  const wordsOf = new Map(choices.map(c => [c.id, c.conditionText || '']));
  const before = rulesById(base);
  const rows = [];
  const seen = new Set();
  const make = (res, rule, status, prev) => rows.push(ruleRow(res, rule, status, { prev, people, words, wordsOf, index: rows.length }));
  for (const res of next.resources) {
    for (const rule of res.rules) {
      if (isEmpty(rule) || technical(rule)) continue;
      const prev = rule.id ? before.get(rule.id) : null;
      if (rule.id) seen.add(rule.id);
      make(res, rule, !prev ? 'new' : ruleChanged(prev, rule, res) ? 'mod' : 'keep', prev);
    }
  }
  for (const [id, { res, rule }] of before) if (!seen.has(id) && !isEmpty(rule) && !technical(rule)) make(res, rule, 'del', null);
  const counts = { new: 0, mod: 0, keep: 0, del: 0 };
  rows.forEach(r => { counts[r.status]++; });
  return { rows, counts, sections: sections(rows, tableOrder) };
}

// Les règles d'un modèle qui ont un identifiant, chacune avec sa ressource.
function rulesById(model) {
  const byId = new Map();
  for (const res of model.resources) for (const rule of res.rules) if (rule.id) byId.set(rule.id, { res, rule });
  return byId;
}

// La règle a-t-elle changé de droits, de formule ou de cible depuis le document ?
const ruleChanged = (prev, rule, res) => prev.rule.permissionsText !== rule.permissionsText || prev.rule.aclFormula !== rule.aclFormula || !sameTarget(prev.res, res);

// Ce que la règle disait avant d'être modifiée.
function wasText(prev, rule, res, { people, words }) {
  const was = [];
  if (prev.rule.permissionsText !== rule.permissionsText) was.push(`refusé avant : ${rightsText(permsOf(prev.rule.permissionsText))}`);
  if (prev.rule.aclFormula !== rule.aclFormula) was.push(`condition avant : ${formulaSentence(prev.rule.aclFormula, prev.res, { people, words }) || prev.rule.aclFormula || 'toujours'}`);
  if (!sameTarget(prev.res, res)) was.push(`cible avant : ${targetTitle(prev.res)}`);
  return was.join(' · ');
}

// Une ligne du panneau : la règle, qui elle vise, ce qu'elle refuse, et (si elle est modifiée) ce qu'elle disait avant.
function ruleRow(res, rule, status, { prev, people, words, wordsOf, index }) {
  const split = splitWho(rule.aclFormula, people);
  const row = {
    key: rule.id ? `r${rule.id}` : `n${rule.choiceId || index}`, status, tableId: res.tableId, colIds: res.colIds, target: targetTitle(res),
    who: split.label, audience: split.audience, cond: split.cond, condText: wordsOf.get(rule.choiceId) || '', rights: permsOf(rule.permissionsText), ruleId: rule.id || null,
    choiceId: rule.choiceId || null, origin: rule.origin, why: String(rule.memo || '').replace(/^Permissions\+ : /, ''), formula: rule.aclFormula, permissionsText: rule.permissionsText, memo: rule.memo || '',
  };
  // La règle dite avec des mots, toutes les règles comprises (celles écrites à la main aussi) ; `understood` est faux quand on n'a pas su la dire en entier.
  const said = ruleSentence(rule, res, { people, words });
  row.sentence = said.text;
  row.understood = said.understood;
  if (status === 'mod' && prev) row.was = wasText(prev, rule, res, { people, words });
  return row;
}

// Les règles rangées comme dans Grist : une section par table (les colonnes d'abord, puis la table entière), le document à la fin.
function sections(rows, tableOrder) {
  const rank = id => (id === '*' ? 1e6 : id === '*SPECIAL' ? 1e6 - 1 : (tableOrder.indexOf(id) + 1 || 1e5));
  const byTable = new Map();
  for (const row of rows) {
    if (!byTable.has(row.tableId)) byTable.set(row.tableId, new Map());
    const key = `${row.tableId}|${colsKey(row.colIds)}`;
    const blocks = byTable.get(row.tableId);
    if (!blocks.has(key)) blocks.set(key, { key, title: row.target, wide: row.colIds === '*', rows: [] });
    blocks.get(key).rows.push(row);
  }
  return [...byTable.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([tableId, blocks]) => ({
    tableId, title: tableId === '*' ? 'Règles par défaut du document' : tableId === '*SPECIAL' ? 'Règles spéciales' : `Table ${tableId}`,
    blocks: [...blocks.values()].sort((x, y) => Number(x.wide) - Number(y.wide)),
  }));
}

// Ce que cette règle retire à la personne, dit en effets d'icônes : 'hide' (lecture), 'nocreate', 'noupdate', 'nodelete'.
function denials(rights, onTable) {
  if (rights.read === 'deny') return ['hide'];
  const out = [];
  if (onTable && rights.create === 'deny') out.push('nocreate');
  if (rights.update === 'deny') out.push('noupdate');
  if (onTable && rights.delete === 'deny') out.push('nodelete');
  return out;
}

const ID_CONDITION = /^\$id == (\d+)$/;

// La règle vise-t-elle cette personne ? true / false / 'maybe' (la formule inconnue lit `rec` : selon la ligne).
// Un public reconnu est jugé sur sa partie « qui » seule ; la condition sur la ligne se lit à part.
function applies(rule, user, split) {
  try {
    const formula = split.audience ? split.who : (rule.tree || treeOf(rule.aclFormula));
    return compileFormula(typeof formula === 'string' ? treeOf(formula) : formula)({ user });
  } catch (e) {
    return e && e.code === 'NEED_ROW_DATA' ? 'maybe' : false;
  }
}

// Ce qui est caché ou limité pour une personne, table par table, d'après les règles du modèle voulu : { flags, items }.
//  - flags : les droits retirés sur toute la table ('hide', 'nocreate', 'noupdate', 'nodelete'), chacun avec la règle qui le pose ;
//  - items : les colonnes cachées ou non modifiables, et les lignes (une ligne précise ou une condition) cachées, non modifiables ou non supprimables.
// Chaque élément garde `choiceId` (choix du brouillon) ou `ruleId` (règle du document) : c'est ce qu'on retire pour le rétablir.
export function appliedByTable({ next, user, people = null, words = null, choices = [], ignoreMemos = [] }) {
  const out = new Map();
  const wordsOf = new Map(choices.map(c => [c.id, c.conditionText || '']));
  for (const res of next.resources) {
    if (res.tableId === '*' || res.tableId === '*SPECIAL') continue;
    const above = []; // les règles du dessus, dans la même liste : une règle qui accorde déjà un droit à cette personne l'emporte sur un refus placé plus bas
    for (const rule of res.rules) {
      if (isEmpty(rule) || ignoreMemos.includes(rule.memo)) continue;
      const { flags, items } = ruleDenials(res, rule, { user, people, words, wordsOf, granted: decidedAbove(above, user) });
      above.push(prepare(rule));
      if (!flags.length && !items.length) continue;
      if (!out.has(res.tableId)) out.set(res.tableId, { flags: [], items: [] });
      out.get(res.tableId).flags.push(...flags);
      out.get(res.tableId).items.push(...items);
    }
  }
  return out;
}

// Ce qu'une seule règle retire à la personne : { flags, items }, deux listes vides si la règle ne la vise pas.
// `granted` : ce que les règles du dessus décident déjà pour cette personne, droit par droit (voir decidedAbove) : un droit qu'elles accordent n'est pas retiré par ce refus (mesuré dans Grist :
// l'ordre décide, la première règle qui vise la personne l'emporte).
function ruleDenials(res, rule, { user, people, words, wordsOf, granted = {} }) {
  const split = splitWho(rule.aclFormula, people);
  const hit = applies(rule, user, split);
  if (!hit) return { flags: [], items: [] };
  const own = permsOf(rule.permissionsText);
  const rights = Object.fromEntries(Object.entries(own).map(([bit, value]) => [bit, value === 'deny' && granted[bit] === 'allow' ? '' : value]));
  const source = { choiceId: rule.choiceId || null, ruleId: rule.id || null, origin: rule.origin };
  if (res.colIds !== '*') return { flags: [], items: columnItems(res, rights, { partial: Boolean(split.cond) || hit === 'maybe', source }) };
  if (!split.cond && hit === true) return { flags: denials(rights, true).map(effect => ({ scope: 'table', effect, tableId: res.tableId, ...source })), items: [] };
  return { flags: [], items: rowItems(res, rule, rights, { split, words, wordsOf, source }) };
}

// Les colonnes cachées ou non modifiables par une règle de colonnes.
function columnItems(res, rights, { partial, source }) {
  return res.colIds.flatMap(colId => denials(rights, false).map(effect => ({ scope: 'column', effect, tableId: res.tableId, colId, partial, ...source })));
}

// Les lignes cachées, non modifiables ou non supprimables par une règle de table à condition sur la ligne.
function rowItems(res, rule, rights, { split, words, wordsOf, source }) {
  const condition = split.cond || rule.aclFormula;
  const id = ID_CONDITION.exec(condition);
  const conditionText = wordsOf.get(rule.choiceId) || rowConditionSentence(condition, res, words) || '';
  return denials(rights, false).map(effect => ({ scope: 'rows', effect, tableId: res.tableId, condition, conditionText, rowId: id ? Number(id[1]) : null, ...source }));
}

const EFFECT_WORD = { hide: 'cachées', noupdate: 'non modifiables', nodelete: 'non supprimables', nocreate: 'sans ajout' };
const EFFECT_ONE = { hide: 'cachée', noupdate: 'non modifiable', nodelete: 'non supprimable', nocreate: 'sans ajout' };

// La phrase d'une pastille : « Colonne Salaire cachée », « Ligne n° 2 non modifiable », « Lignes où Statut = « Secret » cachées ».
export function itemText(item) {
  if (item.scope === 'column') return `Colonne ${item.colId} ${EFFECT_ONE[item.effect]}${item.partial ? ' (sur certaines lignes)' : ''}`;
  if (item.rowId) return `Ligne n° ${item.rowId} ${EFFECT_ONE[item.effect]}`;
  return `Lignes où ${item.conditionText || item.condition} ${EFFECT_WORD[item.effect]}`;
}
export { EFFECT_ONE, EFFECT_WORD };

// Les identifiants des lignes qui répondent à une condition (« les lignes où Statut = Secret »), pour les montrer avant de poser la règle.
// `rows` : lignes telles que fetchRows les rend. Rend null si la condition ne se lit pas ou a besoin d'autre chose que de la ligne.
export function matchingRows(condition, rows, user) {
  let test;
  try { test = compileFormula(parseFormula(condition)); } catch (e) { return null; }
  const ids = [];
  for (const row of rows) {
    try { if (test({ user, rec: new RowView(row), newRec: new RowView(row) })) ids.push(row.id); } catch (e) { return null; }
  }
  return ids;
}
