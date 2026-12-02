// Ce que donnent les règles pour la personne regardée : le modèle voulu (document + brouillon), la vue de chaque table, les changements à appliquer et le panneau des règles.
// Aucun DOM : on lit l'état (`state`), les personnes et les lignes déjà chargées.
import { Ruler, viewOfTable } from '../../acl/simulate/ruler.js';
import { rowViews } from '../../acl/formula/formula-eval.js';
import { readModel } from '../../acl/rules/model.js';
import { applyDraft } from '../../acl/rules/draft.js';
import { diffActions, summarize } from '../../acl/rules/diff.js';
import { choiceLabel } from '../../acl/words/wording.js';
import { appliedByTable } from '../../acl/simulate/rules-applied.js';
import { ruleRows } from '../../acl/words/rules-view.js';
import { createWords, refTablesOfRules } from '../../acl/formula/ref-labels.js';
import { STORAGE_MEMO } from '../actions/storage.js';

// Les règles que le widget pose pour lui-même (la table des sauvegardes réservée aux propriétaires) : jamais montrées comme des règles de la personne, ni comptées.
const TECHNICAL_MEMOS = [STORAGE_MEMO];

export function createSimulation({ state, people, userOf, rowsOf }) {
  const memoOf = choice => choiceLabel(choice, people());
  // Les mots des conditions : libellés des colonnes et valeur des références (jamais le numéro d'une fiche).
  const words = createWords({ schema: () => state.schema, rowsOf });
  const effectiveModel = () => {
    const base = state.draft.restore ? readModel(state.draft.restore.resources, state.draft.restore.rules) : state.model;
    return applyDraft(base, state.draft, { people: people(), memoOf });
  };

  // Ce que voit la personne simulée : une vue par table.
  function simulate() {
    const next = effectiveModel();
    const ruler = new Ruler(next);
    const user = userOf();
    const tables = new Map();
    for (const table of state.schema.tables.values()) {
      const cols = table.columns.map(c => c.colId);
      const rows = rowViews(rowsOf(table.tableId));
      tables.set(table.tableId, viewOfTable(ruler, table.tableId, cols, rows, user));
    }
    return {
      next,
      ruler,
      user,
      tables,
      structure: ruler.schemaAccess({ user }),
      errors: ruler.errors,
      applied: appliedByTable({ next, user, people: people(), words, choices: state.draft.choices, ignoreMemos: TECHNICAL_MEMOS }),
    };
  }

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
  // Les tables dont les lignes servent à dire les références que les règles (document et brouillon) lisent : à charger pour que les phrases disent la valeur.
  const refTables = () => refTablesOfRules(effectiveModel(), state.schema);
  return { effectiveModel, simulate, pending, applied, rulesView, words, refTables };
}
