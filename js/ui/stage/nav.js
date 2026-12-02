// Le volet de gauche du faux Grist, tel que Grist le montre au type d'utilisateur regardé : l'arbre de ses pages (une page imbriquée est sous sa page
// parente, qu'on peut replier), puis « Données source ». L'arbre est celui de Grist, au pixel près (app/client/ui/Pages.ts, ui2018/pages.ts, TreeViewComponent.ts) : un retrait
// de 10 px par niveau, une flèche de 24 px (cachée sans sous-page, tournée quand la page est repliée), la tuile de la page (son emoji, ou la première lettre du nom sur un fond gris ;
// l'emoji ne se répète pas dans le nom), puis le nom, le tout sur une ligne de 30 px. L'état replié du document (« Replier par défaut ») est repris. Une page dont une table est cachée disparaît
// avec toutes ses sous-pages (comme dans Grist). Ce que le widget ajoute tient à droite de la même ligne, sans rien déplacer : la ou les tables que la page montre, en petit et pâle ; cette mention est la poignée
// des droits de la table (survol : la même barre d'icônes que sur la table elle-même ; clic : on va à la page et la barre reste ouverte).
// En rouge, en pointillés, hors de Grist : les tables cachées à ce type d'utilisateur, qu'un clic rétablit.
// Quelles pages la personne voit, et dans quel ordre, se calcule dans app/state/pages-tree.js : ici, seulement le dessin.
import { h } from '../../../kit/js/dom.js';
import { keyOf } from '../float/float.js';
import { icon } from '../parts/icons.js';
import { hiddenPages, isOwnPage, pageRows, splitPageInitial, tablesOf } from '../../app/state/pages-tree.js';

const FLAG_ICON = {
  nocreate: ['plus', "Pas d'ajout"],
  noupdate: ['pencil', 'Pas de modification'],
  nodelete: ['trash', 'Pas de suppression'],
};

// La pastille d'une table sous le nom d'une page : sa poignée des droits (cachée, pas d'ajout… et le nombre de règles sur colonnes ou lignes).
function tableChip(store, sim, tableId, viewId) {
  const mine = sim.applied.get(tableId) || { flags: [], items: [] };
  const flags = mine.flags.filter(f => FLAG_ICON[f.effect]);
  const key = keyOf.nav(tableId, viewId);
  return h(
    'button',
    {
      type: 'button',
      class: 'tchip',
      dataset: { fk: key, table: tableId },
      'aria-label': `Table ${tableId} : régler ses droits`,
      title: `Table ${tableId} : survoler pour régler ses droits`,
      on: {
        click: () => {
          store.select({ kind: 'page', viewId });
          store.set({ pin: key });
        },
      },
    },
    icon('table', { size: 12 }),
    h('span', { class: 'nm' }, tableId),
    flags.map(f => h('span', { class: 'mk', title: FLAG_ICON[f.effect][1] }, icon(FLAG_ICON[f.effect][0], { slash: true, size: 11 }))),
    mine.items.length
      ? h(
          'span',
          { class: 'cnt', title: `${mine.items.length} règle${mine.items.length > 1 ? 's' : ''} sur des colonnes ou des lignes` },
          String(mine.items.length),
        )
      : null,
  );
}

function pageEntry(store, sim, row, current) {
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
              tableIds.map(id => tableChip(store, sim, id, page.viewId)),
            )
          : null,
      ),
    ),
  );
}

// « Données source » : une ligne comme celle d'une page, avec l'icône de base de données à la place de la tuile.
function rawRow(store, current) {
  return h(
    'div',
    { class: `prow ${current ? 'is-current' : ''}` },
    h('span', { class: 'poff', vars: { '--lvl': '0' } }),
    h(
      'div',
      { class: 'phead' },
      h('span', { class: 'pchev ph' }),
      h(
        'button',
        {
          type: 'button',
          class: `gp ${current ? 'is-current' : ''}`,
          dataset: { page: 'raw' },
          title: 'Toutes les tables du document, comme la page « Données source » de Grist',
          on: { click: () => store.select({ kind: 'raw' }) },
        },
        h('span', { class: 'ptile is-icon' }, icon('database', { size: 16 })),
        h('span', { class: 'nm' }, 'Données source'),
      ),
    ),
  );
}

// Une page cachée : son nom barré, et en une ligne pourquoi (le détail en infobulle).
function hiddenPageRow({ page, why, tables, parent }) {
  const name = page.name || 'Sans titre';
  const short = why === 'table' ? 'table cachée' : 'sous une page cachée';
  const detail =
    why === 'table'
      ? `La page « ${name} » n'existe pas pour ce type d'utilisateur : ${tables.length > 1 ? 'ses tables' : 'sa table'} ${tables.map(t => `« ${t} »`).join(', ')} ${tables.length > 1 ? 'lui sont cachées' : 'lui est cachée'}.`
      : `La page « ${name} » est sous la page « ${parent ? parent.name : '?'} », cachée à ce type d'utilisateur : Grist retire toute la branche.`;
  return h(
    'li',
    { class: 'hid', dataset: { hiddenPage: page.viewId }, title: detail },
    icon('page', { size: 16 }),
    h('s', {}, name),
    h('span', { class: 'soft' }, short),
  );
}

export function renderNav(store, sim) {
  const { selected } = store.state;
  const rows = pageRows(store, sim);
  const { hidden } = tablesOf(store, sim);
  const currentPage = selected.kind === 'page' && rows.some(r => r.page.viewId === selected.viewId) ? selected.viewId : null;
  const hiddenPageList = hiddenPages(store, sim);
  const restoreOf = table => (sim.applied.get(table.tableId) || { flags: [] }).flags.filter(f => f.effect === 'hide');
  return h(
    'nav',
    { class: 'gnav', 'aria-label': 'Pages du document' },
    h(
      'ul',
      { class: 'navlist tree' },
      rows.length
        ? rows.map(r => pageEntry(store, sim, r, currentPage === r.page.viewId))
        : [h('li', { class: 'none' }, 'Aucune page visible')],
    ),
    h('h2', { class: 'gh' }, 'Outils'),
    h('ul', { class: 'navlist' }, h('li', { class: 'pg' }, rawRow(store, selected.kind === 'raw' || selected.kind === 'table'))),
    // Ce qui n'est pas là, et pourquoi : le volet de Grist ne dit rien des pages qu'il retire, on le dit ici (en rouge, hors de Grist).
    hiddenPageList.length
      ? h('h2', { class: 'gh our' }, 'Pages cachées', h('span', { class: 'cnt' }, String(hiddenPageList.length)))
      : null,
    hiddenPageList.length
      ? h('ul', { class: 'navlist', 'aria-label': "Pages cachées à ce type d'utilisateur" }, hiddenPageList.map(hiddenPageRow))
      : null,
    h('h2', { class: 'gh our' }, 'Tables cachées', hidden.length ? h('span', { class: 'cnt' }, String(hidden.length)) : null),
    h(
      'ul',
      { class: 'navlist' },
      hidden.length
        ? hidden.map(t =>
            h(
              'li',
              { class: 'hid' },
              icon('table', { size: 16 }),
              h('s', {}, t.tableId),
              restoreOf(t).length
                ? h(
                    'button',
                    {
                      type: 'button',
                      class: 'back',
                      'aria-label': `Rétablir la table ${t.tableId}`,
                      dataset: { restore: t.tableId },
                      on: { click: () => restoreOf(t).forEach(f => store.restoreItem(f)) },
                    },
                    icon('restore', { size: 12 }),
                    'Rétablir',
                  )
                : h('span', { class: 'soft', title: 'Cachée par le rôle ou par les règles par défaut du document' }, 'par défaut'),
            ),
          )
        : [h('li', { class: 'none' }, "Aucune pour ce type d'utilisateur")],
    ),
  );
}
