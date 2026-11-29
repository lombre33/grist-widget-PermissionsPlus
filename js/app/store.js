// L'état du widget et ses actions, sans aucun DOM : l'interface le lit et l'appelle. Il parle à Grist par un
// « port » ({ fetchRows, apply, getOption, setOption }), ce qui le rend essayable dans un vrai Grist par
// l'API REST (test/reel/rest-port.mjs) comme dans le widget (js/grist/port.js).
import { Ruler, viewOfTable } from '../acl/ruler.js';
import { RowView } from '../acl/formula-eval.js';
import { MEMO_PREFIX, missingEntities, readModel } from '../acl/model.js';
import { applyDraft, emptyDraft, newChoiceId } from '../acl/draft.js';
import { structureState } from '../acl/structure.js';
import { diffActions, summarize } from '../acl/diff.js';
import { buildSchema, findPeopleLink, groupColumnCandidates, groupsOf } from '../grist/schema.js';
import { buildUser } from '../acl/people.js';
import { choiceLabel } from '../acl/describe.js';
import { appliedByTable, ruleRows } from '../acl/rules-view.js';
import { DEFAULT_PERSONA, DEFAULT_TYPES, audienceOf, groupMember } from './persona.js';
import { effectState, findChoice } from './effects.js';
import { createStorage } from './storage.js';

const META = { tables: '_grist_Tables', columns: '_grist_Tables_column', views: '_grist_Views', sections: '_grist_Views_section', pages: '_grist_Pages', fields: '_grist_Views_section_field' };
const ROW_LIMIT = 2000;

export function createStore(port) {
  const state = {
    loaded: false, schema: null, rules: { resources: [], rules: [] }, model: null, link: null, groupsColId: null,
    rows: new Map(), meta: new Map(), draft: emptyDraft(), persona: { ...DEFAULT_PERSONA }, detail: 'columns', selected: { kind: 'raw' }, collapsed: new Set(), widgetRuns: new Map(), widgetHelp: new Set(), cell: null,
    problems: [], notice: null, busy: false, lastAudience: null,
    // L'interface : la barre flottante épinglée (clé de l'élément), les panneaux dépliés, les types d'utilisateurs montrés, le guide.
    pin: null, usersOpen: false, structureOpen: false, rulesOpen: false, panelTab: 'rules', types: { ...DEFAULT_TYPES }, groupRole: 'editors', publicAccess: 'none', publicSource: null, publicNote: '', usersSource: null, usersChange: false, usersError: '', loading: false,
  };
  const history = { undo: [], redo: [] };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(state));
  const storage = createStorage(port, state);

  async function load() {
    const [tables, columns, views, sections, pages, fields, resources, rules, shares] = await Promise.all([
      ...Object.values(META).map(t => port.fetchRows(t)), port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules'),
      port.fetchRows('_grist_Shares').catch(() => []), // les liens publics (formulaires publiés) : absents des Grist anciens
    ]);
    state.schema = buildSchema({ tables, columns, views, sections, pages, fields, shares });
    // Les tables système telles que Grist les a rendues : un widget à accès complet lancé dans l'aperçu les lit (voir js/ui/widget-data.js, systemTable).
    state.meta = new Map([...Object.values(META), '_grist_ACLResources', '_grist_ACLRules', '_grist_Shares'].map((id, i) => [id, [tables, columns, views, sections, pages, fields, resources, rules, shares][i]]));
    state.rules = { resources, rules };
    state.model = readModel(resources, rules);
    state.link = findPeopleLink(state.model);
    state.problems = missingEntities(state.model, state.schema);
    state.rows = new Map();
    await storage.refresh();
    await loadLinked();
    state.groupsColId = state.groupsColId || (await port.getOption('groupsColId')) || null;
    state.loaded = true;
    emit();
  }

  // Les lignes de la table des personnes et des tables de groupes qu'elle désigne.
  async function loadLinked() {
    const l = link();
    const table = l && state.schema.tables.get(l.tableId);
    if (!table) return;
    await loadRows(l.tableId);
    const targets = groupColumnCandidates(table, state.schema).filter(c => c.type.includes(':')).map(c => c.type.split(':')[1]);
    for (const t of targets.filter(x => state.schema.tables.has(x))) await loadRows(t);
  }

  async function loadRows(tableId) {
    if (!state.rows.has(tableId)) state.rows.set(tableId, (await port.fetchRows(tableId)).slice(0, ROW_LIMIT));
    return state.rows.get(tableId);
  }
  async function loadAllRows() { for (const t of state.schema.tables.keys()) await loadRows(t); }
  // Les lignes à la demande : seulement celles des tables que le centre montre, et seulement quand « Données » est coché (charger un
  // gros document peut ralentir). Rend vrai si quelque chose a été chargé (l'interface se redessine alors).
  let loadingNow = null;
  async function wantRows(tableIds) {
    const missing = tableIds.filter(t => state.schema.tables.has(t) && !state.rows.has(t));
    if (!missing.length || loadingNow) return false;
    loadingNow = (async () => {
      state.loading = true;
      emit();
      try { for (const t of missing) await loadRows(t); } finally { state.loading = false; loadingNow = null; }
    })();
    await loadingNow;
    emit();
    return true;
  }
  const rowsOf = tableId => state.rows.get(tableId) || [];
  // Le lien vers la table des personnes : celui du brouillon, sinon celui du document (sauf si le brouillon le retire).
  const link = () => state.draft.link || (state.link && !state.draft.removed.includes(state.link.ruleId) ? state.link : null);

  // Les personnes et leurs groupes, tels que les audiences et la simulation les lisent.
  function people() {
    const l = link();
    if (!l) return null;
    const table = state.schema.tables.get(l.tableId);
    const candidates = groupColumnCandidates(table, state.schema);
    const column = candidates.find(c => c.colId === state.groupsColId) || candidates[0] || null;
    const { type, groups, labelCol, target } = groupsOf(column, rowsOf);
    return {
      attrName: l.attrName, tableId: l.tableId, lookupColId: l.lookupColId, groupsColId: column ? column.colId : null, groupsType: type,
      groups, groupLabelCol: labelCol, groupTable: target, column, candidates, hasName: Boolean(table && table.columns.some(c => c.colId === 'Nom')),
      rows: rowsOf(l.tableId).map(r => ({ id: r.id, values: r })),
    };
  }

  function userOf(persona = state.persona) {
    const l = link();
    const ppl = people();
    const member = persona.kind === 'group' ? groupMember(persona, ppl) : null;
    const rows = tableId => (tableId === (l && l.tableId) ? [...ppl.rows, ...(member ? [member] : [])] : []);
    const role = persona.role || 'editors';
    const stranger = { access: role, email: 'inconnu@exemple.invalid' };
    switch (persona.kind) {
      case 'owner': return buildUser({ access: 'owners', email: null }, l, rows);
      case 'anon': return buildUser({ access: persona.role || 'viewers', email: null, loggedIn: false }, l, rows);
      case 'person': {
        const row = ppl && ppl.rows.find(r => r.id === persona.personId);
        return buildUser({ access: role, email: row ? row.values[ppl.lookupColId] : null, name: row ? (row.values.Nom || row.values.Name || null) : null }, l, rows);
      }
      case 'email': return buildUser({ access: role, email: persona.email }, l, rows);
      case 'group': return member ? buildUser({ access: role, email: member.email }, l, rows) : buildUser(stranger, l, rows);
      case 'role': return buildUser({ ...stranger, access: persona.value === 'viewers' ? 'viewers' : 'editors' }, l, rows);
      default: return buildUser(stranger, l, rows);
    }
  }

  const memoOf = choice => choiceLabel(choice, people());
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
      const rows = rowsOf(table.tableId).map(r => ({ id: r.id, view: new RowView(r) }));
      tables.set(table.tableId, viewOfTable(ruler, table.tableId, cols, rows, user));
    }
    return { next, ruler, user, tables, structure: ruler.schemaAccess({ user }), errors: ruler.errors, applied: appliedByTable({ next, user, people: people(), choices: state.draft.choices }) };
  }

  const pending = () => {
    const next = effectiveModel();
    const actions = diffActions(state.rules, next);
    return { next, actions, summary: summarize(actions) };
  };

  // Un clic sur une icône : pose le choix pour le type d'utilisateur regardé, ou le retire s'il est déjà au brouillon.
  // Rend 'added', 'removed' ou 'blocked' (une règle existante, ou un autre choix, le produit déjà : on le dit).
  function toggle(spec, label = '') {
    const audience = audienceOf(state.persona, people());
    if (!audience) {
      set({ notice: { kind: 'warn', text: state.persona.kind === 'owner'
        ? 'Les propriétaires gardent tous les droits : on ne peut pas leur en retirer. Choisissez un autre type d\'utilisateur.'
        : 'Choisissez d\'abord, en haut, qui vous voulez regarder : les règles que vous posez visent ce type d\'utilisateur.' } });
      return 'blocked';
    }
    const found = findChoice(state.draft, spec, audience);
    if (found) { record(); state.draft.choices = state.draft.choices.filter(c => c !== found); emit(); return 'removed'; }
    if ((spec.rowId !== undefined || spec.scope !== 'rows') && effectState(simulate(), spec) === 'on') {
      set({ notice: { kind: 'warn', text: `${label || 'Ceci'} est déjà bloqué pour cette personne par une règle du document : touchez la pastille sous la table (ou le panneau « Règles d'accès ») pour la retirer.` } });
      return 'blocked';
    }
    const { rowId, ...rest } = spec;
    record();
    state.draft.choices.push({ ...rest, audience, id: newChoiceId() });
    emit();
    return 'added';
  }
  const set = patch => { Object.assign(state, patch); emit(); };

  // L'historique du brouillon (Annuler / Rétablir) : une photo avant chaque changement, gardée en mémoire seulement.
  const photo = () => JSON.stringify(state.draft);
  function record() {
    history.undo.push(photo());
    if (history.undo.length > 60) history.undo.shift();
    history.redo = [];
  }
  function step(from, to) {
    if (!from.length) return false;
    to.push(photo());
    state.draft = { ...emptyDraft(), ...JSON.parse(from.pop()) };
    emit();
    return true;
  }

  // Les règles que la personne regardée subit, table par table (pastilles, tables cachées) et la comparaison avec le document (panneau).
  const applied = () => simulate().applied;
  const rulesView = () => ruleRows({ base: state.model, next: effectiveModel(), choices: state.draft.choices, people: people(), tableOrder: [...state.schema.tables.keys()] });

  const api = {
    state, storage, load, toggle, audience: () => audienceOf(state.persona, people()), loadRows, loadAllRows, rowsOf, people, userOf, simulate, pending, effectiveModel,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit,
    set,
    // Les widgets personnalisés exécutés dans l'aperçu (sur un geste, en mémoire de l'onglet seulement) : { running, status, declared, asked, level, blocked, missing, writes }.
    runWidget(key) { state.widgetRuns.set(key, { running: true, status: 'starting', writes: [] }); emit(); },
    stopWidget(key) { const run = state.widgetRuns.get(key); if (run) state.widgetRuns.set(key, { ...run, running: false, status: 'stopped' }); emit(); },
    noteWidget(key, patch) {
      const run = state.widgetRuns.get(key);
      if (!run) return;
      const next = { ...run };
      let changed = false;
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'writes') { next.writes = [...(run.writes || []), ...v].slice(-30); changed = true; } else if (JSON.stringify(run[k]) !== JSON.stringify(v)) { next[k] = v; changed = true; }
      }
      if (changed) { state.widgetRuns.set(key, next); emit(); }
    },
    toggleFold(viewId) { if (state.collapsed.has(viewId)) state.collapsed.delete(viewId); else state.collapsed.add(viewId); emit(); },
    select(selected) { state.selected = selected; state.cell = null; state.pin = null; emit(); },
    selectCell(cell) { const c = state.cell; state.cell = c && c.tableId === cell.tableId && c.colId === cell.colId && c.rowId === cell.rowId ? null : cell; state.pin = null; emit(); },
    // Épingle la barre flottante d'un élément (un toucher, ou un clic, la garde ouverte) ; un deuxième la ferme.
    togglePin(key) { state.pin = state.pin === key ? null : key; state.cell = null; emit(); },
    closeFloat() { if (state.pin || state.cell) { state.pin = null; state.cell = null; emit(); } },
    async setDetail(detail) { state.detail = detail; state.cell = null; emit(); },
    // Le partage public du document, dit par la personne (un widget ne peut pas le lire) : 'none', 'viewers' ou 'editors'. Il décide si des visiteurs sans compte existent, et avec quel rôle.
    // `source` : 'lu' (lu dans Grist par une requête sans compte) ou 'dit' (indiqué par la personne).
    setPublicAccess(mode, source = 'dit') {
      state.publicAccess = mode === 'viewers' || mode === 'editors' ? mode : 'none';
      state.publicSource = source === 'lu' ? 'lu' : 'dit';
      state.publicNote = '';
      if (state.persona.kind === 'anon') state.persona = state.publicAccess === 'none' ? { ...DEFAULT_PERSONA } : { kind: 'anon', role: state.publicAccess };
      state.cell = null;
      state.pin = null;
      emit();
    },
    addChoice(choice) { record(); state.draft.choices.push({ ...choice, id: choice.id || newChoiceId() }); emit(); },
    removeChoice(id) { record(); state.draft.choices = state.draft.choices.filter(c => c.id !== id); emit(); },
    removeExisting(ruleId) { if (!state.draft.removed.includes(ruleId)) { record(); state.draft.removed.push(ruleId); } emit(); },
    keepExisting(ruleId) { record(); state.draft.removed = state.draft.removed.filter(id => id !== ruleId); emit(); },
    // Change les droits d'une règle du document (« Modifié » dans le panneau) ; remettre les droits d'origine annule le changement.
    editRule(ruleId, permissionsText) {
      record();
      const original = state.model.resources.flatMap(r => r.rules).find(r => r.id === ruleId);
      if (!original || original.permissionsText === permissionsText) delete state.draft.edits[ruleId];
      else state.draft.edits[ruleId] = permissionsText;
      emit();
    },
    revertRule(ruleId) { record(); delete state.draft.edits[ruleId]; state.draft.removed = state.draft.removed.filter(id => id !== ruleId); emit(); },
    // Rétablit un élément caché ou limité : retire le choix du brouillon, ou la règle du document qui le produit.
    restoreItems(items) {
      record();
      for (const item of items) {
        if (item.choiceId) state.draft.choices = state.draft.choices.filter(c => c.id !== item.choiceId);
        else if (item.ruleId && !state.draft.removed.includes(item.ruleId)) state.draft.removed.push(item.ruleId);
      }
      emit();
    },
    restoreItem(item) { api.restoreItems([item]); },
    async setLink(l) { if (state.draft.link !== l) record(); state.draft.link = l; state.usersChange = false; await loadLinked(); emit(); },
    discard() { if (api.isDirty()) record(); state.draft = emptyDraft(); emit(); },
    undo() { return step(history.undo, history.redo); },
    redo() { return step(history.redo, history.undo); },
    canUndo: () => history.undo.length > 0,
    canRedo: () => history.redo.length > 0,
    // La structure : l'état dans le document, et dans le document avec le brouillon.
    structure: () => ({ saved: structureState(state.model), next: structureState(effectiveModel()) }),
    // Réserver la structure aux propriétaires (true) ou la rouvrir aux éditeurs (false) : le brouillon pose la règle standard, ou retire celle du document.
    setStructureLock(lock) {
      const saved = structureState(state.model);
      record();
      if (lock) {
        if (saved.standard) state.draft.removed = state.draft.removed.filter(id => id !== saved.standard.id);
        else state.draft.structure = 'lock';
      } else {
        state.draft.structure = null;
        if (saved.standard && saved.standard.id && !state.draft.removed.includes(saved.standard.id)) state.draft.removed.push(saved.standard.id);
      }
      emit();
    },
    isDirty() { return Boolean(state.draft.structure || state.draft.choices.length || state.draft.removed.length || Object.keys(state.draft.edits).length || state.draft.link || state.draft.restore); },
    applied, rulesView, wantRows,
    MEMO_PREFIX,
  };
  return api;
}
