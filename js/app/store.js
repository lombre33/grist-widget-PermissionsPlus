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
import { DEFAULT_PERSONA, audienceOf, groupMember } from './persona.js';
import { effectState, findChoice } from './effects.js';
import { createStorage } from './storage.js';

const META = { tables: '_grist_Tables', columns: '_grist_Tables_column', views: '_grist_Views', sections: '_grist_Views_section', pages: '_grist_Pages', fields: '_grist_Views_section_field' };
const ROW_LIMIT = 2000;

export function createStore(port) {
  const state = {
    loaded: false, schema: null, rules: { resources: [], rules: [] }, model: null, link: null, groupsColId: null,
    rows: new Map(), draft: emptyDraft(), persona: { ...DEFAULT_PERSONA }, detail: 'tables', ghost: true, selected: { kind: 'raw' }, cell: null,
    problems: [], notice: null, busy: false, tab: 'draft', lastAudience: null,
  };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(state));
  const storage = createStorage(port, state);

  async function load() {
    const [tables, columns, views, sections, pages, fields, resources, rules] = await Promise.all([
      ...Object.values(META).map(t => port.fetchRows(t)), port.fetchRows('_grist_ACLResources'), port.fetchRows('_grist_ACLRules'),
    ]);
    state.schema = buildSchema({ tables, columns, views, sections, pages, fields });
    state.rules = { resources, rules };
    state.model = readModel(resources, rules);
    state.link = findPeopleLink(state.model);
    state.problems = missingEntities(state.model, state.schema);
    state.rows = new Map();
    await storage.refresh();
    await loadLinked();
    if (state.detail === 'data') await loadAllRows();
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
  const rowsOf = tableId => state.rows.get(tableId) || [];
  const link = () => (state.draft.link || state.link);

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
    return { next, ruler, user, tables, errors: ruler.errors };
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
      set({ notice: { kind: 'warn', text: 'Choisissez d\'abord, en haut, qui vous voulez regarder : les règles que vous posez visent ce type d\'utilisateur.' } });
      return 'blocked';
    }
    const found = findChoice(state.draft, spec, audience);
    if (found) { state.draft.choices = state.draft.choices.filter(c => c !== found); emit(); return 'removed'; }
    if ((spec.rowId !== undefined || spec.scope !== 'rows') && effectState(simulate(), spec) === 'on') {
      set({ notice: { kind: 'warn', text: `${label || 'Ceci'} est déjà bloqué pour cette personne par une autre règle : regardez l'onglet « Brouillon » ou « Règles » pour la retirer.` } });
      return 'blocked';
    }
    const { rowId, ...rest } = spec;
    state.draft.choices.push({ ...rest, audience, id: newChoiceId() });
    emit();
    return 'added';
  }
  const set = patch => { Object.assign(state, patch); emit(); };

  return {
    state, storage, load, toggle, audience: () => audienceOf(state.persona, people()), loadRows, loadAllRows, rowsOf, people, userOf, simulate, pending, effectiveModel,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit,
    set,
    select(selected) { state.selected = selected; state.cell = null; emit(); },
    selectCell(cell) { const c = state.cell; state.cell = c && c.tableId === cell.tableId && c.colId === cell.colId && c.rowId === cell.rowId ? null : cell; emit(); },
    async setDetail(detail) { state.detail = detail; if (detail === 'data') await loadAllRows(); emit(); },
    addChoice(choice) { state.draft.choices.push({ ...choice, id: choice.id || newChoiceId() }); emit(); },
    removeChoice(id) { state.draft.choices = state.draft.choices.filter(c => c.id !== id); emit(); },
    removeExisting(ruleId) { if (!state.draft.removed.includes(ruleId)) state.draft.removed.push(ruleId); emit(); },
    keepExisting(ruleId) { state.draft.removed = state.draft.removed.filter(id => id !== ruleId); emit(); },
    async setLink(l) { state.draft.link = l; await loadLinked(); emit(); },
    discard() { state.draft = emptyDraft(); emit(); },
    isDirty() { return Boolean(state.draft.choices.length || state.draft.removed.length || state.draft.link || state.draft.restore); },
    MEMO_PREFIX,
  };
}
