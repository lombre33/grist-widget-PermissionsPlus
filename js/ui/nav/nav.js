// Le volet de gauche du faux Grist, tel que Grist le montre au type d'utilisateur regardé : l'arbre de ses pages (une page imbriquée est sous sa page
// parente, qu'on peut replier). L'arbre est celui de Grist, au pixel près (app/client/ui/Pages.ts, ui2018/pages.ts, TreeViewComponent.ts) : un retrait
// de 10 px par niveau, une flèche de 24 px (cachée sans sous-page, tournée quand la page est repliée), la tuile de la page (son emoji, ou la première lettre du nom sur un fond gris ;
// l'emoji ne se répète pas dans le nom), puis le nom, le tout sur une ligne de 30 px. L'état replié du document (« Replier par défaut ») est repris. Une page dont une table est cachée disparaît
// avec toutes ses sous-pages (comme dans Grist). Ce que le widget ajoute tient à droite de la même ligne, sans rien déplacer : la ou les tables que la page montre, en petit et pâle ; cette mention est la poignée
// des droits de la table (survol : la même barre d'icônes que sur la table elle-même ; clic : on va à la page et la barre reste ouverte).
// Sous l'arbre, hors de Grist (nav-tables.js) : les tables que la personne lit sans qu'aucune page les montre, puis, en gris calme et rayées, les pages et les tables qui lui sont cachées.
// Quelles pages la personne voit, et dans quel ordre, se calcule dans app/pages/pages-tree.js : ici, seulement le dessin.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';
import { currentSelection, isOwnPage, pageRows, rawOnlyTables, splitPageInitial } from '../../app/pages/pages-tree.js';
import { belowLists, rightsHandle, zonesBelow } from './nav-tables.js';
import { filterPageRows, matcher } from '../../app/pages/nav-filter.js';
import { keyOf } from '../float/float.js';

// Une page qui montre plusieurs tables n'en nomme qu'une dans le volet (la ligne reste lisible) ; « +2 » dit les autres, au survol, et mène à la page.
function moreTables(store, page, others) {
  if (!others.length) return null;
  const names = others.join(', ');
  return h(
    'button',
    {
      type: 'button',
      class: 'tchip tmore',
      dataset: { more: String(page.viewId) },
      title: `Autres tables de cette page : ${names}`,
      'aria-label': `${others.length} autre${others.length > 1 ? 's' : ''} table${others.length > 1 ? 's' : ''} sur cette page : ${names}`,
      on: { click: () => store.select({ kind: 'page', viewId: page.viewId }) },
    },
    `+${others.length}`,
  );
}

function pageEntry(store, sim, row, current, searching) {
  const { page, depth, hasChildren } = row;
  const tableIds = [...new Set(page.widgets.map(w => w.tableId).filter(id => sim.tables.get(id) && !sim.tables.get(id).hidden))];
  const { initial, displayName, hasEmoji } = splitPageInitial(page.name);
  // La flèche de Grist : toujours là pour garder l'alignement, invisible quand la page n'a pas de sous-page.
  const toggle = hasChildren
    ? h(
        'button',
        {
          type: 'button',
          class: 'pchev',
          'aria-expanded': String(!row.collapsed),
          'aria-label': `${row.collapsed ? 'Déplier' : 'Replier'} les pages de « ${page.name} »`,
          // Pendant une recherche l'arbre est déplié en entier : la flèche est éteinte, et le dit.
          disabled: searching,
          title: searching ? 'La recherche montre toutes les pages : videz le champ de recherche pour en replier.' : null,
          dataset: { fold: page.viewId },
          on: { click: () => store.toggleFold(page.viewId) },
        },
        icon('chevron', { size: 16 }),
      )
    : h('span', { class: 'pchev ph' });
  // Clic droit sur la ligne de la page (nom, icône, ligne) : la barre des droits de la première table de la page s'ouvre à la souris (float.js lit `data-ctx`).
  const ctx = tableIds.length ? keyOf.nav(tableIds[0], page.viewId) : null;
  return h(
    'li',
    { class: `pg d${depth}`, dataset: ctx ? { depth, ctx } : { depth } },
    h(
      'div',
      { class: `prow ${current ? 'is-current' : ''}` },
      h('span', { class: 'poff', vars: { '--lvl': String(depth) } }),
      h(
        'div',
        { class: 'phead' },
        toggle,
        h(
          'button',
          {
            type: 'button',
            class: `gp ${current ? 'is-current' : ''}`,
            'aria-current': current ? 'page' : null,
            dataset: { page: page.viewId },
            title: page.name || 'Sans titre',
            on: { click: () => store.select({ kind: 'page', viewId: page.viewId }) },
          },
          h('span', { class: `ptile ${hasEmoji ? 'is-emoji' : ''}`, 'aria-hidden': 'true' }, initial),
          h('span', { class: 'nm' }, displayName || 'Sans titre'),
          isOwnPage(page) ? h('small', { class: 'selftag', title: 'Cette page montre Permissions+ lui-même' }, 'ce widget') : null,
        ),
        tableIds.length
          ? h(
              'div',
              { class: 'pt' },
              tableIds.slice(0, 1).map(id =>
                rightsHandle(store, sim, {
                  tableId: id,
                  key: keyOf.nav(id, page.viewId),
                  go: { kind: 'page', viewId: page.viewId },
                  named: true,
                }),
              ),
              moreTables(store, page, tableIds.slice(1)),
            )
          : null,
      ),
    ),
  );
}

// Le champ de recherche, en haut du volet : un seul pour les pages et leurs tables, les tables sans page et les tables cachées ; le volet se réduit à ce qui correspond à chaque lettre.
function searchBox(store) {
  return h(
    'div',
    { class: 'nsearch' },
    h('input', {
      type: 'search',
      id: 'pp-nav-search',
      placeholder: 'Rechercher',
      autocomplete: 'off',
      'aria-label': 'Rechercher une page ou une table',
      title: 'Cherche dans les pages, les tables, les tables sans page et les tables cachées',
      value: store.state.navFilter || '',
      on: {
        input: e => store.setNavFilter(e.target.value),
        keydown: e => {
          if (e.key !== 'Escape' || !e.target.value) return;
          e.stopPropagation();
          store.setNavFilter('');
        },
      },
    }),
  );
}

export function renderNav(store, sim) {
  const selected = currentSelection(store, sim);
  const query = store.state.navFilter || '';
  const searching = query.trim() !== '';
  const matches = matcher(query);
  const rows = searching ? filterPageRows(pageRows(store, sim, { unfold: true }), matches) : pageRows(store, sim);
  const orphans = rawOnlyTables(store, sim);
  const below = belowLists(store, sim, orphans, matches);
  const empty = searching && !rows.length && !below.orphans.length && !below.pages.length && !below.tables.length;
  const currentPage = selected.kind === 'page' && rows.some(r => r.page.viewId === selected.viewId) ? selected.viewId : null;
  return h(
    'nav',
    { class: 'gnav', 'aria-label': 'Pages du document' },
    searchBox(store),
    rows.length || !searching
      ? h(
          'ul',
          { class: 'navlist tree' },
          rows.length
            ? rows.map(r => pageEntry(store, sim, r, currentPage === r.page.viewId, searching))
            : [h('li', { class: 'none' }, 'Aucune page visible')],
        )
      : null,
    ...zonesBelow(store, sim, below, searching),
    empty ? h('p', { class: 'none', role: 'status' }, `Aucun résultat pour « ${query.trim()} »`) : null,
  );
}
