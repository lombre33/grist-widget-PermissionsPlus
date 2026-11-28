// L'état du widget et ses actions, sans aucun DOM : l'interface le lit et l'appelle. Il parle à Grist par un
// « port » ({ fetchRows, apply, getOption, setOption }), ce qui le rend essayable dans un vrai Grist par
// l'API REST (test/reel/rest-port.mjs) comme dans le widget (js/grist/port.js).
import { Ruler, viewOfTable } from '../acl/ruler.js';
import { RowView } from '../acl/formula-eval.js';
import { MEMO_PREFIX, missingEntities, readModel } from '../acl/model.js';
import { applyDraft, emptyDraft, newChoiceId } from '../acl/draft.js';
import { diffActions, summarize } from '../acl/diff.js';
import { buildSchema, findPeopleLink, groupColumnCandidates, groupsOf } from '../grist/schema.js';
import { buildUser } from '../acl/people.js';
import { choiceLabel } from '../acl/describe.js';
import { createStorage } from './storage.js';

const META = { tables: '_grist_Tables', columns: '_grist_Tables_column', views: '_grist_Views', sections: '_grist_Views_section', pages: '_grist_Pages' };
const ROW_LIMIT = 2000;

export function createStore(port) {
  const state = {
    loaded: false, schema: null, rules: { resources: [], rules: [] }, model: null, link: null, groupsColId: null,
    rows: new Map(), draft: emptyDraft(), persona: { kind: 'owner', role: 'editors' }, detail: 'tables', ghost: true,
    problems: [], notice: null, busy: false,
  };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(state));
  const storage = createStorage(port, state);

  async function load() {
    const [tables, columns, views, sections, pages, resources, rules] = await Promise.all([
      ...Object.values(META).map(t => port.fetchRows(t)), port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules'),
    ]);
    state.schema = buildSchema({ tables, columns, views, sections, pages, fields: [] });
    state.rules = { resources, rules };
    state.model = readModel(resources, rules);
    state.link = findPeopleLink(state.model);
    state.problems = missingEntities(state.model, state.schema);
    state.rows = new Map();
    await storage.refresh();
    if (state.link && state.schema.tables.has(state.link.tableId)) await loadRows(state.link.tableId);
    for (const col of referencedGroupTables()) await loadRows(col);
    state.groupsColId = state.groupsColId || (await port.getOption('groupsColId')) || null;
    state.loaded = true;
    emit();
  }

  const referencedGroupTables = () => {
    const table = state.link && state.schema.tables.get(state.link.tableId);
    return groupColumnCandidates(table, state.schema).filter(c => c.type.includes(':')).map(c => c.type.split(':')[1]).filter(t => state.schema.tables.has(t));
  };

  async function loadRows(tableId) {
    if (!state.rows.has(tableId)) state.rows.set(tableId, (await port.fetchRows(tableId)).slice(0, ROW_LIMIT));
    return state.rows.get(tableId);
  }
  const rowsOf = tableId => state.rows.get(tableId) || [];
  const link = () => (state.draft.link || state.link);

  // Les personnes et leurs groupes, tels que les audiences et la simulation les lisent.
  function people() {
    const l = link();
    if (!l) return null;
    const table = state.schema.tables.get(l.tableId);
    const candidates = groupColumnCandidates(table, state.schema);
    const column = candidates.find(c => c.colId === state.groupsColId) || candidates[0] || null;
    const { type, groups } = groupsOf(column, rowsOf);
    return {
      attrName: l.attrName, tableId: l.tableId, lookupColId: l.lookupColId, groupsColId: column ? column.colId : null, groupsType: type,
      groups, candidates, rows: rowsOf(l.tableId).map(r => ({ id: r.id, values: r })),
    };
  }

  function userOf(persona = state.persona) {
    const l = link();
    const ppl = people();
    const rows = tableId => (tableId === (l && l.tableId) ? ppl.rows : []);
    const base = { owner: { access: 'owners', email: null }, anon: { access: persona.role || 'viewers', email: null, loggedIn: false } };
    if (persona.kind === 'owner' || persona.kind === 'anon') return buildUser(base[persona.kind], l, rows);
    if (persona.kind === 'person') {
      const row = ppl && ppl.rows.find(r => r.id === persona.personId);
      return buildUser({ access: persona.role || 'editors', email: row ? row.values[ppl.lookupColId] : null }, l, rows);
    }
    if (persona.kind === 'email') return buildUser({ access: persona.role || 'editors', email: persona.email }, l, rows);
    return buildUser({ access: persona.role || 'editors', email: 'inconnu@exemple.invalid' }, l, rows);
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
    return { next, ruler, user, tables, errors: ruler.errors };
  }

  const pending = () => {
    const next = effectiveModel();
    const actions = diffActions(state.rules, next);
    return { next, actions, summary: summarize(actions) };
  };

  return {
    state, storage, load, loadRows, rowsOf, people, userOf, simulate, pending, effectiveModel,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit,
    set(patch) { Object.assign(state, patch); emit(); },
    addChoice(choice) { state.draft.choices.push({ ...choice, id: choice.id || newChoiceId() }); emit(); },
    removeChoice(id) { state.draft.choices = state.draft.choices.filter(c => c.id !== id); emit(); },
    removeExisting(ruleId) { if (!state.draft.removed.includes(ruleId)) state.draft.removed.push(ruleId); emit(); },
    keepExisting(ruleId) { state.draft.removed = state.draft.removed.filter(id => id !== ruleId); emit(); },
    async setLink(l) { state.draft.link = l; if (l) await loadRows(l.tableId); emit(); },
    discard() { state.draft = emptyDraft(); emit(); },
    isDirty() { return Boolean(state.draft.choices.length || state.draft.removed.length || state.draft.link || state.draft.restore); },
    MEMO_PREFIX,
  };
}
