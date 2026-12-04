// Le centre : un « faux Grist » où le type d'utilisateur regardé voit le document. Les pages à gauche (ui/nav/nav.js), au centre les vues d'une page,
// une table, ou toutes les tables. Chaque table, colonne, ligne et case a sa barre d'icônes (float.js) ; ce qui est caché est rappelé sous la table.
import { h } from '../../../kit/js/dom.js';
import { viewTitle, personaLabel } from '../../app/state/persona.js';
import { askChoice } from '../float/choice-form.js';
import { renderGrid } from './grid.js';
import { focusable, keyOf } from '../float/float.js';
import { icon } from '../parts/icons.js';
import { currentSelection, tablesOf, visiblePages } from '../../app/pages/pages-tree.js';
import { kindLabel, widgetBody, widgetState } from './pages-view.js';
import { columnsMark, renderStrip, tablePills } from './strip.js';
import { renderLayout, titleParts } from './layout-view.js';
import { renderLeaks } from '../review/leaks.js';

// Les tables que les références des tables montrées visent : leurs lignes donnent la valeur que chaque référence montre (« RH », pas « 2 »).
const linkedTables = (schema, tableIds) =>
  [
    ...new Set(
      tableIds.flatMap(id =>
        (schema.tables.get(id) ? schema.tables.get(id).columns : [])
          .filter(c => /^Ref(List)?:/.test(c.type))
          .map(c => c.type.split(':')[1]),
      ),
    ),
  ].filter(id => schema.tables.has(id) && !tableIds.includes(id));

// Ce que le centre montre selon la sélection : { kind, title, tables: [tableId…], also: [tableId…] } ; `tables` sont celles qu'il dessine, `also` celles dont il lit
// les lignes sans les dessiner (les cibles des références). Sert aussi à savoir quelles lignes charger.
export function stageView(store, sim) {
  const { schema } = store.state;
  const selected = currentSelection(store, sim);
  const { shown } = tablesOf(store, sim);
  const withLinks = view => ({ ...view, also: linkedTables(schema, view.tables) });
  if (selected.kind === 'page') {
    const page = visiblePages(store, sim).find(p => p.viewId === selected.viewId);
    if (page)
      return withLinks({
        kind: 'page',
        title: page.name,
        page,
        tables: [...new Set(page.widgets.filter(w => !sim.tables.get(w.tableId).hidden).map(w => w.tableId))],
      });
  }
  if (selected.kind === 'table' && schema.tables.has(selected.tableId)) {
    const hidden = sim.tables.get(selected.tableId).hidden;
    return withLinks({
      kind: 'table',
      title: selected.tableId,
      tables: hidden ? [] : [selected.tableId],
      hiddenTable: hidden ? selected.tableId : null,
    });
  }
  const summaries = [...schema.tables.values()].filter(t => t.summary && !sim.tables.get(t.tableId).hidden).map(t => t.tableId);
  return withLinks({ kind: 'raw', title: 'Données source', tables: [...shown.map(t => t.tableId), ...summaries] });
}

const summaryLine = (store, table, view, cols) => {
  const n = cols.filter(c => !view.hiddenColumns.includes(c.colId)).length;
  const rows = store.state.rows.has(table.tableId)
    ? ` · ${store.rowsOf(table.tableId).length - view.removedRows.length} ligne${store.rowsOf(table.tableId).length - view.removedRows.length > 1 ? 's' : ''}`
    : '';
  return h(
    'div',
    { class: 'tsum' },
    h('span', {}, `${n} colonne${n > 1 ? 's' : ''}${rows}`),
    h('div', { class: 'sk' }, h('i'), h('i'), h('i')),
  );
};

// Une table du document : son titre (la barre d'icônes s'y ouvre), ses droits retirés, son contenu, puis ce qui est caché ou limité.
// `note` : ce que le titre dit en plus (le genre du widget et sa table), au survol ; `widget` : le widget que la page montre, quand c'est un widget de page.
function section(store, sim, table, { title, subtitle, note, body, widget }) {
  const view = sim.tables.get(table.tableId);
  const key = keyOf.table(table.tableId);
  const pinned = store.state.pin === key;
  const head = h(
    'div',
    { class: 'wh', dataset: { fk: key } },
    h(
      'span',
      focusable({ class: 'wt', title: note || null }, key, `Régler la table ${table.tableId}`),
      title,
      subtitle && subtitle.length ? h('small', {}, subtitle) : null,
    ),
    tablePills(store, sim, table),
    columnsMark(widget, table, view),
    store.state.detail === 'tables'
      ? null
      : h(
          'button',
          {
            type: 'button',
            class: 'btn link',
            title: 'Viser des lignes avec une ou plusieurs conditions',
            on: {
              click: ev => {
                ev.stopPropagation();
                askChoice(store, { scope: 'rows', tableId: table.tableId });
              },
            },
          },
          'Condition…',
        ),
    h(
      'button',
      {
        type: 'button',
        class: `rightsbtn ${pinned ? 'is-on' : ''}`,
        'aria-pressed': String(pinned),
        title: pinned
          ? 'Refermer la barre des droits de la table'
          : "Droits de la table (voir, ajouter, modifier, supprimer) : garde la barre d'icônes ouverte, sans avoir à rester sur le titre",
        'aria-label': 'Droits de la table',
        dataset: { ownFloat: '' },
        on: {
          click: ev => {
            ev.stopPropagation();
            store.togglePin(key);
          },
        },
      },
      icon('sliders', { size: 14 }),
    ),
  );
  return h(
    'section',
    { class: 'wg', dataset: { table: table.tableId } },
    head,
    body || summaryLine(store, table, view, table.columns),
    renderStrip(store, sim, table),
    renderLeaks(store, sim, table),
  );
}

// Les pages (visibles pour ce type d'utilisateur) qui montrent cette table, chacune un bouton qui y mène : le lien de la table vers ses pages.
function pageLinks(store, sim, table) {
  const pages = visiblePages(store, sim).filter(p => p.widgets.some(w => w.tableId === table.tableId));
  if (!pages.length) return '';
  return [
    'dans : ',
    pages.flatMap((p, i) => [
      i ? ', ' : '',
      h(
        'button',
        {
          type: 'button',
          class: 'plink',
          dataset: { goto: p.viewId },
          title: `Aller à la page « ${p.name} »`,
          on: { click: () => store.select({ kind: 'page', viewId: p.viewId }) },
        },
        p.name || 'Sans titre',
      ),
    ]),
  ];
}

function rawSection(store, sim, table) {
  const view = sim.tables.get(table.tableId);
  const { detail } = store.state;
  const body = detail === 'tables' ? null : renderGrid(store, sim, table, view, { columns: table.columns, showData: detail === 'data' });
  return section(store, sim, table, { title: table.tableId, subtitle: pageLinks(store, sim, table), body });
}

function pageSection(store, sim, widget) {
  const table = store.state.schema.tables.get(widget.tableId);
  const view = sim.tables.get(widget.tableId);
  const st = widgetState(widget, view, table);
  const { detail } = store.state;
  // Ce qui est caché est dit une fois, par la bande rouge sous la table (strip.js) ; ces notes ne servent que quand elle n'y est pas.
  const said = (sim.applied.get(widget.tableId) || { items: [] }).items.length > 0;
  const inner =
    detail === 'tables'
      ? null
      : [
          widgetBody(store, sim, widget, table, view, detail),
          st.notes.length && !said ? h('p', { class: 'hint' }, st.notes.join(' · ')) : null,
        ];
  const { name, kind } = titleParts(widget);
  return section(store, sim, table, {
    title: [name, kind ? h('small', {}, kind) : null],
    note: `${kindLabel(widget.kind)} · source : ${table.tableId}`,
    body: inner,
    widget,
  });
}

// Plus rien à montrer : tout est caché pour ce type d'utilisateur.
function emptyStage(store, sim, text) {
  const hiddenFlags = [...sim.applied.values()].flatMap(a => a.flags.filter(f => f.effect === 'hide'));
  return h(
    'div',
    { class: 'empty' },
    h('b', {}, text),
    hiddenFlags.length
      ? [
          h('span', {}, "Les tables de ce document sont cachées pour ce type d'utilisateur."),
          h(
            'button',
            { type: 'button', class: 'back', on: { click: () => store.restoreItems(hiddenFlags) } },
            icon('restore', { size: 12 }),
            'Rétablir toutes les tables',
          ),
        ]
      : null,
  );
}

export function renderStage(store, sim) {
  const view = stageView(store, sim);
  const { schema } = store.state;
  // Grist ne montre pas le titre de la page au centre (il est dans le volet et le fil d'Ariane) : seul « Données source » garde le sien, les autres le disent aux lecteurs d'écran.
  const parts = [h('h2', { class: view.kind === 'raw' ? 'pagetitle' : 'pagetitle sr' }, view.title)];
  if (view.kind === 'page')
    parts.push(...renderLayout(store, view.page, { shown: w => !sim.tables.get(w.tableId).hidden, draw: w => pageSection(store, sim, w) }));
  else if (view.kind === 'table' && view.tables.length) parts.push(rawSection(store, sim, schema.tables.get(view.tables[0])));
  else if (view.kind === 'raw') {
    const real = view.tables.filter(id => !schema.tables.get(id).summary);
    const summaries = view.tables.filter(id => schema.tables.get(id).summary);
    parts.push(...real.map(id => rawSection(store, sim, schema.tables.get(id))));
    if (summaries.length)
      parts.push(h('h3', {}, 'Tables de synthèse'), ...summaries.map(id => rawSection(store, sim, schema.tables.get(id))));
  }
  if (parts.length === 1)
    parts.push(
      emptyStage(
        store,
        sim,
        view.hiddenTable
          ? `La table « ${view.hiddenTable} » est cachée pour ce type d'utilisateur.`
          : "Plus rien n'est visible pour ce type d'utilisateur.",
      ),
    );
  return h('div', { class: 'stage' }, ...parts); // le repère « main » de la page est #app : un seul
}

// Quand un panneau est ouvert à droite, le volet de gauche se replie pour rendre sa place au faux Grist (le choix du porteur du projet, 03/12 : la place manquait à 1500 px) ; une colonne étroite garde
// un bouton qui le ramène d'un clic, et le replie de nouveau.
function navToggle(store, shown) {
  const label = shown ? 'Replier les pages du document' : 'Afficher les pages du document';
  return h(
    'div',
    { class: 'navrail' },
    h(
      'button',
      {
        type: 'button',
        class: 'navtoggle',
        id: 'pp-nav-toggle',
        title: label,
        'aria-label': label,
        'aria-expanded': String(shown),
        on: { click: () => store.set({ navShown: !shown }) },
      },
      icon('sidebar', { size: 16 }),
    ),
  );
}

// Le cadre du faux Grist : le bandeau qui dit qui on regarde, puis le volet de gauche et le centre. `drawer` : un panneau est ouvert à droite.
export function renderWindow(store, sim, nav, stage, tone, { drawer = false } = {}) {
  const { persona, navShown } = store.state;
  const people = store.people();
  const folded = drawer && !navShown;
  return h(
    'div',
    { class: `gwin tone-${tone}` },
    h(
      'div',
      {
        class: 'gtag sr',
        role: 'region',
        'aria-label': 'Qui est observé',
        title: persona.kind === 'owner' ? 'Voit tout et garde tous les droits' : `Aperçu en direct : ${personaLabel(persona, people)}`,
      },
      viewTitle(persona, people),
    ),
    h('div', { class: 'gbody' }, drawer ? navToggle(store, !folded) : null, folded ? null : nav, stage),
  );
}
