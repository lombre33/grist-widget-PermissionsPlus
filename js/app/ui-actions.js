// Les gestes de l'interface sur l'état (sans règles ni brouillon) : la page ou la table montrée, la barre flottante épinglée, le niveau de détail, le partage public dit, les
// widgets personnalisés exécutés dans l'aperçu. Chacun change `state` puis appelle `emit`.
import { DEFAULT_PERSONA } from './persona.js';

export function createUiActions(state, emit) {
  return {
    // Les widgets personnalisés exécutés dans l'aperçu (sur un geste, en mémoire de l'onglet seulement) : { running, status, declared, asked, level, blocked, missing, writes }.
    runWidget(key) {
      state.widgetRuns.set(key, { running: true, status: 'starting', writes: [] });
      emit();
    },
    // Le widget repart de zéro (la personne regardée ou les règles ont changé) : ce qu'il a tenté d'écrire pour la précédente est oublié. Ne redessine pas : l'hôte recrée aussitôt le cadre, ce qui le dit.
    resetWidget(key) {
      const run = state.widgetRuns.get(key);
      if (run) state.widgetRuns.set(key, { ...run, running: true, status: 'starting', writes: [] });
    },
    stopWidget(key) {
      const run = state.widgetRuns.get(key);
      if (run) state.widgetRuns.set(key, { ...run, running: false, status: 'stopped' });
      emit();
    },
    noteWidget(key, patch) {
      const run = state.widgetRuns.get(key);
      if (!run) return;
      const next = { ...run };
      let changed = false;
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'writes') {
          next.writes = [...(run.writes || []), ...v].slice(-30);
          changed = true;
        } else if (JSON.stringify(run[k]) !== JSON.stringify(v)) {
          next[k] = v;
          changed = true;
        }
      }
      if (changed) {
        state.widgetRuns.set(key, next);
        emit();
      }
    },
    // Les pages repliées du volet de gauche (comme dans Grist, le pli se garde le temps de la session).
    toggleFold(viewId) {
      if (state.collapsed.has(viewId)) state.collapsed.delete(viewId);
      else state.collapsed.add(viewId);
      emit();
    },
    select(selected) {
      state.selected = selected;
      state.cell = null;
      state.pin = null;
      emit();
    },
    selectCell(cell) {
      const current = state.cell;
      state.cell =
        current && current.tableId === cell.tableId && current.colId === cell.colId && current.rowId === cell.rowId ? null : cell;
      state.pin = null;
      emit();
    },
    // Les gros documents : on montre quinze lignes, « Afficher 50 de plus » en ajoute ; un filtre simple (un mot, dans n'importe quelle colonne) cherche dans toutes les lignes lues.
    showMoreRows(tableId, step = 50) {
      state.rowsShown.set(tableId, (state.rowsShown.get(tableId) || 15) + step);
      emit();
    },
    setRowFilter(tableId, text) {
      const word = String(text || '').trim();
      if (word) state.rowFilters.set(tableId, word);
      else state.rowFilters.delete(tableId);
      state.rowsShown.delete(tableId);
      emit();
    },
    // Épingle la barre flottante d'un élément (un toucher, ou un clic, la garde ouverte) ; un deuxième la ferme.
    togglePin(key) {
      state.pin = state.pin === key ? null : key;
      state.cell = null;
      emit();
    },
    closeFloat() {
      if (state.pin || state.cell) {
        state.pin = null;
        state.cell = null;
        emit();
      }
    },
    async setDetail(detail) {
      state.detail = detail;
      state.cell = null;
      emit();
    },
    // Le partage public du document, dit par la personne (un widget ne peut pas le lire) : 'none', 'viewers' ou 'editors'. Il décide si des visiteurs sans compte existent, et avec quel rôle.
    // `source` : 'lu' (lu dans Grist par une requête sans compte) ou 'dit' (indiqué par la personne).
    setPublicAccess(mode, source = 'dit') {
      state.publicAccess = mode === 'viewers' || mode === 'editors' ? mode : 'none';
      state.publicSource = source === 'lu' ? 'lu' : 'dit';
      state.publicNote = '';
      if (state.persona.kind === 'anon')
        state.persona = state.publicAccess === 'none' ? { ...DEFAULT_PERSONA } : { kind: 'anon', role: state.publicAccess };
      state.cell = null;
      state.pin = null;
      emit();
    },
  };
}
