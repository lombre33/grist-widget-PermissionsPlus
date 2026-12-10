// Les actions qui font passer les règles du document au modèle voulu, en un seul lot (un seul
// rechargement du document). Même méthode que la page « Règles d'accès » de Grist (AccessRules.ts,
// syncRecords) : ressources gardées par leur identifiant, nouvelles à identifiant négatif, règles
// ajoutées en un BulkAddRecord avec leurs positions, les autres mises à jour ou retirées.
//
// Les positions : `rulePos` est une colonne « PositionNumber » de Grist, dont chaque valeur écrite n'est qu'un REPÈRE d'insertion (Grist cherche entre quelles lignes elle tombe,
// puis choisit lui-même une valeur entre elles : sans cela deux lignes ne seraient jamais au même rang). Réécrire des numéros 1, 2, 3… à des règles qui ont déjà des positions
// décimales (celles que Grist a rangées après un premier lot) les remet dans un autre ordre et peut placer une règle après « Tous les autres » (« listed after default rule »).
// Ici les règles qui gardent leur ordre ne sont pas touchées ; celles qui sont neuves (ou qui changent de place) sont ajoutées d'un seul lot, avec des repères pris entre
// les positions des règles voisines de la MÊME ressource : seul l'ordre à l'intérieur d'une ressource compte pour Grist.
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

// Les listes de règles voulues, une par ressource, dans l'ordre de Grist : sur la ressource du document, d'abord les attributs de l'utilisateur, puis ses règles.
function wantedLists(resources, userAttributes) {
  const docRes = resources.find(r => r.tableId === '*');
  return resources.map(res => {
    const rules = res.rules.map(rule => ({
      id: rule.id || null,
      resource: res.rowId,
      aclFormula: rule.aclFormula,
      permissionsText: rule.permissionsText,
      memo: rule.memo || '',
    }));
    const attributes =
      res === docRes
        ? userAttributes.map(ua => {
            const { id, rulePos, broken, raw, ...spec } = ua;
            return { id, resource: res.rowId, userAttributes: broken ? raw : JSON.stringify(spec) };
          })
        : [];
    return { resource: res.rowId, wanted: [...attributes, ...rules] };
  });
}

// Les colonnes où la règle voulue diffère de celle que Grist garde (jamais la position : voir plus haut).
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

const positionOf = rule => Number(rule.rulePos) || 0;

// Les indices de la plus longue suite de positions strictement croissantes : les règles qui peuvent rester où elles sont, sans changer l'ordre de leur ressource.
function longestIncreasing(positions) {
  const best = positions.map(() => 1);
  const before = positions.map(() => -1);
  let last = -1;
  positions.forEach((pos, i) => {
    for (let j = 0; j < i; j++) {
      if (positions[j] < pos && best[j] + 1 > best[i]) {
        best[i] = best[j] + 1;
        before[i] = j;
      }
    }
    if (last < 0 || best[i] > best[last]) last = i;
  });
  const chosen = new Set();
  for (let i = last; i >= 0; i = before[i]) chosen.add(i);
  return chosen;
}

// Les repères des règles à ajouter dans cette liste : chaque suite de règles à poser tient entre la règle qui reste avant elle et celle qui reste après (leurs positions), répartie
// régulièrement ; à la fin ou au début d'une liste, juste après ou juste avant sa dernière ou sa première règle restée en place ; sans règle restée en place, à la fin du document.
function hintsFor(list, stays, old, endOf) {
  const hints = new Map();
  let at = 0;
  let before = null;
  while (at < list.wanted.length) {
    const rule = list.wanted[at];
    if (stays.has(rule)) {
      before = positionOf(old.get(rule.id));
      at++;
      continue;
    }
    let to = at;
    while (to < list.wanted.length && !stays.has(list.wanted[to])) to++;
    const after = to < list.wanted.length ? positionOf(old.get(list.wanted[to].id)) : null;
    const count = to - at;
    for (let k = 1; k <= count; k++) {
      let hint;
      if (before !== null && after !== null) hint = before + ((after - before) * k) / (count + 1);
      else if (before !== null) hint = before + k;
      else if (after !== null) hint = after - 1 + k / (count + 1);
      else hint = endOf();
      hints.set(list.wanted[at + k - 1], hint);
    }
    before = hints.get(list.wanted[to - 1]);
    at = to;
  }
  return hints;
}

function ruleActions(currentRules, resources, userAttributes) {
  const old = new Map(currentRules.map(r => [r.id, r]));
  let end = Math.max(0, ...currentRules.map(positionOf));
  const endOf = () => ++end;
  const actions = [];
  const kept = new Set();
  const adds = [];
  for (const list of wantedLists(resources, userAttributes)) {
    // Une règle garde sa place si elle est déjà dans cette ressource et si ses positions restent dans l'ordre voulu ; les autres sont retirées puis ajoutées à leur place.
    const known = list.wanted.filter(rule => rule.id && old.get(rule.id) && old.get(rule.id).resource === list.resource);
    const inOrder = longestIncreasing(known.map(rule => positionOf(old.get(rule.id))));
    const stays = new Set(known.filter((_, i) => inOrder.has(i)));
    const hints = hintsFor(list, stays, old, endOf);
    for (const rule of list.wanted) {
      if (!stays.has(rule)) {
        adds.push({ ...rule, rulePos: hints.get(rule) });
        continue;
      }
      kept.add(rule.id);
      const changes = changedColumns(old.get(rule.id), rule);
      if (Object.keys(changes).length) actions.push(['UpdateRecord', RULES, rule.id, changes]);
    }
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
