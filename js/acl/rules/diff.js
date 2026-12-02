// Les actions qui font passer les règles du document au modèle voulu, en un seul lot (un seul
// rechargement du document). Même méthode que la page « Règles d'accès » de Grist (AccessRules.ts,
// syncRecords) : ressources gardées par leur identifiant, nouvelles à identifiant négatif, règles
// ajoutées en un BulkAddRecord avec leurs positions, les autres mises à jour ou retirées.
import { resourceKey } from './model.js';

const RES = '_grist_ACLResources';
const RULES = '_grist_ACLRules';
const colText = colIds => (colIds === '*' ? '*' : colIds.join(','));

// Ressources finales : les vides partent (sauf celle du document, qui porte les attributs des personnes),
// celles qui ont la même cible sont fusionnées (Grist refuse deux ressources « table entière » pour une table).
function finalResources(model) {
  const merged = new Map();
  for (const res of model.resources) {
    if (res.dropped) continue;
    const key = resourceKey(res.tableId, res.colIds);
    if (merged.has(key)) merged.get(key).rules.push(...res.rules);
    else merged.set(key, { ...res, rules: [...res.rules] });
  }
  return [...merged.values()].filter(r => r.rules.length || (r.tableId === '*' && model.userAttributes.length));
}

// `current` : { resources, rules } (lignes de fetchTable) ; `model` : le modèle voulu.
export function diffActions(allCurrent, model) {
  // Les lignes d'une ressource sans table (documents neufs) restent telles quelles : Grist les lit sans problème.
  const emptyIds = new Set(allCurrent.resources.filter(r => !r.tableId).map(r => r.id));
  const current = {
    resources: allCurrent.resources.filter(r => r.tableId),
    rules: allCurrent.rules.filter(r => !emptyIds.has(r.resource)),
  };
  const actions = [];
  const resources = finalResources(model);
  if (model.userAttributes.length && !resources.some(r => r.tableId === '*')) {
    resources.unshift({ id: null, tableId: '*', colIds: '*', rules: [] });
  }
  const oldRes = new Map(current.resources.map(r => [r.id, r]));
  const keep = new Set();
  let nextNew = 0;
  const added = [];
  for (const res of resources) {
    const old = res.id && oldRes.get(res.id);
    if (old) {
      keep.add(res.id);
      res.rowId = res.id;
      if (old.tableId !== res.tableId || old.colIds !== colText(res.colIds)) {
        actions.push(['UpdateRecord', RES, res.id, { tableId: res.tableId, colIds: colText(res.colIds) }]);
      }
    } else {
      res.rowId = --nextNew;
      added.push(res);
    }
  }
  if (added.length) {
    actions.unshift([
      'BulkAddRecord',
      RES,
      added.map(r => r.rowId),
      { tableId: added.map(r => r.tableId), colIds: added.map(r => colText(r.colIds)) },
    ]);
  }
  actions.push(...ruleActions(current.rules, resources, model.userAttributes));
  const dropRes = current.resources.filter(r => !keep.has(r.id)).map(r => r.id);
  if (dropRes.length) actions.push(['BulkRemoveRecord', RES, dropRes]);
  return actions;
}

// Les règles voulues, dans l'ordre de Grist : d'abord les attributs de l'utilisateur (sur la ressource du document), puis les règles de chaque ressource.
function wantedRules(resources, userAttributes) {
  const docRes = resources.find(r => r.tableId === '*');
  let pos = 0;
  const wanted = userAttributes.map(ua => {
    const { id, rulePos, broken, raw, ...spec } = ua;
    return { id, resource: docRes.rowId, rulePos: ++pos, userAttributes: broken ? raw : JSON.stringify(spec) };
  });
  for (const res of resources) {
    for (const rule of res.rules) {
      wanted.push({
        id: rule.id || null,
        resource: res.rowId,
        rulePos: ++pos,
        aclFormula: rule.aclFormula,
        permissionsText: rule.permissionsText,
        memo: rule.memo || '',
      });
    }
  }
  return wanted;
}

// Les colonnes où la règle voulue diffère de celle que Grist garde.
function changedColumns(previous, wanted) {
  const changes = {};
  for (const key of Object.keys(wanted)) {
    if (key !== 'id' && (previous[key] ?? '') !== (wanted[key] ?? '')) changes[key] = wanted[key];
  }
  return changes;
}

const RULE_COLUMNS = ['resource', 'rulePos', 'aclFormula', 'permissionsText', 'memo', 'userAttributes'];
const emptyValue = col => (col === 'resource' || col === 'rulePos' ? 0 : '');

// L'ajout, en un seul lot, de toutes les règles nouvelles.
function addRulesAction(adds) {
  const values = {};
  for (const col of RULE_COLUMNS) values[col] = adds.map(add => (add[col] === undefined ? emptyValue(col) : add[col]));
  return ['BulkAddRecord', RULES, adds.map(() => null), values];
}

function ruleActions(currentRules, resources, userAttributes) {
  const old = new Map(currentRules.map(r => [r.id, r]));
  const actions = [];
  const kept = new Set();
  const adds = [];
  for (const wanted of wantedRules(resources, userAttributes)) {
    const previous = wanted.id && old.get(wanted.id);
    if (!previous) {
      adds.push(wanted);
      continue;
    }
    kept.add(wanted.id);
    const changes = changedColumns(previous, wanted);
    if (Object.keys(changes).length) actions.push(['UpdateRecord', RULES, wanted.id, changes]);
  }
  const removed = currentRules.filter(r => !kept.has(r.id)).map(r => r.id);
  if (removed.length) actions.unshift(['BulkRemoveRecord', RULES, removed]);
  if (adds.length) actions.push(addRulesAction(adds));
  return actions;
}

// Résumé du lot, pour la fenêtre de validation.
export function summarize(actions) {
  const count = { added: 0, changed: 0, removed: 0 };
  for (const [name, table, ids] of actions) {
    if (table !== RULES) continue;
    const n = Array.isArray(ids) ? ids.length : 1;
    if (name.includes('Add')) count.added += n;
    else if (name.includes('Remove')) count.removed += n;
    else count.changed += n;
  }
  return count;
}
