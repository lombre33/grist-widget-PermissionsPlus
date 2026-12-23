// Ce qui empêcherait d'appliquer, ou qui mérite d'être dit avant « Valider » : les formules que Grist ne lirait pas, l'ordre des règles, ce que le brouillon (une sauvegarde rétablie, un lien posé)
// nomme et qui n'existe plus, les règles cassées du document, les tables que les règles fermeraient aux propriétaires. Chaque obstacle dit son geste (`issue`, FIXES dans actions.js) :
// « Valider » ne s'éteint jamais sans une phrase entière et un bouton qui le lève. Ce que Grist refuserait malgré tout est traduit par js/app/state/role.js (knownRefusal).
import { certainlyMissing, missingEntities, misplacedDefaults, problemSettled, restoredModel, whatIsGone } from '../../acl/rules/model.js';
import { Ruler, viewOfTable } from '../../acl/simulate/ruler.js';
import { audienceFormula, unwritableChoices } from '../../acl/rules/draft.js';
import { detailed } from '../../acl/words/details.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { STORAGE_TABLE, storageOrphaned } from '../actions/storage.js';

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
          detailed(
            `Grist refuserait la formule d'une règle de « ${res.tableId} ». Annulez le dernier changement, ou retirez cette règle dans « Règles d'accès ».`,
            `La formule « ${rule.aclFormula} » n'est pas valide : ${rule.tree[1]}.`,
          ),
          `la formule « ${rule.aclFormula} » (${res.tableId}) n'est pas valide`,
          'undo',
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
    detailed(
      `${what}, ${gone} : Grist refuserait tout changement de règles. Cliquez sur « Réparer ».`,
      `${fix[0].toUpperCase()}${fix.slice(1)}.`,
    ),
    `${what[0].toLowerCase()}${what.slice(1)}, ${gone}`,
    'repair',
  );
}

// Ce que dit une table introuvable que des règles ferment peut-être aux propriétaires : « Réparer » n'y touche pas (il ouvrirait ce que la règle ferme), la raison renvoie aux points à vérifier.
const closedIssue = p =>
  issue(
    'closed-table',
    detailed(
      `Une règle du document vise la table « ${p.tableId} », que les propriétaires ne peuvent plus lire (ou qui n'existe plus). Ouvrez « Points à vérifier ».`,
      "Le widget ne voit plus cette table. « Points à vérifier » dit quelle règle la ferme et comment la retirer dans la page « Règles d'accès » de Grist.",
    ),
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
        'La table des sauvegardes a été supprimée du document : sa règle est retirée en même temps, sinon Grist refuserait tout changement de règles.',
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
      detailed(
        `Dans ${whereIs(resource)}, une règle viendrait après la règle « Tous les autres » : Grist la refuserait. Annulez le dernier changement.`,
        "Une règle sans condition doit rester la dernière de sa liste. Vous pouvez aussi ouvrir « Règles d'accès » et remonter cette règle au-dessus de « Tous les autres ».",
      ),
      `dans ${whereIs(resource)}, une règle passerait après « Tous les autres »`,
      'undo',
    ),
  );
}

// Le lien que le brouillon pose vers une table des personnes qui n'existe plus (table ou colonne de recherche supprimée depuis) : Grist refuserait tout changement de règles. Un lien du
// brouillon remplace celui du document qui porte le même nom : c'est lui qu'il faut regarder, pas le lien du document (brokenRuleIssues).
function draftLinkIssues(state) {
  const link = state.draft.link;
  if (!link) return [];
  const table = state.schema.tables.get(link.tableId);
  const gone = !table
    ? certainlyMissing({ kind: 'attribute' }, state.schema) && `la table « ${link.tableId} »`
    : !table.columns.some(c => c.colId === link.lookupColId) && `la colonne « ${link.lookupColId} » de « ${link.tableId} »`;
  if (!gone) return [];
  return [
    issue(
      'stale-link',
      detailed(
        `Le lien « ${link.attrName} » que vous avez posé vise ${gone}, qui n'existe plus : Grist refuserait tout changement de règles. Cliquez sur « Ne pas relier ».`,
        "Vous pouvez aussi relier une autre table dans « Types d'utilisateurs ».",
      ),
      `le lien « ${link.attrName} » vise ${gone}, qui n'existe plus`,
      'unlink',
    ),
  ];
}

// Ce que le brouillon nomme d'autre (une sauvegarde rétablie que le widget n'a pas pu ranger, un choix) et qui n'existe plus, hors ce que le document nomme déjà (brokenRuleIssues s'en charge) :
// Grist refuserait tout.
const problemKey = p => `${p.kind}|${p.tableId}|${p.colId || ''}`;
function draftGoneIssues(state, next) {
  const known = new Set(state.problems.map(problemKey));
  return missingEntities(next, state.schema)
    .filter(p => !p.attr && certainlyMissing(p, state.schema) && !known.has(problemKey(p)))
    .map(p =>
      issue(
        'stale-draft',
        detailed(
          `Votre brouillon vise ${whatIsGone(p)}, qui n'existe plus : Grist refuserait tout changement de règles. Annulez le dernier changement.`,
          "Vous pouvez aussi retirer la règle qui la vise dans « Règles d'accès ».",
        ),
        `le brouillon vise ${whatIsGone(p)}, qui n'existe plus`,
        'undo',
      ),
    );
}

// Les choix du brouillon qui n'écriraient aucune règle (un groupe visé alors que la table des personnes n'est plus reliée) : la liste des changements les annonce, Grist ne recevrait rien.
function unwritableIssues(store) {
  const people = store.people();
  return unwritableChoices(store.state.draft, people).map(choice =>
    issue(
      'choice-unwritable',
      detailed(
        `Ce choix ne peut pas s'écrire en règle : « ${choiceLabel(choice, people)} ». Annulez le dernier changement, ou retirez ce choix du brouillon.`,
        audienceFormula(choice.audience, people)
          ? "Ce droit n'existe pas à cet endroit : rien ne serait appliqué pour lui."
          : "Il vise un groupe, et la table des personnes (ou sa colonne de groupes) n'est pas reliée : rien ne serait appliqué pour lui.",
      ),
      `un choix ne peut pas s'écrire en règle (« ${choiceLabel(choice, people)} »)`,
      'undo',
    ),
  );
}

// Ce que la sauvegarde rétablie dit d'une table, d'une colonne ou d'un lien disparus depuis : le widget le laisse de côté (effectiveModel), et le dit.
function restoreRepairs(state) {
  const { restore } = state.draft;
  if (!restore) return [];
  const { gone } = restoredModel(restore.resources, restore.rules, state.schema);
  return gone.map(
    p =>
      `La sauvegarde${restore.name ? ` « ${restore.name} »` : ''} parle de ${whatIsGone(p)}, qui n'existe plus : ${p.attr ? 'ce lien est laissé de côté' : 'ses règles sont laissées de côté'} (Grist refuserait toute la sauvegarde).`,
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
  const issues = [
    ...formulaIssues(next),
    ...orderIssues(next),
    ...draftLinkIssues(state),
    ...draftGoneIssues(state, next),
    ...unwritableIssues(store),
    ...broken.issues,
  ];
  const warnings = [];
  // Une table fermée aux propriétaires par ces règles : un propriétaire doit toujours garder la main. Une table que le document ferme déjà ne vient pas de ce brouillon.
  const before = new Set(closedToOwners(store, state.model));
  const locked = closedToOwners(store, next).filter(t => !before.has(t));
  if (locked.length)
    issues.push(
      issue(
        'owner-lock',
        detailed(
          `Ces règles empêcheraient les propriétaires de lire : ${locked.join(', ')}. Annulez le dernier changement.`,
          `Un propriétaire doit toujours garder la main. « Règles d'accès » montre quelle règle ferme ${locked.length > 1 ? 'ces tables' : 'cette table'}.`,
        ),
        `ces règles fermeraient ${locked.map(t => `« ${t} »`).join(', ')} aux propriétaires`,
        'undo',
      ),
    );
  if (!store.pending().actions.length && !store.isDirty()) warnings.push('Aucun changement à appliquer.');
  return { issues, errors: issues.map(i => i.text), warnings, repairs: [...restoreRepairs(state), ...broken.repairs] };
}
