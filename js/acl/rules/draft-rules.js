// Les règles que le brouillon pose telles quelles (`draft.rules`, voir draft.js) : les rétablir (une table fermée par une règle du document entier se rouvre par une exception de queue),
// et poser celles qui sont copiées d'un autre public juste après leur règle source. Aucun DOM : des fonctions sur des listes de règles.
import { MEMO_PREFIX, ensureResource, treeOf } from './model.js';

// Les règles posées telles quelles (`draft.rules`) une fois ces éléments rétablis :
//  - une règle du brouillon qui produit l'élément (`rawId`) est retirée ;
//  - un élément retiré par une règle du document entier (`docWide`, voir rules-applied.js) ou par une règle de tête qu'un geste « tout retirer » a posée sur la table (`gesture`) :
//    la table reprend ses droits pour ce public. Les règles de tête du geste sur cette table (tables et colonnes) partent, et une règle de queue accorde à ce public les droits que le
//    document entier lui retirait : elle ne décide qu'après les règles propres de la table, qui restent donc en vigueur.
export function restoredRules(rules, items) {
  const dropIds = new Set(items.map(i => i.rawId).filter(Boolean));
  const targets = items.filter(i => i.docWide || i.gesture);
  const same = (rule, target) => rule.tableId === target.tableId && rule.aclFormula === target.aclFormula;
  const gone = rule => dropIds.has(rule.rawId) || (rule.gesture && rule.permissionsText.includes('-') && targets.some(t => same(rule, t)));
  const grants = new Map();
  const grant = (target, letters) => {
    const key = `${target.tableId}\n${target.aclFormula}`;
    if (!grants.has(key)) grants.set(key, { target, letters: new Set() });
    for (const letter of letters) grants.get(key).letters.add(letter);
  };
  for (const target of targets) if (target.docWide) grant(target, target.grant);
  for (const rule of rules) if (gone(rule) && rule.gesture && rule.colIds === '*') grant(rule, deniedLetters(rule.permissionsText));
  const kept = rules.filter(rule => !gone(rule));
  const fresh = [...grants.values()]
    .map(({ target, letters }) => exceptionRule(target, [...letters].join('')))
    .filter(rule => !kept.some(r => covers(r, rule)));
  return [...fresh, ...kept];
}

// Les lettres de droits qu'un texte comme « +R-CUD » refuse (« CUD »).
const deniedLetters = text => (/-([CRUD]+)/.exec(text) || ['', ''])[1];
const covers = (have, want) =>
  have.tail &&
  have.tableId === want.tableId &&
  have.aclFormula === want.aclFormula &&
  [...want.permissionsText.slice(1)].every(l => have.permissionsText.startsWith('+') && have.permissionsText.includes(l));

// La règle de queue qui rouvre une table à un public (« exception à la règle du document entier »), posée après les règles propres de la table.
function exceptionRule({ tableId, aclFormula }, letters) {
  const ordered = [...'CRUD'].filter(l => letters.includes(l)).join('');
  return {
    rawId: newRawId(),
    tableId,
    colIds: '*',
    aclFormula,
    permissionsText: `+${ordered}`,
    memo: `${MEMO_PREFIX} : la table « ${tableId} » garde ses droits (exception à une règle sur tout le document)`,
    tail: true,
  };
}

// Un identifiant pour une règle posée telle quelle (voir `draft.rules`) : unique dans ce brouillon, jamais envoyé à Grist.
export const newRawId = () => `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Les règles copiées d'un autre public (copy-rights.js) : chacune se pose juste après sa règle source (`afterId` : identifiant de la règle du document ou `rawId` d'une règle du brouillon),
// pour garder la même place que la source par rapport aux règles plus larges. La source retirée ou disparue : en tête de la liste.
export function placeCopies(out, draft) {
  for (const rule of (draft.rules || []).filter(r => r.afterId !== undefined && r.afterId !== null)) {
    const res = ensureResource(out, rule.tableId, rule.colIds || '*');
    const at = res.rules.findIndex(r => r.id === rule.afterId || r.rawId === rule.afterId);
    const placed = { id: null, tree: treeOf(rule.aclFormula), origin: 'draft', ...rule };
    res.rules.splice(at >= 0 ? at + 1 : 0, 0, placed);
  }
}
