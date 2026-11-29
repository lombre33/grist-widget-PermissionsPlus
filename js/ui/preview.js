// Le centre : un « faux Grist » où la personne regardée voit le document. Les pages à gauche (nav.js), au centre les vues d'une page ou
// toutes les tables (données brutes). Chaque table a ses icônes, chaque colonne et chaque ligne aussi (grid.js) : un clic, et la vue change.
import { h } from '../../kit/js/dom.js';
import { cellCondition, conditionFormula } from '../acl/condition.js';
import { audienceLabel } from '../acl/describe.js';
import { personaLabel } from '../app/persona.js';
import { findChoice } from '../app/effects.js';
import { askChoice } from './choice-form.js';
import { renderGrid } from './grid.js';
import { icon } from './icons.js';
import { visiblePages } from './nav.js';
import { kindLabel, widgetBody, widgetState } from './pages-view.js';
import { effectGroup } from './tools.js';

const EFFECT_WORD = { hide: 'masquées', readonly: 'en lecture seule', nocreate: 'sans ajout', noupdate: 'non modifiables', nodelete: 'non supprimables' };
const ID_CONDITION = /^\$id == \d+$/;

function tableState(view) {
  if (view.hidden) return { text: 'Masquée', cls: 'bad' };
  if (view.table.update === 'deny' && view.table.create === 'deny') return { text: 'Lecture seule', cls: 'warn' };
  if (view.table.read === 'mixed' || view.table.read === 'mixedColumns') return { text: 'Partiellement visible', cls: 'warn' };
  return { text: 'Visible', cls: 'good' };
}

// Les règles « par condition » du brouillon pour ce public sur cette table, en pastilles qu'on retire d'un clic.
function ruleChips(store, table) {
  const audience = store.audience();
  const mine = store.state.draft.choices.filter(c => c.scope === 'rows' && c.tableId === table.tableId && !ID_CONDITION.test(c.condition || '')
    && audience && findChoice(store.state.draft, { effect: c.effect, scope: 'rows', tableId: c.tableId, condition: c.condition }, audience) === c);
  if (!mine.length) return null;
  return h('div', { class: 'rulechips' }, mine.map(c => h('span', { class: 'rulechip' }, `Lignes où ${c.conditionText || c.condition} : ${EFFECT_WORD[c.effect] || c.effect}`,
    h('button', { type: 'button', class: 'x', title: 'Retirer cette règle', 'aria-label': 'Retirer cette règle', on: { click: () => store.removeChoice(c.id) } }, icon('close', { size: 12 })))));
}

// La barre de la cellule choisie : « les lignes où Statut est égal à Secret », avec les icônes pour agir sur elles.
function cellBar(store, sim, table) {
  const sel = store.state.cell;
  if (!sel || sel.tableId !== table.tableId) return null;
  const col = table.columns.find(c => c.colId === sel.colId);
  if (!col) return null;
  const people = store.people();
  const { cond, text } = cellCondition(col, sel.value);
  const condition = conditionFormula(cond, people && people.attrName);
  if (!condition) return null;
  const target = { tableId: table.tableId, condition, conditionText: text };
  return h('div', { class: 'cellbar', role: 'region', 'aria-label': 'Lignes comme la cellule choisie' },
    h('span', {}, 'Toutes les lignes où ', h('strong', {}, text)),
    effectGroup(store, sim, 'rows', target, { fixed: 'off', label: 'Droits sur ces lignes', what: 'Ces lignes' }),
    h('button', { type: 'button', class: 'btn link', on: { click: () => store.set({ cell: null }) } }, 'Fermer'));
}

// Une vue de table : son titre, son état, ses icônes, puis son contenu (un tableau ou ce que la vue de la page montre).
function section(store, sim, table, view, { title, subtitle, state, body }) {
  const head = h('header', { class: 'gsec-head' },
    h('h3', { class: 'gsec-title' }, title, subtitle ? h('small', {}, subtitle) : null),
    h('span', { class: `chip ${state.cls}` }, state.text),
    store.state.detail === 'tables' ? null : h('button', { type: 'button', class: 'btn link', title: 'Viser des lignes avec une ou plusieurs conditions', on: { click: () => askChoice(store, { scope: 'rows', tableId: table.tableId }) } }, 'Condition…'),
    effectGroup(store, sim, 'table', { tableId: table.tableId }, { label: `Droits sur la table ${table.tableId}`, what: `La table « ${table.tableId} »` }));
  const hiddenNote = view.hidden ? h('p', { class: 'hint' }, 'Cette personne ne voit pas cette table.') : null;
  return h('section', { class: `gsec ${view.hidden ? 'is-hidden' : ''}`, dataset: { table: table.tableId } }, head, hiddenNote, ruleChips(store, table), cellBar(store, sim, table), body);
}

function rawSection(store, sim, table) {
  const view = sim.tables.get(table.tableId);
  const { detail } = store.state;
  const body = detail === 'tables' ? null : renderGrid(store, sim, table, view, { columns: table.columns, showData: detail === 'data' });
  return section(store, sim, table, view, { title: table.tableId, subtitle: table.pages.length ? `dans : ${table.pages.join(', ')}` : '', state: tableState(view), body });
}

function renderRaw(store, sim) {
  const { schema, ghost } = store.state;
  const visible = list => list.filter(t => ghost || !sim.tables.get(t.tableId).hidden);
  const all = [...schema.tables.values()];
  const tables = visible(all.filter(t => !t.summary));
  const summaries = visible(all.filter(t => t.summary));
  return [h('h2', { class: 'pagetitle' }, 'Données brutes'), ...tables.map(t => rawSection(store, sim, t)),
    summaries.length ? h('h4', {}, 'Tables de synthèse') : null, ...summaries.map(t => rawSection(store, sim, t))];
}

function renderPage(store, sim, page) {
  const { detail, schema, ghost } = store.state;
  const sections = page.widgets.filter(w => ghost || !sim.tables.get(w.tableId).hidden).map(w => {
    const table = schema.tables.get(w.tableId);
    const view = sim.tables.get(w.tableId);
    const st = widgetState(w, view, table);
    return section(store, sim, table, view, { title: w.title || table.tableId, subtitle: kindLabel(w.kind), state: st, body: [widgetBody(store, sim, w, table, view, detail), st.notes.length && detail !== 'tables' ? h('p', { class: 'hint' }, st.notes.join(' · ')) : null] });
  });
  return [h('h2', { class: 'pagetitle' }, page.name), ...sections];
}

// Qui on regarde, et pour qui les icônes posent des règles.
function whoLine(store) {
  const { persona } = store.state;
  const people = store.people();
  const audience = store.audience();
  return h('p', { class: 'who' }, 'Vous voyez le document comme ', h('strong', {}, personaLabel(persona, people)), '. ',
    audience ? ['Les icônes posent des règles pour ', h('strong', {}, audienceLabel(audience, people)), '.'] : 'Choisissez un type d\'utilisateur pour poser des règles.');
}

export function renderPreview(store, sim) {
  const { selected } = store.state;
  const page = selected.kind === 'page' ? visiblePages(store, sim).find(p => p.viewId === selected.viewId) : null;
  return [whoLine(store), ...(page ? renderPage(store, sim, page) : renderRaw(store, sim))];
}
