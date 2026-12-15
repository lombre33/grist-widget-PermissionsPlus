// La relecture de sécurité vue par l'état du widget : relit les règles du document avec le brouillon (js/acl/review/lint.js) pour la personne qui regarde, et pose le correctif d'un point au brouillon.
// Une relecture qui échoue ne casse pas l'interface : elle devient un point « à titre d'information ».
import { lintRules } from '../../acl/review/lint.js';
import { Ruler } from '../../acl/simulate/ruler.js';
import { STORAGE_TABLE } from '../actions/storage.js';
import { canReadRules } from './role.js';
import { userForPersona } from './people-view.js';
import { documentKey, memoized } from './memo.js';

export function createLint({ state, link, people, effectiveModel, addChoice, set, emit, loadRows }) {
  // Le widget lit les lignes comme le propriétaire qui l'ouvre : si les règles du document lui en cachent déjà, celles qu'il a lues ne sont qu'une partie de la table.
  let documentRuler = { model: null, ruler: null };
  const ownerSeesAllRows = (ppl, tableId) => {
    if (documentRuler.model !== state.model) documentRuler = { model: state.model, ruler: new Ruler(state.model) };
    return documentRuler.ruler.tableAccess(tableId, { user: userForPersona({ kind: 'owner' }, link(), ppl) }).read === 'allow';
  };
  function points() {
    const ppl = people();
    return lintRules({
      model: effectiveModel(),
      schema: state.schema,
      people: ppl,
      userOf: persona => userForPersona(persona, link(), ppl),
      publicAccess: state.publicAccess,
      storageTable: STORAGE_TABLE,
      rowsOf: tableId => (state.rows.has(tableId) ? state.rows.get(tableId) : null),
      rowsComplete: tableId => ownerSeesAllRows(ppl, tableId),
    });
  }
  const failure = e => ({
    id: 'lint-failed',
    code: 'lint-failed',
    level: 'info',
    title: "La relecture n'a pas pu se faire",
    detail: `Une règle du document n'a pas pu être lue : ${String((e && e.message) || e).slice(0, 200)}`,
    why: `Une règle du document n'a pas pu être lue : ${String((e && e.message) || e).slice(0, 200)}`,
  });
  // Un éditeur ne lit pas les règles du document (voir role.js) : relire ce qu'il voit ne dirait rien de vrai, la relecture n'est alors pas proposée.
  const lintAvailable = () => canReadRules(state.role);
  // Gardée tant que rien ne change : la page la demande à chaque dessin (pour la pastille « Points à vérifier »), et elle relit toutes les règles pour toutes les tables.
  const lint = memoized(
    () => documentKey(state),
    () => {
      if (!lintAvailable()) return [];
      try {
        return points();
      } catch (e) {
        return [failure(e)];
      }
    },
  );
  // Le correctif d'un point : son choix s'ajoute au brouillon (rien n'est appliqué avant « Valider »).
  const fixPoint = point => {
    if (point.fix) (point.fix.choices || [point.fix.choice]).forEach(addChoice);
  };
  // « Voir la règle » : le panneau des règles s'ouvre sur la règle en cause (ou sur les règles de sa table), tous les types affichés.
  const showRule = ref => set({ rulesOpen: true, panelTab: 'rules', rulesFilter: 'all', rulesStatus: null, ruleFocus: { ...ref } });
  // « Voir « Structures » comme un éditeur » : la relecture se ferme, le faux Grist regarde la table du point comme la personne que le point touche (les colonnes en cause y portent leur repère).
  const lookFromLint = point =>
    set({
      persona: { ...point.look.persona },
      lintOpen: false,
      selected: point.tableId ? { kind: 'table', tableId: point.tableId } : state.selected,
      cell: null,
      pin: null,
    });
  // Les lignes d'une table, chargées pour dire combien de lignes un point cache (la relecture se recalcule à la fin).
  async function countLintRows(tableId) {
    state.loading = true;
    emit();
    try {
      await loadRows(tableId);
    } finally {
      state.loading = false;
      emit();
    }
  }
  // Le plein écran de la relecture : le point choisi, une liste de pastilles dépliée ou repliée.
  const pickLintPoint = id => set({ lintPoint: id });
  const toggleLintMore = key => {
    if (state.lintMore.has(key)) state.lintMore.delete(key);
    else state.lintMore.add(key);
    emit();
  };
  return { lint, lintAvailable, fixPoint, showRule, lookFromLint, countLintRows, pickLintPoint, toggleLintMore };
}
