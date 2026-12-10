// Le modèle des règles : les lignes de _grist_ACLResources et _grist_ACLRules lues en ressources
// ordonnées, chacune avec ses règles dans l'ordre de Grist (rulePos). Le brouillon (draft.js) part
// d'une copie de ce modèle ; diff.js rend les actions qui font passer le document de l'un à l'autre.
import { parseFormula } from '../formula/formula-parse.js';

export const MEMO_PREFIX = 'Permissions+';

// L'arbre d'une formule : celui de Grist s'il est là (règle posée), sinon le nôtre. Une formule que
// nous ne savons pas lire garde son erreur, que la simulation montre comme Grist le ferait.
export function treeOf(aclFormula, parsedJson) {
  if (parsedJson) {
    try {
      return JSON.parse(parsedJson);
    } catch (e) {
      /* on relit la formule ci-dessous */
    }
  }
  try {
    return parseFormula(aclFormula);
  } catch (e) {
    return ['Error', String(e.message || e)];
  }
}

const colIdsOf = text =>
  text === '*'
    ? '*'
    : String(text || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
export const resourceKey = (tableId, colIds) => `${tableId}|${colIds === '*' ? '*' : [...colIds].sort().join(',')}`;

// Lit le modèle. `resources`, `rules` : lignes telles que fetchTable les rend (une ligne = un objet).
export function readModel(resources, rules) {
  const byId = new Map();
  const list = [];
  for (const r of resources) {
    if (!r.tableId) continue; // ressource vide des documents neufs : Grist la remplace lui-même, on n'y touche pas
    const res = { id: r.id, tableId: r.tableId, colIds: colIdsOf(r.colIds), rules: [] };
    byId.set(r.id, res);
    list.push(res);
  }
  const userAttributes = [];
  const sorted = [...rules].sort((a, b) => (a.rulePos || 0) - (b.rulePos || 0));
  for (const rule of sorted) {
    if (rule.userAttributes) {
      try {
        userAttributes.push({ id: rule.id, rulePos: rule.rulePos, ...JSON.parse(rule.userAttributes) });
      } catch (e) {
        userAttributes.push({ id: rule.id, rulePos: rule.rulePos, broken: true, raw: rule.userAttributes });
      }
      continue;
    }
    const res = byId.get(rule.resource);
    if (!res) continue;
    res.rules.push({
      id: rule.id,
      aclFormula: rule.aclFormula || '',
      permissionsText: rule.permissionsText || '',
      memo: rule.memo || '',
      tree: treeOf(rule.aclFormula, rule.aclFormulaParsed),
      origin: 'existing',
    });
  }
  return { resources: list, userAttributes };
}

export function cloneModel(model) {
  return {
    resources: model.resources.map(r => ({ ...r, colIds: r.colIds === '*' ? '*' : [...r.colIds], rules: r.rules.map(x => ({ ...x })) })),
    userAttributes: model.userAttributes.map(u => ({ ...u })),
  };
}

function findResource(model, tableId, colIds) {
  const key = resourceKey(tableId, colIds);
  return model.resources.find(r => resourceKey(r.tableId, r.colIds) === key) || null;
}

export function ensureResource(model, tableId, colIds) {
  let res = findResource(model, tableId, colIds);
  if (!res) {
    res = { id: null, tableId, colIds, rules: [] };
    model.resources.push(res);
  }
  return res;
}

// La règle « tous les autres » : sans condition. Grist veut qu'elle soit la dernière de sa liste (sa ressource) et refuse toute règle qui vient après elle
// (« ACLRule N invalid because listed after default rule ») : elle répondrait à tout le monde, la suivante ne servirait jamais.
export const isDefaultRule = rule => !rule.aclFormula;

// Les règles `added` placées à la suite de `rules`, mais avant la règle « tous les autres » si la liste en finit par une : elles passent après les règles précises, jamais après le défaut.
export function appendRules(rules, added) {
  const last = rules[rules.length - 1];
  if (!added.length || !last || !isDefaultRule(last)) return [...rules, ...added];
  return [...rules.slice(0, -1), ...added, last];
}

// Les règles qui viennent après une règle « tous les autres » de leur ressource : `[{ resource, rule }]`. Grist refuserait ces règles ; aucun geste du widget n'en produit.
export function misplacedDefaults(model) {
  return model.resources.flatMap(resource => {
    const at = resource.rules.findIndex(isDefaultRule);
    return at >= 0 ? resource.rules.slice(at + 1).map(rule => ({ resource, rule })) : [];
  });
}

// La ressource propre à une colonne. Si la colonne partage une ressource avec d'autres (« A,B »), elle
// en sort avec une copie de ses règles : ce qui valait pour elle vaut encore, et une règle ajoutée pour
// elle ne touche pas ses voisines.
export function columnResource(model, tableId, colId) {
  const own = findResource(model, tableId, [colId]);
  if (own) return own;
  const shared = model.resources.find(r => r.tableId === tableId && r.colIds !== '*' && r.colIds.includes(colId));
  const res = { id: null, tableId, colIds: [colId], rules: [] };
  if (shared) {
    shared.colIds = shared.colIds.filter(c => c !== colId);
    res.rules = shared.rules.map(r => ({ ...r, id: null, origin: r.origin === 'existing' ? 'split' : r.origin }));
    if (!shared.colIds.length) {
      shared.rules = [];
      shared.dropped = true;
    }
  }
  model.resources.push(res);
  return res;
}

// Tables et colonnes que nomment les règles et qui n'existent plus (Grist refuse alors tout changement) : celles des règles, et celles des liens vers une table de personnes
// (« propriétés d'utilisateur » : la table, ou la colonne de recherche, a été supprimée ; Grist refuse pareil, « Invalid columns in User Attribute rules »).
export function missingEntities(model, schema) {
  const problems = [];
  for (const res of model.resources) {
    if (res.tableId === '*' || res.tableId === '*SPECIAL' || !res.rules.length) continue;
    const table = schema.tables.get(res.tableId);
    if (!table) {
      problems.push({ kind: 'table', tableId: res.tableId, resource: res });
      continue;
    }
    if (res.colIds === '*') continue;
    for (const colId of res.colIds)
      if (!table.columns.some(c => c.colId === colId)) problems.push({ kind: 'column', tableId: res.tableId, colId, resource: res });
  }
  for (const attr of model.userAttributes) {
    if (attr.broken || !attr.tableId) continue;
    const table = schema.tables.get(attr.tableId);
    const found = { tableId: attr.tableId, colId: attr.lookupColId, attr, resource: { rules: [] } };
    if (!table) problems.push({ kind: 'attribute', ...found });
    else if (attr.lookupColId && !table.columns.some(c => c.colId === attr.lookupColId))
      problems.push({ kind: 'attribute-column', ...found });
  }
  return problems;
}

// Ce problème est-il sûr ? Quand une règle ferme des tables aux propriétaires, Grist leur rend un nom vide : une table « introuvable » est alors peut-être seulement fermée, et la
// retirer avec « Réparer » ouvrirait ce que la règle ferme. Une colonne introuvable est toujours disparue.
export const certainlyMissing = (problem, schema) => problem.kind.endsWith('column') || !schema.tables.has('');

// Les lignes de règles que « Réparer » retire pour ce problème : les règles de la ressource, ou le lien vers la table des personnes.
export const problemRuleIds = problem => (problem.attr ? [problem.attr.id] : problem.resource.rules.map(r => r.id)).filter(Boolean);

// Le brouillon a-t-il déjà réglé ce problème ? Les règles sont retirées, ou le lien est remplacé par un autre lien de même nom (« Types d'utilisateurs » : relier une autre table).
export const problemSettled = (problem, draft) =>
  problemRuleIds(problem).every(id => draft.removed.includes(id)) ||
  Boolean(problem.attr && draft.link && draft.link.attrName === problem.attr.name);

// Les règles d'une sauvegarde, lues pour être rétablies dans CE document : ce que la sauvegarde dit d'une table ou d'une colonne supprimée depuis est laissé de côté (Grist refuserait toute
// la sauvegarde : « Invalid tables in rules »). Rend { model, gone } ; `gone` : les problèmes écartés (voir missingEntities), pour le dire à la personne.
export function restoredModel(resources, rules, schema) {
  const model = readModel(resources, rules);
  const gone = missingEntities(model, schema).filter(p => certainlyMissing(p, schema));
  for (const p of gone) {
    if (p.kind === 'table') p.resource.rules = [];
    else if (p.kind === 'column') p.resource.colIds = p.resource.colIds.filter(c => c !== p.colId);
    else model.userAttributes = model.userAttributes.filter(u => u !== p.attr);
  }
  for (const res of model.resources) if (res.colIds !== '*' && !res.colIds.length) res.rules = [];
  return { model, gone };
}

// Ce que dit un problème de table, de colonne ou de lien disparus, en mots (« la table « Taches » », « la colonne « X » de « T » », « le lien « Personne » »).
export function whatIsGone(p) {
  if (p.kind === 'table') return `la table « ${p.tableId} »`;
  if (p.kind === 'column') return `la colonne « ${p.colId} » de la table « ${p.tableId} »`;
  if (p.kind === 'attribute') return `le lien « ${p.attr.name} » vers la table « ${p.tableId} »`;
  return `le lien « ${p.attr.name} » vers la colonne « ${p.colId} » de « ${p.tableId} »`;
}
