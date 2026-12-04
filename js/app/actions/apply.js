// Validation : vérifier le brouillon, sauvegarder les règles actuelles, appliquer en un seul lot, relire ce que
// Grist a rangé et revenir en arrière si ce n'est pas ce qu'on voulait. Grist recharge le document après un
// changement de règles (donc le widget) : ce qui doit survivre au rechargement est écrit avant (voir persist.js).
import { diffActions, summarize } from '../../acl/rules/diff.js';
import { readModel } from '../../acl/rules/model.js';
import { Ruler, viewOfTable } from '../../acl/simulate/ruler.js';
import { STORAGE_TABLE } from './storage.js';
import { NO_DESCRIPTION, backupContent } from './backups.js';
import { friendlyGristError } from '../state/role.js';

// Une règle du brouillon, en une ligne comparable à ce que Grist rendra.
const fingerprint = (res, rule) =>
  `${res.tableId}|${res.colIds === '*' ? '*' : res.colIds.join(',')}|${rule.aclFormula}|${rule.permissionsText}`;

function expectedRules(model) {
  return model.resources.flatMap(res => res.rules.filter(r => r.origin === 'draft' || r.origin === 'edited').map(r => fingerprint(res, r)));
}

// Ce qui empêcherait d'appliquer, ou qui mérite d'être dit avant : { errors: [texte], warnings: [texte] }.
export function checkBeforeApply(store) {
  const { state } = store;
  const next = store.effectiveModel();
  const errors = [];
  const warnings = [];
  for (const res of next.resources) {
    for (const rule of res.rules) {
      if (rule.tree && rule.tree[0] === 'Error')
        errors.push(`La formule « ${rule.aclFormula} » (${res.tableId}) n'est pas valide : ${rule.tree[1]}`);
    }
  }
  const stale = state.problems.filter(p => !p.resource.rules.every(r => r.id && state.draft.removed.includes(r.id)));
  for (const p of stale) {
    errors.push(
      p.kind === 'table'
        ? `Une règle existante vise la table « ${p.tableId} » qui n'existe plus${state.schema.tables.has('') ? ' ou que les propriétaires ne peuvent plus lire (voir « Points à vérifier »)' : ''} : Grist refuserait tout changement. Retirez-la d'abord (bouton « Réparer »).`
        : `Une règle existante vise la colonne « ${p.colId} » de « ${p.tableId} » qui n'existe plus : Grist refuserait tout changement. Retirez-la d'abord (bouton « Réparer »).`,
    );
  }
  const ruler = new Ruler(next);
  const owner = store.userOf({ kind: 'owner' });
  const locked = [...state.schema.tables.keys()].filter(t => viewOfTable(ruler, t, [], [], owner).hidden);
  if (locked.length)
    errors.push(`Ces règles empêcheraient les propriétaires de lire : ${locked.join(', ')}. Un propriétaire doit toujours garder la main.`);
  if (!store.pending().actions.length && !store.isDirty()) warnings.push('Aucun changement à appliquer.');
  return { errors, warnings };
}

// Le contenu d'une sauvegarde : les lignes des deux tables de règles, telles que Grist les a.
export function snapshot(state) {
  return {
    resources: state.rules.resources.map(r => ({ id: r.id, tableId: r.tableId, colIds: r.colIds })),
    rules: state.rules.rules.map(r => ({
      id: r.id,
      resource: r.resource,
      aclFormula: r.aclFormula,
      aclFormulaParsed: r.aclFormulaParsed,
      permissionsText: r.permissionsText,
      rulePos: r.rulePos,
      userAttributes: r.userAttributes,
      memo: r.memo,
    })),
  };
}

// Applique le brouillon. `backup` : enregistrer la sauvegarde dans le document (avec l'accord de la personne), sous le nom `label` (la description que la personne a écrite)
// et avec `changes` (changeList : ce que cette application change, en phrases) ; `persist` garde ce qui doit survivre au rechargement.
// Rend { ok, summary } ou { ok: false, error }.
export async function validate(store, port, { backup = true, label = '', changes = [], persist = null } = {}) {
  const { state, storage } = store;
  const check = checkBeforeApply(store);
  if (check.errors.length) return { ok: false, error: check.errors.join('\n') };
  const before = snapshot(state);
  const pend = store.pending();
  const needsStorage = backup;
  const model = needsStorage ? storage.withProtection(pend.next) : pend.next;
  const aclActions = diffActions(state.rules, model);
  if (!aclActions.length && !needsStorage) return { ok: false, error: 'Aucun changement à appliquer.' };
  const actions = [];
  if (needsStorage && !storage.exists)
    actions.push([
      'AddTable',
      STORAGE_TABLE,
      [
        { id: 'Type', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Date', type: 'Text' },
        { id: 'Contenu', type: 'Text' },
      ],
    ]);
  if (needsStorage) {
    actions.push([
      'AddRecord',
      STORAGE_TABLE,
      null,
      {
        Type: 'sauvegarde',
        Nom: label || NO_DESCRIPTION,
        Date: new Date().toISOString(),
        Contenu: JSON.stringify(backupContent(before, changes)),
      },
    ]);
  }
  actions.push(...aclActions);
  const expected = expectedRules(model);
  if (persist) persist({ expected, summary: summarize(aclActions), at: Date.now() });
  try {
    await port.apply(actions);
  } catch (e) {
    if (persist) persist(null);
    return { ok: false, error: friendlyError(e) };
  }
  return { ok: true, summary: summarize(aclActions), expected };
}

// Relit les règles de Grist et vérifie que celles du brouillon y sont, analysées par Grist.
export async function verifyApplied(port, expected) {
  const [resources, rules] = await Promise.all([port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules')]);
  const model = readModel(resources, rules);
  const found = new Set(model.resources.flatMap(res => res.rules.map(r => fingerprint(res, r))));
  const missing = expected.filter(e => !found.has(e));
  const unparsed = rules.filter(r => r.aclFormula && !r.aclFormulaParsed).length;
  return { ok: !missing.length && !unparsed, missing, unparsed };
}

// Revient à une sauvegarde : les actions qui font repasser le document à ces règles.
export function restoreActions(state, content) {
  return diffActions(state.rules, readModel(content.resources, content.rules));
}

// Ce que Grist a répondu, dit en français avec le geste à faire (js/app/state/role.js).
function friendlyError(e) {
  const text = String((e && e.message) || e || '');
  const found = /"error":"([^"]+)"/.exec(text);
  return friendlyGristError(found ? found[1] : text);
}

// Enregistre un modèle (ou une sauvegarde) dans la table du widget, qu'il faut parfois créer et protéger : le tout en un lot.
export async function saveItem(store, port, { type, name, content }) {
  const { state, storage } = store;
  const actions = [];
  if (!storage.exists)
    actions.push([
      'AddTable',
      STORAGE_TABLE,
      [
        { id: 'Type', type: 'Text' },
        { id: 'Nom', type: 'Text' },
        { id: 'Date', type: 'Text' },
        { id: 'Contenu', type: 'Text' },
      ],
    ]);
  actions.push([
    'AddRecord',
    STORAGE_TABLE,
    null,
    { Type: type, Nom: name, Date: new Date().toISOString(), Contenu: JSON.stringify(content) },
  ]);
  if (!storage.isProtected) actions.push(...diffActions(state.rules, storage.withProtection(state.model)));
  await port.apply(actions);
}

// Les choix d'un modèle qu'on peut rejouer ici : ceux dont la table et la colonne existent encore.
export function usableChoices(state, choices) {
  const keep = [];
  const skipped = [];
  for (const choice of choices) {
    const table = state.schema.tables.get(choice.tableId);
    const okTable = Boolean(table);
    const okCol = choice.scope !== 'column' || (okTable && table.columns.some(col => col.colId === choice.colId));
    (okTable && okCol ? keep : skipped).push(choice);
  }
  return { keep, skipped };
}
