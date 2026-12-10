// Les gestes de l'interface sur l'état (sans règles ni brouillon) : la page ou la table montrée, la barre flottante épinglée, le niveau de détail, le partage public dit, les
// widgets personnalisés exécutés dans l'aperçu. Chacun change `state` puis appelle `emit`.
import { DEFAULT_PERSONA } from '../state/persona.js';

// Les widgets personnalisés exécutés dans l'aperçu (sur un geste, en mémoire de l'onglet seulement) : { running, status, declared, asked, level, blocked, missing, writes }.
function widgetActions(state, emit) {
  const MAX_WRITES = 30; // les écritures tentées qu'on garde pour les montrer
  const update = (key, patch) => {
    const run = state.widgetRuns.get(key);
    if (run) state.widgetRuns.set(key, { ...run, ...patch });
  };
  return {
    runWidget(key) {
      state.widgetRuns.set(key, { running: true, status: 'starting', writes: [] });
      emit();
    },
    // Le widget repart de zéro (la personne regardée ou les règles ont changé) : ce qu'il a tenté d'écrire pour la précédente est oublié. Ne redessine pas : l'hôte recrée aussitôt le cadre, ce qui le dit.
    resetWidget(key) {
      update(key, { running: true, status: 'starting', writes: [] });
    },
    stopWidget(key) {
      update(key, { running: false, status: 'stopped' });
      emit();
    },
    // Ce que le widget dit de lui-même ; ne redessine que si quelque chose a changé.
    noteWidget(key, patch) {
      const run = state.widgetRuns.get(key);
      if (!run) return;
      const { writes, ...facts } = patch;
      const changed = Object.entries(facts).filter(([name, value]) => JSON.stringify(run[name]) !== JSON.stringify(value));
      if (!changed.length && !writes) return;
      const more = writes ? { writes: [...(run.writes || []), ...writes].slice(-MAX_WRITES) } : {};
      update(key, { ...Object.fromEntries(changed), ...more });
      emit();
    },
  };
}

// Les vues d'une page qui se parcourent : les lignes montrées d'une table, la fiche seule (ligne montrée) et le calendrier (perspective et jour), gardés le temps de la session.
function viewActions(state, emit) {
  return {
    // Les gros documents : on montre quinze lignes, « Afficher 50 de plus » en ajoute ; un filtre simple (un mot, dans n'importe quelle colonne) cherche dans toutes les lignes lues.
    showMoreRows(tableId, step = 50, base = 15) {
      state.rowsShown.set(tableId, (state.rowsShown.get(tableId) || base) + step);
      emit();
    },
    // La fiche seule d'un widget : la ligne qu'elle montre (les flèches « précédente » et « suivante » de Grist).
    moveCard(widgetId, index) {
      state.cardAt.set(widgetId, Math.max(0, index));
      emit();
    },
    // Le calendrier d'un widget : la perspective (jour, semaine, mois) et le jour montrés ; `patch` change l'un ou l'autre.
    calendarGo(widgetId, patch) {
      state.calendarAt.set(widgetId, { ...(state.calendarAt.get(widgetId) || {}), ...patch });
      emit();
    },
  };
}

// Ajoute `value` à l'ensemble s'il n'y est pas, l'en retire sinon.
const flip = (set, value) => (set.has(value) ? set.delete(value) : set.add(value));

// Le volet de gauche : les pages et les zones repliées, le champ de recherche.
function navActions(state, emit) {
  return {
    // Les pages repliées du volet de gauche (comme dans Grist, le pli se garde le temps de la session).
    toggleFold(viewId) {
      flip(state.collapsed, viewId);
      emit();
    },
    // Une zone du bas du volet de gauche (tables sans page, pages cachées, tables cachées), repliée ou dépliée ; `zone` : l'une de NAV_ZONES. Le pli est gardé dans l'onglet (resume.js).
    toggleZone(zone) {
      flip(state.zonesFolded, zone);
      emit();
    },
    // Le champ de recherche du volet de gauche : le volet ne garde que ce qui correspond, à chaque lettre.
    setNavFilter(value) {
      state.navFilter = String(value).slice(0, 80);
      emit();
    },
  };
}

export function createUiActions(state, emit) {
  return {
    ...widgetActions(state, emit),
    ...viewActions(state, emit),
    ...navActions(state, emit),
    // Un widget réduit de la page, ouvert ou refermé en cliquant son étiquette.
    togglePeek(widgetId) {
      flip(state.peek, widgetId);
      emit();
    },
    // Le détail de ce qui est limité sous une table (strip.js), ouvert ou refermé ; `id` : « Table:limites ».
    toggleHelp(id) {
      flip(state.widgetHelp, id);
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
