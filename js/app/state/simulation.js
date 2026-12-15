// Ce que donnent les règles pour la personne regardée : le modèle voulu (document + brouillon), la vue de chaque table, les changements à appliquer et le panneau des règles.
// Aucun DOM : on lit l'état (`state`), les personnes et les lignes déjà chargées.
import { Ruler, viewOfTable } from '../../acl/simulate/ruler.js';
import { rowViews } from '../../acl/formula/formula-eval.js';
import { readModel, restoredModel } from '../../acl/rules/model.js';
import { applyDraft } from '../../acl/rules/draft.js';
import { diffActions, summarize } from '../../acl/rules/diff.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { appliedByTable } from '../../acl/simulate/rules-applied.js';
import { ruleRows } from '../../acl/words/rules-view.js';
import { changesOfView } from '../actions/changes.js';
import { createWords, refTablesOfRules } from '../../acl/formula/ref-labels.js';
import { STORAGE_MEMO, STORAGE_TABLE, dropOrphanedProtection } from '../actions/storage.js';
import { leaksOf } from '../../acl/review/formula-leaks.js';
import { inputsKey, memoized } from './memo.js';

// Les règles que le widget pose pour lui-même (la table des sauvegardes réservée aux propriétaires) : jamais montrées comme des règles de la personne, ni comptées.
const TECHNICAL_MEMOS = [STORAGE_MEMO];

// Les colonnes calculées qui montrent à cette personne ce qui lui est fermé, par colonne : 'table|colonne' (ou 'table|' pour la mise en forme d'une table) → [entrée de leaksOf].
function leaksByColumn(schema, ruler, user) {
  const found = new Map();
  for (const leak of leaksOf({ schema, ruler, user, skipTables: [STORAGE_TABLE] })) {
    const key = `${leak.tableId}|${leak.colId || ''}`;
    found.set(key, [...(found.get(key) || []), leak]);
  }
  return found;
}

// Ce que voit la personne de chaque table : une vue par table, avec les lignes lues.
function viewsOfTables({ schema, ruler, user, rowsOf }) {
  const tables = new Map();
  for (const table of schema.tables.values()) {
    const cols = table.columns.map(c => c.colId);
    tables.set(table.tableId, viewOfTable(ruler, table.tableId, cols, rowViews(rowsOf(table.tableId)), user));
  }
  return tables;
}

export function createSimulation({ state, storage, people, userOf, rowsOf }) {
  const memoOf = choice => choiceLabel(choice, people());
  // Les mots des conditions : libellés des colonnes et valeur des références (jamais le numéro d'une fiche).
  const words = createWords({ schema: () => state.schema, rowsOf });
  // Le modèle voulu : celui du document avec le brouillon. `draft` : un autre brouillon que celui de la personne, pour dire ce qu'un geste changerait avant de le poser.
  const effectiveModel = (draft = state.draft) => {
    const base = draft.restore
      ? storage.protectRestored(restoredModel(draft.restore.resources, draft.restore.rules, state.schema).model)
      : state.model;
    return dropOrphanedProtection(applyDraft(base, draft, { people: people(), memoOf }), state);
  };

  // Ce que voit la personne simulée : une vue par table.
  function simulateFresh(draft = state.draft) {
    const next = effectiveModel(draft);
    const ruler = new Ruler(next);
    const user = userOf();
    const tables = viewsOfTables({ schema: state.schema, ruler, user, rowsOf });
    return {
      next,
      ruler,
      user,
      tables,
      structure: ruler.schemaAccess({ user }),
      errors: ruler.errors,
      leaks: leaksByColumn(state.schema, ruler, user),
      applied: appliedByTable({
        next,
        user,
        people: people(),
        words,
        choices: draft.choices,
        ignoreMemos: TECHNICAL_MEMOS,
        tableIds: [...tables.keys()],
      }),
    };
  }

  // Gardée tant que rien ne change : la page la demande à chaque dessin (et chaque widget de l'aperçu à chaque lecture). On garde quatre résultats : celui du brouillon de la personne,
  // et ceux des brouillons que les gestes essaient avant de les poser (js/app/pages/reopen.js).
  const simulate = memoized(draft => inputsKey(state, draft), simulateFresh, 4);

  const pending = () => {
    const next = effectiveModel();
    const actions = diffActions(state.rules, next);
    return { next, actions, summary: summarize(actions) };
  };

  // Les règles que la personne regardée subit, table par table (pastilles, tables cachées) et la comparaison avec le document (panneau).
  const applied = () => simulate().applied;
  const rulesView = () =>
    ruleRows({
      base: state.model,
      next: effectiveModel(),
      choices: state.draft.choices,
      people: people(),
      words,
      tableOrder: [...state.schema.tables.keys()],
      ignoreMemos: TECHNICAL_MEMOS,
    });
  // Ce qui change, en phrases, entre deux jeux de règles (le contenu de deux sauvegardes) ; `after` nul : jusqu'aux règles du document. Pour une sauvegarde faite
  // avant que le widget garde ses changements : on les retrouve en comparant avec la suivante.
  const changesBetween = (before, after) =>
    changesOfView(
      ruleRows({
        base: readModel(before.resources, before.rules),
        next: after ? readModel(after.resources, after.rules) : state.model,
        people: people(),
        words,
        tableOrder: [...state.schema.tables.keys()],
        ignoreMemos: TECHNICAL_MEMOS,
      }),
      { people: people() },
    );
  // Les tables dont les lignes servent à dire les références que les règles (document et brouillon) lisent : à charger pour que les phrases disent la valeur.
  const refTables = () => refTablesOfRules(effectiveModel(), state.schema);
  return { effectiveModel, simulate, pending, applied, rulesView, changesBetween, words, refTables };
}
