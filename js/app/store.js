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
import { choiceLabel } from '../acl/describe.js';
import { appliedByTable, ruleRows } from '../acl/rules-view.js';
import { DEFAULT_PERSONA, DEFAULT_TYPES, audienceOf } from './persona.js';
import { effectState, findChoice } from './effects.js';
import { STORAGE_TABLE, createStorage } from './storage.js';
import { createHistory } from './history.js';
import { createRowLoader } from './row-loader.js';
import { createUiActions } from './ui-actions.js';
import { userForPersona } from './simulated-user.js';
import { lintRules } from '../acl/lint.js';

const META = { tables: '_grist_Tables', columns: '_grist_Tables_column', views: '_grist_Views', sections: '_grist_Views_section', pages: '_grist_Pages', fields: '_grist_Views_section_field' };

export function createStore(port) {
  const state = {
    loaded: false, schema: null, rules: { resources: [], rules: [] }, model: null, link: null, groupsColId: null,
    rows: new Map(), meta: new Map(), draft: emptyDraft(), persona: { ...DEFAULT_PERSONA }, detail: 'columns', selected: { kind: 'raw' }, collapsed: new Set(), widgetRuns: new Map(), widgetHelp: new Set(), cell: null,
    problems: [], notice: null, busy: false, lastAudience: null,
    // L'interface : la barre flottante épinglée (clé de l'élément), les panneaux dépliés, les types d'utilisateurs montrés, le guide.
    pin: null, usersOpen: false, structureOpen: false, lintOpen: false, rulesOpen: false, panelTab: 'rules', types: { ...DEFAULT_TYPES }, groupRole: 'editors', publicAccess: 'none', publicSource: null, publicNote: '', usersSource: null, usersChange: false, usersError: '', loading: false,
  };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(state));
  const history = createHistory(state, emit);
  const { loadRows, loadAllRows, wantRows, rowsOf } = createRowLoader(state, port, emit);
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

  const userOf = (persona = state.persona) => userForPersona(persona, link(), people());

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

  // La relecture de sécurité des règles (document + brouillon) : voir js/acl/lint.js.
  function lint() {
    try { return lintPoints(); } catch (e) {
      return [{ id: 'lint-failed', code: 'lint-failed', level: 'info', title: 'La relecture n\'a pas pu se faire', detail: `Une règle du document n'a pas pu être lue : ${String((e && e.message) || e).slice(0, 200)}` }];
    }
  }
  function lintPoints() {
    const ppl = people();
    return lintRules({ model: effectiveModel(), schema: state.schema, people: ppl, userOf: persona => userForPersona(persona, link(), ppl), publicAccess: state.publicAccess, storageTable: STORAGE_TABLE });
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

  const { record } = history;

  // Les règles que la personne regardée subit, table par table (pastilles, tables cachées) et la comparaison avec le document (panneau).
  const applied = () => simulate().applied;
  const rulesView = () => ruleRows({ base: state.model, next: effectiveModel(), choices: state.draft.choices, people: people(), tableOrder: [...state.schema.tables.keys()] });

  const api = {
    state, storage, load, toggle, lint, audience: () => audienceOf(state.persona, people()), loadRows, loadAllRows, rowsOf, people, userOf, simulate, pending, effectiveModel,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit,
    set,
    ...createUiActions(state, emit),
    addChoice(choice) { record(); state.draft.choices.push({ ...choice, id: choice.id || newChoiceId() }); emit(); },
    // Le correctif d'un point de la relecture : son choix s'ajoute au brouillon (rien n'est appliqué avant « Valider »).
    fixPoint(point) { if (point.fix) api.addChoice(point.fix.choice); },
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
    undo: history.undo,
    redo: history.redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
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
