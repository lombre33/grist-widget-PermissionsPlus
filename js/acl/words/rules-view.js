// Les règles dites avec des mots pour le panneau « Règles d'accès » (comme la page des règles de Grist, avec ce qui est nouveau, existant, modifié ou supprimé par rapport au document).
// Aucune interface ici : de simples listes, essayables sans navigateur. Les pastilles des éléments cachés ou limités sont dans rules-applied.js.
import { lenientPermissions } from '../rules/permissions.js';
import { formulaSentence, ruleSentence } from './phrase.js';
import { splitWho } from './rules-who.js';

export const RIGHTS = [
  ['read', 'Lire', 'R'],
  ['update', 'Modifier', 'U'],
  ['create', 'Créer', 'C'],
  ['delete', 'Supprimer', 'D'],
];

const isEmpty = rule => !rule.aclFormula && !rule.permissionsText;
// Les règles d'une section qui disent quelque chose, sans celles que le widget pose pour son propre compte (`ignoreMemos`).
export const liveRules = (res, ignoreMemos) => res.rules.filter(rule => !isEmpty(rule) && !ignoreMemos.includes(rule.memo));
const colsKey = colIds => (colIds === '*' ? '*' : colIds.join(','));
const sameTarget = (a, b) => a.tableId === b.tableId && colsKey(a.colIds) === colsKey(b.colIds);

function targetTitle(res) {
  if (res.tableId === '*') return 'Règles par défaut du document';
  if (res.tableId === '*SPECIAL') return 'Règles spéciales';
  if (res.colIds === '*') return `Table ${res.tableId}`;
  return `Table ${res.tableId} · ${res.colIds.length > 1 ? 'colonnes' : 'colonne'} ${res.colIds.join(', ')}`;
}

const rightsText = rights =>
  RIGHTS.filter(([k]) => rights[k] === 'deny')
    .map(([, label]) => label.toLowerCase())
    .join(', ') || 'aucun refus';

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
  rows.forEach(r => {
    counts[r.status]++;
  });
  return { rows, counts, sections: sections(rows, tableOrder) };
}

// Les règles d'un modèle qui ont un identifiant, chacune avec sa ressource.
function rulesById(model) {
  const byId = new Map();
  for (const res of model.resources) for (const rule of res.rules) if (rule.id) byId.set(rule.id, { res, rule });
  return byId;
}

// La règle a-t-elle changé de droits, de formule ou de cible depuis le document ?
const ruleChanged = (prev, rule, res) =>
  prev.rule.permissionsText !== rule.permissionsText || prev.rule.aclFormula !== rule.aclFormula || !sameTarget(prev.res, res);

// Ce que la règle disait avant d'être modifiée.
function wasText(prev, rule, res, { people, words }) {
  const was = [];
  if (prev.rule.permissionsText !== rule.permissionsText)
    was.push(`refusé avant : ${rightsText(lenientPermissions(prev.rule.permissionsText))}`);
  if (prev.rule.aclFormula !== rule.aclFormula)
    was.push(
      `condition avant : ${formulaSentence(prev.rule.aclFormula, prev.res, { people, words }) || prev.rule.aclFormula || 'toujours'}`,
    );
  if (!sameTarget(prev.res, res)) was.push(`cible avant : ${targetTitle(prev.res)}`);
  return was.join(' · ');
}

// Une ligne du panneau : la règle, qui elle vise, ce qu'elle refuse, et (si elle est modifiée) ce qu'elle disait avant.
function ruleRow(res, rule, status, { prev, people, words, wordsOf, index }) {
  const split = splitWho(rule.aclFormula, people);
  const row = {
    key: rule.id ? `r${rule.id}` : `n${rule.choiceId || index}`,
    status,
    tableId: res.tableId,
    colIds: res.colIds,
    target: targetTitle(res),
    who: split.label,
    audience: split.audience,
    cond: split.cond,
    condText: wordsOf.get(rule.choiceId) || '',
    rights: lenientPermissions(rule.permissionsText),
    ruleId: rule.id || null,
    choiceId: rule.choiceId || null,
    choiceIds: rule.choiceIds || (rule.choiceId ? [rule.choiceId] : []),
    baseline: Boolean(rule.baseline),
    origin: rule.origin,
    why: String(rule.memo || '').replace(/^Permissions\+ : /, ''),
    formula: rule.aclFormula,
    permissionsText: rule.permissionsText,
    memo: rule.memo || '',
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
  const rank = id => (id === '*' ? 1e6 : id === '*SPECIAL' ? 1e6 - 1 : tableOrder.indexOf(id) + 1 || 1e5);
  const byTable = new Map();
  for (const row of rows) {
    if (!byTable.has(row.tableId)) byTable.set(row.tableId, new Map());
    const key = `${row.tableId}|${colsKey(row.colIds)}`;
    const blocks = byTable.get(row.tableId);
    if (!blocks.has(key)) blocks.set(key, { key, title: row.target, wide: row.colIds === '*', rows: [] });
    blocks.get(key).rows.push(row);
  }
  return [...byTable.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([tableId, blocks]) => ({
      tableId,
      title: tableId === '*' ? 'Règles par défaut du document' : tableId === '*SPECIAL' ? 'Règles spéciales' : `Table ${tableId}`,
      blocks: [...blocks.values()].sort((x, y) => Number(x.wide) - Number(y.wide)),
    }));
}

// Ce que cette règle retire à la personne, dit en effets d'icônes : 'hide' (lecture), 'nocreate', 'noupdate', 'nodelete'.
