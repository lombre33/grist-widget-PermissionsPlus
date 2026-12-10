// Validation : vérifier le brouillon, sauvegarder les règles actuelles, appliquer en un seul lot, relire ce que
// Grist a rangé et revenir en arrière si ce n'est pas ce qu'on voulait. Grist recharge le document après un
// changement de règles (donc le widget) : ce qui doit survivre au rechargement est écrit avant (voir persist.js).
import { diffActions, summarize } from '../../acl/rules/diff.js';
import { certainlyMissing, misplacedDefaults, problemSettled, readModel } from '../../acl/rules/model.js';
import { Ruler, viewOfTable } from '../../acl/simulate/ruler.js';
import { STORAGE_TABLE, storageOrphaned } from './storage.js';
import { NO_DESCRIPTION, backupContent } from './backups.js';
import { friendlyGristError } from '../state/role.js';

// Une règle du brouillon, en une ligne comparable à ce que Grist rendra.
const fingerprint = (res, rule) =>
  `${res.tableId}|${res.colIds === '*' ? '*' : res.colIds.join(',')}|${rule.aclFormula}|${rule.permissionsText}`;

function expectedRules(model) {
  return model.resources.flatMap(res => res.rules.filter(r => r.origin === 'draft' || r.origin === 'edited').map(r => fingerprint(res, r)));
}

// Un obstacle à l'application, dit en une phrase entière (`text`), en une courte (`short`, pour la barre du bas) et avec le geste qui le lève (`fix` : 'repair' ou 'undo').
const issue = (code, text, short, fix = null) => ({ code, text, short, fix });

// Les formules du brouillon que Grist ne lirait pas. Une règle du document, déjà acceptée par Grist, n'empêche rien : le widget la garde telle quelle.
function formulaIssues(next) {
  return next.resources.flatMap(res =>
    res.rules
      .filter(rule => rule.origin !== 'existing' && rule.tree && rule.tree[0] === 'Error')
      .map(rule =>
        issue(
          'formula',
          `La formule « ${rule.aclFormula} » (${res.tableId}) n'est pas valide : ${rule.tree[1]}. Corrigez-la ou retirez cette règle avant « Valider ».`,
          `la formule « ${rule.aclFormula} » (${res.tableId}) n'est pas valide`,
        ),
      ),
  );
}

// Ce que dit un problème de règle ou de lien qui vise une table ou une colonne disparue (`model.js`, missingEntities) : l'obstacle, avec le geste « Réparer ».
const WHAT = {
  table: p => ({
    code: 'stale-table',
    what: `Une règle du document vise la table « ${p.tableId} »`,
    gone: "qui n'existe plus",
    fix: 'cette règle sera retirée en même temps que vos changements',
  }),
  column: p => ({
    code: 'stale-column',
    what: `Une règle du document vise la colonne « ${p.colId} » de « ${p.tableId} »`,
    gone: "qui n'existe plus",
    fix: 'cette règle sera retirée en même temps que vos changements',
  }),
  attribute: p => ({
    code: 'stale-link',
    what: `Le lien « ${p.attr.name} » vers la table des personnes vise la table « ${p.tableId} »`,
    gone: "qui n'existe plus",
    fix: "ce lien sera retiré en même temps que vos changements ; reliez ensuite la bonne table dans « Types d'utilisateurs »",
  }),
  'attribute-column': p => ({
    code: 'stale-link',
    what: `Le lien « ${p.attr.name} » vers la table des personnes vise la colonne « ${p.colId} » de « ${p.tableId} »`,
    gone: "qui n'existe plus",
    fix: "ce lien sera retiré en même temps que vos changements ; reliez ensuite la bonne table dans « Types d'utilisateurs »",
  }),
};

function staleIssue(p) {
  const { code, what, gone, fix } = WHAT[p.kind](p);
  return issue(
    code,
    `${what}, ${gone} : Grist refuserait tout changement de règles. Cliquez sur « Réparer » : ${fix}.`,
    `${what[0].toLowerCase()}${what.slice(1)}, ${gone}`,
    'repair',
  );
}

// Ce que dit une table introuvable que des règles ferment peut-être aux propriétaires : « Réparer » n'y touche pas (il ouvrirait ce que la règle ferme), la raison renvoie aux points à vérifier.
const closedIssue = p =>
  issue(
    'closed-table',
    `Une règle du document vise la table « ${p.tableId} », que les propriétaires ne peuvent plus lire (ou qui n'existe plus) : le widget ne la voit plus. Ouvrez « Points à vérifier » : il dit quelle règle la ferme et comment la retirer dans la page « Règles d'accès » de Grist.`,
    `la table « ${p.tableId} » est fermée aux propriétaires`,
    'lint',
  );

// Les règles du document qui visent une table ou une colonne disparue : Grist refuse alors tout changement de règles. Celle de la table des sauvegardes supprimée est retirée par le
// widget lui-même (`repairs`).
function brokenRuleIssues(state) {
  const issues = [];
  const repairs = [];
  for (const p of state.problems.filter(p => !problemSettled(p, state.draft))) {
    if (p.kind === 'table' && p.tableId === STORAGE_TABLE && storageOrphaned(state)) {
      repairs.push(
        `La règle qui protégeait la table « ${STORAGE_TABLE} » (supprimée du document) est retirée en même temps : sans cela, Grist refuserait tout changement de règles.`,
      );
    } else issues.push(certainlyMissing(p, state.schema) ? staleIssue(p) : closedIssue(p));
  }
  return { issues, repairs };
}

// Où se trouve une ressource de règles, en mots.
function whereIs(res) {
  if (res.tableId === '*') return 'les règles de tout le document';
  if (res.colIds === '*') return `les règles de la table « ${res.tableId} »`;
  return `les règles ${res.colIds.length > 1 ? 'des colonnes' : 'de la colonne'} « ${res.colIds.join(', ')} » de « ${res.tableId} »`;
}

// Une règle qui viendrait après la règle « Tous les autres » de sa liste : Grist la refuse (« listed after default rule »). Les gestes du widget posent leurs règles avant ; si une
// autre route y mène (une sauvegarde étrange), « Valider » le dit d'avance au lieu de laisser Grist refuser.
function orderIssues(next) {
  return misplacedDefaults(next).map(({ resource }) =>
    issue(
      'default-order',
      `Dans ${whereIs(resource)}, une règle viendrait après la règle « Tous les autres » : Grist la refuserait, car une règle sans condition doit rester la dernière de sa liste. Annulez le dernier changement, ou ouvrez « Règles d'accès » et remontez cette règle au-dessus de « Tous les autres ».`,
      `dans ${whereIs(resource)}, une règle passerait après « Tous les autres »`,
      'undo',
    ),
  );
}

// Les tables que ces règles ferment aux propriétaires.
function closedToOwners(store, model) {
  const ruler = new Ruler(model);
  const owner = store.userOf({ kind: 'owner' });
  return [...store.state.schema.tables.keys()].filter(t => t && viewOfTable(ruler, t, [], [], owner).hidden);
}

// Ce qui empêcherait d'appliquer, ou qui mérite d'être dit avant : { issues, errors, warnings, repairs }. `issues` : les obstacles (voir `issue`), `errors` leurs phrases entières ;
// `repairs` : ce que le widget répare seul avec l'application ; `warnings` : ce qui est à savoir sans rien empêcher.
export function checkBeforeApply(store) {
  const { state } = store;
  const next = store.effectiveModel();
  const broken = brokenRuleIssues(state);
  const issues = [...formulaIssues(next), ...orderIssues(next), ...broken.issues];
  const warnings = [];
  // Une table fermée aux propriétaires par ces règles : un propriétaire doit toujours garder la main. Une table que le document ferme déjà ne vient pas de ce brouillon.
  const before = new Set(closedToOwners(store, state.model));
  const locked = closedToOwners(store, next).filter(t => !before.has(t));
  if (locked.length)
    issues.push(
      issue(
        'owner-lock',
        `Ces règles empêcheraient les propriétaires de lire : ${locked.join(', ')}. Un propriétaire doit toujours garder la main : annulez le dernier changement, ou ouvrez « Règles d'accès » pour voir quelle règle ferme ${locked.length > 1 ? 'ces tables' : 'cette table'}.`,
        `ces règles fermeraient ${locked.map(t => `« ${t} »`).join(', ')} aux propriétaires`,
        'undo',
      ),
    );
  if (!store.pending().actions.length && !store.isDirty()) warnings.push('Aucun changement à appliquer.');
  return { issues, errors: issues.map(i => i.text), warnings, repairs: broken.repairs };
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
