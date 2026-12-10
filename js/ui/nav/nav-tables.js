// Les tables dans le volet de gauche du faux Grist : la poignée de leurs droits (à droite d'une page, ou sur la ligne d'une table sans page) et les zones du bas, que le volet de Grist
// ne montre pas : les tables sans page (lues seulement par « Données source »), les pages cachées et les tables cachées (en gris calme, rayées : hors de Grist). Chaque zone se replie (nav-zones.js).
import { h } from '../../../kit/js/dom.js';
import { keyOf } from '../float/float.js';
import { icon } from '../parts/icons.js';
import { hiddenPages, tablesOf } from '../../app/pages/pages-tree.js';
import { filterHiddenPages } from '../../app/pages/nav-filter.js';
import { foldableZone } from './nav-zones.js';
import { reopenButton } from './nav-reopen.js';

const FLAG_ICON = {
  nocreate: ['plus', "Pas d'ajout"],
  noupdate: ['pencil', 'Pas de modification'],
  nodelete: ['trash', 'Pas de suppression'],
};

// Ce que la poignée dit des droits d'une table d'un coup d'œil : les droits retirés (pas d'ajout…) et le nombre de règles sur ses colonnes ou ses lignes.
function rightsMarks(sim, tableId) {
  const mine = sim.applied.get(tableId) || { flags: [], items: [] };
  const n = mine.items.length;
  return [
    ...mine.flags
      .filter(f => FLAG_ICON[f.effect])
      .map(f => h('span', { class: 'mk', title: FLAG_ICON[f.effect][1] }, icon(FLAG_ICON[f.effect][0], { slash: true, size: 11 }))),
    n ? h('span', { class: 'cnt', title: `${n} règle${n > 1 ? 's' : ''} sur des colonnes ou des lignes` }, String(n)) : null,
  ];
}

// La poignée des droits d'une table, à droite de la ligne : la survoler ouvre la barre d'icônes de la table ; la cliquer mène à `go` (la page ou la table) et la barre reste ouverte.
// `named` : avec le nom de la table (sous une page) ; sans (sur la ligne d'une table, qui le dit déjà), l'icône des droits.
export function rightsHandle(store, sim, { tableId, key, go, named }) {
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
          store.select(go);
          store.set({ pin: key });
        },
      },
    },
    icon(named ? 'table' : 'sliders', { size: 12 }),
    named ? h('span', { class: 'nm' }, tableId) : null,
    rightsMarks(sim, tableId),
  );
}

// Une table sans page : une ligne comme celle d'une page (l'icône de table à la place de la tuile), le nom qui mène à la table, la poignée des droits à droite.
// L'infobulle dit pourquoi elle n'a pas de page : aucune ne la montre, ou celles qui la montrent sont cachées à ce type d'utilisateur.
function rawOnlyRow(store, sim, { table, pages }, current) {
  const id = table.tableId;
  const why = pages.length
    ? `les pages qui la montrent (${pages.map(p => `« ${p.name || 'Sans titre'} »`).join(', ')}) sont cachées à ce type d'utilisateur`
    : 'aucune page ne la montre';
  const key = keyOf.nav(id, 'raw');
  return h(
    'li',
    { class: 'pg', dataset: { rawOnly: id, ctx: key } },
    h(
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
            'aria-current': current ? 'true' : null,
            dataset: { rawTable: id },
            title: `Table « ${id} » : ${why}. Elle se trouve seulement dans « Données source ».`,
            on: { click: () => store.select({ kind: 'table', tableId: id }) },
          },
          h('span', { class: 'ptile is-icon' }, icon('table', { size: 16 })),
          h('span', { class: 'nm' }, id),
        ),
        h('div', { class: 'pt' }, rightsHandle(store, sim, { tableId: id, key, go: { kind: 'table', tableId: id }, named: false })),
      ),
    ),
  );
}

// Les tables que ce type d'utilisateur lit sans qu'aucune page visible pour lui les montre (voir rawOnlyTables) : rien quand il n'y en a pas.
function rawOnlyZone(store, sim, orphans, searching) {
  if (!orphans.length) return [];
  const { selected } = store.state;
  return foldableZone(store, {
    zone: 'orphans',
    title: 'Tables sans page',
    count: orphans.length,
    tip: "Aucune page visible ne les montre : ce type d'utilisateur les lit seulement dans « Données source », avec les mêmes droits que par une page.",
    searching,
    list: {
      label: "Tables sans page pour ce type d'utilisateur",
      items: orphans.map(o => rawOnlyRow(store, sim, o, selected.kind === 'table' && selected.tableId === o.table.tableId)),
    },
  });
}

// Une page cachée, sur deux lignes : son nom barré et « Rétablir » (qui dit d'abord quelles tables il rouvre : nav-reopen.js), puis en une ligne pourquoi (le détail en infobulle).
function hiddenPageRow(store, entry) {
  const { page, why, tables, parent } = entry;
  const name = page.name || 'Sans titre';
  const short = why === 'table' ? `table cachée : ${tables.join(', ')}` : `sous la page cachée « ${parent ? parent.name : '?'} »`;
  const detail =
    why === 'table'
      ? `La page « ${name} » n'existe pas pour ce type d'utilisateur : ${tables.length > 1 ? 'ses tables' : 'sa table'} ${tables.map(t => `« ${t} »`).join(', ')} ${tables.length > 1 ? 'lui sont cachées' : 'lui est cachée'}.`
      : `La page « ${name} » est sous la page « ${parent ? parent.name : '?'} », cachée à ce type d'utilisateur : Grist retire toute la branche.`;
  return h(
    'li',
    { class: 'hid hidpage', dataset: { hiddenPage: page.viewId }, title: detail },
    icon('page', { size: 16 }),
    h('s', {}, name),
    reopenButton(store, entry),
    h('span', { class: 'soft hidwhy' }, short),
  );
}

// Ce qui n'est pas là, et pourquoi : le volet de Grist ne dit rien des pages qu'il retire, on le dit ici.
function hiddenPagesZone(store, list, searching) {
  if (!list.length) return [];
  return foldableZone(store, {
    zone: 'pages',
    title: 'Pages cachées',
    count: list.length,
    searching,
    list: { label: "Pages cachées à ce type d'utilisateur", items: list.map(entry => hiddenPageRow(store, entry)) },
  });
}

// Une table cachée à ce type d'utilisateur, avec « Rétablir » quand c'est un choix du brouillon ou des règles du widget.
function hiddenTableRow(store, sim, table) {
  const restore = (sim.applied.get(table.tableId) || { flags: [] }).flags.filter(f => f.effect === 'hide');
  return h(
    'li',
    { class: 'hid' },
    icon('table', { size: 16 }),
    h('s', {}, table.tableId),
    restore.length
      ? h(
          'button',
          {
            type: 'button',
            class: 'back',
            'aria-label': `Rétablir la table ${table.tableId}`,
            dataset: { restore: table.tableId },
            on: { click: () => store.restoreItems(restore) },
          },
          icon('restore', { size: 12 }),
          'Rétablir',
        )
      : h('span', { class: 'soft', title: 'Cachée par le rôle ou par les règles par défaut du document' }, 'par défaut'),
  );
}

function hiddenTablesZone(store, sim, hidden, searching) {
  if (searching && !hidden.length) return [];
  return foldableZone(store, {
    zone: 'tables',
    title: 'Tables cachées',
    count: hidden.length || null,
    searching,
    list: {
      label: "Tables cachées à ce type d'utilisateur",
      items: hidden.length
        ? hidden.map(t => hiddenTableRow(store, sim, t))
        : [h('li', { class: 'none' }, "Aucune pour ce type d'utilisateur")],
    },
  });
}

// Ce que les zones sous l'arbre listent, réduit à ce qui correspond à la recherche du volet (`matches` : voir nav-filter.js) : les tables sans page (`orphans` : voir rawOnlyTables),
// les pages cachées et les tables cachées.
export function belowLists(store, sim, orphans, matches) {
  return {
    orphans: orphans.filter(o => matches(o.table.tableId)),
    pages: filterHiddenPages(hiddenPages(store, sim), matches),
    tables: tablesOf(store, sim).hidden.filter(t => matches(t.tableId)),
  };
}

// Les zones sous l'arbre des pages, dans l'ordre : les tables sans page, les pages cachées, les tables cachées. Pendant une recherche (`searching`), une zone sans résultat disparaît.
export function zonesBelow(store, sim, lists, searching = false) {
  return [
    ...rawOnlyZone(store, sim, lists.orphans, searching),
    ...hiddenPagesZone(store, lists.pages, searching),
    ...hiddenTablesZone(store, sim, lists.tables, searching),
  ];
}
