// L'état du widget et ses actions, sans aucun DOM : l'interface le lit et l'appelle. Il parle à Grist par un
// « port » ({ fetchRows, apply, getOption, setOption }), ce qui le rend essayable dans un vrai Grist par
// l'API REST (test/reel/rest-port.mjs) comme dans le widget (js/grist/port.js).
// Il assemble des morceaux qui partagent le même état : la lecture du document (store-load.js), les personnes (people-view.js), la simulation (simulation.js),
// les gestes du brouillon (draft-actions.js), la relecture de sécurité (store-lint.js), l'impact avant validation (store-impact.js), l'historique du brouillon (ici même), les lignes (store-load.js), les gestes de l'interface (ui-actions.js).
import { MEMO_PREFIX } from '../../acl/rules/model.js';
import { emptyDraft } from '../../acl/rules/draft.js';
import { DEFAULT_PERSONA, audienceOf } from './persona.js';
import { DEFAULT_TYPES } from './persona-chips.js';
import { createStorage } from '../actions/storage.js';
import { createLoader, createRowLoader } from './store-load.js';
import { createUiActions } from '../actions/ui-actions.js';
import { createPeopleView } from './people-view.js';
import { createSimulation } from './simulation.js';
import { createDraftActions } from '../actions/draft-actions.js';
import { createLint } from './store-lint.js';
import { createImpact } from './store-impact.js';
import { canApplyRules, canReadRules } from './role.js';

function initialState() {
  return {
    loaded: false,
    schema: null,
    rules: { resources: [], rules: [] },
    model: null,
    link: null,
    groupsColId: null,
    rows: new Map(),
    rowsFailed: new Set(), // les tables dont la lecture a échoué (remis à zéro à chaque relecture du document)
    rowTotals: new Map(), // pour une table plus longue que ce que le widget lit (ROW_LIMIT) : son vrai nombre de lignes
    meta: new Map(),
    draft: emptyDraft(),
    persona: { ...DEFAULT_PERSONA },
    detail: 'columns',
    selected: { kind: 'raw' },
    collapsed: new Set(),
    zonesFolded: new Set(), // les zones du bas du volet de gauche que la personne a repliées (NAV_ZONES, js/app/pages/pages-tree.js) ; gardé dans l'onglet (resume.js)
    peek: new Set(), // les widgets réduits que la personne a ouverts en cliquant leur étiquette (js/ui/stage/layout-view.js)
    navShown: false, // le volet de gauche, ramené d'un clic pendant qu'un panneau est ouvert à droite (il se replie dès qu'un panneau s'ouvre : js/ui/stage/stage.js)
    firstSteps: false, // la bande « Premiers pas », montrée une fois par navigateur (js/app/state/first-steps.js)
    navFilter: '', // ce qui est tapé dans le champ de recherche du volet de gauche (js/app/pages/nav-filter.js)
    foldsRead: false,
    widgetRuns: new Map(),
    widgetHelp: new Set(),
    cell: null,
    problems: [],
    notice: null,
    busy: false,
    lastAudience: null,
    role: null, // role : le rôle de la personne dans le document (js/app/state/role.js), lu une fois à l'ouverture
    // L'interface : la barre flottante épinglée (clé de l'élément), les panneaux dépliés, les types d'utilisateurs montrés, le guide.
    docSettings: {},
    rowsShown: new Map(),
    cardAt: new Map(), // par widget (fiche seule) : la ligne montrée (js/ui/views/card-view.js)
    calendarAt: new Map(), // par widget (calendrier) : { mode, day } affichés, à défaut la perspective du widget et le premier événement (js/ui/views/calendar-view.js)
    rowFilters: new Map(), // la langue et la devise du document ; par table : combien de lignes on montre, le filtre
    pin: null,
    rulesStatus: null,
    usersOpen: false,
    structureOpen: false,
    rightsOpen: false,
    rightsNote: null, // ce que le dernier « tout donner / tout retirer » a fait : { key (le public), kind, text, lines } (js/ui/panels/rights-panel.js)
    lintOpen: false,
    lintPoint: null, // le point de la relecture montré en grand (son identifiant) ; à défaut le premier (js/ui/review/lint-panel.js)
    lintMore: new Set(), // les listes de pastilles dépliées dans la relecture
    impactOpen: false,
    impactAck: null,
    impactText: null,
    saveNote: '', // la description de la sauvegarde que « Appliquer » va faire (ce que la personne tape dans le volet « ce qui change pour qui »)
    matrixOpen: false,
    matrixPeople: false,
    matrixOrder: [], // « Qui voit quoi » : les colonnes dans l'ordre rangé (identifiants), celles qui sont décochées, le menu « Colonnes » ouvert (matrix-columns.js)
    matrixOff: [],
    matrixColumnsOpen: false,
    matrixCell: null,
    onlyMode: false,
    rulesOpen: false,
    showOpen: false,
    moreOpen: false,
    panelTab: 'rules',
    ruleFocus: null,
    types: { ...DEFAULT_TYPES },
    groupRole: 'editors',
    publicAccess: 'none',
    publicSource: null,
    publicNote: '',
    usersSource: null,
    usersChange: false,
    usersError: '',
    loading: false,
  };
}

// Les panneaux qui se glissent à droite du faux Grist (types d'utilisateurs, structure, relecture de sécurité, impact avant validation, qui voit quoi, règles d'accès) : un seul à la fois, celui qu'on vient d'ouvrir.
const PANELS = ['usersOpen', 'structureOpen', 'rightsOpen', 'lintOpen', 'impactOpen', 'matrixOpen', 'rulesOpen'];
export function onePanelAtATime(patch) {
  const opened = PANELS.filter(key => patch[key] === true);
  if (!opened.length) return patch;
  const keep = opened[opened.length - 1];
  return {
    ...Object.fromEntries(PANELS.map(key => [key, key === keep])),
    ...patch,
    ...Object.fromEntries(opened.filter(key => key !== keep).map(key => [key, false])),
  };
}

export function createStore(port) {
  const state = initialState();
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(state));
  const set = patch => {
    Object.assign(state, onePanelAtATime(patch));
    emit();
  };
  const history = createHistory(state, emit);
  const { loadRows, loadAllRows, wantRows, rowsOf } = createRowLoader(state, port, emit);
  const storage = createStorage(port, state);
  const { link, people, userOf } = createPeopleView(state, rowsOf);
  const simulation = createSimulation({ state, storage, people, userOf, rowsOf });
  const { load, loadLinked } = createLoader({ state, port, emit, storage, loadRows, link });
  const drafting = createDraftActions({
    state,
    emit,
    set,
    record: history.record,
    people,
    simulate: simulation.simulate,
    effectiveModel: simulation.effectiveModel,
    userOf,
    loadLinked,
  });
  const reading = createLint({
    state,
    link,
    people,
    effectiveModel: simulation.effectiveModel,
    addChoice: drafting.addChoice,
    set,
    emit,
    loadRows,
  });
  const impacting = createImpact({ state, people, userOf, effectiveModel: simulation.effectiveModel, rowsOf, loadAllRows, emit });
  // Annuler ou refaire peut défaire le lien vers la table des personnes : le type regardé qui en dépendait est alors remplacé.
  const settled = step => () => {
    const moved = step();
    if (moved) drafting.settlePersona();
    return moved;
  };
  return {
    state,
    storage,
    load,
    loadRows,
    loadAllRows,
    rowsOf,
    people,
    userOf,
    wantRows,
    set,
    emit,
    MEMO_PREFIX,
    audience: () => audienceOf(state.persona, people()),
    // Seul un propriétaire applique des règles ; un éditeur ne les lit même pas (Grist les lui rend absentes).
    canApply: () => canApplyRules(state.role),
    rulesReadable: () => canReadRules(state.role),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    ...simulation,
    ...drafting,
    ...reading,
    ...impacting,
    ...createUiActions(state, emit),
    undo: settled(history.undo),
    redo: settled(history.redo),
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  };
}

// L'historique du brouillon (Annuler / Rétablir) : une photo avant chaque changement, gardée en mémoire seulement.
const LIMIT = 60;

export function createHistory(state, emit) {
  const stacks = { undo: [], redo: [] };
  const photo = () => JSON.stringify(state.draft);
  function step(from, to) {
    if (!from.length) return false;
    to.push(photo());
    state.draft = { ...emptyDraft(), ...JSON.parse(from.pop()) };
    emit();
    return true;
  }
  return {
    // À appeler avant chaque changement du brouillon.
    record() {
      stacks.undo.push(photo());
      if (stacks.undo.length > LIMIT) stacks.undo.shift();
      stacks.redo = [];
    },
    undo: () => step(stacks.undo, stacks.redo),
    redo: () => step(stacks.redo, stacks.undo),
    canUndo: () => stacks.undo.length > 0,
    canRedo: () => stacks.redo.length > 0,
  };
}
